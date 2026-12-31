import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ALL_BOOKS1TO4_QUIZZES, getBook1To4QuizVariant } from '../src/data/books1to4QuizBank.ts';
import { ALL_QUIZZES, getQuizVariant, QUIZ_VARIANT_COUNT } from '../src/data/quizBank.ts';
import { LEXEME_MAP } from '../src/data/curriculum.ts';
import { ZHONGWEN_BOOK_VOLUMES } from '../src/data/bookCatalog.ts';
import { buildIosTtsCandidates, buildTtsAudioUrl, getWordAudioMetadata } from '../src/lib/audio.ts';
import { parseTtsQuery, toAzureSapiPinyin } from '../api/tts.mjs';
import { createInitialRecord, DEFAULT_QUEUE_CONFIG, State } from '../src/lib/fsrs.ts';
import { buildGuidedLessonPath, isNonReviewActivityLog } from '../src/lib/guidedPath.ts';
import { buildListeningPractice, buildMistakePractice, getPracticeSpeakingPrompts } from '../src/lib/practiceDrills.ts';
import { buildPracticeMistakesSummary } from '../src/lib/practiceMistakes.ts';
import { buildGlobalReviewSummary } from '../src/lib/reviewSummary.ts';
import { buildAppPath, parseAppRoute, resolveCanonicalRoute } from '../src/lib/router.ts';
import { getFinalReviewQuizId, getLessonStudyContext, getUnitReviewQuizId } from '../src/lib/studyContext.ts';
import { computeLessonEvidence } from '../src/lib/studyEvidence.ts';

const now = new Date('2026-08-15T10:00:00Z');
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const log = (lexemeId, strand = 'language', rating = 3) => ({ lexemeId, strand, rating, durationSec: 10, timestamp: now.toISOString() });

function attempt(quizId, data = {}) {
  return {
    quizId, quizTitle: quizId, takenAt: now.toISOString(), scorePct: 85,
    variant: 0, wrongQuestionIds: [], bySkill: {}, total: 0, correct: 0, durationSec: 30,
    ...data,
  };
}

function lessonEvidence(book, number, { records = [], logs = [], quizAttempts = [], prereqs = [] } = {}) {
  const context = getLessonStudyContext(book, number);
  const evidence = computeLessonEvidence({ context, records, logs, quizAttempts, prereqs, zaojuEntries: [] });
  return { context, evidence };
}

test('the same five reachable nodes map primers, key sentences, and full lessons', () => {
  for (const [book, number, mode] of [
    ['b1', 1, 'primer'], ['b3', 5, 'key-sentence'], ['b5', 1, 'full-reader'], ['b5', 6, 'full-reader'],
  ]) {
    const { context, evidence } = lessonEvidence(book, number);
    assert.equal(context.readingMode, mode);
    const { nodes } = buildGuidedLessonPath({ evidence });
    assert.deepEqual(nodes.map(({ id }) => id), ['words', 'read', 'write', 'speak', 'quiz']);
    assert.deepEqual(nodes.filter(({ recommended }) => recommended).map(({ id }) => id), ['words']);
    assert.equal(nodes.filter(({ status }) => status === 'active').length, 1);
    assert.equal(nodes[0].target.tab, book === 'b5' ? 'practice' : 'reader');
    assert.equal(nodes[1].target.lessonMode, book === 'b5' ? 'parts' : 'read');
    assert.equal(nodes[2].target.tab, 'hanzi');
    assert.equal(nodes[3].target.tab, book === 'b5' ? 'workshop' : 'reader');
    assert.equal(nodes[4].target.quizId, context.canonicalQuizId);
    for (const { target, titleEn, titleZh, subtitle, progress } of nodes) {
      assert.equal(target.lessonId, context.canonicalLessonId);
      assert.ok(buildAppPath(target).startsWith('/' + book + '/'));
      assert.ok(titleEn && titleZh && subtitle);
      assert.ok(progress >= 0 && progress <= 100);
    }
  }
});

