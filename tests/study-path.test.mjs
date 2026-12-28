import assert from 'node:assert/strict';
import test from 'node:test';
import { getLessonStudyContext } from '../src/lib/studyContext.ts';
import { computeLessonEvidence } from '../src/lib/studyEvidence.ts';
import { buildLessonStudyPath, computeStudyRecommendation } from '../src/lib/studyPath.ts';
import {
  buildGlobalReviewSummary,
  enrollBookUnitWith,
  getActiveBookEnrollmentSummary,
  normalizeEnrollmentOutcome,
} from '../src/lib/reviewSummary.ts';
import { createInitialRecord } from '../src/lib/fsrs.ts';
import { computeHanziMastery } from '../src/lib/hanziGuidedPractice.ts';

const NOW = new Date(2026, 5, 15, 10, 0, 0);
const ISO = NOW.toISOString();
const REVIEW_CONFIG = { newPerDay: 20, maxReviewsPerDay: 60, desiredRetention: 0.88 };

function logEntry(lexemeId, strand = 'input', timestamp = ISO) {
  return { lexemeId, rating: 3, strand, durationSec: 5, timestamp };
}

function quizAttempt(quizId, scorePct = 90, takenAt = ISO) {
  return {
    quizId,
    quizTitle: quizId,
    correct: 9,
    total: 10,
    scorePct,
    durationSec: 60,
    takenAt,
    wrongQuestionIds: [],
    bySkill: {},
  };
}

function zaojuEntry(lessonId, input = '我去超市买水果。', extra = {}) {
  return { lessonId, targetWord: '超市', input, lintIssues: [], createdAt: ISO, ...extra };
}

function writtenRecord(lexemeId, { reps = 2, stability = 2.5, lastWrittenAt } = {}) {
  const base = createInitialRecord(lexemeId, NOW);
  return {
    ...base,
    writingFsrsCard: {
      ...base.fsrsCard,
      reps,
      stability,
      due: new Date(NOW.getTime() + 86400000),
    },
    ...(lastWrittenAt ? { lastWrittenAt } : {}),
  };
}

function writtenRecords(lexemeIds, options) {
  return lexemeIds.map((id) => writtenRecord(id, options));
}

function evidenceFor(bookId, lessonNumber, extras = {}) {
  const context = getLessonStudyContext(bookId, lessonNumber);
  return computeLessonEvidence({
    context,
    records: extras.records ?? [],
    prereqs: extras.prereqs ?? [],
    logs: extras.logs ?? [],
    quizAttempts: extras.quizAttempts ?? [],
    zaojuEntries: extras.zaojuEntries ?? [],
  });
}

function recommendFor(bookId, lessonNumber, extras = {}, globalReviewDueNow = 0) {
  const evidence = evidenceFor(bookId, lessonNumber, extras);
  return computeStudyRecommendation({
    evidence,
    globalReviewDueNow,
    quizAttempts: extras.quizAttempts ?? [],
    logs: extras.logs ?? [],
    ...(extras.unitNumber ? { unitNumber: extras.unitNumber } : {}),
  });
}

function testCard(overrides = {}) {
  return {
    due: NOW,
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    reps: 0,
    lapses: 0,
    state: 0,
    ...overrides,
  };
}

function reviewRecord(lexemeId, { fsrs = {}, writing = null, lastReviewedAt, lastWrittenAt } = {}) {
  return {
    lexemeId,
    fsrsCard: testCard(fsrs),
    ...(writing ? { writingFsrsCard: testCard(writing) } : {}),
    skillStage: 'recognize',
    lapses: 0,
    tapCount: 0,
    ...(lastReviewedAt ? { lastReviewedAt } : {}),
    ...(lastWrittenAt ? { lastWrittenAt } : {}),
  };
}

function summarize(records, logs, options = {}) {
  return buildGlobalReviewSummary({
    records,
    logs,
    config: REVIEW_CONFIG,
    now: NOW,
    ...options,
  });
}

