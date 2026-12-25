import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_BOOKS1TO4_QUIZZES,
  getBook1To4QuizVariant,
} from '../src/data/books1to4QuizBank.ts';
import { LEXEME_MAP, resolveCharacterLexemeId } from '../src/data/curriculum.ts';
import {
  ALL_QUIZZES,
  HSK_MOCK_EXAMS,
  QUIZ_VARIANT_COUNT,
  getQuizVariant,
} from '../src/data/quizBank.ts';
import {
  auditQuizExamAudioLeaks,
  evaluateExamAudio,
  getExamPolicy,
  isAuthenticListeningQuestion,
  isHskMockQuiz,
} from '../src/lib/examPolicy.ts';
import { getWordPinyin, getWordTones } from '../src/lib/hanziWordSentences.ts';
import {
  clearPersistedQuizSession,
  createExamDeadlineMs,
  getRemainingSeconds,
  isQuestionAnswered,
  loadPersistedQuizSession,
  neutralPictureOptionLabel,
  savePersistedQuizSession,
} from '../src/lib/quizSession.ts';
import { convertTokensToScript, toTraditional } from '../src/lib/scriptConverter.ts';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('F-05: examPolicy blocks non-listening audio and all hints/outlines in Exam Mode', () => {
  const readingTone = {
    kind: 'mcq',
    skill: 'Pinyin & Tone · 拼音声调',
    hskSection: 'reading',
    audioText: '超',
  };
  assert.equal(isAuthenticListeningQuestion(readingTone), false);
  assert.equal(evaluateExamAudio(readingTone, true).allowed, false);
  assert.equal(evaluateExamAudio(readingTone, false).allowed, true);

  const policy = getExamPolicy(readingTone, true);
  assert.equal(policy.allowAudio, false);
  assert.equal(policy.allowHint, false);
  assert.equal(policy.allowOutline, false);
  assert.equal(policy.allowDemoAnimate, false);
  assert.equal(policy.allowReplayStrokes, false);
  assert.equal(policy.allowAutoHintOnMistakes, false);
  assert.equal(policy.preserveAttemptHistoryAcrossResets, true);

  const clozeQ = {
    kind: 'fill-blank',
    skill: 'Spelling & Usage · 拼写运用',
    hskSection: 'writing',
    audioText: '今天天气很好',
  };
  assert.equal(evaluateExamAudio(clozeQ, true).allowed, false);

  const contextComposition = {
    kind: 'mcq',
    skill: 'Context · 选字组词',
    hskSection: 'reading',
    audioText: '超市',
  };
  assert.equal(evaluateExamAudio(contextComposition, true).allowed, false);

  const radicalQ = {
    kind: 'mcq',
    skill: 'Radicals · 偏旁部首',
    hskSection: 'reading',
    audioText: '超',
  };
  assert.equal(evaluateExamAudio(radicalQ, true).allowed, false);

  const authenticListening = {
    kind: 'mcq',
    skill: 'Listening · 听力辨词',
    hskSection: 'listening',
    hskPart: '听力第一部分 · 听词辨义',
    audioText: '超市',
  };
  assert.equal(isAuthenticListeningQuestion(authenticListening), true);
  assert.equal(evaluateExamAudio(authenticListening, true).allowed, true);
});

test('F-05: ZERO exam audio leaks across all generated Book 1-5 quiz variants', () => {
  const leaks = [];
  for (const base of ALL_QUIZZES) {
    for (let v = 0; v < QUIZ_VARIANT_COUNT; v++) {
      const q = getQuizVariant(base.id, v);
      if (!q) continue;
      for (const leak of auditQuizExamAudioLeaks(q.questions)) {
        leaks.push({ quizId: q.id, variant: v, ...leak });
      }
      // Also verify reading/writing/radical/composition items do not carry audioText
      for (const item of q.questions) {
        if (
          item.audioText &&
          (item.skill.includes('偏旁部首') ||
            item.skill.includes('拼写运用') ||
            item.skill.includes('拼音声调') ||
            item.skill.includes('多音字读音'))
        ) {
          leaks.push({ quizId: q.id, variant: v, questionId: item.id, skill: item.skill, audioText: item.audioText });
        }
      }
    }
  }
  for (const base of ALL_BOOKS1TO4_QUIZZES) {
    for (let v = 0; v < QUIZ_VARIANT_COUNT; v++) {
      const q = getBook1To4QuizVariant(base.id, v);
      if (!q) continue;
      for (const leak of auditQuizExamAudioLeaks(q.questions)) {
        leaks.push({ quizId: q.id, variant: v, ...leak });
      }
      for (const item of q.questions) {
        if (
          item.audioText &&
          (item.skill.includes('选字组词') ||
            item.skill.includes('照例子写汉字') ||
            item.skill.includes('词义辨析') ||
            item.skill.includes('拼音声调'))
        ) {
          leaks.push({ quizId: q.id, variant: v, questionId: item.id, skill: item.skill, audioText: item.audioText });
        }
      }
    }
  }
  assert.deepEqual(leaks, []);
});

