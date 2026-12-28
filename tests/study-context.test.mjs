import assert from 'node:assert/strict';
import test from 'node:test';
import { getLessonBridgeStats } from '../src/data/zhongwenBridge.ts';
import {
  getBookUnitSummaries,
  getCanonicalLessonId,
  getCanonicalQuizId,
  getFinalReviewQuizId,
  getFoundationListenCompleteKey,
  getFoundationReadCompleteKey,
  getLessonStudyContext,
  getMasteryQuizId,
  getUnitLessonIds,
  getUnitReviewQuizId,
  isFoundationBook,
  parseCanonicalLessonId,
  resolveQuizBook,
} from '../src/lib/studyContext.ts';

const BOOK_IDS = ['b1', 'b2', 'b3', 'b4', 'b5'];
const LESSON_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

test('studyContext: all 60 lessons expose complete canonical metadata', () => {
  let lessonCount = 0;

  for (const bookId of BOOK_IDS) {
    for (const lessonNumber of LESSON_NUMBERS) {
      lessonCount += 1;
      const ctx = getLessonStudyContext(bookId, lessonNumber);
      const label = `${bookId} L${lessonNumber}`;

      assert.equal(ctx.bookId, bookId, `${label}: bookId`);
      assert.equal(ctx.bookNumber, Number(bookId.slice(1)), `${label}: bookNumber`);
      assert.equal(ctx.lessonNumber, lessonNumber, `${label}: lessonNumber`);
      assert.equal(ctx.unitNumber, Math.floor((lessonNumber - 1) / 3) + 1, `${label}: unitNumber`);
      assert.equal(ctx.canonicalLessonId, getCanonicalLessonId(bookId, lessonNumber), `${label}: canonicalLessonId`);
      assert.equal(ctx.canonicalQuizId, getCanonicalQuizId(bookId, lessonNumber), `${label}: canonicalQuizId`);
      assert.ok(!ctx.canonicalLessonId.includes(':'), `${label}: canonical lesson ID must not use legacy colon form`);
      assert.ok(!ctx.canonicalQuizId.includes(':'), `${label}: canonical quiz ID must not use legacy colon form`);

      assert.ok(ctx.titleZh.trim().length > 0, `${label}: titleZh must be non-empty`);
      assert.ok(ctx.titleEn.trim().length > 0, `${label}: titleEn must be non-empty`);
      assert.ok(ctx.targetChars.length > 0, `${label}: targetChars must be non-empty`);
      assert.ok(ctx.enrollableLexemeIds.length > 0, `${label}: enrollableLexemeIds must be non-empty`);
      assert.ok(ctx.writableLexemeIds.length > 0, `${label}: writableLexemeIds must be non-empty`);

      assert.equal(new Set(ctx.targetChars).size, ctx.targetChars.length, `${label}: targetChars must be deduped`);
      assert.equal(
        new Set(ctx.enrollableLexemeIds).size,
        ctx.enrollableLexemeIds.length,
        `${label}: enrollableLexemeIds must be deduped`
      );
      assert.equal(
        new Set(ctx.writableLexemeIds).size,
        ctx.writableLexemeIds.length,
        `${label}: writableLexemeIds must be deduped`
      );

      const enrollable = new Set(ctx.enrollableLexemeIds);
      for (const id of ctx.writableLexemeIds) {
        assert.ok(enrollable.has(id), `${label}: writable ${id} must also be enrollable`);
      }
    }
  }

  assert.equal(lessonCount, 60);
});

test('studyContext: canonical lesson/quiz IDs follow Foundation vs Book 5 conventions and clamp lessons', () => {
  assert.equal(getCanonicalLessonId('b2', 5), 'b2-lesson-5');
  assert.equal(getCanonicalLessonId('b5', 5), 'lesson-5');
  assert.equal(getCanonicalQuizId('b2', 5), 'b2-lesson-5');
  assert.equal(getCanonicalQuizId('b5', 5), 'lesson-5');

  assert.equal(getCanonicalLessonId('b2', 0), 'b2-lesson-1');
  assert.equal(getCanonicalLessonId('b5', 99), 'lesson-12');

  assert.deepEqual(getUnitLessonIds('b2', 2), ['b2-lesson-4', 'b2-lesson-5', 'b2-lesson-6']);
  assert.deepEqual(getUnitLessonIds('b5', 2), ['lesson-4', 'lesson-5', 'lesson-6']);

  assert.deepEqual(parseCanonicalLessonId('b2:lesson-5'), {
    bookId: 'b2',
    bookNumber: 2,
    lessonNumber: 5,
    canonicalLessonId: 'b2-lesson-5',
  });
  assert.deepEqual(parseCanonicalLessonId('b5-lesson-3'), {
    bookId: 'b5',
    bookNumber: 5,
    lessonNumber: 3,
    canonicalLessonId: 'lesson-3',
  });
  assert.deepEqual(parseCanonicalLessonId('lesson-7'), {
    bookId: 'b5',
    bookNumber: 5,
    lessonNumber: 7,
    canonicalLessonId: 'lesson-7',
  });
  assert.deepEqual(parseCanonicalLessonId('b2:lesson-99', 'b1'), {
    bookId: 'b2',
    bookNumber: 2,
    lessonNumber: 12,
    canonicalLessonId: 'b2-lesson-12',
  });

  assert.equal(getLessonStudyContext('b2', 0).lessonNumber, 1);
  assert.equal(getLessonStudyContext('b2', 0).canonicalLessonId, 'b2-lesson-1');
  assert.equal(getLessonStudyContext('b5', 99).lessonNumber, 12);
  assert.equal(getLessonStudyContext('b5', 99).canonicalLessonId, 'lesson-12');
});