test('studyEvidence: read completion requires the exact canonical read-complete log key', () => {
  let evidence = evidenceFor('b5', 1, {
    logs: [
      logEntry('read-complete-lesson-10'),
      logEntry('read-complete-lesson-11'),
      logEntry('read-complete-lesson-12'),
    ],
  });
  assert.equal(evidence.readListen.readComplete, false);
  assert.equal(evidence.steps['read-listen'].status, 'available');
  assert.equal(evidence.steps['read-listen'].sealLabel, undefined);

  evidence = evidenceFor('b5', 1, { logs: [logEntry('read-complete-lesson-1')] });
  assert.equal(evidence.readListen.readComplete, true);
  assert.equal(evidence.steps['read-listen'].status, 'complete');
  assert.equal(evidence.steps['read-listen'].sealLabel, '已读');

  assert.equal(
    evidenceFor('b2', 1, { logs: [logEntry('read-complete-b2-lesson-1')] }).readListen.readComplete,
    true
  );
  assert.equal(
    evidenceFor('b2', 1, { logs: [logEntry('read-complete-lesson-1')] }).readListen.readComplete,
    false
  );
  assert.equal(
    evidenceFor('b1', 1, { logs: [logEntry('read-complete-b2-lesson-1')] }).readListen.readComplete,
    false
  );
  assert.equal(
    evidenceFor('b5', 1, { logs: [logEntry('read-complete-b1-lesson-1')] }).readListen.readComplete,
    false
  );
});

test('studyEvidence: prepare tracks known and flagged prereqs and seals only when fully known', () => {
  const ctx = getLessonStudyContext('b5', 1);
  const prepChars = ctx.preparationChars;
  assert.ok(prepChars.length > 0);

  let evidence = evidenceFor('b5', 1, { prereqs: new Map() });
  assert.equal(evidence.steps.prepare.status, 'available');
  assert.equal(evidence.steps.prepare.sealLabel, undefined);
  assert.deepEqual(evidence.prepare, {
    knownCount: 0,
    needsReviewCount: 0,
    unknownCount: prepChars.length,
    totalCount: prepChars.length,
  });

  evidence = evidenceFor('b5', 1, { prereqs: new Map([[prepChars[0], 'known']]) });
  assert.equal(evidence.steps.prepare.status, 'in-progress');
  assert.equal(evidence.steps.prepare.sealLabel, undefined);
  assert.equal(evidence.prepare.knownCount, 1);
  assert.equal(evidence.prepare.totalCount, prepChars.length);
  assert.equal(evidence.steps.prepare.completedCount, 1);

  const allKnown = new Map(prepChars.map((ch) => [ch, 'known']));
  evidence = evidenceFor('b5', 1, { prereqs: allKnown });
  assert.equal(evidence.steps.prepare.status, 'complete');
  assert.equal(evidence.steps.prepare.sealLabel, '已备');
  assert.equal(evidence.prepare.knownCount, prepChars.length);
  assert.equal(evidence.prepare.unknownCount, 0);

  // Also accepts the persisted PrereqStatusRecord[] shape.
  const recordList = prepChars.map((ch) => ({ char: ch, status: 'known', updatedAt: ISO }));
  assert.equal(evidenceFor('b5', 1, { prereqs: recordList }).steps.prepare.status, 'complete');

  const flagged = new Map(allKnown);
  flagged.set(prepChars[0], 'needs-review');
  evidence = evidenceFor('b5', 1, { prereqs: flagged });
  assert.equal(evidence.steps.prepare.status, 'in-progress');
  assert.equal(evidence.steps.prepare.sealLabel, undefined);
  assert.equal(evidence.prepare.needsReviewCount, 1);
  assert.equal(evidence.prepare.knownCount, prepChars.length - 1);
  assert.ok(
    evidence.steps.prepare.detail.includes('flagged'),
    'flagged prereq detail must mention flagged'
  );

  // A synthetic context with no prereq chars is not applicable.
  const noPrep = computeLessonEvidence({
    context: { ...ctx, preparationChars: [] },
    records: [],
    prereqs: new Map(),
    logs: [],
    quizAttempts: [],
    zaojuEntries: [],
  });
  assert.equal(noPrep.steps.prepare.status, 'not-applicable');
  assert.equal(noPrep.steps.prepare.sealLabel, undefined);
  assert.equal(noPrep.steps.prepare.completedCount, undefined);
  assert.equal(noPrep.steps.prepare.totalCount, undefined);
});

