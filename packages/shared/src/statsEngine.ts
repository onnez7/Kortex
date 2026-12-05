import { computeCardRetrievability } from './fsrsEngine.js';
import { getEndOfStudyDayMs, getStartOfStudyDayMs } from './schedulerV3.js';
import type {
  AppLanguage,
  Card,
  Deck,
  HeatmapDay,
  Note,
  PrepPlan,
  ReviewLogEntry,
  StudyDashboardStats,
} from './types.js';

export interface TrueRetentionPeriod {
  label: string;
  youngPass: number;
  youngTotal: number;
  youngPct: number | null;
  maturePass: number;
  matureTotal: number;
  maturePct: number | null;
  totalPct: number | null;
}

export interface FullAnkiStatsReport {
  today: {
    studied: number;
    timeMinutes: number;
    paceSec: number;
    againCount: number;
    hardCount: number;
    goodCount: number;
    easyCount: number;
    learnedCount: number;
    reviewedCount: number;
    relearnedCount: number;
    matureStudiedCount: number;
  };
  futureDue: Array<{
    dayOffset: number;
    dateLabel: string;
    youngDue: number;
    matureDue: number;
    backlogOverdue: number;
  }>;
  reviewsHistory: Array<{
    date: string;
    learning: number;
    young: number;
    mature: number;
    relearning: number;
    minutes: number;
  }>;
  cardCounts: {
    newCards: number;
    learningCards: number;
    youngCards: number;
    matureCards: number;
    suspendedCards: number;
    buriedCards: number;
    totalCards: number;
  };
  intervalBuckets: Array<{ bucketLabel: string; count: number }>;
  stabilityBuckets: Array<{ bucketLabel: string; count: number }>;
  difficultyBuckets: Array<{ bucketLabel: string; count: number }>;
  retrievabilityBuckets: Array<{ bucketLabel: string; count: number }>;
  averageRetrievabilityPct: number;
  estimatedKnowledgeCards: number;
  hourlyBreakdown: Array<{ hour: number; reviews: number; passRatePct: number }>;
  answerButtons: {
    learning: [number, number, number, number];
    young: [number, number, number, number];
    mature: [number, number, number, number];
  };
  trueRetentionTable: TrueRetentionPeriod[];
  addedHistory: Array<{ periodLabel: string; count: number }>;
}

function formatDayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

/**
 * DST-safe local day shift relative to a study-day start timestamp.
 */
function shiftStudyDayMs(studyDayStartMs: number, deltaDays: number): number {
  const d = new Date(studyDayStartMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + deltaDays, d.getHours(), 0, 0, 0).getTime();
}

function isMatureReviewLog(r: ReviewLogEntry): boolean {
  if (typeof r.scheduledDaysBefore === 'number') {
    return r.scheduledDaysBefore >= 21;
  }
  return r.elapsedDays >= 21;
}

const RETENTION_LABELS: Record<
  AppLanguage,
  {
    today: string;
    yesterday: string;
    last7d: string;
    last30d: string;
    lastYear: string;
    allTime: string;
    weekdays: [string, string, string, string, string, string, string];
  }
> = {
  'pt-BR': {
    today: 'Hoje',
    yesterday: 'Ontem',
    last7d: 'Últimos 7 dias',
    last30d: 'Últimos 30 dias',
    lastYear: 'Último ano',
    allTime: 'Sempre',
    weekdays: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
  },
  en: {
    today: 'Today',
    yesterday: 'Yesterday',
    last7d: 'Last 7 days',
    last30d: 'Last 30 days',
    lastYear: 'Last year',
    allTime: 'All time',
    weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  },
  'es-ES': {
    today: 'Hoy',
    yesterday: 'Ayer',
    last7d: 'Últimos 7 días',
    last30d: 'Últimos 30 días',
    lastYear: 'Último año',
    allTime: 'Siempre',
    weekdays: ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'],
  },
  'fr-FR': {
    today: 'Aujourd’hui',
    yesterday: 'Hier',
    last7d: '7 derniers jours',
    last30d: '30 derniers jours',
    lastYear: 'Dernière année',
    allTime: 'Toujours',
    weekdays: ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'],
  },
  'de-DE': {
    today: 'Heute',
    yesterday: 'Gestern',
    last7d: 'Letzte 7 Tage',
    last30d: 'Letzte 30 Tage',
    lastYear: 'Letztes Jahr',
    allTime: 'Gesamt',
    weekdays: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
  },
  'zh-CN': {
    today: '今天',
    yesterday: '昨天',
    last7d: '最近 7 天',
    last30d: '最近 30 天',
    lastYear: '最近一年',
    allTime: '全部',
    weekdays: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
  },
  'ja-JP': {
    today: '今日',
    yesterday: '昨日',
    last7d: '過去7日間',
    last30d: '過去30日間',
    lastYear: '過去1年',
    allTime: '全期間',
    weekdays: ['日', '月', '火', '水', '木', '金', '土'],
  },
  'ko-KR': {
    today: '오늘',
    yesterday: '어제',
    last7d: '최근 7일',
    last30d: '최근 30일',
    lastYear: '최근 1년',
    allTime: '전체',
    weekdays: ['일', '월', '화', '수', '목', '금', '토'],
  },
};

