import { createDefaultUserSettings } from './themes.js';
import type {
  GamificationState,
  PomodoroDayLog,
  SettingsDomain,
  SettingsSectionTimestamps,
  UserSettings,
} from './types.js';

export const SETTINGS_DOMAINS: readonly SettingsDomain[] = [
  'ui',
  'profile',
  'gamification',
  'studyTools',
  'mobile',
  'desktop',
];

const UI_DOMAIN_KEYS = [
  'appName',
  'greetingTitle',
  'studyNowLabel',
  'uiMode',
  'themeName',
  'themeMode',
  'reviewerDockMode',
  'sidebarCollapsed',
  'wallpaperLight',
  'wallpaperDark',
  'surfaceBlur',
  'surfaceOpacity',
  'borderRadius',
  'desiredRetention',
  'autoPlayAudio',
  'showRemainingCounts',
  'bentoWidgets',
  'customThemes',
  'iconStyle',
  'settingsComplexity',
  'language',
  'syncPolicy',
  'immersion',
  'typography',
  'menuStyle',
  'sidebarStyle',
  'overviewStyle',
  'reviewerStyle',
  'komeSettings',
  'galleryAssets',
] as const;

const PROFILE_DOMAIN_KEYS = ['userName', 'profile'] as const;
const GAMIFICATION_DOMAIN_KEYS = ['gamification'] as const;
const STUDY_TOOLS_DOMAIN_KEYS = ['pomodoroWorkMinutes', 'pomodoroBreakMinutes', 'studyTools'] as const;
const MOBILE_DOMAIN_KEYS = ['mobileSettings'] as const;
const DESKTOP_DOMAIN_KEYS = ['desktopSettings'] as const;

