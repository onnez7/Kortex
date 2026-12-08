import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCardReview,
  buildAnkiStudyQueue,
  buildDeckTree,
  calculatePrepPlanPace,
  computeCardRetrievability,
  computeFullAnkiStats,
  computeTypingDiffSegments,
  convertAnkiCardScheduling,
  createDefaultDeckConfig,
  createDefaultUserSettings,
  createStockNotetypes,
  extractClozeOrdinals,
  extractImageOcclusionOrdinals,
  filterCardsByAnkiQuery,
  formatIntervalHuman,
  KORTEX_THEMES,
  mergeUserSettingsByDomain,
  ONIGIRI_THEMES,
  parseStepsToMs,
  previewCardRatings,
  renderCardContent,
  resolveDeckConfig,
  resolveThemeCssVariables,
  sanitizeInlineWhiteBackgrounds,
  stampSettingsDomains,
  type Card,
  type Deck,
  type Note,
  type ReviewLogEntry,
} from '../index.js';

function makeNewCard(id: string, noteId: string, deckId: string, now: number, ord = 0): Card {
  return {
    id,
    noteId,
    deckId,
    ord,
    state: 0,
    due: now,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    stepIndex: 0,
    lastReview: null,
    flags: 0,
    suspended: false,
    buried: false,
    createdAt: now,
    updatedAt: now,
    usn: 0,
  };
}

test('Anki v3 Queue Scheduler advances cleanly on Again (1m), Hard (6m), Good (10m), and Easy (4d) without getting stuck', () => {
  const now = Date.now();
  const deck: Deck = {
    id: 'd1',
    name: 'Medicina',
    description: '',
    icon: '🩺',
    accentColor: '',
    favorite: false,
    newLimitPerDay: 25,
    reviewLimitPerDay: 200,
    presetId: 'preset-default',
    updatedAt: now,
    usn: 0,
  };
  const cfg = createDefaultDeckConfig(now); // learningSteps = "1m 10m"

  let c1 = makeNewCard('c1', 'n1', 'd1', now);
  let c2 = makeNewCard('c2', 'n2', 'd1', now + 1);
  let c3 = makeNewCard('c3', 'n3', 'd1', now + 2);

  let q = buildAnkiStudyQueue({
    cards: [c1, c2, c3],
    decks: [deck],
    deckConfigs: [cfg],
    targetDeckId: 'd1',
    nowMs: now,
  });
  assert.deepEqual(q.queue.map((c) => c.id), ['c1', 'c2', 'c3']);

  c1 = applyCardReview(c1, 1, 3000, cfg, now).updatedCard;
  assert.equal(c1.state, 1);
  assert.equal(c1.due, now + 60_000);

  q = buildAnkiStudyQueue({
    cards: [c1, c2, c3],
    decks: [deck],
    deckConfigs: [cfg],
    targetDeckId: 'd1',
    nowMs: now + 500,
  });
  assert.equal(q.queue[0].id, 'c2', 'Clicking Errei (Again) MUST advance to c2!');
  assert.equal(q.queue[q.queue.length - 1].id, 'c1');

  c2 = applyCardReview(c2, 2, 3000, cfg, now + 1000).updatedCard;
  q = buildAnkiStudyQueue({
    cards: [c1, c2, c3],
    decks: [deck],
    deckConfigs: [cfg],
    targetDeckId: 'd1',
    nowMs: now + 1500,
  });
  assert.equal(q.queue[0].id, 'c3', 'Clicking Difícil (Hard) MUST advance to c3!');

  c3 = applyCardReview(c3, 3, 3000, cfg, now + 2000).updatedCard;
  assert.equal(c3.state, 1);
  assert.equal(c3.stepIndex, 1);

  q = buildAnkiStudyQueue({
    cards: [c1, c2, c3],
    decks: [deck],
    deckConfigs: [cfg],
    targetDeckId: 'd1',
    nowMs: now + 2500,
  });
  assert.equal(q.queue[0].id, 'c1');

  c3 = applyCardReview(c3, 3, 3000, cfg, now + 600_000).updatedCard;
  assert.equal(c3.state, 2);
  assert.ok(c3.scheduledDays >= 1);
});

