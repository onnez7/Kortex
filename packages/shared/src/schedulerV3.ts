import { computeCardRetrievability, createDefaultDeckConfig } from './fsrsEngine.js';
import type { Card, Deck, DeckConfig, Note, ReviewLogEntry } from './types.js';

export interface StudyQueueResult {
  /** Ordered queue of cards ready to study right now (overdue learning -> due/new -> lookahead learning fallback) */
  queue: Card[];
  /** Counts for Reviewer pills & Deck Overview */
  counts: {
    newCount: number;
    learnCount: number;
    reviewCount: number;
    buriedCount: number;
    nextLearningDueMs: number | null;
  };
  /** Active preset resolved for the studied deck */
  activeConfig: DeckConfig;
}

/**
 * DST-safe local study day start (at `rolloverHour`:00 local time).
 */
export function getStartOfStudyDayMs(nowMs = Date.now(), rolloverHour = 4): number {
  const d = new Date(nowMs);
  const safeRollover = Math.max(0, Math.min(23, Math.floor(rolloverHour || 0)));
  const todayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate(), safeRollover, 0, 0, 0).getTime();
  if (nowMs >= todayStart) return todayStart;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, safeRollover, 0, 0, 0).getTime();
}

/**
 * DST-safe local study day end (1ms before next day's rollover).
 */
export function getEndOfStudyDayMs(nowMs = Date.now(), rolloverHour = 4): number {
  const start = new Date(getStartOfStudyDayMs(nowMs, rolloverHour));
  const nextStart = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + 1,
    start.getHours(),
    0,
    0,
    0
  ).getTime();
  return nextStart - 1;
}

/**
 * DST-safe local date key `YYYY-MM-DD` for the study day containing `nowMs`.
 */