test('studyEvidence: write evidence counts persisted writing practice only, never recognition reviews', () => {
  const ctx = getLessonStudyContext('b5', 1);
  const writable = ctx.writableLexemeIds;
  assert.equal(writable.length, 15);

  const recognitionOnly = writable.map((id) => {
    const base = createInitialRecord(id, NOW);
    return { ...base, fsrsCard: { ...base.fsrsCard, reps: 3, stability: 5 } };
  });
  let evidence = evidenceFor('b5', 1, { records: recognitionOnly });
  assert.equal(evidence.write.writtenCount, 0);
  assert.equal(evidence.write.masteredCount, 0);
  assert.equal(evidence.steps.write.status, 'available');
  assert.equal(evidence.steps.write.sealLabel, undefined);

  evidence = evidenceFor('b5', 1, {
    records: [writtenRecord(writable[0], { reps: 1, stability: 0.5 })],
  });
  assert.equal(evidence.write.writtenCount, 1);
  assert.equal(evidence.steps.write.status, 'in-progress');
  assert.equal(evidence.steps.write.sealLabel, '已练');
  assert.equal(evidence.steps.write.completedCount, 1);
  assert.equal(evidence.steps.write.totalCount, writable.length);

  const mastered = writtenRecords(writable, { reps: 2, stability: 2.5 });
  for (const record of mastered) {
    assert.equal(computeHanziMastery(record).tier, 'mastered');
  }
  evidence = evidenceFor('b5', 1, { records: mastered });
  assert.equal(evidence.write.writtenCount, writable.length);
  assert.equal(evidence.write.masteredCount, writable.length);
  assert.equal(evidence.steps.write.status, 'complete');
  assert.equal(evidence.steps.write.sealLabel, '写会');

  // Strong recognition reviews do not grant writing mastery.
  const highRecognitionLowWriting = writable.map((id) => {
    const base = writtenRecord(id, { reps: 2, stability: 1.9 });
    return { ...base, fsrsCard: { ...base.fsrsCard, reps: 6, stability: 30 } };
  });
  evidence = evidenceFor('b5', 1, { records: highRecognitionLowWriting });
  assert.equal(evidence.write.writtenCount, writable.length);
  assert.equal(evidence.write.masteredCount, 0);
  assert.equal(evidence.steps.write.status, 'complete');
  assert.equal(evidence.steps.write.sealLabel, '已练');

  // Legacy lastWrittenAt counts as practice but not mastery.
  const lastWrittenOnly = writable.map((id) => ({
    ...createInitialRecord(id, NOW),
    lastWrittenAt: ISO,
  }));
  evidence = evidenceFor('b5', 1, { records: lastWrittenOnly });
  assert.equal(evidence.write.writtenCount, writable.length);
  assert.equal(evidence.write.masteredCount, 0);
  assert.equal(evidence.steps.write.status, 'complete');
  assert.equal(evidence.steps.write.sealLabel, '已练');

  // Records supplied as a Map behave identically.
  const recordMap = new Map(mastered.map((record) => [record.lexemeId, record]));
  evidence = evidenceFor('b5', 1, { records: recordMap });
  assert.equal(evidence.write.writtenCount, writable.length);
  assert.equal(evidence.steps.write.status, 'complete');
  assert.equal(evidence.steps.write.sealLabel, '写会');
});

test('studyEvidence: output is Book 5 only and ignores deleted, blank, and other-lesson evidence', () => {
  const foundation = evidenceFor('b1', 1, {
    zaojuEntries: [zaojuEntry('b1-lesson-1')],
    logs: [logEntry('speak-b1-lesson-1-0', 'output')],
  });
  assert.equal(foundation.output.applicable, false);
  assert.equal(foundation.output.zaojuCount, 0);
  assert.equal(foundation.output.speakingCount, 0);
  assert.equal(foundation.steps.output.status, 'not-applicable');
  assert.equal(foundation.steps.output.sealLabel, undefined);

  let evidence = evidenceFor('b5', 1, {
    zaojuEntries: [zaojuEntry('lesson-1', '我去超市买水果。', { deletedAt: ISO })],
  });
  assert.equal(evidence.output.applicable, true);
  assert.equal(evidence.output.zaojuCount, 0);
  assert.equal(evidence.steps.output.status, 'available');
  assert.equal(evidence.steps.output.sealLabel, undefined);

  evidence = evidenceFor('b5', 1, { zaojuEntries: [zaojuEntry('lesson-1', '   ')] });
  assert.equal(evidence.output.zaojuCount, 0);
  assert.equal(evidence.steps.output.status, 'available');

  evidence = evidenceFor('b5', 1, { zaojuEntries: [zaojuEntry('lesson-10')] });
  assert.equal(evidence.output.zaojuCount, 0);

  evidence = evidenceFor('b5', 1, { zaojuEntries: [zaojuEntry('lesson-1')] });
  assert.equal(evidence.output.zaojuCount, 1);
  assert.equal(evidence.steps.output.status, 'complete');
  assert.equal(evidence.steps.output.sealLabel, '已练');

  evidence = evidenceFor('b5', 1, { logs: [logEntry('speak-lesson-1-0', 'output')] });
  assert.equal(evidence.output.speakingCount, 1);
  assert.equal(evidence.steps.output.status, 'complete');

  // Duplicate prompt indices dedupe; non-numeric suffixes and other lessons do not count.
  evidence = evidenceFor('b5', 1, {
    logs: [
      logEntry('speak-lesson-1-0', 'output'),
      logEntry('speak-lesson-1-0', 'output'),
      logEntry('speak-lesson-1-1', 'output'),
      logEntry('speak-lesson-1-extra', 'output'),
      logEntry('speak-lesson-10-0', 'output'),
    ],
  });
  assert.equal(evidence.output.speakingCount, 2);
});

