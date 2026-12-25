import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import {
  BOOK5_LOOK_ALIKES,
  BOOK5_MEASURE_WORD_REFERENCE,
  BOOK5_POLYPHONES,
  BOOK5_REVIEWS,
} from '../src/data/book5Reviews.ts';
import {
  ALL_LESSONS,
  BOOK5_UNITS,
  getHanziInLesson,
  HANZI_BY_CHAR,
  LEXEME_MAP,
  UNIQUE_PREREQ_CATALOG,
} from '../src/data/curriculum.ts';
import {
  buildDailyQueue,
  buildUnifiedQueue,
  buildWritingQueue,
  computeFourStrands,
  createInitialRecord,
  gradeRecord,
  gradeWritingRecord,
  previewWritingSchedules,
  Rating,
  reviveFsrsCard,
  State,
} from '../src/lib/fsrs.ts';
import {
  alignWordsToTokens,
  audioClipUrl,
  buildEstimatedManifest,
  charIndexFromFraction,
  computeActiveTokenIndex,
  firstSpokenTokenIndex,
  normalizeAudioBaseUrl,
  timingManifestUrl,
  tokenIndexAtTime,
} from '../src/lib/karaoke.ts';
import {
  buildAppPath,
  parseAppRoute,
  qualifyBookId,
  stripBookPrefix,
} from '../src/lib/router.ts';
import {
  mergeAppendOnly,
  mergePrereqStatus,
  mergeStudyRecords,
  mergeSyncedSettings,
  mergeZaojuEntries,
} from '../src/lib/syncMerge.ts';
import {
  matchToneNumberedPinyin,
  numberedToMarkedPinyin,
  shouldShowPinyin,
} from '../src/lib/pinyinTools.ts';
import {
  computeHskScoreBreakdown,
  computeItemStats,
  computeQuizResult,
  createRng,
  evaluateZaojuQuizAnswer,
  hashString,
  isAnswerCorrect,
  normalizePinyinAnswer,
  normalizeQuizAnswer,
  parseMatchingAnswer,
  quizRatingForScore,
  responseSimilarity,
  serializeMatchingAnswer,
  shuffleSeeded,
} from '../src/lib/quizEngine.ts';
import {
  ALL_QUIZZES,
  HSK_MOCK_EXAMS,
  LESSON_QUIZZES,
  QUIZ_BY_ID,
  QUIZ_VARIANT_COUNT,
  REVIEW_QUIZZES,
  getQuizById,
  getQuizVariant,
  shiftPinyinTone,
} from '../src/data/quizBank.ts';
import { lintZaojuSentence } from '../src/lib/zaojuLinter.ts';
import { extractHanziChars, gradeStrokePerformance } from '../src/lib/strokeGrading.ts';
import {
  CURATED_CONCRETE_CUES,
  getCuratedConcreteCue,
  getWordVisualCue,
  VISUAL_CUE_COUNT,
} from '../src/data/wordVisuals.ts';
import { getPrereqContext } from '../src/lib/prereqContext.ts';
import { PREREQS_BOOKS_1_TO_4 } from '../src/data/prereqsBooks1to4.ts';
import {
  BOOK1_TO_4_GLOSSARY,
  BOOK1_TO_4_LESSONS,
  buildTextbookVisibilityState,
  getBook1To4Lesson,
  getGrammarBridge,
  getHanziComponentOrigins,
  getLessonBridgeStats,
  getPolyphoneEvolution,
  getTokenProvenance,
  LESSON_CURRICULUM_BRIDGES,
} from '../src/data/zhongwenBridge.ts';
import {
  ALL_BOOKS1TO4_QUIZZES,
  BOOKS1TO4_BOOK_TESTS,
  BOOKS1TO4_LESSON_QUIZZES,
  BOOKS1TO4_QUIZ_BY_ID,
  BOOKS1TO4_UNIT_REVIEWS,
  getBook1To4QuizVariant,
} from '../src/data/books1to4QuizBank.ts';
import { getBookVolumeMeta, ZHONGWEN_BOOK_VOLUMES } from '../src/data/bookCatalog.ts';
import {
  buildPlacementTest,
  buildPlacementUpdates,
  scorePlacementTest,
} from '../src/lib/placementTest.ts';
import {
  alignExampleRuby,
  buildPatternRuby,
  splitPinyinSyllables,
} from '../src/lib/grammarHighlight.ts';
import {
  describeSpeechError,
  extractHanzi,
  scorePronunciation,
} from '../src/lib/pronunciation.ts';
import { pickSupportedRecorderMimeType } from '../src/lib/audio.ts';
import {
  computeKeyboardInset,
  KEYBOARD_OPEN_THRESHOLD,
} from '../src/lib/useVisualViewport.ts';
import {
  decryptBackupText,
  encryptBackupText,
  isEncryptedBackup,
} from '../src/lib/backupCrypto.ts';
import {
  CURRENT_BACKUP_SCHEMA_VERSION,
  mergeImportedSettings,
  migrateBackupPayload,
  sanitizeSettingsForBackup,
} from '../src/lib/backupFormat.ts';
import { aggregateQuizOutcomes } from '../src/lib/fsrs.ts';
import {
  basicAuthHeader,
  downloadBackupFromWebdav,
  uploadBackupToWebdav,
} from '../src/lib/cloudSync.ts';
import { formatScript, toTraditional } from '../src/lib/scriptConverter.ts';
import { LESSON7_POEMS, POETRY_PARAPHRASES } from '../src/data/poetryParaphrases.ts';
import {
  LESSON_ILLUSTRATIONS,
  getLessonIllustrations,
} from '../src/data/lessonIllustrations.ts';

test('zaojuLinter catches real slide errors', () => {
  const s1 = lintZaojuSentence('这个衣服紧的，我热机了');
  assert.ok(s1.some((i) => i.ruleId === 'measure-word-mismatch' && i.span === '这个衣服'));
  assert.ok(s1.some((i) => i.ruleId === 'ime-homophone' && i.span === '热机了'));

  const s2 = lintZaojuSentence('这个圆珠笔极了容易');
  assert.ok(s2.some((i) => i.ruleId === 'measure-word-mismatch' && i.span === '这个圆珠笔'));
  assert.ok(s2.some((i) => i.ruleId === 'jile-word-order'));

  const s3 = lintZaojuSentence('弟弟多去Chip Mong超市买零食');
  assert.ok(s3.some((i) => i.ruleId === 'frequency-duo-vs-changchang' && i.span === '多去'));

  const s4 = lintZaojuSentence('这个商店的设计费了我不少钱');
  assert.ok(s4.some((i) => i.ruleId === 'measure-word-mismatch' && i.span === '这个商店'));
  assert.ok(s4.some((i) => i.ruleId === 'spend-money-hua'));
});

test('zaojuLinter catches Book 5 Review traps & accepts clean Chinese', () => {
  assert.ok(lintZaojuSentence('越来越很繁华。').some((i) => i.ruleId === 'yuelaiyue-redundancy'));
  assert.ok(lintZaojuSentence('我今天很饱吃了。').some((i) => i.ruleId === 'de-complement-order'));
  assert.ok(lintZaojuSentence('常常我练习说中文。').some((i) => i.ruleId === 'adverb-before-subject'));
  assert.ok(lintZaojuSentence('这顿饭花了才二十多美元。').some((i) => i.ruleId === 'cai-placement'));
  assert.ok(lintZaojuSentence('今天是15日6月1998年。').some((i) => i.ruleId === 'date-order'));

  const clean = lintZaojuSentence('这顿饭才花了二十多美元。', '美元');
  assert.equal(clean.length, 0);
});

test('ts-fsrs wrapper grades, revives ISO dates, buries siblings, and smooths backlogs', () => {
  const t0 = new Date('2026-12-01T08:00:00.000Z');
  const rec = createInitialRecord('w-chaoshi', t0);
  assert.equal(rec.fsrsCard.state, State.New);

  // Grade Good twice across simulated days to promote skillStage
  const g1 = gradeRecord(rec, Rating.Easy, t0, 0.88);
  assert.equal(g1.updated.skillStage, 'listen-tone');
  assert.ok(g1.updated.fsrsCard.stability > 0);

  // Simulate JSON round-trip where Dates become ISO strings
  const serialized = JSON.parse(JSON.stringify(g1.updated));
  const revivedCard = reviveFsrsCard(serialized.fsrsCard);
  assert.ok(revivedCard.due instanceof Date);

  // Sibling burying: a card reviewed today must not reappear in today's queue
  const queueSameDay = buildDailyQueue([g1.updated], { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 }, t0);
  assert.equal(queueSameDay.queue.length, 0);
  assert.equal(queueSameDay.reviewedTodayCount, 1);

  // Daily cap & backlog smoother: 10 overdue reviews + 5 new cards with maxReviewsPerDay=4
  const pastDue = new Date('2026-12-01T00:00:00.000Z');
  const now = new Date('2026-12-15T09:00:00.000Z');
  const overdueRecords = Array.from({ length: 10 }, (_, idx) => {
    const r = createInitialRecord(`due-${idx}`, pastDue);
    r.fsrsCard.state = State.Review;
    r.fsrsCard.due = pastDue;
    r.fsrsCard.stability = idx + 1;
    r.fsrsCard.reps = 2;
    return r;
  });
  const newRecords = Array.from({ length: 5 }, (_, idx) => createInitialRecord(`new-${idx}`, now));

  const capped = buildDailyQueue(
    [...overdueRecords, ...newRecords],
    { newPerDay: 3, maxReviewsPerDay: 4, desiredRetention: 0.88 },
    now
  );
  assert.equal(capped.queue.length, 4);
  assert.equal(capped.totalDueRaw, 10);
  assert.equal(capped.backlogOverflow, 6);
  // Backlog pauses new cards
  assert.ok(capped.queue.every((item) => item.lexemeId.startsWith('due-')));

  // Four strands tracker
  const strands = computeFourStrands(
    [
      { lexemeId: 'a', rating: 3, strand: 'input', durationSec: 60, timestamp: now.toISOString() },
      { lexemeId: 'b', rating: 3, strand: 'output', durationSec: 60, timestamp: now.toISOString() },
    ],
    now
  );
  assert.equal(strands.input.pct, 50);
  assert.equal(strands.output.pct, 50);
});

test('adaptive Pinyin visibility and tone-numbered Pinyin matcher', () => {
  assert.equal(numberedToMarkedPinyin('chao1shi4'), 'chāoshì');
  assert.equal(numberedToMarkedPinyin('lv4'), 'lǜ');
  assert.equal(matchToneNumberedPinyin('chao1', 'chāo', 1).matches, true);
  assert.equal(matchToneNumberedPinyin('chao', 'chāo', 1).matches, false);
  assert.equal(matchToneNumberedPinyin('chao2', 'chāo', 1).matches, false);

  const state = {
    prereqKnownChars: new Set(['我', '去']),
    prereqNeedsReviewChars: new Set(['买']),
    masteredLexemeIds: new Set(['w-chaoshi']),
  };

  const b14Known = { text: '我去', source: 'book1-4' };
  const b14Flagged = { text: '买', source: 'book1-4' };
  const b14Unknown = { text: '文具', source: 'book1-4' };
  const b5Mastered = { text: '超市', source: 'book5-new', lexemeId: 'w-chaoshi' };
  const b5New = { text: '漂亮', source: 'book5-new', lexemeId: 'w-piaoliang' };

  assert.equal(shouldShowPinyin('adaptive', b14Known, state), false);
  assert.equal(shouldShowPinyin('adaptive', b14Flagged, state), true);
  assert.equal(shouldShowPinyin('adaptive', b14Unknown, state), true);
  assert.equal(shouldShowPinyin('adaptive', b5Mastered, state), false);
  assert.equal(shouldShowPinyin('adaptive', b5New, state), true);

  assert.equal(shouldShowPinyin('new-only', b14Unknown, state), false);
  assert.equal(shouldShowPinyin('new-only', b5Mastered, state), true);
  assert.equal(shouldShowPinyin('full', b14Known, state), true);
  assert.equal(shouldShowPinyin('off', b5New, state), false);
});

test('zaojuLinter catches Units 2–4 & Total Review traps & accepts clean Mandarin', () => {
  assert.ok(
    lintZaojuSentence('那时他因为父亲不同意，但是他的决心一直没有改变。').some(
      (i) => i.ruleId === 'yinwei-danshi'
    )
  );
  assert.ok(
    lintZaojuSentence('二十分钟多后，我们就到了家。').some(
      (i) => i.ruleId === 'approximate-duo-order'
    )
  );
  assert.ok(
    lintZaojuSentence('怎么能天天让您给我讲数学题吗？').some(
      (i) => i.ruleId === 'zenme-ma-conflict'
    )
  );
  assert.ok(
    lintZaojuSentence('这么大的象有几重呢？').some((i) => i.ruleId === 'ji-vs-duo-weight')
  );
  assert.ok(
    lintZaojuSentence('架子上挂着一棵葡萄。').some((i) => i.ruleId === 'tree-ke-vs-seed-ke')
  );
  assert.ok(
    lintZaojuSentence('她跳舞了一次又一次。').some((i) => i.ruleId === 'separable-vo-placement')
  );
  assert.ok(
    lintZaojuSentence('我的剑是掉下去的从这儿。').some((i) => i.ruleId === 'shide-location-order')
  );
  assert.ok(
    lintZaojuSentence('你弄我的喝水脏了。').some((i) => i.ruleId === 'ba-before-result')
  );
  assert.ok(
    lintZaojuSentence('这个大象花了一百快钱，大像年记大了，还去了华桥街。').filter(
      (i) => i.ruleId === 'ime-homophone' || i.ruleId === 'measure-word-mismatch'
    ).length >= 4
  );

  assert.equal(
    lintZaojuSentence('他们花了二十多分钟才称出那头大象有多重。', '大象').length,
    0
  );
  assert.equal(
    lintZaojuSentence('虽然父亲不同意，但是李时珍一直没有放弃。', '一直').length,
    0
  );
});

test('Book 5 curriculum integrity across all 12 lessons, 4 units & polyphone precedence', () => {
  assert.equal(ALL_LESSONS.length, 12);
  assert.equal(BOOK5_UNITS.length, 4);

  // Main 生字 must always win over reading-only occurrences on collision
  assert.equal(HANZI_BY_CHAR.get('每')?.lessonId, 'lesson-6');
  assert.equal(HANZI_BY_CHAR.get('因')?.lessonId, 'lesson-12');
  assert.equal(HANZI_BY_CHAR.get('越')?.lessonId, 'lesson-8');
  assert.equal(HANZI_BY_CHAR.get('重')?.lessonId, 'lesson-10');

  // Dual lexemes for 行 in L1 vs L4
  assert.ok(LEXEME_MAP.has('c-行'));
  assert.ok(LEXEME_MAP.has('c-行-xing'));
  assert.equal(getHanziInLesson('lesson-1', '行')?.pinyin, 'háng');
  assert.equal(getHanziInLesson('lesson-4', '行')?.pinyin, 'xíng');
});

test('Book 5 reviews, polyphones, look-alikes & measure word reference coverage', () => {
  assert.equal(BOOK5_REVIEWS.length, 5);
  assert.deepEqual(
    BOOK5_REVIEWS.map((r) => r.id),
    ['review-1', 'review-2', 'review-3', 'review-4', 'final-review']
  );
  assert.equal(BOOK5_POLYPHONES.length, 24);
  assert.equal(BOOK5_LOOK_ALIKES.length, 30);
  assert.equal(BOOK5_MEASURE_WORD_REFERENCE.length, 26);
});

test('karaoke running-box maps character offsets to spoken tokens and skips punctuation', () => {
  const tokens = [
    { text: '前天', source: 'book1-4' }, // chars 0–1
    { text: '，', source: 'punct' }, // char 2
    { text: '我', source: 'book1-4' }, // char 3
    { text: '和', source: 'book1-4' }, // char 4
    { text: '妈妈', source: 'book1-4' }, // chars 5–6
    { text: '。', source: 'punct' }, // char 7
  ];
  assert.equal(firstSpokenTokenIndex(tokens), 0);
  assert.equal(computeActiveTokenIndex(tokens, 0), 0);
  assert.equal(computeActiveTokenIndex(tokens, 1), 0);
  assert.equal(computeActiveTokenIndex(tokens, 2), 2); // punctuation advances to next word
  assert.equal(computeActiveTokenIndex(tokens, 3), 2);
  assert.equal(computeActiveTokenIndex(tokens, 6), 4);
  assert.equal(computeActiveTokenIndex(tokens, 7), 4); // trailing punctuation sticks to last word
  assert.equal(computeActiveTokenIndex(tokens, 99), 4);
  assert.equal(computeActiveTokenIndex([], 3), -1);
  assert.equal(computeActiveTokenIndex([{ text: '。', source: 'punct' }], 0), 0);
  assert.equal(
    firstSpokenTokenIndex([
      { text: '，', source: 'punct' },
      { text: '我', source: 'book1-4' },
    ]),
    1
  );
  assert.equal(charIndexFromFraction(10, 0.5), 5);
  assert.equal(charIndexFromFraction(10, 2), 10);
  assert.equal(charIndexFromFraction(10, -1), 0);
  assert.equal(charIndexFromFraction(0, 0.5), 0);
});

test('quiz engine grades normalized answers, scores skills, and maps scores to ratings', () => {
  assert.equal(normalizeQuizAnswer('  练习本。'), '练习本');
  assert.equal(normalizeQuizAnswer('Chāoshì'), 'chāoshì');

  const fill = {
    id: 'f1',
    kind: 'fill-blank',
    skill: 'Spelling',
    prompt: '',
    answer: '练习本',
    acceptedAnswers: ['練習本'],
    explanation: '',
  };
  assert.equal(isAnswerCorrect(fill, ' 练习本 '), true);
  assert.equal(isAnswerCorrect(fill, '練習本！'), true);
  assert.equal(isAnswerCorrect(fill, '练 习 本'), true);
  assert.equal(isAnswerCorrect(fill, '练习'), false);
  assert.equal(isAnswerCorrect(fill, '   '), false);
  assert.equal(isAnswerCorrect(fill, undefined), false);

  const mcq = {
    id: 'm1',
    kind: 'mcq',
    skill: 'Meaning',
    prompt: '',
    options: ['a', 'b', 'c'],
    answer: 'b',
    explanation: '',
  };
  assert.equal(isAnswerCorrect(mcq, 'B'), true);
  assert.equal(isAnswerCorrect(mcq, 'a'), false);

  const tf = {
    id: 't1',
    kind: 'true-false',
    skill: 'Meaning',
    prompt: '',
    options: ['true', 'false'],
    answer: 'false',
    explanation: '',
  };

  const res = computeQuizResult([fill, mcq, tf], { f1: '练习本', m1: 'a' });
  assert.equal(res.total, 3);
  assert.equal(res.answered, 2);
  assert.equal(res.correct, 1);
  assert.equal(res.scorePct, 33);
  assert.deepEqual(res.wrongQuestionIds, ['m1', 't1']);
  assert.deepEqual(
    res.bySkill.find((s) => s.skill === 'Meaning'),
    { skill: 'Meaning', correct: 0, total: 2 }
  );

  assert.equal(quizRatingForScore(90), 4);
  assert.equal(quizRatingForScore(70), 3);
  assert.equal(quizRatingForScore(40), 2);
  assert.equal(quizRatingForScore(10), 1);

  // Deterministic helpers used by the seeded quiz generator
  assert.equal(hashString('lesson-1'), hashString('lesson-1'));
  assert.notEqual(hashString('lesson-1'), hashString('lesson-2'));
  assert.deepEqual(shuffleSeeded([1, 2, 3, 4, 5], 42), shuffleSeeded([1, 2, 3, 4, 5], 42));
  const rng = createRng(7);
  const a = rng();
  const b = rng();
  assert.ok(a >= 0 && a < 1 && b >= 0 && b < 1 && a !== b);
});

test('quiz bank covers lessons, reviews & HSK mocks with valid, auto-gradable questions', () => {
  assert.equal(LESSON_QUIZZES.length, ALL_LESSONS.length);
  assert.equal(REVIEW_QUIZZES.length, BOOK5_REVIEWS.length);
  assert.equal(HSK_MOCK_EXAMS.length, 5);
  assert.equal(ALL_QUIZZES.length, 22);
  assert.equal(QUIZ_BY_ID.size, 22);
  assert.deepEqual(
    LESSON_QUIZZES.map((q) => q.lessonId),
    ALL_LESSONS.map((l) => l.id)
  );
  assert.deepEqual(
    REVIEW_QUIZZES.map((q) => q.reviewId),
    BOOK5_REVIEWS.map((r) => r.id)
  );
  assert.deepEqual(
    HSK_MOCK_EXAMS.map((q) => q.id),
    ['hsk-unit-1', 'hsk-unit-2', 'hsk-unit-3', 'hsk-unit-4', 'hsk-book5-full']
  );

  const stripPunct = (s) =>
    [...s].filter((ch) => !/[\s，。！？、；：,.!?]/.test(ch)).sort().join('');
  const hanziDataExists = (ch) =>
    existsSync(
      new URL(`../public/hanzi-data/u${ch.codePointAt(0).toString(16)}.json`, import.meta.url)
    );
  const seenKinds = new Set();

  for (const quiz of ALL_QUIZZES) {
    assert.equal(getQuizById(quiz.id)?.id, quiz.id);
    assert.equal(QUIZ_BY_ID.get(quiz.id)?.id, quiz.id);
    assert.ok(quiz.questions.length >= 14, `${quiz.id} should have at least 14 questions`);
    assert.ok(
      quiz.questions.some((q) => q.kind !== 'mcq'),
      `${quiz.id} should mix question kinds`
    );
    const ids = new Set(quiz.questions.map((q) => q.id));
    assert.equal(ids.size, quiz.questions.length, `${quiz.id} question ids must be unique`);

    for (const q of quiz.questions) {
      seenKinds.add(q.kind);
      assert.ok(
        q.skill && q.prompt && q.explanation && q.answer,
        `${quiz.id}/${q.id} must include skill, prompt, explanation, answer`
      );
      if (q.kind === 'mcq') {
        const options = q.options ?? [];
        assert.ok(options.length >= 3, `${quiz.id}/${q.id} needs at least 3 options`);
        assert.equal(
          new Set(options).size,
          options.length,
          `${quiz.id}/${q.id} options must be unique`
        );
        assert.ok(
          options.includes(q.answer),
          `${quiz.id}/${q.id} answer must appear in options`
        );
      } else if (q.kind === 'true-false') {
        assert.ok(q.answer === 'true' || q.answer === 'false');
      } else if (q.kind === 'scramble') {
        const chunks = q.chunks ?? [];
        assert.ok(chunks.length >= 2, `${quiz.id}/${q.id} needs at least 2 scramble tiles`);
        assert.equal(
          stripPunct(chunks.join('')),
          stripPunct(q.answer),
          `${quiz.id}/${q.id} tiles must match the canonical sentence`
        );
      } else if (q.kind === 'matching') {
        const pairs = q.pairs ?? [];
        assert.ok(pairs.length >= 3, `${quiz.id}/${q.id} needs at least 3 matching pairs`);
        assert.equal(
          new Set(pairs.map((p) => p.id)).size,
          pairs.length,
          `${quiz.id}/${q.id} pair ids must be unique`
        );
        assert.equal(
          new Set(pairs.map((p) => p.left)).size,
          pairs.length,
          `${quiz.id}/${q.id} left items must be unique`
        );
        assert.equal(
          new Set(pairs.map((p) => p.right)).size,
          pairs.length,
          `${quiz.id}/${q.id} right items must be unique`
        );
        assert.deepEqual(
          parseMatchingAnswer(q.answer),
          Object.fromEntries(pairs.map((p) => [p.id, p.right]))
        );
        assert.equal(
          isAnswerCorrect(q, serializeMatchingAnswer(pairs)),
          true,
          `${quiz.id}/${q.id} canonical pairs must pass`
        );
        const wrongPairs = Object.fromEntries(
          pairs.map((p, i) => [p.id, pairs[(i + 1) % pairs.length].right])
        );
        assert.equal(
          isAnswerCorrect(q, serializeMatchingAnswer(wrongPairs)),
          false,
          `${quiz.id}/${q.id} shifted pairs must fail`
        );
        assert.equal(isAnswerCorrect(q, ''), false);
        assert.equal(isAnswerCorrect(q, '{}'), false);
      } else if (q.kind === 'pinyin-to-hanzi') {
        assert.ok(/\p{Script=Han}/u.test(q.answer), `${quiz.id}/${q.id} answer must contain Hanzi`);
        assert.ok(
          !q.acceptedPinyin || q.acceptedPinyin.length === 0,
          `${quiz.id}/${q.id} strict dictation must not accept Pinyin`
        );
        assert.equal(isAnswerCorrect(q, 'pinyin'), false, `${quiz.id}/${q.id} rejects Latin`);
      } else if (q.kind === 'stroke') {
        const target = q.strokeTarget ?? q.answer;
        const chars = extractHanziChars(target);
        assert.ok(chars.length >= 1, `${quiz.id}/${q.id} stroke target needs Hanzi`);
        assert.equal(isAnswerCorrect(q, '__stroke_failed__'), false);
        for (const ch of chars) {
          assert.ok(
            hanziDataExists(ch),
            `${quiz.id}/${q.id} stroke target character ${ch} must have hanzi-data`
          );
        }
      } else if (q.kind === 'zaoju') {
        assert.ok(q.zaojuTargetWord, `${quiz.id}/${q.id} needs a target word`);
        assert.ok((q.zaojuMinChars ?? 0) >= 6, `${quiz.id}/${q.id} needs minChars >= 6`);
        const models = q.zaojuModels ?? [];
        assert.ok(models.length >= 1, `${quiz.id}/${q.id} needs at least one model sentence`);
        for (const model of models) {
          assert.equal(
            isAnswerCorrect(q, model),
            true,
            `${quiz.id}/${q.id} model sentence should pass: ${model}`
          );
        }
        assert.equal(
          isAnswerCorrect(q, '今天很好。'),
          false,
          `${quiz.id}/${q.id} rejects a sentence missing the target word`
        );
      }
      assert.equal(
        isAnswerCorrect(q, q.answer),
        true,
        `${quiz.id}/${q.id} must accept its canonical answer`
      );
    }

    const perfect = computeQuizResult(
      quiz.questions,
      Object.fromEntries(quiz.questions.map((q) => [q.id, q.answer]))
    );
    assert.equal(perfect.scorePct, 100, `${quiz.id} canonical answers should score 100%`);
    assert.equal(perfect.wrongQuestionIds.length, 0);

    const empty = computeQuizResult(quiz.questions, {});
    assert.equal(empty.scorePct, 0);
    assert.equal(empty.answered, 0);
    assert.equal(empty.wrongQuestionIds.length, quiz.questions.length);
  }

  assert.deepEqual(
    [...seenKinds].sort(),
    [
      'fill-blank',
      'matching',
      'mcq',
      'pinyin-to-hanzi',
      'scramble',
      'stroke',
      'true-false',
      'zaoju',
    ],
    'the bank should exercise all 8 question kinds'
  );

  // Lesson quizzes: 22 fixed items with a Listening 5 / Reading 9 / Writing 8 HSK-style split
  for (const quiz of LESSON_QUIZZES) {
    assert.equal(quiz.kind, 'lesson');
    assert.equal(quiz.questions.length, 22, `${quiz.id} should have 22 questions`);
    const sections = { listening: 0, reading: 0, writing: 0 };
    for (const q of quiz.questions) {
      assert.ok(q.hskSection && q.hskPart, `${quiz.id}/${q.id} needs HSK section + part labels`);
      sections[q.hskSection] += 1;
    }
    assert.deepEqual(sections, { listening: 5, reading: 9, writing: 8 });
    assert.ok(
      quiz.questions.some((q) => q.kind === 'fill-blank'),
      `${quiz.id} should include typed fill-blank spelling`
    );
    assert.ok(quiz.questions.some((q) => q.kind === 'pinyin-to-hanzi'));
    assert.equal(quiz.questions.filter((q) => q.kind === 'stroke').length, 2);
    assert.equal(quiz.questions.filter((q) => q.kind === 'zaoju').length, 1);
    assert.ok(quiz.questions.some((q) => q.skill.includes('Radicals')), `${quiz.id} needs radicals`);
    assert.ok(quiz.questions.some((q) => q.kind === 'matching'));
  }

  // Review quizzes: radical pairing (4 pairs), 2 stroke items, >=2 scrambles, 1 zaoju
  for (const quiz of REVIEW_QUIZZES) {
    assert.equal(quiz.kind, 'review');
    const radicalMatch = quiz.questions.find(
      (q) => q.kind === 'matching' && q.skill.includes('Radicals')
    );
    assert.ok(radicalMatch, `${quiz.id} should include a radical matching item`);
    assert.equal(radicalMatch.pairs?.length, 4, `${quiz.id} radical matching needs 4 pairs`);
    assert.equal(quiz.questions.filter((q) => q.kind === 'stroke').length, 2);
    assert.ok(quiz.questions.filter((q) => q.kind === 'scramble').length >= 2);
    assert.equal(quiz.questions.filter((q) => q.kind === 'zaoju').length, 1);
  }
  assert.ok(REVIEW_QUIZZES.some((q) => q.questions.some((x) => x.kind === 'true-false')));
  const finalReview = REVIEW_QUIZZES.find((q) => q.id === 'final-review');
  assert.ok(finalReview && finalReview.questions.some((q) => q.skill.includes('Cumulative')));

  // HSK-pattern mock exams: balanced sections, timer, audio replay cap, 300-point scorecard
  for (const exam of HSK_MOCK_EXAMS) {
    assert.equal(exam.kind, 'hsk-mock');
    assert.ok((exam.timeLimitSec ?? 0) >= 1200, `${exam.id} needs a countdown timer`);
    assert.ok(exam.hskLevelLabel, `${exam.id} needs an HSK level band label`);
    assert.ok(!exam.lessonId && !exam.reviewId, `${exam.id} should not link to a single lesson`);
    const perSection = exam.id === 'hsk-book5-full' ? 12 : 8;
    const sections = { listening: 0, reading: 0, writing: 0 };
    for (const q of exam.questions) {
      assert.ok(q.hskSection && q.hskPart, `${exam.id}/${q.id} needs HSK section + part labels`);
      sections[q.hskSection] += 1;
    }
    assert.deepEqual(sections, {
      listening: perSection,
      reading: perSection,
      writing: perSection,
    });
    const listening = exam.questions.filter((q) => q.hskSection === 'listening');
    assert.ok(
      listening.every((q) => q.maxAudioPlays === 2 && Boolean(q.audioText)),
      `${exam.id} listening items need audioText and 2 plays`
    );
    assert.ok(exam.questions.some((q) => q.kind === 'matching'));
    assert.ok(exam.questions.some((q) => q.kind === 'pinyin-to-hanzi'));
    assert.ok(exam.questions.some((q) => q.kind === 'stroke'));
    assert.ok(exam.questions.some((q) => q.kind === 'scramble'));
    assert.ok(exam.questions.some((q) => q.kind === 'zaoju'));

    const perfectAnswers = Object.fromEntries(exam.questions.map((q) => [q.id, q.answer]));
    const perfect = computeHskScoreBreakdown(exam.questions, perfectAnswers);
    assert.equal(perfect.listening.scaled100, 100, `${exam.id} listening perfect`);
    assert.equal(perfect.reading.scaled100, 100, `${exam.id} reading perfect`);
    assert.equal(perfect.writing.scaled100, 100, `${exam.id} writing perfect`);
    assert.equal(perfect.listening.total, perSection);
    assert.equal(perfect.total300, 300, `${exam.id} perfect total should be 300`);
    assert.equal(perfect.passed, true);
    const blank = computeHskScoreBreakdown(exam.questions, {});
    assert.equal(blank.total300, 0);
    assert.equal(blank.passed, false);
    assert.equal(blank.reading.correct, 0);
  }
  assert.equal(HSK_MOCK_EXAMS.find((e) => e.id === 'hsk-book5-full').questions.length, 36);
  assert.equal(HSK_MOCK_EXAMS.find((e) => e.id === 'hsk-book5-full').timeLimitSec, 2700);
  assert.equal(HSK_MOCK_EXAMS.find((e) => e.id === 'hsk-unit-1').timeLimitSec, 1500);
});

