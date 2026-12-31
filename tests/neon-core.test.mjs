import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LEXEME_MAP,
  PREREQS_CATALOG,
  resolveCharacterLexemeId,
  resolveLexemeId,
  UNIQUE_PREREQ_CATALOG,
} from '../src/data/curriculum.ts';
import {
  buildDailyQueue,
  buildWritingQueue,
  createInitialRecord,
  createKnownFsrsCard,
  gradeRecord,
  gradeWritingRecord,
  Rating,
  State,
} from '../src/lib/fsrs.ts';
import {
  buildPlacementTest,
  buildPlacementUpdates,
  createPlacementSeed,
} from '../src/lib/placementTest.ts';
import {
  advanceReviewSession,
  buildEqualLengthToneChoices,
  createReviewSession,
  getCurrentSessionItem,
  getSessionProgress,
  maskClozeOccurrences,
  syncSessionWithTime,
} from '../src/lib/reviewSession.ts';
import { isShortcutBlocked } from '../src/lib/shortcutGuard.ts';
import { computeKeyboardInset } from '../src/lib/useVisualViewport.ts';

test('N2: all 597 prereq entries (and every unique prereq char) resolve cleanly in LEXEME_MAP with zero unresolved IDs', () => {
  assert.equal(PREREQS_CATALOG.length, 597);
  assert.ok(UNIQUE_PREREQ_CATALOG.length >= 590);
  let resolvedCount = 0;
  for (const item of PREREQS_CATALOG) {
    const charId = resolveCharacterLexemeId(item.char);
    assert.ok(charId, `Missing canonical lexemeId for prereq char ${item.char}`);
    assert.ok(
      LEXEME_MAP.has(charId),
      `Resolved id ${charId} for ${item.char} must exist in LEXEME_MAP`
    );
    // Alias translation: c-X <-> p-X always returns canonical registered ID
    assert.equal(resolveLexemeId(item.char, `c-${item.char}`), charId);
    assert.equal(resolveLexemeId(item.char, `p-${item.char}`), charId);
    resolvedCount += 1;
  }
  assert.equal(resolvedCount, 597);

  // Strict resolveLexemeId NEVER returns an unvalidated string
  assert.equal(resolveLexemeId('不存在的词', 'orphan-id-999'), undefined);
  assert.equal(resolveLexemeId('不存在的词'), undefined);
  assert.equal(resolveLexemeId('', 'bad-id'), undefined);
  assert.equal(resolveCharacterLexemeId(''), undefined);
  assert.equal(resolveCharacterLexemeId('超市'), undefined);

  // Known Book 5 vocab resolves to its exact vocab ID
  const chaoshiId = resolveLexemeId('超市');
  assert.ok(chaoshiId && LEXEME_MAP.has(chaoshiId));
});

test('N2: createKnownFsrsCard produces a valid graduated State.Review card (not State.New)', () => {
  const now = new Date('2026-12-25T10:00:00.000Z');
  const card = createKnownFsrsCard(now);
  assert.equal(card.state, State.Review);
  assert.notEqual(card.state, State.New);
  assert.ok(card.reps >= 1);
  assert.ok(card.stability >= 10);
  assert.ok(card.difficulty > 0);
  assert.ok(card.scheduled_days >= 10);
  assert.ok(card.due.getTime() > now.getTime());
  assert.equal(card.last_review?.getTime(), now.getTime());
});

