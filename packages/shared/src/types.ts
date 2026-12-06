export type UIMode = 'classic' | 'kome' | 'shima';
export type ThemeMode = 'system' | 'light' | 'dark';
export type ReviewerDockMode = 'static' | 'minimal' | 'island' | 'hidden';
export type AppLanguage = 'pt-BR' | 'en' | 'es-ES' | 'fr-FR' | 'de-DE' | 'zh-CN' | 'ja-JP' | 'ko-KR';
export type DeckSortOrder =
  | 'default'
  | 'az'
  | 'za'
  | 'most_due'
  | 'most_new'
  | 'most_review'
  | 'favorites'
  | 'custom';

/**
 * 0 = New, 1 = Learning, 2 = Review, 3 = Relearning (matches ts-fsrs & Anki v3)
 */
export type CardState = 0 | 1 | 2 | 3;

/**
 * 1 = Again, 2 = Hard, 3 = Good, 4 = Easy (matches ts-fsrs & Anki v3)
 */
export type ReviewRating = 1 | 2 | 3 | 4;

export type CardFlag = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type NotetypeKind = 'normal' | 'cloze' | 'image_occlusion';

export interface NoteFieldDef {
  ord: number;
  name: string;
  rtl?: boolean;
  description?: string;
  fontFamily?: string;
  fontSize?: number;
  collapsed?: boolean;
  sticky?: boolean;
}

export interface CardTemplateDef {
  ord: number;
  name: string;
  qfmt: string;
  afmt: string;
}

export interface Notetype {
  id: string;
  name: string;
  kind: NotetypeKind;
  css: string;
  fields: NoteFieldDef[];
  templates: CardTemplateDef[];
  updatedAt: number;
  usn: number;
  deleted?: boolean;
}

export interface ImageOcclusionMask {
  id: string;
  shape: 'rect' | 'ellipse';
  /** Normalized percentages 0..100 relative to image width/height */
  x: number;
  y: number;
  width: number;
  height: number;
  groupOrd: number;
  label?: string;
}

export type EasyDayLoad = 'normal' | 'reduced' | 'minimum';

export interface DeckConfig {
  id: string;
  name: string;
  newPerDay: number;
  reviewsPerDay: number;
  newIgnoreReviewLimit: boolean;
  limitsStartFromTop: boolean;
  /** Space-separated steps like "1m 10m" or "1m 10m 1d" */
  learningSteps: string;
  graduatingIntervalDays: number;
  easyIntervalDays: number;
  /** Space-separated relearning steps like "10m" */
  relearningSteps: string;
  minimumLapseIntervalDays: number;
  leechThreshold: number;
  leechAction: 'tag_only' | 'suspend';
  newGatherOrder: 'deck' | 'position_asc' | 'position_desc' | 'random_notes' | 'random_cards';
  newSortOrder: 'template_then_gather' | 'gather' | 'random';
  newMix: 'mix' | 'after_reviews' | 'before_reviews';
  interdayLearningMix: 'mix' | 'before_reviews' | 'after_reviews';
  reviewSortOrder:
    | 'due_date_random'
    | 'due_date_deck'
    | 'deck_due_date'
    | 'ivl_asc'
    | 'ivl_desc'
    | 'difficulty_asc'
    | 'difficulty_desc'
    | 'retrievability_asc';
  buryNewSiblings: boolean;
  buryReviewSiblings: boolean;
  buryInterdayLearningSiblings: boolean;
  desiredRetention: number;
  fsrsWeights: number[];
  easyDays: Record<0 | 1 | 2 | 3 | 4 | 5 | 6, EasyDayLoad>;
  maxAnswerSeconds: number;
  showTimer: boolean;
  stopTimerOnAnswer: boolean;
  autoShowAnswerSeconds: number;
  autoGradeSeconds: number;
  autoGradeAction: 'bury' | 'again' | 'good' | 'remind';
  disableAutoplayAudio: boolean;
  skipQuestionWhenReplaying: boolean;
  waitForAudioBeforeAnswer: boolean;
  collapseTimeMinutes: number;
  updatedAt: number;
  usn: number;
  deleted?: boolean;
}