test('quiz distractors shift pinyin tones and generation is deterministic per lesson', () => {
  assert.notEqual(shiftPinyinTone('chāoshì', 1), 'chāoshì');
  assert.notEqual(shiftPinyinTone('mǎi', 2), 'mǎi');

  const first = LESSON_QUIZZES[0];
  const second = LESSON_QUIZZES[0];
  assert.deepEqual(
    first.questions.map((q) => [q.id, q.answer]),
    second.questions.map((q) => [q.id, q.answer])
  );
  const pinyinQ = first.questions.find((q) => q.skill.includes('Pinyin'));
  assert.ok(pinyinQ);
  assert.equal(pinyinQ.options.length, 4);
  assert.ok(pinyinQ.options.includes(pinyinQ.answer));
  const shifted = pinyinQ.options.filter((o) => o !== pinyinQ.answer);
  assert.equal(new Set(shifted).size, 3);
});

test('new question kinds grade matching, strict Hanzi dictation, stroke recall & 造句', () => {
  const pairs = [
    { id: 'b', left: '练习', right: 'to practice' },
    { id: 'a', left: '超市', right: 'supermarket, shop' },
    { id: 'c', left: '本', right: 'measure word for books' },
  ];
  const serialized = serializeMatchingAnswer(pairs);
  assert.equal(
    serialized,
    '{"a":"supermarket, shop","b":"to practice","c":"measure word for books"}'
  );
  assert.deepEqual(parseMatchingAnswer(serialized), {
    a: 'supermarket, shop',
    b: 'to practice',
    c: 'measure word for books',
  });
  assert.deepEqual(parseMatchingAnswer('not-json'), {});
  assert.deepEqual(parseMatchingAnswer(''), {});
  assert.deepEqual(parseMatchingAnswer('[1,2]'), {});
  assert.deepEqual(parseMatchingAnswer('{"a": 5, "b": "ok"}'), { b: 'ok' });
  assert.equal(
    serializeMatchingAnswer({ c: 'three', a: 'one', b: 'two' }),
    '{"a":"one","b":"two","c":"three"}'
  );

  const matching = {
    id: 'mt1',
    kind: 'matching',
    skill: 'Matching',
    prompt: '',
    answer: serialized,
    pairs,
    explanation: '',
  };
  assert.equal(isAnswerCorrect(matching, serialized), true);
  assert.equal(
    isAnswerCorrect(
      matching,
      serializeMatchingAnswer(Object.fromEntries(pairs.map((p) => [p.id, p.right])))
    ),
    true
  );
  assert.equal(
    isAnswerCorrect(
      matching,
      serializeMatchingAnswer({
        a: 'supermarket, shop',
        b: 'measure word for books',
        c: 'to practice',
      })
    ),
    false
  );
  assert.equal(isAnswerCorrect(matching, '{}'), false);
  assert.equal(isAnswerCorrect(matching, ''), false);
  assert.equal(isAnswerCorrect(matching, 'not-json'), false);

  // Strict pinyin-to-hanzi dictation: Hanzi only, Pinyin/Latin never accepted
  const dictation = {
    id: 'd1',
    kind: 'pinyin-to-hanzi',
    skill: 'Dictation',
    prompt: '',
    answer: '超市',
    acceptedAnswers: ['超級市場'],
    explanation: '',
  };
  assert.equal(isAnswerCorrect(dictation, '超市'), true);
  assert.equal(isAnswerCorrect(dictation, ' 超 市 '), true);
  assert.equal(isAnswerCorrect(dictation, '超級市場'), true);
  assert.equal(isAnswerCorrect(dictation, 'chaoshi'), false);
  assert.equal(isAnswerCorrect(dictation, 'chāoshì'), false);
  assert.equal(isAnswerCorrect(dictation, '超市 chaotic'), false);
  assert.equal(isAnswerCorrect(dictation, 'chaoshi 超市'), false);
  assert.equal(isAnswerCorrect(dictation, '超'), false);
  // By contrast, fill-blank spelling items may still accept Pinyin
  const spelling = {
    ...dictation,
    kind: 'fill-blank',
    acceptedPinyin: [['chāo', 'shì']],
  };
  assert.equal(isAnswerCorrect(spelling, 'chaoshi'), true);
  assert.equal(isAnswerCorrect(spelling, 'chāoshì'), true);
  assert.equal(isAnswerCorrect(spelling, 'chaoshi4'), false);

  // Stroke recall: only a clean completed attempt records the canonical text
  const stroke = {
    id: 's1',
    kind: 'stroke',
    skill: 'Stroke',
    prompt: '',
    answer: '超市',
    strokeTarget: '超市',
    explanation: '',
  };
  assert.equal(isAnswerCorrect(stroke, '超市'), true);
  assert.equal(isAnswerCorrect(stroke, '__stroke_failed__'), false);
  assert.equal(isAnswerCorrect(stroke, ''), false);
  assert.equal(isAnswerCorrect(stroke, 'chaoshi'), false);

  // 造句: target word, Hanzi length, and linter errors gate correctness; tips never fail
  const zaoju = {
    id: 'z1',
    kind: 'zaoju',
    skill: 'Sentence Creation',
    prompt: '',
    answer: '这个月我花了很多钱买日用品。',
    zaojuTargetWord: '日用品',
    zaojuMinChars: 6,
    explanation: '',
  };
  assert.equal(isAnswerCorrect(zaoju, '这个月我花了很多钱买日用品。'), true);
  assert.equal(isAnswerCorrect(zaoju, '我去超市买日用品。'), true);
  assert.equal(isAnswerCorrect(zaoju, '超市里的日用品很便宜。'), true);
  assert.equal(isAnswerCorrect(zaoju, '我去超市买日用品'), true, 'missing punctuation is only a tip');
  assert.equal(isAnswerCorrect(zaoju, '今天天气很好。'), false, 'missing target word fails');
  assert.equal(isAnswerCorrect(zaoju, '日用品好。'), false, 'too few Hanzi fails');
  assert.equal(isAnswerCorrect(zaoju, '   '), false);
  assert.equal(isAnswerCorrect(zaoju, '我买了一个书。'), false, 'linter error fails');

  const goodEval = evaluateZaojuQuizAnswer('这个月我花了很多钱买日用品。', '日用品', 6);
  assert.equal(goodEval.ok, true);
  assert.equal(goodEval.reasons.length, 0);
  assert.equal(goodEval.hanziCount, 13);
  assert.equal(goodEval.issues.length, 0);

  const missingEval = evaluateZaojuQuizAnswer('今天天气很好。', '日用品', 6);
  assert.equal(missingEval.ok, false);
  assert.ok(missingEval.reasons.some((r) => r.includes('target word')));

  const shortEval = evaluateZaojuQuizAnswer('日用品好。', '日用品', 6);
  assert.equal(shortEval.ok, false);
  assert.equal(shortEval.hanziCount, 4);
  assert.ok(shortEval.reasons.some((r) => r.includes('at least 6 Hanzi')));

  const emptyEval = evaluateZaojuQuizAnswer('   ', '日用品', 6);
  assert.equal(emptyEval.ok, false);
  assert.ok(emptyEval.reasons.some((r) => r.includes('Write a sentence')));

  const tipOnly = evaluateZaojuQuizAnswer('我去超市买日用品', '日用品', 6);
  assert.equal(tipOnly.ok, true);
  assert.ok(tipOnly.issues.length > 0);
  assert.ok(tipOnly.issues.every((i) => i.severity === 'tip'));

  const linterEval = evaluateZaojuQuizAnswer('我买了一个书。', '书', 6);
  assert.equal(linterEval.ok, false);
  assert.ok(linterEval.issues.some((i) => i.ruleId === 'measure-word-mismatch'));
  assert.ok(linterEval.reasons.some((r) => r.includes('measure word')));
});

test('HSK 300-point scorecard scales sections and applies the 180 pass threshold', () => {
  const sections = ['listening', 'reading', 'writing'];
  const questions = sections.flatMap((section) =>
    Array.from({ length: 5 }, (_, i) => ({
      id: `${section}-${i}`,
      kind: 'mcq',
      skill: 'HSK Mock',
      prompt: '',
      options: ['right', 'wrong'],
      answer: 'right',
      hskSection: section,
      explanation: '',
    }))
  );
  const pick = (correctBySection) =>
    Object.fromEntries(
      questions.map((q) => {
        const [section, idx] = q.id.split('-');
        return [q.id, Number(idx) < correctBySection[section] ? 'right' : 'wrong'];
      })
    );

  const perfect = computeHskScoreBreakdown(
    questions,
    Object.fromEntries(questions.map((q) => [q.id, 'right']))
  );
  assert.equal(perfect.listening.correct, 5);
  assert.equal(perfect.listening.total, 5);
  assert.equal(perfect.listening.scaled100, 100);
  assert.equal(perfect.reading.scaled100, 100);
  assert.equal(perfect.writing.scaled100, 100);
  assert.equal(perfect.total300, 300);
  assert.equal(perfect.passed, true);

  const pass180 = computeHskScoreBreakdown(
    questions,
    pick({ listening: 3, reading: 3, writing: 3 })
  );
  assert.equal(pass180.listening.scaled100, 60);
  assert.equal(pass180.reading.scaled100, 60);
  assert.equal(pass180.writing.scaled100, 60);
  assert.equal(pass180.listening.correct, 3);
  assert.equal(pass180.total300, 180);
  assert.equal(pass180.passed, true, '180/300 is the pass threshold');

  const below180 = computeHskScoreBreakdown(
    questions,
    pick({ listening: 3, reading: 3, writing: 2 })
  );
  assert.equal(below180.writing.scaled100, 40);
  assert.equal(below180.writing.correct, 2);
  assert.equal(below180.total300, 160);
  assert.equal(below180.passed, false);

  const empty = computeHskScoreBreakdown(questions, {});
  assert.equal(empty.total300, 0);
  assert.equal(empty.passed, false);
  assert.equal(empty.reading.correct, 0);
  assert.equal(empty.reading.scaled100, 0);

  const partial = computeHskScoreBreakdown(questions, { 'listening-0': 'right' });
  assert.equal(partial.listening.correct, 1);
  assert.equal(partial.listening.scaled100, 20);
  assert.equal(partial.total300, 20);
  assert.equal(partial.passed, false);
});

test('stroke grading tiers, Hanzi extraction & dual-coding visual cues', () => {
  assert.deepEqual(extractHanziChars('你好，abc 123！'), ['你', '好']);
  assert.deepEqual(extractHanziChars(''), []);
  assert.deepEqual(extractHanziChars('abc 123'), []);

  // A 2-character word has a mistake budget of 4
  const clean = gradeStrokePerformance(0, 2, 0);
  assert.equal(clean.clean, true);
  assert.equal(clean.maxMistakes, 4);
  assert.equal(clean.suggestedRating, 4);
  assert.ok(clean.label.length > 0);

  const good = gradeStrokePerformance(4, 2, 0);
  assert.equal(good.clean, true);
  assert.equal(good.suggestedRating, 3);

  const overBudget = gradeStrokePerformance(5, 2, 0);
  assert.equal(overBudget.clean, false);
  assert.equal(overBudget.suggestedRating, 2);

  const hinted = gradeStrokePerformance(0, 2, 1);
  assert.equal(hinted.clean, false);
  assert.equal(hinted.suggestedRating, 2);

  const manyHints = gradeStrokePerformance(0, 2, 2);
  assert.equal(manyHints.clean, false);
  assert.equal(manyHints.suggestedRating, 1);

  const manyMistakes = gradeStrokePerformance(7, 2, 0);
  assert.equal(manyMistakes.clean, false);
  assert.equal(manyMistakes.suggestedRating, 1);

  // Single-character minimum budget is 2
  assert.equal(gradeStrokePerformance(2, 1, 0).maxMistakes, 2);
  assert.equal(gradeStrokePerformance(2, 1, 0).clean, true);
  assert.equal(gradeStrokePerformance(3, 1, 0).suggestedRating, 2);
  assert.equal(gradeStrokePerformance(5, 1, 0).suggestedRating, 1);

  // Dual-coding visual cues: concrete entries carry glyphs; abstract ones carry usage frames
  assert.ok(VISUAL_CUE_COUNT >= 150, `expected >= 150 curated cues, got ${VISUAL_CUE_COUNT}`);
  const supermarket = getWordVisualCue('超市');
  assert.equal(supermarket.concreteness, 'concrete');
  assert.ok(supermarket.glyph.length > 0);
  assert.ok(supermarket.sceneLabel.length > 0);
  assert.ok(!/\p{Script=Han}/u.test(supermarket.glyph), 'glyph must not leak the target Hanzi');

  const abstractCue = getWordVisualCue('觉得');
  assert.equal(abstractCue.concreteness, 'abstract');
  assert.equal(abstractCue.glyph, '');
  assert.ok(abstractCue.grammarFrame && abstractCue.grammarFrame.length > 0);

  const functionWord = getWordVisualCue('但是', { pos: 'conjunction' });
  assert.equal(functionWord.concreteness, 'abstract');
  assert.ok(functionWord.grammarFrame);

  const inferred = getWordVisualCue('咖啡', { gloss: 'coffee (drink)' });
  assert.equal(inferred.concreteness, 'concrete');
  assert.ok(inferred.glyph.length > 0);

  const unknown = getWordVisualCue('不存在词');
  assert.equal(unknown.word, '不存在词');
  assert.equal(unknown.concreteness, 'abstract');
  assert.equal(unknown.glyph, '');
  assert.ok(unknown.grammarFrame);
});

test('zaojuLinter regression: 是…的 passes and measure-word mismatches are errors', () => {
  const clean = lintZaojuSentence('这个书包是中国制造的。');
  assert.equal(clean.filter((i) => i.severity === 'error').length, 0);

  const bad = lintZaojuSentence('一个书');
  assert.ok(
    bad.some((i) => i.ruleId === 'measure-word-mismatch' && i.severity === 'error' && i.span === '一个书')
  );
  assert.ok(bad.some((i) => i.ruleId === 'missing-punctuation' && i.severity === 'tip'));
});

test('karaoke timing manifests align word boundaries and estimate fallback', () => {
  const tokens = [
    { text: '昨天', source: 'book1-4' },
    { text: '，', source: 'punct' },
    { text: '我', source: 'book1-4' },
    { text: '去', source: 'book1-4' },
    { text: '超市', source: 'book1-4' },
    { text: '。', source: 'punct' },
  ];
  const words = [
    { text: '昨天', startMs: 0, endMs: 400 },
    { text: '我', startMs: 500, endMs: 600 },
    { text: '去', startMs: 600, endMs: 700 },
    { text: '超市', startMs: 700, endMs: 1200 },
  ];
  const manifest = alignWordsToTokens(tokens, words, 1300, 'l1-main-1', 'female');
  assert.equal(manifest.source, 'word-boundaries');
  assert.deepEqual(
    manifest.tokens.map((t) => t.tokenIndex),
    [0, 2, 3, 4]
  );
  assert.equal(tokenIndexAtTime(manifest, 100).tokenIndex, 0);
  assert.equal(tokenIndexAtTime(manifest, 650).tokenIndex, 3);
  assert.equal(tokenIndexAtTime(manifest, 900).tokenIndex, 4);
  assert.equal(tokenIndexAtTime(manifest, 5000).tokenIndex, 4);
  assert.equal(tokenIndexAtTime(manifest, -50).tokenIndex, 0);

  const estimated = buildEstimatedManifest(tokens, 1000, 'l1-main-1', 'male');
  assert.equal(estimated.source, 'estimated');
  assert.equal(estimated.tokens.length, 4);
  assert.equal(estimated.tokens[0].startMs, 0);
  assert.equal(estimated.tokens[estimated.tokens.length - 1].endMs, 1000);
  assert.ok(['estimated'].includes(alignWordsToTokens(tokens, [], 900, 'k', 'female').source));
  assert.equal(tokenIndexAtTime({ ...estimated, tokens: [] }, 500).tokenIndex, -1);
});

test('smarter grading: accepted variants, pinyin tolerance, similarity and calibration', () => {
  assert.equal(normalizePinyinAnswer('chāoshì'), 'chaoshi');
  assert.equal(normalizePinyinAnswer('chao1 shi4'), 'chaoshi');
  assert.equal(normalizePinyinAnswer('lǜ sè'), 'lvse');

  const fill = {
    id: 'f1',
    kind: 'fill-blank',
    skill: 'Spelling',
    prompt: '',
    answer: '超市',
    acceptedAnswers: ['超級市場'],
    acceptedPinyin: [['chāo', 'shì']],
    explanation: '',
  };
  assert.equal(isAnswerCorrect(fill, '超市'), true);
  assert.equal(isAnswerCorrect(fill, '超級市場'), true);
  assert.equal(isAnswerCorrect(fill, 'chao shi'), true);
  assert.equal(isAnswerCorrect(fill, 'chao shi'), true);
  assert.equal(isAnswerCorrect(fill, 'chāoshì'), true);
  assert.equal(isAnswerCorrect(fill, 'chāoshi'), true);
  assert.equal(isAnswerCorrect(fill, 'chao1shi4'), true);
  assert.equal(isAnswerCorrect(fill, 'chao1 shi4'), true);
  assert.equal(isAnswerCorrect(fill, 'chao4shi2'), false);
  assert.equal(isAnswerCorrect(fill, 'chāoshī'), false);
  assert.equal(isAnswerCorrect(fill, 'chao1shi'), false);
  assert.equal(isAnswerCorrect(fill, 'chaoshi2'), false);
  assert.equal(isAnswerCorrect(fill, 'chāo1shi4'), false);
  assert.equal(isAnswerCorrect(fill, '超市chaoshi'), false);
  assert.equal(isAnswerCorrect(fill, 'chaoshi!'), false);
  assert.equal(isAnswerCorrect(fill, 'chaosh'), false);
  assert.equal(isAnswerCorrect(fill, '商店'), false);

  const lv = {
    id: 'f2',
    kind: 'fill-blank',
    skill: 'Spelling',
    prompt: '',
    answer: '绿色',
    acceptedPinyin: [['lǜ', 'sè']],
    explanation: '',
  };
  assert.equal(isAnswerCorrect(lv, 'lǜsè'), true);
  assert.equal(isAnswerCorrect(lv, 'lü4se4'), true);
  assert.equal(isAnswerCorrect(lv, 'lv4se4'), true);
  assert.equal(isAnswerCorrect(lv, 'lvse'), true);
  assert.equal(isAnswerCorrect(lv, 'luse'), false);
  assert.equal(isAnswerCorrect(lv, 'lv4se2'), false);

  const neutral = {
    id: 'f3',
    kind: 'fill-blank',
    skill: 'Spelling',
    prompt: '',
    answer: '孩子',
    acceptedPinyin: [['hái', 'zi']],
    explanation: '',
  };
  assert.equal(isAnswerCorrect(neutral, 'háizi'), true);
  assert.equal(isAnswerCorrect(neutral, 'hai2zi5'), true);
  assert.equal(isAnswerCorrect(neutral, 'hai2zi4'), false);
  assert.equal(isAnswerCorrect(neutral, 'hai2zi'), false);

  const mcqWithAlt = {
    id: 'm1',
    kind: 'mcq',
    skill: 'Meaning',
    prompt: '',
    options: ['a', 'b', 'c'],
    answer: 'b',
    acceptedAnswers: ['B variant'],
    explanation: '',
  };
  assert.equal(isAnswerCorrect(mcqWithAlt, 'b'), true);
  assert.equal(isAnswerCorrect(mcqWithAlt, 'b variant'), true);
  assert.equal(isAnswerCorrect(mcqWithAlt, 'a'), false);

  assert.ok(responseSimilarity('我去超市买东西', '我去超市买东西') === 1);
  assert.ok(responseSimilarity('我去超市', '我去超市买东西') < 1);
  assert.equal(responseSimilarity('', 'abc'), 0);

  const attempts = [
    {
      quizId: 'lesson-1',
      quizTitle: 'L1',
      correct: 1,
      total: 2,
      scorePct: 50,
      durationSec: 10,
      takenAt: '2026-12-01T00:00:00.000Z',
      wrongQuestionIds: ['q2'],
      bySkill: {},
      questionResults: { q1: { correct: true }, q2: { correct: false } },
    },
    {
      quizId: 'lesson-1',
      quizTitle: 'L1',
      correct: 2,
      total: 2,
      scorePct: 100,
      durationSec: 10,
      takenAt: '2026-12-02T00:00:00.000Z',
      wrongQuestionIds: [],
      bySkill: {},
      questionResults: { q1: { correct: true }, q2: { correct: true }, q3: { correct: true } },
    },
    {
      quizId: 'lesson-1',
      quizTitle: 'L1',
      correct: 1,
      total: 2,
      scorePct: 50,
      durationSec: 10,
      takenAt: '2026-12-03T00:00:00.000Z',
      wrongQuestionIds: ['q1'],
      bySkill: {},
      questionResults: { q1: { correct: false }, q2: { correct: true } },
    },
    {
      quizId: 'lesson-1',
      quizTitle: 'L1',
      correct: 2,
      total: 2,
      scorePct: 100,
      durationSec: 10,
      takenAt: '2026-12-04T00:00:00.000Z',
      wrongQuestionIds: [],
      bySkill: {},
      questionResults: { q1: { correct: true }, q2: { correct: true } },
    },
  ];
  const stats = computeItemStats(attempts);
  assert.equal(stats.q1.attempts, 4);
  assert.equal(stats.q1.correct, 3);
  assert.equal(stats.q1.pValue, 0.75);
  assert.equal(typeof stats.q1.discrimination, 'number');
  assert.equal(stats.q3.attempts, 1);
  assert.equal(stats.q3.discrimination, null);
  assert.equal(stats.q2.pValue, 0.75);
});

test('quiz variants rotate items and keep every variant valid', () => {
  assert.equal(QUIZ_VARIANT_COUNT, 3);
  const stripPunct = (s) =>
    [...s].filter((ch) => !/[\s，。！？、；：,.!?]/.test(ch)).sort().join('');
  let differsFromCanonical = 0;

  for (const canonical of ALL_QUIZZES) {
    for (let v = 1; v < QUIZ_VARIANT_COUNT; v++) {
      const quiz = getQuizVariant(canonical.id, v);
      assert.ok(quiz, `${canonical.id} variant ${v} should build`);
      assert.equal(quiz.id, canonical.id);
      assert.equal(quiz.variant, v);
      assert.ok(quiz.questions.length >= 14, `${canonical.id} v${v} question count`);
      const ids = new Set(quiz.questions.map((q) => q.id));
      assert.equal(ids.size, quiz.questions.length, `${canonical.id} v${v} unique ids`);
      for (const q of quiz.questions) {
        assert.ok(q.skill && q.prompt && q.explanation && q.answer);
        if (q.kind === 'mcq') {
          const options = q.options ?? [];
          assert.ok(options.length >= 3, `${canonical.id} v${v}/${q.id} options`);
          assert.equal(new Set(options).size, options.length, `${canonical.id} v${v}/${q.id} unique options`);
          assert.ok(options.includes(q.answer), `${canonical.id} v${v}/${q.id} answer in options`);
        } else if (q.kind === 'true-false') {
          assert.ok(q.answer === 'true' || q.answer === 'false');
        } else if (q.kind === 'scramble') {
          const chunks = q.chunks ?? [];
          assert.ok(chunks.length >= 2);
          assert.equal(stripPunct(chunks.join('')), stripPunct(q.answer));
        }
        assert.equal(isAnswerCorrect(q, q.answer), true, `${canonical.id} v${v}/${q.id} canonical`);
      }
      const perfect = computeQuizResult(
        quiz.questions,
        Object.fromEntries(quiz.questions.map((q) => [q.id, q.answer]))
      );
      assert.equal(perfect.scorePct, 100, `${canonical.id} v${v} perfect score`);
      if (JSON.stringify(quiz.questions) !== JSON.stringify(canonical.questions)) {
        differsFromCanonical += 1;
      }
    }
  }
  assert.ok(differsFromCanonical >= ALL_QUIZZES.length, 'variants should differ from canonical');
  assert.equal(getQuizVariant('missing', 1), undefined);
  assert.equal(getQuizVariant('lesson-1', 3).variant, 0);
});

test('pronunciation hints score Hanzi and pinyin transcripts', () => {
  assert.deepEqual(extractHanzi('你好，中文！'), ['你', '好', '中', '文']);
  const exact = scorePronunciation('我喜欢中文', '我喜欢中文');
  assert.equal(exact.score, 100);
  assert.equal(exact.missing.length, 0);
  assert.equal(exact.usedPinyin, false);

  const partial = scorePronunciation('我喜欢中文', '我喜欢');
  assert.equal(partial.score, 60);
  assert.deepEqual(partial.missing, ['中', '文']);

  const wrong = scorePronunciation('我喜欢中文', '他是老师');
  assert.ok(wrong.score < 50);

  const pinyin = scorePronunciation('超市', 'chao shi', 'chāoshì');
  assert.equal(pinyin.usedPinyin, true);
  assert.equal(pinyin.score, 100);
  assert.equal(scorePronunciation('超市', '', 'chāoshì').score, 0);
});

test('backup encryption round-trips and rejects wrong passphrases', async () => {
  const plain = JSON.stringify({ schemaVersion: 2, studyRecords: [{ lexemeId: 'w-x' }] });
  const encrypted = await encryptBackupText(plain, 'correct horse battery');
  assert.equal(isEncryptedBackup(encrypted), true);
  assert.equal(isEncryptedBackup(plain), false);
  assert.ok(!encrypted.includes('w-x'));
  const envelope = JSON.parse(encrypted);
  assert.equal(envelope.cipher, 'AES-256-GCM');
  assert.ok(envelope.iterations >= 10000);
  assert.equal(await decryptBackupText(encrypted, 'correct horse battery'), plain);
  await assert.rejects(() => decryptBackupText(encrypted, 'wrong passphrase'));
  await assert.rejects(() => encryptBackupText(plain, 'ab'));
  await assert.rejects(() => decryptBackupText(plain, 'whatever'));
});