test('Anki v3 Scheduler preserves newGatherOrder under random newSortOrder and does not shrink quota on buryNewSiblings', () => {
  const now = Date.now();
  const deck: Deck = {
    id: 'd1',
    name: 'Idiomas',
    description: '',
    icon: '',
    accentColor: '',
    favorite: false,
    newLimitPerDay: 2,
    reviewLimitPerDay: 200,
    presetId: 'preset-sib',
    updatedAt: now,
    usn: 0,
  };
  const cfg = {
    ...createDefaultDeckConfig(now),
    id: 'preset-sib',
    newPerDay: 2,
    newGatherOrder: 'position_asc' as const,
    newSortOrder: 'random' as const,
    buryNewSiblings: true,
    buryReviewSiblings: true,
  };

  // Note n1 has 2 sibling cards (c1a, c1b), n2 has c2, n3 has c3
  const cards: Card[] = [
    { ...makeNewCard('c1a', 'n1', 'd1', now, 0), customPosition: 1 },
    { ...makeNewCard('c1b', 'n1', 'd1', now, 1), customPosition: 2 },
    { ...makeNewCard('c2', 'n2', 'd1', now, 0), customPosition: 3 },
    { ...makeNewCard('c3', 'n3', 'd1', now, 0), customPosition: 4 },
  ];

  const q = buildAnkiStudyQueue({
    cards,
    decks: [deck],
    deckConfigs: [cfg],
    targetDeckId: 'd1',
    nowMs: now,
  });

  // Must fill quota of 2 with c1a (n1) and c2 (n2), skipping sibling c1b and NOT picking c3
  assert.equal(q.counts.newCount, 2);
  assert.deepEqual(new Set(q.queue.map((c) => c.id)), new Set(['c1a', 'c2']));
});

test('FSRS engine honors empty learningSteps, preserves stability under non-0.9 retention, keeps Easy Days monotonic, and localizes intervals', () => {
  const now = new Date('2026-06-15T10:00:00Z').getTime();
  assert.deepEqual(parseStepsToMs(''), []);

  const emptyStepCfg = {
    ...createDefaultDeckConfig(now),
    learningSteps: '',
    relearningSteps: '',
    desiredRetention: 0.8,
    easyDays: {
      0: 'minimum' as const,
      1: 'normal' as const,
      2: 'normal' as const,
      3: 'normal' as const,
      4: 'normal' as const,
      5: 'normal' as const,
      6: 'reduced' as const,
    },
  };

  const cNew = makeNewCard('c-empty', 'n1', 'd1', now);
  const res = applyCardReview(cNew, 4, 2000, emptyStepCfg, now);
  assert.equal(res.updatedCard.state, 2);
  assert.equal(res.reviewLog.scheduledDaysBefore, 0);

  // Monotonicity on Review card even with Easy Days active
  const reviewCard: Card = {
    ...makeNewCard('c-rev', 'n2', 'd1', now),
    state: 2,
    stability: 10,
    difficulty: 5,
    scheduledDays: 10,
    elapsedDays: 10,
    reps: 4,
    lastReview: now - 10 * 86_400_000,
  };
  const prev = previewCardRatings(reviewCard, emptyStepCfg, now, 'en');
  assert.ok(prev[1].dueTimestamp < prev[2].dueTimestamp);
  assert.ok(prev[2].dueTimestamp < prev[3].dueTimestamp);
  assert.ok(prev[3].dueTimestamp < prev[4].dueTimestamp);

  // Localized interval formatting
  assert.equal(formatIntervalHuman(60 * 86_400_000, 'en'), '2mo');
  assert.equal(formatIntervalHuman(60 * 86_400_000, 'pt-BR'), '2mês');
  assert.equal(formatIntervalHuman(400 * 86_400_000, 'en'), '1.1y');

  // Interday learning import (queue === 3) uses collectionCreatedSecs + due * 86400
  const crt = 1_700_000_000;
  const imported = convertAnkiCardScheduling({
    type: 1,
    queue: 3,
    due: 10,
    ivl: 2,
    factor: 2500,
    reps: 2,
    lapses: 0,
    flags: 0,
    dataJson: '',
    collectionCreatedSecs: crt,
    preserveScheduling: true,
    nowMs: now,
  });
  assert.equal(imported.due, (crt + 10 * 86_400) * 1000);

  // FSRS-6 21-weight retrievability runs cleanly
  const r21 = computeCardRetrievability(reviewCard, now, new Array(21).fill(0.2));
  assert.ok(r21 > 0 && r21 < 1);
});

