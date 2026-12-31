import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LEXEME_MAP } from '../src/data/curriculum.ts';
import {
  buildPronunciationChoices,
  checkChineseOrPinyinInput,
  computeLessonProgressRing,
  computeStudyRhythm,
  isLegalMandarinPinyin,
  resolveAssistedReviewOutcome,
  sanitizePromptGloss,
} from '../src/lib/focusReview.ts';
import { getLessonStudyContext } from '../src/lib/studyContext.ts';
import { computeLessonEvidence } from '../src/lib/studyEvidence.ts';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const log = (lexemeId, date) => ({
  lexemeId, timestamp: date.toISOString(), rating: 3, strand: 'input', durationSec: 5,
});
const lexeme = (word) => [...LEXEME_MAP.values()].find((entry) => entry.word === word);

test('Study rhythm counts distinct local dates in an inclusive five-day window', () => {
  const now = new Date(2026, 0, 2, 18);
  const logs = [
    log('old', new Date(2025, 11, 28, 23, 59)),
    log('first', new Date(2025, 11, 29, 0, 1)),
    log('duplicate', new Date(2025, 11, 29, 22)),
    log('middle', new Date(2025, 11, 31, 23, 59)),
    log('today', new Date(2026, 0, 2, 0, 1)),
    log('future', new Date(2026, 0, 3, 0, 1)),
  ];
  assert.deepEqual(computeStudyRhythm(logs, now), {
    activeDays: 3, recentDots: [true, false, true, false, true], studiedToday: true,
  });
  assert.deepEqual(computeStudyRhythm([], now), {
    activeDays: 0, recentDots: Array(5).fill(false), studiedToday: false,
  });
});

test('Lesson progress uses persisted reading evidence or applicable steps for Books 1–5', () => {
  for (const book of ['b1', 'b2', 'b3', 'b4', 'b5']) {
    const context = getLessonStudyContext(book, 1);
    assert.ok(context, book);
    const evidence = computeLessonEvidence({
      context, records: [], prereqs: [], logs: [], quizAttempts: [], zaojuEntries: [],
    });
    assert.equal(computeLessonProgressRing(evidence).pct, 0, book);
    const reading = evidence.steps['read-listen'];
    const hasSentenceProgress = Boolean(reading.totalCount);
    if (hasSentenceProgress) {
      reading.completedCount = 1;
    } else {
      reading.status = 'complete';
    }
    const partial = computeLessonProgressRing(evidence);
    assert.ok(partial.pct > 0 && partial.pct < 100, book);
    assert.equal(partial.isComplete, false, book);
    reading.completedCount = reading.totalCount;
    for (const step of evidence.orderedSteps) {
      if (step.status !== 'not-applicable') step.status = 'complete';
    }
    const complete = computeLessonProgressRing(evidence);
    assert.equal(complete.pct, 100, book);
    assert.equal(complete.isComplete, true, book);
    assert.match(complete.remainingLabel, /^0 /);
  }
});

test('All 1,007 curriculum lexemes yield three distinct, legal, deterministic pronunciation choices', () => {
  assert.equal(LEXEME_MAP.size, 1007);
  const positions = new Set();
  const normalize = (pinyin) => pinyin.trim().toLowerCase().normalize('NFC');
  const markCount = (pinyin) => (pinyin.normalize('NFD').match(/[\u0304\u0301\u030c\u0300]/g) ?? []).length;
  for (const entry of LEXEME_MAP.values()) {
    const readings = entry.pinyin.split(/[/／]/u).map(normalize);
    const result = buildPronunciationChoices(entry, undefined, 'today');
    assert.equal(result.correct, readings[0], entry.lexemeId);
    assert.equal(result.options.length, 3, entry.lexemeId);
    assert.equal(new Set(result.options.map(normalize)).size, 3, entry.lexemeId);
    assert.ok(result.options.includes(result.correct), entry.lexemeId);
    assert.deepEqual(buildPronunciationChoices(entry, undefined, 'today'), result, entry.lexemeId);
    for (const option of result.options) {
      assert.equal(option, normalize(option), entry.lexemeId);
      assert.equal(markCount(option), markCount(result.correct), entry.lexemeId);
      assert.ok(isLegalMandarinPinyin(option), entry.lexemeId + ': ' + option);
      if (option !== result.correct) assert.ok(!readings.includes(option), entry.lexemeId);
    }
    positions.add(result.options.indexOf(result.correct));
  }
  assert.deepEqual([...positions].sort(), [0, 1, 2]);
});

test('Curriculum pronunciation choices handle title case, polyphones, and neutral particles', () => {
  const english = buildPronunciationChoices(lexeme('英文'));
  assert.equal(english.correct, 'yīngwén');
  assert.ok(english.options.every((option) => /^y[īíǐì]ngw[ēéěè]n$/u.test(option)));
  for (const [word, correct, alternate] of [
    ['数', 'shù', 'shǔ'],
    ['教', 'jiāo', 'jiào'],
    ['长', 'cháng', 'zhǎng'],
  ]) {
    const choices = buildPronunciationChoices(lexeme(word));
    assert.equal(choices.correct, correct);
    assert.equal(choices.options.length, 3);
    assert.ok(!choices.options.includes(alternate));
    assert.ok(choices.options.every((option) => !/[/／]/u.test(option)));
  }
  const particle = buildPronunciationChoices(lexeme('啦'));
  assert.deepEqual(particle.options.toSorted(), ['la', 'ma', 'na']);
  assert.equal(isLegalMandarinPinyin('ra'), false);
  assert.equal(isLegalMandarinPinyin('lā'), true);
});