export interface FilteredDeckConfig {
  searchQuery: string;
  limit: number;
  sortOrder: 'oldest' | 'random' | 'ivl_asc' | 'ivl_desc' | 'lapses_desc' | 'added_asc' | 'due_asc';
  reschedule: boolean;
  secondFilterQuery?: string;
  secondLimit?: number;
}

export interface Deck {
  id: string;
  /** Full hierarchical name using `::` separator (e.g. "Idiomas::Japonês::Vocabulário") */
  name: string;
  description: string;
  icon: string;
  accentColor: string;
  favorite: boolean;
  newLimitPerDay: number;
  reviewLimitPerDay: number;
  presetId?: string;
  todayNewLimitOverride?: { date: string; limit: number } | null;
  todayReviewLimitOverride?: { date: string; limit: number } | null;
  isFiltered?: boolean;
  filteredConfig?: FilteredDeckConfig | null;
  updatedAt: number;
  usn: number;
  deleted?: boolean;
}

export interface DeckDueCounts {
  deckId: string;
  newCount: number;
  learningCount: number;
  reviewCount: number;
  buriedCount?: number;
  suspendedCount?: number;
  totalCards: number;
  matureCards: number;
  youngCards: number;
}

export interface DeckTreeNode {
  deck: Deck;
  shortName: string;
  depth: number;
  counts: DeckDueCounts;
  children: DeckTreeNode[];
}

export interface Note {
  id: string;
  guid: string;
  notetypeId: string;
  /** Field values ordered by NoteFieldDef.ord */
  fields: string[];
  tags: string[];
  createdAt?: number;
  updatedAt: number;
  usn: number;
  deleted?: boolean;
}

export interface Card {
  id: string;
  noteId: string;
  deckId: string;
  ord: number;
  state: CardState;
  due: number; // epoch ms
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  stepIndex?: number;
  lastReview: number | null; // epoch ms
  flags: CardFlag;
  suspended: boolean;
  buried: boolean;
  originalDeckId?: string | null;
  originalDue?: number | null;
  customPosition?: number;
  createdAt?: number;
  updatedAt: number;
  usn: number;
  deleted?: boolean;
}

export interface ReviewLogEntry {
  id: string;
  cardId: string;
  deckId: string;
  rating: ReviewRating;
  stateBefore: CardState;
  stabilityAfter: number;
  difficultyAfter: number;
  elapsedDays: number;
  scheduledDaysBefore?: number;
  scheduledDays: number;
  durationMs: number;
  reviewedAt: number; // epoch ms
  usn: number;
}

export type HashiPriority = 'high' | 'medium' | 'low' | 'none';

export interface HashiNote {
  id: string;
  title: string;
  content: string;
  deckId: string | null;
  cardId: string | null;
  pinned: boolean;
  color?: string;
  folder?: string;
  priority?: HashiPriority;
  tags?: string[];
  expiresAt?: number | null;
  sortIndex?: number;
  trashedAt?: number | null;
  updatedAt: number;
  usn: number;
  deleted?: boolean;
}

export type BentoWidgetId =
  | 'greeting'
  | 'studied_today'
  | 'study_time'
  | 'pace'
  | 'retention'
  | 'learner_breakdown'
  | 'heatmap'
  | 'daily_special'
  | 'nook_level'
  | 'favorites'
  | 'companion'
  | 'hashi_notes'
  | 'prep_station'
  | 'ready_to_go'
  | 'hexagon_land';

export interface BentoWidgetPlacement {
  id: BentoWidgetId;
  visible: boolean;
  colSpan: 1 | 2 | 3 | 4;
  rowSpan: 1 | 2;
  order: number;
  customTitle?: string;
}

export interface KomeTaskItem {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
}

export interface KomeSettings {
  heroMetric: 'due' | 'new' | 'learning';
  showActiveDonut: boolean;
  showTasks: boolean;
  showRecentProgress: boolean;
  showWeeklyAreaChart: boolean;
  showHeatmap: boolean;
  singleDeckHero: boolean;
  tasks: KomeTaskItem[];
  activeCardColors: {
    new: string;
    learning: string;
    relearning: string;
    young: string;
    mature: string;
  };
  sidebarOpacityPct: number;
  sidebarBlurPx: number;
  decksOpacityPct: number;
  decksBlurPx: number;
  widgetsOpacityPct: number;
  widgetsBlurPx: number;
}