test('studyEvidence: quiz requires the exact canonical quiz ID and seals on best score', () => {
  let evidence = evidenceFor('b5', 1, {
    quizAttempts: ['b1-lesson-1', 'lesson-10', 'b5-lesson-1', 'review-1'].map((id) =>
      quizAttempt(id)
    ),
  });
  assert.equal(evidence.quiz.attemptCount, 0);
  assert.equal(evidence.quiz.bestScore, null);
  assert.equal(evidence.steps.quiz.status, 'available');
  assert.equal(evidence.steps.quiz.sealLabel, undefined);

  evidence = evidenceFor('b5', 1, { quizAttempts: [quizAttempt('lesson-1', 85)] });
  assert.equal(evidence.quiz.attemptCount, 1);
  assert.equal(evidence.quiz.bestScore, 85);
  assert.equal(evidence.steps.quiz.status, 'complete');
  assert.equal(evidence.steps.quiz.sealLabel, '优秀');
  assert.equal(evidence.steps.quiz.detail, 'Best 85% · 1 attempt');

  assert.equal(
    evidenceFor('b5', 1, { quizAttempts: [quizAttempt('lesson-1', 80)] }).steps.quiz.sealLabel,
    '优秀'
  );
  assert.equal(
    evidenceFor('b5', 1, { quizAttempts: [quizAttempt('lesson-1', 79.9)] }).steps.quiz.sealLabel,
    '完成'
  );
  assert.equal(
    evidenceFor('b5', 1, { quizAttempts: [quizAttempt('lesson-1', 60)] }).steps.quiz.sealLabel,
    '完成'
  );

  evidence = evidenceFor('b5', 1, {
    quizAttempts: [quizAttempt('lesson-1', 60), quizAttempt('lesson-1', 92)],
  });
  assert.equal(evidence.quiz.attemptCount, 2);
  assert.equal(evidence.quiz.bestScore, 92);
  assert.equal(evidence.steps.quiz.sealLabel, '优秀');
  assert.equal(evidence.steps.quiz.detail, 'Best 92% · 2 attempts');

  // Foundation quizzes require the book-prefixed canonical ID.
  assert.equal(
    evidenceFor('b2', 5, { quizAttempts: [quizAttempt('b2-lesson-5')] }).quiz.attemptCount,
    1
  );
  assert.equal(
    evidenceFor('b2', 5, { quizAttempts: [quizAttempt('lesson-5')] }).quiz.attemptCount,
    0
  );
});

test('studyPath: ordered 6-step path recommends exactly one next unfinished step', () => {
  const freshEvidence = evidenceFor('b5', 1);
  const freshPath = buildLessonStudyPath(freshEvidence, 0);
  assert.deepEqual(
    freshPath.map((step) => step.step),
    ['prepare', 'read-listen', 'write', 'output', 'quiz', 'review']
  );
  assert.equal(freshPath.length, 6);
  assert.deepEqual(
    freshPath.filter((step) => step.recommended).map((step) => step.step),
    ['prepare']
  );

  const readEvidence = evidenceFor('b5', 1, {
    logs: [logEntry('read-complete-lesson-1')],
  });
  assert.deepEqual(
    buildLessonStudyPath(readEvidence, 0)
      .filter((step) => step.recommended)
      .map((step) => step.step),
    ['write']
  );

  const duePath = buildLessonStudyPath(readEvidence, 2);
  assert.deepEqual(
    duePath.filter((step) => step.recommended).map((step) => step.step),
    ['write']
  );
  const reviewStep = duePath.find((step) => step.step === 'review');
  assert.ok(
    reviewStep.detail.startsWith('2 due now · '),
    'due reviews are prefixed on the review step detail'
  );
  assert.equal(
    freshPath.find((step) => step.step === 'review').detail,
    freshEvidence.steps.review.detail
  );

  const b1l1 = getLessonStudyContext('b1', 1);
  const coreDone = evidenceFor('b1', 1, {
    logs: [logEntry('read-complete-b1-lesson-1')],
    records: writtenRecords(b1l1.writableLexemeIds),
    quizAttempts: [quizAttempt('b1-lesson-1')],
  });
  assert.equal(coreDone.steps.review.status, 'in-progress');
  const coreDonePath = buildLessonStudyPath(coreDone, 0);
  assert.deepEqual(
    coreDonePath.filter((step) => step.recommended).map((step) => step.step),
    ['review']
  );
  assert.equal(coreDonePath.filter((step) => step.recommended).length, 1);
});