test('N3: same-day FSRS Learning/Relearning step (Again) re-enters queue when due <= now', () => {
  const t0 = new Date('2026-12-25T09:00:00.000Z');
  const rec = createInitialRecord('w-chaoshi', t0);
  const { updated } = gradeRecord(rec, Rating.Again, t0, 0.88);

  assert.ok(
    updated.fsrsCard.state === State.Learning || updated.fsrsCard.state === State.Relearning,
    'Grading Again should place card in Learning or Relearning'
  );
  const dueMs = updated.fsrsCard.due.getTime();
  assert.ok(dueMs > t0.getTime(), 'Again step should be scheduled slightly in the future');

  // Right at t0 (before due step elapses): not ready yet, nextDueAt reports exact wake time
  const beforeDue = buildDailyQueue([updated], { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 }, t0);
  assert.equal(beforeDue.queue.length, 0);
  assert.equal(beforeDue.nextDueAt, updated.fsrsCard.due.toISOString());

  // At due + 1s (same day!): card re-enters the queue despite lastReviewedAt being today!
  const afterDue = new Date(dueMs + 1000);
  const readyNow = buildDailyQueue([updated], { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 }, afterDue);
  assert.equal(readyNow.queue.length, 1);
  assert.equal(readyNow.queue[0].lexemeId, 'w-chaoshi');
  assert.equal(readyNow.learningDueCount, 1);

  // Writing track same-day Again re-entry behaves identically
  const { updated: wUpdated } = gradeWritingRecord(rec, Rating.Again, t0, 0.88);
  const wDueMs = wUpdated.writingFsrsCard.due.getTime();
  const wBefore = buildWritingQueue([wUpdated], { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 }, t0);
  assert.equal(wBefore.queue.length, 0);
  assert.equal(wBefore.nextDueAt, wUpdated.writingFsrsCard.due.toISOString());

  const wReady = buildWritingQueue(
    [wUpdated],
    { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 },
    new Date(wDueMs + 1000)
  );
  assert.equal(wReady.queue.length, 1);
  assert.equal(wReady.queue[0].lexemeId, 'w-chaoshi');
});

test('N3: reviewSession preserves 2:1 unified interleaving and counts down cleanly without inflating', () => {
  const now = new Date('2026-12-25T10:00:00.000Z');
  const pastDue = new Date('2026-12-20T10:00:00.000Z');

  // Create 8 recognition-due records and 4 writing-due records (12 distinct items total)
  const records = [];
  for (let i = 0; i < 8; i++) {
    const r = createInitialRecord(`rec-${i}`, pastDue);
    r.fsrsCard = {
      ...createKnownFsrsCard(pastDue),
      due: pastDue,
      reps: 2,
      stability: 3,
    };
    r.writingFsrsCard = createKnownFsrsCard(now); // writing not due
    records.push(r);
  }
  for (let i = 0; i < 4; i++) {
    const r = createInitialRecord(`wrt-${i}`, pastDue);
    r.fsrsCard = createKnownFsrsCard(now); // recognition not due
    r.writingFsrsCard = {
      ...createKnownFsrsCard(pastDue),
      due: pastDue,
      stability: 2,
    };
    records.push(r);
  }

  let session = createReviewSession(
    records,
    { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 },
    'unified',
    now,
    () => true,
    () => true
  );

  assert.equal(session.initialTotal, 12);
  assert.equal(session.items.length, 12);
  // Check exact 2:1 interleaving pattern: R, R, W, R, R, W, ...
  assert.deepEqual(
    session.items.map((item) => item.track),
    [
      'recognition',
      'recognition',
      'writing',
      'recognition',
      'recognition',
      'writing',
      'recognition',
      'recognition',
      'writing',
      'recognition',
      'recognition',
      'writing',
    ]
  );

  // Grade all 12 items Good one by one: remaining strictly decreases 12 -> 11 -> ... -> 0
  const recordMap = new Map(records.map((r) => [r.lexemeId, r]));
  let expectedRemaining = 12;
  const servedTracks = [];

  while (true) {
    const current = getCurrentSessionItem(session, recordMap, now, () => true);
    if (!current) break;
    servedTracks.push(current.item.track);

    const { updated } =
      current.item.track === 'writing'
        ? gradeWritingRecord(current.record, Rating.Good, now, 0.88)
        : gradeRecord(current.record, Rating.Good, now, 0.88);
    recordMap.set(updated.lexemeId, updated);
    session = advanceReviewSession(session, current.item, updated, Rating.Good, now);
    expectedRemaining -= 1;

    const prog = getSessionProgress(session);
    assert.equal(prog.remaining, expectedRemaining);
    assert.equal(prog.total, 12);
  }

  assert.equal(expectedRemaining, 0);
  assert.equal(servedTracks.length, 12);
  // Verify exact 2:1 order was delivered end-to-end
  assert.equal(servedTracks[0], 'recognition');
  assert.equal(servedTracks[1], 'recognition');
  assert.equal(servedTracks[2], 'writing');
  assert.equal(servedTracks[3], 'recognition');
  assert.equal(servedTracks[4], 'recognition');
  assert.equal(servedTracks[5], 'writing');

  // Verify Again requeues and re-enters once due
  const againRec = createInitialRecord('again-1', pastDue);
  againRec.fsrsCard = {
    ...createKnownFsrsCard(pastDue),
    due: pastDue,
    reps: 2,
    stability: 3,
  };
  let s2 = createReviewSession(
    [againRec],
    { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 },
    'recognize',
    now,
    () => true,
    () => true
  );
  const { updated: lapsed } = gradeRecord(againRec, Rating.Again, now, 0.88);
  const map2 = new Map([[lapsed.lexemeId, lapsed]]);
  s2 = advanceReviewSession(s2, s2.items[0], lapsed, Rating.Again, now);
  assert.equal(getSessionProgress(s2).readyNow, 0);
  assert.equal(getSessionProgress(s2).waitingCount, 1);
  assert.ok(s2.nextDueAt && s2.nextDueAt > now.getTime());

  // After step due time passes, syncSessionWithTime promotes it back into active items
  const promoted = syncSessionWithTime(s2, map2, new Date(s2.nextDueAt + 1000), () => true);
  assert.equal(promoted.items.length, 1);
  assert.equal(promoted.items[0].lexemeId, 'again-1');
  assert.equal(promoted.requeued.length, 0);
});