export type GalleryAssetFolderId =
  | 'profile_avatars'
  | 'profile_banners'
  | 'menu_backgrounds'
  | 'sidebar_backgrounds'
  | 'overview_backgrounds'
  | 'reviewer_backgrounds'
  | 'reviewer_bar_backgrounds'
  | 'toolbar_backgrounds'
  | 'deck_icons'
  | 'fonts';

export interface GalleryAssetItem {
  id: string;
  folder: GalleryAssetFolderId;
  name: string;
  url: string;
  addedAt: number;
}

export type SidebarActionId =
  | 'add'
  | 'browser'
  | 'stats'
  | 'sync'
  | 'settings'
  | 'hashi'
  | 'games'
  | 'social'
  | 'prep'
  | 'create_deck'
  | 'import';

export interface DeckMarker {
  id: string;
  name: string;
  color: string;
  icon: string;
  deckIds: string[];
}

export interface ThemeTokens {
  '--accent-color': string;
  '--bg': string;
  '--fg': string;
  '--fg-subtle': string;
  '--border': string;
  '--canvas-inset': string;
  '--heatmap-color': string;
  '--heatmap-color-zero': string;
  '--icon-color': string;
  '--icon-color-filtered': string;
  '--highlight-bg': string;
  '--star-color': string;
  '--empty-star-color': string;
  [key: `--${string}`]: string;
}

export interface ThemeDefinition {
  light: ThemeTokens;
  dark: ThemeTokens;
}

export type CompanionSpeciesId =
  | 'onigimon-kitsune'
  | 'onigimon-tanuki'
  | 'onigimon-neko'
  | 'onigimon-shiba'
  | 'onigimon-ryu'
  | 'onigimon-panda';

export interface CompanionState {
  speciesId: CompanionSpeciesId;
  nickname: string;
  level: number;
  xp: number;
  mood: number; // 0..100
  islandTilesUnlocked: number;
}

export type HexTerrainKind =
  | 'grass'
  | 'sakura'
  | 'water'
  | 'sand'
  | 'mountain'
  | 'torii'
  | 'teahouse'
  | 'lighthouse'
  | 'onsen';

export interface HexTilePlacement {
  q: number;
  r: number;
  terrain: HexTerrainKind;
}

export interface PrepPlan {
  id: string;
  title: string;
  examDate: string; // YYYY-MM-DD
  deckIds: string[];
  bufferDays: number;
  includeSuspended?: boolean;
  thumbnailUrl?: string;
  color: string;
  notes: string;
  createdAt: number;
}

export interface PomodoroDayLog {
  date: string; // YYYY-MM-DD
  completedCycles: number;
  focusedMinutes: number;
}

export type PomodoroChimeKind = 'soft_bell' | 'zen_bowl' | 'woodblock' | 'custom' | 'off';

export interface GamificationState {
  enabled: boolean;
  nookXp: number;
  nookLevel: number;
  coins: number;
  dailyTarget: number;
  weeklyTarget: number;
  dayRolloverHour?: number;
  mochiEnabled: boolean;
  mochiName?: string;
  mochiAvatarUrl?: string;
  mochiTextColor?: string;
  mochiInterval: number;
  mochiMessages: string[];
  achievementsEarned: string[];
  ownedItems?: string[];
  equippedRestaurant?: string;
  sushiOrdersDate?: string;
  sushiOrdersClaimed?: string[];
  dailyMissionsDate?: string;
  dailyMissionsClaimed?: string[];
  weeklyChestWeekKey?: string;
  weeklyChestClaimed?: boolean;
  streakFreezesOwned?: number;
  streakFreezeUsedDates?: string[];
  focusComboEnabled?: boolean;
  companion: CompanionState;
  onigimonTeam?: CompanionSpeciesId[];
  onigimonScenario?: 'nature' | 'city' | 'clouds';
  reviewerHudMode?: 'off' | 'minimal' | 'battle';
  hexTiles?: HexTilePlacement[];
  hexKeysUnlocked?: number;
  focusDangoEnabled?: boolean;
  focusDangoPin?: string;
  focusDangoMinCards?: number;
  focusDangoMinMinutes?: number;
}