export const DOMAIN_FIELD_MAP: Record<SettingsDomain, readonly (keyof UserSettings)[]> = {
  ui: UI_DOMAIN_KEYS,
  profile: PROFILE_DOMAIN_KEYS,
  gamification: GAMIFICATION_DOMAIN_KEYS,
  studyTools: STUDY_TOOLS_DOMAIN_KEYS,
  mobile: MOBILE_DOMAIN_KEYS,
  desktop: DESKTOP_DOMAIN_KEYS,
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function asObject<T extends object>(v: unknown): Partial<T> {
  return isPlainObject(v) ? (v as Partial<T>) : {};
}

function fixLegacyWallpaperUrl(url: unknown, fallback: string): string {
  if (url === '') return '';
  if (typeof url !== 'string') return fallback;
  if (url.includes('/assets/onigiri/wallpapers/mountain-dusk.png')) {
    return '/assets/wallpapers/mountain-dusk.svg';
  }
  if (url.includes('/assets/onigiri/wallpapers/forest-sanctuary.png')) {
    return '/assets/wallpapers/forest-sanctuary.svg';
  }
  if (url.includes('/assets/onigiri/wallpapers/nature-valley.png')) {
    return '/assets/wallpapers/sakura-valley.svg';
  }
  if (url.includes('/assets/onigiri/wallpapers/dreamy-clouds.png')) {
    return '/assets/wallpapers/dreamy-clouds.svg';
  }
  if (url.includes('/assets/onigiri/wallpapers/tokyo-twilight.png')) {
    return '/assets/wallpapers/tokyo-twilight.svg';
  }
  return url;
}

function fixLegacyProfileUrl(url: unknown, fallback: string): string {
  if (typeof url !== 'string' || !url) return fallback;
  if (url.includes('/assets/onigiri/profile/onigiri-san.png')) return '/assets/kortex/avatar.svg';
  if (url.includes('/assets/onigiri/profile/onigiri-bg.png')) return '/assets/kortex/cover.svg';
  return url;
}

/**
 * Normalizes partial or legacy UserSettings into a complete Kortex settings object.
 */
export function normalizeUserSettings(raw?: Partial<UserSettings>): UserSettings {
  const defaults = createDefaultUserSettings();
  if (!isPlainObject(raw)) return defaults;

  const existingWidgets = Array.isArray(raw.bentoWidgets)
    ? raw.bentoWidgets.filter(
        (w): w is NonNullable<UserSettings['bentoWidgets']>[number] =>
          Boolean(w && typeof w === 'object' && typeof w.id === 'string' && w.id.trim())
      )
    : [];
  const seenIds = new Set(existingWidgets.map((w) => w.id));
  let maxOrder = existingWidgets.reduce(
    (m, w) => Math.max(m, typeof w.order === 'number' && Number.isFinite(w.order) ? w.order : 0),
    0
  );
  for (const defW of defaults.bentoWidgets) {
    if (!seenIds.has(defW.id)) {
      existingWidgets.push({ ...defW, order: ++maxOrder });
    }
  }

  const normalizedAppName =
    !raw.appName || raw.appName === 'Onigiri' || raw.appName === 'Omusubi'
      ? defaults.appName
      : raw.appName;
  const normalizedGreeting =
    raw.greetingTitle === 'Welcome to Onigiri!' ? '' : (raw.greetingTitle ?? defaults.greetingTitle);

  const rawProfile = asObject<NonNullable<UserSettings['profile']>>(raw.profile);
  const mergedProfile = { ...defaults.profile!, ...rawProfile };
  mergedProfile.avatarUrl = fixLegacyProfileUrl(mergedProfile.avatarUrl, defaults.profile!.avatarUrl);
  mergedProfile.bannerUrl = fixLegacyProfileUrl(mergedProfile.bannerUrl, defaults.profile!.bannerUrl);

  const rawKome = asObject<NonNullable<UserSettings['komeSettings']>>(raw.komeSettings);
  const rawGame = asObject<GamificationState>(raw.gamification);
  const rawTools = asObject<NonNullable<UserSettings['studyTools']>>(raw.studyTools);

  return {
    ...defaults,
    ...raw,
    appName: normalizedAppName,
    greetingTitle: normalizedGreeting,
    wallpaperDark: fixLegacyWallpaperUrl(raw.wallpaperDark, defaults.wallpaperDark),
    wallpaperLight: fixLegacyWallpaperUrl(raw.wallpaperLight, defaults.wallpaperLight),
    bentoWidgets: existingWidgets.length > 0 ? existingWidgets : defaults.bentoWidgets,
    profile: mergedProfile,
    syncPolicy: { ...defaults.syncPolicy!, ...asObject(raw.syncPolicy) },
    immersion: { ...defaults.immersion!, ...asObject(raw.immersion) },
    typography: { ...defaults.typography!, ...asObject(raw.typography) },
    menuStyle: { ...defaults.menuStyle!, ...asObject(raw.menuStyle) },
    sidebarStyle: { ...defaults.sidebarStyle!, ...asObject(raw.sidebarStyle) },
    overviewStyle: { ...defaults.overviewStyle!, ...asObject(raw.overviewStyle) },
    reviewerStyle: { ...defaults.reviewerStyle!, ...asObject(raw.reviewerStyle) },
    studyTools: {
      ...defaults.studyTools!,
      ...rawTools,
      pomodoroHistory: Array.isArray(rawTools.pomodoroHistory)
        ? rawTools.pomodoroHistory
        : defaults.studyTools!.pomodoroHistory,
    },
    komeSettings: {
      ...defaults.komeSettings!,
      ...rawKome,
      activeCardColors: {
        ...defaults.komeSettings!.activeCardColors,
        ...asObject(rawKome.activeCardColors),
      },
    },
    galleryAssets: Array.isArray(raw.galleryAssets) ? raw.galleryAssets : defaults.galleryAssets,
    mobileSettings: { ...defaults.mobileSettings!, ...asObject(raw.mobileSettings) },
    desktopSettings: { ...defaults.desktopSettings!, ...asObject(raw.desktopSettings) },
    gamification: {
      ...defaults.gamification,
      ...rawGame,
      achievementsEarned: Array.isArray(rawGame.achievementsEarned)
        ? rawGame.achievementsEarned.filter((x): x is string => typeof x === 'string')
        : defaults.gamification.achievementsEarned,
      ownedItems: Array.isArray(rawGame.ownedItems)
        ? rawGame.ownedItems.filter((x): x is string => typeof x === 'string')
        : defaults.gamification.ownedItems,
      streakFreezeUsedDates: Array.isArray(rawGame.streakFreezeUsedDates)
        ? rawGame.streakFreezeUsedDates.filter((x): x is string => typeof x === 'string')
        : defaults.gamification.streakFreezeUsedDates,
      companion: {
        ...defaults.gamification.companion,
        ...asObject(rawGame.companion),
      },
    },
    sectionUpdatedAt: isPlainObject(raw.sectionUpdatedAt)
      ? { ...(raw.sectionUpdatedAt as SettingsSectionTimestamps) }
      : undefined,
  };
}

function serializeDomainSnapshot(settings: UserSettings, domain: SettingsDomain): string {
  const keys = DOMAIN_FIELD_MAP[domain];
  const slice: Record<string, unknown> = {};
  for (const k of keys) {
    slice[k] = settings[k];
  }
  return JSON.stringify(slice);
}

/**
 * Returns which settings domains differ between `prev` and `next`.
 */
export function detectChangedSettingsDomains(
  prev: UserSettings,
  next: UserSettings
): SettingsDomain[] {
  const changed: SettingsDomain[] = [];
  for (const domain of SETTINGS_DOMAINS) {
    if (serializeDomainSnapshot(prev, domain) !== serializeDomainSnapshot(next, domain)) {
      changed.push(domain);
    }
  }
  return changed;
}

/**
 * Stamps `sectionUpdatedAt` for modified domains (and any `forcedDomains`) without bumping untouched domains.
 */
export function stampSettingsDomains(
  prev: UserSettings | null | undefined,
  next: UserSettings,
  now = Date.now(),
  forcedDomains?: SettingsDomain[]
): UserSettings {
  const normNext = normalizeUserSettings(next);
  const timestamps: SettingsSectionTimestamps = {};
  for (const domain of SETTINGS_DOMAINS) {
    const pTs = prev?.sectionUpdatedAt?.[domain];
    const nTs = next.sectionUpdatedAt?.[domain];
    if (pTs !== undefined || nTs !== undefined) {
      timestamps[domain] = Math.max(pTs ?? 0, nTs ?? 0);
    }
  }

  if (!prev) {
    for (const domain of SETTINGS_DOMAINS) {
      if (timestamps[domain] === undefined) {
        timestamps[domain] = now;
      }
    }
    if (forcedDomains) {
      for (const domain of forcedDomains) {
        timestamps[domain] = now;
      }
    }
    return {
      ...normNext,
      sectionUpdatedAt: timestamps,
      updatedAt: now,
    };
  }

  const normPrev = normalizeUserSettings(prev);
  const fallbackPrevTs = normPrev.updatedAt || 0;
  for (const domain of SETTINGS_DOMAINS) {
    if (timestamps[domain] === undefined) {
      timestamps[domain] = fallbackPrevTs;
    }
  }

  const changed = detectChangedSettingsDomains(normPrev, normNext);
  for (const domain of changed) {
    timestamps[domain] = Math.max(now, (timestamps[domain] ?? 0) + 1);
  }
  if (forcedDomains) {
    for (const domain of forcedDomains) {
      timestamps[domain] = Math.max(now, (timestamps[domain] ?? 0) + 1);
    }
  }

  return {
    ...normNext,
    sectionUpdatedAt: timestamps,
    updatedAt: Math.max(now, normPrev.updatedAt || 0),
  };
}

function getDomainTimestamp(settings: UserSettings, domain: SettingsDomain): number {
  const explicit = settings.sectionUpdatedAt?.[domain];
  if (typeof explicit === 'number' && Number.isFinite(explicit)) {
    return explicit;
  }
  return typeof settings.updatedAt === 'number' && Number.isFinite(settings.updatedAt)
    ? settings.updatedAt
    : 0;
}

function mergeStringSet(a?: string[], b?: string[]): string[] {
  const listA = Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : [];
  const listB = Array.isArray(b) ? b.filter((x): x is string => typeof x === 'string') : [];
  return Array.from(new Set([...listA, ...listB]));
}

function mergeGamificationAdditive(
  baseGame: GamificationState,
  incGame: GamificationState,
  takeIncomingScalar: boolean
): GamificationState {
  const winner = takeIncomingScalar ? incGame : baseGame;
  const maxXp = Math.max(baseGame.nookXp || 0, incGame.nookXp || 0);
  const maxLevel = Math.max(
    baseGame.nookLevel || 1,
    incGame.nookLevel || 1,
    Math.floor(1 + Math.sqrt(maxXp / 120))
  );
  const maxCompXp = Math.max(baseGame.companion?.xp || 0, incGame.companion?.xp || 0);
  const maxCompLevel = Math.max(
    baseGame.companion?.level || 1,
    incGame.companion?.level || 1,
    Math.floor(1 + Math.sqrt(maxCompXp / 100))
  );

  return {
    ...winner,
    nookXp: maxXp,
    nookLevel: maxLevel,
    achievementsEarned: mergeStringSet(baseGame.achievementsEarned, incGame.achievementsEarned),
    ownedItems: mergeStringSet(baseGame.ownedItems, incGame.ownedItems),
    streakFreezeUsedDates: mergeStringSet(
      baseGame.streakFreezeUsedDates,
      incGame.streakFreezeUsedDates
    ),
    hexKeysUnlocked: Math.max(baseGame.hexKeysUnlocked || 0, incGame.hexKeysUnlocked || 0),
    companion: {
      ...(winner.companion || baseGame.companion),
      xp: maxCompXp,
      level: maxCompLevel,
      islandTilesUnlocked: Math.max(
        baseGame.companion?.islandTilesUnlocked || 1,
        incGame.companion?.islandTilesUnlocked || 1
      ),
    },
  };
}

function mergePomodoroHistory(
  baseHistory?: PomodoroDayLog[],
  incHistory?: PomodoroDayLog[]
): PomodoroDayLog[] {
  const byDate = new Map<string, PomodoroDayLog>();
  const listBase = Array.isArray(baseHistory) ? baseHistory : [];
  const listInc = Array.isArray(incHistory) ? incHistory : [];
  for (const item of [...listBase, ...listInc]) {
    if (!item?.date) continue;
    const prev = byDate.get(item.date);
    if (!prev) {
      byDate.set(item.date, {
        date: item.date,
        completedCycles: item.completedCycles || 0,
        focusedMinutes: item.focusedMinutes || 0,
      });
    } else {
      byDate.set(item.date, {
        date: item.date,
        completedCycles: Math.max(prev.completedCycles || 0, item.completedCycles || 0),
        focusedMinutes: Math.max(prev.focusedMinutes || 0, item.focusedMinutes || 0),
      });
    }
  }
  return Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-120);
}