test('Curriculum prompt glosses hide readings and all target Hanzi', () => {
  const number = lexeme('数');
  assert.equal(sanitizePromptGloss(number.gloss, number, 'recognize'), 'number / count');
  assert.equal(sanitizePromptGloss('to count (shu3) / a number (shù)', number, 'recognize'), 'to count / a number');
  const difficult = lexeme('难');
  assert.equal(sanitizePromptGloss(difficult.gloss, difficult, 'recall'), 'difficult; sad');
  assert.equal(sanitizePromptGloss('sad 难过 (examples: 難過)', difficult, 'recall'), 'sad');
  assert.match(sanitizePromptGloss('(难过)', difficult, 'recall'), /[a-z]/i);
  assert.equal(sanitizePromptGloss(lexeme('英文').gloss, lexeme('英文'), 'recognize'), 'English language');
  assert.equal(sanitizePromptGloss(lexeme('炒').gloss, lexeme('炒'), 'recognize'), 'to stir-fry; sauté');

  for (const entry of LEXEME_MAP.values()) {
    const recall = sanitizePromptGloss(entry.gloss, entry, 'recall');
    const recognition = sanitizePromptGloss(entry.gloss, entry, 'recognize');
    assert.doesNotMatch(recall, /\p{Script=Han}/u, entry.lexemeId);
    for (const prompt of [recall, recognition]) assert.match(prompt, /[a-z]/i, entry.lexemeId);
    for (const reading of entry.pinyin.split(/[/／]/u).map((part) => part.trim().toLowerCase())) {
      assert.ok(!recognition.toLowerCase().split(/[\s/(),;]+/u).includes(reading), entry.lexemeId);
    }
  }
});

test('Typing accepts alternate readings independently, including fullwidth slash entries', () => {
  for (const [word, inputs] of [
    ['教', ['教', 'jiao1', 'jiao4', 'jiào']],
    ['长', ['长', '長', 'chang2', 'zhang3']],
    ['数', ['数', 'shu4', 'shu3']],
  ]) {
    const entry = lexeme(word);
    for (const answer of inputs) {
      const item = { ...entry, pinyin: entry.pinyin.replace('/', '／') };
      assert.equal(checkChineseOrPinyinInput(answer, item).status, 'correct', answer);
    }
  }
  assert.equal(checkChineseOrPinyinInput('jiao', lexeme('教')).status, 'pinyin-unconverted');
  assert.equal(checkChineseOrPinyinInput('jiao2', lexeme('教')).status, 'wrong');
  assert.equal(checkChineseOrPinyinInput('jiao1 / jiao4', lexeme('教')).status, 'wrong');
});

test('Pronunciation choices preserve neutral syllables, umlauts and separators', () => {
  const book = { ...lexeme('文'), pinyin: 'běnzi', tones: [3, 5] };
  assert.ok(buildPronunciationChoices(book).options.every((option) => option.endsWith('zi')));
  const marked = { ...book, pinyin: 'nǚ’ér' };
  assert.ok(buildPronunciationChoices(marked).options.every((option) => /n[ǖǘǚǜ]’[ēéěè]r/u.test(option)));
  const neutral = buildPronunciationChoices(lexeme('吗'));
  assert.ok(neutral.options.every((option) => /^[a-z]+$/.test(option)));
});

test('Production accepts exact Simplified, Traditional and toned Pinyin while leaving toneless input retryable', () => {
  const item = { ...lexeme('文'), word: '文具盒', traditional: '文具盒', pinyin: 'wénjùhé' };
  for (const answer of ['  文具盒 ', 'wen2ju4he2', 'wen2 ju4 he2', 'we\u0301nju\u0300he\u0301']) {
    assert.equal(checkChineseOrPinyinInput(answer, item).status, 'correct', answer);
  }
  const traditional = { ...item, word: '汉语', traditional: '漢語', pinyin: 'hànyǔ' };
  assert.equal(checkChineseOrPinyinInput('漢語', traditional).status, 'correct');
  const umlaut = { ...item, word: '女儿', traditional: '女兒', pinyin: 'nǚ’ér' };
  assert.equal(checkChineseOrPinyinInput('nv3 er2', umlaut).status, 'correct');
  assert.equal(checkChineseOrPinyinInput('文具袋', item).status, 'wrong');
  assert.equal(checkChineseOrPinyinInput('wen4ju4he2', item).status, 'wrong');
  const retry = checkChineseOrPinyinInput('wenju', { ...item, word: '文具', pinyin: 'wénjù' });
  assert.equal(retry.status, 'pinyin-unconverted');
  assert.match(retry.feedback, /Convert Pinyin to Chinese characters or add tone digits/);
});