export interface ProfileSettings {
  avatarUrl: string;
  bannerUrl: string;
  bio: string;
  birthday: string;
  musicEmbedUrl: string;
  headerStyle: 'bar' | 'ring' | 'minimal';
  avatarMode?: 'image' | 'color' | 'accent';
  avatarSolidColor?: string;
  dynamicMode?: boolean;
  levelSource?: 'nook' | 'onigimon' | 'hexagon';
  drawerBgMode?: 'color' | 'gradient';
  drawerBgDynamic?: boolean;
  drawerBgColorLight?: string;
  drawerBgColorDark?: string;
  drawerBgSecondColorLight?: string;
  drawerBgSecondColorDark?: string;
  progressColorLight?: string;
  progressColorDark?: string;
  profileFont?: string;
  profileFontSizePx?: number;
  notificationFont?: string;
  notificationFontSizePx?: number;
  visibleDrawerSections: Array<
    'active_cards' | 'today_stats' | 'weekly_chart' | 'nook_level' | 'hexagon_land' | 'onigimon_hp'
  >;
}

export interface SyncPolicySettings {
  mode: 'everything' | 'theme_only' | 'games_only' | 'custom';
  syncTheme: boolean;
  syncProfile: boolean;
  syncGames: boolean;
  syncTools: boolean;
  syncAssets: boolean;
  syncBento: boolean;
}

export interface ImmersionSettings {
  focusMode: boolean;
  flowMode: boolean;
  zenMode: boolean;
  fullScreenMode: boolean;
}

export interface TypographySettings {
  mainFont: string;
  subtleFont: string;
  titleFont: string;
  baseScalePct: number;
  cardFontScalePct: number;
}

export interface MenuStyleSettings {
  backgroundMode?: 'color' | 'image' | 'slideshow';
  slideshowUrls?: string[];
  slideshowIntervalSec?: number;
  greetingShowCard?: boolean;
  greetingAlign?: 'left' | 'center' | 'right';
  gridPaddingPx?: number;
  sidebarGapPx?: number;
  showZeroDeckCheckmark?: boolean;
  wallpaperBlur: number;
  wallpaperDimPct: number;
  borderStrokePx: number;
  statsWidgetStyle: 'minimal' | 'expressive';
  statsChartShape?: 'line' | 'area' | 'bars';
  statsShowIcons?: boolean;
  statsShowUnits?: boolean;
  statsShowTrend7d?: boolean;
  statsAccentWash?: boolean;
  statsCustomFont?: string;
  statsAccentColor?: string;
  showRetentionStars: boolean;
  learnerWidgetMode: 'minimal' | 'full';
  collectionChartType?: 'bar' | 'donut' | 'minimal';
  maturityColors?: {
    new: string;
    learning: string;
    young: string;
    mature: string;
  };
  heatmapCellShape: 'rounded' | 'square' | 'circle';
  heatmapRange: 'year' | 'month' | 'week';
  heatmapStartMonday: boolean;
  heatmapShowMonths: boolean;
  heatmapShowWeekdays: boolean;
  heatmapShowHeader?: boolean;
  heatmapShowStreak?: boolean;
  heatmapTerrainEffect?: boolean;
  heatmapParticles?: boolean;
  heatmapStreakColor: string;
  heatmapZeroFireColor?: string;
  komeSkipOverview: boolean;
  komeDensity: 'comfortable' | 'compact';
  komeShowHeroRing: boolean;
  gridMaxWidthPx: number;
}

export interface SidebarStyleSettings {
  position: 'left' | 'right' | 'hidden';
  widthPx: number;
  marginPx?: number;
  hideProfileHeader?: boolean;
  syncBackground?: boolean;
  customBgColor?: string;
  customBgImage?: string;
  customBlurPx?: number;
  customOpacityPct?: number;
  customRadiusPx?: number;
  customBorderPx?: number;
  actionBarMode: 'archived' | 'inline' | 'list' | 'compact';
  visibleActions?: SidebarActionId[];
  moreActions?: SidebarActionId[];
  archivedActions?: SidebarActionId[];
  actionIconSizePx?: number;
  dashedAddButton?: boolean;
  readyLayoutMode?: 'list' | 'grid' | 'header_badge' | 'hidden';
  readyShowTitle?: boolean;
  readyTitleText?: string;
  readyItems?: {
    inbox: boolean;
    warm_up: boolean;
    today: boolean;
    cool_down: boolean;
  };
  readyIconSizePx?: number;
  readyGapPx?: number;
  readyRadiusPx?: number;
  readyBorderPx?: number;
  readyBgColor?: string;
  readyBorderColor?: string;
  deckSortOrder?: DeckSortOrder;
  showDeckIcons?: boolean;
  deckIndentAuto?: boolean;
  deckIndentPx: number;
  pillSize?: 'sm' | 'md' | 'lg';
  deckIconSizePx?: number;
  arrowIconSizePx?: number;
  hideFolderIcon?: boolean;
  hideSubdeckIcon?: boolean;
  hideLeafIcon?: boolean;
  hideFilteredIcon?: boolean;
  pillColors?: {
    newBg: string;
    learnBg: string;
    reviewBg: string;
  };
  markers?: DeckMarker[];
  defaultTreeMode: 'decks' | 'tags';
}