/**
 * Merges two UserSettings payloads domain-by-domain using per-domain timestamps (`sectionUpdatedAt`)
 * while preserving additive progress (achievements, owned items, XP/level monotonic bounds, and Pomodoro logs).
 */
export function mergeUserSettingsByDomain(
  baseRaw: Partial<UserSettings>,
  incomingRaw: Partial<UserSettings>,
  options?: {
    preserveDomains?: SettingsDomain[];
    allowedIncomingDomains?: SettingsDomain[];
  }
): UserSettings {
  const base = normalizeUserSettings(baseRaw);
  const incoming = normalizeUserSettings(incomingRaw);
  const preserveSet = new Set<SettingsDomain>(options?.preserveDomains || []);
  const allowedSet = options?.allowedIncomingDomains
    ? new Set<SettingsDomain>(options.allowedIncomingDomains)
    : null;

  const result: UserSettings = normalizeUserSettings(base);
  const mergedSectionTs: SettingsSectionTimestamps = {};

  for (const domain of SETTINGS_DOMAINS) {
    const baseTs = getDomainTimestamp(base, domain);
    const incTs = getDomainTimestamp(incoming, domain);
    const blocked = preserveSet.has(domain) || (allowedSet !== null && !allowedSet.has(domain));

    if (blocked) {
      mergedSectionTs[domain] = baseTs;
      continue;
    }

    const takeIncoming = incTs >= baseTs;
    mergedSectionTs[domain] = Math.max(baseTs, incTs);

    if (domain === 'gamification') {
      result.gamification = mergeGamificationAdditive(
        base.gamification,
        incoming.gamification,
        takeIncoming
      );
      continue;
    }

    if (domain === 'studyTools') {
      const winner = takeIncoming ? incoming : base;
      result.pomodoroWorkMinutes = winner.pomodoroWorkMinutes;
      result.pomodoroBreakMinutes = winner.pomodoroBreakMinutes;
      result.studyTools = {
        ...winner.studyTools!,
        pomodoroHistory: mergePomodoroHistory(
          base.studyTools?.pomodoroHistory,
          incoming.studyTools?.pomodoroHistory
        ),
      };
      continue;
    }

    if (takeIncoming) {
      const target = result as unknown as Record<string, unknown>;
      const source = incoming as unknown as Record<string, unknown>;
      for (const key of DOMAIN_FIELD_MAP[domain]) {
        target[key as string] = source[key as string];
      }
    }
  }

  result.sectionUpdatedAt = mergedSectionTs;
  result.updatedAt = Math.max(base.updatedAt || 0, incoming.updatedAt || 0);
  result.usn = Math.max(base.usn || 0, incoming.usn || 0);
  return result;
}