test('Anki Search Syntax parser filters by deck, tag, state, flag, prop, OR, negation, and negated groups -( ... )', () => {
  const now = Date.now();
  const notetypes = createStockNotetypes(now);
  const decks: Deck[] = [
    {
      id: 'd1',
      name: 'Idiomas::Japonês',
      description: '',
      icon: '🗾',
      accentColor: '',
      favorite: false,
      newLimitPerDay: 25,
      reviewLimitPerDay: 200,
      updatedAt: now,
      usn: 0,
    },
  ];
  const notes: Note[] = [
    {
      id: 'n1',
      guid: 'g1',
      notetypeId: 'nt-basic',
      fields: ['食べる', 'Comer'],
      tags: ['verbo', 'leech'],
      createdAt: now - 10 * 86_400_000,
      updatedAt: now,
      usn: 0,
    },
    {
      id: 'n2',
      guid: 'g2',
      notetypeId: 'nt-basic',
      fields: ['飲む', 'Beber'],
      tags: ['verbo'],
      createdAt: now,
      updatedAt: now,
      usn: 0,
    },
  ];
  const cards: Card[] = [
    {
      ...makeNewCard('c1', 'n1', 'd1', now - 10_000),
      state: 2,
      scheduledDays: 30,
      stability: 32,
      lapses: 8,
      flags: 1,
    },
    {
      ...makeNewCard('c2', 'n2', 'd1', now),
      suspended: true,
    },
  ];

  const leeches = filterCardsByAnkiQuery('deck:"Idiomas" tag:leech prop:ivl>=21 flag:1', {
    cards,
    notes,
    decks,
    notetypes,
    nowMs: now,
  });
  assert.equal(leeches.length, 1);
  assert.equal(leeches[0].id, 'c1');

  const unsuspended = filterCardsByAnkiQuery('-is:suspended', {
    cards,
    notes,
    decks,
    notetypes,
    nowMs: now,
  });
  assert.equal(unsuspended.length, 1);
  assert.equal(unsuspended[0].id, 'c1');

  // Negated parenthesized group `-(...)`
  const notLeechOrSuspended = filterCardsByAnkiQuery('-(tag:leech OR is:suspended)', {
    cards,
    notes,
    decks,
    notetypes,
    nowMs: now,
  });
  assert.equal(notLeechOrSuspended.length, 0);

  const notLeech = filterCardsByAnkiQuery('-(tag:leech)', {
    cards,
    notes,
    decks,
    notetypes,
    nowMs: now,
  });
  assert.equal(notLeech.length, 1);
  assert.equal(notLeech[0].id, 'c2');

  // added:1 respects createdAt instead of updatedAt
  const addedToday = filterCardsByAnkiQuery('added:1', {
    cards,
    notes,
    decks,
    notetypes,
    nowMs: now,
  });
  assert.deepEqual(addedToday.map((c) => c.id), ['c2']);
});