export interface OverviewStyleSettings {
  syncBackgroundWithMenu: boolean;
  backgroundMode?: 'color' | 'image';
  customBgColor?: string;
  customBackground: string;
  blurPx?: number;
  opacityPct?: number;
  designVariant?: 'classic_island' | 'minimal' | 'hero_card';
  boxBlurPx?: number;
  boxOpacityPct?: number;
  boxRadiusPx?: number;
  boxBorderPx?: number;
  studyButtonStyle: 'solid' | 'dashed' | 'glow';
  studyButtonRadiusPx?: number;
  studyButtonBorderPx?: number;
  studyButtonDashed?: boolean;
  studyButtonPulse?: boolean;
  studyButtonOpacityPct?: number;
  showScheduledLaterNotice?: boolean;
  congratsMessage?: string;
  showDescription?: boolean;
  countColors?: {
    new: string;
    learn: string;
    review: string;
  };
  actionButtonsColor?: string;
}

export type ReviewerActionId =
  | 'edit'
  | 'audio'
  | 'undo'
  | 'flag'
  | 'info'
  | 'pomodoro'
  | 'hashi'
  | 'voice'
  | 'more';

export type FlagIconKind = 'flag' | 'star' | 'bookmark' | 'flame' | 'bolt' | 'heart' | 'sparkle';

export interface ReviewerStyleSettings {
  preserveOriginalCardCss?: boolean;
  bgMode?: 'sync' | 'color' | 'image' | 'slideshow';
  customBgColor?: string;
  customBackground: string;
  slideshowUrls: string[];
  slideshowIntervalSec: number;
  bgBlurPx?: number;
  bgOpacityPct?: number;
  visibleDockActions: ReviewerActionId[];
  dockIconStyle?: 'outline' | 'minimal_pill';
  progressGaugeStyle: 'bar' | 'segments' | 'ring' | 'text' | 'off';
  progressGaugeLabel: 'fraction' | 'percent' | 'remaining' | 'done';
  progressGaugeScope: 'session' | 'today';
  progressPosition?: 'top' | 'bottom';
  progressWidthPx?: number;
  progressRingSizePx?: number;
  progressStrokePx?: number;
  progressRadiusPx?: number;
  progressAnimated?: boolean;
  progressGradient?: boolean;
  progressHideWhenDone?: boolean;
  bottomBarBgStyle?: 'transparent' | 'glass_island' | 'solid' | 'sync_overview' | 'custom';
  bottomBarCustomBg?: string;
  bottomBarHeightPx?: number;
  answerButtonStyle: 'pastel' | 'dark_outline' | 'glass' | 'solid' | 'custom';
  showAnswerColor?: string;
  customButtonColors: {
    again: string;
    hard: string;
    good: string;
    easy: string;
  };
  buttonHeightPx: number;
  buttonRadiusPx: number;
  buttonBorderPx?: number;
  buttonPaddingPx?: number;
  bottomBarMaxWidthPx: number;
  intervalMode: 'hover' | 'fixed' | 'inverted' | 'inside' | 'off';
  timerPosition: 'right' | 'left' | 'out' | 'off';
  flagLabels: Record<1 | 2 | 3 | 4 | 5 | 6 | 7, string>;
  flagColors?: Record<1 | 2 | 3 | 4 | 5 | 6 | 7, string>;
  flagIcons?: Record<1 | 2 | 3 | 4 | 5 | 6 | 7, FlagIconKind>;
  toastAnchor:
    | 'top-right'
    | 'top-center'
    | 'top-left'
    | 'bottom-right'
    | 'bottom-center'
    | 'bottom-left';
  toastStyle: 'classic' | 'mini';
  toastDurationMs: number;
}