test('studyContext: reading modes, key sentences, and support flags match per-book authored content', () => {
  for (const bookId of ['b1', 'b2', 'b3', 'b4']) {
    assert.equal(isFoundationBook(bookId), true);
    for (const lessonNumber of LESSON_NUMBERS) {
      const ctx = getLessonStudyContext(bookId, lessonNumber);
      const label = `${bookId} L${lessonNumber}`;

      assert.equal(ctx.hasFullWorkshop, false, `${label}: hasFullWorkshop`);
      assert.equal(ctx.hasPdfSupport, true, `${label}: hasPdfSupport`);
      assert.deepEqual(ctx.sentenceIds, [], `${label}: Foundation context has no Book 5 sentence IDs`);

      if (bookId === 'b1' && lessonNumber <= 6) {
        assert.equal(ctx.readingMode, 'primer', `${label}: Book 1 L1-6 must be primer`);
        assert.equal(ctx.keySentence, undefined, `${label}: primer must not have keySentence`);
        assert.equal(ctx.keySentenceEn, undefined, `${label}: primer must not have keySentenceEn`);
      } else {
        assert.equal(ctx.readingMode, 'key-sentence', `${label}: must be key-sentence`);
        assert.ok(
          typeof ctx.keySentence === 'string' && ctx.keySentence.trim().length > 0,
          `${label}: key-sentence must have non-empty keySentence`
        );
      }
    }
  }

  assert.equal(isFoundationBook('b5'), false);
  for (const lessonNumber of LESSON_NUMBERS) {
    const ctx = getLessonStudyContext('b5', lessonNumber);
    const label = `b5 L${lessonNumber}`;

    assert.equal(ctx.readingMode, 'full-reader', `${label}: full-reader mode`);
    assert.equal(ctx.hasFullWorkshop, true, `${label}: hasFullWorkshop`);
    assert.equal(ctx.hasPdfSupport, false, `${label}: hasPdfSupport`);
    assert.ok(ctx.sentenceIds.length > 0, `${label}: must have sentence IDs`);
    assert.equal(new Set(ctx.sentenceIds).size, ctx.sentenceIds.length, `${label}: sentence IDs deduped`);
  }
});

test('studyContext: Book 5 preparation equals B1-4 bridge chars; Foundation dedupe totals match catalog', () => {
  for (const lessonNumber of LESSON_NUMBERS) {
    const ctx = getLessonStudyContext('b5', lessonNumber);
    const bridge = getLessonBridgeStats(`lesson-${lessonNumber}`, new Map());
    assert.deepEqual(
      ctx.preparationChars,
      bridge.uniqueB14Chars,
      `b5 L${lessonNumber}: preparationChars must equal bridge uniqueB14Chars`
    );
  }
  assert.equal(getLessonStudyContext('b5', 1).preparationChars.length, 146);

  const expectedTotals = { b1: 133, b2: 143, b3: 158, b4: 160 };
  for (const bookId of ['b1', 'b2', 'b3', 'b4']) {
    const perBook = new Set();
    for (const lessonNumber of LESSON_NUMBERS) {
      const ctx = getLessonStudyContext(bookId, lessonNumber);
      assert.deepEqual(
        ctx.preparationChars,
        ctx.targetChars,
        `${bookId} L${lessonNumber}: Foundation preparationChars mirror targetChars`
      );
      assert.deepEqual(
        ctx.enrollableLexemeIds,
        ctx.writableLexemeIds,
        `${bookId} L${lessonNumber}: Foundation writable/enrollable IDs match`
      );
      for (const ch of ctx.targetChars) perBook.add(ch);
    }
    assert.equal(perBook.size, expectedTotals[bookId], `${bookId}: deduped target character total`);
  }
});