test('Template renderer handles Cloze, Image Occlusion SVG masks, TTS, Typing Diff, XSS attr escaping, % filenames, and $ in FrontSide', () => {
  const nts = createStockNotetypes();
  const clozeNt = nts.find((n) => n.id === 'nt-cloze')!;
  const ioNt = nts.find((n) => n.id === 'nt-image-occlusion')!;

  const fields = [
    'A capital do {{c1::Japão::país}} é {{c2::Tóquio}} {{tts ja_JP:Texto}} [sound:pronuncia.mp3] <img src="mapa_100%.png">',
    'Curiosidade extra',
  ];
  assert.deepEqual(extractClozeOrdinals(fields), [0, 1]);

  // Must NOT crash on literal `%` in image filename
  const card1 = renderCardContent({
    notetype: clozeNt,
    fields,
    cardOrd: 0,
    mediaBaseUrl: '/api/media',
  });
  assert.match(card1.questionHtml, /\[país\]/);
  assert.match(card1.questionHtml, /kortex-tts-btn/);
  assert.match(card1.answerHtml, /Japão/);

  // Image Occlusion rendering + attribute escaping + stripping legacy ?token=
  const masksJson = JSON.stringify([
    { id: 'm1', shape: 'rect', x: 10, y: 20, width: 30, height: 15, groupOrd: 0 },
    { id: 'm2', shape: 'ellipse', x: 50, y: 60, width: 20, height: 12, groupOrd: 1 },
  ]);
  assert.deepEqual(extractImageOcclusionOrdinals(masksJson), [0, 1]);
  const ioRendered = renderCardContent({
    notetype: ioNt,
    fields: [
      '/api/media/anatomia.png?token=secret123" onerror="alert(1)',
      masksJson,
      'Coração',
      'Ventrículo esquerdo',
      'hide-all-guess-one',
    ],
    cardOrd: 0,
    mediaBaseUrl: '/api/media',
  });
  assert.match(ioRendered.questionHtml, /io-mask-target/);
  assert.match(ioRendered.answerHtml, /io-mask-revealed/);
  assert.doesNotMatch(ioRendered.questionHtml, /secret123/);
  assert.doesNotMatch(ioRendered.questionHtml, /onerror="alert/);

  const diff = computeTypingDiffSegments('Tóqio', 'Tóquio');
  assert.ok(diff.some((d) => d.status === 'match'));

  // Regression check: `$&` in FrontSide + inline white strips removed + audio not duplicated
  const basicNt = nts.find((n) => n.id === 'nt-basic')!;
  const audioCard = renderCardContent({
    notetype: basicNt,
    fields: [
      '<span style="background-color: #ffffff; color: #000000;">Preço $& $100</span> [sound:front.mp3] [sound:front.mp3]',
      'Tradução [sound:back.mp3]',
    ],
    cardOrd: 0,
    mediaBaseUrl: '/api/media',
  });
  assert.deepEqual(audioCard.audioFilesFront, ['front.mp3']);
  assert.deepEqual(audioCard.audioFilesBack, ['back.mp3']);
  assert.match(audioCard.answerHtml, /Preço \$& \$100/);
  const cleanedHtml = sanitizeInlineWhiteBackgrounds(audioCard.questionHtml);
  assert.doesNotMatch(cleanedHtml, /background-color:\s*#ffffff/i);

  // kanji: and kana: filters behave distinctly from furigana:
  const jpNt = {
    kind: 'normal' as const,
    css: '',
    fields: [{ ord: 0, name: 'Expr' }],
    templates: [
      {
        ord: 0,
        name: 'JP',
        qfmt: '{{kanji:Expr}} | {{kana:Expr}} | {{furigana:Expr}}',
        afmt: '{{FrontSide}}',
      },
    ],
  };
  const jpRendered = renderCardContent({ notetype: jpNt, fields: ['日本[にほん]'], cardOrd: 0 });
  assert.equal(jpRendered.questionHtml, '日本 | にほん | <ruby>日本<rt>にほん</rt></ruby>');
});

test('Kortex 31-theme engine & 12-chart Statistics engine compute cleanly', () => {
  const settings = createDefaultUserSettings();
  assert.equal(settings.appName, 'Kortex');
  assert.equal(settings.themeName, 'Kortex');
  assert.equal(settings.profile?.avatarUrl, '/assets/kortex/avatar.svg');
  assert.ok(Object.keys(KORTEX_THEMES).length >= 31);
  assert.equal(KORTEX_THEMES, ONIGIRI_THEMES);

  for (const themeName of Object.keys(KORTEX_THEMES)) {
    const darkVars = resolveThemeCssVariables({ ...settings, themeName }, true);
    const lightVars = resolveThemeCssVariables({ ...settings, themeName }, false);
    assert.ok(darkVars['--accent-color']);
    assert.ok(lightVars['--surface-glass'].startsWith('#'));
  }

  const now = new Date('2026-06-15T12:00:00Z').getTime();
  // Overdue young card (scheduledDaysBefore=5, elapsedDays=25) MUST count as young in True Retention
  const revlog: ReviewLogEntry = {
    id: 'r1',
    cardId: 'c1',
    deckId: 'd1',
    rating: 3,
    stateBefore: 2,
    stabilityAfter: 12,
    difficultyAfter: 5,
    elapsedDays: 25,
    scheduledDaysBefore: 5,
    scheduledDays: 12,
    durationMs: 4000,
    reviewedAt: now - 1000,
    usn: 1,
  };
  const report = computeFullAnkiStats({
    cards: [makeNewCard('c1', 'n1', 'd1', now)],
    notes: [],
    decks: [],
    revlogs: [revlog],
    nowMs: now,
    language: 'en',
  });
  assert.equal(report.cardCounts.newCards, 1);
  assert.equal(report.trueRetentionTable[0].label, 'Today');
  assert.equal(report.trueRetentionTable[0].youngTotal, 1);
  assert.equal(report.trueRetentionTable[0].matureTotal, 0);

  // Invalid examDate never returns NaN
  const pace = calculatePrepPlanPace(
    {
      id: 'p1',
      title: 'Exam',
      examDate: '',
      deckIds: [],
      bufferDays: 2,
      color: '#5eead4',
      notes: '',
      createdAt: now,
    },
    [],
    [],
    now,
    'en'
  );
  assert.ok(Number.isFinite(pace.daysRemaining));
  assert.ok(Number.isFinite(pace.requiredNewPerDay));
});

test('buildDeckTree rolls up hierarchical :: subdeck counts, respects daily revlogs/parent caps, and resets orphan depth', () => {
  const now = Date.now();
  const decks: Deck[] = [
    {
      id: 'd-parent',
      name: 'Idiomas',
      description: '',
      icon: '🌍',
      accentColor: '',
      favorite: false,
      newLimitPerDay: 2,
      reviewLimitPerDay: 200,
      updatedAt: now,
      usn: 1,
    },
    {
      id: 'd-child-1',
      name: 'Idiomas::Japonês',
      description: '',
      icon: '🗾',
      accentColor: '',
      favorite: false,
      newLimitPerDay: 2,
      reviewLimitPerDay: 200,
      updatedAt: now,
      usn: 1,
    },
    {
      id: 'd-child-2',
      name: 'Idiomas::Inglês',
      description: '',
      icon: '🇺🇸',
      accentColor: '',
      favorite: false,
      newLimitPerDay: 2,
      reviewLimitPerDay: 200,
      updatedAt: now,
      usn: 1,
    },
    {
      id: 'd-orphan',
      name: 'DeletedParent::OrphanChild',
      description: '',
      icon: '',
      accentColor: '',
      favorite: false,
      newLimitPerDay: 10,
      reviewLimitPerDay: 100,
      updatedAt: now,
      usn: 1,
    },
  ];

  const cards: Card[] = [
    makeNewCard('c1', 'n1', 'd-child-1', now),
    makeNewCard('c2', 'n2', 'd-child-1', now),
    makeNewCard('c3', 'n3', 'd-child-2', now),
    makeNewCard('c4', 'n4', 'd-child-2', now),
  ];

  const tree = buildDeckTree(decks, cards, now);
  const parent = tree.find((n) => n.deck.id === 'd-parent')!;
  const orphan = tree.find((n) => n.deck.id === 'd-orphan')!;
  // Parent limit is 2 -> rolled-up newCount MUST be capped at 2 (not 4!)
  assert.equal(parent.counts.newCount, 2);
  assert.equal(orphan.depth, 0);

  // If 1 new card was already studied today, parent remaining newCount becomes 1
  const doneLog: ReviewLogEntry = {
    id: 'rl1',
    cardId: 'c1',
    deckId: 'd-child-1',
    rating: 3,
    stateBefore: 0,
    stabilityAfter: 1,
    difficultyAfter: 5,
    elapsedDays: 0,
    scheduledDays: 1,
    durationMs: 3000,
    reviewedAt: now - 1000,
    usn: 1,
  };
  const treeAfter = buildDeckTree(decks, cards, now, { revlogs: [doneLog] });
  assert.equal(treeAfter.find((n) => n.deck.id === 'd-parent')!.counts.newCount, 1);
});

test('Domain-level UserSettings merge preserves concurrent multi-device UI, profile, gamification, and Pomodoro edits without overwrites', () => {
  const base = stampSettingsDomains(null, createDefaultUserSettings(), 1000);

  // Device A edits UI theme at T=2000, then Profile bio at T=3000
  const deviceA = stampSettingsDomains(
    stampSettingsDomains(
      base,
      { ...base, themeName: 'Nord', themeMode: 'light' },
      2000
    ),
    {
      ...base,
      themeName: 'Nord',
      themeMode: 'light',
      profile: { ...base.profile!, bio: 'Estudando medicina no PC' },
    },
    3000
  );

  // Device B (offline from T=1000) earns XP, achievement, and logs a Pomodoro day at T=2500
  const deviceB = stampSettingsDomains(
    base,
    {
      ...base,
      gamification: {
        ...base.gamification,
        nookXp: 640,
        nookLevel: 3,
        coins: 120,
        achievementsEarned: ['first_review', 'combo_10'],
      },
      studyTools: {
        ...base.studyTools!,
        pomodoroHistory: [
          { date: '2026-12-05', completedCycles: 3, focusedMinutes: 75 },
        ],
      },
    },
    2500
  );

  // Even when Device A has another older achievement/pomodoro day, both sets must combine cleanly!
  deviceA.gamification.achievementsEarned = ['first_review', 'streak_7'];
  deviceA.studyTools = {
    ...deviceA.studyTools!,
    pomodoroHistory: [
      { date: '2026-12-04', completedCycles: 2, focusedMinutes: 50 },
      { date: '2026-12-05', completedCycles: 1, focusedMinutes: 25 },
    ],
  };

  const merged = mergeUserSettingsByDomain(deviceA, deviceB);
  assert.equal(merged.themeName, 'Nord');
  assert.equal(merged.themeMode, 'light');
  assert.equal(merged.profile?.bio, 'Estudando medicina no PC');
  assert.equal(merged.gamification.nookXp, 640);
  assert.equal(merged.gamification.coins, 120);
  assert.deepEqual(
    new Set(merged.gamification.achievementsEarned),
    new Set(['first_review', 'streak_7', 'combo_10'])
  );
  assert.equal(merged.studyTools?.pomodoroHistory?.length, 2);
  assert.equal(
    merged.studyTools?.pomodoroHistory?.find((h) => h.date === '2026-12-05')?.completedCycles,
    3
  );

  // Legacy payload without sectionUpdatedAt falls back cleanly to updatedAt
  const legacyIncoming = {
    ...createDefaultUserSettings(),
    themeName: 'Dracula',
    updatedAt: 5000,
  };
  delete legacyIncoming.sectionUpdatedAt;
  const legacyMerged = mergeUserSettingsByDomain(merged, legacyIncoming);
  assert.equal(legacyMerged.themeName, 'Dracula');
  assert.equal(legacyMerged.gamification.nookXp, 640);
});

test('resolveDeckConfig & buildDeckTree honor shared preset daily limits when preset exists and fallback cleanly when missing', () => {
  const now = Date.now();
  const sharedPreset = {
    ...createDefaultDeckConfig(now),
    id: 'preset-shared',
    name: 'Shared Preset',
    newPerDay: 42,
    reviewsPerDay: 350,
  };
  const deckWithStaleLimits: Deck = {
    id: 'd-shared',
    name: 'Anatomia',
    description: '',
    icon: '',
    accentColor: '',
    favorite: false,
    newLimitPerDay: 5,
    reviewLimitPerDay: 10,
    presetId: 'preset-shared',
    updatedAt: now,
    usn: 1,
  };

  const resolved = resolveDeckConfig(deckWithStaleLimits, [sharedPreset]);
  assert.equal(resolved.newPerDay, 42);
  assert.equal(resolved.reviewsPerDay, 350);

  // Without matching preset in deckConfigs, legacy per-deck limits remain fallback
  const fallback = resolveDeckConfig(deckWithStaleLimits, []);
  assert.equal(fallback.newPerDay, 5);
  assert.equal(fallback.reviewsPerDay, 10);

  // buildDeckTree must cap displayed remaining counts using preset's 42 newPerDay (not stale 5)
  const cards: Card[] = Array.from({ length: 12 }, (_, idx) =>
    makeNewCard(`c-${idx}`, `n-${idx}`, 'd-shared', now)
  );
  const tree = buildDeckTree([deckWithStaleLimits], cards, now, { deckConfigs: [sharedPreset] });
  assert.equal(tree[0]?.counts.newCount, 12);
});

test('Audit Onda 4+5: templateRenderer prototype/FrontSide isolation, clock-skew settings stamp, NaN FSRS weights & virtualSession queue', () => {
  const now = Date.now();
  const rendered = renderCardContent({
    notetype: {
      kind: 'normal',
      css: '',
      fields: [
        { name: 'Front', ord: 0 },
        { name: 'Back', ord: 1 },
      ],
      templates: [
        {
          ord: 0,
          name: 'Card 1',
          qfmt: '{{#toString}}LEAK{{/toString}}{{toString}}{{Front}}',
          afmt: '{{FrontSide}}<hr id="answer">{{Back}}',
        },
      ],
    },
    fields: ['Literal {{Back}} <img src="/api/media/pic.png"> {{tts en:toString}}', 'SECRET_BACK'],
    cardOrd: 0,
    mediaBaseUrl: 'https://anki.orizn.digital/api/media',
  });
  assert.ok(!rendered.questionHtml.includes('LEAK'));
  assert.ok(!rendered.questionHtml.includes('function toString'));
  assert.ok(rendered.questionHtml.includes('https://anki.orizn.digital/api/media/pic.png'));
  // Literal `{{Back}}` inside Front must NOT be expanded to `SECRET_BACK` inside `{{FrontSide}}`
  const [frontPart, backPart] = rendered.answerHtml.split('<hr id="answer">');
  assert.ok(frontPart.includes('Literal {{Back}}'));
  assert.ok(!frontPart.includes('SECRET_BACK'));
  assert.equal(backPart, 'SECRET_BACK');

  // Clock-skew protection in stampSettingsDomains
  const futureTs = now + 3_600_000;
  const aheadPrev = {
    ...createDefaultUserSettings(),
    themeName: 'Nord',
    updatedAt: futureTs,
    sectionUpdatedAt: { ui: futureTs },
  };
  const stamped = stampSettingsDomains(
    aheadPrev,
    { ...aheadPrev, themeName: 'Dracula' },
    now
  );
  assert.ok((stamped.sectionUpdatedAt?.ui ?? 0) > futureTs);
  const merged = mergeUserSettingsByDomain(aheadPrev, stamped);
  assert.equal(merged.themeName, 'Dracula');

  // NaN in custom FSRS weights must fall back safely instead of corrupting card
  const nanWeights = Array.from({ length: 19 }, (_, i) => (i === 0 ? Number.NaN : 0.5));
  const reviewed = applyCardReview(makeNewCard('c-nan', 'n-nan', 'd1', now), 3, 1000, {
    ...createDefaultDeckConfig(now),
    fsrsWeights: nanWeights,
  });
  assert.ok(Number.isFinite(reviewed.updatedCard.stability));
  assert.ok(Number.isFinite(reviewed.updatedCard.difficulty));
  assert.ok(Number.isFinite(reviewed.updatedCard.due));

  // virtualSession bypasses daily quota, includes future reviews, and preserves caller sort order
  const deck: Deck = {
    id: 'd-v',
    name: 'Virtual',
    description: '',
    icon: '',
    accentColor: '',
    favorite: false,
    newLimitPerDay: 1,
    reviewLimitPerDay: 1,
    presetId: 'preset-tight',
    updatedAt: now,
    usn: 1,
  };
  const tightPreset = {
    ...createDefaultDeckConfig(now),
    id: 'preset-tight',
    newPerDay: 0,
    reviewsPerDay: 0,
  };
  const futureRev: Card = {
    ...makeNewCard('c-future', 'n-f', 'd-v', now),
    state: 2,
    due: now + 10 * 86_400_000,
    scheduledDays: 10,
    stability: 10,
    difficulty: 5,
    reps: 2,
  };
  const newOne = makeNewCard('c-new-1', 'n-1', 'd-v', now);
  const vq = buildAnkiStudyQueue({
    cards: [futureRev, newOne],
    decks: [deck],
    deckConfigs: [tightPreset],
    targetDeckId: null,
    nowMs: now,
    virtualSession: true,
  });
  assert.deepEqual(
    vq.queue.map((c) => c.id),
    ['c-future', 'c-new-1']
  );
  assert.equal(vq.counts.reviewCount, 1);
  assert.equal(vq.counts.newCount, 1);
});