export interface StudyToolsSettings {
  prepPlans: PrepPlan[];
  prepEnabled?: boolean;
  prepCountSuspended?: boolean;
  prepWeekStartsOn?: 'monday' | 'sunday';
  prepWidgetFontSizePx?: number;
  prepSyncWithWidgets?: boolean;
  prepQuotes?: string[];
  prepWidgetScalePct?: number;
  prepWidgetBlurPx?: number;
  prepWidgetOpacityPct?: number;
  prepWidgetRadiusPx?: number;
  hashiTrashGraceDays: number;
  hashiFolders?: string[];
  hashiDefaultExpiry?: 'never' | '7d' | '30d';
  hashiSortBy?: 'manual' | 'date' | 'tags' | 'priority' | 'title';
  hashiFontSizePx?: number;
  hashiPaperStyle?: 'plain' | 'lined' | 'dotted' | 'grid';
  hashiPaperBg?: string;
  hashiPaperFg?: string;
  hashiCustomCss?: string;
  pomodoroEnabled?: boolean;
  pomodoroIslandStyle?: 'minimal' | 'dashboard' | 'off';
  pomodoroDailyGoalCycles?: number;
  pomodoroLongBreakMinutes: number;
  pomodoroCyclesBeforeLong: number;
  pomodoroAutoStartNext?: boolean;
  pomodoroSoundscape: 'off' | 'rain' | 'brown_noise' | 'forest';
  pomodoroChime: PomodoroChimeKind;
  pomodoroStartChime?: PomodoroChimeKind;
  pomodoroEndChime?: PomodoroChimeKind;
  pomodoroCustomStartSoundUrl?: string;
  pomodoroCustomEndSoundUrl?: string;
  pomodoroDynamicMode?: boolean;
  pomodoroOpacityPct?: number;
  pomodoroBlurPx?: number;
  pomodoroColors?: {
    bg: string;
    accent: string;
    digits: string;
    icon: string;
  };
  pomodoroHistory?: PomodoroDayLog[];
  readyToGoEnabled: boolean;
}

export type MobileSwipeAction =
  | 'none'
  | 'flip'
  | 'again'
  | 'hard'
  | 'good'
  | 'easy'
  | 'undo'
  | 'play_audio'
  | 'bury'
  | 'flag';

export type MobileInputMode = 'buttons_and_gestures' | 'buttons_only' | 'gestures_only';
export type MobileRatingStyle = 'expressive_circles' | 'classic_pills';
export type MobileRatingOrder = 'easy_to_again' | 'again_to_easy';
export type MobileHapticsIntensity = 'off' | 'light' | 'medium' | 'strong';

export interface MobileAppSettings {
  /** Use dedicated mobile-first flashcard reviewer on phones/tablets */
  useMobileReviewer: boolean;
  /** Simultaneous buttons + gestures, buttons only, or gestures only */
  inputMode: MobileInputMode;
  /** Visual style for the 4 bottom rating buttons */
  ratingButtonStyle: MobileRatingStyle;
  /** Order of buttons: Easy->Again (reference style) or Again->Easy (Anki classic) */
  ratingButtonOrder: MobileRatingOrder;
  /** Show predicted FSRS next interval under each mobile rating button */
  showIntervalsOnMobileButtons: boolean;
  /** Card flip presentation: 3D fold card with curled corner vs flat clean card */
  cardFlipStyle: '3d_fold_card' | 'flat_card';
  /** Swipe gestures when gestures are enabled */
  swipeRight: MobileSwipeAction;
  swipeLeft: MobileSwipeAction;
  swipeUp: MobileSwipeAction;
  swipeDown: MobileSwipeAction;
  /** Tap gestures on the flashcard surface */
  tapCardAction: 'flip' | 'play_audio' | 'none';
  doubleTapAction: 'play_audio' | 'flag' | 'undo' | 'none';
  /** Split card left/center/right tap zones */
  tapZonesEnabled: boolean;
  /** Ergonomics & screen */
  oneHandedMode: 'off' | 'right' | 'left';
  preferDesktopLayout?: boolean;
  cardFontScalePct: number; // 80..160
  keepScreenAwake: boolean;
  immersiveStudyMode: boolean;
  hapticsIntensity: MobileHapticsIntensity;
  orientationLock: 'auto' | 'portrait' | 'landscape';
  /** Audio & offline media */
  autoPlayAudio: boolean;
  defaultAudioSpeed: number; // 0.75 | 0.85 | 1.0 | 1.15 | 1.25
  offlineMediaCacheEnabled: boolean;
  downloadMediaWifiOnly: boolean;
  maxMediaCacheMb: number;
  /** Notifications & sync */
  dailyReminderEnabled: boolean;
  dailyReminderTime: string; // HH:MM
  streakSaverAlert: boolean;
  autoSyncOnOpen: boolean;
  autoSyncOnBackground: boolean;
  syncWifiOnly: boolean;
}