test('146 Book 5 prerequisites are a secondary Readiness Bridge', () => {
  const { context, evidence } = lessonEvidence('b5', 1);
  const fresh = buildGuidedLessonPath({ evidence });
  assert.equal(fresh.readinessBridge.totalCount, 146);
  assert.equal(fresh.readinessBridge.unknownCount, 146);
  assert.equal(fresh.readinessBridge.target.tab, 'diagnostic');
  assert.equal(fresh.nodes[0].status, 'active');
  const statuses = new Map(context.preparationChars.map((char) => [char, 'known']));
  statuses.set(context.preparationChars[0], 'needs-review');
  const partial = buildGuidedLessonPath({ evidence: lessonEvidence('b5', 1, { prereqs: statuses }).evidence });
  assert.equal(partial.readinessBridge.needsReviewCount, 1);
  assert.equal(partial.readinessBridge.unknownCount, 0);
  statuses.set(context.preparationChars[0], 'known');
  assert.equal(buildGuidedLessonPath({ evidence: lessonEvidence('b5', 1, { prereqs: statuses }).evidence }).readinessBridge, undefined);
});

test('guided progress uses exact lesson keys, partial reading progress, and official quiz evidence', () => {
  const { evidence } = lessonEvidence('b5', 1);
  const logs = [
    log('vocab-practice-lesson-1'), log('guided-speak-lesson-10', 'output', 4),
    log('read-complete-lesson-10', 'input'), log('speak-lesson-1-2', 'output'),
  ];
  const { nodes } = buildGuidedLessonPath({ evidence, logs, readerPartProgress: 40 });
  assert.deepEqual(nodes.map(({ progress }) => progress), [100, 40, 0, 100, 0]);
  assert.equal(nodes.find(({ recommended }) => recommended).id, 'read');
  const foundation = lessonEvidence('b3', 5).evidence;
  assert.equal(buildGuidedLessonPath({
    evidence: foundation, logs: [log('guided-speak-b3-lesson-5', 'output', 4)],
  }).nodes[3].status, 'completed');
  assert.equal(buildGuidedLessonPath({
    evidence: foundation, logs: [log('guided-speak-b2-lesson-5', 'output', 4)],
  }).nodes[3].progress, 0);
});

test('a completed last lesson leads to unit review, final, capstone, or next volume', () => {
  for (const bookId of ['b1', 'b5']) {
    const { context } = lessonEvidence(bookId, 12);
    const canonicalId = context.canonicalLessonId;
    const logs = [
      log('vocab-practice-' + canonicalId), log('guided-speak-' + canonicalId, 'output', 4),
      ...[10, 11, 12].map((number) => log('read-complete-' + getLessonStudyContext(bookId, number).canonicalLessonId, 'input')),
    ];
    const quizAttempts = [attempt(context.canonicalQuizId)];
    const records = context.writableLexemeIds.map((id) => ({ ...createInitialRecord(id, now), lastWrittenAt: now.toISOString() }));
    const { evidence } = lessonEvidence(bookId, 12, { logs, quizAttempts, records });
    const summary = buildGuidedLessonPath({ evidence, logs, quizAttempts });
    const unitQuiz = getUnitReviewQuizId(bookId, 4);
    const finalQuiz = getFinalReviewQuizId(bookId);
    assert.equal(summary.isComplete, true);
    assert.ok(summary.nodes.every(({ progress }) => progress === 100));
    assert.equal(summary.nodes.filter(({ status, recommended }) => status === 'active' && recommended).length, 1);
    assert.equal(summary.nextStep.target.quizId, unitQuiz);
    quizAttempts.push(attempt(unitQuiz));
    assert.equal(buildGuidedLessonPath({ evidence, logs, quizAttempts }).nextStep.target.quizId, finalQuiz);
    quizAttempts.push(attempt(finalQuiz));
    const { nextStep } = buildGuidedLessonPath({ evidence, logs, quizAttempts });
    assert.equal(nextStep.target.tab, bookId === 'b1' ? 'dashboard' : 'quiz');
    if (bookId === 'b1') assert.equal(nextStep.target.bookId, 'b2');
    else {
      assert.equal(nextStep.target.lessonId, 'lesson-12');
      quizAttempts.push(attempt(nextStep.target.quizId));
      assert.equal(buildGuidedLessonPath({ evidence, logs, quizAttempts }).nextStep.target.tab, 'review');
    }
  }
  const { evidence } = lessonEvidence('b3', 5);
  assert.match(buildGuidedLessonPath({ evidence }).nextStep.title, /^Lesson 6 · /);
});