test('N3 (F-32): equal-length tone distractors and full cloze masking', () => {
  for (const tones of [
    [1],
    [2, 4],
    [3, 2, 1],
    [4, 2, 1, 4],
  ]) {
    const choices = buildEqualLengthToneChoices(tones, `seed-${tones.join('-')}`);
    assert.equal(choices.length, 4, `Expected 4 choices for ${tones.join('-')}`);
    assert.equal(new Set(choices).size, 4, 'Choices must be unique');
    assert.ok(choices.includes(tones.join('-')), 'Choices must include the expected tone pattern');
    for (const choice of choices) {
      assert.equal(
        choice.split('-').length,
        tones.length,
        `Distractor ${choice} must match syllable length ${tones.length}`
      );
    }
  }

  // Cloze masking replaces ALL occurrences, not only the first
  assert.equal(
    maskClozeOccurrences('我喜欢学习，他也喜欢学习。', '喜欢'),
    '我____学习，他也____学习。'
  );
  assert.equal(maskClozeOccurrences('天天向上，天天快乐', '天'), '________向上，________快乐');
  assert.equal(maskClozeOccurrences('超市在学校旁边', '文具'), '____ (超市在学校旁边)');
});

test('N5: placementTest produces varied seeded runs and preserves existing flagged weaknesses', () => {
  const seedA = createPlacementSeed(2026);
  const seedB = createPlacementSeed(seedA);
  assert.notEqual(seedA, 2026);
  assert.notEqual(seedA, seedB);

  const runA = buildPlacementTest(seedA).map((i) => i.char);
  const runB = buildPlacementTest(seedB).map((i) => i.char);
  assert.equal(runA.length, 28);
  assert.equal(runB.length, 28);
  assert.notDeepEqual(runA, runB, 'Different seeds should sample different placement characters');

  // Preserve manually flagged needs-review characters by default
  const book1Items = UNIQUE_PREREQ_CATALOG.filter((c) => c.book === 1);
  const flaggedChar = book1Items[0].char;
  const passedChar = book1Items[1].char;
  const missedChar = book1Items[2].char;
  const existingStatuses = new Map([[flaggedChar, 'needs-review']]);

  const updates = buildPlacementUpdates([1], [missedChar], UNIQUE_PREREQ_CATALOG, {
    existingStatuses,
    preserveFlagged: true,
    passedChars: [passedChar],
  });

  assert.ok(!updates.knownChars.includes(flaggedChar), 'Manually flagged char must not be overwritten to Known');
  assert.ok(updates.preservedFlaggedChars.includes(flaggedChar));
  assert.ok(updates.directlyTestedKnownChars.includes(passedChar));
  assert.ok(updates.inferredKnownChars.length > 0);
  assert.ok(!updates.inferredKnownChars.includes(passedChar));
  assert.ok(updates.reviewChars.includes(missedChar));
});

