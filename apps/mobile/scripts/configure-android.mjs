import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const manifestPath = path.resolve(
  __dirname,
  '..',
  'android',
  'app',
  'src',
  'main',
  'AndroidManifest.xml'
);

if (!fs.existsSync(manifestPath)) {
  console.log('[configure-android] Android platform directory not initialized yet — skipping.');
  process.exit(0);
}

let xml = fs.readFileSync(manifestPath, 'utf-8');
let changed = false;

if (!xml.includes('android:allowBackup="false"')) {
  if (xml.includes('android:allowBackup="true"')) {
    xml = xml.replace('android:allowBackup="true"', 'android:allowBackup="false"');
    changed = true;
  } else {
    xml = xml.replace('<application', '<application\n        android:allowBackup="false"');
    changed = true;
  }
}

const intentFilters = [
  {
    marker: 'android:host="anki.orizn.digital"',
    block: `            <!-- Deep Link: Shared Deck HTTPS links (anki.orizn.digital) -->
            <intent-filter android:autoVerify="false">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data
                    android:scheme="https"
                    android:host="anki.orizn.digital"
                    android:pathPrefix="/share" />
            </intent-filter>`,
  },
  {
    marker: 'android:host="kortex.orizn.digital"',
    block: `            <!-- Deep Link: Shared Deck HTTPS links (kortex.orizn.digital) -->
            <intent-filter android:autoVerify="false">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data
                    android:scheme="https"
                    android:host="kortex.orizn.digital"
                    android:pathPrefix="/share" />
            </intent-filter>`,
  },
  {
    marker: 'android:scheme="kortex"',
    block: `            <!-- Deep Link: Custom kortex:// scheme -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="kortex" />
            </intent-filter>`,
  },
  {
    marker: 'android:scheme="omusubi"',
    block: `            <!-- Deep Link: Legacy omusubi:// scheme -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="omusubi" />
            </intent-filter>`,
  },
];

for (const item of intentFilters) {
  if (!xml.includes(item.marker) && xml.includes('</activity>')) {
    xml = xml.replace('        </activity>', `${item.block}\n\n        </activity>`);
    changed = true;
  }
}

const permissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.RECORD_AUDIO',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.WAKE_LOCK',
  'android.permission.VIBRATE',
  'android.permission.SCHEDULE_EXACT_ALARM',
];

for (const perm of permissions) {
  if (!xml.includes(`android:name="${perm}"`) && xml.includes('</manifest>')) {
    xml = xml.replace('</manifest>', `    <uses-permission android:name="${perm}" />\n</manifest>`);
    changed = true;
  }
}

if (changed) {
  fs.writeFileSync(manifestPath, xml, 'utf-8');
  console.log('[configure-android] Updated AndroidManifest.xml with Kortex deep links & permissions.');
} else {
  console.log('[configure-android] AndroidManifest.xml already up to date.');
}
