import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card as FsrsCard,
  type Grade,
  type RecordLog,
} from 'ts-fsrs';
import type {
  AppLanguage,
  Card,
  CardState,
  DeckConfig,
  GamificationState,
  ReviewLogEntry,
  ReviewRating,
} from './types.js';
import { getLanguagePack } from './i18n.js';

export interface SchedulingPreview {
  rating: ReviewRating;
  label: string;
  intervalText: string;
  dueTimestamp: number;
  nextState: CardState;
  nextStepIndex: number;
}

export function createDefaultDeckConfig(nowMs = Date.now()): DeckConfig {
  return {
    id: 'preset-default',
    name: 'Default',
    newPerDay: 25,
    reviewsPerDay: 200,
    newIgnoreReviewLimit: false,
    limitsStartFromTop: false,
    learningSteps: '1m 10m',
    graduatingIntervalDays: 1,
    easyIntervalDays: 4,
    relearningSteps: '10m',
    minimumLapseIntervalDays: 1,
    leechThreshold: 8,
    leechAction: 'tag_only',
    newGatherOrder: 'deck',
    newSortOrder: 'template_then_gather',
    newMix: 'mix',
    interdayLearningMix: 'mix',
    reviewSortOrder: 'due_date_random',
    buryNewSiblings: false,
    buryReviewSiblings: false,
    buryInterdayLearningSiblings: false,
    desiredRetention: 0.9,
    fsrsWeights: [],
    easyDays: {
      0: 'normal',
      1: 'normal',
      2: 'normal',
      3: 'normal',
      4: 'normal',
      5: 'normal',
      6: 'normal',
    },
    maxAnswerSeconds: 60,
    showTimer: false,
    stopTimerOnAnswer: false,
    autoShowAnswerSeconds: 0,
    autoGradeSeconds: 0,
    autoGradeAction: 'remind',
    disableAutoplayAudio: false,
    skipQuestionWhenReplaying: false,
    waitForAudioBeforeAnswer: false,
    collapseTimeMinutes: 20,
    updatedAt: nowMs,
    usn: 0,
  };
}

/**
 * Parses Anki step strings like "1m 10m", "30s 5m 1h 1d", "15m" into milliseconds.
 * Explicitly returns `[]` when `stepsStr` is empty/whitespace so FSRS short-term scheduling can take over.
 */
export function parseStepsToMs(stepsStr?: string, fallbackMs: number[] = [60_000, 600_000]): number[] {
  if (stepsStr === undefined || stepsStr === null) return fallbackMs;
  if (!stepsStr.trim()) return [];
  const tokens = stepsStr.trim().split(/[\s,]+/).filter(Boolean);
  const out: number[] = [];
  for (const tok of tokens) {
    const match = /^(\d+(?:\.\d+)?)\s*(s|m|h|d)?$/i.exec(tok);
    if (!match) continue;
    const val = parseFloat(match[1]);
    if (!Number.isFinite(val) || val <= 0) continue;
    const unit = (match[2] || 'm').toLowerCase();
    const mult =
      unit === 's' ? 1_000 : unit === 'h' ? 3_600_000 : unit === 'd' ? 86_400_000 : 60_000;
    out.push(Math.round(val * mult));
  }
  return out.length > 0 ? out : fallbackMs;
}

function toFsrsCard(card: Card, now: Date): FsrsCard {
  const base = createEmptyCard(now);
  return {
    ...base,
    due: new Date(card.due || now.getTime()),
    stability: card.stability || 0,
    difficulty: card.difficulty || 0,
    elapsed_days: card.elapsedDays || 0,
    scheduled_days: card.scheduledDays || 0,
    reps: card.reps || 0,
    lapses: card.lapses || 0,
    state: (card.state ?? 0) as State,
    last_review: card.lastReview ? new Date(card.lastReview) : undefined,
  };
}

const INTERVAL_UNITS: Record<AppLanguage, { mo: string; y: string; d: string; h: string; m: string }> = {
  'pt-BR': { m: 'm', h: 'h', d: 'd', mo: 'mês', y: 'a' },
  en: { m: 'm', h: 'h', d: 'd', mo: 'mo', y: 'y' },
  'es-ES': { m: 'm', h: 'h', d: 'd', mo: 'mes', y: 'a' },
  'fr-FR': { m: 'm', h: 'h', d: 'j', mo: 'mois', y: 'an' },
  'de-DE': { m: 'm', h: 'Std', d: 'T', mo: 'Mon', y: 'J' },
  'zh-CN': { m: '分', h: '时', d: '天', mo: '个月', y: '年' },
  'ja-JP': { m: '分', h: '時間', d: '日', mo: 'ヶ月', y: '年' },
  'ko-KR': { m: '분', h: '시간', d: '일', mo: '개월', y: '년' },
};