test('backup schema migration accepts v1/v2 and normalizes missing tables', () => {
  const v1 = migrateBackupPayload({
    schemaVersion: 1,
    exportedAt: '2026-12-01T00:00:00.000Z',
    studyRecords: [{ lexemeId: 'w-a' }],
    settings: { theme: 'dark' },
  });
  assert.equal(v1.schemaVersion, CURRENT_BACKUP_SCHEMA_VERSION);
  assert.equal(v1.studyRecords.length, 1);
  assert.deepEqual(v1.quizAttempts, []);
  assert.deepEqual(v1.itemFlags, []);
  assert.deepEqual(v1.settings, { theme: 'dark' });

  const v2 = migrateBackupPayload({
    schemaVersion: 2,
    studyRecords: [],
    quizAttempts: [{ quizId: 'lesson-1' }],
    itemFlags: [{ questionId: 'q1' }],
  });
  assert.equal(v2.quizAttempts.length, 1);
  assert.equal(v2.itemFlags.length, 1);
  assert.ok(v2.exportedAt);

  assert.throws(() => migrateBackupPayload(null));
  assert.throws(() => migrateBackupPayload({ schemaVersion: 3, studyRecords: [] }));
  assert.throws(() => migrateBackupPayload({ schemaVersion: 1 }));
});

test('FSRS quiz bridge maps missed lexemes to Again and clean lexemes to Good', () => {
  const plan = aggregateQuizOutcomes([
    { lexemeId: 'w-a', correct: true },
    { lexemeId: 'w-b', correct: true },
    { lexemeId: 'w-b', correct: false },
    { lexemeId: undefined, correct: false },
    { lexemeId: 'c-好', correct: true },
  ]);
  const map = new Map(plan.map((p) => [p.lexemeId, p.rating]));
  assert.equal(map.get('w-a'), 3); // Rating.Good
  assert.equal(map.get('w-b'), 1); // Rating.Again (any miss)
  assert.equal(map.get('c-好'), 3);
  assert.equal(plan.length, 3);
  assert.equal(basicAuthHeader(undefined, undefined), null);
  assert.ok(basicAuthHeader('user', 'pass').startsWith('Basic '));
});

test('backup exports hide secrets and imports never restore them', () => {
  const sanitized = sanitizeSettingsForBackup({
    aiApiKey: 'sk-secret',
    syncPassword: 'dav-password',
    theme: 'dark',
    fsrsQuizBridge: true,
  });
  assert.equal(sanitized.aiApiKey, '');
  assert.equal(sanitized.syncPassword, '');
  assert.equal(sanitized.theme, 'dark');
  assert.equal(sanitized.fsrsQuizBridge, true);

  const merged = mergeImportedSettings(
    { aiApiKey: 'local-ai-key', syncPassword: 'local-dav-password', theme: 'light' },
    { aiApiKey: 'evil-key', syncPassword: 'evil-password', theme: 'dark', newPerDay: 20 }
  );
  assert.equal(merged.aiApiKey, 'local-ai-key');
  assert.equal(merged.syncPassword, 'local-dav-password');
  assert.equal(merged.theme, 'dark');
  assert.equal(merged.newPerDay, 20);
});