export interface DesktopAppSettings {
  minimizeToTray: boolean;
  launchAtStartup: boolean;
  globalQuickAddShortcut: string;
  windowZoomPct: number;
  autoSyncOnLaunch: boolean;
  autoSyncOnClose: boolean;
  localBackupBeforeSync: boolean;
}

export interface DownloadArtifactItem {
  filename: string;
  platform: 'android' | 'windows' | 'macos' | 'linux' | 'other';
  label: string;
  version: string;
  sizeBytes: number;
  updatedAt: number;
  downloadUrl: string;
}

export type SettingsDomain =
  | 'ui'
  | 'profile'
  | 'gamification'
  | 'studyTools'
  | 'mobile'
  | 'desktop';

export type SettingsSectionTimestamps = Partial<Record<SettingsDomain, number>>;

export interface UserSettings {
  appName: string;
  userName: string;
  greetingTitle: string;
  studyNowLabel: string;
  uiMode: UIMode;
  themeName: string;
  themeMode: ThemeMode;
  reviewerDockMode: ReviewerDockMode;
  sidebarCollapsed: boolean;
  wallpaperLight: string;
  wallpaperDark: string;
  surfaceBlur: number;
  surfaceOpacity: number;
  borderRadius: number;
  desiredRetention: number;
  autoPlayAudio: boolean;
  showRemainingCounts: boolean;
  pomodoroWorkMinutes: number;
  pomodoroBreakMinutes: number;
  bentoWidgets: BentoWidgetPlacement[];
  customThemes: Record<string, ThemeDefinition>;
  gamification: GamificationState;
  // Kortex Full Studio Settings:
  iconStyle?: 'minimal' | 'emoji';
  settingsComplexity?: 'simple' | 'advanced';
  language?: AppLanguage;
  profile?: ProfileSettings;
  syncPolicy?: SyncPolicySettings;
  immersion?: ImmersionSettings;
  typography?: TypographySettings;
  menuStyle?: MenuStyleSettings;
  sidebarStyle?: SidebarStyleSettings;
  overviewStyle?: OverviewStyleSettings;
  reviewerStyle?: ReviewerStyleSettings;
  studyTools?: StudyToolsSettings;
  komeSettings?: KomeSettings;
  galleryAssets?: GalleryAssetItem[];
  mobileSettings?: MobileAppSettings;
  desktopSettings?: DesktopAppSettings;
  sectionUpdatedAt?: SettingsSectionTimestamps;
  updatedAt: number;
  usn: number;
}

export interface HeatmapDay {
  date: string; // YYYY-MM-DD
  count: number;
  durationMs: number;
}

export interface StudyDashboardStats {
  studiedToday: number;
  timeTodayMs: number;
  paceSecondsPerCard: number;
  trueRetentionPct: number;
  currentStreakDays: number;
  longestStreakDays: number;
  studiedThisWeek: number;
  heatmap: HeatmapDay[];
  sparklines7d?: {
    studied: number[];
    timeMinutes: number[];
    paceSeconds: number[];
    retentionPct: number[];
  };
  maturityBreakdown: {
    newCards: number;
    learningCards: number;
    youngCards: number;
    matureCards: number;
  };
}

export interface SyncChangeset {
  decks: Deck[];
  deckConfigs?: DeckConfig[];
  notetypes: Notetype[];
  notes: Note[];
  cards: Card[];
  revlogs: ReviewLogEntry[];
  hashiNotes: HashiNote[];
  settings?: UserSettings;
}

