import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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
} from '../src/data/curriculum.ts';
import {
  buildDailyQueue,
  computeFourStrands,
  createInitialRecord,
  gradeRecord,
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
import { getWordVisualCue, VISUAL_CUE_COUNT } from '../src/data/wordVisuals.ts';
import {
  alignExampleRuby,
  buildPatternRuby,
  splitPinyinSyllables,
} from '../src/lib/grammarHighlight.ts';
import { scorePronunciation, extractHanzi } from '../src/lib/pronunciation.ts';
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