test('studyContext: resolveQuizBook verifies all 90 canonical quiz IDs and returns null for unknown/malformed', () => {
  let total = 0;

  for (const bookId of ['b1', 'b2', 'b3', 'b4']) {
    for (const lessonNumber of LESSON_NUMBERS) {
      const quizId = getCanonicalQuizId(bookId, lessonNumber);
      assert.equal(resolveQuizBook(quizId), bookId, `${quizId} must resolve to ${bookId}`);
      total += 1;
    }
    for (let unit = 1; unit <= 4; unit += 1) {
      const quizId = getUnitReviewQuizId(bookId, unit);
      assert.equal(quizId, `${bookId}-review-${unit}`);
      assert.equal(resolveQuizBook(quizId), bookId, `${quizId} must resolve to ${bookId}`);
      total += 1;
    }
    assert.equal(getFinalReviewQuizId(bookId), `${bookId}-final-test`);
    assert.equal(getMasteryQuizId(bookId), `${bookId}-final-test`);
    const finalQuizId = `${bookId}-final-test`;
    assert.equal(resolveQuizBook(finalQuizId), bookId, `${finalQuizId} must resolve to ${bookId}`);
    total += 1;
  }

  for (const lessonNumber of LESSON_NUMBERS) {
    const quizId = getCanonicalQuizId('b5', lessonNumber);
    assert.equal(resolveQuizBook(quizId), 'b5', `${quizId} must resolve to b5`);
    total += 1;
  }
  for (let unit = 1; unit <= 4; unit += 1) {
    assert.equal(getUnitReviewQuizId('b5', unit), `review-${unit}`);
    assert.equal(getUnitReviewQuizId('b2', unit), `b2-review-${unit}`);
    assert.equal(resolveQuizBook(`review-${unit}`), 'b5');
    assert.equal(resolveQuizBook(`hsk-unit-${unit}`), 'b5');
    total += 2;
  }
  assert.equal(getFinalReviewQuizId('b5'), 'final-review');
  assert.equal(getMasteryQuizId('b5'), 'hsk-book5-full');
  assert.equal(resolveQuizBook('final-review'), 'b5');
  assert.equal(resolveQuizBook('hsk-book5-full'), 'b5');
  total += 2;

  assert.equal(total, 90);
  assert.equal(resolveQuizBook('  b2-lesson-5  '), 'b2');

  for (const bad of [
    '',
    '   ',
    'b2:lesson-5',
    'b6-lesson-1',
    'b1-lesson-13',
    'lesson-13',
    'review-5',
    'hsk-unit-5',
    'b5-lesson-1',
    'nope',
    null,
    undefined,
  ]) {
    assert.equal(resolveQuizBook(bad), null, `resolveQuizBook(${JSON.stringify(bad)}) must be null`);
  }
});

test('studyContext: activity log keys, book unit summaries, and unit quiz IDs are canonical', () => {
  assert.equal(getFoundationReadCompleteKey('b2', 3), 'read-complete-b2-lesson-3');
  assert.equal(getFoundationReadCompleteKey('b5', 3), 'read-complete-lesson-3');
  assert.equal(getFoundationListenCompleteKey('b4', 11), 'listen-complete-b4-lesson-11');
  assert.equal(getFoundationListenCompleteKey('b5', 11), 'listen-complete-lesson-11');

  for (const bookId of BOOK_IDS) {
    const unitSummaries = getBookUnitSummaries(bookId);
    assert.equal(unitSummaries.length, 4, `${bookId}: 4 units`);
    unitSummaries.forEach((unit, index) => {
      const unitNumber = index + 1;
      assert.equal(unit.unitNumber, unitNumber);
      assert.ok(unit.title.trim().length > 0, `${bookId} unit ${unitNumber}: title`);
      assert.equal(unit.lessons.length, 3, `${bookId} unit ${unitNumber}: 3 lessons`);
      assert.deepEqual(
        unit.lessons.map((l) => l.canonicalLessonId),
        getUnitLessonIds(bookId, unitNumber),
        `${bookId} unit ${unitNumber}: canonical lesson IDs`
      );
      assert.equal(
        unit.unitReviewQuizId,
        getUnitReviewQuizId(bookId, unitNumber),
        `${bookId} unit ${unitNumber}: unit review quiz ID`
      );
      assert.equal(resolveQuizBook(unit.unitReviewQuizId), bookId);
    });
  }
});