test('word and speaking logs are activity and do not inflate actual review totals', () => {
  const activity = [
    log('vocab-practice-b1-lesson-1'), log('guided-speak-b3-lesson-5', 'output', 4),
    log('guided-speak-lesson-6', 'output', 4), log('vocab-practice-lesson-12'),
  ];
  assert.ok(activity.every(isNonReviewActivityLog));
  const review = log('c-人');
  assert.equal(isNonReviewActivityLog(review), false);
  const summary = buildGlobalReviewSummary({ records: [], logs: [...activity, review], config: DEFAULT_QUEUE_CONFIG, now });
  assert.equal(summary.todayReviewedCount, 1);
});

test('quiz mistakes match current question IDs within their exact book and variant', () => {
  const quizId = 'b3-lesson-5';
  const canonical = getBook1To4QuizVariant(quizId);
  const variant = getBook1To4QuizVariant(quizId, 1);
  const [resolved, stillWrong] = canonical.questions;
  const alternate = variant.questions.find((question) => question.id === resolved.id) ?? variant.questions[0];
  const summary = buildPracticeMistakesSummary({ bookId: 'b3', now, records: [], quizAttempts: [
    attempt(quizId, { takenAt: '2026-08-12T00:00:00Z', wrongQuestionIds: [resolved.id, stillWrong.id, 'removed'] }),
    attempt(quizId, { takenAt: '2026-08-13T00:00:00Z', variant: 1, wrongQuestionIds: [alternate.id] }),
    attempt(quizId, { questionResults: { [resolved.id]: { correct: true }, 'unknown-id': { correct: false } } }),
    attempt('lesson-1', { wrongQuestionIds: [getQuizVariant('lesson-1').questions[0].id] }),
    attempt('b3-lesson-999', { wrongQuestionIds: [stillWrong.id] }),
  ] });
  assert.deepEqual(summary.quizMistakes.map(({ variant, question }) => [variant, question.id]), [
    [1, alternate.id], [0, stillWrong.id],
  ]);
  assert.equal(summary.totalUnresolved, 2);
  assert.equal(buildMistakePractice(summary).length, 2);
});

test('complete legacy results can clear a missed question and removed IDs are ignored', () => {
  const quiz = getQuizVariant('lesson-1', 2);
  const [first, second] = quiz.questions;
  const summary = buildPracticeMistakesSummary({ bookId: 'b5', records: [], quizAttempts: [
    attempt(quiz.id, { variant: 2, id: 8, wrongQuestionIds: [first.id, second.id, 'retired'] }),
    attempt(quiz.id, { variant: 2, id: 9, wrongQuestionIds: [second.id], total: quiz.questions.length, correct: quiz.questions.length - 1 }),
  ] });
  assert.deepEqual(summary.quizMistakes.map(({ question }) => question.id), [second.id]);
});

test('review mistakes include due and weak cards and drop recovered and out-of-book cards', () => {
  const [weak, due, recovered, written, quarantined] = getLessonStudyContext('b1', 1).enrollableLexemeIds;
  const b5Id = getLessonStudyContext('b5', 1).enrollableLexemeIds.find((id) => id.startsWith('v-'));
  const future = new Date('2026-08-20');
  const past = new Date('2026-08-12');
  const lapsed = (id, due, stability) => {
    const base = createInitialRecord(id, now);
    return { ...base, lapses: 1, fsrsCard: { ...base.fsrsCard, due: due.toISOString(), stability, state: State.Review } };
  };
  const writingRecord = lapsed(written, future, 6);
  const records = [
    lapsed(weak, future, 2), lapsed(due, past, 7), lapsed(recovered, future, 5),
    { ...writingRecord, writingLapses: 1, writingFsrsCard: { ...writingRecord.fsrsCard, due: past } },
    { ...lapsed(quarantined, past, 1), quarantined: true },
    lapsed(b5Id, past, 1),
  ];
  const summary = buildPracticeMistakesSummary({ bookId: 'b1', now, records, quizAttempts: [] });
  assert.deepEqual(summary.reviewMistakes.map(({ lexeme, tracks }) => [lexeme.lexemeId, tracks]), [
    [weak, ['recognition']], [due, ['recognition']], [written, ['writing']],
  ]);
  assert.equal(summary.totalUnresolved, 3);
});