export function formatIntervalHuman(deltaMs: number, language: AppLanguage = 'pt-BR'): string {
  const u = INTERVAL_UNITS[language] || INTERVAL_UNITS['pt-BR'];
  const totalSeconds = Math.max(1, Math.round(deltaMs / 1000));
  if (totalSeconds < 60) return `<1${u.m}`;
  const minutes = totalSeconds / 60;
  if (minutes < 60) return `${Math.round(minutes)}${u.m}`;
  const hours = minutes / 60;
  if (hours < 24) return `${Math.round(hours)}${u.h}`;
  const days = hours / 24;
  if (days < 30) return `${Math.max(1, Math.round(days))}${u.d}`;
  const months = days / 30.4375;
  if (months < 12) return `${months.toFixed(1).replace(/\.0$/, '')}${u.mo}`;
  const years = days / 365.25;
  return `${years.toFixed(1).replace(/\.0$/, '')}${u.y}`;
}

function createScheduler(desiredRetention = 0.9, customWeights?: number[], enableFuzz = false) {
  const safeRetention = Math.max(0.7, Math.min(0.97, desiredRetention || 0.9));
  const validWeights =
    Array.isArray(customWeights) &&
    (customWeights.length === 19 || customWeights.length === 21) &&
    customWeights.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? customWeights
      : undefined;
  const params = generatorParameters({
    request_retention: safeRetention,
    enable_fuzz: enableFuzz,
    enable_short_term: true,
    ...(validWeights ? { w: validWeights } : {}),
  });
  return fsrs(params);
}

/**
 * Computes current memory retrievability R (0..1) using FSRS-5/6 power-law forgetting curve.
 * Automatically honors FSRS-6 trainable decay (`w[20]`) when 21 weights are provided.
 */
export function computeCardRetrievability(
  card: Card,
  nowMs = Date.now(),
  weights?: number[]
): number {
  if (card.state === 0 || card.stability <= 0) return 0;
  const lastMs = card.lastReview || nowMs;
  const elapsedDays = Math.max(0, (nowMs - lastMs) / 86_400_000);
  const decay =
    Array.isArray(weights) && weights.length === 21 && Number.isFinite(weights[20]) && weights[20] > 0
      ? -weights[20]
      : -0.5;
  const factor = Math.pow(0.9, 1 / decay) - 1;
  const r = Math.pow(1 + factor * (elapsedDays / Math.max(0.1, card.stability)), decay);
  return Math.max(0, Math.min(1, r));
}

function adjustIntervalForEasyDays(
  rawDays: number,
  nowMs: number,
  easyDays?: DeckConfig['easyDays']
): number {
  if (!easyDays || rawDays < 3) return rawDays;
  const targetDate = new Date(nowMs + rawDays * 86_400_000);
  const dow = targetDate.getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
  const load = easyDays[dow] || 'normal';
  if (load === 'normal') return rawDays;

  // Shift +/- 1..2 days toward nearest 'normal' weekday, matching Anki Easy Days behavior
  for (const offset of [1, -1, 2, -2]) {
    const candidateDays = Math.max(1, rawDays + offset);
    const candDow = new Date(nowMs + candidateDays * 86_400_000).getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
    if ((easyDays[candDow] || 'normal') === 'normal') {
      return candidateDays;
    }
  }
  return rawDays;
}

interface InternalStepResult {
  nextState: CardState;
  nextStepIndex: number;
  dueTimestamp: number;
  scheduledDays: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  reps: number;
  lapses: number;
}

const GRADE_MAP: Record<ReviewRating, Grade> = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
};

