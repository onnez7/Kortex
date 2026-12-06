import {
  getEndOfStudyDayMs,
  getStartOfStudyDayMs,
  getStudyDayDateString,
  resolveDeckConfig,
} from './schedulerV3.js';
import type {
  Card,
  Deck,
  DeckConfig,
  DeckDueCounts,
  DeckTreeNode,
  ReviewLogEntry,
} from './types.js';

export interface BuildDeckTreeOptions {
  revlogs?: ReviewLogEntry[];
  deckConfigs?: DeckConfig[];
  rolloverHour?: number;
}

/**
 * Builds a hierarchical tree of decks using Anki's `::` subdeck convention
 * and rolls up due/maturity/buried counts from child subdecks to parent decks,
 * honoring daily limits, today-only overrides, rollover hour, and reviews already done today.
 */
export function buildDeckTree(
  decks: Deck[],
  cards: Card[],
  nowMs = Date.now(),
  options: BuildDeckTreeOptions = {}
): DeckTreeNode[] {
  const { revlogs = [], deckConfigs = [], rolloverHour = 4 } = options;
  const startOfTodayMs = getStartOfStudyDayMs(nowMs, rolloverHour);
  const endOfTodayMs = getEndOfStudyDayMs(nowMs, rolloverHour);
  const todayStr = getStudyDayDateString(nowMs, rolloverHour);

  const activeDecks = decks
    .filter((d) => !d.deleted)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const deckById = new Map<string, Deck>();
  const configByDeckId = new Map<string, DeckConfig>();
  const directCounts = new Map<string, DeckDueCounts>();
  const newDoneByDeck = new Map<string, number>();
  const revDoneByDeck = new Map<string, number>();

  for (const d of activeDecks) {
    deckById.set(d.id, d);
    configByDeckId.set(d.id, resolveDeckConfig(d, deckConfigs));
    directCounts.set(d.id, {
      deckId: d.id,
      newCount: 0,
      learningCount: 0,
      reviewCount: 0,
      buriedCount: 0,
      suspendedCount: 0,
      totalCards: 0,
      matureCards: 0,
      youngCards: 0,
    });
  }

  // Count reviews already completed today per deck
  for (const r of revlogs) {
    if (r.reviewedAt < startOfTodayMs) continue;
    if (!deckById.has(r.deckId)) continue;
    if (r.stateBefore === 0) {
      newDoneByDeck.set(r.deckId, (newDoneByDeck.get(r.deckId) || 0) + 1);
    } else if (r.stateBefore === 2) {
      revDoneByDeck.set(r.deckId, (revDoneByDeck.get(r.deckId) || 0) + 1);
    }
  }

  for (const c of cards) {
    if (c.deleted) continue;
    const bucket = directCounts.get(c.deckId);
    if (!bucket) continue;
    const cfg = configByDeckId.get(c.deckId);
    const collapseHorizonMs = nowMs + Math.max(1, cfg?.collapseTimeMinutes ?? 20) * 60_000;

    bucket.totalCards += 1;

    if (c.suspended) {
      bucket.suspendedCount = (bucket.suspendedCount || 0) + 1;
      continue;
    }
    if (c.buried) {
      bucket.buriedCount = (bucket.buriedCount || 0) + 1;
      continue;
    }

    if (c.state === 0) {
      bucket.newCount += 1;
    } else if (c.state === 1 || c.state === 3) {
      if (c.due <= collapseHorizonMs) {
        bucket.learningCount += 1;
      }
      bucket.youngCards += 1;
    } else if (c.state === 2) {
      if (c.due <= endOfTodayMs) {
        bucket.reviewCount += 1;
      }
      if (c.scheduledDays >= 21 || c.stability >= 21) {
        bucket.matureCards += 1;
      } else {
        bucket.youngCards += 1;
      }
    }
  }

  const getEffectiveRemainingLimits = (
    deck: Deck,
    doneNew: number,
    doneRev: number
  ): { remNew: number; remRev: number } => {
    if (deck.isFiltered) {
      return {
        remNew: deck.filteredConfig?.limit ?? 9999,
        remRev: 9999,
      };
    }
    const cfg = configByDeckId.get(deck.id);
    const newLimit =
      deck.todayNewLimitOverride?.date === todayStr
        ? deck.todayNewLimitOverride.limit
        : cfg?.newPerDay ?? deck.newLimitPerDay ?? 25;
    const revLimit =
      deck.todayReviewLimitOverride?.date === todayStr
        ? deck.todayReviewLimitOverride.limit
        : cfg?.reviewsPerDay ?? deck.reviewLimitPerDay ?? 200;

    const remRev = Math.max(0, revLimit - doneRev);
    let remNew = Math.max(0, newLimit - doneNew);
    if (cfg && !cfg.newIgnoreReviewLimit) {
      remNew = Math.min(remNew, Math.max(0, revLimit - doneRev - doneNew));
    }
    return { remNew, remRev };
  };

  // Cap direct newCount & reviewCount per deck remaining daily allowance
  for (const d of activeDecks) {
    const b = directCounts.get(d.id);
    if (!b || d.isFiltered) continue;
    const { remNew, remRev } = getEffectiveRemainingLimits(
      d,
      newDoneByDeck.get(d.id) || 0,
      revDoneByDeck.get(d.id) || 0
    );
    b.newCount = Math.min(b.newCount, remNew);
    b.reviewCount = Math.min(b.reviewCount, remRev);
  }

  const nodeByFullName = new Map<string, DeckTreeNode>();
  const roots: DeckTreeNode[] = [];

  for (const deck of activeDecks) {
    const parts = deck.name.split('::').map((p) => p.trim()).filter(Boolean);
    const shortName = parts[parts.length - 1] || deck.name;
    const counts = directCounts.get(deck.id)!;
    const node: DeckTreeNode = {
      deck,
      shortName,
      depth: Math.max(0, parts.length - 1),
      counts: { ...counts },
      children: [],
    };
    nodeByFullName.set(deck.name, node);

    if (parts.length > 1) {
      const parentName = parts.slice(0, -1).join('::');
      const parentNode = nodeByFullName.get(parentName);
      if (parentNode) {
        node.depth = parentNode.depth + 1;
        parentNode.children.push(node);
      } else {
        // Orphan subdeck promoted to root should have depth 0
        node.depth = 0;
        roots.push(node);
      }
    } else {
      roots.push(node);
    }
  }

  const rollUp = (
    node: DeckTreeNode
  ): { counts: DeckDueCounts; doneNew: number; doneRev: number } => {
    let totalDoneNew = newDoneByDeck.get(node.deck.id) || 0;
    let totalDoneRev = revDoneByDeck.get(node.deck.id) || 0;

    for (const child of node.children) {
      const childRes = rollUp(child);
      totalDoneNew += childRes.doneNew;
      totalDoneRev += childRes.doneRev;
      node.counts.newCount += childRes.counts.newCount;
      node.counts.learningCount += childRes.counts.learningCount;
      node.counts.reviewCount += childRes.counts.reviewCount;
      node.counts.buriedCount = (node.counts.buriedCount || 0) + (childRes.counts.buriedCount || 0);
      node.counts.suspendedCount =
        (node.counts.suspendedCount || 0) + (childRes.counts.suspendedCount || 0);
      node.counts.totalCards += childRes.counts.totalCards;
      node.counts.matureCards += childRes.counts.matureCards;
      node.counts.youngCards += childRes.counts.youngCards;
    }

    // Cap parent deck totals to parent's own effective remaining daily limits (matching buildAnkiStudyQueue)
    if (!node.deck.isFiltered && node.children.length > 0) {
      const { remNew, remRev } = getEffectiveRemainingLimits(node.deck, totalDoneNew, totalDoneRev);
      node.counts.newCount = Math.min(node.counts.newCount, remNew);
      node.counts.reviewCount = Math.min(node.counts.reviewCount, remRev);
    }

    return { counts: node.counts, doneNew: totalDoneNew, doneRev: totalDoneRev };
  };

  for (const root of roots) {
    rollUp(root);
  }

  return roots;
}