test('studyPath: recommendation prioritizes due reviews, then ordered lesson stages', () => {
  const fresh = recommendFor('b5', 1, {});
  assert.equal(fresh.step, 'prepare');
  assert.equal(fresh.targetTab, 'diagnostic');
  assert.equal(fresh.lessonNumber, 1);
  assert.equal(fresh.bookId, 'b5');

  const due = recommendFor('b5', 1, {}, 3);
  assert.equal(due.step, 'review');
  assert.equal(due.targetTab, 'review');
  assert.equal(due.title, 'Review due cards');
  assert.equal(due.detail, '3 cards are due now in your review queue.');
  assert.equal(due.ctaLabel, 'Start review');
  assert.equal(Object.prototype.hasOwnProperty.call(due, 'lessonNumber'), false);

  const dueOne = recommendFor(
    'b1',
    1,
    { logs: [logEntry('read-complete-b1-lesson-1')] },
    1
  );
  assert.equal(dueOne.step, 'review');
  assert.equal(dueOne.detail, '1 card is due now in your review queue.');

  // Skipping prepare moves directly to the next incomplete lesson stage.
  const skipPrepare = recommendFor('b5', 1, {
    logs: [logEntry('read-complete-lesson-1')],
  });
  assert.equal(skipPrepare.step, 'write');
  assert.equal(skipPrepare.targetTab, 'hanzi');

  const listenOnly = recommendFor('b1', 1, {
    logs: [logEntry('listen-complete-b1-lesson-1')],
  });
  assert.equal(listenOnly.step, 'read-listen');
  assert.equal(listenOnly.targetTab, 'reader');

  const b5l1 = getLessonStudyContext('b5', 1);
  const b5Written = recommendFor('b5', 1, {
    logs: [logEntry('read-complete-lesson-1')],
    records: writtenRecords(b5l1.writableLexemeIds),
  });
  assert.equal(b5Written.step, 'output');
  assert.equal(b5Written.targetTab, 'workshop');

  const b1l1 = getLessonStudyContext('b1', 1);
  const b1Quiz = recommendFor('b1', 1, {
    logs: [logEntry('read-complete-b1-lesson-1')],
    records: writtenRecords(b1l1.writableLexemeIds),
  });
  assert.equal(b1Quiz.step, 'quiz');
  assert.equal(b1Quiz.quizId, 'b1-lesson-1');
  assert.equal(b1Quiz.targetTab, 'quiz');

  // A completed quiz does not skip the still-missing writing stage.
  const writeStillOpen = recommendFor('b1', 1, {
    logs: [logEntry('read-complete-b1-lesson-1')],
    quizAttempts: [quizAttempt('b1-lesson-1')],
  });
  assert.equal(writeStillOpen.step, 'write');
});

