import assert from 'node:assert/strict';
import test from 'node:test';
import { HANZI_BY_CHAR } from '../src/data/curriculum.ts';
import { buildComponentPuzzle } from '../src/lib/hanziGuidedPractice.ts';
import { evaluateZaojuQuizAnswer } from '../src/lib/quizEngine.ts';
import {
  createReaderMediaContext,
  isAsrResultAttachable,
  switchReaderMediaScope,
} from '../src/lib/readerMediaSession.ts';
import {
  areAllCharactersCompleted,
  createCharacterAttempts,
  findNextIncompleteCharIndex,
  markCharacterCompleted,
  recordCharacterHint,
  recordCharacterMistake,
  resetWordAttempts,
  summarizeWordAttempt,
} from '../src/lib/strokeAttempt.ts';
import {
  attachZaojuAiFeedback,
  createZaojuDraft,
  getActiveAiFeedback,
  updateZaojuDraftText,
} from '../src/lib/zaojuDraft.ts';
import { lintZaojuSentence } from '../src/lib/zaojuLinter.ts';

test('F-11: strokeAttempt blocks whole-word credit until ALL characters are completed', () => {
  let attempts = createCharacterAttempts(['超', '市']);
  // Jumping straight to the last character cannot credit the word.
  attempts = markCharacterCompleted(attempts, 1);
  assert.equal(areAllCharactersCompleted(attempts), false);
  assert.equal(findNextIncompleteCharIndex(attempts, 1), 0);

  const partialSummary = summarizeWordAttempt('超市', attempts);
  assert.equal(partialSummary.allCompleted, false);
  assert.equal(partialSummary.clean, false);

  attempts = markCharacterCompleted(attempts, 0);
  assert.equal(areAllCharactersCompleted(attempts), true);
  assert.equal(findNextIncompleteCharIndex(attempts, 0), -1);

  const fullSummary = summarizeWordAttempt('超市', attempts);
  assert.equal(fullSummary.allCompleted, true);
  assert.equal(fullSummary.clean, true);
});

test('F-11: strokeAttempt preserves mistakes & hints across Exam Mode resets', () => {
  let attempts = createCharacterAttempts(['买', '卖']);
  attempts = recordCharacterMistake(attempts, 0, 2);
  attempts = recordCharacterHint(attempts, 1, 1);
  attempts = markCharacterCompleted(attempts, 0);

  const examReset = resetWordAttempts(attempts, true);
  assert.equal(examReset[0].completed, false);
  assert.equal(examReset[0].mistakes, 2);
  assert.equal(examReset[1].hints, 1);
  assert.equal(examReset[1].assisted, true);

  const summary = summarizeWordAttempt('买卖', examReset);
  assert.equal(summary.totalMistakes, 2);
  assert.equal(summary.hintsUsed, 1);
  assert.equal(summary.assisted, true);
  assert.equal(summary.clean, false);

  const studyReset = resetWordAttempts(attempts, false);
  assert.equal(studyReset[0].mistakes, 0);
  assert.equal(studyReset[1].hints, 0);
  assert.equal(studyReset[1].assisted, false);
});

test('F-13: hanziGuidedPractice includes all 3 components for 茶 and 害', () => {
  const pool = Array.from(HANZI_BY_CHAR.values());
  const cha = HANZI_BY_CHAR.get('茶');
  const hai = HANZI_BY_CHAR.get('害');
  assert.ok(cha && cha.components.length >= 3);
  assert.ok(hai && hai.components.length >= 3);

  const chaPuzzle = buildComponentPuzzle(cha, pool);
  assert.ok(chaPuzzle);
  assert.equal(chaPuzzle.slots.length, cha.components.length);
  assert.deepEqual(
    chaPuzzle.slots.map((s) => s.glyph),
    ['艹', '人', '朩']
  );

  const haiPuzzle = buildComponentPuzzle(hai, pool);
  assert.ok(haiPuzzle);
  assert.equal(haiPuzzle.slots.length, hai.components.length);
  assert.deepEqual(
    haiPuzzle.slots.map((s) => s.glyph),
    ['宀', '丰', '口']
  );
});

test('F-15: readerMediaSession invalidates stale ASR captures across scope switches', () => {
  const ctx = createReaderMediaContext('lesson-7', 'main', 'youziyin');
  assert.equal(
    isAsrResultAttachable(ctx, { lessonId: 'lesson-7', sentenceId: 'l7-m1', takeId: 0 }, 0),
    true
  );
  // Different take ID must NOT attach to an earlier recording
  assert.equal(
    isAsrResultAttachable(ctx, { lessonId: 'lesson-7', sentenceId: 'l7-m1', takeId: 1 }, 0),
    false
  );
  const switched = switchReaderMediaScope(ctx, { selectedPoemId: 'jiangxue' });
  assert.equal(switched.changed, true);
  assert.equal(switched.context.takeId, 1);
  assert.equal(
    isAsrResultAttachable(switched.context, { lessonId: 'lesson-7', sentenceId: 'l7-m1', takeId: 0 }, 0),
    true
  );
  const lessonSwitch = switchReaderMediaScope(switched.context, { lessonId: 'lesson-8' });
  assert.equal(
    isAsrResultAttachable(lessonSwitch.context, { lessonId: 'lesson-7', sentenceId: 'l7-m1', takeId: 1 }, 1),
    false
  );
});

test('F-19: zaojuLinter accepts valid advice (请多吃水果，少吃糖。) as tip only, not error', () => {
  const issues = lintZaojuSentence('请多吃水果，少吃糖。');
  const errors = issues.filter((i) => i.severity === 'error');
  assert.deepEqual(errors, []);
  const evalRes = evaluateZaojuQuizAnswer('请多吃水果，少吃糖。', '水果', 6);
  assert.equal(evalRes.ok, true);
});

test('F-19: zaojuLinter & quizEngine reject repeated-target filler and missing target', () => {
  const repeated = evaluateZaojuQuizAnswer('接着接着接着', '接着', 6);
  assert.equal(repeated.ok, false);
  assert.ok(repeated.issues.some((i) => i.ruleId === 'repeated-target-filler'));

  const missing = evaluateZaojuQuizAnswer('今天天气非常好，我去公园散步。', '超市', 6);
  assert.equal(missing.ok, false);
  assert.ok(missing.issues.some((i) => i.ruleId === 'missing-target' && i.severity === 'error'));
});

test('F-17: zaojuDraft invalidates stale AI feedback on text edit or revision mismatch', () => {
  let draft = createZaojuDraft('lesson-1', '超市', { text: '我去超市买水果。' });
  const reqMeta = {
    lessonId: draft.lessonId,
    targetWord: draft.targetWord,
    entryClientId: draft.entryClientId,
    revision: draft.revision,
    text: draft.text,
  };

  draft = attachZaojuAiFeedback(draft, reqMeta, {
    corrected: '我今天去超市买水果。',
    explanation: 'Clear and natural.',
  });
  assert.ok(getActiveAiFeedback(draft));

  // Editing text increments revision and immediately clears stale feedback
  draft = updateZaojuDraftText(draft, '我昨天去超市买蔬菜。');
  assert.equal(getActiveAiFeedback(draft), null);

  // Late response from earlier revision MUST be rejected
  const afterLate = attachZaojuAiFeedback(draft, reqMeta, {
    corrected: 'stale response',
    explanation: 'should be ignored',
  });
  assert.equal(getActiveAiFeedback(afterLate), null);
});