test('each lesson offers listening and exact-target speaking in the Practice Hub', () => {
  for (let book = 1; book <= 5; book += 1) {
    for (let number = 1; number <= 12; number += 1) {
      const ctx = getLessonStudyContext('b' + book, number);
      const listening = buildListeningPractice(ctx);
      assert.ok(listening.length, ctx.canonicalLessonId + ' listening');
      assert.ok(listening.every((item) => item.kind === 'listening' && item.options.includes(item.answer)));
      const speaking = getPracticeSpeakingPrompts(ctx);
      assert.ok(speaking.length, ctx.canonicalLessonId + ' speaking');
      if (book < 5 && ctx.keySentence) assert.equal(speaking[0].text, ctx.keySentence);
      else assert.ok(speaking.every(({ text }) => /\p{Script=Han}/u.test(text)));
    }
  }
});

test('Practice routes round-trip for every book and preserve global review and all 60 lesson routes', () => {
  for (let book = 1; book <= 5; book += 1) {
    const bookId = 'b' + book;
    const path = '/' + bookId + '/practice';
    assert.deepEqual(parseAppRoute(path), { tab: 'practice', bookId });
    assert.equal(buildAppPath(parseAppRoute(path)), path);
    assert.equal(resolveCanonicalRoute(path).canonicalPath, path);
    assert.equal(resolveCanonicalRoute(path).explicitBook, true);
    assert.equal(resolveCanonicalRoute(path, '?lesson=5&skill=words').canonicalPath, path + '?lesson=5&skill=words');
    assert.equal(resolveCanonicalRoute(path, '?lesson=13').invalidRoute, true);
    for (let n = 1; n <= 12; n += 1) {
      const lessonPath = '/' + bookId + '/lesson/' + n;
      assert.equal(buildAppPath(parseAppRoute(lessonPath)), lessonPath);
      assert.equal(resolveCanonicalRoute(lessonPath).canonicalPath, lessonPath);
    }
  }
  assert.equal(resolveCanonicalRoute('/b8/practice').invalidRoute, true);
  assert.equal(resolveCanonicalRoute('/b4/practice/unknown').invalidRoute, true);
  assert.equal(resolveCanonicalRoute('/b5/lesson/6', '?mode=parts').canonicalPath, '/b5/lesson/6?mode=parts');
  assert.equal(buildAppPath({ tab: 'review', bookId: 'b3' }), '/review');
  assert.equal(resolveCanonicalRoute('/review').explicitBook, false);
});