test('Paper self-check and hint-assisted completion never become clean recall', () => {
  assert.deepEqual(resolveAssistedReviewOutcome({
    assisted: false, selfChecked: false, baseSuggestedRating: 4,
  }), { clean: true, assisted: false, label: 'Clean recall', suggestedRating: 4 });
  assert.deepEqual(resolveAssistedReviewOutcome({
    assisted: false, selfChecked: true, selfCheckOutcome: 'good',
  }), { clean: false, assisted: false, label: 'Self-checked on paper', suggestedRating: 3 });
  assert.equal(resolveAssistedReviewOutcome({
    assisted: false, selfChecked: true, selfCheckOutcome: 'again',
  }).suggestedRating, 1);
  assert.deepEqual(resolveAssistedReviewOutcome({
    assisted: true, selfChecked: true, selfCheckOutcome: 'good', baseSuggestedRating: 4,
  }), { clean: false, assisted: true, label: 'Self-checked with a hint', suggestedRating: 1 });
  assert.equal(resolveAssistedReviewOutcome({
    assisted: true, selfChecked: false,
  }).label, 'Completed with a hint');
});

test('A correct typing answer honors earlier stroke assistance in either review layout', () => {
  const entry = lexeme('教');
  const strokeState = { assisted: true };
  const typing = checkChineseOrPinyinInput('jiao4', entry);
  assert.equal(typing.status, 'correct');
  assert.deepEqual(resolveAssistedReviewOutcome({
    assisted: strokeState.assisted, selfChecked: false, baseSuggestedRating: 3,
  }), { clean: false, assisted: true, label: 'Completed with a hint', suggestedRating: 1 });

  const review = read('src/pages/ReviewPage.tsx');
  assert.match(review, /if \(state.assisted\) setCardAssisted\(true\)/);
  assert.match(review, /setCardAssisted\(false\);\s*\}, \[currentCardIdentity, cardOccurrence\]\)/);
  assert.equal([...review.matchAll(/suggestedRating=\{outcome.suggestedRating\}/g)].length, 2);
});

test('Unassessed cloze reveal leaves the rating open while checked failure suggests Again', () => {
  const unassessed = { assisted: false, selfChecked: false };
  assert.equal(resolveAssistedReviewOutcome(unassessed).suggestedRating, undefined);
  assert.equal(resolveAssistedReviewOutcome({ ...unassessed, baseSuggestedRating: 1 }).suggestedRating, 1);
  assert.equal(resolveAssistedReviewOutcome({ ...unassessed, assisted: true }).suggestedRating, 1);
  const review = read('src/pages/ReviewPage.tsx');
  assert.match(review, /const checked = isPronunciation \? pronunciationChoice !== null : isTone\s*\? selectedToneChoice !== null : isCloze\s*\? clozeChecked\s*: produceCheck !== null && produceCheck.status !== 'pinyin-unconverted'/);
  assert.match(review, /checked \? \(isCorrect \? Rating.Good : Rating.Again\) : undefined/);
});

test('Full focus integrates with review chrome, trace skip and the Book-first dashboard', () => {
  const review = read('src/pages/ReviewPage.tsx');
  const app = read('src/App.tsx');
  const dashboard = read('src/pages/Dashboard.tsx');
  const focused = review.split('  if (focusMode) {')[1].split('  const hasHanzi =')[0];
  assert.match(review, /\[focusMode, setFocusMode\] = useState\(true\)/);
  assert.match(review, /onFocusModeChange\?\.\(focusMode && Boolean\(currentRecord && lexeme\)\)/);
  assert.match(app, /onExitReview=\{handleReturnHome\}/);
  assert.match(focused, /mode="guided"[\s\S]+onComplete=\{finishTrace\}/);
  assert.match(focused, /onClick=\{finishTrace\}>Skip tracing/);
  const recognize = focused.split('{isPronunciation && pronunciation && (')[1].split('{isTone &&')[0];
  assert.match(recognize, /renderPronunciationChoices/);
  assert.doesNotMatch(recognize, /Audio|promptAudio|Volume2/);
  assert.match(dashboard, /editorial-sheet study-surface-clean/);
  assert.match(dashboard, /role="img"[\s\S]+strokeDashoffset=\{100 - ring.pct\}/);
  assert.match(dashboard, /<StudyPath[\s\S]+<StepSummaryPips/);
  assert.match(dashboard, /aria-label="Memory Review"/);
});

test('Focus UI avoids forbidden animation, typography and truncation patterns', () => {
  for (const path of [
    'src/pages/Dashboard.tsx', 'src/pages/ReviewPage.tsx', 'src/components/StrokeQuizCanvas.tsx',
    'src/components/GuidedTraceStep.tsx', 'src/components/GuidedHanziSession.tsx',
  ]) {
    assert.doesNotMatch(read(path), /animate-pulse|transition-all|scale\(0\)|line-clamp-2|text-\[(?:[0-9]|10)(?:\.\d+)?px\]/,
      path);
  }
});