/**
 * Computes Bento Dashboard stats + 7-day Sparklines for Kortex Expressive widgets.
 */
export function computeDashboardAndSparklineStats(
  revlogs: ReviewLogEntry[],
  activeCards: Card[],
  nowMs = Date.now(),
  rolloverHour = 4
): StudyDashboardStats {
  const startOfToday = getStartOfStudyDayMs(nowMs, rolloverHour);
  const startOfWeek = shiftStudyDayMs(startOfToday, -6);

  let studiedToday = 0;
  let timeTodayMs = 0;
  let studiedThisWeek = 0;
  let reviewTotal = 0;
  let reviewPassed = 0;

  const dayBuckets = new Map<
    string,
    { count: number; durationMs: number; revTotal: number; revPass: number }
  >();

  for (const r of revlogs) {
    const key = formatDayKey(getStartOfStudyDayMs(r.reviewedAt, rolloverHour));
    const prev = dayBuckets.get(key) || { count: 0, durationMs: 0, revTotal: 0, revPass: 0 };
    prev.count += 1;
    prev.durationMs += r.durationMs;
    if (r.stateBefore === 2) {
      prev.revTotal += 1;
      if (r.rating >= 2) prev.revPass += 1;
    }
    dayBuckets.set(key, prev);

    if (r.reviewedAt >= startOfToday) {
      studiedToday += 1;
      timeTodayMs += r.durationMs;
    }
    if (r.reviewedAt >= startOfWeek) {
      studiedThisWeek += 1;
    }
    if (r.stateBefore === 2) {
      reviewTotal += 1;
      if (r.rating >= 2) reviewPassed += 1;
    }
  }

  const heatmap: HeatmapDay[] = [];
  let longestStreakDays = 0;
  let running = 0;

  for (let i = 364; i >= 0; i--) {
    const dayTs = shiftStudyDayMs(startOfToday, -i);
    const key = formatDayKey(dayTs);
    const bucket = dayBuckets.get(key) || { count: 0, durationMs: 0, revTotal: 0, revPass: 0 };
    heatmap.push({ date: key, count: bucket.count, durationMs: bucket.durationMs });
    if (bucket.count > 0) {
      running += 1;
      if (running > longestStreakDays) longestStreakDays = running;
    } else if (i > 0) {
      running = 0;
    }
  }

  let currentStreakDays = 0;
  for (let i = heatmap.length - 1; i >= 0; i--) {
    if (heatmap[i].count > 0) currentStreakDays += 1;
    else if (i === heatmap.length - 1) continue;
    else break;
  }

  const sparkStudied: number[] = [];
  const sparkTime: number[] = [];
  const sparkPace: number[] = [];
  const sparkRet: number[] = [];
  for (let i = 6; i >= 0; i--) {
    const key = formatDayKey(shiftStudyDayMs(startOfToday, -i));
    const b = dayBuckets.get(key) || { count: 0, durationMs: 0, revTotal: 0, revPass: 0 };
    sparkStudied.push(b.count);
    sparkTime.push(Number((b.durationMs / 60_000).toFixed(1)));
    sparkPace.push(b.count > 0 ? Number((b.durationMs / 1000 / b.count).toFixed(1)) : 0);
    sparkRet.push(b.revTotal > 0 ? Math.round((b.revPass / b.revTotal) * 100) : 100);
  }

  const maturityBreakdown = { newCards: 0, learningCards: 0, youngCards: 0, matureCards: 0 };
  for (const c of activeCards) {
    if (c.deleted) continue;
    if (c.state === 0) maturityBreakdown.newCards += 1;
    else if (c.state === 1 || c.state === 3) maturityBreakdown.learningCards += 1;
    else if (c.scheduledDays >= 21 || c.stability >= 21) maturityBreakdown.matureCards += 1;
    else maturityBreakdown.youngCards += 1;
  }

  return {
    studiedToday,
    timeTodayMs,
    paceSecondsPerCard:
      studiedToday > 0 ? Number((timeTodayMs / 1000 / studiedToday).toFixed(1)) : 0,
    trueRetentionPct:
      reviewTotal > 0 ? Number(((reviewPassed / reviewTotal) * 100).toFixed(1)) : 100,
    currentStreakDays,
    longestStreakDays: Math.max(longestStreakDays, currentStreakDays),
    studiedThisWeek,
    heatmap,
    sparklines7d: {
      studied: sparkStudied,
      timeMinutes: sparkTime,
      paceSeconds: sparkPace,
      retentionPct: sparkRet,
    },
    maturityBreakdown,
  };
}