test('WebDAV upload/download send expected requests and surface HTTP errors', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('missing')) return new Response('', { status: 404 });
    if (init?.method === 'PUT') return new Response('', { status: 201 });
    return new Response('{"ok":true}', { status: 200 });
  };
  try {
    const cfg = {
      url: 'https://dav.example.com/zhongwen5-backup.json',
      username: 'user',
      password: 'pass',
    };
    await uploadBackupToWebdav(cfg, '{"a":1}');
    assert.equal(calls[0].init.method, 'PUT');
    assert.equal(calls[0].init.body, '{"a":1}');
    assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
    assert.equal(
      calls[0].init.headers.Authorization,
      `Basic ${Buffer.from('user:pass').toString('base64')}`
    );
    const text = await downloadBackupFromWebdav(cfg);
    assert.equal(calls[1].init.method, 'GET');
    assert.equal(text, '{"ok":true}');
    await assert.rejects(
      () => uploadBackupToWebdav({ url: 'https://dav.example.com/missing.json' }, '{}'),
      /HTTP 404/
    );
    await assert.rejects(() => downloadBackupFromWebdav({ url: 'ftp://bad' }), /http\(s\)/i);
    await assert.rejects(() => uploadBackupToWebdav({ url: 'not-a-url' }, '{}'), /http\(s\)/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('URL router parses and round-trips multi-book paths and query state', () => {
  assert.deepEqual(parseAppRoute('/'), { tab: 'dashboard', bookId: 'b5' });
  assert.deepEqual(parseAppRoute('/b5/lesson/5'), {
    tab: 'reader',
    bookId: 'b5',
    lessonId: 'lesson-5',
  });
  assert.equal(buildAppPath({ tab: 'reader', bookId: 'b5', lessonId: 'lesson-5' }), '/b5/lesson/5');

  const hanziRoute = parseAppRoute('/b5/hanzi/%E8%B6%85', '?lesson=2');
  assert.equal(hanziRoute.tab, 'hanzi');
  assert.equal(hanziRoute.char, '超');
  assert.equal(hanziRoute.lessonId, 'lesson-2');
  assert.equal(buildAppPath(hanziRoute), '/b5/hanzi/%E8%B6%85?lesson=2');

  const contrastRoute = parseAppRoute('/b5/hanzi', '?mode=contrast&sub=polyphones');
  assert.equal(contrastRoute.hanziMode, 'contrast');
  assert.equal(contrastRoute.hanziContrastSubTab, 'polyphones');
  assert.equal(buildAppPath(contrastRoute), '/b5/hanzi?mode=contrast&sub=polyphones');

  const quizRoute = parseAppRoute('/b5/quiz/final-review');
  assert.equal(quizRoute.tab, 'quiz');
  assert.equal(quizRoute.quizId, 'final-review');
  assert.equal(buildAppPath(quizRoute), '/b5/quiz/final-review');

  const workshopReview = parseAppRoute('/b5/workshop/reviews', '?review=review-3');
  assert.equal(workshopReview.tab, 'workshop');
  assert.equal(workshopReview.workshopTab, 'reviews');
  assert.equal(workshopReview.reviewId, 'review-3');
  assert.equal(buildAppPath(workshopReview), '/b5/workshop/reviews?review=review-3');

  assert.equal(parseAppRoute('/unknown/junk').tab, 'dashboard');
  assert.equal(parseAppRoute('/research').tab, 'dashboard');
  assert.equal(parseAppRoute('/b5/research').tab, 'dashboard');
  assert.equal(qualifyBookId('b5', 'lesson-1'), 'lesson-1');
  assert.equal(qualifyBookId('b6', 'lesson-1'), 'b6:lesson-1');
  assert.deepEqual(stripBookPrefix('b6:lesson-1'), { bookId: 'b6', localId: 'lesson-1' });
});

test('audio URL helpers support both local /audio and remote Vercel Blob CDN', () => {
  assert.equal(normalizeAudioBaseUrl(''), '/audio');
  assert.equal(
    normalizeAudioBaseUrl('https://store.public.blob.vercel-storage.com/audio/'),
    'https://store.public.blob.vercel-storage.com/audio'
  );
  assert.equal(audioClipUrl('female', 'l1-m1'), '/audio/female/l1-m1.mp3');
  assert.equal(
    audioClipUrl('male', 'l4-d2', 'https://store.public.blob.vercel-storage.com/audio/'),
    'https://store.public.blob.vercel-storage.com/audio/male/l4-d2.mp3'
  );
  assert.equal(
    timingManifestUrl('female', 'l1-m1', 'https://cdn.example.com/audio'),
    'https://cdn.example.com/audio/timings/female/l1-m1.json'
  );
});

test('cloud sync merge resolves conflicts per-record and keeps local secrets', () => {
  const older = createInitialRecord('w-chaoshi', new Date('2026-12-01T10:00:00Z'));
  const newer = {
    ...older,
    tapCount: 4,
    updatedAt: '2026-12-02T10:00:00.000Z',
  };
  const mergedSr = mergeStudyRecords([older], [newer]);
  assert.equal(mergedSr.length, 1);
  assert.equal(mergedSr[0].tapCount, 4);

  const mergedPre = mergePrereqStatus(
    [{ char: '我', status: 'needs-review', updatedAt: '2026-12-01T00:00:00Z' }],
    [{ char: '我', status: 'known', updatedAt: '2026-12-03T00:00:00Z' }]
  );
  assert.equal(mergedPre[0].status, 'known');

  const mergedLogs = mergeAppendOnly(
    [{ clientId: 'c1', lexemeId: 'w-a', rating: 3, strand: 'input', durationSec: 10, timestamp: '2026-12-01T00:00:00Z' }],
    [
      { clientId: 'c1', lexemeId: 'w-a', rating: 3, strand: 'input', durationSec: 10, timestamp: '2026-12-01T00:00:00Z' },
      { clientId: 'c2', lexemeId: 'w-b', rating: 4, strand: 'output', durationSec: 20, timestamp: '2026-12-02T00:00:00Z' },
    ],
    (x) => `${x.timestamp}|${x.lexemeId}`
  );
  assert.equal(mergedLogs.length, 2);

  const { merged: mergedCfg } = mergeSyncedSettings(
    {
      theme: 'light',
      pinyinMode: 'adaptive',
      toneColors: true,
      newPerDay: 12,
      maxReviewsPerDay: 60,
      desiredRetention: 0.88,
      voiceGender: 'female',
      aiApiKey: 'local-openai-key',
      syncPassword: 'local-dav-password',
      fsrsQuizBridge: true,
      saveShadowingClips: true,
    },
    {
      theme: 'dark',
      aiApiKey: 'remote-bad-key',
      syncPassword: 'remote-bad-password',
      newPerDay: 20,
    },
    '2026-12-01T00:00:00Z',
    '2026-12-02T00:00:00Z'
  );
  assert.equal(mergedCfg.theme, 'dark');
  assert.equal(mergedCfg.newPerDay, 20);
  assert.equal(mergedCfg.aiApiKey, 'local-openai-key');
  assert.equal(mergedCfg.syncPassword, 'local-dav-password');
});

test('grammarHighlight splits pinyin, aligns all 24 grammar examples, and marks pattern ruby', () => {
  assert.deepEqual(splitPinyinSyllables('Yàoshi nǐ xǐhuan, jiù gěi nǐ mǎi yígè ba!'), [
    'Yàoshi'.slice(0, 3),
    'shi',
    'nǐ',
    'xǐ',
    'huan',
    'jiù',
    'gěi',
    'nǐ',
    'mǎi',
    'yí',
    'gè',
    'ba',
  ]);
  assert.deepEqual(splitPinyinSyllables('gāngānjìngjìng'), ['gān', 'gān', 'jìng', 'jìng']);
  assert.deepEqual(splitPinyinSyllables('nǚér'), ['nǚ', 'ér']);
  assert.deepEqual(splitPinyinSyllables("xī'ān"), ['xī', 'ān']);
  assert.deepEqual(splitPinyinSyllables('zhèr'), ['zhè', 'r']);
  assert.deepEqual(splitPinyinSyllables('lǜ'), ['lǜ']);

  let grammarCount = 0;
  let exampleCount = 0;
  for (const lesson of ALL_LESSONS) {
    for (const g of lesson.grammar) {
      grammarCount += 1;
      const patternParts = buildPatternRuby(g.pattern, g.id);
      assert.ok(patternParts.length > 0, `Pattern ruby empty for ${g.id}`);
      assert.ok(
        patternParts.some((p) => p.isKeyword && Boolean(p.pinyin)),
        `Expected keyword with pinyin in pattern ${g.id}`
      );

      for (const ex of g.examples) {
        exampleCount += 1;
        const tokens = alignExampleRuby(ex.zh, ex.pinyin, g.id, g.pattern);
        assert.ok(tokens.length > 0, `Ruby tokens empty for ${g.id}: ${ex.zh}`);
        assert.equal(tokens.map((t) => t.text).join(''), ex.zh);
        const contentTokens = tokens.filter((t) => !t.isPunct);
        assert.ok(
          contentTokens.every((t) => t.pinyin.length > 0),
          `Missing pinyin in aligned example for ${g.id}: ${ex.zh}`
        );
        assert.ok(
          contentTokens.some((t) => t.highlight),
          `Expected at least one highlighted grammar token in ${g.id}: ${ex.zh}`
        );
      }
    }
  }
  assert.equal(grammarCount, 24);
  assert.ok(exampleCount >= 40);
});

test('scriptConverter handles context-sensitive pairs and LESSON7_POEMS paraphrases align', () => {
  const cases = [
    ['曹冲', '曹沖'],
    ['游子', '遊子'],
    ['游泳', '游泳'],
    ['公里', '公里'],
    ['家里', '家裡'],
    ['面条', '麵條'],
    ['寒梅著花未', '寒梅著花未'],
    ['风吹草低见牛羊', '風吹草低見牛羊'],
  ];

  for (const [src, expected] of cases) {
    assert.equal(formatScript(src, 'simplified'), src);
    const converted = toTraditional(src);
    assert.equal(converted, expected, `${src} should convert to ${expected}`);
    assert.equal(formatScript(src, 'traditional'), expected);
    assert.equal(Array.from(converted).length, Array.from(src).length);
  }

  const lesson7 = ALL_LESSONS.find((l) => l.id === 'lesson-7');
  assert.ok(lesson7);
  const validSentenceIds = new Set(
    [...lesson7.mainText, ...lesson7.readingText].map((s) => s.id)
  );

  assert.equal(LESSON7_POEMS.length, 4);
  const coveredIds = new Set();
  for (const poem of LESSON7_POEMS) {
    assert.ok(poem.sentenceIds.length >= 2);
    for (const id of poem.sentenceIds) {
      assert.ok(validSentenceIds.has(id), `Invalid Lesson 7 sentence id: ${id}`);
      const paraphrase = POETRY_PARAPHRASES[id];
      assert.ok(typeof paraphrase === 'string' && paraphrase.trim().length > 0, `Missing paraphrase for ${id}`);
      coveredIds.add(id);
    }
  }
  assert.equal(coveredIds.size, 9);
});

test('quiz engine tolerates valid erhua (儿) variants without weakening lexical or Hanzi-only rules', () => {
  const dictationYidian = {
    id: 'er-1',
    kind: 'pinyin-to-hanzi',
    skill: 'Dictation',
    prompt: '',
    answer: '一点儿',
    explanation: '',
  };
  assert.equal(isAnswerCorrect(dictationYidian, '一点'), true);
  assert.equal(isAnswerCorrect(dictationYidian, '一点儿'), true);
  assert.equal(isAnswerCorrect(dictationYidian, '一 点。'), true);
  assert.equal(isAnswerCorrect(dictationYidian, 'yidianr'), false);

  const dictationHaowan = {
    id: 'er-2',
    kind: 'pinyin-to-hanzi',
    skill: 'Dictation',
    prompt: '',
    answer: '好玩',
    explanation: '',
  };
  assert.equal(isAnswerCorrect(dictationHaowan, '好玩儿'), true);

  const dictationNuer = {
    id: 'er-3',
    kind: 'pinyin-to-hanzi',
    skill: 'Dictation',
    prompt: '',
    answer: '女儿',
    explanation: '',
  };
  assert.equal(isAnswerCorrect(dictationNuer, '女'), false);

  const fillYidian = {
    id: 'er-4',
    kind: 'fill-blank',
    skill: 'Spelling',
    prompt: '',
    answer: '一点儿',
    explanation: '',
  };
  assert.equal(isAnswerCorrect(fillYidian, '一 点！'), true);
});

test('no listening question or English-meaning MCQ leaks visualCueWord across all quizzes and variants', () => {
  const checkedQuizzes = [];
  for (const canonical of ALL_QUIZZES) {
    checkedQuizzes.push(canonical);
    for (let v = 0; v < QUIZ_VARIANT_COUNT; v++) {
      const variant = getQuizVariant(canonical.id, v);
      assert.ok(variant, `${canonical.id} variant ${v} should exist`);
      checkedQuizzes.push(variant);
    }
  }

  let listeningChecked = 0;
  let meaningMcqChecked = 0;
  let strokeVisualCount = 0;

  for (const quiz of checkedQuizzes) {
    for (const q of quiz.questions) {
      const isListening = q.hskSection === 'listening' || q.skill.includes('Listening');
      const isMeaningMcq =
        q.kind === 'mcq' &&
        /mean|meaning/i.test(q.prompt) &&
        !q.prompt.includes('Which sentence means');

      if (isListening) {
        listeningChecked += 1;
        assert.equal(
          q.visualCueWord,
          undefined,
          `${quiz.id} v${quiz.variant ?? 0}/${q.id} (${q.skill}) must not leak visualCueWord`
        );
      }
      if (isMeaningMcq) {
        meaningMcqChecked += 1;
        assert.equal(
          q.visualCueWord,
          undefined,
          `${quiz.id} v${quiz.variant ?? 0}/${q.id} (${q.skill}) must not leak visualCueWord`
        );
      }
      if (q.kind === 'stroke' && q.visualCueWord) {
        strokeVisualCount += 1;
      }
    }
  }

  assert.ok(listeningChecked > 0, 'Expected listening questions to be checked');
  assert.ok(meaningMcqChecked > 0, 'Expected meaning MCQs to be checked');
  assert.ok(strokeVisualCount > 0, 'Expected stroke-recall questions to keep visualCueWord');
});

test('zaoju linter catches redundant stacked frequency adverbs (Rule 23)', () => {
  const flagged = lintZaojuSentence('你们每天常常在超市里做什么？');
  const rule = flagged.find((issue) => issue.ruleId === 'redundant-frequency');
  assert.ok(rule, 'Expected redundant-frequency tip for 每天常常');
  assert.equal(rule.severity, 'tip');
  assert.equal(rule.span, '每天常常');

  const reversed = lintZaojuSentence('他经常天天去图书馆看书。');
  assert.ok(reversed.some((issue) => issue.ruleId === 'redundant-frequency'));

  const clean = lintZaojuSentence('你们每天在超市里做什么？');
  assert.equal(
    clean.some((issue) => issue.ruleId === 'redundant-frequency'),
    false
  );
});

test('mergeZaojuEntries performs LWW edit, pin toggle, and soft-delete tombstone sync', () => {
  const base = {
    clientId: 'z-1',
    lessonId: 'lesson-1',
    targetWord: '超市',
    input: '我每天常常去超市。',
    lintIssues: [],
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  };
  const edited = {
    ...base,
    input: '我常常去超市。',
    previousInput: '我每天常常去超市。',
    pinnedToFsrs: true,
    lexemeId: 'w-chaoshi',
    updatedAt: '2026-12-02T10:00:00.000Z',
  };

  // Remote newer edit & pin wins over older local
  const mergedEdit = mergeZaojuEntries([base], [edited]);
  assert.equal(mergedEdit.length, 1);
  assert.equal(mergedEdit[0].input, '我常常去超市。');
  assert.equal(mergedEdit[0].previousInput, '我每天常常去超市。');
  assert.equal(mergedEdit[0].pinnedToFsrs, true);
  assert.equal(mergedEdit[0].lexemeId, 'w-chaoshi');

  // Local newer unpin wins over older remote pin
  const unpinned = {
    ...edited,
    pinnedToFsrs: false,
    updatedAt: '2026-12-03T10:00:00.000Z',
  };
  const mergedUnpin = mergeZaojuEntries([unpinned], [edited]);
  assert.equal(mergedUnpin[0].pinnedToFsrs, false);

  // Soft-delete tombstone wins on equal timestamp and newer timestamp
  const tombstoned = {
    ...edited,
    pinnedToFsrs: false,
    deletedAt: '2026-12-02T10:00:00.000Z',
    updatedAt: '2026-12-02T10:00:00.000Z',
  };
  const mergedTombstone = mergeZaojuEntries([edited], [tombstoned]);
  assert.equal(mergedTombstone.length, 1);
  assert.equal(mergedTombstone[0].deletedAt, '2026-12-02T10:00:00.000Z');
  assert.equal(mergedTombstone[0].pinnedToFsrs, false);

  // Legacy fallback key merges by createdAt|lessonId|targetWord even when input changed
  const legacyOld = {
    lessonId: 'lesson-2',
    targetWord: '衣服',
    input: '旧句子',
    lintIssues: [],
    createdAt: '2026-12-01T00:00:00.000Z',
  };
  const legacyNew = {
    lessonId: 'lesson-2',
    targetWord: '衣服',
    input: '新句子',
    previousInput: '旧句子',
    lintIssues: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  };
  const mergedLegacy = mergeZaojuEntries([legacyOld], [legacyNew]);
  assert.equal(mergedLegacy.length, 1);
  assert.equal(mergedLegacy[0].input, '新句子');
});

test('textbook Pinyin mode matches Zhongwen Book 5 pedagogy', () => {
  const state = {
    prereqKnownChars: new Set(['我', '去']),
    prereqNeedsReviewChars: new Set(['买']),
    masteredLexemeIds: new Set(['w-chaoshi']),
  };

  const b14Known = { text: '我去', source: 'book1-4' };
  const b14Unassessed = { text: '今天天气', source: 'book1-4' };
  const b14Flagged = { text: '去买', source: 'book1-4' };
  const b5Mastered = { text: '超市', source: 'book5-new', lexemeId: 'w-chaoshi' };
  const b5New = { text: '漂亮', source: 'book5-new', lexemeId: 'w-piaoliang' };
  const b5Reading = { text: '兔子', source: 'book5-reading', lexemeId: 'w-tuzi' };
  const proper = { text: '普林斯顿', source: 'proper' };
  const punct = { text: '。', source: 'punct' };

  assert.equal(shouldShowPinyin('textbook', b14Known, state), false);
  assert.equal(shouldShowPinyin('textbook', b14Unassessed, state), false);
  assert.equal(shouldShowPinyin('textbook', b14Flagged, state), true);
  assert.equal(shouldShowPinyin('textbook', b5Mastered, state), false);
  assert.equal(shouldShowPinyin('textbook', b5New, state), true);
  assert.equal(shouldShowPinyin('textbook', b5Reading, state), true);
  assert.equal(shouldShowPinyin('textbook', proper, state), true);
  assert.equal(shouldShowPinyin('textbook', punct, state), false);
});

test('LESSON_ILLUSTRATIONS covers all 12 lessons and resolves to non-empty WebP files', () => {
  assert.equal(LESSON_ILLUSTRATIONS.length, 27);

  for (let n = 1; n <= 12; n += 1) {
    const lessonId = `lesson-${n}`;
    assert.ok(
      getLessonIllustrations(lessonId, 'main').length >= 1,
      `${lessonId} must have at least one main illustration`
    );
    assert.ok(
      getLessonIllustrations(lessonId, 'reading').length >= 1,
      `${lessonId} must have at least one reading illustration`
    );
    assert.deepEqual(getLessonIllustrations(lessonId, 'dialogue'), []);
    assert.deepEqual(getLessonIllustrations(lessonId, 'adult'), []);
  }

  for (const plate of LESSON_ILLUSTRATIONS) {
    assert.match(plate.src, /^\/illustrations\/.+\.webp$/);
    assert.ok(plate.width > 0 && plate.height > 0);
    assert.ok(plate.orientation === 'portrait' || plate.orientation === 'landscape');
    assert.ok(plate.captionZh && plate.captionEn && plate.alt);

    const fileUrl = new URL(`../public${plate.src}`, import.meta.url);
    assert.equal(existsSync(fileUrl), true, `Missing asset for ${plate.id}: ${plate.src}`);
    assert.ok(statSync(fileUrl).size > 0, `Empty asset for ${plate.id}: ${plate.src}`);
  }
});

test('dual-track FSRS: writing grading & previews never touch the recognition track', () => {
  const t0 = new Date('2026-12-01T08:00:00.000Z');
  const base = createInitialRecord('c-衣', t0);

  // Recognition review on Dec 1
  const recog = gradeRecord(base, Rating.Good, t0, 0.88).updated;
  assert.equal(recog.writingFsrsCard, undefined);
  assert.ok(recog.fsrsCard.stability > 0);

  const recogSnapshot = {
    fsrsCard: JSON.parse(JSON.stringify(recog.fsrsCard)),
    lapses: recog.lapses,
    lastReviewedAt: recog.lastReviewedAt,
    skillStage: recog.skillStage,
  };

  // previewWritingSchedules schedules from an empty writing card without mutating record
  const preview = previewWritingSchedules(recog, t0, 0.88);
  assert.ok(preview[Rating.Good].card);
  assert.equal(recog.writingFsrsCard, undefined);

  // Writing Good on Dec 2 creates writingFsrsCard only
  const t1 = new Date('2026-12-02T08:00:00.000Z');
  const goodWrite = gradeWritingRecord(recog, Rating.Good, t1, 0.88).updated;
  assert.ok(goodWrite.writingFsrsCard);
  assert.equal(goodWrite.writingLapses, 0);
  assert.equal(goodWrite.lastWrittenAt, t1.toISOString());
  assert.equal(goodWrite.updatedAt, t1.toISOString());
  assert.deepEqual(JSON.parse(JSON.stringify(goodWrite.fsrsCard)), recogSnapshot.fsrsCard);
  assert.equal(goodWrite.lapses, recogSnapshot.lapses);
  assert.equal(goodWrite.lastReviewedAt, recogSnapshot.lastReviewedAt);
  assert.equal(goodWrite.skillStage, recogSnapshot.skillStage);

  // Writing Again on Dec 3 increments only writingLapses
  const t2 = new Date('2026-12-03T08:00:00.000Z');
  const againWrite = gradeWritingRecord(goodWrite, Rating.Again, t2, 0.88).updated;
  assert.equal(againWrite.writingLapses, 1);
  assert.equal(againWrite.lastWrittenAt, t2.toISOString());
  assert.equal(againWrite.lapses, recogSnapshot.lapses);
  assert.deepEqual(JSON.parse(JSON.stringify(againWrite.fsrsCard)), recogSnapshot.fsrsCard);
  assert.equal(againWrite.lastReviewedAt, recogSnapshot.lastReviewedAt);
  assert.equal(againWrite.skillStage, recogSnapshot.skillStage);

  // previewWritingSchedules now runs from the persisted writing card
  const previewAgain = previewWritingSchedules(againWrite, t2, 0.88);
  assert.ok(previewAgain[Rating.Good].card);
  assert.ok(againWrite.writingFsrsCard.due instanceof Date);
  assert.notEqual(againWrite.writingFsrsCard.state, State.New);
});

test('buildWritingQueue respects sibling burying, isWritable filter, and recognition-first new ordering', () => {
  const now = new Date(2026, 11, 15, 9, 0, 0);
  const yesterday = new Date(2026, 11, 14, 9, 0, 0);
  const tomorrow = new Date(2026, 11, 16, 9, 0, 0);
  const earlier = new Date(2026, 11, 1, 9, 0, 0);
  const today08 = new Date(2026, 11, 15, 8, 0, 0);

  const makeWritingCard = (due, stability, state = State.Review, reps = 2) => {
    const card = createInitialRecord('tmp', earlier).fsrsCard;
    card.state = state;
    card.due = due;
    card.stability = stability;
    card.reps = reps;
    return card;
  };

  // Unseen new-writing item (recognition never studied)
  const unseen = createInitialRecord('w-unseen', earlier);

  // Recognized item: recognition studied earlier, writing not yet practiced
  const recognized = gradeRecord(
    createInitialRecord('w-recognized', earlier),
    Rating.Good,
    earlier,
    0.88
  ).updated;
  assert.ok(recognized.fsrsCard.reps > 0);
  assert.equal(recognized.writingFsrsCard, undefined);

  // Writing buried today (lastWrittenAt is today)
  const buried = {
    ...createInitialRecord('w-buried', earlier),
    writingFsrsCard: makeWritingCard(yesterday, 1.0),
    lastWrittenAt: today08.toISOString(),
  };

  // Due writing review with low stability (urgent)
  const dueUrgent = {
    ...recognized,
    lexemeId: 'w-due-urgent',
    writingFsrsCard: makeWritingCard(yesterday, 1.0),
    lastWrittenAt: earlier.toISOString(),
  };
  // Due writing review with higher stability (less urgent)
  const dueCalm = {
    ...recognized,
    lexemeId: 'w-due-calm',
    writingFsrsCard: makeWritingCard(yesterday, 5.0),
    lastWrittenAt: earlier.toISOString(),
  };
  // Future writing review: not due yet
  const future = {
    ...recognized,
    lexemeId: 'w-future',
    writingFsrsCard: makeWritingCard(tomorrow, 8.0),
    lastWrittenAt: earlier.toISOString(),
  };
  // Non-writable item (excluded by isWritable)
  const notWritable = createInitialRecord('w-readonly', earlier);

  const records = [unseen, recognized, buried, dueCalm, dueUrgent, future, notWritable];
  const config = { newPerDay: 5, maxReviewsPerDay: 10, desiredRetention: 0.88 };
  const queue = buildWritingQueue(records, config, now, (id) => id !== 'w-readonly');

  const ids = queue.queue.map((r) => r.lexemeId);
  assert.ok(!ids.includes('w-buried'), 'Bury sibling written today');
  assert.ok(!ids.includes('w-readonly'), 'Filter out non-writable items');
  assert.ok(!ids.includes('w-future'), 'Future writing reviews are not due');
  assert.equal(queue.totalDueRaw, 2);
  assert.equal(queue.reviewedTodayCount, 1);

  // Urgent due review (lower stability) comes before calmer one
  assert.equal(ids[0], 'w-due-urgent');
  assert.ok(ids.indexOf('w-due-urgent') < ids.indexOf('w-due-calm'));
  // Recognized-before-unseen for new writing items
  assert.ok(ids.indexOf('w-recognized') < ids.indexOf('w-unseen'));
  assert.equal(ids.length, 4);
});

test('buildUnifiedQueue interleaves 2 recognition : 1 writing without duplicating lexemeIds in a session', () => {
  const now = new Date(2026, 11, 15, 9, 0, 0);
  const yesterday = new Date(2026, 11, 14, 9, 0, 0);
  const tomorrow = new Date(2026, 11, 16, 9, 0, 0);
  const earlier = new Date(2026, 11, 1, 9, 0, 0);
  const today08 = new Date(2026, 11, 15, 8, 0, 0);

  const makeCard = (due, stability, state = State.Review, reps = 3) => {
    const card = createInitialRecord('tmp', earlier).fsrsCard;
    card.state = state;
    card.due = due;
    card.stability = stability;
    card.reps = reps;
    return card;
  };

  // Recognition-only due items: writing card exists but is not due until tomorrow
  const recOnly = [1, 2, 3, 4].map((n) => ({
    ...createInitialRecord(`rec-${n}`, earlier),
    fsrsCard: makeCard(yesterday, n),
    lastReviewedAt: earlier.toISOString(),
    writingFsrsCard: makeCard(tomorrow, 5),
    lastWrittenAt: earlier.toISOString(),
  }));

  // Writing-only due items: recognition reviewed today (buried), writing due yesterday
  const writeOnly = [1, 2, 3].map((n) => ({
    ...createInitialRecord(`write-${n}`, earlier),
    fsrsCard: makeCard(tomorrow, 5),
    lastReviewedAt: today08.toISOString(),
    writingFsrsCard: makeCard(yesterday, n),
    lastWrittenAt: earlier.toISOString(),
  }));

  const config = { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 };
  const unified = buildUnifiedQueue([...recOnly, ...writeOnly], config, now, () => true);

  assert.deepEqual(
    unified.items.map((it) => it.track),
    ['recognition', 'recognition', 'writing', 'recognition', 'recognition', 'writing', 'writing']
  );
  assert.equal(unified.items.length, 7);

  // Dual-track duplicate in same session appears only once (recognition wins the slot)
  const dual = {
    ...createInitialRecord('dual', earlier),
    fsrsCard: makeCard(yesterday, 0.5),
    lastReviewedAt: earlier.toISOString(),
    writingFsrsCard: makeCard(yesterday, 0.5),
    lastWrittenAt: earlier.toISOString(),
  };
  const recA = {
    ...createInitialRecord('rec-a', earlier),
    fsrsCard: makeCard(yesterday, 2),
    lastReviewedAt: earlier.toISOString(),
    writingFsrsCard: makeCard(tomorrow, 5),
    lastWrittenAt: earlier.toISOString(),
  };
  const writeA = {
    ...createInitialRecord('write-a', earlier),
    fsrsCard: makeCard(tomorrow, 5),
    lastReviewedAt: today08.toISOString(),
    writingFsrsCard: makeCard(yesterday, 1),
    lastWrittenAt: earlier.toISOString(),
  };

  const unifiedDup = buildUnifiedQueue([dual, recA, writeA], config, now, () => true);
  const ids = unifiedDup.items.map((it) => it.record.lexemeId);
  assert.equal(new Set(ids).size, ids.length, 'No duplicate lexemeId inside unified session');
  assert.equal(ids.filter((id) => id === 'dual').length, 1);
  assert.equal(unifiedDup.items.find((it) => it.record.lexemeId === 'dual').track, 'recognition');
  // Each track queue still independently contains the dual-track card
  assert.ok(unifiedDup.recognitionQueue.queue.some((r) => r.lexemeId === 'dual'));
  assert.ok(unifiedDup.writingQueue.queue.some((r) => r.lexemeId === 'dual'));
});

test('mergeStudyRecords merges recognition and writing FSRS tracks independently per device', () => {
  const base = createInitialRecord('c-服', new Date('2026-12-01T08:00:00.000Z'));
  const t2 = new Date('2026-12-02T10:00:00.000Z');
  const t3 = new Date('2026-12-03T10:00:00.000Z');
  const t4 = new Date('2026-12-04T10:00:00.000Z');

  // Device A updates the recognition track on Dec 2
  const deviceA = {
    ...gradeRecord(base, Rating.Good, t2, 0.88).updated,
    tapCount: 3,
  };
  // Device B updates the writing track on Dec 3 (its recognition card is still untouched)
  const deviceB = {
    ...gradeWritingRecord(base, Rating.Good, t3, 0.88).updated,
    tapCount: 1,
  };
  assert.equal(deviceA.writingFsrsCard, undefined);
  assert.equal(deviceB.lastReviewedAt, undefined);

  for (const [local, remote] of [
    [[deviceA], [deviceB]],
    [[deviceB], [deviceA]],
  ]) {
    const merged = mergeStudyRecords(local, remote);
    assert.equal(merged.length, 1);
    const m = merged[0];
    // Recognition track came from Device A
    assert.equal(m.skillStage, deviceA.skillStage);
    assert.equal(m.lapses, deviceA.lapses);
    assert.equal(m.lastReviewedAt, t2.toISOString());
    assert.ok(m.fsrsCard.stability > 0);
    assert.equal(m.fsrsCard.stability, deviceA.fsrsCard.stability);
    // Writing track came from Device B
    assert.ok(m.writingFsrsCard, 'Writing track preserved after merge');
    assert.equal(m.writingFsrsCard.stability, deviceB.writingFsrsCard.stability);
    assert.equal(m.lastWrittenAt, t3.toISOString());
    assert.equal(m.writingLapses, 0);
    // Shared fields
    assert.equal(m.tapCount, 3);
    assert.equal(m.updatedAt, t3.toISOString());
  }

  // Device C later updates only recognition (Dec 4); Device B's older writing track survives
  const deviceC = {
    ...gradeRecord(deviceA, Rating.Again, t4, 0.88).updated,
    tapCount: 5,
  };
  const mergedCB = mergeStudyRecords([deviceC], [deviceB]);
  assert.equal(mergedCB.length, 1);
  assert.equal(mergedCB[0].lapses, deviceC.lapses);
  assert.equal(mergedCB[0].lastReviewedAt, t4.toISOString());
  assert.equal(mergedCB[0].skillStage, deviceC.skillStage);
  assert.ok(mergedCB[0].writingFsrsCard);
  assert.equal(mergedCB[0].writingFsrsCard.stability, deviceB.writingFsrsCard.stability);
  assert.equal(mergedCB[0].lastWrittenAt, t3.toISOString());
  assert.equal(mergedCB[0].tapCount, 5);
  assert.equal(mergedCB[0].updatedAt, t4.toISOString());
});

test('4B: Review quizzes add 改病句 and 短文填空 with valid canonical answers', () => {
  for (const quiz of REVIEW_QUIZZES) {
    for (const q of quiz.questions) {
      assert.equal(
        isAnswerCorrect(q, q.answer),
        true,
        `${quiz.id}/${q.id} canonical answer must grade correct`
      );
    }
  }

  for (const id of ['review-3', 'review-4', 'final-review']) {
    const quiz = REVIEW_QUIZZES.find((x) => x.id === id);
    assert.ok(quiz, `${id} should exist`);
    const corrections = quiz.questions.filter((q) => q.skill === 'Error Correction · 改病句');
    assert.ok(
      corrections.length >= 1 && corrections.length <= 3,
      `${id} needs 1–3 改病句 fill-blank items`
    );
    for (const q of corrections) {
      assert.equal(q.kind, 'fill-blank');
      assert.match(q.prompt, /修改病句/);
      assert.ok(q.detail && q.detail.length > 0, `${q.id} must show the flawed sentence`);
      assert.ok(q.hint === undefined || typeof q.hint === 'string');
      assert.ok(q.explanation && q.explanation.length > 0);
      assert.deepEqual(q.acceptedAnswers, [q.answer]);
      assert.equal(isAnswerCorrect(q, q.answer), true);
    }
  }
  for (const id of ['review-1', 'review-2']) {
    const quiz = REVIEW_QUIZZES.find((x) => x.id === id);
    assert.equal(
      quiz.questions.filter((q) => q.skill === 'Error Correction · 改病句').length,
      0,
      `${id} should not synthesize 改病句 items`
    );
  }

  const finalReview = REVIEW_QUIZZES.find((x) => x.id === 'final-review');
  const cloze = finalReview.questions.filter((q) => q.skill === 'Cloze Passage · 短文填空');
  assert.ok(cloze.length >= 1 && cloze.length <= 4, 'final-review needs 1–4 短文填空 items');
  for (const q of cloze) {
    assert.equal(q.kind, 'mcq');
    assert.ok(q.passageTitle && q.passageText);
    assert.match(q.passageText, /（\d+）____/, 'passageText should render numbered blanks');
    assert.ok(q.options.length >= 3, '短文填空 should offer at least 3 choices');
    assert.ok(q.options.includes(q.answer));
    assert.ok(q.explanation && q.explanation.length > 0);
    assert.equal(isAnswerCorrect(q, q.answer), true);
  }
  const baseChoicesById = new Map(cloze.map((q) => [q.id, [...q.options].sort()]));
  for (let v = 0; v < QUIZ_VARIANT_COUNT; v++) {
    const variantQuiz = v === 0 ? finalReview : getQuizVariant('final-review', v);
    const variantCloze = variantQuiz.questions.filter(
      (q) => q.skill === 'Cloze Passage · 短文填空'
    );
    assert.equal(variantCloze.length, cloze.length, `final-review v${v} cloze count`);
    assert.ok(
      variantCloze.some((q) => q.options.indexOf(q.answer) !== 0),
      `final-review v${v} 短文填空 options should be shuffled so answers are not all at index 0`
    );
    for (const q of variantCloze) {
      assert.deepEqual([...q.options].sort(), baseChoicesById.get(q.id));
      assert.equal(isAnswerCorrect(q, q.answer), true);
    }
  }
  for (const quiz of REVIEW_QUIZZES.filter((x) => x.id !== 'final-review')) {
    assert.equal(
      quiz.questions.filter((q) => q.skill === 'Cloze Passage · 短文填空').length,
      0,
      `${quiz.id} has no clozePassage source`
    );
  }
});

test('4B: curated concrete cues are exact-match only and never heuristically filled', () => {
  assert.ok(CURATED_CONCRETE_CUES.length >= 30, 'expected a rich concrete cue library');
  for (const cue of CURATED_CONCRETE_CUES) {
    assert.equal(cue.concreteness, 'concrete');
    assert.ok(cue.glyph && cue.glyph.trim().length > 0, `${cue.word} glyph must be non-empty`);
    const lookedUp = getCuratedConcreteCue(cue.word);
    assert.ok(lookedUp, `${cue.word} must resolve by exact match`);
    assert.equal(lookedUp.glyph, cue.glyph);
    assert.equal(lookedUp.category, cue.category);
  }
  for (const unknownWord of ['不是词', '爱', '学习', '你好世界']) {
    if (!CURATED_CONCRETE_CUES.some((c) => c.word === unknownWord)) {
      assert.equal(
        getCuratedConcreteCue(unknownWord),
        undefined,
        `${unknownWord} must not resolve through heuristics`
      );
    }
  }
  // A word that only receives a glyph via the heuristic getWordVisualCue must not leak in.
  const heuristicOnly = ['学习', '朋友', '老师', '学生'].find(
    (w) => getWordVisualCue(w).glyph && !CURATED_CONCRETE_CUES.some((c) => c.word === w)
  );
  if (heuristicOnly) {
    assert.equal(getCuratedConcreteCue(heuristicOnly), undefined);
  }
});

test('4B: HSK mocks use curated picture-match, Chinese word recognition, masked cloze & error-fix', () => {
  const isHanziOnly = (s) => /^[\u3400-\u4dbf\u4e00-\u9fff]+$/.test(s);

  for (const exam of HSK_MOCK_EXAMS) {
    const full = exam.id === 'hsk-book5-full';
    const perSection = full ? 12 : 8;
    const pictureTarget = full ? 3 : 2;
    const part1Count = full ? 5 : 3;

    for (let v = 0; v < QUIZ_VARIANT_COUNT; v++) {
      const quiz = v === 0 ? exam : getQuizVariant(exam.id, v);
      assert.ok(quiz, `${exam.id} variant ${v} should exist`);

      const sections = { listening: 0, reading: 0, writing: 0 };
      for (const q of quiz.questions) sections[q.hskSection] += 1;
      assert.deepEqual(
        sections,
        { listening: perSection, reading: perSection, writing: perSection },
        `${quiz.id} v${v} section balance`
      );

      const listening = quiz.questions.filter((q) => q.hskSection === 'listening');
      for (const q of listening) {
        assert.equal(q.maxAudioPlays, 2, `${quiz.id}/${q.id} must cap audio at 2 plays`);
        assert.ok(q.audioText && q.audioText.trim().length > 0, `${quiz.id}/${q.id} needs audioText`);
        assert.equal(q.visualCueWord, undefined, `${quiz.id}/${q.id} must not leak visualCueWord`);
      }

      // Part 1a — unlabeled Picture-Match tiles come first
      const pictureItems = listening.filter((q) => q.optionVisuals);
      assert.equal(pictureItems.length, pictureTarget, `${quiz.id} v${v} picture-match count`);
      assert.deepEqual(
        listening.slice(0, pictureTarget),
        pictureItems,
        `${quiz.id} v${v} picture-match must lead the listening section`
      );
      for (const q of pictureItems) {
        assert.equal(q.skill, 'Listening · 听词选图');
        assert.equal(q.prompt, '听力第一部分 — Listen to the word and choose the matching picture.');
        assert.equal(q.hskPart, '听力第一部分 · 听词选图');
        assert.equal(q.options.length, 4);
        assert.equal(new Set(q.options).size, 4);
        assert.ok(q.options.includes(q.answer));
        assert.equal(q.audioText, q.answer);
        assert.equal(q.visualCueWord, undefined);
        assert.ok(isHanziOnly(q.answer), `${q.id} answer must be a Chinese word`);
        assert.ok(getCuratedConcreteCue(q.answer), `${q.answer} needs a curated concrete cue`);

        const glyphs = new Set();
        for (const opt of q.options) {
          assert.ok(isHanziOnly(opt), `${q.id} option must be Hanzi-only, got ${opt}`);
          const visual = q.optionVisuals[opt];
          assert.ok(visual && visual.glyph && visual.category, `${q.id} missing visual for ${opt}`);
          const cue = getCuratedConcreteCue(opt);
          assert.ok(cue, `${q.id} option ${opt} must be curated concrete`);
          assert.equal(visual.glyph, cue.glyph, `${q.id} glyph must match curated cue`);
          assert.equal(visual.category, cue.category);
          glyphs.add(visual.glyph);
        }
        assert.equal(glyphs.size, 4, `${q.id} needs 4 distinct glyphs`);
        assert.equal(Object.keys(q.optionVisuals).length, 4);
        assert.equal(q.answer, q.options.find((o) => o === q.audioText));
      }

      // Part 1b — Chinese Word Recognition (no English-definition MCQ)
      const part1 = listening.filter((q) => q.hskPart?.startsWith('听力第一部分'));
      assert.equal(part1.length, part1Count, `${quiz.id} v${v} Part 1 count`);
      const recognition = part1.filter((q) => !q.optionVisuals);
      assert.equal(recognition.length, part1Count - pictureTarget);
      for (const q of recognition) {
        assert.equal(q.skill, 'Listening · 听音辨词');
        assert.equal(q.prompt, '听力第一部分 — Listen and choose the word you hear.');
        assert.equal(q.hskPart, '听力第一部分 · 听音辨词');
        assert.equal(q.options.length, 4);
        assert.equal(new Set(q.options).size, 4);
        assert.ok(q.options.every(isHanziOnly), `${q.id} options must be Chinese words only`);
        assert.ok(q.options.includes(q.answer));
        assert.equal(q.audioText, q.answer);
        assert.ok(isHanziOnly(q.answer));
        assert.equal(q.optionVisuals, undefined);
        assert.equal(q.visualCueWord, undefined);
      }

      // Part 3 — 2 real 2-turn dialogue exchanges + single-sentence comprehension
      const dialogues = listening.filter((q) => q.skill === 'Listening · 短对话理解');
      assert.equal(dialogues.length, 2, `${quiz.id} v${v} needs 2 short dialogue items`);
      for (const q of dialogues) {
        assert.ok(q.hskPart.includes('短对话理解'));
        const text = (q.audioText ?? '').trim();
        assert.ok(text.length > 0, `${q.id} dialogue needs audioText`);
        assert.ok(/\s/.test(text), `${q.id} dialogue should combine two turns`);
        const sentenceEnds = (text.match(/[。！？!?]/g) ?? []).length;
        assert.ok(sentenceEnds >= 2, `${q.id} dialogue should contain at least two sentences`);
        assert.equal(q.options.length, 4);
        assert.ok(q.options.includes(q.answer));
      }

      // Reading Part 2 — cloze detail is masked Chinese only; translation stays in explanation
      const clozeItems = quiz.questions.filter(
        (q) => q.hskSection === 'reading' && q.hskPart === '阅读第二部分 · 选词填空'
      );
      assert.equal(clozeItems.length, full ? 3 : 2, `${quiz.id} v${v} cloze count`);
      for (const q of clozeItems) {
        assert.ok(q.detail && q.detail.includes('____'), `${q.id} detail should mask the blank`);
        assert.equal(
          /[A-Za-z]/.test(q.detail),
          false,
          `${q.id} cloze detail must not include English: ${q.detail}`
        );
        assert.match(q.explanation, /[A-Za-z]{3,}/, `${q.id} explanation should keep translation`);
        assert.equal(q.options.length, 4);
        assert.ok(q.options.includes(q.answer));
      }

      // Reading Part 3 — exactly 1 error-fix item
      const errorFix = quiz.questions.filter(
        (q) => q.hskSection === 'reading' && q.hskPart === '阅读第三部分 · 改病句/改错别字'
      );
      assert.equal(errorFix.length, 1, `${quiz.id} v${v} needs 1 Reading Part 3 error-fix item`);
    }
  }
});

test('4C: prereq context returns compounds and contrasting polyphone readings', () => {
  const ai = getPrereqContext('爱');
  assert.equal(ai.isPolyphone, false);
  assert.ok(Array.isArray(ai.compounds) && ai.compounds.length >= 1);
  assert.ok(ai.compounds.length <= 3, 'compounds capped at 3');
  assert.equal(new Set(ai.compounds).size, ai.compounds.length);
  assert.ok(ai.compounds.every((c) => c.includes('爱')), 'compounds must contain the char');
  assert.ok(ai.compounds.includes('爱好'));

  const xing = getPrereqContext('行');
  assert.equal(xing.isPolyphone, true);
  assert.ok(xing.polyphoneReadings && xing.polyphoneReadings.length >= 2);
  const pinyins = new Set(xing.polyphoneReadings.map((r) => r.pinyin));
  assert.ok(pinyins.size >= 2, '行 should expose contrasting readings');
  assert.ok(xing.polyphoneReadings.every((r) => r.sample && r.sample.includes('行')));
  const samples = new Set(xing.polyphoneReadings.map((r) => r.sample));
  assert.ok(samples.size >= 2, 'polyphone readings should show contrasting compounds');
  assert.ok(xing.compounds.length >= 2 && xing.compounds.length <= 3);
  assert.equal(new Set(xing.compounds).size, xing.compounds.length);

  const empty = getPrereqContext('');
  assert.deepEqual(empty.compounds, []);
  assert.equal(empty.isPolyphone, false);
});

test('4C: 3-minute placement test builds 28 deterministic items, scores & recommends updates', () => {
  const items = buildPlacementTest();
  assert.equal(items.length, 28);
  for (const book of [1, 2, 3, 4]) {
    assert.equal(
      items.filter((it) => it.book === book).length,
      7,
      `book ${book} should contribute 7 placement items`
    );
  }
  assert.equal(new Set(items.map((it) => it.char)).size, 28, 'placement chars must be unique');

  for (const it of items) {
    assert.ok(it.char && it.pinyin && it.gloss);
    assert.ok([1, 2, 3, 4].includes(it.book));
    assert.ok(Number.isInteger(it.lesson) && it.lesson >= 1);
    assert.ok(Array.isArray(it.contextWords));
    assert.equal(it.options.length, 4, `${it.char} needs 4 options`);
    assert.equal(new Set(it.options).size, 4, `${it.char} options must be unique`);
    assert.ok(it.options.includes(it.answer), `${it.char} options must include the answer`);
    assert.equal(it.answer, `${it.pinyin} — ${it.gloss}`);
    const [answerPinyin, answerGloss] = it.answer.split(' — ');
    for (const opt of it.options.filter((o) => o !== it.answer)) {
      const [pinyin, gloss] = opt.split(' — ');
      assert.ok(pinyin && gloss, `${it.char} option should be formatted pinyin — gloss`);
      assert.notEqual(pinyin, answerPinyin, `${it.char} distractor pinyin must differ`);
      assert.notEqual(gloss, answerGloss, `${it.char} distractor gloss must differ`);
    }
  }

  // Deterministic return for the same seed
  assert.deepEqual(buildPlacementTest(), buildPlacementTest());
  assert.deepEqual(buildPlacementTest(42), buildPlacementTest(42));

  // Lessons spread early → late within each book
  for (const book of [1, 2, 3, 4]) {
    const lessons = items
      .filter((it) => it.book === book)
      .map((it) => it.lesson)
      .sort((a, b) => a - b);
    assert.ok(
      lessons[0] < lessons[lessons.length - 1],
      `book ${book} placement should spread across early/mid/late lessons`
    );
  }

  // Score: Books 1 & 3 perfect; Book 2 6/7 (86% → recommended); Book 4 5/7 (71% → not)
  const answers = {};
  const wrongChars = [];
  let book2Wrong = 0;
  let book4Wrong = 0;
  for (const it of items) {
    const wrong = it.options.find((o) => o !== it.answer);
    if (it.book === 1 || it.book === 3) {
      answers[it.char] = it.answer;
    } else if (it.book === 2 && book2Wrong === 0) {
      answers[it.char] = wrong;
      book2Wrong += 1;
      wrongChars.push(it.char);
    } else if (it.book === 4 && book4Wrong < 2) {
      answers[it.char] = wrong;
      book4Wrong += 1;
      wrongChars.push(it.char);
    } else {
      answers[it.char] = it.answer;
    }
  }

  const result = scorePlacementTest(items, answers);
  assert.equal(result.totalItems, 28);
  assert.equal(result.totalCorrect, 7 + 6 + 7 + 5);
  assert.deepEqual(result.missedChars, wrongChars);
  const byBook = Object.fromEntries(result.books.map((b) => [b.book, b]));
  assert.equal(byBook[1].correct, 7);
  assert.equal(byBook[1].pct, 100);
  assert.equal(byBook[1].recommendedKnown, true);
  assert.equal(byBook[2].correct, 6);
  assert.equal(byBook[2].total, 7);
  assert.equal(byBook[2].pct, 86);
  assert.equal(byBook[2].recommendedKnown, true);
  assert.equal(byBook[3].correct, 7);
  assert.equal(byBook[3].recommendedKnown, true);
  assert.equal(byBook[4].correct, 5);
  assert.equal(byBook[4].pct, 71);
  assert.equal(byBook[4].recommendedKnown, false);
  assert.deepEqual(result.recommendedKnownBooks, [1, 2, 3]);

  // Array-form answers produce the same result
  const asArray = items.map((it) => answers[it.char]);
  assert.deepEqual(scorePlacementTest(items, asArray), result);

  // Blank test: nothing recommended, all chars missed
  const blank = scorePlacementTest(items, {});
  assert.equal(blank.totalCorrect, 0);
  assert.deepEqual(blank.recommendedKnownBooks, []);
  assert.equal(blank.missedChars.length, 28);

  // Build updates: selected known books minus missed → known; missed → review
  const updates = buildPlacementUpdates(result.recommendedKnownBooks, result.missedChars);
  assert.deepEqual(updates.reviewChars, wrongChars);
  assert.equal(new Set(updates.knownChars).size, updates.knownChars.length);
  const missedInKnownBooks = wrongChars.filter((ch) => {
    const entry = UNIQUE_PREREQ_CATALOG.find((c) => c.char === ch);
    return entry && [1, 2, 3].includes(entry.book);
  });
  const expectedKnown =
    UNIQUE_PREREQ_CATALOG.filter((c) => [1, 2, 3].includes(c.book)).length - missedInKnownBooks.length;
  assert.equal(updates.knownChars.length, expectedKnown);
  for (const ch of updates.knownChars) {
    const entry = UNIQUE_PREREQ_CATALOG.find((c) => c.char === ch);
    assert.ok(entry, `${ch} should exist in the catalog`);
    assert.ok([1, 2, 3].includes(entry.book), `${ch} must come from a selected known book`);
    assert.ok(!wrongChars.includes(ch), `${ch} was missed and cannot be marked known`);
  }
  assert.equal(wrongChars.some((ch) => updates.knownChars.includes(ch)), false);
});

test('Z1-Z5 bridge: BOOK1_TO_4_LESSONS covers all 48 lessons with key sentences', () => {
  assert.equal(BOOK1_TO_4_LESSONS.length, 48);
  const seen = new Set();
  for (const meta of BOOK1_TO_4_LESSONS) {
    assert.ok([1, 2, 3, 4].includes(meta.book));
    assert.ok(meta.lesson >= 1 && meta.lesson <= 12);
    const key = `${meta.book}-${meta.lesson}`;
    assert.ok(!seen.has(key), `Duplicate lesson metadata key ${key}`);
    seen.add(key);
    assert.ok(meta.title && meta.title.trim().length > 0, `${key} needs title`);
    assert.ok(meta.titleEn && meta.titleEn.trim().length > 0, `${key} needs titleEn`);
    assert.equal(getBook1To4Lesson(meta.book, meta.lesson)?.title, meta.title);
    if (meta.book >= 2 || meta.lesson >= 7) {
      assert.ok(
        meta.keySentence && meta.keySentence.trim().length > 0,
        `${key} needs keySentence`
      );
    }
  }
});

test('Z1-Z5 bridge: BOOK1_TO_4_GLOSSARY and prereqContext give 100% compound coverage', () => {
  assert.ok(BOOK1_TO_4_GLOSSARY.length >= 243);
  for (const entry of BOOK1_TO_4_GLOSSARY) {
    assert.ok([1, 2, 3, 4].includes(entry.book), `${entry.word} invalid book`);
    assert.ok(entry.lesson >= 1 && entry.lesson <= 12, `${entry.word} invalid lesson`);
    assert.ok(/^[\u3400-\u4dbf\u4e00-\u9fff]{2,5}$/.test(entry.word), `${entry.word} Hanzi only`);
  }

  const uniquePrereqChars = [...new Set(PREREQS_BOOKS_1_TO_4.map((p) => p.char))];
  assert.equal(uniquePrereqChars.length, 590);
  const missing = uniquePrereqChars.filter((ch) => getPrereqContext(ch).compounds.length === 0);
  assert.deepEqual(missing, [], `Expected 0 zero-compound prereqs, found: ${missing.join('')}`);
});

test('Z1-Z5 bridge: all 12 lesson bridges and 24 grammar bridges resolve cleanly', () => {
  for (const lesson of ALL_LESSONS) {
    const bridge = LESSON_CURRICULUM_BRIDGES[lesson.id];
    assert.ok(bridge, `${lesson.id} missing curriculum bridge`);
    assert.ok(bridge.predecessors.length >= 2, `${lesson.id} needs >= 2 predecessors`);
    const stats = getLessonBridgeStats(lesson.id, new Map());
    assert.equal(stats.predecessors.length, bridge.predecessors.length);
    for (const pred of stats.predecessors) {
      assert.ok(pred.lessonMeta, `${lesson.id} predecessor B${pred.book}L${pred.lesson} missing meta`);
    }
    assert.ok(stats.b14SharePct >= 70 && stats.b14SharePct <= 95, `${lesson.id} sharePct out of range`);
  }

  const allGrammar = ALL_LESSONS.flatMap((l) => l.grammar);
  assert.equal(allGrammar.length, 24);
  for (const g of allGrammar) {
    const gb = getGrammarBridge(g.id);
    assert.ok(gb, `Grammar ${g.id} missing Z1-Z4 bridge`);
    assert.ok(gb.lessonMeta, `Grammar ${g.id} bridge missing lessonMeta`);
    assert.ok(gb.keySentence.length > 0 && gb.keySentenceEn.length > 0 && gb.bridgeNote.length > 0);
  }
});

test('Z1-Z5 bridge: component genealogy traces >= 80 main Book 5 hanzi back to Books 1-4', () => {
  const mainHanzi = ALL_LESSONS.flatMap((l) => l.hanzi);
  const withOrigin = mainHanzi.filter((h) => getHanziComponentOrigins(h).some((c) => Boolean(c.origin)));
  assert.ok(withOrigin.length >= 80, `Expected >= 80 main hanzi with B1-4 origins, got ${withOrigin.length}`);

  const findOrigins = (ch) => {
    const item = mainHanzi.find((h) => h.char === ch);
    assert.ok(item, `Missing main hanzi ${ch}`);
    return new Map(
      getHanziComponentOrigins(item)
        .filter((c) => c.origin)
        .map((c) => [c.origin.char, `${c.origin.book}-${c.origin.lesson}`])
    );
  };

  const xian = findOrigins('鲜');
  assert.equal(xian.get('鱼'), '1-6');
  assert.equal(xian.get('羊'), '1-6');

  const chao = findOrigins('炒');
  assert.equal(chao.get('火'), '1-3');
  assert.equal(chao.get('少'), '1-2');

  const liang = findOrigins('辆');
  assert.equal(liang.get('车'), '1-8');
  assert.equal(liang.get('两'), '2-7');

  const nin = findOrigins('您');
  assert.equal(nin.get('你'), '1-8');
  assert.equal(nin.get('心'), '2-3');
});

test('Z1-Z5 bridge: polyphone evolution identifies 14 rooted polyphones and 5 Z5 upgrades', () => {
  const rooted = BOOK5_POLYPHONES.filter((p) => getPolyphoneEvolution(p.char) !== null);
  assert.equal(rooted.length, 14);
  for (const ch of ['空', '数', '得', '着', '为']) {
    const evo = getPolyphoneEvolution(ch);
    assert.ok(evo, `${ch} should have polyphone evolution`);
    assert.ok(evo.priorEntries.length >= 1);
    assert.ok(evo.newInBook5Readings.length >= 1, `${ch} should introduce a new Book 5 reading`);
  }
  assert.equal(getPolyphoneEvolution('行'), null);
});

test('Z1-Z5 bridge: token provenance and textbook Pinyin guard catch mis-tagged tokens', () => {
  const visL2 = buildTextbookVisibilityState(new Set(), new Set(), new Set(), 2);
  const visL3 = buildTextbookVisibilityState(new Set(), new Set(), new Set(), 3);
  const visL12 = buildTextbookVisibilityState(new Set(), new Set(), new Set(), 12);

  // Genuine B1-4 unassessed -> book1-4, Pinyin hidden
  const genuine = { text: '今天天气', source: 'book1-4' };
  assert.equal(getTokenProvenance(genuine, 2).kind, 'book1-4');
  assert.equal(shouldShowPinyin('textbook', genuine, visL2), false);

  // Upcoming Book 5 生字 mis-tagged as book1-4 -> book5-upcoming, Pinyin shown
  const zuoke = { text: '做客', source: 'book1-4' };
  assert.equal(getTokenProvenance(zuoke, 2).kind, 'book5-upcoming');
  assert.equal(shouldShowPinyin('textbook', zuoke, visL2), true);

  const danshi = { text: '但是', source: 'book1-4' };
  assert.equal(getTokenProvenance(danshi, 3).kind, 'book5-upcoming');
  assert.equal(shouldShowPinyin('textbook', danshi, visL3), true);

  // Untaught extension chars mis-tagged as book1-4 -> extension, Pinyin shown
  for (const text of ['孤舟', '遨游', '先生']) {
    const ext = { text, source: 'book1-4' };
    assert.equal(getTokenProvenance(ext, 3).kind, 'extension', `${text} should be extension`);
    assert.equal(shouldShowPinyin('textbook', ext, visL3), true, `${text} should show Pinyin`);
  }

  // Earlier Book 5 recycled word -> book5-earlier
  const kaishi = { text: '开始', source: 'book1-4' };
  assert.equal(getTokenProvenance(kaishi, 12).kind, 'book5-earlier');
  assert.equal(shouldShowPinyin('textbook', kaishi, visL12), false);
});

test('Z1-Z5 bridge: /diagnostic?lesson=N route parses and round-trips cleanly', () => {
  const parsed = parseAppRoute('/diagnostic', '?lesson=9');
  assert.deepEqual(parsed, { tab: 'diagnostic', bookId: 'b5', lessonId: 'lesson-9' });
  assert.equal(buildAppPath(parsed), '/diagnostic?lesson=9');

  const plain = parseAppRoute('/diagnostic', '');
  assert.deepEqual(plain, { tab: 'diagnostic', bookId: 'b5' });
  assert.equal(buildAppPath(plain), '/diagnostic');
});

test('Books 1-4 quiz bank: exact counts for 48 lesson quizzes, 16 reviews & 4 mastery tests', () => {
  assert.equal(BOOKS1TO4_LESSON_QUIZZES.length, 48);
  assert.equal(BOOKS1TO4_UNIT_REVIEWS.length, 16);
  assert.equal(BOOKS1TO4_BOOK_TESTS.length, 4);
  assert.equal(ALL_BOOKS1TO4_QUIZZES.length, 68);
  assert.equal(BOOKS1TO4_QUIZ_BY_ID.size, 68);

  for (const book of [1, 2, 3, 4]) {
    assert.equal(BOOKS1TO4_LESSON_QUIZZES.filter((q) => q.bookNumber === book).length, 12);
    assert.equal(BOOKS1TO4_UNIT_REVIEWS.filter((q) => q.bookNumber === book).length, 4);
    assert.equal(BOOKS1TO4_BOOK_TESTS.filter((q) => q.bookNumber === book).length, 1);
  }
});

test('Books 1-4 quiz bank: all 68 quizzes x 3 variants are valid, leak-free & score 100%', () => {
  const stripPunct = (s) =>
    [...s].filter((ch) => !/[\s，。！？、；：,.!?]/.test(ch)).sort().join('');
  const hanziDataExists = (ch) =>
    existsSync(
      new URL(`../public/hanzi-data/u${ch.codePointAt(0).toString(16)}.json`, import.meta.url)
    );

  for (const baseQuiz of ALL_BOOKS1TO4_QUIZZES) {
    for (let v = 0; v < QUIZ_VARIANT_COUNT; v++) {
      const quiz = v === 0 ? baseQuiz : getBook1To4QuizVariant(baseQuiz.id, v);
      assert.ok(quiz, `${baseQuiz.id} variant ${v} must exist`);
      const qIds = new Set(quiz.questions.map((q) => q.id));
      assert.equal(qIds.size, quiz.questions.length, `${quiz.id} v${v} duplicate question IDs`);

      for (const q of quiz.questions) {
        assert.ok(q.skill && q.prompt && q.explanation && q.answer, `${quiz.id} v${v} / ${q.id} missing fields`);
        assert.equal(q.visualCueWord, undefined, `${quiz.id} v${v} / ${q.id} must not leak visualCueWord`);

        if (q.kind === 'mcq') {
          const opts = q.options ?? [];
          assert.ok(opts.length >= 4, `${quiz.id} v${v} / ${q.id} needs >= 4 options`);
          assert.equal(new Set(opts).size, opts.length, `${quiz.id} v${v} / ${q.id} options must be unique`);
          assert.ok(opts.includes(q.answer), `${quiz.id} v${v} / ${q.id} answer must be in options`);
        } else if (q.kind === 'matching') {
          const pairs = q.pairs ?? [];
          assert.equal(pairs.length, 4, `${quiz.id} v${v} / ${q.id} needs 4 pairs`);
          assert.equal(new Set(pairs.map((p) => p.id)).size, 4, `${quiz.id} v${v} / ${q.id} pair IDs unique`);
          assert.equal(new Set(pairs.map((p) => p.left)).size, 4, `${quiz.id} v${v} / ${q.id} left unique`);
          assert.equal(new Set(pairs.map((p) => p.right)).size, 4, `${quiz.id} v${v} / ${q.id} right unique`);
          assert.equal(isAnswerCorrect(q, serializeMatchingAnswer(pairs)), true);
          const shifted = Object.fromEntries(pairs.map((p, i) => [p.id, pairs[(i + 1) % 4].right]));
          assert.equal(isAnswerCorrect(q, serializeMatchingAnswer(shifted)), false);
        } else if (q.kind === 'scramble') {
          const chunks = q.chunks ?? [];
          assert.ok(chunks.length >= 2, `${quiz.id} v${v} / ${q.id} needs >= 2 chunks`);
          assert.equal(
            stripPunct(chunks.join('')),
            stripPunct(q.answer),
            `${quiz.id} v${v} / ${q.id} chunks mismatch answer`
          );
        } else if (q.kind === 'pinyin-to-hanzi') {
          assert.ok(/\p{Script=Han}/u.test(q.answer));
          assert.ok(!q.acceptedPinyin || q.acceptedPinyin.length === 0);
          assert.equal(isAnswerCorrect(q, 'pinyin'), false);
        } else if (q.kind === 'stroke') {
          const target = q.strokeTarget ?? q.answer;
          assert.equal(isAnswerCorrect(q, '__stroke_failed__'), false);
          for (const ch of extractHanziChars(target)) {
            assert.ok(hanziDataExists(ch), `${quiz.id} v${v} / ${q.id} missing stroke JSON for ${ch}`);
          }
        } else if (q.kind === 'true-false') {
          assert.ok(q.answer === 'true' || q.answer === 'false');
        }
        assert.equal(isAnswerCorrect(q, q.answer), true, `${quiz.id} v${v} / ${q.id} canonical answer failed`);
      }

      const perfect = computeQuizResult(
        quiz.questions,
        Object.fromEntries(quiz.questions.map((q) => [q.id, q.answer]))
      );
      assert.equal(perfect.scorePct, 100, `${quiz.id} v${v} canonical score must be 100%`);
    }
  }
});

test('Books 1-4 Mastery Tests have 6/8/6 balance, 20-min timer & authentic exercises', () => {
  for (const testQuiz of BOOKS1TO4_BOOK_TESTS) {
    assert.equal(testQuiz.questions.length, 20);
    assert.equal(testQuiz.timeLimitSec, 1200);
    const sections = { listening: 0, reading: 0, writing: 0 };
    for (const q of testQuiz.questions) {
      assert.ok(q.hskSection);
      sections[q.hskSection] += 1;
      if (q.hskSection === 'listening') assert.equal(q.maxAudioPlays, 2);
    }
    assert.deepEqual(sections, { listening: 6, reading: 8, writing: 6 });
  }

  const b3Final = BOOKS1TO4_QUIZ_BY_ID.get('b3-final-test');
  assert.ok(b3Final.questions.some((q) => q.kind === 'true-false'));
  const b4Final = BOOKS1TO4_QUIZ_BY_ID.get('b4-final-test');
  assert.ok(b4Final.questions.some((q) => q.skill.includes('改错别字')));
  assert.ok(b4Final.questions.some((q) => q.kind === 'scramble'));
});

test('Router round-trips Book 1-4 quiz IDs cleanly', () => {
  const parsed = parseAppRoute('/b5/quiz/b2-lesson-5', '');
  assert.deepEqual(parsed, { tab: 'quiz', bookId: 'b5', quizId: 'b2-lesson-5' });
  assert.equal(buildAppPath(parsed), '/b5/quiz/b2-lesson-5');

  const testRoute = parseAppRoute('/b5/quiz/b4-final-test', '');
  assert.deepEqual(testRoute, { tab: 'quiz', bookId: 'b5', quizId: 'b4-final-test' });
  assert.equal(buildAppPath(testRoute), '/b5/quiz/b4-final-test');
});

test('ZHONGWEN_BOOK_VOLUMES catalog covers Books 1-5 with unique accents and valid mastery IDs', () => {
  assert.equal(ZHONGWEN_BOOK_VOLUMES.length, 5);
  assert.deepEqual(
    ZHONGWEN_BOOK_VOLUMES.map((v) => v.book),
    [1, 2, 3, 4, 5]
  );

  const accents = new Set(ZHONGWEN_BOOK_VOLUMES.map((v) => v.accentVar));
  const fills = new Set(ZHONGWEN_BOOK_VOLUMES.map((v) => v.fillVar));
  assert.equal(accents.size, 5);
  assert.equal(fills.size, 5);

  for (const vol of ZHONGWEN_BOOK_VOLUMES) {
    assert.deepEqual(getBookVolumeMeta(vol.book), vol);
    assert.equal(vol.lessonCount, 12);
    assert.equal(vol.quizCount, vol.book === 5 ? 22 : 17);
    const resolved = QUIZ_BY_ID.get(vol.masteryQuizId) ?? BOOKS1TO4_QUIZ_BY_ID.get(vol.masteryQuizId);
    assert.ok(resolved, `masteryQuizId ${vol.masteryQuizId} must exist`);
  }
});

test('URL router parses and round-trips book-scoped quiz query parameter', () => {
  const b2 = parseAppRoute('/b5/quiz', '?book=2');
  assert.deepEqual(b2, { tab: 'quiz', bookId: 'b5', quizBook: 2 });
  assert.equal(buildAppPath(b2), '/b5/quiz?book=2');

  assert.equal(buildAppPath({ tab: 'quiz', bookId: 'b5', quizBook: 5 }), '/b5/quiz');

  const invalid = parseAppRoute('/b5/quiz', '?book=9');
  assert.equal(invalid.quizBook, undefined);
  assert.equal(buildAppPath(invalid), '/b5/quiz');
});

test('Phase 1 iPhone/iPad UX invariants: compact-height shell, safe areas, reader & quiz chrome', () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

  const css = read('src/index.css');
  assert.ok(css.includes('@custom-variant shell-desktop'), 'index.css must define shell-desktop custom variant');
  assert.ok(css.includes('min-height: 560px'), 'shell-desktop must gate on >=560px height');
  assert.ok(css.includes('--safe-top:'), 'index.css must define --safe-top');
  assert.ok(css.includes('--mobile-header-h:'), 'index.css must define --mobile-header-h');
  assert.ok(css.includes('--mobile-nav-h:'), 'index.css must define --mobile-nav-h');
  assert.ok(css.includes('--main-left-offset:'), 'index.css must define --main-left-offset');
  assert.ok(css.includes('scroll-padding-top: var(--mobile-header-h)'), 'html must use mobile header scroll padding');
  const ptSafe = css.match(/\.pt-safe\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(
    ptSafe.includes('0.625rem') && ptSafe.includes('env(safe-area-inset-top'),
    '.pt-safe must add 0.625rem to env(safe-area-inset-top)'
  );
  const pbSafe = css.match(/\.pb-safe\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(pbSafe.includes('0px'), '.pb-safe must pass a 0px fallback to env()');

  const layout = read('src/components/Layout.tsx');
  assert.ok(layout.includes('shell-desktop:flex-row'), 'Layout shell root must use shell-desktop:flex-row');
  assert.ok(!layout.includes('md:flex-row') && !layout.includes('md:hidden') && !layout.includes('md:h-screen'),
    'Layout must not use md: shell classes');
  assert.ok(layout.includes('h-[100dvh]'), 'sidebar must use h-[100dvh]');
  assert.ok(layout.includes('min-h-0 overflow-y-auto overscroll-contain'), 'sidebar nav must scroll internally');
  assert.ok(layout.includes('ResizeObserver') && layout.includes("setProperty('--mobile-header-h'"),
    'Layout must sync --mobile-header-h via ResizeObserver');
  assert.ok(layout.includes('mobileHeaderRef'), 'Layout must attach mobile header ref');
  assert.ok(layout.includes('pt-[var(--safe-top)]') && layout.includes('pl-[var(--safe-left)]') &&
    layout.includes('pr-[var(--safe-right)]'), 'main must apply safe-area custom properties');

  const reader = read('src/pages/ReaderPage.tsx');
  assert.ok(reader.includes('top-[var(--mobile-header-h)] shell-desktop:top-[calc(var(--safe-top)+0.5rem)]'),
    'Reader sticky toolbar must clear mobile header/safe top');
  assert.ok(reader.includes('left-[var(--main-left-offset)]') && !reader.includes('left-1/2 -translate-x-1/2'),
    'Reader audio pill track must align to main left offset');
  assert.ok(reader.includes('@container') && reader.includes('@[340px]:') && reader.includes('@[540px]:'),
    'Reader audio pill must use container queries for 340px/540px breakpoints');
  assert.ok(reader.includes('max-h-[min(30rem') && reader.includes('overflow-y-auto overscroll-contain'),
    'Reader word popover must cap height and scroll internally');

  const quiz = read('src/pages/QuizPage.tsx');
  const examBarIdx = quiz.indexOf('data-exam-bar');
  assert.ok(examBarIdx !== -1, 'Quiz exam bar must keep data-exam-bar hook');
  const examBarChunk = quiz.slice(examBarIdx, examBarIdx + 700);
  assert.ok(examBarChunk.includes('var(--mobile-header-h)') && examBarChunk.includes('var(--safe-top)'),
    'Quiz exam bar must offset below mobile header and safe top');
  const bottomBarMatches = quiz.match(/sticky z-10[^`]*shell-desktop:bottom-\[calc\(0\.75rem\+var\(--safe-bottom\)\)\]/g) ?? [];
  assert.equal(bottomBarMatches.length, 2, 'both Quiz sticky bottom bars must use shell-desktop bottom offset');
  assert.ok(!quiz.includes('md:bottom-3'), 'Quiz must not use md:bottom-3');
});

test('Phase 2A: computeKeyboardInset computes software-keyboard overlap from layout/visual viewports', () => {
  assert.equal(KEYBOARD_OPEN_THRESHOLD, 120);
  // No keyboard (visual viewport equals layout viewport)
  assert.equal(computeKeyboardInset(844, 844, 0), 0);
  assert.equal(computeKeyboardInset(844, 844), 0);
  // Hardware keyboard shortcut bar (~64px) stays under the open threshold
  const shortcutBar = computeKeyboardInset(844, 780, 0);
  assert.equal(shortcutBar, 64);
  assert.ok(shortcutBar <= KEYBOARD_OPEN_THRESHOLD);
  // iPhone software keyboard (~336px)
  const iphoneKb = computeKeyboardInset(844, 508, 0);
  assert.equal(iphoneKb, 336);
  assert.ok(iphoneKb > KEYBOARD_OPEN_THRESHOLD);
  // Visual viewport scrolled down by offsetTop
  assert.equal(computeKeyboardInset(844, 508, 120), 216);
  // Negative / invalid inputs clamp to 0
  assert.equal(computeKeyboardInset(700, 844, 0), 0);
  assert.equal(computeKeyboardInset(Number.NaN, 508, 0), 0);
  assert.equal(computeKeyboardInset(844, Number.POSITIVE_INFINITY, 0), 0);
  // Non-finite offsetTop falls back to 0
  assert.equal(computeKeyboardInset(844, 508, Number.NaN), 336);
});

test('Phase 2A: pickSupportedRecorderMimeType prefers MP4 on iOS and WebM on Chrome', () => {
  // iOS Safari supports MP4/AAC but not WebM
  const ios = pickSupportedRecorderMimeType((m) => m === 'audio/mp4');
  assert.equal(ios, 'audio/mp4');
  const iosCodec = pickSupportedRecorderMimeType(
    (m) => m === 'audio/mp4;codecs=mp4a.40.2' || m === 'audio/mp4'
  );
  assert.equal(iosCodec, 'audio/mp4;codecs=mp4a.40.2');
  // Chrome supports both -> WebM codec candidate wins when MP4 is unsupported
  const chrome = pickSupportedRecorderMimeType((m) => m.startsWith('audio/webm'));
  assert.equal(chrome, 'audio/webm;codecs=opus');
  const webmOnly = pickSupportedRecorderMimeType((m) => m === 'audio/webm');
  assert.equal(webmOnly, 'audio/webm');
  // Nothing supported -> undefined
  assert.equal(pickSupportedRecorderMimeType(() => false), undefined);
  // Default probe in Node (no MediaRecorder) -> undefined, never throws
  assert.equal(pickSupportedRecorderMimeType(), undefined);
});

test('Phase 2A: describeSpeechError maps Web Speech error codes to actionable messages', () => {
  const denied = describeSpeechError('not-allowed');
  assert.match(denied, /permission was denied/i);
  assert.equal(describeSpeechError('service-not-allowed'), denied);
  assert.match(describeSpeechError('audio-capture'), /No microphone/i);
  assert.match(describeSpeechError('no-speech'), /No speech was detected/i);
  assert.match(describeSpeechError('network'), /internet connection/i);
  assert.equal(describeSpeechError('aborted'), 'Listening cancelled.');
  assert.equal(describeSpeechError('weird-code'), 'Speech recognition error: weird-code');
});

test('Phase 2A Wave 2A iPhone/iPad UX invariants: keyboard shell, Sheet, sidebar, 44px controls & audio resilience', () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

  const css = read('src/index.css');
  assert.ok(css.includes('@custom-variant kb-open'), 'index.css must define kb-open custom variant');
  assert.ok(css.includes('@custom-variant immersive'), 'index.css must define immersive custom variant');
  assert.ok(
    css.indexOf('@custom-variant shell-desktop') < css.indexOf('@custom-variant kb-open'),
    'kb-open declared after shell-desktop'
  );
  assert.ok(css.includes('--kb-inset: 0px;'), 'index.css must define --kb-inset');
  assert.ok(
    css.includes('--mobile-header-h: calc(65px + var(--safe-top));'),
    'mobile header fallback must be 65px + safe-top'
  );
  const collapsedRule = css.match(/:root\[data-sidebar-collapsed="true"\]\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(
    collapsedRule.includes('4.25rem') && collapsedRule.includes('--main-left-offset: var(--sidebar-w)'),
    'collapsed sidebar root rule must define 4.25rem sidebar width and main offset'
  );

  const sheet = read('src/components/Sheet.tsx');
  assert.ok(sheet.includes('createPortal') && sheet.includes('document.body'), 'Sheet must portal into document.body');
  assert.ok(sheet.includes('inert'), 'Sheet must mark #root inert while open');
  assert.ok(sheet.includes('onPointerDown') && sheet.includes('setPointerCapture'), 'Sheet handle must support pointer drag');
  assert.ok(sheet.includes('touch-none'), 'Sheet drag handle must disable touch-action only on handle');
  assert.ok(sheet.includes('role="separator"'), 'Sheet handle must expose separator role');
  assert.ok(sheet.includes("event.key !== 'Tab'"), 'Sheet must trap Tab focus');
  assert.ok(
    sheet.includes('overflow-y-auto overscroll-contain'),
    'Sheet body must scroll internally with overscroll-contain'
  );
  assert.ok(sheet.includes('activeSheetLocks'), 'Sheet must reference-count scroll/inert locks');

  const layout = read('src/components/Layout.tsx');
  assert.ok(layout.includes('useVisualViewport'), 'Layout must wire useVisualViewport');
  assert.ok(layout.includes('<Sheet'), 'Layout must render More/Settings through Sheet');
  assert.ok(
    !layout.includes('md:flex-row') && !layout.includes('md:hidden') && !layout.includes('md:h-screen'),
    'Layout must not reintroduce md: shell classes'
  );
  const tabsBlock = layout.match(/const PRIMARY_MOBILE_TABS[\s\S]*?\];/)?.[0] ?? '';
  assert.ok(
    tabsBlock.includes("tab: 'review'") && !tabsBlock.includes("tab: 'quiz'"),
    'review must be a primary mobile tab and quiz moved to More'
  );
  assert.ok(layout.includes("dueCount > 99 ? '99+' : dueCount"), 'review tabs must show numeric due badge');
  assert.ok(
    layout.includes('data-sidebar-collapsed') && layout.includes('zhongwen5-sidebar-collapsed'),
    'Layout must persist and publish collapsed sidebar state'
  );
  assert.ok(
    layout.includes('aria-expanded={false}') && layout.includes('aria-expanded={true}'),
    'sidebar toggle buttons must expose aria-expanded'
  );
  assert.ok(
    layout.includes('kb-open:hidden') && layout.includes('fixed bottom-0'),
    'bottom nav must hide when keyboard is open'
  );
  assert.ok(
    layout.includes('kb-open:pb-[calc(var(--kb-inset)+1.5rem)]'),
    'main must pad for keyboard inset'
  );
  assert.ok(
    layout.includes('settings-ai-endpoint') &&
      layout.includes('inputMode="url"') &&
      layout.includes('enterKeyHint="done"'),
    'Settings inputs must set inputMode/enterKeyHint'
  );
  assert.ok(
    layout.includes('pb-[calc(1.25rem+var(--safe-bottom))] sm:pb-5'),
    'Settings sheet body must respect safe bottom padding'
  );
  assert.ok(
    layout.includes('min-w-[44px] min-h-[44px]') &&
      layout.includes('min-h-[44px] inline-flex items-center text-xs text-[var(--seal-text)] underline text-left'),
    'Settings & header controls must meet 44px touch targets'
  );
  assert.ok(layout.includes('Lesson &amp; HSK Quizzes'), 'More sheet must keep quizzes reachable');

  const banner = read('src/components/PwaUpdateBanner.tsx');
  assert.ok(
    banner.includes('kb-open:hidden') && banner.includes('immersive:hidden'),
    'PWA update banner must hide under keyboard/immersive mode'
  );
  assert.ok(
    banner.includes('min-h-[44px]') && banner.includes('min-w-[44px] min-h-[44px]'),
    'PWA update banner buttons must be 44px'
  );
  const stroke = read('src/components/StrokeQuizCanvas.tsx');
  assert.ok(stroke.includes('min-w-[44px] h-11'), 'StrokeQuizCanvas tiles must be 44px');

  const dash = read('src/pages/Dashboard.tsx');
  assert.ok(
    dash.includes('sr-only shell-desktop:not-sr-only'),
    'Dashboard mobile header title must be visually hidden'
  );
  assert.ok(!dash.includes('sm:min-h-[36px]'), 'Dashboard unit tabs must not shrink below 44px');
  assert.ok(dash.includes('grid-cols-2 sm:grid-cols-4'), 'Dashboard step strip must be 2 columns on phones');
  assert.ok(
    dash.includes('order-1 md:order-none') &&
      dash.includes('order-2 md:order-1') &&
      dash.includes('order-3 md:order-none'),
    'Dashboard must order FSRS queue ahead of Continue Studying on phones'
  );
  assert.ok(
    dash.includes('min-h-[44px] flex items-center cursor-pointer'),
    'Queued words summary must be 44px'
  );
  assert.ok(dash.includes('min-h-[44px] py-2 text-left group'), 'Four Strands rows must be 44px');

  const audio = read('src/lib/audio.ts');
  assert.ok(
    audio.includes('visibilitychange') && audio.includes('pagehide'),
    'audio.ts must handle background/lifecycle pauses'
  );
  assert.ok(
    audio.includes('pickSupportedRecorderMimeType') && audio.includes('audio/mp4;codecs=mp4a.40.2'),
    'audio.ts must negotiate recorder MIME types'
  );
  assert.ok(!audio.includes("|| 'audio/webm'"), 'audio.ts must not fall back to audio/webm');
  assert.ok(
    audio.includes("mr.mimeType || preferredMime || 'audio/mp4'"),
    'recorder must fall back to audio/mp4'
  );
  assert.ok(audio.includes('el.onpause'), 'HTMLAudio playback must detect system pause');
  assert.ok(
    audio.includes('synthesis-unavailable') && audio.includes('timeout'),
    'speech errors must classify codes'
  );

  const pron = read('src/lib/pronunciation.ts');
  assert.ok(pron.includes('export function describeSpeechError'), 'pronunciation.ts must export describeSpeechError');
  assert.ok(
    pron.includes('abort:') &&
      pron.includes("onStatus?.('listening')") &&
      pron.includes("onStatus?.('stopped')"),
    'SpeechRecognizer must expose abort and status callbacks'
  );
  assert.ok(pron.includes('visibilitychange'), 'SpeechRecognizer must abort when app moves to background');
});

test('Phase 2 Wave 2B iPhone/iPad UX invariants: study pages container grids, touch targets, input ergonomics & keyboard avoidance', () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

  // HanziLabPage: container-query workspace, 44px rail arrows, single-row mode switcher, pinyin input hints.
  const hanziLab = read('src/pages/HanziLabPage.tsx');
  assert.ok(hanziLab.includes('@[860px]:grid-cols-12'), 'HanziLab workspace must use container query 12-col grid');
  assert.ok(hanziLab.includes('@[860px]:col-span-4'), 'HanziLab center pane must use container col-span-4');
  assert.ok(hanziLab.includes('@[860px]:col-span-5'), 'HanziLab right pane must use container col-span-5');
  assert.ok(hanziLab.includes('@[340px]:grid-cols-4'), 'HanziLab stage action strip must use 340px container grid');
  assert.ok(
    hanziLab.includes('@[860px]:max-h-[calc(100dvh-9.5rem)] overflow-y-auto overscroll-contain pr-1 space-y-2'),
    'HanziLab character rail must cap with 100dvh and overscroll-contain'
  );
  assert.ok(!hanziLab.includes('min-h-[32px]'), 'HanziLab rail arrows must not keep 32px targets');
  assert.ok(
    hanziLab.includes('grid grid-cols-3 gap-1 w-full sm:w-auto'),
    'HanziLab mode switcher must be a single-row grid-cols-3 at every width'
  );
  const hanziPinyinIdx = hanziLab.indexOf('id="hanzi-pinyin-input"');
  assert.ok(hanziPinyinIdx !== -1, 'HanziLab pinyin input must keep its id');
  const hanziPinyinChunk = hanziLab.slice(hanziPinyinIdx, hanziPinyinIdx + 500);
  assert.ok(
    hanziPinyinChunk.includes('inputMode="text"') && hanziPinyinChunk.includes('enterKeyHint="done"'),
    'HanziLab pinyin input must set inputMode="text" and enterKeyHint="done"'
  );

  // BookSeriesShelf: container-query grid, no md: breakpoints.
  const shelf = read('src/components/BookSeriesShelf.tsx');
  assert.ok(shelf.includes('@container'), 'BookSeriesShelf must establish a container');
  assert.ok(shelf.includes('@[840px]:grid-cols-5'), 'BookSeriesShelf 5-book layout must use 840px container query');
  assert.ok(shelf.includes('@[680px]:grid-cols-4'), 'BookSeriesShelf 4-book layout must use 680px container query');
  assert.ok(
    !shelf.includes('md:grid-cols-5') && !shelf.includes('md:min-w-0'),
    'BookSeriesShelf must not use md: viewport breakpoints'
  );

  // ReaderPage: touch pinyin reveal, keyboard-safe audio pill, 44px header buttons, cancellable ASR & error surfacing.
  const reader = read('src/pages/ReaderPage.tsx');
  assert.ok(reader.includes('showPy || isSelected'), 'Reader pinyin must reveal on selected token for touch');
  assert.ok(reader.includes('group-focus-visible:opacity-100'), 'Reader study pinyin must reveal on keyboard focus');
  assert.ok(
    reader.includes('fixed kb-open:hidden bottom-[calc(var(--mobile-nav-h)+0.75rem)]'),
    'Reader floating audio pill must hide while the software keyboard is open'
  );
  assert.ok(
    reader.includes('min-h-[44px] px-2.5 rounded-full bg-[var(--accent-soft)]'),
    'Reader Poetry Mode button must be 44px'
  );
  assert.ok(
    reader.includes('min-h-[44px] px-2.5 rounded-lg font-semibold text-[var(--accent-text)] hover:underline'),
    'Reader Lesson Quiz button must be 44px'
  );
  const checkPronIdx = reader.indexOf('const handleCheckPronunciation');
  const checkPronBlock = reader.slice(checkPronIdx, checkPronIdx + 900);
  assert.ok(checkPronBlock.includes('rec.abort()'), 'Reader ASR must cancel an in-flight check via rec.abort()');
  assert.ok(reader.includes("'Stop listening'"), 'Reader pronunciation button must show Stop listening while active');
  assert.ok(
    reader.includes('onError:') &&
      reader.includes('setMicError(msg)') &&
      reader.includes('aborted = true'),
    'Reader playback must surface audio/Web Speech interruptions and abort loops on error'
  );
  assert.ok(
    reader.includes('recognizerRef.current?.abort()'),
    'Reader must abort active ASR on unmount and when starting a recording'
  );
  assert.ok(
    reader.includes('asrRunRef.current === runId'),
    'Reader ASR must guard against cross-sentence and rapid-restart state clobber'
  );
  assert.ok(
    reader.includes('createShadowingRecorder((reason) =>'),
    'Reader must sync UI state when backgrounding interrupts recording'
  );

  // DiagnosticPage: container catalog grid, search input hints, 44px controls, no 36px targets.
  const diag = read('src/pages/DiagnosticPage.tsx');
  assert.ok(diag.includes('@container space-y-3'), 'Diagnostic catalog grid wrapper must establish a container');
  assert.ok(diag.includes('@[860px]:grid-cols-6'), 'Diagnostic catalog grid must use the 860px container threshold');
  assert.ok(
    diag.includes('inputMode="search"') && diag.includes('enterKeyHint="search"'),
    'Diagnostic search input must set search inputMode/enterKeyHint'
  );
  assert.ok(!diag.includes('min-h-9'), 'DiagnosticPage must not retain 36px min-h-9 targets');
  assert.ok(
    !diag.includes('p-1 text-[var(--ink-muted)]'),
    'Diagnostic tile volume button must meet the 44px target'
  );
  assert.ok(
    diag.includes('min-h-[44px] rounded-lg text-xs font-semibold'),
    'Diagnostic mode tabs must be 44px'
  );
  assert.ok(
    diag.includes('min-h-[44px] rounded-xl text-xs font-semibold border'),
    'Diagnostic filter chips must be 44px'
  );
  assert.ok(
    diag.includes('min-h-[44px] py-2 rounded text-[0.6875rem] font-semibold'),
    'Diagnostic tile Known/Review buttons must be 44px'
  );
  assert.ok(
    diag.includes('min-h-[44px] py-1.5 min-w-[190px] cursor-pointer'),
    'Diagnostic placement book checkbox labels must be 44px'
  );

  // ReviewPage: 44px enroll buttons and pinyin input ergonomics.
  const review = read('src/pages/ReviewPage.tsx');
  const reviewInputIdx = review.indexOf('id="review-produce-pinyin"');
  assert.ok(reviewInputIdx !== -1, 'Review pinyin input must keep its id');
  const reviewInputChunk = review.slice(reviewInputIdx, reviewInputIdx + 600);
  assert.ok(
    reviewInputChunk.includes('inputMode="text"') && reviewInputChunk.includes('enterKeyHint="done"'),
    'Review pinyin input must set inputMode="text" and enterKeyHint="done"'
  );
  assert.ok(
    reviewInputChunk.includes('min-h-[44px]'),
    'Review pinyin input must be 44px tall'
  );
  assert.ok(
    review.includes('min-h-[44px] px-3 py-1.5 rounded-lg bg-[var(--ink)]'),
    'Review Enroll Unit button must be 44px'
  );
  assert.ok(
    review.includes('min-h-[44px] px-3 py-1.5 rounded-xl bg-[var(--seal-soft)]'),
    'Review Enroll Lesson button must be 44px'
  );

  // QuizPage: keyboard-aware sticky bars, 44px controls, input ergonomics.
  const quiz = read('src/pages/QuizPage.tsx');
  const kbBarMatches = quiz.match(/kb-open:bottom-\[calc\(var\(--kb-inset\)\+0\.75rem\)\]/g) ?? [];
  assert.equal(kbBarMatches.length, 2, 'both Quiz sticky bottom bars must lift above the keyboard inset');
  assert.ok(quiz.includes('w-11 h-11 rounded-full border'), 'Quiz Exit exam button must be 44px');
  assert.ok(
    quiz.includes('min-h-11 rounded-xl bg-[var(--seal-fill)] text-white text-xs font-semibold'),
    'Quiz header Submit Exam button must be 44px'
  );
  assert.ok(
    quiz.includes('min-h-[44px] px-3 py-2 rounded-lg bg-[var(--seal-fill)]'),
    'Quiz Yes, submit confirm button must be 44px'
  );
  assert.ok(
    quiz.includes('min-h-[44px] px-3 py-2 rounded-lg border border-[var(--seal)]'),
    'Quiz Keep working button must be 44px'
  );
  const quizHintMatches = quiz.match(/enterKeyHint=\{examMode \? 'next' : isChecked \? 'next' : 'done'\}/g) ?? [];
  assert.equal(quizHintMatches.length, 2, 'both Quiz answer inputs must set enterKeyHint');
  assert.ok(quiz.includes('enterKeyHint="done"'), 'Quiz zaoju textarea must set enterKeyHint');

  // WorkshopPage: all inputs labelled, hints set, 44px targets, overscroll containment.
  const workshop = read('src/pages/WorkshopPage.tsx');
  const dictIdx = workshop.indexOf('id={`workshop-dict-');
  assert.ok(dictIdx !== -1, 'Workshop dictionary recall input must have an id');
  const dictChunk = workshop.slice(dictIdx, dictIdx + 700);
  assert.ok(
    dictChunk.includes('aria-label={`Hanzi for ${item.pinyin} (${item.gloss})`}') &&
      dictChunk.includes('enterKeyHint="done"'),
    'Workshop dictionary recall input must be labelled with input hints'
  );
  const corrIdx = workshop.indexOf('id={`workshop-correction-');
  assert.ok(corrIdx !== -1, 'Workshop sentence correction input must have an id');
  const corrChunk = workshop.slice(corrIdx, corrIdx + 800);
  assert.ok(
    corrChunk.includes('aria-label={`Corrected sentence ${idx + 1}`}') &&
      corrChunk.includes('enterKeyHint="done"'),
    'Workshop sentence correction input must be labelled with input hints'
  );
  const rewriteIdx = workshop.indexOf('id={`workshop-rewrite-');
  assert.ok(rewriteIdx !== -1, 'Workshop rewrite input must have an id');
  const rewriteChunk = workshop.slice(rewriteIdx, rewriteIdx + 800);
  assert.ok(
    rewriteChunk.includes('aria-label={`Rewritten sentence ${idx + 1}`}') &&
      rewriteChunk.includes('enterKeyHint="done"'),
    'Workshop rewrite input must be labelled with input hints'
  );
  assert.ok(
    workshop.includes('aria-label={`Play pronunciation prompt ${idx + 1}`}'),
    'Workshop pronunciation prompt audio button must be labelled'
  );
  assert.ok(
    workshop.includes('aria-label={`Play sentence: ${item.correctSentence}`}'),
    'Workshop solved sentence audio button must be labelled'
  );
  assert.ok(
    workshop.includes('aria-label={`Play model correction ${idx + 1}`}'),
    'Workshop model correction audio button must be labelled'
  );
  assert.ok(
    workshop.includes('aria-label={`Play model rewrite ${idx + 1}`}'),
    'Workshop model rewrite audio button must be labelled'
  );
  assert.ok(
    !workshop.includes('min-h-[36px]') &&
      !workshop.includes('min-h-[38px]') &&
      !workshop.includes('min-w-7 min-h-9'),
    'WorkshopPage must not retain sub-44px touch targets'
  );
  assert.ok(
    workshop.includes('overflow-y-auto overscroll-contain pr-1'),
    'Workshop saved zaoju list must use overscroll-contain'
  );
  assert.ok(
    workshop.includes('min-h-[44px] flex items-center gap-2.5 py-1.5 cursor-pointer'),
    'Workshop rewrite rubric labels must be 44px'
  );
  assert.ok(
    workshop.includes('mx-1 px-2 py-2 min-h-[44px] rounded-lg border font-semibold text-xs'),
    'Workshop dialogue cloze select must be 44px'
  );
});

test('Phase 3 Wave 3A: strokeCalibration leniency, drawing width, palm rejection & responsive canvas sizing', async () => {
  const {
    PEN_ONLY_STORAGE_KEY,
    WRITING_HAND_STORAGE_KEY,
    WRITING_PREFS_EVENT,
    getStrokeLeniency,
    getStrokeDrawingWidth,
    shouldBlockNonPenEvent,
    computeResponsiveCanvasSize,
    readPenOnlyPreference,
    readWritingHandPreference,
    writePenOnlyPreference,
    writeWritingHandPreference,
  } = await import('../src/lib/strokeCalibration.ts');

  assert.equal(PEN_ONLY_STORAGE_KEY, 'zhongwen5-pen-only');
  assert.equal(WRITING_HAND_STORAGE_KEY, 'zhongwen5-writing-hand');
  assert.equal(WRITING_PREFS_EVENT, 'zhongwen5-writing-prefs-changed');

  // Leniency: Apple Pencil precision matches mouse (never looser than fingertip);
  // touch is more forgiving (never stricter than mouse); unknown falls back to 1.2.
  assert.equal(getStrokeLeniency('pen'), 1.15);
  assert.equal(getStrokeLeniency('mouse'), 1.15);
  assert.equal(getStrokeLeniency('touch'), 1.25);
  assert.ok(getStrokeLeniency('touch') >= getStrokeLeniency('pen'));
  assert.ok(getStrokeLeniency('touch') >= getStrokeLeniency('mouse'));
  assert.equal(getStrokeLeniency(), 1.2);
  assert.equal(getStrokeLeniency('unknown'), 1.2);

  // Drawing width: base clamps to [12, 28]; pen pressure scales up within [10, 32];
  // touch/mouse ignore pressure and stay at base width.
  assert.equal(getStrokeDrawingWidth(60), 12);
  assert.equal(getStrokeDrawingWidth(120), 12);
  assert.equal(getStrokeDrawingWidth(240), 20);
  assert.equal(getStrokeDrawingWidth(600), 28);
  assert.equal(getStrokeDrawingWidth(300, 'touch', 0.2), getStrokeDrawingWidth(300, 'touch', 1));
  assert.equal(getStrokeDrawingWidth(300, 'touch'), getStrokeDrawingWidth(300, 'touch', 1));
  assert.equal(getStrokeDrawingWidth(300, 'mouse', 1), getStrokeDrawingWidth(300, 'mouse'));
  assert.equal(getStrokeDrawingWidth(300, 'pen', 0), getStrokeDrawingWidth(300, 'pen'));
  assert.ok(
    getStrokeDrawingWidth(300, 'pen', 1) > getStrokeDrawingWidth(300, 'pen', 0.1),
    'high Apple Pencil pressure must thicken the stroke'
  );
  assert.ok(getStrokeDrawingWidth(600, 'pen', 1) <= 32, 'pen drawing width must clamp at 32');
  assert.ok(getStrokeDrawingWidth(120, 'pen', 0.1) >= 10, 'pen drawing width must clamp at 10');
  assert.ok(getStrokeDrawingWidth(300, 'pen', 5) <= 32, 'out-of-range pen pressure must clamp');

  // Palm rejection: off by default; when on, only Apple Pencil inputs pass.
  assert.equal(shouldBlockNonPenEvent(false, 'touch'), false);
  assert.equal(shouldBlockNonPenEvent(false, 'mouse'), false);
  assert.equal(shouldBlockNonPenEvent(false), false);
  assert.equal(shouldBlockNonPenEvent(true, 'pen'), false);
  assert.equal(shouldBlockNonPenEvent(true, 'pen', 'direct'), false);
  assert.equal(shouldBlockNonPenEvent(true, 'touch', 'stylus'), false);
  assert.equal(shouldBlockNonPenEvent(true, 'touch'), true);
  assert.equal(shouldBlockNonPenEvent(true, 'mouse'), true);
  assert.equal(shouldBlockNonPenEvent(true), true);

  // Responsive canvas sizing: clamp [minSize, maxSize]; zero/negative/NaN/Infinity -> maxSize.
  assert.equal(computeResponsiveCanvasSize(400, 340, 180), 340);
  assert.equal(computeResponsiveCanvasSize(250.7, 340, 180), 250);
  assert.equal(computeResponsiveCanvasSize(100, 340, 180), 180);
  assert.equal(computeResponsiveCanvasSize(0, 340, 180), 340);
  assert.equal(computeResponsiveCanvasSize(-20, 340, 180), 340);
  assert.equal(computeResponsiveCanvasSize(Number.NaN, 340, 180), 340);
  assert.equal(computeResponsiveCanvasSize(Number.POSITIVE_INFINITY, 340, 180), 340);
  assert.equal(computeResponsiveCanvasSize(0, 200), 200);
  assert.equal(computeResponsiveCanvasSize(300, 200), 200);
  assert.equal(computeResponsiveCanvasSize(42, 200, 160), 160);

  // Safe localStorage helpers never throw in Node (no window) and return safe defaults.
  assert.equal(readPenOnlyPreference(), false);
  assert.equal(readWritingHandPreference(), 'right');
  assert.doesNotThrow(() => writePenOnlyPreference(true));
  assert.doesNotThrow(() => writeWritingHandPreference('left'));
});

test('Phase 3 Wave 3A iPhone/iPad UX invariants: PWA icons, banner clearance, stroke calibration, ResizeObserver & iPad shortcuts', () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const readBytes = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url));

  // PWA PNG icons: real PNG magic bytes + exact IHDR dimensions.
  const pngSpecs = [
    ['public/apple-touch-icon.png', 180, 180, true],
    ['public/icon-192.png', 192, 192, false],
    ['public/icon-512.png', 512, 512, false],
    ['public/icon-maskable-512.png', 512, 512, true],
  ];
  for (const [rel, width, height, mustBeOpaque] of pngSpecs) {
    const buf = readBytes(rel);
    assert.ok(buf.length > 0, `${rel} must exist and be non-empty`);
    assert.deepEqual(
      [...buf.subarray(0, 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      `${rel} must start with the 8-byte PNG signature`
    );
    assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `${rel} must begin with an IHDR chunk`);
    assert.equal(buf.readUInt32BE(16), width, `${rel} width must be ${width}`);
    assert.equal(buf.readUInt32BE(20), height, `${rel} height must be ${height}`);
    if (mustBeOpaque) {
      // Color type 2 = truecolor RGB with no alpha channel => guaranteed opaque (no black corners).
      assert.equal(buf[25], 2, `${rel} must be saved without an alpha channel so corners are opaque`);
    }
  }

  // index.html: apple-touch-icon alongside icon.svg/manifest; paper theme-color preserved.
  const html = read('index.html');
  assert.ok(html.includes('rel="apple-touch-icon"'), 'index.html must link apple-touch-icon');
  assert.ok(html.includes('sizes="180x180"'), 'apple-touch-icon must declare sizes="180x180"');
  assert.ok(html.includes('/apple-touch-icon.png'), 'apple-touch-icon must reference /apple-touch-icon.png');
  assert.ok(html.includes('href="/icon.svg"'), 'index.html must keep the SVG favicon');
  assert.ok(html.includes('href="/manifest.webmanifest"'), 'index.html must keep the manifest link');
  assert.ok(
    html.includes('<meta id="app-theme-color" name="theme-color" content="#FAF7F2" />'),
    'index.html must keep the paper theme-color meta'
  );

  // manifest: paper splash/chrome colors + separate any/maskable PNG icons.
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(manifest.theme_color, '#FAF7F2', 'manifest theme_color must be paper #FAF7F2');
  assert.equal(manifest.background_color, '#FAF7F2', 'manifest background_color must be paper #FAF7F2');
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  assert.ok(
    icons.some((i) => i.src === '/icon-192.png' && i.type === 'image/png' && i.purpose === 'any'),
    'manifest must include the 192px purpose:any PNG icon'
  );
  assert.ok(
    icons.some((i) => i.src === '/icon-512.png' && i.type === 'image/png' && i.purpose === 'any'),
    'manifest must include the 512px purpose:any PNG icon'
  );
  assert.ok(
    icons.some(
      (i) => i.src === '/icon-maskable-512.png' && i.type === 'image/png' && i.purpose === 'maskable'
    ),
    'manifest must include a dedicated purpose:maskable 512px PNG icon'
  );
  assert.ok(
    icons.some((i) => i.src === '/icon.svg' && i.type === 'image/svg+xml' && i.purpose === 'any'),
    'manifest must keep the SVG icon as purpose:any'
  );
  assert.ok(
    icons.every((i) => i.purpose !== 'any maskable' && !String(i.purpose).includes('any maskable')),
    'manifest must not combine any and maskable purposes on a single icon'
  );

  // Workbox precaches PNG icons.
  const vite = read('vite.config.ts');
  const globMatch = vite.match(/globPatterns:\s*\[[^\]]*\]/)?.[0] ?? '';
  assert.ok(globMatch.includes('png'), 'workbox globPatterns must precache png icons');

  // fine-pointer variant declared after shell-desktop and before kb-open.
  const css = read('src/index.css');
  const shellIdx = css.indexOf('@custom-variant shell-desktop');
  const fineIdx = css.indexOf('@custom-variant fine-pointer');
  const kbIdx = css.indexOf('@custom-variant kb-open');
  assert.ok(fineIdx !== -1, 'index.css must declare @custom-variant fine-pointer');
  assert.ok(
    shellIdx < fineIdx && fineIdx < kbIdx,
    'fine-pointer must be declared after shell-desktop and before kb-open'
  );
  assert.ok(
    css.includes('@media (hover: hover) and (pointer: fine)'),
    'fine-pointer must gate on (hover: hover) and (pointer: fine)'
  );

  // PWA update banner clears the Reader audio pill & aligns to <main>.
  const banner = read('src/components/PwaUpdateBanner.tsx');
  assert.ok(banner.includes('hasBottomPill'), 'PwaUpdateBanner must accept hasBottomPill');
  assert.ok(banner.includes('5.25rem') && banner.includes('5.75rem'), 'banner must lift above the Reader audio pill');
  assert.ok(banner.includes('var(--main-left-offset)'), 'banner must align horizontally to <main>');
  const app = read('src/App.tsx');
  assert.ok(
    app.includes("<PwaUpdateBanner hasBottomPill={activeTab === 'reader'} />"),
    "App must pass hasBottomPill only when activeTab === 'reader'"
  );

  // Layout: wider xl canvas + Magic Keyboard shortcuts + fine-pointer hints.
  const layout = read('src/components/Layout.tsx');
  assert.ok(layout.includes('xl:max-w-[1200px]'), 'Layout non-immersive main must widen on xl');
  assert.ok(layout.includes('xl:max-w-[1120px]'), 'Layout immersive main must widen on xl');
  assert.ok(layout.includes('(e.metaKey || e.ctrlKey)'), 'Layout must handle Cmd/Ctrl shortcuts');
  assert.ok(layout.includes("e.key >= '1' && e.key <= '7'"), 'Layout must handle Cmd/Ctrl+1..7');
  assert.ok(layout.includes("e.key === ','"), 'Layout must handle Cmd/Ctrl+,');
  assert.ok(layout.includes("e.key === '\\\\'"), 'Layout must handle Cmd/Ctrl+\\');
  assert.ok(layout.includes('fine-pointer:inline'), 'Layout must use fine-pointer shortcut hints');
  assert.ok(layout.includes('aria-keyshortcuts="Meta+Comma"'), 'Settings button must expose Meta+Comma');

  // StrokeQuizCanvas + HanziLabPage: shared calibration, palm rejection, ResizeObserver, quizStartStrokeNum.
  for (const rel of ['src/components/StrokeQuizCanvas.tsx', 'src/pages/HanziLabPage.tsx']) {
    const src = read(rel);
    assert.ok(src.includes('strokeCalibration.ts'), `${rel} must import shared strokeCalibration.ts`);
    assert.ok(src.includes('updateDimensions'), `${rel} must resize the hanzi-writer SVG live`);
    assert.ok(src.includes('ResizeObserver'), `${rel} must observe its canvas box with ResizeObserver`);
    assert.ok(src.includes('quizStartStrokeNum'), `${rel} must resume/recalibrate mid-character via quizStartStrokeNum`);
    assert.ok(src.includes('shouldBlockNonPenEvent'), `${rel} must enforce Pencil Only palm rejection`);
    assert.ok(
      src.includes("addEventListener('touchstart', handleTouchStart, { capture: true, passive: false })"),
      `${rel} must bind capture-phase touchstart palm rejection`
    );
    assert.ok(
      src.includes("removeEventListener('touchstart', handleTouchStart, { capture: true })"),
      `${rel} must clean up the capture-phase touchstart listener`
    );
    assert.ok(
      src.includes("addEventListener('mousedown', handleMouseDown, { capture: true })"),
      `${rel} must bind capture-phase mousedown palm rejection`
    );
    assert.ok(
      src.includes("addEventListener('pointerdown', handlePointerDown, { capture: true })"),
      `${rel} must bind capture-phase pointerdown recalibration`
    );
  }
  const stroke = read('src/components/StrokeQuizCanvas.tsx');
  assert.ok(stroke.includes('Pencil Only'), 'StrokeQuizCanvas needs a Pencil Only control');
  assert.ok(stroke.includes('penOnlyRef'), 'StrokeQuizCanvas must keep a ref for capture-phase listeners');

  const hanziLab = read('src/pages/HanziLabPage.tsx');
  assert.ok(hanziLab.includes('xl:max-w-[340px]'), 'HanziLab canvas must widen to 340px on xl iPad');
  assert.ok(hanziLab.includes('@[860px]:order-3'), 'HanziLab must support left-handed rail order');
  assert.ok(hanziLab.includes('@[1060px]:col-span-5'), 'HanziLab center canvas column must widen at 1060px containers');
  assert.ok(hanziLab.includes('@[1060px]:col-span-4'), 'HanziLab details pane must narrow at 1060px containers');
  assert.ok(hanziLab.includes('Pencil Only'), 'HanziLab needs a Pencil Only control');
  assert.ok(
    hanziLab.includes('Left-Handed') && hanziLab.includes('Right-Handed'),
    'HanziLab needs a Left-Handed/Right-Handed toggle'
  );
  assert.ok(
    !hanziLab.includes("e.pointerType === 'mouse' ? 1.3 : 1.05"),
    'HanziLab must remove the old inverted pointer-leniency handler'
  );
});

test('Phase 3 Wave 3B iPhone/iPad UX invariants: Review fold & dual-pane, Diagnostic pan-y brush, Workshop cards, Reader toolbar/inspector & Quiz navigator', () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

  // ReviewPage: xl dual-pane with single side Stroke Pad, compact density, sticky rating bar, fine-pointer hints.
  const review = read('src/pages/ReviewPage.tsx');
  assert.ok(review.includes("window.matchMedia('(min-width: 1280px)')"), 'ReviewPage must track xl via matchMedia');
  assert.ok(review.includes('max-w-2xl xl:max-w-[1080px]'), 'ReviewPage root must widen on xl');
  assert.ok(review.includes('text-4xl sm:text-6xl'), 'ReviewPage recognition Hanzi must scale down on phones');
  assert.ok(review.includes('p-4 sm:p-6'), 'ReviewPage card must use compact padding');
  assert.ok(review.includes('space-y-4 sm:space-y-5'), 'ReviewPage card must use compact vertical rhythm');
  assert.ok(
    review.includes(
      'sticky z-20 rounded-2xl bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border)] shadow-[var(--shadow-popover)] p-2.5 sm:p-3 shell-desktop:bottom-[calc(0.75rem+var(--safe-bottom))]'
    ),
    'ReviewPage sticky bottom rating bar must match shell geometry'
  );
  assert.ok(review.includes('kb-open:bottom-[calc(var(--kb-inset)+0.5rem)]'), 'ReviewPage rating bar must clear the keyboard');
  assert.ok(review.includes('grid grid-cols-2 sm:grid-cols-4 gap-2'), 'ReviewPage rating grid must stay 2-col on phones');
  assert.ok(review.includes('showSideStrokePad'), 'ReviewPage must gate side pad on xl + track/canvas eligibility');
  assert.ok(
    review.includes('grid grid-cols-1 xl:grid-cols-12 gap-5 items-start') &&
      review.includes('xl:col-span-7 min-w-0') &&
      review.includes('xl:col-span-5 xl:sticky xl:top-[calc(var(--safe-top)+1rem)]'),
    'ReviewPage must render xl 12-col dual-pane workspace'
  );
  assert.ok(review.includes('size={320}'), 'ReviewPage side Stroke Pad must host the single 320px canvas');
  assert.ok(review.includes('size={200}') && review.includes('size={224}') && review.includes('size={184}'), 'ReviewPage must preserve compact inline canvases below xl');
  assert.ok(review.includes('hidden fine-pointer:flex'), 'ReviewPage header shortcut legend must be fine-pointer gated');
  assert.ok(review.includes('hidden fine-pointer:inline'), 'ReviewPage inline shortcut hints must be fine-pointer gated');
  assert.ok(
    review.includes('id="review-produce-pinyin"') &&
      review.includes('inputMode="text"') &&
      review.includes('enterKeyHint="done"'),
    'ReviewPage pinyin input ergonomics must be preserved'
  );

  // DiagnosticPage: pan-y touch brush, pending touch tap/drag disambiguation, Done Painting, fine-pointer hints.
  const diag = read('src/pages/DiagnosticPage.tsx');
  assert.ok(diag.includes('touch-pan-y'), 'DiagnosticPage grid must allow vertical scroll while brushing');
  assert.ok(!diag.includes('touch-none'), 'DiagnosticPage grid must not keep touch-none');
  assert.ok(diag.includes('pendingTouchBrushRef'), 'DiagnosticPage must track pending touch brush gestures');
  assert.ok(diag.includes('dy > 10 && dy > dx'), 'DiagnosticPage must cancel brush on vertical swipe');
  assert.ok(diag.includes('dx >= 12 && dx > dy'), 'DiagnosticPage must arm brush on horizontal drag');
  assert.ok(diag.includes('Done Painting'), 'DiagnosticPage brush helper must offer Done Painting');
  assert.ok(
    diag.includes('min-h-11 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)]'),
    'DiagnosticPage Done Painting button must meet 44px target'
  );
  assert.ok(
    diag.includes('Tap a character, drag sideways or with Apple Pencil to paint'),
    'DiagnosticPage brush helper must explain tap/drag/scroll'
  );
  for (const key of ['[C]', '[Space]', '[R]', '[K]']) {
    assert.ok(
      diag.includes(`<span className="hidden fine-pointer:inline">${key}</span>`),
      `DiagnosticPage ${key} shortcut hint must be fine-pointer gated`
    );
  }
  assert.ok(diag.includes('@container space-y-3'), 'DiagnosticPage catalog must keep container wrapper');
  assert.ok(diag.includes('@[860px]:grid-cols-6'), 'DiagnosticPage catalog must keep 6-col container grid');
  assert.ok(!diag.includes('min-h-9'), 'DiagnosticPage must not introduce 36px targets');

  // WorkshopPage: responsive measure-word table (md+) and stacked cards (<md).
  const workshop = read('src/pages/WorkshopPage.tsx');
  assert.ok(workshop.includes('hidden md:block overflow-x-auto'), 'Workshop measure-word table must be md+ only');
  assert.ok(workshop.includes('w-full text-sm text-left border-collapse'), 'Workshop measure-word table must use text-sm');
  assert.ok(workshop.includes('md:hidden space-y-2.5'), 'Workshop must render stacked measure-word cards on phones');
  assert.ok(
    workshop.includes('rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3.5 space-y-1.5'),
    'Workshop mobile measure-word cards must use the compact card recipe'
  );
  assert.ok(
    workshop.includes('Typical Nouns') && workshop.includes('Slide / Exam Pitfall'),
    'Workshop mobile cards must label nouns and pitfalls'
  );
  assert.ok(
    !workshop.includes('min-h-[36px]') &&
      !workshop.includes('min-h-[38px]') &&
      !workshop.includes('min-w-7 min-h-9'),
    'WorkshopPage must not retain sub-44px touch targets'
  );

  // ReaderPage: compact scrollable tabs, Aa popover layout/script groups, inline xl inspector, xl-hidden popover.
  const reader = read('src/pages/ReaderPage.tsx');
  assert.ok(
    reader.includes('flex flex-wrap sm:flex-nowrap items-center justify-between gap-2'),
    'Reader toolbar must stay single-row from sm up'
  );
  assert.ok(
    reader.includes('flex-nowrap overflow-x-auto scrollbar-none'),
    'Reader tablist must scroll horizontally on phones'
  );
  assert.ok(reader.includes('<span className="hidden xl:inline"> {tab.suffix}</span>'), 'Reader tab English suffix must stay compact until xl so 678–1024px fits on one row');
  assert.ok(reader.includes('<span className="hidden xl:inline">Book</span>') && reader.includes('<span className="hidden xl:inline">Study</span>') && reader.includes('<span className="hidden xl:inline">English</span>'), 'Reader top-bar layout and English labels must stay compact until xl');
  assert.ok(reader.includes('hidden sm:inline-flex'), 'Reader top-bar layout/script groups must hide below sm');
  assert.ok(reader.includes('sm:hidden'), 'Reader Aa popover must host compact layout/script groups');
  assert.ok(reader.includes('sm:hidden space-y-3 pb-3 border-b border-[var(--border)]'), 'Reader Aa compact groups need divider');
  assert.ok(reader.includes('aria-label="Toggle English translations"'), 'Reader English toggle must be labelled');
  assert.ok(
    reader.includes('grid grid-cols-1 xl:grid-cols-[minmax(0,680px)_minmax(300px,1fr)] gap-6 items-start justify-center pb-28'),
    'Reader must render xl reading + inspector grid'
  );
  assert.ok(reader.includes('aria-label="Word and Hanzi inspector"'), 'Reader needs an inline xl inspector');
  assert.ok(reader.includes('xl:hidden'), 'Reader floating word popover must hide on xl');
  assert.ok(reader.includes('renderWordInspectorContent'), 'Reader inspector content must be shared');
  assert.ok(reader.includes('overscroll-contain'), 'Reader inspector must preserve overscroll containment');

  // QuizPage: xl widened workspace, 44px question navigator, larger stroke canvases.
  const quiz = read('src/pages/QuizPage.tsx');
  assert.ok(quiz.includes("window.matchMedia('(min-width: 1280px)')"), 'QuizPage must track xl via matchMedia');
  assert.ok(quiz.includes('xl:max-w-[1040px]'), 'QuizPage active workspace must widen on xl');
  assert.ok(quiz.includes('isXlViewport'), 'QuizPage must expose isXlViewport state');
  assert.ok(
    quiz.includes('grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_280px] gap-5 items-start'),
    'QuizPage must wrap question + bars + navigator in xl grid'
  );
  assert.ok(quiz.includes('aria-label="Question navigator"'), 'QuizPage needs an xl question navigator');
  assert.ok(quiz.includes('hidden xl:block xl:sticky xl:top-[calc(var(--safe-top)+6rem)]'), 'QuizPage navigator must be sticky on xl');
  assert.ok(quiz.includes('grid grid-cols-5 gap-1.5'), 'QuizPage navigator buttons must use a 5-col grid');
  assert.ok(
    quiz.includes('min-w-[44px] min-h-[44px] rounded-xl border text-xs font-mono font-semibold'),
    'QuizPage navigator buttons must meet 44px touch targets'
  );
  assert.ok(quiz.includes("aria-current={isCurrent ? 'step' : undefined}"), 'QuizPage navigator must mark current step');
  assert.ok(
    quiz.includes('ring-2 ring-[var(--ink)] ring-offset-1'),
    'QuizPage navigator must preserve checked status colors on the current step'
  );
  assert.ok(quiz.includes('goToQuestion(idx)'), 'QuizPage navigator must jump via goToQuestion');
  assert.ok(quiz.includes('isXlViewport ? 312 : 208'), 'QuizPage pinyin-to-hanzi canvas must scale on xl');
  assert.ok(quiz.includes('isXlViewport ? 312 : 216'), 'QuizPage stroke canvas must scale on xl');
  assert.ok(
    quiz.includes('data-exam-bar') &&
      quiz.includes('var(--mobile-header-h)') &&
      quiz.includes('kb-open:bottom-[calc(var(--kb-inset)+0.75rem)]'),
    'QuizPage exam bar and keyboard-aware sticky bars must be preserved'
  );
});

test('Phase 4 iPhone/iPad UX invariants: touch tooltips, token hit expanders, unified hover, anchor press feedback & 11px floor', async () => {
  const { readdirSync } = await import('node:fs');
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

  // index.css: unified hover contract, anchor press feedback, touch-callout suppression & Reader hit expander.
  const css = read('src/index.css');
  const hoverVariantMatch = css.match(/@custom-variant hover \{[\s\S]*?\n\}/);
  assert.ok(hoverVariantMatch, 'index.css must declare @custom-variant hover');
  assert.ok(
    hoverVariantMatch[0].includes('@media (hover: hover) and (pointer: fine)'),
    'hover variant must gate on (hover: hover) and (pointer: fine)'
  );
  const darkIdx = css.indexOf('@custom-variant dark');
  const hoverIdx = css.indexOf('@custom-variant hover');
  const shellIdx = css.indexOf('@custom-variant shell-desktop');
  const fineIdx = css.indexOf('@custom-variant fine-pointer');
  const kbIdx = css.indexOf('@custom-variant kb-open');
  const immersiveIdx = css.indexOf('@custom-variant immersive');
  assert.ok(
    darkIdx < hoverIdx && hoverIdx < shellIdx && shellIdx < fineIdx && fineIdx < kbIdx && kbIdx < immersiveIdx,
    'custom variants must stay ordered dark < hover < shell-desktop < fine-pointer < kb-open < immersive'
  );
  assert.ok(
    css.includes('@media (hover: hover) and (pointer: fine)') &&
      /\.hover-lift:hover/.test(css) &&
      /\.book-volume-card:hover/.test(css),
    'hover-lift and book-volume-card hover rules must stay fine-pointer gated'
  );

  const baseMatch = css.match(/@layer base \{[\s\S]*?\n\}/);
  assert.ok(baseMatch, 'index.css must keep @layer base');
  const baseBlock = baseMatch[0];
  assert.ok(baseBlock.includes('a[href] {'), 'base press feedback must include a[href]');
  assert.ok(baseBlock.includes('a[href]:active {'), 'base press feedback must include a[href]:active');
  assert.ok(
    baseBlock.includes('-webkit-touch-callout: none;'),
    'base layer must suppress iOS touch callouts'
  );
  for (const selector of ['nav a[href]', 'aside a[href]', '[role="dialog"] a[href]']) {
    assert.ok(
      baseBlock.includes(selector),
      `touch-callout suppression must cover ${selector}`
    );
  }
  const reducedMotionMatch = css.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*$/);
  assert.ok(reducedMotionMatch, 'index.css must keep prefers-reduced-motion block');
  const reducedBlock = reducedMotionMatch[0];
  assert.ok(
    /button,\s*\[role="button"\],\s*a\[href\] \{\s*transition: none;\s*\}/.test(reducedBlock),
    'reduced motion must reset transition on a[href]'
  );
  assert.ok(
    /a\[href\]:active \{\s*transform: none;\s*\}/.test(reducedBlock),
    'reduced motion must reset transform on a[href]:active'
  );
  assert.ok(
    /\.reader-token-hit::before \{[\s\S]*?inset: 0;[\s\S]*?z-index: 2;/.test(css),
    'index.css must define .reader-token-hit::before with inset 0 and z-index 2'
  );
  assert.ok(
    /\.reader-token-hit::after \{[\s\S]*?inset: -4px -6px;[\s\S]*?z-index: 1;/.test(css),
    'index.css must define .reader-token-hit::after with inset -4px -6px and z-index 1'
  );

  // Layout.tsx: sidebar sync status is a focusable 44px button opening sync settings; listens for cross-page event.
  const layout = read('src/components/Layout.tsx');
  assert.ok(
    layout.includes("onClick={() => openSettingsAt('settings-section-sync')}"),
    'Layout sidebar status must open sync settings on click'
  );
  assert.ok(
    layout.includes('zhongwen5-open-sync-settings') &&
      layout.includes("addEventListener('zhongwen5-open-sync-settings'") &&
      layout.includes("removeEventListener('zhongwen5-open-sync-settings'"),
    'Layout must listen for zhongwen5-open-sync-settings and clean up'
  );
  assert.ok(
    layout.includes('const syncDetailText = cloudEmail'),
    'Layout must compute one shared syncDetailText string'
  );
  const collapsedSyncIdx = layout.indexOf('aria-label={`Storage and sync: ${syncDetailText}. Open settings`}');
  assert.ok(collapsedSyncIdx !== -1, 'Layout sidebar status must expose descriptive aria-label');
  assert.ok(
    layout.includes('className="w-full px-2 py-2 min-h-[44px] border-t border-[var(--border)] flex items-center justify-center shrink-0 hover:bg-[var(--surface-muted)] transition-colors"'),
    'Layout collapsed sidebar status must be a min-h-[44px] button'
  );
  assert.ok(
    layout.includes('className="w-full px-4 py-2 min-h-[44px] border-t border-[var(--border)] flex items-center gap-2 text-[0.6875rem] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors shrink-0 text-left"'),
    'Layout expanded sidebar status must be a min-h-[44px] button'
  );

  // Dashboard.tsx: sync indicator is a 44px button dispatching the sync-settings event; queued gloss is unclamped.
  const dashboard = read('src/pages/Dashboard.tsx');
  assert.ok(
    dashboard.includes('className="min-h-[44px] inline-flex items-center gap-1.5 px-2 -ml-2 rounded-lg hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors text-left"'),
    'Dashboard sync indicator must be a min-h-[44px] button'
  );
  assert.ok(
    dashboard.includes('aria-label={`${syncTitle}. Open sync and storage settings`}') &&
      dashboard.includes("window.dispatchEvent(new Event('zhongwen5-open-sync-settings'))"),
    'Dashboard sync indicator must dispatch zhongwen5-open-sync-settings with descriptive aria-label'
  );
  assert.ok(
    dashboard.includes('text-xs text-[var(--ink)] leading-snug break-words') &&
      !dashboard.includes('line-clamp-2'),
    'Dashboard queued word gloss must remove line-clamp-2 for touch readability'
  );

  // ReaderPage.tsx: token hit expanders, 44px Study tokens, readable sandhi callout & origin disclosure.
  const reader = read('src/pages/ReaderPage.tsx');
  assert.ok(
    reader.includes('relative z-[1] font-editorial-zh'),
    'Reader Book prose container must create a shared relative z-[1] stacking context'
  );
  assert.ok(
    reader.includes('relative z-[2] inline-flex items-center justify-center align-baseline'),
    'Reader Book sentence focus badge must sit at relative z-[2] above token expanders'
  );
  assert.ok(
    reader.includes('group relative inline-flex flex-col items-center align-bottom reader-token-hit min-w-[32px] min-h-[44px] justify-end px-[3px]'),
    'Reader Book tokens must not create per-token z-[1] stacking contexts and must use reader-token-hit min-w-[32px] min-h-[44px]'
  );
  assert.ok(
    reader.includes('min-w-[44px] min-h-[44px] justify-center px-1 py-0.5 rounded-lg'),
    'Reader Study tokens must have a genuine 44x44 hit box'
  );
  assert.ok(
    reader.includes('Tone sandhi: {selected.token.pinyin} → {selected.token.sandhi}'),
    'Reader inspector must expose readable Tone sandhi callout'
  );
  assert.ok(
    reader.includes('const [expandedOriginChar, setExpandedOriginChar] = useState<string | null>(null)') &&
      reader.includes('aria-expanded={expandedOriginChar === o.char}') &&
      reader.includes('setExpandedOriginChar(null)'),
    'Reader Books 1-4 origin pills must be interactive 44px disclosures reset on token change'
  );

  // DiagnosticPage.tsx: visible provenance badge, descriptive audio aria-label & unclamped tile gloss.
  const diag = read('src/pages/DiagnosticPage.tsx');
  assert.ok(
    diag.includes('B{item.book}·L{item.lesson}') &&
      diag.includes('px-1.5 py-0.5 rounded bg-[var(--surface-muted)] text-[0.6875rem] font-mono text-[var(--ink-muted)] shrink-0'),
    'Diagnostic catalog tiles must show a visible provenance badge'
  );
  assert.ok(
    diag.includes('aria-label={`Hear ${item.char}, ${item.pinyin}, Book ${item.book} Lesson ${item.lesson}`}') &&
      !diag.includes('title="Hear pronunciation"'),
    'Diagnostic tile Hanzi button must use a descriptive aria-label'
  );
  assert.ok(
    diag.includes('text-[0.6875rem] text-[var(--ink-muted)] leading-snug break-words mt-2') &&
      !diag.includes('line-clamp-2'),
    'Diagnostic tile gloss must remove line-clamp-2'
  );

  // Full src/ 11px floor sweep.
  const sub11Pattern = /text-\[0\.(5\d*|6[0-7]\d*|68[0-6]\d*)rem\]|text-\[([0-9]|10)px\]/;
  const walk = (dirRel) => {
    const dirUrl = new URL(`../${dirRel}/`, import.meta.url);
    const out = [];
    for (const entry of readdirSync(dirUrl, { withFileTypes: true })) {
      const childRel = `${dirRel}/${entry.name}`;
      if (entry.isDirectory()) out.push(...walk(childRel));
      else if (/\.(ts|tsx|css)$/.test(entry.name)) out.push(childRel);
    }
    return out;
  };
  const srcFiles = walk('src');
  assert.ok(srcFiles.length > 0, 'src sweep must discover source files');
  for (const rel of srcFiles) {
    const source = read(rel);
    const match = source.match(sub11Pattern);
    assert.equal(
      match,
      null,
      `${rel} must not contain sub-11px text classes (${match ? match[0] : ''})`
    );
  }
});

test('Wave A: phone audio reliability helpers, guarded speech synthesis & voice test controls', async () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const audioSrc = read('src/lib/audio.ts');
  const audioMod = await import('../src/lib/audio.ts');

  assert.ok(audioMod.NOVELTY_VOICE_HINTS.includes('eddy'), 'novelty voice hints include Eddy');
  assert.ok(audioMod.NOVELTY_VOICE_HINTS.includes('flo'), 'novelty voice hints include Flo');
  assert.equal(typeof audioMod.pickZhVoiceFromList, 'function');
  const voices = [
    { name: 'Samantha', lang: 'en-US', localService: true },
    { name: 'Eddy (Chinese (China mainland))', lang: 'zh_CN', localService: true },
    { name: 'Flo (Chinese (China mainland))', lang: 'zh_CN', localService: true },
    { name: 'Tingting', lang: 'zh_CN', localService: true },
    { name: 'Li-Mu', lang: 'zh_CN', localService: true },
    { name: 'Microsoft Xiaoxiao Online', lang: 'zh-CN', localService: false },
  ];
  assert.equal(audioMod.pickZhVoiceFromList(voices, 'female')?.name, 'Tingting');
  assert.equal(audioMod.pickZhVoiceFromList(voices, 'male')?.name, 'Li-Mu');
  assert.equal(
    audioMod.pickZhVoiceFromList([voices[0], voices[5]], 'female')?.name,
    'Microsoft Xiaoxiao Online'
  );
  assert.equal(audioMod.pickZhVoiceFromList([voices[0]], 'female'), null);
  assert.equal(audioMod.getMandarinVoiceCount(), 0, 'voice count is safe without window');
  assert.equal(audioMod.shouldAttemptRemoteClip(''), false);
  assert.equal(
    audioMod.shouldAttemptClipForBase('l1-m1', '/audio', false, false, false),
    false,
    'default /audio must wait for local probe confirmation before async fetch'
  );
  assert.equal(
    audioMod.shouldAttemptClipForBase('l1-m1', 'https://cdn.example/audio', true, false, false),
    true,
    'explicit VITE_AUDIO_BASE_URL may attempt immediately'
  );
  assert.equal(
    audioMod.shouldAttemptClipForBase('l1-m1', '/audio', false, true, false),
    true,
    'default /audio may attempt once local probe confirms audio content-type'
  );
  assert.equal(
    audioMod.shouldAttemptClipForBase('l1-m1', 'https://cdn.example/audio', true, true, true),
    false,
    'unavailable audio base must short-circuit synchronously'
  );
  assert.equal(await audioMod.probeLocalAudioAvailability(''), false);
  assert.equal(typeof audioMod.emitAudioError, 'function');
  assert.equal(typeof audioMod.unlockMobileAudio, 'function');
  assert.equal(typeof audioMod.isAppleWebKit(), 'boolean');

  assert.ok(audioSrc.includes('AUDIO_ERROR_EVENT'), 'audio.ts defines a global audio error event');
  assert.ok(audioSrc.includes('silentOnAutoplayBlock'), 'audio options support silentOnAutoplayBlock');
  assert.ok(audioSrc.includes('new CustomEvent'), 'audio errors are emitted as CustomEvent');
  assert.ok(
    audioSrc.includes('didCancelSpeech && isAppleWebKit() ? 50 : 0'),
    'Apple WebKit waits 50ms only when a previous utterance was canceled'
  );
  assert.ok(audioSrc.includes('speechSynthesis.resume()'), 'speechSynthesis resumes when paused');
  assert.ok(audioSrc.includes('isAppleWebKit() ? 1.0'), 'Apple WebKit pins pitch to 1.0');
  assert.ok(
    !audioSrc.includes("new SpeechSynthesisUtterance(' ')"),
    'unlockMobileAudio must not queue a dummy SpeechSynthesisUtterance'
  );
  assert.ok(audioSrc.includes('4500'), 'speech start watchdog is 4500ms');
  assert.ok(audioSrc.includes('if (window.speechSynthesis.speaking)'), 'watchdog accepts speaking engine');
  assert.ok(!audioSrc.includes('el.crossOrigin ='), 'remote clips must not force crossOrigin');

  const review = read('src/pages/ReviewPage.tsx');
  assert.ok(
    (review.match(/silentOnAutoplayBlock: true/g) || []).length >= 2,
    'ReviewPage auto playback calls must suppress autoplay-block toasts'
  );

  const layout = read('src/components/Layout.tsx');
  for (const needle of [
    'AUDIO_ERROR_EVENT',
    'unlockMobileAudio',
    'getMandarinVoiceCount',
    'Test Voice',
    'Dismiss',
    'Test Mandarin Voice',
    'kb-open:hidden',
    'immersive:hidden',
    'var(--main-left-offset)',
  ]) {
    assert.ok(layout.includes(needle), `Layout must include ${needle}`);
  }
  assert.ok(
    !layout.includes('md:flex-row') && !layout.includes('md:hidden') && !layout.includes('md:h-screen'),
    'Layout must not reintroduce md: viewport layout toggles'
  );
});

test('Wave A: Hanzi Lab per-word example sentences cover every Book 5 compound & character + Zaoju preview', async () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const { COMPOUND_EXAMPLE_SENTENCES } = await import('../src/data/compoundExampleSentences.ts');
  const {
    getWordExampleSentence,
    hasDirectWordSentence,
    getWordPinyin,
    getWordTones,
  } = await import('../src/lib/hanziWordSentences.ts');

  const compounds = new Set();
  const chars = new Set();
  for (const lesson of ALL_LESSONS) {
    for (const h of [...lesson.hanzi, ...(lesson.readingHanzi ?? [])]) {
      chars.add(h.char);
      for (const comp of h.compounds ?? []) compounds.add(comp.word);
    }
  }
  assert.ok(compounds.size >= 481, `expected >= 481 unique Book 5 compounds, got ${compounds.size}`);
  assert.ok(chars.size >= 226, `expected >= 226 unique Book 5 characters, got ${chars.size}`);

  for (const [word, sentence] of Object.entries(COMPOUND_EXAMPLE_SENTENCES)) {
    assert.ok(sentence.includes(word), `curated sentence for ${word} must contain the exact word`);
    assert.ok(
      (sentence.match(/\p{Script=Han}/gu) ?? []).length >= 6,
      `curated sentence for ${word} must be a full sentence`
    );
  }

  for (const word of compounds) {
    const hit = getWordExampleSentence(word, { fallbackChar: false });
    assert.ok(hit, `missing direct example sentence for compound ${word}`);
    assert.ok(hit.sentence.includes(word), `sentence for ${word} must contain the word verbatim`);
    assert.ok(hit.pinyin.length > 0 && hit.sentencePinyin.length > 0);
  }
  for (const ch of chars) {
    const hit = getWordExampleSentence(ch, { fallbackChar: false });
    assert.ok(hit, `missing direct example sentence for character ${ch}`);
    assert.ok(hit.sentence.includes(ch));
    assert.ok(hasDirectWordSentence(ch));
  }

  const fallback = getWordExampleSentence('龘超', { lessonId: 'lesson-1' });
  assert.ok(fallback && fallback.source === 'fallback-char' && fallback.sentence.includes('超'));
  assert.equal(getWordPinyin('超'), 'chāo');
  assert.deepEqual(getWordTones('超'), [1]);

  const hanziLab = read('src/pages/HanziLabPage.tsx');
  for (const needle of [
    'zaojuEntries?: ZaojuEntry[]',
    'hidden @[860px]:block',
    'entry.contentRect.width < 16',
    'getWordExampleSentence',
    'ToneColoredWord',
    'lintZaojuSentence',
    'db.zaojuEntries.add',
    "logStudyActivity('zaoju-' + activeLesson.id, 'output', 20, 3)",
    'toggleZaojuPinToFsrs',
    'deleteZaojuEntry',
    'previewWord',
  ]) {
    assert.ok(hanziLab.includes(needle), `HanziLabPage must include ${needle}`);
  }
  assert.equal(
    (hanziLab.match(/id="hanzi-pinyin-input"/g) || []).length,
    1,
    'HanziLab must keep a single always-mounted pinyin input'
  );
  assert.equal(
    (hanziLab.match(/id="hanzi-preview-zaoju-input"/g) || []).length,
    1,
    'HanziLab must keep a single always-mounted zaoju input'
  );
  const zaojuIdx = hanziLab.indexOf('id="hanzi-preview-zaoju-input"');
  const zaojuChunk = hanziLab.slice(zaojuIdx, zaojuIdx + 750);
  assert.ok(
    zaojuChunk.includes('inputMode="text"') &&
      zaojuChunk.includes('enterKeyHint="done"') &&
      zaojuChunk.includes('lang="zh-CN"') &&
      zaojuChunk.includes('text-base'),
    'HanziLab zaoju input must set inputMode="text", enterKeyHint="done", lang="zh-CN", and text-base (16px)'
  );

  const app = read('src/App.tsx');
  assert.ok(app.includes('zaojuEntries={zaojuEntries.filter((e) => !e.deletedAt)}'));

  const sentencesSrc = read('src/lib/hanziWordSentences.ts');
  assert.ok(!/^\s*(window|document)\./m.test(sentencesSrc), 'hanziWordSentences must be Node-safe');
});

