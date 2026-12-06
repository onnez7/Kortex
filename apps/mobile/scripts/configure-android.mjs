import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');
const androidRoot = path.join(mobileRoot, 'android');
const manifestPath = path.join(androidRoot, 'app', 'src', 'main', 'AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.log('[configure-android] Android platform directory not initialized yet — skipping.');
  process.exit(0);
}

// 1. Patch AndroidManifest.xml (backup policy, deep links & Capacitor 6 audio/notification permissions)
let xml = fs.readFileSync(manifestPath, 'utf-8');
let xmlChanged = false;

if (!xml.includes('android:allowBackup="false"')) {
  if (xml.includes('android:allowBackup="true"')) {
    const next = xml.replace('android:allowBackup="true"', 'android:allowBackup="false"');
    if (next !== xml) {
      xml = next;
      xmlChanged = true;
    }
  } else {
    const next = xml.replace(/<application\b/, '<application\n        android:allowBackup="false"');
    if (next !== xml) {
      xml = next;
      xmlChanged = true;
    }
  }
}

const intentFilters = [
  {
    marker: 'android:host="anki.orizn.digital"',
    block: (indent) => `${indent}<!-- Deep Link: Shared Deck HTTPS links (anki.orizn.digital) -->
${indent}<intent-filter android:autoVerify="false">
${indent}    <action android:name="android.intent.action.VIEW" />
${indent}    <category android:name="android.intent.category.DEFAULT" />
${indent}    <category android:name="android.intent.category.BROWSABLE" />
${indent}    <data
${indent}        android:scheme="https"
${indent}        android:host="anki.orizn.digital"
${indent}        android:pathPrefix="/share" />
${indent}</intent-filter>`,
  },
  {
    marker: 'android:host="kortex.orizn.digital"',
    block: (indent) => `${indent}<!-- Deep Link: Shared Deck HTTPS links (kortex.orizn.digital) -->
${indent}<intent-filter android:autoVerify="false">
${indent}    <action android:name="android.intent.action.VIEW" />
${indent}    <category android:name="android.intent.category.DEFAULT" />
${indent}    <category android:name="android.intent.category.BROWSABLE" />
${indent}    <data
${indent}        android:scheme="https"
${indent}        android:host="kortex.orizn.digital"
${indent}        android:pathPrefix="/share" />
${indent}</intent-filter>`,
  },
  {
    marker: 'android:scheme="kortex"',
    block: (indent) => `${indent}<!-- Deep Link: Custom kortex:// scheme -->
${indent}<intent-filter>
${indent}    <action android:name="android.intent.action.VIEW" />
${indent}    <category android:name="android.intent.category.DEFAULT" />
${indent}    <category android:name="android.intent.category.BROWSABLE" />
${indent}    <data android:scheme="kortex" />
${indent}</intent-filter>`,
  },
  {
    marker: 'android:scheme="omusubi"',
    block: (indent) => `${indent}<!-- Deep Link: Legacy omusubi:// scheme -->
${indent}<intent-filter>
${indent}    <action android:name="android.intent.action.VIEW" />
${indent}    <category android:name="android.intent.category.DEFAULT" />
${indent}    <category android:name="android.intent.category.BROWSABLE" />
${indent}    <data android:scheme="omusubi" />
${indent}</intent-filter>`,
  },
];

for (const item of intentFilters) {
  if (!xml.includes(item.marker)) {
    const closeMatch = /^([ \t]*)<\/activity>/m.exec(xml);
    if (closeMatch) {
      const activityIndent = closeMatch[1] || '        ';
      const innerIndent = `${activityIndent}    `;
      const block = item.block(innerIndent);
      const next = xml.replace(
        /^([ \t]*)<\/activity>/m,
        `${block}\n\n${activityIndent}</activity>`
      );
      if (next !== xml) {
        xml = next;
        xmlChanged = true;
      }
    }
  }
}

// Remove Play-restricted exact-alarm permission if previously injected
const legacyExactAlarmRe = /^[ \t]*<uses-permission android:name="android\.permission\.SCHEDULE_EXACT_ALARM"\s*\/>\r?\n?/gm;
if (legacyExactAlarmRe.test(xml)) {
  xml = xml.replace(legacyExactAlarmRe, '');
  xmlChanged = true;
}

const permissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.RECORD_AUDIO',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
];

for (const perm of permissions) {
  if (!xml.includes(`android:name="${perm}"`) && xml.includes('</manifest>')) {
    const next = xml.replace(
      '</manifest>',
      `    <uses-permission android:name="${perm}" />\n</manifest>`
    );
    if (next !== xml) {
      xml = next;
      xmlChanged = true;
    }
  }
}

if (xmlChanged) {
  fs.writeFileSync(manifestPath, xml, 'utf-8');
  console.log('[configure-android] Updated AndroidManifest.xml with Kortex deep links & permissions.');
}

// 2. Ensure Java 17 normalization in android/build.gradle for Capacitor 6 plugin compatibility
const rootBuildGradlePath = path.join(androidRoot, 'build.gradle');
if (fs.existsSync(rootBuildGradlePath)) {
  const rootGradle = fs.readFileSync(rootBuildGradlePath, 'utf-8');
  if (!rootGradle.includes('JavaVersion.VERSION_17')) {
    const snippet =
      '\nsubprojects {\n    afterEvaluate { project ->\n        if (project.hasProperty("android")) {\n            project.android {\n                compileOptions {\n                    sourceCompatibility JavaVersion.VERSION_17\n                    targetCompatibility JavaVersion.VERSION_17\n                }\n            }\n        }\n    }\n}\n';
    fs.writeFileSync(rootBuildGradlePath, rootGradle + snippet, 'utf-8');
    console.log('[configure-android] Applied JavaVersion.VERSION_17 compatibility to android/build.gradle.');
  }
}

// 3. Sync versionName / versionCode from apps/mobile/package.json (or ANDROID_VERSION_CODE)
const appBuildGradlePath = path.join(androidRoot, 'app', 'build.gradle');
const mobilePkgPath = path.join(mobileRoot, 'package.json');
if (fs.existsSync(appBuildGradlePath) && fs.existsSync(mobilePkgPath)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(mobilePkgPath, 'utf-8'));
    const versionStr = String(pkg.version || '1.0.0').trim();
    const parts = versionStr.split('.').map((n) => Number.parseInt(n, 10) || 0);
    const computedCode = (parts[0] || 1) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);
    const envCode = Number.parseInt(process.env.ANDROID_VERSION_CODE || '', 10);
    const targetCode = Number.isFinite(envCode) && envCode > 0 ? envCode : Math.max(2, computedCode);

    let appGradle = fs.readFileSync(appBuildGradlePath, 'utf-8');
    const updatedGradle = appGradle
      .replace(/versionCode\s+\d+/, `versionCode ${targetCode}`)
      .replace(/versionName\s+"[^"]+"/, `versionName "${versionStr}"`);
    if (updatedGradle !== appGradle) {
      appGradle = updatedGradle;
      fs.writeFileSync(appBuildGradlePath, appGradle, 'utf-8');
      console.log(
        `[configure-android] Synced app/build.gradle versionName="${versionStr}", versionCode=${targetCode}.`
      );
    }
  } catch {
    // Non-fatal
  }
}