export interface SyncPushRequest {
  clientId: string;
  lastSyncUsn: number;
  changes: SyncChangeset;
}

export interface SyncPullResponse {
  serverUsn: number;
  serverTime: number;
  changes: SyncChangeset;
  mediaManifest: Array<{ filename: string; sha1: string; size: number }>;
}

export interface ApkgImportResult {
  importedDecks: number;
  importedNotetypes: number;
  importedNotes: number;
  importedCards: number;
  importedMedia: number;
  skippedDuplicates: number;
  packageVersion: 'legacy1' | 'legacy2' | 'anki21b' | 'csv';
}

export interface AnkiWebSyncStatus {
  connected: boolean;
  username: string;
  lastSyncAt: number;
  lastDirection: 'pull' | 'push' | '';
  cooldownRemainingSec: number;
  availableOnServer: boolean;
}

export type SocialLeagueTier =
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'sapphire'
  | 'ruby'
  | 'emerald'
  | 'amethyst'
  | 'pearl'
  | 'obsidian'
  | 'diamond';

export interface SocialProfileSummary {
  userId: string;
  username: string;
  handle: string;
  displayName: string;
  avatarUrl: string;
  bannerUrl: string;
  bio: string;
  isPublic: boolean;
  league: SocialLeagueTier;
  joinedAt: number;
  followingCount: number;
  followersCount: number;
  isFollowing: boolean;
  isMe: boolean;
  stats: {
    currentStreakDays: number;
    longestStreakDays: number;
    studiedToday: boolean;
    totalXp: number;
    weeklyXp: number;
    trueRetentionPct: number;
    totalReviews: number;
    matureCards: number;
  };
  heatmap90d: HeatmapDay[];
}

export interface FriendStreakEntry {
  friendUserId: string;
  handle: string;
  displayName: string;
  avatarUrl: string;
  league: SocialLeagueTier;
  friendStreakDays: number;
  friendCurrentStreakDays: number;
  studiedTodayFriend: boolean;
  studiedTodayMe: boolean;
  weeklyXp: number;
}

export interface SocialLeaderboardEntry {
  rank: number;
  userId: string;
  handle: string;
  displayName: string;
  avatarUrl: string;
  league: SocialLeagueTier;
  weeklyXp: number;
  currentStreakDays: number;
  isMe: boolean;
}

export interface SocialNudgeEntry {
  id: string;
  fromUserId: string;
  fromHandle: string;
  fromDisplayName: string;
  fromAvatarUrl: string;
  kind: 'encourage' | 'congrats' | 'streak_alert';
  message: string;
  seen: boolean;
  createdAt: number;
}

export interface SocialOverviewResponse {
  me: SocialProfileSummary;
  friendStreaks: FriendStreakEntry[];
  weeklyLeaderboard: SocialLeaderboardEntry[];
  nudges: SocialNudgeEntry[];
  following: Array<{
    userId: string;
    handle: string;
    displayName: string;
    avatarUrl: string;
    league: SocialLeagueTier;
    currentStreakDays: number;
    studiedToday: boolean;
  }>;
  followers: Array<{
    userId: string;
    handle: string;
    displayName: string;
    avatarUrl: string;
    isFollowingBack: boolean;
  }>;
}

export interface BugReportItem {
  id: string;
  userId: string;
  username: string;
  category: string;
  title: string;
  description: string;
  pageUrl: string;
  userAgent: string;
  status: 'open' | 'resolved';
  createdAt: number;
}

export interface SharedDeckSummary {
  code: string;
  ownerUserId: string;
  ownerName: string;
  deckId: string;
  deckName: string;
  title: string;
  description: string;
  defaultParentPrefix: string;
  includeSubdecks: boolean;
  isPublic: boolean;
  installCount: number;
  deckCount: number;
  noteCount: number;
  cardCount: number;
  mediaCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface SharedDeckImportResult {
  ok: boolean;
  shareCode: string;
  primaryDeckId: string;
  primaryDeckName: string;
  createdDecks: number;
  importedNotes: number;
  skippedDuplicateNotes: number;
  importedCards: number;
  linkedMediaFiles: number;
  installCount: number;
}