test('Wave B: low-scroll focus UX across LessonPicker, Layout, Dashboard, Reader, Workshop, Diagnostic & HanziLab', () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

  // LessonPicker: compact mobile Prev/Select/Next bar + single-row scrollable md+ strips.
  const picker = read('src/components/LessonPicker.tsx');
  for (const needle of [
    'ALL_LESSONS',
    'ChevronLeft',
    'ChevronRight',
    'md:hidden',
    'aria-label="Select lesson"',
    'aria-label="Previous lesson"',
    'aria-label="Next lesson"',
    '<optgroup key={unit.id} label={unit.titleZh}>',
    'flex-nowrap overflow-x-auto scrollbar-none',
    'shrink-0 whitespace-nowrap',
  ]) {
    assert.ok(picker.includes(needle), `LessonPicker must include ${needle}`);
  }
  const selectIdx = picker.indexOf('aria-label="Select lesson"');
  const selectChunk = picker.slice(selectIdx, selectIdx + 500);
  assert.ok(
    selectChunk.includes('min-h-[44px]') &&
      selectChunk.includes('text-base') &&
      selectChunk.includes('flex-1 min-w-0') &&
      selectChunk.includes('<optgroup'),
    'LessonPicker mobile select must be 44px tall with base 16px text and unit optgroups'
  );
  assert.ok(
    picker.indexOf('aria-label="Previous lesson"') < selectIdx &&
      picker.indexOf('aria-label="Next lesson"') > selectIdx,
    'LessonPicker mobile bar must place Prev and Next around the lesson select'
  );

  // Layout: tighter vertical rhythm while preserving xl max widths.
  const layout = read('src/components/Layout.tsx');
  assert.ok(layout.includes('py-3 sm:py-4'), 'Layout immersive main must use py-3 sm:py-4');
  assert.ok(layout.includes('py-3 sm:py-5'), 'Layout standard main must use py-3 sm:py-5');
  assert.ok(
    layout.includes('xl:max-w-[1120px]') && layout.includes('xl:max-w-[1200px]'),
    'Layout must keep wide xl canvases'
  );

  // Dashboard: focus-first view switcher, hidden-not-unmounted panels, Book 5 resets view.
  const dash = read('src/pages/Dashboard.tsx');
  assert.ok(
    dash.includes('const [dashboardView, setDashboardView] = useState<"lessons" | "progress">("lessons")'),
    'Dashboard must default to the lessons/review view'
  );
  assert.ok(
    dash.includes('aria-label="Dashboard sections"') &&
      dash.includes('role="tablist"'),
    'Dashboard must expose a section switcher tablist'
  );
  assert.ok(
    dash.includes('Lessons & Review') && dash.includes('Progress & Series'),
    'Dashboard switcher must label both views'
  );
  assert.ok(
    dash.includes('dashboardView === "progress" ? "" : "hidden"') &&
      dash.includes('dashboardView === "lessons" ? "" : "hidden"'),
    'Dashboard must hide inactive panels with CSS instead of unmounting them'
  );
  const book5BranchIdx = dash.indexOf('if (b === 5)');
  const book5Branch = dash.slice(book5BranchIdx, book5BranchIdx + 450);
  assert.ok(
    book5BranchIdx !== -1 &&
      book5Branch.indexOf("setDashboardView('lessons')") !== -1 &&
      book5Branch.indexOf("setDashboardView('lessons')") <
        book5Branch.indexOf("getElementById('book5-curriculum')"),
    'Dashboard Book 5 shelf click must switch to lessons view before scrolling to #book5-curriculum'
  );

  // Reader: compact picker, tighter spacing, collapsible reference sheet.
  const reader = read('src/pages/ReaderPage.tsx');
  const readerPickerIdx = reader.indexOf('<LessonPicker');
  assert.ok(
    reader.slice(readerPickerIdx, readerPickerIdx + 80).includes('compact'),
    'Reader must pass compact to LessonPicker'
  );
  assert.ok(reader.includes('<div className="space-y-3.5">'), 'Reader root must use space-y-3.5');
  assert.ok(
    reader.includes(
      'Lesson Reference · {lesson.hanzi.length} 生字 · {lesson.vocab.length} 词语 · Bridge'
    ),
    'Reader reference summary must show the compact Lesson Reference label'
  );
  const refSummaryIdx = reader.indexOf('Lesson Reference · {lesson.hanzi.length}');
  const refDetailsStart = reader.lastIndexOf('<details', refSummaryIdx);
  const refDetailsEnd = reader.indexOf('</details>', refSummaryIdx);
  assert.ok(
    refDetailsStart !== -1 &&
      reader.slice(refDetailsStart, refSummaryIdx).includes('min-h-[44px]') &&
      reader.slice(refDetailsStart, refSummaryIdx).includes('overflow-hidden') &&
      refDetailsEnd !== -1 &&
      reader.slice(refSummaryIdx, refDetailsEnd).includes('End-of-lesson reference sheet'),
    'Reader must wrap the end-of-lesson reference sheet in a closed-by-default collapsible <details>'
  );

  // Workshop: compact picker, scrollable sub-nav, zaoju focus switcher on <lg.
  const workshop = read('src/pages/WorkshopPage.tsx');
  assert.ok(workshop.includes('<div className="space-y-3.5">'), 'Workshop root must use space-y-3.5');
  const workshopPickerIdx = workshop.indexOf('<LessonPicker');
  assert.ok(
    workshop.slice(workshopPickerIdx, workshopPickerIdx + 80).includes('compact'),
    'Workshop must pass compact to LessonPicker'
  );
  assert.ok(
    workshop.includes('flex-nowrap overflow-x-auto scrollbar-none max-w-full'),
    'Workshop sub-nav tabs must be single-row horizontally scrollable'
  );
  assert.ok(
    workshop.includes('const [zaojuMobilePane, setZaojuMobilePane] = useState<"write" | "notebook">("write")'),
    'Workshop zaoju mobile pane state must default to write'
  );
  assert.ok(
    workshop.includes('aria-label="Zaoju workspace panes"') &&
      workshop.includes('className="lg:hidden grid grid-cols-2'),
    'Workshop zaoju panes must expose a <lg focus tablist'
  );
  assert.ok(
    workshop.includes('Write 造句') &&
      workshop.includes('Saved Notebook (${formatCount(activeZaojuEntries.length)})'),
    'Workshop zaoju switcher must label both panes'
  );
  assert.ok(
    workshop.includes('zaojuMobilePane === "write" ? "" : "hidden lg:block"') &&
      workshop.includes('zaojuMobilePane === "notebook" ? "" : "hidden lg:block"'),
    'Workshop zaoju panes must stay mounted and hide via CSS on <lg'
  );
  assert.ok(
    workshop.includes('flex flex-nowrap sm:flex-wrap overflow-x-auto scrollbar-none gap-1.5 pb-1'),
    'Workshop target-word prompt chips must scroll horizontally on phones'
  );

  // Diagnostic: tighter header + snap-x horizontal volume strip on phones.
  const diag = read('src/pages/DiagnosticPage.tsx');
  assert.ok(diag.includes('<div className="space-y-3.5">'), 'Diagnostic root must use space-y-3.5');
  assert.ok(diag.includes('p-3.5 sm:p-5'), 'Diagnostic header summary card must use compact padding');
  assert.ok(
    diag.includes(
      'flex overflow-x-auto gap-2.5 pb-1 -mx-1 px-1 snap-x md:grid md:grid-cols-2 lg:grid-cols-4 md:overflow-visible md:mx-0 md:px-0'
    ),
    'Diagnostic Books 1-4 volume strip must be a snap-x horizontal strip on <md'
  );
  assert.ok(
    diag.includes('min-w-[220px] snap-start md:min-w-0 shrink-0'),
    'Diagnostic volume cards must be 220px snap-start cards on phones'
  );

  // HanziLab: desktop right-pane switcher, collapsible compounds, contrast view switcher.
  const hanziLab = read('src/pages/HanziLabPage.tsx');
  assert.ok(
    hanziLab.includes('const [desktopRightTab, setDesktopRightTab] = useState<"preview" | "details">("preview")'),
    'HanziLab desktop right pane must default to preview'
  );
  assert.ok(
    hanziLab.includes('aria-label="Character pane"') &&
      hanziLab.includes('hidden @[860px]:grid'),
    'HanziLab must expose a desktop right-pane switcher at the 860px container threshold'
  );
  assert.ok(
    hanziLab.includes('Words & 造句') && hanziLab.includes('Components & Pinyin'),
    'HanziLab character pane switcher must label both panes'
  );
  assert.ok(
    hanziLab.includes('desktopRightTab === "details" ? "@[860px]:block" : "@[860px]:hidden"') &&
      hanziLab.includes('desktopRightTab === "preview" ? "@[860px]:block" : "@[860px]:hidden"'),
    'HanziLab right panes must toggle visibility via CSS without unmounting either panel'
  );
  assert.ok(
    hanziLab.includes('const [contrastView, setContrastView] = useState<"quiz" | "reference">("quiz")') &&
      hanziLab.includes('aria-label="Contrast Trainer view"'),
    'HanziLab Contrast Trainer must expose a Quick Quiz / Reference Cards view switcher'
  );
  assert.ok(
    hanziLab.includes('Quick Quiz') && hanziLab.includes('Reference Cards'),
    'HanziLab Contrast Trainer switcher must label both views'
  );
  const compoundsFirstIdx = hanziLab.indexOf('All Lesson Compounds · 本课词语网');
  const compoundsIdx =
    compoundsFirstIdx === -1
      ? -1
      : hanziLab.indexOf('All Lesson Compounds · 本课词语网', compoundsFirstIdx + 1);
  const compoundsDetailsIdx = hanziLab.lastIndexOf('<details', compoundsIdx);
  assert.ok(
    compoundsIdx !== -1 &&
      compoundsDetailsIdx !== -1 &&
      hanziLab.slice(compoundsDetailsIdx, compoundsIdx).includes('min-h-[44px]') &&
      hanziLab.slice(compoundsDetailsIdx, compoundsIdx).includes('overflow-hidden') &&
      hanziLab.indexOf('</details>', compoundsIdx) !== -1,
    'HanziLab Word-Web all-lesson compounds card must be a closed-by-default collapsible <details>'
  );
  assert.equal(
    (hanziLab.match(/id="hanzi-pinyin-input"/g) || []).length,
    1,
    'HanziLab must keep a single always-mounted pinyin input'
  );
  assert.equal(
    (hanziLab.match(/id="hanzi-preview-zaoju-input"/g) || []).length,
    1,
    'HanziLab must keep a single always-mounted zaoju input'
  );

  // Scoped components must not introduce sub-11px text utilities.
  const sub11px = /text-\[(?:[0-9]|10|11)px\]|text-\[0\.(?:5|6|5625|625|63|64|65|66|67|68|69)rem\]/;
  for (const rel of [
    'src/components/LessonPicker.tsx',
    'src/components/Layout.tsx',
    'src/pages/Dashboard.tsx',
    'src/pages/ReaderPage.tsx',
    'src/pages/WorkshopPage.tsx',
    'src/pages/DiagnosticPage.tsx',
    'src/pages/HanziLabPage.tsx',
  ]) {
    assert.ok(!sub11px.test(read(rel)), `${rel} must not use sub-11px text classes`);
  }
});

