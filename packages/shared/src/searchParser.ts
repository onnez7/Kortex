import { computeCardRetrievability } from './fsrsEngine.js';
import { getEndOfStudyDayMs, getStartOfStudyDayMs } from './schedulerV3.js';
import type { Card, Deck, Note, Notetype, ReviewLogEntry } from './types.js';

export interface SearchContext {
  cards: Card[];
  notes: Note[];
  decks: Deck[];
  notetypes: Notetype[];
  revlogs?: ReviewLogEntry[];
  nowMs?: number;
  rolloverHour?: number;
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function compareNum(actual: number, op: string, target: number): boolean {
  switch (op) {
    case '>=':
      return actual >= target;
    case '<=':
      return actual <= target;
    case '>':
      return actual > target;
    case '<':
      return actual < target;
    case '!=':
      return actual !== target;
    case '=':
    case ':':
    default:
      return Math.abs(actual - target) < 1e-6;
  }
}

export function tokenizeAnkiQuery(query: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  const len = query.length;
  while (i < len) {
    while (i < len && /\s/.test(query[i])) i++;
    if (i >= len) break;
    // Negated parenthesized group `-(...)`
    if (query[i] === '-' && i + 1 < len && query[i + 1] === '(') {
      tokens.push('-(');
      i += 2;
      continue;
    }
    if (query[i] === '(' || query[i] === ')') {
      tokens.push(query[i]);
      i++;
      continue;
    }
    let tok = '';
    let inQuotes = false;
    while (i < len) {
      const ch = query[i];
      if (ch === '\\' && inQuotes && i + 1 < len && query[i + 1] === '"') {
        tok += '"';
        i += 2;
        continue;
      }
      if (ch === '"') {
        inQuotes = !inQuotes;
        i++;
        continue;
      }
      if (!inQuotes && (/\s/.test(ch) || ch === '(' || ch === ')')) {
        break;
      }
      tok += ch;
      i++;
    }
    if (tok) tokens.push(tok);
  }
  return tokens;
}

type CardPredicate = (card: Card) => boolean;

/**
 * Evaluates full Anki Search Syntax (`deck:`, `tag:`, `note:`, `card:`, `flag:`, `is:due`,
 * `is:new`, `is:learn`, `is:review`, `is:suspended`, `is:buried`, `added:N`, `rated:N[:rating]`,
 * `prop:ivl>=21`, `prop:lapses>3`, `prop:s>30`, `prop:d>5`, `prop:r<0.85`, `Field:value`,
 * `-negation`, `-(group)`, `OR`, and parentheses).
 * Compiles the query AST ONCE before filtering cards for O(1) parse overhead on large collections.
 */
export function filterCardsByAnkiQuery(query: string, ctx: SearchContext): Card[] {
  const trimmed = query.trim();
  const activeCards = ctx.cards.filter((c) => !c.deleted);
  if (!trimmed) return activeCards;

  const nowMs = ctx.nowMs ?? Date.now();
  const rolloverHour = ctx.rolloverHour ?? 4;
  const startOfToday = getStartOfStudyDayMs(nowMs, rolloverHour);
  const endOfToday = getEndOfStudyDayMs(nowMs, rolloverHour);

  const noteMap = new Map<string, Note>();
  for (const n of ctx.notes) if (!n.deleted) noteMap.set(n.id, n);

  const deckMap = new Map<string, Deck>();
  for (const d of ctx.decks) if (!d.deleted) deckMap.set(d.id, d);

  const ntMap = new Map<string, Notetype>();
  for (const nt of ctx.notetypes) if (!nt.deleted) ntMap.set(nt.id, nt);

  const revlogsByCard = new Map<string, ReviewLogEntry[]>();
  for (const r of ctx.revlogs || []) {
    const arr = revlogsByCard.get(r.cardId);
    if (arr) arr.push(r);
    else revlogsByCard.set(r.cardId, [r]);
  }

  // Lazy per-note stripped text cache to avoid repeating regex HTML stripping across atoms/cards
  const notePlainFieldsCache = new Map<string, string[]>();
  const noteHaystackCache = new Map<string, string>();
  const getPlainFields = (note: Note): string[] => {
    let cached = notePlainFieldsCache.get(note.id);
    if (!cached) {
      cached = note.fields.map((f) => stripHtml(f || '').toLowerCase());
      notePlainFieldsCache.set(note.id, cached);
    }
    return cached;
  };
  const getHaystack = (note: Note, deckName: string): string => {
    const key = `${note.id}\0${deckName}`;
    let cached = noteHaystackCache.get(key);
    if (cached === undefined) {
      cached = `${getPlainFields(note).join(' ')} ${note.tags.join(' ').toLowerCase()} ${deckName.toLowerCase()}`;
      noteHaystackCache.set(key, cached);
    }
    return cached;
  };

  const compilePositiveAtom = (atom: string): CardPredicate => {
    const lower = atom.toLowerCase();

    if (lower.startsWith('deck:')) {
      const target = atom.slice(5).trim().toLowerCase();
      if (!target || target === '*') return () => true;
      if (target.endsWith('*')) {
        const prefix = target.slice(0, -1);
        return (card) => (deckMap.get(card.deckId)?.name || '').toLowerCase().startsWith(prefix);
      }
      const subPrefix = `${target}::`;
      return (card) => {
        const dName = (deckMap.get(card.deckId)?.name || '').toLowerCase();
        return dName === target || dName.startsWith(subPrefix);
      };
    }

    if (lower.startsWith('tag:')) {
      const target = atom.slice(4).trim().toLowerCase();
      if (target === 'none') {
        return (card) => {
          const note = noteMap.get(card.noteId);
          return Boolean(note && note.tags.length === 0);
        };
      }
      if (target.endsWith('*')) {
        const prefix = target.slice(0, -1);
        return (card) => {
          const note = noteMap.get(card.noteId);
          return Boolean(note && note.tags.some((t) => t.toLowerCase().startsWith(prefix)));
        };
      }
      const subPrefix = `${target}::`;
      return (card) => {
        const note = noteMap.get(card.noteId);
        return Boolean(
          note &&
            note.tags.some((t) => {
              const tl = t.toLowerCase();
              return tl === target || tl.startsWith(subPrefix);
            })
        );
      };
    }

    if (lower.startsWith('note:')) {
      const target = atom.slice(5).trim().toLowerCase();
      return (card) => {
        const note = noteMap.get(card.noteId);
        if (!note) return false;
        return (ntMap.get(note.notetypeId)?.name || '').toLowerCase().includes(target);
      };
    }

    if (lower.startsWith('card:')) {
      const target = atom.slice(5).trim().toLowerCase();
      const num = parseInt(target, 10);
      if (!Number.isNaN(num) && String(num) === target) {
        return (card) => noteMap.has(card.noteId) && card.ord + 1 === num;
      }
      return (card) => {
        const note = noteMap.get(card.noteId);
        if (!note) return false;
        const tplName = ntMap.get(note.notetypeId)?.templates[card.ord]?.name?.toLowerCase() || '';
        return tplName.includes(target);
      };
    }

    if (lower.startsWith('flag:')) {
      const f = parseInt(atom.slice(5).trim(), 10);
      if (Number.isNaN(f)) return () => false;
      return (card) => noteMap.has(card.noteId) && card.flags === f;
    }

    if (lower.startsWith('is:')) {
      const stateKey = lower.slice(3).trim();
      switch (stateKey) {
        case 'new':
          return (card) => noteMap.has(card.noteId) && card.state === 0;
        case 'learn':
          return (card) => noteMap.has(card.noteId) && (card.state === 1 || card.state === 3);
        case 'review':
          return (card) => noteMap.has(card.noteId) && card.state === 2;
        case 'due':
          return (card) =>
            noteMap.has(card.noteId) &&
            !card.suspended &&
            !card.buried &&
            card.state !== 0 &&
            card.due <= endOfToday;
        case 'suspended':
          return (card) => noteMap.has(card.noteId) && card.suspended;
        case 'buried':
          return (card) => noteMap.has(card.noteId) && card.buried;
        default:
          return () => false;
      }
    }

    if (lower.startsWith('added:')) {
      const days = Math.max(1, parseInt(lower.slice(6), 10) || 1);
      const startDt = new Date(startOfToday);
      const cutoff = new Date(
        startDt.getFullYear(),
        startDt.getMonth(),
        startDt.getDate() - (days - 1),
        startDt.getHours(),
        0,
        0,
        0
      ).getTime();
      return (card) => {
        const note = noteMap.get(card.noteId);
        if (!note) return false;
        return (note.createdAt ?? note.updatedAt) >= cutoff;
      };
    }

    if (lower.startsWith('rated:')) {
      const parts = lower.slice(6).split(':');
      const days = Math.max(1, parseInt(parts[0], 10) || 1);
      const ratingFilter = parts[1] ? parseInt(parts[1], 10) : null;
      const startDt = new Date(startOfToday);
      const cutoff = new Date(
        startDt.getFullYear(),
        startDt.getMonth(),
        startDt.getDate() - (days - 1),
        startDt.getHours(),
        0,
        0,
        0
      ).getTime();
      return (card) => {
        if (!noteMap.has(card.noteId)) return false;
        const logs = revlogsByCard.get(card.id);
        if (!logs || logs.length === 0) return false;
        return logs.some(
          (l) => l.reviewedAt >= cutoff && (ratingFilter === null || l.rating === ratingFilter)
        );
      };
    }

    if (lower.startsWith('prop:')) {
      const expr = lower.slice(5);
      const m = /^([a-z_]+)(>=|<=|!=|>|<|=|:)(-?\d+(?:\.\d+)?)$/.exec(expr);
      if (!m) return () => false;
      const [, prop, op, numStr] = m;
      const val = parseFloat(numStr);
      switch (prop) {
        case 'ivl':
          return (card) => noteMap.has(card.noteId) && compareNum(card.scheduledDays, op, val);
        case 'lapses':
          return (card) => noteMap.has(card.noteId) && compareNum(card.lapses, op, val);
        case 'reps':
          return (card) => noteMap.has(card.noteId) && compareNum(card.reps, op, val);
        case 's':
        case 'stability':
          return (card) => noteMap.has(card.noteId) && compareNum(card.stability, op, val);
        case 'd':
        case 'difficulty':
          return (card) => noteMap.has(card.noteId) && compareNum(card.difficulty, op, val);
        case 'r':
        case 'retrievability':
          return (card) =>
            noteMap.has(card.noteId) && compareNum(computeCardRetrievability(card, nowMs), op, val);
        case 'due':
          return (card) => {
            if (!noteMap.has(card.noteId) || card.state === 0) return false;
            const daysFromToday = Math.floor((card.due - startOfToday) / 86_400_000);
            return compareNum(daysFromToday, op, val);
          };
        default:
          return () => false;
      }
    }

    // Specific field search `Frente:palavra` (falls back to full-text if field doesn't exist on card's notetype)
    const colonIdx = atom.indexOf(':');
    if (colonIdx > 0) {
      const fieldQuery = atom.slice(0, colonIdx).trim().toLowerCase();
      const valQuery = atom.slice(colonIdx + 1).trim().toLowerCase();
      return (card) => {
        const note = noteMap.get(card.noteId);
        if (!note) return false;
        const nt = ntMap.get(note.notetypeId);
        if (nt) {
          const fieldDef = nt.fields.find((f) => f.name.toLowerCase() === fieldQuery);
          if (fieldDef) {
            const plainFields = getPlainFields(note);
            return (plainFields[fieldDef.ord] || '').includes(valQuery);
          }
        }
        const deckName = deckMap.get(card.deckId)?.name || '';
        return getHaystack(note, deckName).includes(lower);
      };
    }

    // Plain full-text search across all fields + tags + deck
    return (card) => {
      const note = noteMap.get(card.noteId);
      if (!note) return false;
      const deckName = deckMap.get(card.deckId)?.name || '';
      return getHaystack(note, deckName).includes(lower);
    };
  };

  const compileAtom = (rawAtom: string): CardPredicate => {
    if (rawAtom.startsWith('-') && rawAtom.length > 1) {
      const inner = compilePositiveAtom(rawAtom.slice(1));
      return (card) => !inner(card);
    }
    return compilePositiveAtom(rawAtom);
  };

  // Recursive descent parser compiled ONCE into a predicate tree
  const tokens = tokenizeAnkiQuery(trimmed);
  let pos = 0;

  const parseOr = (): CardPredicate => {
    const branches: CardPredicate[] = [parseAnd()];
    while (pos < tokens.length && tokens[pos].toUpperCase() === 'OR') {
      pos++;
      branches.push(parseAnd());
    }
    if (branches.length === 1) return branches[0];
    return (card) => branches.some((fn) => fn(card));
  };

  const parseAnd = (): CardPredicate => {
    const terms: CardPredicate[] = [parsePrimary()];
    while (
      pos < tokens.length &&
      tokens[pos] !== ')' &&
      tokens[pos].toUpperCase() !== 'OR'
    ) {
      terms.push(parsePrimary());
    }
    if (terms.length === 1) return terms[0];
    return (card) => terms.every((fn) => fn(card));
  };

  const parsePrimary = (): CardPredicate => {
    if (pos >= tokens.length) return () => true;
    const tok = tokens[pos];
    if (tok === '(') {
      pos++;
      const inner = parseOr();
      if (pos < tokens.length && tokens[pos] === ')') pos++;
      return inner;
    }
    if (tok === '-(') {
      pos++;
      const inner = parseOr();
      if (pos < tokens.length && tokens[pos] === ')') pos++;
      return (card) => !inner(card);
    }
    pos++;
    return compileAtom(tok);
  };

  const compiledPredicate = parseOr();
  return activeCards.filter(compiledPredicate);
}