export function getStudyDayDateString(nowMs = Date.now(), rolloverHour = 4): string {
  const start = new Date(getStartOfStudyDayMs(nowMs, rolloverHour));
  const y = start.getFullYear();
  const m = String(start.getMonth() + 1).padStart(2, '0');
  const d = String(start.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function resolveDeckConfig(
  deck: Deck | undefined,
  deckConfigs: DeckConfig[] = []
): DeckConfig {
  const fallback =
    deckConfigs.find((c) => c.id === 'preset-default' && !c.deleted) || createDefaultDeckConfig();
  if (!deck) return fallback;
  const found = deck.presetId
    ? deckConfigs.find((c) => c.id === deck.presetId && !c.deleted)
    : undefined;
  if (found) {
    return { ...createDefaultDeckConfig(), ...found };
  }
  return {
    ...fallback,
    newPerDay: deck.newLimitPerDay ?? fallback.newPerDay,
    reviewsPerDay: deck.reviewLimitPerDay ?? fallback.reviewsPerDay,
  };
}

function deterministicHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Official Anki v3 Queue Builder:
 * 1. Overdue Learning / Relearning (`due <= nowMs`) ALWAYS first.
 * 2. Eligible New (`state === 0` capped by daily limit, gathered by `newGatherOrder` with sibling dedup,
 *    then sorted by `newSortOrder`) & Due Reviews (`state === 2` due today capped by daily limit, with
 *    sibling dedup when `buryReviewSiblings` is active), mixed per `config.newMix`.
 * 3. Intraday Lookahead / Collapse Time (`nowMs < due <= nowMs + collapseTimeMs`) ONLY appended at the END
 *    so clicking Again (1m), Hard (6m), or Good (10m) IMMEDIATELY advances to the next card instead of getting stuck!
 */
export function buildAnkiStudyQueue(params: {
  cards: Card[];
  notes?: Note[];
  decks: Deck[];
  deckConfigs?: DeckConfig[];
  revlogs?: ReviewLogEntry[];
  targetDeckId: string | null;
  nowMs?: number;
  rolloverHour?: number;
  virtualSession?: boolean;
}): StudyQueueResult {
  const {
    cards,
    decks,
    deckConfigs = [],
    revlogs = [],
    targetDeckId,
    nowMs = Date.now(),
    rolloverHour = 4,
    virtualSession = false,
  } = params;

  const rootDeck = targetDeckId ? decks.find((d) => d.id === targetDeckId && !d.deleted) : undefined;
  const activeConfig = resolveDeckConfig(rootDeck, deckConfigs);
  const collapseWindowMs = Math.max(1, activeConfig.collapseTimeMinutes ?? 20) * 60_000;
  const startOfTodayMs = getStartOfStudyDayMs(nowMs, rolloverHour);
  const endOfTodayMs = getEndOfStudyDayMs(nowMs, rolloverHour);
  const todayStr = getStudyDayDateString(nowMs, rolloverHour);

  let targetDeckIds: Set<string> | null = null;
  const deckNameById = new Map<string, string>();
  for (const d of decks) {
    deckNameById.set(d.id, d.name);
  }

  if (rootDeck) {
    targetDeckIds = new Set(
      decks
        .filter((d) => !d.deleted && (d.id === rootDeck.id || d.name.startsWith(`${rootDeck.name}::`)))
        .map((d) => d.id)
    );
  }

  // Daily counters from revlog
  let newDoneToday = 0;
  let reviewsDoneToday = 0;
  const cardById = new Map<string, Card>();
  for (const c of cards) cardById.set(c.id, c);

  const noteIdsStudiedNewToday = new Set<string>();
  const noteIdsStudiedReviewToday = new Set<string>();
  const noteIdsStudiedInterdayToday = new Set<string>();
  const cardsStudiedTodayIds = new Set<string>();

  for (const r of revlogs) {
    if (r.reviewedAt < startOfTodayMs) continue;
    if (targetDeckIds && !targetDeckIds.has(r.deckId)) continue;
    cardsStudiedTodayIds.add(r.cardId);
    const c = cardById.get(r.cardId);
    if (r.stateBefore === 0) {
      newDoneToday += 1;
      if (c) noteIdsStudiedNewToday.add(c.noteId);
    } else if (r.stateBefore === 2) {
      reviewsDoneToday += 1;
      if (c) noteIdsStudiedReviewToday.add(c.noteId);
    } else if ((r.stateBefore === 1 || r.stateBefore === 3) && (r.scheduledDaysBefore ?? 0) >= 1) {
      if (c) noteIdsStudiedInterdayToday.add(c.noteId);
    }
  }

  const anyStudiedNoteToday = (noteId: string): boolean =>
    noteIdsStudiedNewToday.has(noteId) ||
    noteIdsStudiedReviewToday.has(noteId) ||
    noteIdsStudiedInterdayToday.has(noteId);

  // Effective daily limits (respecting Today-Only overrides if set on the rootDeck)
  const effectiveNewLimit =
    rootDeck?.todayNewLimitOverride?.date === todayStr
      ? rootDeck.todayNewLimitOverride.limit
      : rootDeck?.isFiltered
      ? rootDeck.filteredConfig?.limit ?? 9999
      : activeConfig.newPerDay;

  const effectiveReviewLimit =
    rootDeck?.todayReviewLimitOverride?.date === todayStr
      ? rootDeck.todayReviewLimitOverride.limit
      : rootDeck?.isFiltered
      ? 9999
      : activeConfig.reviewsPerDay;

  const remainingRevAllowance = virtualSession
    ? 999_999
    : Math.max(0, effectiveReviewLimit - reviewsDoneToday);
  let remainingNewAllowance = virtualSession
    ? 999_999
    : Math.max(0, effectiveNewLimit - newDoneToday);
  if (!virtualSession && !activeConfig.newIgnoreReviewLimit && !rootDeck?.isFiltered) {
    remainingNewAllowance = Math.min(
      remainingNewAllowance,
      Math.max(0, effectiveReviewLimit - reviewsDoneToday - newDoneToday)
    );
  }

  const overdueLearning: Card[] = [];
  const lookaheadLearning: Card[] = [];
  const futureLearningToday: Card[] = [];
  const rawNew: Card[] = [];
  const rawReviews: Card[] = [];
  let buriedCount = 0;

  for (const c of cards) {
    if (c.deleted || c.suspended) continue;
    if (targetDeckIds && !targetDeckIds.has(c.deckId)) continue;
    if (c.buried) {
      buriedCount += 1;
      continue;
    }

    // Automatic sibling burying (unless virtual cramming OR this exact card is already in intraday learning from today)
    if (
      !virtualSession &&
      c.state === 0 &&
      activeConfig.buryNewSiblings &&
      !cardsStudiedTodayIds.has(c.id) &&
      anyStudiedNoteToday(c.noteId)
    ) {
      buriedCount += 1;
      continue;
    }
    if (
      !virtualSession &&
      c.state === 2 &&
      activeConfig.buryReviewSiblings &&
      !cardsStudiedTodayIds.has(c.id) &&
      anyStudiedNoteToday(c.noteId)
    ) {
      buriedCount += 1;
      continue;
    }
    if (
      !virtualSession &&
      (c.state === 1 || c.state === 3) &&
      c.scheduledDays >= 1 &&
      activeConfig.buryInterdayLearningSiblings &&
      !cardsStudiedTodayIds.has(c.id) &&
      anyStudiedNoteToday(c.noteId)
    ) {
      buriedCount += 1;
      continue;
    }

    if (c.state === 0) {
      rawNew.push(c);
    } else if (c.state === 1 || c.state === 3) {
      if (c.due <= nowMs) {
        overdueLearning.push(c);
      } else if (c.due <= nowMs + collapseWindowMs) {
        lookaheadLearning.push(c);
      } else if (c.due <= endOfTodayMs || virtualSession) {
        futureLearningToday.push(c);
      }
    } else if (c.state === 2) {
      if (c.due <= endOfTodayMs || rootDeck?.isFiltered || virtualSession) {
        rawReviews.push(c);
      }
    }
  }

  // Sort Overdue & Lookahead Learning strictly by due timestamp ASC
  overdueLearning.sort((a, b) => a.due - b.due || a.updatedAt - b.updatedAt);
  lookaheadLearning.sort((a, b) => a.due - b.due || a.updatedAt - b.updatedAt);
  futureLearningToday.sort((a, b) => a.due - b.due);

  // 1) GATHER New cards per `newGatherOrder`
  rawNew.sort((a, b) => {
    switch (activeConfig.newGatherOrder) {
      case 'position_desc':
        return (b.customPosition ?? b.due) - (a.customPosition ?? a.due);
      case 'random_cards':
        return deterministicHash(a.id + todayStr) - deterministicHash(b.id + todayStr);
      case 'random_notes':
        return deterministicHash(a.noteId + todayStr) - deterministicHash(b.noteId + todayStr) || a.ord - b.ord;
      case 'deck': {
        const dComp = (deckNameById.get(a.deckId) || '').localeCompare(deckNameById.get(b.deckId) || '');
        if (dComp !== 0) return dComp;
        return (a.customPosition ?? a.due) - (b.customPosition ?? b.due) || a.ord - b.ord;
      }
      case 'position_asc':
      default:
        return (a.customPosition ?? a.due) - (b.customPosition ?? b.due) || a.ord - b.ord;
    }
  });

  // 2) Slice gathered New cards UP TO `remainingNewAllowance`, skipping sibling duplicates so daily quota isn't shrunk
  const filteredSessionNew: Card[] = [];
  if (activeConfig.buryNewSiblings) {
    const seenNewNotes = new Set<string>();
    for (const c of rawNew) {
      if (filteredSessionNew.length >= remainingNewAllowance) break;
      if (seenNewNotes.has(c.noteId)) {
        buriedCount += 1;
        continue;
      }
      seenNewNotes.add(c.noteId);
      filteredSessionNew.push(c);
    }
  } else {
    filteredSessionNew.push(...rawNew.slice(0, remainingNewAllowance));
  }

  // 3) SORT ONLY the gathered New cards per `newSortOrder` (preserving `newGatherOrder` selection!)
  if (activeConfig.newSortOrder === 'template_then_gather') {
    filteredSessionNew.sort((a, b) => a.ord - b.ord);
  } else if (activeConfig.newSortOrder === 'random') {
    filteredSessionNew.sort(
      (a, b) => deterministicHash(b.id + todayStr) - deterministicHash(a.id + todayStr)
    );
  }

  // Sort Due Review cards per DeckConfig
  rawReviews.sort((a, b) => {
    switch (activeConfig.reviewSortOrder) {
      case 'due_date_deck':
        return a.due - b.due || (deckNameById.get(a.deckId) || '').localeCompare(deckNameById.get(b.deckId) || '');
      case 'deck_due_date':
        return (deckNameById.get(a.deckId) || '').localeCompare(deckNameById.get(b.deckId) || '') || a.due - b.due;
      case 'ivl_asc':
        return a.scheduledDays - b.scheduledDays || a.due - b.due;
      case 'ivl_desc':
        return b.scheduledDays - a.scheduledDays || a.due - b.due;
      case 'difficulty_asc':
        return a.difficulty - b.difficulty || a.due - b.due;
      case 'difficulty_desc':
        return b.difficulty - a.difficulty || a.due - b.due;
      case 'retrievability_asc':
        return (
          computeCardRetrievability(a, nowMs, activeConfig.fsrsWeights) -
          computeCardRetrievability(b, nowMs, activeConfig.fsrsWeights)
        );
      case 'due_date_random':
      default: {
        const dayA = Math.floor(a.due / 86_400_000);
        const dayB = Math.floor(b.due / 86_400_000);
        if (dayA !== dayB) return dayA - dayB;
        return deterministicHash(a.id + todayStr) - deterministicHash(b.id + todayStr);
      }
    }
  });

  const dueReviews: Card[] = [];
  if (activeConfig.buryReviewSiblings) {
    const seenReviewNotes = new Set<string>();
    for (const c of rawReviews) {
      if (dueReviews.length >= remainingRevAllowance) break;
      if (seenReviewNotes.has(c.noteId)) {
        buriedCount += 1;
        continue;
      }
      seenReviewNotes.add(c.noteId);
      dueReviews.push(c);
    }
  } else {
    dueReviews.push(...rawReviews.slice(0, remainingRevAllowance));
  }

  // Mix New & Due Reviews according to `activeConfig.newMix` (or preserve caller sortOrder in virtual sessions)
  let mixedMain: Card[] = [];
  if (virtualSession) {
    const inputOrder = new Map<string, number>();
    cards.forEach((c, idx) => {
      inputOrder.set(c.id, idx);
    });
    mixedMain = [...rawNew, ...rawReviews].sort(
      (a, b) => (inputOrder.get(a.id) ?? 0) - (inputOrder.get(b.id) ?? 0)
    );
  } else if (activeConfig.newMix === 'before_reviews') {
    mixedMain = [...filteredSessionNew, ...dueReviews];
  } else if (activeConfig.newMix === 'after_reviews') {
    mixedMain = [...dueReviews, ...filteredSessionNew];
  } else {
    // Evenly interleave new cards among reviews
    if (filteredSessionNew.length === 0) {
      mixedMain = [...dueReviews];
    } else if (dueReviews.length === 0) {
      mixedMain = [...filteredSessionNew];
    } else {
      const ratio = Math.max(1, Math.floor(dueReviews.length / filteredSessionNew.length));
      let nIdx = 0;
      for (let rIdx = 0; rIdx < dueReviews.length; rIdx++) {
        mixedMain.push(dueReviews[rIdx]);
        if ((rIdx + 1) % ratio === 0 && nIdx < filteredSessionNew.length) {
          mixedMain.push(filteredSessionNew[nIdx++]);
        }
      }
      while (nIdx < filteredSessionNew.length) {
        mixedMain.push(filteredSessionNew[nIdx++]);
      }
    }
  }

  // Final queue: Overdue Learning FIRST -> Mixed Due Reviews/New -> Lookahead Learning LAST!
  const queue = [...overdueLearning, ...mixedMain, ...lookaheadLearning];

  const nextLearningDueMs =
    lookaheadLearning[0]?.due ?? futureLearningToday[0]?.due ?? null;

  return {
    queue,
    counts: {
      newCount: virtualSession ? rawNew.length : filteredSessionNew.length,
      learnCount: overdueLearning.length + lookaheadLearning.length,
      reviewCount: virtualSession ? rawReviews.length : dueReviews.length,
      buriedCount,
      nextLearningDueMs,
    },
    activeConfig,
  };
}