test('Apple Fluid UI, Editorial Design & Animation Craft invariants: fluid physics, glass materials, poetry unblur & 米字格', async () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const { rubberbandOffset, projectMomentum, computePointerVelocity } = await import(
    '../src/lib/fluidPhysics.ts'
  );

  // Rubber-band resistance: neutral at rest, strictly damped, monotonic, and safe on bad dimensions.
  assert.equal(rubberbandOffset(0, 240), 0, 'zero overshoot must produce zero offset');
  const rb100 = rubberbandOffset(-100, 240, 0.35);
  const rb200 = rubberbandOffset(-200, 240, 0.35);
  assert.ok(rb100 < 0, 'negative overshoot must stay negative');
  assert.ok(Math.abs(rb100) < 100, 'rubber-band offset must be strictly damped below raw overshoot');
  assert.ok(
    Math.abs(rb200) > Math.abs(rb100),
    'rubber-band offset must grow monotonically with overshoot'
  );
  for (const badDimension of [0, -240, NaN, Infinity]) {
    assert.equal(
      rubberbandOffset(-100, badDimension, 0.35),
      0,
      `dimension ${badDimension} must be safe`
    );
  }
  assert.equal(rubberbandOffset(NaN, 240, 0.35), 0, 'NaN overshoot must be safe');
  assert.equal(rubberbandOffset(-100, 240, 0), 0, 'non-positive constant must be safe');

  // Momentum projection: zero at rest, large for fast flicks, sign-preserving.
  assert.equal(projectMomentum(0), 0);
  assert.ok(projectMomentum(1000, 0.998) > 400, 'fast flick must project a long glide');
  assert.ok(projectMomentum(-500, 0.992) < 0, 'projection must preserve velocity direction');

  // Pointer velocity: px/s from samples inside the window, ignoring stale samples outside it.
  const fresh = computePointerVelocity(
    [
      { y: 0, t: 0 },
      { y: 10, t: 50 },
      { y: 30, t: 100 },
    ],
    100
  );
  assert.ok(Math.abs(fresh - 300) < 1e-6, `expected 300 px/s from fresh samples, got ${fresh}`);
  const stale = computePointerVelocity(
    [
      { y: 0, t: 0 },
      { y: 100, t: 900 },
      { y: 125, t: 1000 },
    ],
    100
  );
  assert.ok(
    Math.abs(stale - 250) < 1e-6,
    `stale samples outside windowMs must be ignored (expected 250 px/s, got ${stale})`
  );
  const mixed = computePointerVelocity(
    [
      { y: 0, t: 0 },
      { y: 100, t: 1000 },
      { y: 110, t: 1050 },
    ],
    100
  );
  assert.ok(Math.abs(mixed - 200) < 1e-6, `expected 200 px/s from in-window samples, got ${mixed}`);
  assert.equal(computePointerVelocity([{ y: 5, t: 100 }], 100), 0);

  // index.css: motion tokens, glass/editorial materials, enter/exit animations & accessibility fallbacks.
  const css = read('src/index.css');
  for (const needle of [
    '--ease-in-out',
    '--glass-bg',
    '--glass-edge',
    '.studio-glass',
    '.editorial-sheet',
    '.popover-enter',
    '.sheet-popover-enter',
    '.toast-enter',
    '.panel-reveal',
    '.card-swap-enter',
    '.bar-slide-up',
    '.poetry-revealed-char',
  ]) {
    assert.ok(css.includes(needle), `index.css must define ${needle}`);
  }
  assert.ok(
    !/will-change:\s*transform,\s*width,\s*height/.test(css),
    'index.css must not use layout-triggering will-change: transform, width, height'
  );
  const reducedMotionBlock = css.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*$/);
  assert.ok(
    reducedMotionBlock && reducedMotionBlock[0].includes('reduced-fade'),
    'prefers-reduced-motion block must use reduced-fade'
  );
  const reducedTransparencyBlock = css.match(
    /@media \(prefers-reduced-transparency: reduce\) \{[\s\S]*?\n\}/
  );
  assert.ok(
    reducedTransparencyBlock && reducedTransparencyBlock[0].includes('.studio-glass'),
    'prefers-reduced-transparency must cover .studio-glass'
  );

  // Sheet.tsx: fluid drag physics, CSS translate offset, enter/exit lifecycle, dimmed backdrop blur.
  const sheet = read('src/components/Sheet.tsx');
  for (const needle of [
    '../lib/fluidPhysics.ts',
    'rubberbandOffset',
    'projectMomentum',
    'computePointerVelocity',
    'translate: `0 ${dragY}px`',
    'mounted',
    'entered',
    'backdrop-blur-[2px]',
  ]) {
    assert.ok(sheet.includes(needle), `Sheet.tsx must include ${needle}`);
  }

  // PoetryRecitationView.tsx: unified per-character button that unblurs via transforms, editorial sheet.
  const poetry = read('src/components/PoetryRecitationView.tsx');
  for (const needle of [
    'poetry-revealed-char',
    'poetry-frosted-mask',
    'editorial-sheet',
    'key="ruby"',
    'key="char"',
  ]) {
    assert.ok(poetry.includes(needle), `PoetryRecitationView.tsx must include ${needle}`);
  }

  // StrokeQuizCanvas.tsx: traditional 米字格 SVG guides behind the live strokes.
  const stroke = read('src/components/StrokeQuizCanvas.tsx');
  assert.ok(stroke.includes('viewBox="0 0 260 260"'), 'StrokeQuizCanvas must render 米字格 SVG guides');
  assert.equal(
    (stroke.match(/strokeDasharray="4 4"/g) || []).length,
    4,
    'StrokeQuizCanvas 米字格 guides must use 4 dashed center/diagonal lines'
  );

  // ReaderPage.tsx: popover/sheet enter curves and editorial sheet material.
  const reader = read('src/pages/ReaderPage.tsx');
  for (const needle of ['origin-top-right popover-enter', 'sheet-popover-enter', 'editorial-sheet']) {
    assert.ok(reader.includes(needle), `ReaderPage.tsx must include ${needle}`);
  }

  // Dashboard.tsx: lesson illustration hero, editorial sheet, display stat & non-conflicting chevron transition.
  const dashboard = read('src/pages/Dashboard.tsx');
  for (const needle of [
    'getLessonIllustrations',
    'editorial-sheet',
    'text-display-stat',
    'transition-[color,translate,transform]',
  ]) {
    assert.ok(dashboard.includes(needle), `Dashboard.tsx must include ${needle}`);
  }
  assert.ok(
    !dashboard.includes('transition-colors group-hover:translate-x-0.5 transition-transform'),
    'Dashboard.tsx chevron must not stack two conflicting transition-* utilities'
  );

  // ReviewPage.tsx & QuizPage.tsx: seal celebrations, card swap, glass edge bars.
  const review = read('src/pages/ReviewPage.tsx');
  const quiz = read('src/pages/QuizPage.tsx');
  for (const [name, src] of [
    ['ReviewPage.tsx', review],
    ['QuizPage.tsx', quiz],
  ]) {
    for (const needle of ['SealStamp', 'card-swap-enter', 'studio-glass-edge']) {
      assert.ok(src.includes(needle), `${name} must include ${needle}`);
    }
  }
  assert.ok(
    review.includes('bar-slide-up') && review.includes('panel-reveal'),
    'ReviewPage must animate the rating bar and inline reveals'
  );
  assert.ok(quiz.includes('editorial-sheet'), 'QuizPage must use the editorial sheet material');

  // WorkshopPage.tsx & DiagnosticPage.tsx: toast enter + per-item card swaps.
  const workshop = read('src/pages/WorkshopPage.tsx');
  const diagnostic = read('src/pages/DiagnosticPage.tsx');
  for (const [name, src] of [
    ['WorkshopPage.tsx', workshop],
    ['DiagnosticPage.tsx', diagnostic],
  ]) {
    for (const needle of ['toast-enter', 'card-swap-enter']) {
      assert.ok(src.includes(needle), `${name} must include ${needle}`);
    }
  }

  // Layout.tsx & PwaUpdateBanner.tsx: toast enter animation; App.tsx gates theme transition on ready.
  const layout = read('src/components/Layout.tsx');
  const pwaBanner = read('src/components/PwaUpdateBanner.tsx');
  assert.ok(layout.includes('toast-enter'), 'Layout.tsx must animate toasts with toast-enter');
  assert.ok(pwaBanner.includes('toast-enter'), 'PwaUpdateBanner.tsx must animate with toast-enter');
  const app = read('src/App.tsx');
  assert.ok(
    app.includes('if (hasAppliedThemeRef.current && ready && !prefersReduced)') &&
      app.includes("classList.add('theme-transitioning')") &&
      app.includes('}, [settings.theme, ready]);'),
    'App.tsx must gate theme-transitioning on ready'
  );
});