test('Milestones 2–4 components use the warm palette and avoid banned UI utilities', () => {
  const files = ['GuidedLessonPath', 'LessonVocabularyGrid', 'CharacterDetailSheet', 'ChoiceExercise',
    'GuidedPracticeModal', 'SpeakingPractice', 'ReaderPartView'].map((name) => 'src/components/study/' + name + '.tsx');
  files.push('src/pages/PracticePage.tsx');
  for (const path of files) {
    const source = read(path);
    assert.match(source, /var\(--(?:bg|surface|ink|accent|jade|step-accent)/, path);
    assert.doesNotMatch(source, /#ffffff\b|rgb\(\s*23\s+36\s+51|animate-pulse|transition-all|scale\(0\)|line-clamp-2|text-\[(?:8|9|10)px\]/i, path);
  }
  const page = read('src/pages/PracticePage.tsx');
  assert.doesNotMatch(page, /saveQuizAttempt|commitReviewGrade|applyQuizOutcomesToFsrs/);
  const choices = read('src/components/study/ChoiceExercise.tsx');
  assert.match(choices, /preferNeural: true,\s*strictCompleteWord: true/);
});

test('Astra #5: every Review, Practice and Quiz TTS URL is accepted by the endpoint parser', (t) => {
  const rejected = [];
  const totals = { Review: 0, 'Practice listening': 0, 'Practice speaking': 0, Quiz: 0 };
  let sentenceAudio = 0;
  let hintsSent = 0;
  function check(origin, text, pinyin, voice = 'female') {
    for (const { src } of buildIosTtsCandidates(text, voice, pinyin)) {
      totals[origin]++;
      const query = new URL(src, 'https://example.test').searchParams;
      if (query.has('pinyin')) hintsSent++;
      const parsed = parseTtsQuery(query);
      if (!parsed.ok) rejected.push({ origin, text, pinyin, error: parsed.error });
    }
  }
  assert.equal(LEXEME_MAP.size, 1007);
  for (const { word, pinyin } of LEXEME_MAP.values()) check('Review', word, pinyin);
  for (const { bookId, lessonCount } of ZHONGWEN_BOOK_VOLUMES) {
    for (let number = 1; number <= lessonCount; number++) {
      const context = getLessonStudyContext(bookId, number);
      for (const { target } of buildListeningPractice(context)) check('Practice listening', target.word, target.pinyin);
      for (const { text, pinyin } of getPracticeSpeakingPrompts(context)) check('Practice speaking', text, pinyin);
    }
  }
  for (const [quizzes, getVariant] of [[ALL_QUIZZES, getQuizVariant], [ALL_BOOKS1TO4_QUIZZES, getBook1To4QuizVariant]]) {
    for (const { id } of quizzes) {
      for (let variant = 0; variant < QUIZ_VARIANT_COUNT; variant++) {
        for (const { audioText, lexemeId } of getVariant(id, variant).questions) {
          if (!audioText) continue;
          const lexeme = LEXEME_MAP.get(lexemeId);
          const { expectedPinyin } = getWordAudioMetadata(audioText, lexeme);
          if (lexeme && audioText !== lexeme.word && audioText !== lexeme.traditional) {
            sentenceAudio++;
            assert.equal(expectedPinyin, undefined, id + ' ' + audioText);
          }
          check('Quiz', audioText, expectedPinyin, 'male');
        }
      }
    }
  }
  assert.ok(totals.Review >= 1007);
  assert.ok(Object.values(totals).every((total) => total > 0));
  assert.ok(hintsSent >= 1007 && sentenceAudio >= 33);
  assert.deepEqual(rejected, []);
  t.diagnostic(JSON.stringify({ totals, hintsSent, sentenceAudio, rejected: rejected.length }));

  for (const [word, pinyin, sapi] of [
    ['哪儿', 'nǎr', 'na r 3'], ['这儿', 'zhèr', 'zhe r 4'],
    ['点儿', 'diǎnr', 'dian r 3'], ['一会儿', 'yí huìr', 'yi 2 hui r 4'],
  ]) {
    const parsed = parseTtsQuery(new URL(buildTtsAudioUrl(word, 'female', pinyin), 'https://example.test').searchParams);
    assert.equal(parsed.pinyin, pinyin);
    assert.equal(toAzureSapiPinyin(pinyin, word), sapi);
  }
  const mismatched = new URL(buildTtsAudioUrl('一本', 'female', 'nǎr'), 'https://example.test');
  assert.equal(mismatched.searchParams.has('pinyin'), false);
});

test('Astra #11: an exact guided speaking pass completes Book 5 Output in the Checklist and Guided Path', () => {
  const pass = log('guided-speak-lesson-1', 'output', 4);
  const { evidence } = lessonEvidence('b5', 1, { logs: [
    pass, pass, log('guided-speak-lesson-10', 'output', 4), log('guided-speak-lesson-1', 'output', 1),
  ] });
  assert.equal(evidence.steps.output.status, 'complete');
  assert.equal(evidence.output.speakingCount, 1);
  assert.equal(buildGuidedLessonPath({ evidence }).nodes.find(({ id }) => id === 'speak').status, 'completed');
  assert.equal(lessonEvidence('b5', 1, { logs: [log('guided-speak-lesson-1', 'output', 1)] }).evidence.steps.output.status, 'available');
  assert.equal(lessonEvidence('b5', 1, { logs: [log('speak-lesson-1-2', 'output')] }).evidence.steps.output.status, 'complete');
  const foundationPass = log('guided-speak-b1-lesson-1', 'output', 4);
  const foundationEvidence = lessonEvidence('b1', 1, { logs: [pass, foundationPass] }).evidence;
  assert.equal(foundationEvidence.steps.output.status, 'not-applicable');
  assert.equal(buildGuidedLessonPath({ evidence: foundationEvidence, logs: [foundationPass] })
    .nodes.find(({ id }) => id === 'speak').status, 'completed');
});