test('studyPath: completing a 3-lesson unit recommends its unit review quiz', () => {
  const b5l3 = getLessonStudyContext('b5', 3);
  const b5UnitExtras = {
    logs: [logEntry('read-complete-lesson-3')],
    records: writtenRecords(b5l3.writableLexemeIds),
    zaojuEntries: [zaojuEntry('lesson-3')],
    quizAttempts: [
      quizAttempt('lesson-1'),
      quizAttempt('lesson-2'),
      quizAttempt('lesson-3'),
    ],
  };

  const unitReview = recommendFor('b5', 3, b5UnitExtras);
  assert.deepEqual(unitReview, {
    step: 'unit-review',
    title: 'Take Unit 1 Review',
    detail: 'All 3 lessons in Unit 1 are complete. Check retention with the unit review.',
    ctaLabel: 'Start unit review',
    bookId: 'b5',
    quizId: 'review-1',
    targetTab: 'quiz',
  });

  const afterReview = recommendFor('b5', 3, {
    ...b5UnitExtras,
    quizAttempts: [...b5UnitExtras.quizAttempts, quizAttempt('review-1')],
  });
  assert.equal(afterReview.step, 'read-listen');
  assert.equal(afterReview.lessonNumber, 4);
  assert.equal(afterReview.targetTab, 'reader');
  assert.equal(afterReview.title, 'Continue to Lesson 4');

  // Incomplete unit lessons (missing lesson 2 evidence) defer the unit review.
  const incompleteUnit = recommendFor('b5', 3, {
    ...b5UnitExtras,
    quizAttempts: [quizAttempt('lesson-1'), quizAttempt('lesson-3')],
  });
  assert.equal(incompleteUnit.step, 'read-listen');
  assert.equal(incompleteUnit.lessonNumber, 4);

  // Foundation books use book-prefixed unit review quiz IDs.
  const b1l3 = getLessonStudyContext('b1', 3);
  const foundationUnit = recommendFor('b1', 3, {
    logs: [logEntry('read-complete-b1-lesson-3')],
    records: writtenRecords(b1l3.writableLexemeIds),
    quizAttempts: [
      quizAttempt('b1-lesson-1'),
      quizAttempt('b1-lesson-2'),
      quizAttempt('b1-lesson-3'),
    ],
  });
  assert.equal(foundationUnit.step, 'unit-review');
  assert.equal(foundationUnit.quizId, 'b1-review-1');
  assert.equal(foundationUnit.title, 'Take Unit 1 Review');
});

test('studyPath: lesson 12 recommends final review and mastery, never looping back to lesson 1', () => {
  const b5l12 = getLessonStudyContext('b5', 12);
  const base12 = {
    logs: [logEntry('read-complete-lesson-12')],
    records: writtenRecords(b5l12.writableLexemeIds),
    zaojuEntries: [zaojuEntry('lesson-12')],
    quizAttempts: [
      quizAttempt('lesson-10'),
      quizAttempt('lesson-11'),
      quizAttempt('lesson-12'),
    ],
  };

  const withoutUnitReview = recommendFor('b5', 12, base12);
  assert.equal(withoutUnitReview.step, 'unit-review');
  assert.equal(withoutUnitReview.quizId, 'review-4');
  assert.equal(withoutUnitReview.lessonNumber, undefined);

  const withUnitReview = {
    ...base12,
    quizAttempts: [...base12.quizAttempts, quizAttempt('review-4')],
  };
  const finalReview = recommendFor('b5', 12, withUnitReview);
  assert.deepEqual(finalReview, {
    step: 'final-review',
    title: 'Final Review',
    detail: 'Lesson 12 is complete. Take the Book 5 final review next.',
    ctaLabel: 'Take final review',
    bookId: 'b5',
    quizId: 'final-review',
    targetTab: 'quiz',
  });

  const withFinalReview = {
    ...withUnitReview,
    quizAttempts: [...withUnitReview.quizAttempts, quizAttempt('final-review')],
  };
  const mockExam = recommendFor('b5', 12, withFinalReview);
  assert.equal(mockExam.step, 'final-review');
  assert.equal(mockExam.quizId, 'hsk-book5-full');
  assert.equal(mockExam.title, 'HSK Book 5 Mock Exam');
  assert.equal(mockExam.ctaLabel, 'Take mock exam');

  const withCapstone = {
    ...withFinalReview,
    quizAttempts: [...withFinalReview.quizAttempts, quizAttempt('hsk-book5-full')],
  };
  const maintenance = recommendFor('b5', 12, withCapstone);
  assert.equal(maintenance.step, 'review');
  assert.equal(maintenance.targetTab, 'review');
  assert.equal(maintenance.title, 'Maintain mastery in Review');
  assert.equal(maintenance.lessonNumber, undefined);

  for (let bookNumber = 1; bookNumber <= 4; bookNumber += 1) {
    const bookId = `b${bookNumber}`;
    const nextBookNumber = bookNumber + 1;
    const ctx = getLessonStudyContext(bookId, 12);
    const base = {
      logs: [logEntry(`read-complete-${bookId}-lesson-12`)],
      records: writtenRecords(ctx.writableLexemeIds),
      quizAttempts: [
        quizAttempt(`b${bookNumber}-lesson-10`),
        quizAttempt(`b${bookNumber}-lesson-11`),
        quizAttempt(`b${bookNumber}-lesson-12`),
        quizAttempt(`b${bookNumber}-review-4`),
      ],
    };

    const mastery = recommendFor(bookId, 12, base);
    assert.equal(mastery.step, 'final-review', `${bookId}: mastery step`);
    assert.equal(mastery.quizId, `${bookId}-final-test`, `${bookId}: mastery quiz ID`);
    assert.equal(mastery.title, 'Volume Mastery Test');
    assert.equal(mastery.ctaLabel, 'Take mastery test');
    assert.equal(mastery.lessonNumber, undefined);

    const nextBook = recommendFor(bookId, 12, {
      ...base,
      quizAttempts: [...base.quizAttempts, quizAttempt(`${bookId}-final-test`)],
    });
    assert.deepEqual(nextBook, {
      step: 'next-book',
      title: `Continue to Book ${nextBookNumber}`,
      detail: `Book ${bookNumber} is complete. Open Book ${nextBookNumber} when you are ready.`,
      ctaLabel: `Open Book ${nextBookNumber}`,
      bookId: `b${nextBookNumber}`,
      lessonNumber: 1,
      targetTab: 'reader',
    });
  }
});

