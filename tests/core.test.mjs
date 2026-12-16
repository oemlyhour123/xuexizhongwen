import assert from 'node:assert/strict';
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
  charIndexFromFraction,
  computeActiveTokenIndex,
  firstSpokenTokenIndex,
} from '../src/lib/karaoke.ts';
import {
  matchToneNumberedPinyin,
  numberedToMarkedPinyin,
  shouldShowPinyin,
} from '../src/lib/pinyinTools.ts';
import {
  computeQuizResult,
  createRng,
  hashString,
  isAnswerCorrect,
  normalizeQuizAnswer,
  quizRatingForScore,
  shuffleSeeded,
} from '../src/lib/quizEngine.ts';
import {
  ALL_QUIZZES,
  LESSON_QUIZZES,
  QUIZ_BY_ID,
  REVIEW_QUIZZES,
  getQuizById,
  shiftPinyinTone,
} from '../src/data/quizBank.ts';
import { lintZaojuSentence } from '../src/lib/zaojuLinter.ts';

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

test('quiz bank covers every lesson and review with valid, auto-gradable questions', () => {
  assert.equal(LESSON_QUIZZES.length, ALL_LESSONS.length);
  assert.equal(REVIEW_QUIZZES.length, BOOK5_REVIEWS.length);
  assert.equal(ALL_QUIZZES.length, 17);
  assert.deepEqual(
    LESSON_QUIZZES.map((q) => q.lessonId),
    ALL_LESSONS.map((l) => l.id)
  );
  assert.deepEqual(
    REVIEW_QUIZZES.map((q) => q.reviewId),
    BOOK5_REVIEWS.map((r) => r.id)
  );

  const stripPunct = (s) =>
    [...s].filter((ch) => !/[\s，。！？、；：,.!?]/.test(ch)).sort().join('');

  for (const quiz of ALL_QUIZZES) {
    assert.equal(getQuizById(quiz.id)?.id, quiz.id);
    assert.ok(quiz.questions.length >= 14, `${quiz.id} should have at least 14 questions`);
    assert.ok(
      quiz.questions.some((q) => q.kind !== 'mcq'),
      `${quiz.id} should mix question kinds`
    );
    const ids = new Set(quiz.questions.map((q) => q.id));
    assert.equal(ids.size, quiz.questions.length, `${quiz.id} question ids must be unique`);

    for (const q of quiz.questions) {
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

  // Every lesson quiz includes typed spelling; reviews include varied drill conversions
  assert.ok(
    LESSON_QUIZZES.every((q) => q.questions.some((x) => x.kind === 'fill-blank')),
    'every lesson quiz should include typed fill-blank spelling'
  );
  assert.ok(REVIEW_QUIZZES.some((q) => q.questions.some((x) => x.kind === 'scramble')));
  assert.ok(REVIEW_QUIZZES.some((q) => q.questions.some((x) => x.kind === 'true-false')));
  const finalReview = REVIEW_QUIZZES.find((q) => q.id === 'final-review');
  assert.ok(finalReview && finalReview.questions.some((q) => q.skill.includes('Cumulative')));
  assert.equal(QUIZ_BY_ID.size, 17);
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