/**
 * Computes all 12 Official Anki Statistics Charts (`stats.proto`) for a deck or whole collection.
 */
export function computeFullAnkiStats(params: {
  cards: Card[];
  notes: Note[];
  decks: Deck[];
  revlogs: ReviewLogEntry[];
  scopeDeckId?: string | null;
  rangeDays?: 30 | 90 | 365 | 9999;
  nowMs?: number;
  rolloverHour?: number;
  language?: AppLanguage;
}): FullAnkiStatsReport {
  const {
    cards,
    decks,
    notes,
    revlogs,
    scopeDeckId = null,
    rangeDays = 30,
    nowMs = Date.now(),
    rolloverHour = 4,
    language = 'pt-BR',
  } = params;
  const labels = RETENTION_LABELS[language] || RETENTION_LABELS['pt-BR'];
  const startOfToday = getStartOfStudyDayMs(nowMs, rolloverHour);
  const endOfToday = getEndOfStudyDayMs(nowMs, rolloverHour);

  let allowedDeckIds: Set<string> | null = null;
  if (scopeDeckId) {
    const target = decks.find((d) => d.id === scopeDeckId);
    if (target) {
      allowedDeckIds = new Set(
        decks
          .filter((d) => !d.deleted && (d.id === target.id || d.name.startsWith(`${target.name}::`)))
          .map((d) => d.id)
      );
    }
  }

  const scopedCards = cards.filter(
    (c) => !c.deleted && (!allowedDeckIds || allowedDeckIds.has(c.deckId))
  );
  const cardById = new Map(scopedCards.map((c) => [c.id, c]));
  const scopedRevlogs = revlogs.filter(
    (r) => !allowedDeckIds || allowedDeckIds.has(r.deckId) || cardById.has(r.cardId)
  );

  // 1. Today Summary
  const todayLogs = scopedRevlogs.filter((r) => r.reviewedAt >= startOfToday);
  let todayMs = 0;
  const ratingCounts = [0, 0, 0, 0];
  let learnedCount = 0;
  let reviewedCount = 0;
  let relearnedCount = 0;
  let matureStudiedCount = 0;

  for (const r of todayLogs) {
    todayMs += r.durationMs;
    ratingCounts[Math.max(0, Math.min(3, r.rating - 1))] += 1;
    if (r.stateBefore === 0 || r.stateBefore === 1) learnedCount += 1;
    else if (r.stateBefore === 2) {
      reviewedCount += 1;
      if (isMatureReviewLog(r)) matureStudiedCount += 1;
    } else if (r.stateBefore === 3) {
      relearnedCount += 1;
    }
  }

  // 2. Future Due Forecast — Single-pass O(N) instead of O(days * N)
  const forecastHorizon = Math.min(rangeDays === 9999 ? 90 : rangeDays, 90);
  const futureDue: FullAnkiStatsReport['futureDue'] = [];
  const dayStarts: number[] = [];
  for (let d = 0; d < forecastHorizon; d++) {
    const dayStart = shiftStudyDayMs(startOfToday, d);
    dayStarts.push(dayStart);
    const dt = new Date(dayStart);
    futureDue.push({
      dayOffset: d,
      dateLabel: `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`,
      youngDue: 0,
      matureDue: 0,
      backlogOverdue: 0,
    });
  }
  const horizonEndMs = shiftStudyDayMs(startOfToday, forecastHorizon) - 1;

  for (const c of scopedCards) {
    if (c.suspended || c.buried || c.state === 0) continue;
    if (c.due < startOfToday) {
      futureDue[0].backlogOverdue += 1;
      continue;
    }
    if (c.due > horizonEndMs) continue;
    let offset = Math.floor((c.due - startOfToday) / 86_400_000);
    // Correct boundary around DST transitions
    while (offset + 1 < forecastHorizon && c.due >= dayStarts[offset + 1]) offset++;
    while (offset > 0 && c.due < dayStarts[offset]) offset--;
    if (offset >= 0 && offset < forecastHorizon) {
      if (c.scheduledDays >= 21 || c.stability >= 21) futureDue[offset].matureDue += 1;
      else futureDue[offset].youngDue += 1;
    }
  }

  // 3. Reviews History (stacked by state + minutes) — aligned with study day rollover
  const historyDays = Math.min(rangeDays, 180);
  const histMap = new Map<
    string,
    { learning: number; young: number; mature: number; relearning: number; durationMs: number }
  >();
  const cutoffHistory = shiftStudyDayMs(startOfToday, -(historyDays - 1));
  for (const r of scopedRevlogs) {
    if (r.reviewedAt < cutoffHistory) continue;
    const k = formatDayKey(getStartOfStudyDayMs(r.reviewedAt, rolloverHour));
    const b = histMap.get(k) || { learning: 0, young: 0, mature: 0, relearning: 0, durationMs: 0 };
    b.durationMs += r.durationMs;
    if (r.stateBefore === 0 || r.stateBefore === 1) b.learning += 1;
    else if (r.stateBefore === 3) b.relearning += 1;
    else if (isMatureReviewLog(r)) b.mature += 1;
    else b.young += 1;
    histMap.set(k, b);
  }
  const reviewsHistory: FullAnkiStatsReport['reviewsHistory'] = [];
  for (let i = historyDays - 1; i >= 0; i--) {
    const k = formatDayKey(shiftStudyDayMs(startOfToday, -i));
    const b = histMap.get(k) || { learning: 0, young: 0, mature: 0, relearning: 0, durationMs: 0 };
    reviewsHistory.push({
      date: k.slice(5),
      learning: b.learning,
      young: b.young,
      mature: b.mature,
      relearning: b.relearning,
      minutes: Number((b.durationMs / 60_000).toFixed(1)),
    });
  }

  // 4. Card Counts & FSRS Histograms (Intervals, Stability, Difficulty, Retrievability)
  const cardCounts = {
    newCards: 0,
    learningCards: 0,
    youngCards: 0,
    matureCards: 0,
    suspendedCards: 0,
    buriedCards: 0,
    totalCards: scopedCards.length,
  };

  const ivlRanges = [
    { label: '1–3d', max: 3, count: 0 },
    { label: '4–7d', max: 7, count: 0 },
    { label: '8–20d', max: 20, count: 0 },
    { label: '21–60d', max: 60, count: 0 },
    { label: '2–6m', max: 180, count: 0 },
    { label: '6–12m', max: 365, count: 0 },
    { label: '>1y', max: Infinity, count: 0 },
  ];
  const stabRanges = [
    { label: '<3d', max: 3, count: 0 },
    { label: '3–10d', max: 10, count: 0 },
    { label: '11–30d', max: 30, count: 0 },
    { label: '1–3m', max: 90, count: 0 },
    { label: '3–12m', max: 365, count: 0 },
    { label: '>1y', max: Infinity, count: 0 },
  ];
  const diffCounts = new Array(10).fill(0) as number[];
  const retRanges = [
    { label: '<70%', min: 0, max: 0.7, count: 0 },
    { label: '70–80%', min: 0.7, max: 0.8, count: 0 },
    { label: '80–85%', min: 0.8, max: 0.85, count: 0 },
    { label: '85–90%', min: 0.85, max: 0.9, count: 0 },
    { label: '90–95%', min: 0.9, max: 0.95, count: 0 },
    { label: '95–100%', min: 0.95, max: 1.01, count: 0 },
  ];

  let rSum = 0;
  let rCount = 0;

  for (const c of scopedCards) {
    if (c.suspended) cardCounts.suspendedCards += 1;
    else if (c.buried) cardCounts.buriedCards += 1;
    else if (c.state === 0) cardCounts.newCards += 1;
    else if (c.state === 1 || c.state === 3) cardCounts.learningCards += 1;
    else if (c.scheduledDays >= 21 || c.stability >= 21) cardCounts.matureCards += 1;
    else cardCounts.youngCards += 1;

    if (c.state === 2) {
      const ivl = Math.max(1, c.scheduledDays || 1);
      const ivlBucket = ivlRanges.find((b) => ivl <= b.max);
      if (ivlBucket) ivlBucket.count += 1;
    }

    if (c.state !== 0 && c.stability > 0) {
      const sb = stabRanges.find((b) => c.stability <= b.max);
      if (sb) sb.count += 1;

      const dIdx = Math.max(0, Math.min(9, Math.floor((c.difficulty || 5) - 1)));
      diffCounts[dIdx] += 1;

      const r = computeCardRetrievability(c, nowMs);
      rSum += r;
      rCount += 1;
      const rb = retRanges.find((b) => r >= b.min && r < b.max);
      if (rb) rb.count += 1;
    }
  }

  // 5. Hourly Breakdown & Answer Buttons
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, reviews: 0, passed: 0 }));
  const answerButtons: FullAnkiStatsReport['answerButtons'] = {
    learning: [0, 0, 0, 0],
    young: [0, 0, 0, 0],
    mature: [0, 0, 0, 0],
  };

  for (const r of scopedRevlogs) {
    const h = new Date(r.reviewedAt).getHours();
    hourly[h].reviews += 1;
    if (r.rating >= 2) hourly[h].passed += 1;

    const btnIdx = Math.max(0, Math.min(3, r.rating - 1));
    if (r.stateBefore === 0 || r.stateBefore === 1 || r.stateBefore === 3) {
      answerButtons.learning[btnIdx] += 1;
    } else if (isMatureReviewLog(r)) {
      answerButtons.mature[btnIdx] += 1;
    } else {
      answerButtons.young[btnIdx] += 1;
    }
  }

  // 6. True Retention Table
  const makeRetentionRow = (label: string, fromMs: number, toMs: number): TrueRetentionPeriod => {
    let youngPass = 0;
    let youngTotal = 0;
    let maturePass = 0;
    let matureTotal = 0;
    for (const r of scopedRevlogs) {
      if (r.stateBefore !== 2 || r.reviewedAt < fromMs || r.reviewedAt > toMs) continue;
      const passed = r.rating >= 2;
      if (isMatureReviewLog(r)) {
        matureTotal += 1;
        if (passed) maturePass += 1;
      } else {
        youngTotal += 1;
        if (passed) youngPass += 1;
      }
    }
    const tot = youngTotal + matureTotal;
    const pass = youngPass + maturePass;
    return {
      label,
      youngPass,
      youngTotal,
      youngPct: youngTotal > 0 ? Number(((youngPass / youngTotal) * 100).toFixed(1)) : null,
      maturePass,
      matureTotal,
      maturePct: matureTotal > 0 ? Number(((maturePass / matureTotal) * 100).toFixed(1)) : null,
      totalPct: tot > 0 ? Number(((pass / tot) * 100).toFixed(1)) : null,
    };
  };

  const trueRetentionTable: TrueRetentionPeriod[] = [
    makeRetentionRow(labels.today, startOfToday, endOfToday),
    makeRetentionRow(labels.yesterday, shiftStudyDayMs(startOfToday, -1), startOfToday - 1),
    makeRetentionRow(labels.last7d, shiftStudyDayMs(startOfToday, -6), endOfToday),
    makeRetentionRow(labels.last30d, shiftStudyDayMs(startOfToday, -29), endOfToday),
    makeRetentionRow(labels.lastYear, shiftStudyDayMs(startOfToday, -364), endOfToday),
    makeRetentionRow(labels.allTime, 0, endOfToday),
  ];

  // 7. Added Cards History (last 8 weeks) using createdAt ?? updatedAt
  const noteIdsInScope = new Set(scopedCards.map((c) => c.noteId));
  const scopedNotes = notes.filter((n) => !n.deleted && noteIdsInScope.has(n.id));
  const addedHistory: Array<{ periodLabel: string; count: number }> = [];
  for (let w = 7; w >= 0; w--) {
    const wStart = shiftStudyDayMs(startOfToday, -(w + 1) * 7 + 1);
    const wEnd = shiftStudyDayMs(startOfToday, -w * 7 + 1) - 1;
    const cnt = scopedNotes.filter((n) => {
      const ts = n.createdAt ?? n.updatedAt;
      return ts >= wStart && ts <= wEnd;
    }).length;
    const d = new Date(wStart);
    addedHistory.push({
      periodLabel: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`,
      count: cnt,
    });
  }

  return {
    today: {
      studied: todayLogs.length,
      timeMinutes: Number((todayMs / 60_000).toFixed(1)),
      paceSec: todayLogs.length > 0 ? Number((todayMs / 1000 / todayLogs.length).toFixed(1)) : 0,
      againCount: ratingCounts[0],
      hardCount: ratingCounts[1],
      goodCount: ratingCounts[2],
      easyCount: ratingCounts[3],
      learnedCount,
      reviewedCount,
      relearnedCount,
      matureStudiedCount,
    },
    futureDue,
    reviewsHistory,
    cardCounts,
    intervalBuckets: ivlRanges.map((b) => ({ bucketLabel: b.label, count: b.count })),
    stabilityBuckets: stabRanges.map((b) => ({ bucketLabel: b.label, count: b.count })),
    difficultyBuckets: diffCounts.map((count, i) => ({
      bucketLabel: `${(i + 1) * 10}%`,
      count,
    })),
    retrievabilityBuckets: retRanges.map((b) => ({ bucketLabel: b.label, count: b.count })),
    averageRetrievabilityPct: rCount > 0 ? Number(((rSum / rCount) * 100).toFixed(1)) : 100,
    estimatedKnowledgeCards: Math.round(rSum),
    hourlyBreakdown: hourly.map((h) => ({
      hour: h.hour,
      reviews: h.reviews,
      passRatePct: h.reviews > 0 ? Math.round((h.passed / h.reviews) * 100) : 0,
    })),
    answerButtons,
    trueRetentionTable,
    addedHistory,
  };
}

/**
 * Simulates daily review workload over `days` given desired retention & new cards/day.
 */
export function simulateFsrsWorkload(params: {
  existingCards: Card[];
  newPerDay: number;
  desiredRetention: number;
  days?: number;
}): Array<{ day: number; reviews: number; minutesEstimated: number }> {
  const days = Math.max(7, Math.min(365, params.days ?? 30));
  const ret = Math.max(0.7, Math.min(0.97, params.desiredRetention));
  const workloadMultiplier = Math.max(0.45, Math.min(3.4, Math.log(0.9) / Math.log(ret)));
  const activeReviewCount = params.existingCards.filter((c) => !c.deleted && c.state !== 0).length;

  const out: Array<{ day: number; reviews: number; minutesEstimated: number }> = [];
  let learnedPool = activeReviewCount;

  for (let d = 1; d <= days; d++) {
    learnedPool += params.newPerDay;
    const baseDailyFromPool = learnedPool * 0.065 * workloadMultiplier;
    const newLearningEcho = params.newPerDay * 1.8;
    const reviews = Math.round(baseDailyFromPool + newLearningEcho);
    out.push({
      day: d,
      reviews,
      minutesEstimated: Number(((reviews * 8.5) / 60).toFixed(1)),
    });
  }
  return out;
}

/**
 * Prep Station exam pace calculator:
 * Computes required daily New cards & daily Reviews to finish all selected decks before `examDate - bufferDays`.
 */
export function calculatePrepPlanPace(
  plan: PrepPlan,
  cards: Card[],
  decks: Deck[],
  nowMs = Date.now(),
  language: AppLanguage = 'pt-BR'
): {
  daysRemaining: number;
  effectiveStudyDays: number;
  totalCards: number;
  unseenCards: number;
  masteredCards: number;
  suspendedCardsCount: number;
  requiredNewPerDay: number;
  estimatedReviewsPerDay: number;
  masteryPct: number;
  weeklyProjection: Array<{
    dayLabel: string;
    totalLoad: number;
    newCards: number;
    reviewCards: number;
  }>;
  status: 'on_track' | 'tight' | 'overdue' | 'completed';
} {
  const labels = RETENTION_LABELS[language] || RETENTION_LABELS['pt-BR'];
  const targetDeckNames = decks
    .filter((d) => plan.deckIds.includes(d.id))
    .map((d) => d.name);

  const relevantDeckIds = new Set(
    decks
      .filter(
        (d) =>
          plan.deckIds.includes(d.id) ||
          targetDeckNames.some((name) => d.name.startsWith(`${name}::`))
      )
      .map((d) => d.id)
  );

  const rawScoped = cards.filter((c) => !c.deleted && relevantDeckIds.has(c.deckId));
  const suspendedCardsCount = rawScoped.filter((c) => c.suspended).length;
  const planCards = plan.includeSuspended
    ? rawScoped
    : rawScoped.filter((c) => !c.suspended);
  const unseenCards = planCards.filter((c) => c.state === 0).length;
  const masteredCards = planCards.filter(
    (c) => c.state === 2 && (c.stability >= 14 || c.scheduledDays >= 14)
  ).length;

  const parsedExamTs = plan.examDate ? new Date(`${plan.examDate}T23:59:59`).getTime() : Number.NaN;
  const examTs = Number.isFinite(parsedExamTs) ? parsedExamTs : nowMs + 30 * 86_400_000;
  const daysRemaining = Math.ceil((examTs - nowMs) / 86_400_000);
  const effectiveStudyDays = Math.max(1, daysRemaining - Math.max(0, plan.bufferDays || 0));
  const requiredNewPerDay = Math.ceil(unseenCards / effectiveStudyDays);
  const learnedPoolBase = Math.max(0, planCards.length - unseenCards);
  const estimatedReviewsPerDay = Math.round(
    requiredNewPerDay * 2.3 + learnedPoolBase * 0.08
  );
  const masteryPct =
    planCards.length > 0
      ? Math.min(
          100,
          Math.round(
            ((masteredCards + (planCards.length - unseenCards - masteredCards) * 0.5) /
              planCards.length) *
              100
          )
        )
      : 100;

  const weeklyProjection: Array<{
    dayLabel: string;
    totalLoad: number;
    newCards: number;
    reviewCards: number;
  }> = [];
  let remainingUnseen = unseenCards;
  let pool = learnedPoolBase;
  for (let i = 0; i < 7; i++) {
    const dt = new Date(nowMs + i * 86_400_000);
    const inBuffer = daysRemaining >= 0 && daysRemaining - i <= Math.max(0, plan.bufferDays || 0);
    const dayNew = inBuffer ? 0 : Math.min(remainingUnseen, requiredNewPerDay);
    remainingUnseen = Math.max(0, remainingUnseen - dayNew);
    pool += dayNew;
    const dayRev = Math.round(pool * 0.085 + dayNew * 1.7);
    weeklyProjection.push({
      dayLabel: i === 0 ? labels.today : labels.weekdays[dt.getDay()],
      newCards: dayNew,
      reviewCards: dayRev,
      totalLoad: dayNew + dayRev,
    });
  }

  let status: 'on_track' | 'tight' | 'overdue' | 'completed' = 'on_track';
  if (unseenCards === 0 && masteryPct >= 85) status = 'completed';
  else if (daysRemaining < 0) status = 'overdue';
  else if (requiredNewPerDay > 60) status = 'tight';

  return {
    daysRemaining,
    effectiveStudyDays,
    totalCards: planCards.length,
    unseenCards,
    masteredCards,
    suspendedCardsCount,
    requiredNewPerDay,
    estimatedReviewsPerDay,
    masteryPct,
    weeklyProjection,
    status,
  };
}