test('reviewSummary: counts due tracks, same-day waiting steps, real logs, and the complete seal', () => {
  const todayLog = {
    lexemeId: 'h_超',
    rating: 3,
    strand: 'language',
    durationSec: 8,
    timestamp: ISO,
  };
  const yesterdayLog = {
    ...todayLog,
    timestamp: new Date(NOW.getTime() - 86400000).toISOString(),
  };
  const syntheticTodayLog = {
    ...todayLog,
    lexemeId: 'read-complete-lesson-1',
    strand: 'input',
  };

  let summary = summarize([], []);
  assert.equal(summary.totalDueNow, 0);
  assert.equal(summary.futureNextDueAt, null);
  assert.equal(summary.isWaitingForNextStep, false);
  assert.equal(summary.todayReviewedCount, 0);
  assert.equal(summary.canShowTodayCompleteSeal, false);

  summary = summarize([], [todayLog]);
  assert.equal(summary.totalDueNow, 0);
  assert.equal(summary.todayReviewedCount, 1);
  assert.equal(summary.isWaitingForNextStep, false);
  assert.equal(summary.canShowTodayCompleteSeal, true);

  summary = summarize([], [yesterdayLog, syntheticTodayLog]);
  assert.equal(summary.todayReviewedCount, 0);
  assert.equal(summary.canShowTodayCompleteSeal, false);

  // isPlayable filters which review logs count as today's real activity.
  summary = summarize([], [todayLog], { isPlayable: () => false });
  assert.equal(summary.todayReviewedCount, 0);
  assert.equal(summary.canShowTodayCompleteSeal, false);

  const futureDue = new Date(NOW.getTime() + 10 * 60000);
  const tomorrow = new Date(NOW.getTime() + 86400000);
  const past = new Date(NOW.getTime() - 60000);

  // Recognition learning step later today: waiting, not due, no seal.
  summary = summarize(
    [reviewRecord('h_超', { fsrs: { state: 1, reps: 1, due: futureDue } })],
    [todayLog],
    { isWritable: () => false }
  );
  assert.equal(summary.totalDueNow, 0);
  assert.equal(summary.recognitionDueNow, 0);
  assert.equal(summary.writingDueNow, 0);
  assert.equal(summary.futureNextDueAt, futureDue.getTime());
  assert.equal(summary.isWaitingForNextStep, true);
  assert.equal(summary.todayReviewedCount, 1);
  assert.equal(summary.canShowTodayCompleteSeal, false);

  // Writing learning step later today: waiting, not due, no seal.
  summary = summarize(
    [
      reviewRecord('h_超', {
        fsrs: { state: 2, reps: 2, due: tomorrow, stability: 5 },
        writing: { state: 1, reps: 1, due: futureDue },
      }),
    ],
    [todayLog],
    { isPlayable: () => true, isWritable: () => true }
  );
  assert.equal(summary.totalDueNow, 0);
  assert.equal(summary.writingDueNow, 0);
  assert.equal(summary.futureNextDueAt, futureDue.getTime());
  assert.equal(summary.isWaitingForNextStep, true);
  assert.equal(summary.canShowTodayCompleteSeal, false);

  // Writing review due now while recognition is clean.
  summary = summarize(
    [
      reviewRecord('h_超', {
        fsrs: { state: 2, reps: 2, due: tomorrow, stability: 5 },
        writing: { state: 2, reps: 2, due: past, stability: 5 },
      }),
    ],
    [todayLog],
    { isPlayable: () => true, isWritable: () => true }
  );
  assert.equal(summary.totalDueNow, 1);
  assert.equal(summary.writingDueNow, 1);
  assert.equal(summary.writingReviewDueNow, 1);
  assert.equal(summary.recognitionDueNow, 0);
  assert.equal(summary.futureNextDueAt, null);
  assert.equal(summary.isWaitingForNextStep, false);
  assert.equal(summary.todayReviewedCount, 1);
  assert.equal(summary.canShowTodayCompleteSeal, false);

  // Recognition review due now while writing was already practiced today.
  summary = summarize(
    [
      reviewRecord('h_超', {
        fsrs: { state: 2, reps: 2, due: past, stability: 5 },
        writing: { state: 2, reps: 2, due: tomorrow, stability: 5 },
        lastWrittenAt: ISO,
      }),
    ],
    [todayLog],
    { isPlayable: () => true, isWritable: () => true }
  );
  assert.equal(summary.totalDueNow, 1);
  assert.equal(summary.recognitionDueNow, 1);
  assert.equal(summary.recognitionReviewDueNow, 1);
  assert.equal(summary.writingDueNow, 0);
  assert.equal(summary.writingReviewDueNow, 0);
  assert.equal(summary.writingReviewedTodayCount, 1);
  assert.equal(summary.futureNextDueAt, null);
  assert.equal(summary.isWaitingForNextStep, false);
  assert.equal(summary.canShowTodayCompleteSeal, false);

  // Work due now plus a future same-day step: not "waiting" because work remains.
  summary = summarize(
    [
      reviewRecord('h_超', { fsrs: { state: 2, reps: 2, due: past, stability: 5 } }),
      reviewRecord('h_市', { fsrs: { state: 1, reps: 1, due: futureDue } }),
    ],
    [todayLog],
    { isWritable: () => false }
  );
  assert.equal(summary.totalDueNow, 1);
  assert.equal(summary.recognitionDueNow, 1);
  assert.equal(summary.futureNextDueAt, futureDue.getTime());
  assert.equal(summary.isWaitingForNextStep, false);
  assert.equal(summary.canShowTodayCompleteSeal, false);
});