test('F-02: all Books 1-4 quiz variants resolve lexemeIds present in LEXEME_MAP', () => {
  const unresolved = [];
  for (const base of ALL_BOOKS1TO4_QUIZZES) {
    for (let v = 0; v < QUIZ_VARIANT_COUNT; v++) {
      const quiz = getBook1To4QuizVariant(base.id, v);
      if (!quiz) continue;
      for (const q of quiz.questions) {
        if (q.lexemeId && !LEXEME_MAP.has(q.lexemeId)) {
          unresolved.push({ quizId: quiz.id, variant: v, qid: q.id, lexemeId: q.lexemeId });
        }
      }
    }
  }
  assert.equal(typeof resolveCharacterLexemeId('你'), 'string');
  assert.deepEqual(unresolved, []);
});

test('F-09: question completeness requires full scramble & full matching pairs', () => {
  const scrambleQ = {
    id: 's1',
    kind: 'scramble',
    chunks: ['我', '喜欢', '中文'],
  };
  assert.equal(isQuestionAnswered(scrambleQ, '我', [0]), false);
  assert.equal(isQuestionAnswered(scrambleQ, '我喜欢', [0, 1]), false);
  assert.equal(isQuestionAnswered(scrambleQ, '我喜欢中文', [0, 1, 2]), true);

  const matchingQ = {
    id: 'm1',
    kind: 'matching',
    pairs: [
      { id: 'p1', left: '买', right: 'buy' },
      { id: 'p2', left: '卖', right: 'sell' },
    ],
  };
  assert.equal(isQuestionAnswered(matchingQ, ''), false);
  assert.equal(isQuestionAnswered(matchingQ, JSON.stringify({ p1: 'buy' })), false);
  assert.equal(isQuestionAnswered(matchingQ, JSON.stringify({ p1: 'buy', p2: 'sell' })), true);
});

test('F-09: absolute exam deadline countdown is immune to background throttling', () => {
  const start = 1_700_000_000_000;
  const deadline = createExamDeadlineMs(600, start);
  assert.equal(getRemainingSeconds(deadline, start), 600);
  assert.equal(getRemainingSeconds(deadline, start + 125_000), 475);
  assert.equal(getRemainingSeconds(deadline, start + 700_000), 0);
});

test('F-09: persisted quiz session round-trips cleanly and clears on finish', () => {
  const storage = createMemoryStorage();
  savePersistedQuizSession(
    {
      quizId: 'hsk-unit-1',
      variant: 1,
      sessionMode: 'exam',
      questionIndex: 4,
      answers: { q1: 'A' },
      checkedIds: {},
      scramblePicks: {},
      audioPlays: { q1: 1 },
      startedAtMs: 1000,
      deadlineMs: 90000,
    },
    storage
  );
  const loaded = loadPersistedQuizSession('hsk-unit-1', storage);
  assert.ok(loaded);
  assert.equal(loaded.questionIndex, 4);
  assert.equal(loaded.answers.q1, 'A');
  assert.equal(loaded.audioPlays.q1, 1);

  clearPersistedQuizSession('hsk-unit-1', storage);
  assert.equal(loadPersistedQuizSession('hsk-unit-1', storage), null);
});

test('F-09 & F-23: HSK mock separation and neutral picture-match aria labels', () => {
  assert.equal(isHskMockQuiz(HSK_MOCK_EXAMS[0]), true);
  assert.equal(isHskMockQuiz({ kind: 'hsk-mock', bookNumber: 2 }), false);
  assert.equal(isHskMockQuiz({ kind: 'lesson', bookNumber: 5 }), false);

  const label = neutralPictureOptionLabel(0, 'food');
  assert.equal(label, 'Picture option A, category: food');
  assert.equal(neutralPictureOptionLabel(1), 'Picture option B');
});

test('F-14: Traditional conversion handles cross-token phrase overrides (一只兔子 -> 一隻兔子)', () => {
  assert.equal(toTraditional('一只兔子'), '一隻兔子');
  const splitAcrossTokens = [{ text: '一' }, { text: '只' }, { text: '兔子' }];
  assert.deepEqual(convertTokensToScript(splitAcrossTokens, 'traditional'), ['一', '隻', '兔子']);
  assert.deepEqual(
    convertTokensToScript([{ text: '一只' }, { text: '兔子' }], 'traditional'),
    ['一隻', '兔子']
  );
});

test('F-14: curated curriculum pronunciations override pinyin-pro fallback', () => {
  assert.equal(getWordPinyin('有空'), 'yǒu kòng');
  assert.deepEqual(getWordTones('有空'), [3, 4]);
  assert.equal(getWordPinyin('找得到'), 'zhǎo de dào');
  assert.deepEqual(getWordTones('找得到'), [3, 5, 4]);
});