test('Hanzi Lab Guided Practice: directional stroke guide geometry, component puzzle builder, mastery meter, queue & UI invariants', async () => {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const {
    mapMedianPointToCanvas,
    buildStrokeGuideOverlay,
    formatComponentGlyph,
    inferHanziLayout,
    buildComponentPuzzle,
    computeHanziMastery,
    buildGuidedPracticeQueue,
  } = await import('../src/lib/hanziGuidedPractice.ts');
  const { getHanziLexemeId } = await import('../src/data/curriculum.ts');

  // 1. Node safety: pure helper module must have no top-level window/document access.
  const guidedSrc = read('src/lib/hanziGuidedPractice.ts');
  assert.ok(
    !/^\s*(window|document)\./m.test(guidedSrc),
    'hanziGuidedPractice.ts must stay Node-safe with no top-level window/document references'
  );

  // 2. mapMedianPointToCanvas: exact HanziWriter Positioner transform for size=280, padding=16.
  const near = (actual, expected, label) => {
    assert.ok(
      Math.abs(actual - expected) <= 1e-6,
      `${label}: expected ${expected}, got ${actual}`
    );
  };
  {
    const topLeft = mapMedianPointToCanvas(0, 900, 280, 16);
    near(topLeft.x, 16, 'map(0, 900).x');
    near(topLeft.y, 16, 'map(0, 900).y');
    const bottomRight = mapMedianPointToCanvas(1024, -124, 280, 16);
    near(bottomRight.x, 264, 'map(1024, -124).x');
    near(bottomRight.y, 264, 'map(1024, -124).y');
    const mid = mapMedianPointToCanvas(512, 388, 280, 16);
    near(mid.x, 140, 'map(512, 388).x');
    near(mid.y, 140, 'map(512, 388).y');
  }

  // 3. buildStrokeGuideOverlay: real 国 stroke medians produce valid directional geometry.
  const guoData = JSON.parse(read('public/hanzi-data/u56fd.json'));
  const overlay = buildStrokeGuideOverlay(guoData.medians, 0, 280, 16);
  assert.ok(overlay, 'buildStrokeGuideOverlay must return geometry for 国 stroke 0');
  assert.equal(overlay.strokeIndex, 0);
  assert.equal(overlay.totalStrokes, guoData.medians.length);
  assert.ok(overlay.pathD.startsWith('M '), 'pathD must begin with a move command');
  assert.ok(overlay.pathD.includes('L '), 'pathD must include line segments');
  for (const key of ['startX', 'startY', 'endX', 'endY', 'startAngleDeg', 'endAngleDeg']) {
    assert.ok(Number.isFinite(overlay[key]), `${key} must be finite`);
  }
  for (const key of ['startX', 'startY', 'endX', 'endY']) {
    assert.ok(
      overlay[key] >= 0 && overlay[key] <= 280,
      `${key} must lie within the 280px canvas, got ${overlay[key]}`
    );
  }
  assert.equal(buildStrokeGuideOverlay(null, 0, 280, 16), null, 'null medians must return null');
  assert.equal(buildStrokeGuideOverlay([], 0, 280, 16), null, 'empty medians must return null');
  assert.equal(buildStrokeGuideOverlay(guoData.medians, -1, 280, 16), null, 'negative strokeIndex must return null');
  assert.equal(
    buildStrokeGuideOverlay(guoData.medians, guoData.medians.length, 280, 16),
    null,
    'out-of-range strokeIndex must return null'
  );
  assert.equal(buildStrokeGuideOverlay(guoData.medians, 0.5, 280, 16), null, 'fractional strokeIndex must return null');
  assert.equal(buildStrokeGuideOverlay(guoData.medians, 0, 0, 16), null, 'zero size must return null');
  assert.equal(buildStrokeGuideOverlay(guoData.medians, 0, NaN, 16), null, 'NaN size must return null');
  assert.equal(
    buildStrokeGuideOverlay([[[100, 100]]], 0, 280, 16),
    null,
    'single-point median must return null'
  );

  // 4. formatComponentGlyph: strips gloss annotations, slashes and keeps override glyphs.
  assert.equal(formatComponentGlyph('丶/捺'), '丶');
  assert.equal(formatComponentGlyph('𠃓 (昜)'), '𠃓');
  assert.equal(formatComponentGlyph('毛/主'), '毛');
  assert.equal(formatComponentGlyph('卧/品'), '品');
  assert.equal(formatComponentGlyph('占/日'), '占');
  assert.equal(formatComponentGlyph('口 (mouth)'), '口');
  assert.equal(formatComponentGlyph('走'), '走');

  // 5. inferHanziLayout: spatial structure classification.
  assert.equal(inferHanziLayout(HANZI_BY_CHAR.get('超')), 'surround');
  assert.equal(inferHanziLayout(HANZI_BY_CHAR.get('市')), 'top-bottom');
  const leftRightItem =
    HANZI_BY_CHAR.get('静') ??
    HANZI_BY_CHAR.get('挺') ??
    Array.from(HANZI_BY_CHAR.values()).find((h) => inferHanziLayout(h) === 'left-right');
  assert.ok(leftRightItem, 'curriculum must contain a left-right structured Hanzi');
  assert.equal(inferHanziLayout(leftRightItem), 'left-right');

  // 6. buildComponentPuzzle: structural invariants across the entire Book 5 Hanzi set.
  const allBookHanzi = Array.from(HANZI_BY_CHAR.values());
  let validPuzzles = 0;
  for (const item of allBookHanzi) {
    const puzzle = buildComponentPuzzle(item, allBookHanzi);
    if (item.components.length >= 2) {
      assert.ok(puzzle, `${item.char} must produce a component puzzle`);
      assert.equal(
        puzzle.slots.length,
        item.components.length,
        `${item.char} puzzle must expose all ${item.components.length} authored component slots`
      );
      assert.ok(
        puzzle.choices.length >= puzzle.slots.length && puzzle.choices.length <= Math.max(5, puzzle.slots.length + 3),
        `${item.char} puzzle must offer ${puzzle.slots.length}-${Math.max(5, puzzle.slots.length + 3)} choices, got ${puzzle.choices.length}`
      );
      const choiceGlyphs = puzzle.choices.map((c) => c.glyph);
      assert.equal(
        new Set(choiceGlyphs).size,
        choiceGlyphs.length,
        `${item.char} puzzle choices must have unique glyphs`
      );
      for (const slot of puzzle.slots) {
        assert.ok(
          choiceGlyphs.includes(slot.glyph),
          `${item.char} puzzle must include target glyph ${slot.glyph} among choices`
        );
      }
      assert.ok(puzzle.contextMasked.includes('＿'), `${item.char} context must include a masked blank`);
      assert.ok(
        !puzzle.contextMasked.includes(item.char),
        `${item.char} masked context must not leak the target char`
      );
      validPuzzles += 1;
    } else {
      assert.equal(puzzle, null, `${item.char} with <2 components must return null puzzle`);
    }
  }
  const chao = HANZI_BY_CHAR.get('超');
  assert.ok(chao, 'curriculum must include 超');
  assert.deepEqual(
    buildComponentPuzzle(chao, allBookHanzi),
    buildComponentPuzzle(chao, allBookHanzi),
    'buildComponentPuzzle must be deterministic'
  );
  assert.ok(validPuzzles >= 200, `expected at least 200 valid Book 5 puzzles, got ${validPuzzles}`);

  // 7. computeHanziMastery: tier + progress progression.
  const unstarted = computeHanziMastery(undefined);
  assert.equal(unstarted.tier, 'unstarted');
  assert.equal(unstarted.progress, 0);
  const traced = computeHanziMastery(undefined, { trace: true });
  assert.equal(traced.tier, 'learning');
  assert.ok(traced.progress >= 0.35 && traced.progress < 1, `trace progress out of range: ${traced.progress}`);

  const makeWritingRecord = (stability) => {
    const base = createInitialRecord(getHanziLexemeId(chao));
    return {
      ...base,
      writingFsrsCard: { ...base.fsrsCard, stability },
    };
  };
  const record1 = makeWritingRecord(1.0);
  const learning = computeHanziMastery(record1);
  assert.equal(learning.tier, 'learning');
  assert.ok(learning.progress > 0.5 && learning.progress < 1, `learning progress out of range: ${learning.progress}`);
  const mastered = computeHanziMastery(record1, { recall: true });
  assert.equal(mastered.tier, 'mastered');
  const stable = computeHanziMastery(makeWritingRecord(2.5));
  assert.equal(stable.tier, 'mastered');
  assert.equal(stable.progress, 1);

  // 8. buildGuidedPracticeQueue: two-pass sequencing + mastery prioritization.
  assert.deepEqual(buildGuidedPracticeQueue([], new Map()), []);
  const lesson1 = ALL_LESSONS[0].hanzi;
  assert.ok(lesson1.length >= 3, 'Lesson 1 must contain enough Hanzi for guided practice');
  const queue = buildGuidedPracticeQueue(lesson1, new Map(), {
    focusChar: lesson1[1].char,
    maxChars: 3,
    distractorPool: allBookHanzi,
  });
  assert.ok(queue.length > 0, 'guided queue must not be empty');
  assert.equal(queue[0].item.char, lesson1[1].char, 'focus character must lead the queue');
  const firstRecallIdx = queue.findIndex((s) => s.kind === 'recall');
  assert.ok(firstRecallIdx > 0, 'Pass 2 recall must follow Pass 1 build/trace');
  for (let i = 0; i < firstRecallIdx; i += 1) {
    assert.notEqual(queue[i].kind, 'recall', 'no recall steps allowed before Pass 2');
  }
  for (let i = firstRecallIdx; i < queue.length; i += 1) {
    assert.equal(queue[i].kind, 'recall', 'Pass 2 must consist solely of recall steps');
  }
  const recallSteps = queue.slice(firstRecallIdx).filter((s) => s.kind === 'recall');
  assert.equal(recallSteps.length, 3, 'Pass 2 must recall exactly the 3 selected characters');
  const pass1Introduced = [];
  for (const step of queue.slice(0, firstRecallIdx)) {
    if (!pass1Introduced.includes(step.item.char)) pass1Introduced.push(step.item.char);
  }
  assert.deepEqual(
    recallSteps.map((s) => s.item.char),
    pass1Introduced,
    'Pass 2 recall order must match first-seen Pass 1 character order'
  );

  const masteryMap = new Map();
  const masteredFirst = createInitialRecord(getHanziLexemeId(lesson1[0]));
  masteryMap.set(getHanziLexemeId(lesson1[0]), {
    ...masteredFirst,
    writingFsrsCard: { ...masteredFirst.fsrsCard, stability: 5 },
  });
  const prioritized = buildGuidedPracticeQueue(lesson1, masteryMap, {
    maxChars: 2,
    distractorPool: allBookHanzi,
  });
  const prioritizedChars = [];
  for (const step of prioritized) {
    if (!prioritizedChars.includes(step.item.char)) prioritizedChars.push(step.item.char);
  }
  assert.equal(prioritizedChars.length, 2, 'queue must select exactly maxChars characters');
  assert.ok(
    !prioritizedChars.includes(lesson1[0].char),
    'mastered character must not be selected ahead of unstarted characters'
  );

  // 9. CSS, component & page invariants.
  const css = read('src/index.css');
  for (const token of [
    '--mastery-gold',
    '--mastery-gold-border',
    '--mastery-gold-soft',
    '--mastery-gold-text',
    '@keyframes stroke-guide-flow',
    '.stroke-guide-dash',
  ]) {
    assert.ok(css.includes(token), `src/index.css must include ${token}`);
  }
  const reducedMotionStart = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(reducedMotionStart >= 0, 'src/index.css must define a prefers-reduced-motion block');
  assert.ok(
    css.slice(reducedMotionStart).includes('.stroke-guide-dash'),
    '.stroke-guide-dash must be disabled inside prefers-reduced-motion'
  );

  const strokeGuideOverlay = read('src/components/StrokeGuideOverlay.tsx');
  for (const needle of ['pointer-events-none', 'buildStrokeGuideOverlay', 'stroke-guide-dash', 'aria-hidden="true"']) {
    assert.ok(strokeGuideOverlay.includes(needle), `StrokeGuideOverlay.tsx must include ${needle}`);
  }

  const buildStep = read('src/components/GuidedBuildStep.tsx');
  for (const needle of ['editorial-sheet', 'panel-reveal', 'playMandarinAudio', "setStatus('idle')"]) {
    assert.ok(buildStep.includes(needle), `GuidedBuildStep.tsx must include ${needle}`);
  }

  const traceStep = read('src/components/GuidedTraceStep.tsx');
  for (const needle of [
    'StrokeGuideOverlay',
    'recordStrokePracticeResult',
    'shouldBlockNonPenEvent',
    'ResizeObserver',
    'entry.contentRect.width < 16',
    'mistakesRef.current',
  ]) {
    assert.ok(traceStep.includes(needle), `GuidedTraceStep.tsx must include ${needle}`);
  }

  const session = read('src/components/GuidedHanziSession.tsx');
  for (const needle of [
    'GuidedBuildStep',
    'GuidedTraceStep',
    'SealStamp',
    'stopAllAudio',
    'studio-glass-edge',
    'card-swap-enter',
    'editorial-sheet',
  ]) {
    assert.ok(session.includes(needle), `GuidedHanziSession.tsx must include ${needle}`);
  }

  const hanziLab = read('src/pages/HanziLabPage.tsx');
  for (const needle of [
    'GuidedHanziSession',
    'StrokeGuideOverlay',
    'buildGuidedPracticeQueue',
    'computeHanziMastery',
    '--mastery-gold-border',
    'Guided Practice',
  ]) {
    assert.ok(hanziLab.includes(needle), `HanziLabPage.tsx must include ${needle}`);
  }

  // Forbidden patterns sweep across all Stage B2 source files.
  const forbiddenSweep = [
    'src/lib/hanziGuidedPractice.ts',
    'src/components/StrokeGuideOverlay.tsx',
    'src/components/GuidedBuildStep.tsx',
    'src/components/GuidedTraceStep.tsx',
    'src/components/GuidedHanziSession.tsx',
    'src/pages/HanziLabPage.tsx',
  ];
  const forbiddenPatterns = [
    [
      'sub-11px text class',
      /text-\[(?:[0-9]|10|11)px\]|text-\[0\.(?:5|6|5625|625|63|64|65|66|67|68|69)rem\]/,
    ],
    ['animate-pulse', /animate-pulse/],
    ['transition-all', /transition-all/],
    ['transition: all', /transition:\s*all/],
    ['scale(0)', /scale\(0\)/],
  ];
  for (const rel of forbiddenSweep) {
    const src = read(rel);
    for (const [label, re] of forbiddenPatterns) {
      assert.ok(!re.test(src), `${rel} must not contain forbidden pattern: ${label}`);
    }
  }
});