test('reviewSummary: enrollment summary and unit enrollment helpers stay canonical across volumes', async () => {
  const b2l1 = getLessonStudyContext('b2', 1);
  const records = [
    createInitialRecord(b2l1.enrollableLexemeIds[0], NOW),
    createInitialRecord(b2l1.enrollableLexemeIds[1], NOW),
    { ...createInitialRecord(b2l1.enrollableLexemeIds[2], NOW), quarantined: true },
  ];
  const summary = getActiveBookEnrollmentSummary('b2', records);
  assert.equal(summary.bookId, 'b2');
  assert.equal(summary.units.length, 4);
  assert.equal(summary.enrolledCount, 2);
  assert.equal(summary.units[0].enrolledCount, 2);
  assert.equal(summary.units[0].lessons[0].enrolledCount, 2);
  assert.equal(summary.units[0].lessons[0].totalCount, b2l1.enrollableLexemeIds.length);
  assert.equal(summary.unenrolledCount, summary.totalCount - 2);
  for (const unit of summary.units) {
    assert.equal(unit.lessons.length, 3);
    const sumEnrolled = unit.lessons.reduce((sum, lesson) => sum + lesson.enrolledCount, 0);
    assert.equal(sumEnrolled, unit.enrolledCount);
    assert.equal(unit.unenrolledCount, unit.totalCount - unit.enrolledCount);
    assert.ok(unit.unenrolledCount > 0);
  }
  assert.equal(summary.unenrolledUnits.length, 4);

  const calls = [];
  const added = await enrollBookUnitWith('b5', 2, async (lessonId) => {
    calls.push(lessonId);
    return 2;
  });
  assert.deepEqual(calls, ['lesson-4', 'lesson-5', 'lesson-6']);
  assert.equal(added, 6);

  assert.deepEqual(normalizeEnrollmentOutcome(3), { status: 'added', added: 3 });
  assert.deepEqual(normalizeEnrollmentOutcome(0), { status: 'already-enrolled', added: 0 });
  assert.deepEqual(normalizeEnrollmentOutcome(0, 'No Book 5'), {
    status: 'unavailable',
    added: 0,
    error: 'No Book 5',
  });
  assert.deepEqual(normalizeEnrollmentOutcome(undefined), {
    status: 'already-enrolled',
    added: 0,
  });
  assert.deepEqual(normalizeEnrollmentOutcome({ status: 'error', added: 0, error: 'boom' }), {
    status: 'error',
    added: 0,
    error: 'boom',
  });
});