function generateReviewLogId(nowMs: number): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return `${nowMs}-${globalThis.crypto.randomUUID().slice(0, 12)}`;
    }
  } catch {
    // Fallback below
  }
  return `${nowMs}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Exact Anki v3 + FSRS hybrid state transition computed from a pre-evaluated `RecordLog`:
 * - Walks configurable Learning Steps (`1m 10m`) and Relearning Steps (`10m`) cleanly
 * - Supports empty steps (`""`) to let FSRS manage short-term intervals natively
 * - Preserves FSRS `stability` without distorting desiredRetention != 0.9
 * - Guarantees monotonic intervals (Again < Hard < Good < Easy) even with Easy Days active
 */
function computeStepOutcomeFromRecordLog(
  card: Card,
  rating: ReviewRating,
  nowMs: number,
  outcomes: RecordLog,
  config?: Partial<DeckConfig>
): InternalStepResult {
  const fsrsNext = outcomes[GRADE_MAP[rating]].card;

  const learnSteps =
    config?.learningSteps !== undefined
      ? parseStepsToMs(config.learningSteps, [])
      : [60_000, 600_000];
  const relearnSteps =
    config?.relearningSteps !== undefined
      ? parseStepsToMs(config.relearningSteps, [])
      : [600_000];
  const gradDays = Math.max(1, config?.graduatingIntervalDays ?? 1);
  const easyDaysMin = Math.max(gradDays + 1, config?.easyIntervalDays ?? 4);
  const minLapseDays = Math.max(1, config?.minimumLapseIntervalDays ?? 1);

  const stability = Math.max(0.2, Number(fsrsNext.stability.toFixed(4)));
  const difficulty = Math.max(1, Math.min(10, Number(fsrsNext.difficulty.toFixed(4))));
  const reps = (card.reps || 0) + 1;

  // CASE 1: New (0) or Learning (1)
  if (card.state === 0 || card.state === 1) {
    // Empty learningSteps -> pure FSRS scheduling (FSRS-5/6 recommended mode)
    if (learnSteps.length === 0) {
      const nextDue = Math.max(nowMs + 60_000, fsrsNext.due.getTime());
      const nextState = (fsrsNext.state as CardState) ?? (rating >= 3 ? 2 : 1);
      const rawDays =
        nextState === 2 ? Math.max(1, Math.round(fsrsNext.scheduled_days || gradDays)) : 0;
      const adjDays =
        nextState === 2 ? adjustIntervalForEasyDays(rawDays, nowMs, config?.easyDays) : 0;
      return {
        nextState,
        nextStepIndex: 0,
        dueTimestamp: nextState === 2 ? nowMs + adjDays * 86_400_000 : nextDue,
        scheduledDays: adjDays,
        stability,
        difficulty,
        elapsedDays: fsrsNext.elapsed_days,
        reps,
        lapses: card.lapses || 0,
      };
    }

    const steps = learnSteps;
    const curIdx =
      card.state === 0 ? 0 : Math.min(Math.max(0, card.stepIndex ?? 0), steps.length - 1);

    if (rating === 1) {
      return {
        nextState: 1,
        nextStepIndex: 0,
        dueTimestamp: nowMs + steps[0],
        scheduledDays: 0,
        stability,
        difficulty,
        elapsedDays: fsrsNext.elapsed_days,
        reps,
        lapses: card.lapses || 0,
      };
    }

    // Compute graduating interval for Good so Hard can never exceed Good
    const goodGradDays = adjustIntervalForEasyDays(
      Math.max(gradDays, Math.round(outcomes[Rating.Good].card.scheduled_days || gradDays)),
      nowMs,
      config?.easyDays
    );

    if (rating === 2) {
      const rawHardDelay =
        curIdx === 0 && steps.length >= 2
          ? Math.round((steps[0] + steps[1]) / 2)
          : Math.round(steps[curIdx] * 1.5);
      const goodBoundMs =
        curIdx + 1 < steps.length ? steps[curIdx + 1] : goodGradDays * 86_400_000;
      const hardDelay = Math.max(
        steps[0] + 1000,
        Math.min(rawHardDelay, Math.max(steps[curIdx], Math.round(goodBoundMs * 0.9)))
      );
      return {
        nextState: 1,
        nextStepIndex: curIdx,
        dueTimestamp: nowMs + hardDelay,
        scheduledDays: 0,
        stability,
        difficulty,
        elapsedDays: fsrsNext.elapsed_days,
        reps,
        lapses: card.lapses || 0,
      };
    }

    if (rating === 3) {
      const nextIdx = curIdx + 1;
      if (nextIdx < steps.length) {
        return {
          nextState: 1,
          nextStepIndex: nextIdx,
          dueTimestamp: nowMs + steps[nextIdx],
          scheduledDays: 0,
          stability,
          difficulty,
          elapsedDays: fsrsNext.elapsed_days,
          reps,
          lapses: card.lapses || 0,
        };
      }
      // Graduate to Review (state 2) without artificially inflating FSRS stability
      return {
        nextState: 2,
        nextStepIndex: 0,
        dueTimestamp: nowMs + goodGradDays * 86_400_000,
        scheduledDays: goodGradDays,
        stability,
        difficulty,
        elapsedDays: fsrsNext.elapsed_days,
        reps,
        lapses: card.lapses || 0,
      };
    }

    // Rating 4 (Easy) -> Immediate graduation (strictly > goodGradDays)
    const easyRaw = adjustIntervalForEasyDays(
      Math.max(easyDaysMin, Math.round(fsrsNext.scheduled_days || easyDaysMin)),
      nowMs,
      config?.easyDays
    );
    const easyIvl = Math.max(goodGradDays + 1, easyRaw);
    return {
      nextState: 2,
      nextStepIndex: 0,
      dueTimestamp: nowMs + easyIvl * 86_400_000,
      scheduledDays: easyIvl,
      stability,
      difficulty,
      elapsedDays: fsrsNext.elapsed_days,
      reps,
      lapses: card.lapses || 0,
    };
  }

  // CASE 2: Relearning (3)
  if (card.state === 3) {
    if (relearnSteps.length === 0) {
      const nextDue = Math.max(nowMs + 60_000, fsrsNext.due.getTime());
      const nextState = (fsrsNext.state as CardState) ?? (rating >= 3 ? 2 : 3);
      const rawDays =
        nextState === 2 ? Math.max(minLapseDays, Math.round(fsrsNext.scheduled_days || minLapseDays)) : 0;
      const adjDays =
        nextState === 2 ? adjustIntervalForEasyDays(rawDays, nowMs, config?.easyDays) : 0;
      return {
        nextState,
        nextStepIndex: 0,
        dueTimestamp: nextState === 2 ? nowMs + adjDays * 86_400_000 : nextDue,
        scheduledDays: adjDays,
        stability,
        difficulty,
        elapsedDays: fsrsNext.elapsed_days,
        reps,
        lapses: card.lapses || 0,
      };
    }

    const steps = relearnSteps;
    const curIdx = Math.min(Math.max(0, card.stepIndex ?? 0), steps.length - 1);

    if (rating === 1) {
      return {
        nextState: 3,
        nextStepIndex: 0,
        dueTimestamp: nowMs + steps[0],
        scheduledDays: 0,
        stability,
        difficulty,
        elapsedDays: fsrsNext.elapsed_days,
        reps,
        lapses: card.lapses || 0,
      };
    }

    const goodGradDays = adjustIntervalForEasyDays(
      Math.max(minLapseDays, Math.round(outcomes[Rating.Good].card.scheduled_days || stability || minLapseDays)),
      nowMs,
      config?.easyDays
    );

    if (rating === 2) {
      const rawHardDelay =
        curIdx === 0 && steps.length >= 2
          ? Math.round((steps[0] + steps[1]) / 2)
          : Math.round(steps[curIdx] * 1.5);
      const goodBoundMs =
        curIdx + 1 < steps.length ? steps[curIdx + 1] : goodGradDays * 86_400_000;
      const hardDelay = Math.max(
        steps[0] + 1000,
        Math.min(rawHardDelay, Math.max(steps[curIdx], Math.round(goodBoundMs * 0.9)))
      );
      return {
        nextState: 3,
        nextStepIndex: curIdx,
        dueTimestamp: nowMs + hardDelay,
        scheduledDays: 0,
        stability,
        difficulty,
        elapsedDays: fsrsNext.elapsed_days,
        reps,
        lapses: card.lapses || 0,
      };
    }

    if (rating === 3) {
      const nextIdx = curIdx + 1;
      if (nextIdx < steps.length) {
        return {
          nextState: 3,
          nextStepIndex: nextIdx,
          dueTimestamp: nowMs + steps[nextIdx],
          scheduledDays: 0,
          stability,
          difficulty,
          elapsedDays: fsrsNext.elapsed_days,
          reps,
          lapses: card.lapses || 0,
        };
      }
      return {
        nextState: 2,
        nextStepIndex: 0,
        dueTimestamp: nowMs + goodGradDays * 86_400_000,
        scheduledDays: goodGradDays,
        stability,
        difficulty,
        elapsedDays: fsrsNext.elapsed_days,
        reps,
        lapses: card.lapses || 0,
      };
    }

    // Easy from Relearning -> Graduate with bonus strictly > goodGradDays
    const easyRaw = adjustIntervalForEasyDays(
      Math.max(minLapseDays + 1, Math.round((fsrsNext.scheduled_days || stability || 2) * 1.3)),
      nowMs,
      config?.easyDays
    );
    const easyIvl = Math.max(goodGradDays + 1, easyRaw);
    return {
      nextState: 2,
      nextStepIndex: 0,
      dueTimestamp: nowMs + easyIvl * 86_400_000,
      scheduledDays: easyIvl,
      stability,
      difficulty,
      elapsedDays: fsrsNext.elapsed_days,
      reps,
      lapses: card.lapses || 0,
    };
  }

  // CASE 3: Review (state === 2)
  if (rating === 1) {
    const nextLapses = (card.lapses || 0) + 1;
    if (relearnSteps.length > 0) {
      return {
        nextState: 3,
        nextStepIndex: 0,
        dueTimestamp: nowMs + relearnSteps[0],
        scheduledDays: 0,
        stability,
        difficulty,
        elapsedDays: fsrsNext.elapsed_days,
        reps,
        lapses: nextLapses,
      };
    }
    return {
      nextState: 2,
      nextStepIndex: 0,
      dueTimestamp: nowMs + minLapseDays * 86_400_000,
      scheduledDays: minLapseDays,
      stability,
      difficulty,
      elapsedDays: fsrsNext.elapsed_days,
      reps,
      lapses: nextLapses,
    };
  }

  // Review Hard / Good / Easy -> apply Easy Days then enforce strict monotonic ordering (Hard < Good < Easy)
  const rawHard = Math.max(1, Math.round(outcomes[Rating.Hard].card.scheduled_days || stability * 0.8 || 1));
  const rawGood = Math.max(
    rawHard + 1,
    Math.round(outcomes[Rating.Good].card.scheduled_days || stability || rawHard + 1)
  );
  const rawEasy = Math.max(
    rawGood + 1,
    Math.round(outcomes[Rating.Easy].card.scheduled_days || stability * 1.4 || rawGood + 2)
  );

  const adjHard = adjustIntervalForEasyDays(rawHard, nowMs, config?.easyDays);
  const adjGood = Math.max(adjHard + 1, adjustIntervalForEasyDays(rawGood, nowMs, config?.easyDays));
  const adjEasy = Math.max(adjGood + 1, adjustIntervalForEasyDays(rawEasy, nowMs, config?.easyDays));

  const finalDays = rating === 2 ? adjHard : rating === 3 ? adjGood : adjEasy;

  return {
    nextState: 2,
    nextStepIndex: 0,
    dueTimestamp: nowMs + finalDays * 86_400_000,
    scheduledDays: finalDays,
    stability,
    difficulty,
    elapsedDays: fsrsNext.elapsed_days,
    reps,
    lapses: card.lapses || 0,
  };
}

/**
 * Returns the 4 button previews (Again, Hard, Good, Easy) for the Reviewer UI.
 * Computes `scheduler.repeat()` a single time for all 4 ratings.
 */
export function previewCardRatings(
  card: Card,
  desiredRetentionOrConfig: number | Partial<DeckConfig> = 0.9,
  nowMs = Date.now(),
  language: AppLanguage = 'pt-BR'
): Record<ReviewRating, SchedulingPreview> {
  const cfg: Partial<DeckConfig> =
    typeof desiredRetentionOrConfig === 'number'
      ? { desiredRetention: desiredRetentionOrConfig }
      : desiredRetentionOrConfig;

  const now = new Date(nowMs);
  const scheduler = createScheduler(cfg.desiredRetention ?? 0.9, cfg.fsrsWeights, false);
  const outcomes = scheduler.repeat(toFsrsCard(card, now), now);

  const pack = getLanguagePack(language);
  const ratings: ReviewRating[] = [1, 2, 3, 4];
  const result = {} as Record<ReviewRating, SchedulingPreview>;

  for (const r of ratings) {
    const out = computeStepOutcomeFromRecordLog(card, r, nowMs, outcomes, cfg);
    result[r] = {
      rating: r,
      label: pack.ratings[r],
      intervalText: formatIntervalHuman(out.dueTimestamp - nowMs, language),
      dueTimestamp: out.dueTimestamp,
      nextState: out.nextState,
      nextStepIndex: out.nextStepIndex,
    };
  }
  return result;
}

export interface ReviewOutcome {
  updatedCard: Card;
  reviewLog: ReviewLogEntry;
  xpGained: number;
  coinsGained: number;
  becameLeech: boolean;
  leechSuspended: boolean;
}

/**
 * Applies an Anki v3 + FSRS review rating to a card, handles Leech detection,
 * and calculates Kortex XP & coin rewards.
 */
export function applyCardReview(
  card: Card,
  rating: ReviewRating,
  durationMs: number,
  desiredRetentionOrConfig: number | Partial<DeckConfig> = 0.9,
  nowMs = Date.now(),
  usn = 0
): ReviewOutcome {
  const cfg: Partial<DeckConfig> =
    typeof desiredRetentionOrConfig === 'number'
      ? { desiredRetention: desiredRetentionOrConfig }
      : desiredRetentionOrConfig;

  const now = new Date(nowMs);
  const scheduler = createScheduler(cfg.desiredRetention ?? 0.9, cfg.fsrsWeights, true);
  const outcomes = scheduler.repeat(toFsrsCard(card, now), now);
  const out = computeStepOutcomeFromRecordLog(card, rating, nowMs, outcomes, cfg);

  const leechThreshold = Math.max(2, cfg.leechThreshold ?? 8);
  const hadLapseIncrease = out.lapses > (card.lapses || 0);
  const becameLeech =
    hadLapseIncrease &&
    out.lapses >= leechThreshold &&
    (out.lapses - leechThreshold) % Math.max(1, Math.floor(leechThreshold / 2)) === 0;
  const leechSuspended = becameLeech && cfg.leechAction === 'suspend';

  const maxCapMs = Math.max(5, cfg.maxAnswerSeconds ?? 60) * 1000;

  const updatedCard: Card = {
    ...card,
    state: out.nextState,
    stepIndex: out.nextStepIndex,
    due: out.dueTimestamp,
    stability: out.stability,
    difficulty: out.difficulty,
    elapsedDays: out.elapsedDays,
    scheduledDays: out.scheduledDays,
    reps: out.reps,
    lapses: out.lapses,
    lastReview: nowMs,
    suspended: leechSuspended ? true : card.suspended,
    buried: false,
    updatedAt: nowMs,
    usn,
  };

  const reviewLog: ReviewLogEntry = {
    id: generateReviewLogId(nowMs),
    cardId: card.id,
    deckId: card.deckId,
    rating,
    stateBefore: card.state,
    stabilityAfter: updatedCard.stability,
    difficultyAfter: updatedCard.difficulty,
    elapsedDays: out.elapsedDays,
    scheduledDaysBefore: card.scheduledDays || 0,
    scheduledDays: out.scheduledDays,
    durationMs: Math.max(250, Math.min(maxCapMs, durationMs)),
    reviewedAt: nowMs,
    usn,
  };

  const xpByRating: Record<ReviewRating, number> = { 1: 4, 2: 8, 3: 12, 4: 15 };
  const xpGained = xpByRating[rating];
  const coinsGained = rating >= 3 ? 2 : 1;

  return {
    updatedCard,
    reviewLog,
    xpGained,
    coinsGained,
    becameLeech,
    leechSuspended,
  };
}

/**
 * Updates gamification state after a review (Nook Level progression + Companion evolution + Achievements).
 */
export function awardGamificationProgress(
  state: GamificationState,
  xpGained: number,
  coinsGained: number,
  studiedTodayCount: number,
  currentStreakDays = 0
): GamificationState {
  const nextXp = state.nookXp + xpGained;
  const nextLevel = Math.max(1, Math.floor(1 + Math.sqrt(nextXp / 120)));
  const compXp = state.companion.xp + xpGained;
  const compLevel = Math.max(1, Math.floor(1 + Math.sqrt(compXp / 100)));

  const achievements = new Set(state.achievementsEarned);
  if (studiedTodayCount >= 1) achievements.add('first_review');
  if (studiedTodayCount >= state.dailyTarget) achievements.add('daily_special_complete');
  if (studiedTodayCount >= 100) achievements.add('centurion_day');
  if (currentStreakDays >= 7) achievements.add('streak_7');
  if (currentStreakDays >= 30) achievements.add('streak_30');
  if (nextLevel >= 5) achievements.add('nook_level_5');
  if (nextLevel >= 10) achievements.add('nook_level_10');

  return {
    ...state,
    nookXp: nextXp,
    nookLevel: nextLevel,
    coins: state.coins + coinsGained,
    achievementsEarned: Array.from(achievements),
    companion: {
      ...state.companion,
      xp: compXp,
      level: compLevel,
      mood: Math.min(100, state.companion.mood + 2),
      islandTilesUnlocked: Math.max(
        state.companion.islandTilesUnlocked,
        3 + Math.floor(nextLevel * 1.5)
      ),
    },
  };
}

/**
 * Converts imported Anki SQLite `cards` row fields (SM-2 or native Anki FSRS JSON `data`)
 * into a clean Kortex FSRS Card.
 */
export function convertAnkiCardScheduling(params: {
  type: number;
  queue: number;
  due: number;
  ivl: number;
  factor: number;
  reps: number;
  lapses: number;
  flags: number;
  dataJson: string;
  collectionCreatedSecs: number;
  preserveScheduling: boolean;
  nowMs?: number;
}): Pick<
  Card,
  | 'state'
  | 'due'
  | 'stability'
  | 'difficulty'
  | 'elapsedDays'
  | 'scheduledDays'
  | 'reps'
  | 'lapses'
  | 'lastReview'
  | 'flags'
  | 'suspended'
  | 'buried'
> {
  const nowMs = params.nowMs ?? Date.now();
  const safeFlag = ((params.flags ?? 0) & 0b111) as Card['flags'];

  if (!params.preserveScheduling || params.type === 0 || params.reps === 0) {
    return {
      state: 0,
      due: nowMs,
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 0,
      lapses: 0,
      lastReview: null,
      flags: safeFlag,
      suspended: params.queue === -1,
      buried: params.queue === -2 || params.queue === -3,
    };
  }

  let fsrsS: number | undefined;
  let fsrsD: number | undefined;
  let lastReviewSecs: number | undefined;
  if (params.dataJson && params.dataJson.startsWith('{')) {
    try {
      const parsed = JSON.parse(params.dataJson) as { s?: number; d?: number; lrt?: number };
      if (typeof parsed.s === 'number' && parsed.s > 0) fsrsS = parsed.s;
      if (typeof parsed.d === 'number' && parsed.d > 0) fsrsD = parsed.d;
      if (typeof parsed.lrt === 'number' && parsed.lrt > 0) lastReviewSecs = parsed.lrt;
    } catch {
      // Ignore malformed data column
    }
  }

  const stateMap: Record<number, CardState> = { 0: 0, 1: 1, 2: 2, 3: 3 };
  const state: CardState = stateMap[params.type] ?? 2;
  // In Anki SQLite, negative ivl represents seconds (intraday learning); positive ivl represents days
  const ivlDays = params.ivl > 0 ? params.ivl : 0;

  const easePermille = params.factor > 0 ? params.factor : 2500;
  const estimatedDifficulty =
    fsrsD ?? Math.max(1, Math.min(10, Number((11 - (easePermille - 1300) / 190).toFixed(2))));
  const estimatedStability = fsrsS ?? Math.max(0.5, ivlDays > 0 ? ivlDays : 1);

  let dueMs = nowMs;
  if (params.type === 1 || params.type === 3) {
    if (params.queue === 3) {
      // Interday learning card: due is day offset from collection creation timestamp
      dueMs = (params.collectionCreatedSecs + params.due * 86_400) * 1000;
    } else {
      // Intraday learning card: due is epoch seconds
      dueMs = params.due > 100_000_000 ? params.due * 1000 : nowMs;
    }
  } else if (params.type === 2) {
    dueMs = (params.collectionCreatedSecs + params.due * 86_400) * 1000;
  }

  const fallbackLastReview =
    params.ivl < 0
      ? nowMs + params.ivl * 1000
      : nowMs - ivlDays * 86_400_000;

  return {
    state,
    due: dueMs,
    stability: estimatedStability,
    difficulty: estimatedDifficulty,
    elapsedDays: ivlDays,
    scheduledDays: ivlDays,
    reps: Math.max(0, params.reps),
    lapses: Math.max(0, params.lapses),
    lastReview: lastReviewSecs ? lastReviewSecs * 1000 : fallbackLastReview,
    flags: safeFlag,
    suspended: params.queue === -1,
    buried: params.queue === -2 || params.queue === -3,
  };
}