test('N4: shortcutGuard blocks modified, composing, repeated, modal-open, and editable/interactive keys', () => {
  const makeEvent = (overrides = {}) => ({
    defaultPrevented: false,
    isComposing: false,
    keyCode: 65,
    repeat: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    key: 'r',
    code: 'KeyR',
    target: { tagName: 'DIV', isContentEditable: false },
    ...overrides,
  });

  assert.equal(isShortcutBlocked(makeEvent()), false);
  assert.equal(isShortcutBlocked(makeEvent({ defaultPrevented: true })), true);
  assert.equal(isShortcutBlocked(makeEvent({ isComposing: true })), true);
  assert.equal(isShortcutBlocked(makeEvent({ keyCode: 229 })), true);
  assert.equal(isShortcutBlocked(makeEvent({ repeat: true })), true);
  assert.equal(isShortcutBlocked(makeEvent({ metaKey: true })), true);
  assert.equal(isShortcutBlocked(makeEvent({ ctrlKey: true })), true);
  assert.equal(isShortcutBlocked(makeEvent({ altKey: true })), true);

  // Editable targets blocked unless allowInInputs
  assert.equal(isShortcutBlocked(makeEvent({ target: { tagName: 'INPUT' } })), true);
  assert.equal(isShortcutBlocked(makeEvent({ target: { tagName: 'TEXTAREA' } })), true);
  assert.equal(isShortcutBlocked(makeEvent({ target: { tagName: 'SELECT' } })), true);
  assert.equal(
    isShortcutBlocked(makeEvent({ target: { tagName: 'DIV', isContentEditable: true } })),
    true
  );
  assert.equal(
    isShortcutBlocked(makeEvent({ target: { tagName: 'INPUT' } }), { allowInInputs: true }),
    false
  );

  // Space/Enter on interactive button/link/tab blocked so native activation works
  assert.equal(
    isShortcutBlocked(makeEvent({ key: ' ', code: 'Space', target: { tagName: 'BUTTON' } })),
    true
  );
  assert.equal(
    isShortcutBlocked(
      makeEvent({
        key: 'Enter',
        code: 'Enter',
        target: { tagName: 'A', getAttribute: (n) => (n === 'href' ? '/review' : null) },
      })
    ),
    true
  );
  assert.equal(
    isShortcutBlocked(
      makeEvent({
        key: ' ',
        code: 'Space',
        target: { tagName: 'DIV', getAttribute: (n) => (n === 'role' ? 'tab' : null) },
      })
    ),
    true
  );

  // Modal dialog open blocks shortcuts unless allowWhenDialogOpen
  const prevDoc = globalThis.document;
  try {
    globalThis.document = {
      querySelector: (sel) => (sel.includes('data-modal-open') ? {} : null),
    };
    assert.equal(isShortcutBlocked(makeEvent()), true);
    assert.equal(isShortcutBlocked(makeEvent(), { allowWhenDialogOpen: true }), false);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('N4 (F-31): computeKeyboardInset does not misclassify pinch zoom as an open software keyboard', () => {
  // Normal unzoomed keyboard open -> 336px
  assert.equal(computeKeyboardInset(844, 508, 0, 1), 336);
  // Slight scale jitter (1.02) still reports keyboard
  assert.equal(computeKeyboardInset(844, 508, 0, 1.02), 336);
  // Pinch-zoomed viewport (scale = 1.5 shrinks vv.height to 562) -> MUST return 0!
  assert.equal(computeKeyboardInset(844, 562, 0, 1.5), 0);
  assert.equal(computeKeyboardInset(844, 422, 100, 2.0), 0);
});
