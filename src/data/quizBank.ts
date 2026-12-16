import { pinyin } from 'pinyin-pro';
import {
  ALL_HANZI,
  ALL_LESSONS,
  getHanziLexemeId,
  resolveLexemeId,
} from './curriculum.ts';
import { BOOK5_REVIEWS } from './book5Reviews.ts';
import {
  hashString,
  normalizeQuizAnswer,
  shuffleSeeded,
  type Quiz,
  type QuizQuestion,
} from '../lib/quizEngine.ts';
import type {
  CollocationMatchItem,
  LessonData,
  Sentence,
  UnitReviewData,
  VocabWord,
} from '../types/curriculum.ts';

function sentenceText(s: Sentence): string {
  return s.tokens.map((tk) => tk.text).join('');
}

/**
 * Splits the app's taught Pinyin string into syllables using the Hanzi answer
 * for syllable boundaries, so tone checks match the pinyin shown in lessons.
 */
export function pinyinSyllables(answer: string, taughtPinyin: string): string[] {
  const toneless = pinyin(answer, { toneType: 'none', type: 'array' }) as unknown as string[];
  const rawChars = Array.from(taughtPinyin.replace(/[\s'’]/g, ''));
  if (Array.isArray(toneless) && toneless.length > 0) {
    const out: string[] = [];
    let cursor = 0;
    let ok = true;
    for (const syl of toneless) {
      const len = Array.from(String(syl)).length;
      if (cursor + len > rawChars.length) {
        ok = false;
        break;
      }
      out.push(rawChars.slice(cursor, cursor + len).join(''));
      cursor += len;
    }
    if (ok && cursor === rawChars.length) return out;
  }
  const numeric = pinyin(answer, { toneType: 'num', type: 'array' }) as unknown as string[];
  return Array.isArray(numeric) ? numeric.map(String) : [];
}

function sentencePinyin(s: Sentence): string {
  return s.tokens
    .filter((tk) => tk.source !== 'punct')
    .map((tk) => tk.pinyin)
    .join(' ');
}

function pickDistractors(
  correct: string,
  pool: readonly string[],
  count: number,
  seed: number
): string[] {
  const target = normalizeQuizAnswer(correct);
  const seen = new Set<string>([target]);
  const out: string[] = [];
  for (const candidate of shuffleSeeded(pool, seed)) {
    const norm = normalizeQuizAnswer(candidate);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(candidate);
    if (out.length >= count) break;
  }
  return out;
}

const TONE_GROUPS: Record<string, string[]> = {
  a: ['ā', 'á', 'ǎ', 'à', 'a'],
  e: ['ē', 'é', 'ě', 'è', 'e'],
  i: ['ī', 'í', 'ǐ', 'ì', 'i'],
  o: ['ō', 'ó', 'ǒ', 'ò', 'o'],
  u: ['ū', 'ú', 'ǔ', 'ù', 'u'],
  'ü': ['ǖ', 'ǘ', 'ǚ', 'ǜ', 'ü'],
};

const MARKED_VOWEL_INFO: Map<string, { group: string; index: number }> = (() => {
  const map = new Map<string, { group: string; index: number }>();
  for (const [group, forms] of Object.entries(TONE_GROUPS)) {
    forms.forEach((form, index) => {
      if (index < 4) map.set(form, { group, index });
    });
  }
  return map;
})();

/** Produces a tone-shifted variant of a marked Pinyin string for plausible distractors. */
export function shiftPinyinTone(pinyin: string, shift: number): string {
  const chars = Array.from(pinyin);
  let idx = chars.findIndex((ch) => MARKED_VOWEL_INFO.has(ch));
  if (idx === -1) {
    idx = chars.findIndex((ch) => Object.prototype.hasOwnProperty.call(TONE_GROUPS, ch));
    if (idx === -1) return pinyin;
    const group = TONE_GROUPS[chars[idx]];
    const start = chars[idx] === 'a' ? 0 : 1;
    const next = (start + Math.abs(shift)) % 4;
    chars[idx] = group[next];
    return chars.join('');
  }
  const info = MARKED_VOWEL_INFO.get(chars[idx])!;
  const group = TONE_GROUPS[info.group];
  const next = (info.index + Math.abs(shift)) % 4;
  chars[idx] = group[next];
  return chars.join('');
}

function buildPinyinOptions(correct: string, pool: readonly string[], seed: number): string[] {
  const seen = new Set<string>([normalizeQuizAnswer(correct)]);
  const out: string[] = [correct];
  const tryAdd = (candidate: string) => {
    if (out.length >= 4) return;
    const norm = normalizeQuizAnswer(candidate);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    out.push(candidate);
  };
  tryAdd(shiftPinyinTone(correct, 1));
  tryAdd(shiftPinyinTone(correct, 2));
  tryAdd(shiftPinyinTone(correct, 3));
  for (const candidate of shuffleSeeded(pool, seed)) {
    tryAdd(candidate);
    if (out.length >= 4) break;
  }
  return shuffleSeeded(out, seed + 7);
}

const ALL_VOCAB_ITEMS: VocabWord[] = (() => {
  const seen = new Set<string>();
  const out: VocabWord[] = [];
  for (const lesson of ALL_LESSONS) {
    for (const v of [...lesson.vocab, ...lesson.readingVocab]) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      out.push(v);
    }
  }
  return out;
})();

const VOCAB_GLOSS_POOL: string[] = Array.from(new Set(ALL_VOCAB_ITEMS.map((v) => v.gloss)));
const HANZI_PINYIN_POOL: string[] = Array.from(new Set(ALL_HANZI.map((h) => h.pinyin)));
const HANZI_CHAR_POOL: string[] = Array.from(new Set(ALL_HANZI.map((h) => h.char)));

const ALL_SENTENCES: Array<{ text: string; translation: string; pinyin: string }> = (() => {
  const seen = new Set<string>();
  const out: Array<{ text: string; translation: string; pinyin: string }> = [];
  for (const lesson of ALL_LESSONS) {
    for (const s of [...lesson.keySentences, ...lesson.mainText.slice(0, 2)]) {
      const text = sentenceText(s);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push({ text, translation: s.translation, pinyin: sentencePinyin(s) });
    }
  }
  return out;
})();

const TYPO_CHAR_POOL: string[] = (() => {
  const set = new Set<string>(HANZI_CHAR_POOL);
  for (const review of BOOK5_REVIEWS) {
    for (const item of review.typoFixes ?? []) {
      for (const ch of [...item.wrongChars, ...item.rightChars]) {
        for (const single of Array.from(ch)) set.add(single);
      }
    }
  }
  return Array.from(set);
})();

function shuffleOptions(correct: string, distractors: string[], seed: number): string[] {
  return shuffleSeeded([correct, ...distractors], seed);
}

// ---------------------------------------------------------------------------
// Per-lesson quizzes (12): vocabulary, Pinyin/tone, character form, listening,
// spelling/usage, and sentence comprehension — all auto-graded from Book 5.
// ---------------------------------------------------------------------------

function buildLessonQuiz(lesson: LessonData, variant = 0): Quiz {
  const seedBase = hashString(variant === 0 ? lesson.id : `${lesson.id}#v${variant}`);
  const questions: QuizQuestion[] = [];
  const allVocab = [...lesson.vocab, ...lesson.readingVocab];

  // 1. Vocabulary meaning (4)
  const meaningVocab = shuffleSeeded(allVocab, seedBase + 11).slice(0, 4);
  const meaningIds = new Set(meaningVocab.map((v) => v.id));
  meaningVocab.forEach((v, i) => {
    const distractors = pickDistractors(v.gloss, VOCAB_GLOSS_POOL, 3, seedBase + 101 + i);
    questions.push({
      id: `${lesson.id}-meaning-${v.id}`,
      kind: 'mcq',
      skill: 'Vocabulary · 词义',
      prompt: 'What does this word mean?',
      promptZh: v.word,
      audioText: v.word,
      options: shuffleOptions(v.gloss, distractors, seedBase + 201 + i),
      answer: v.gloss,
      explanation: `「${v.word}」 (${v.pinyin}) means “${v.gloss}”.`,
      lexemeId: v.id,
    });
  });

  // 2. Pinyin & tone (3)
  const pinyinHanzi = shuffleSeeded(lesson.hanzi, seedBase + 12).slice(0, 3);
  pinyinHanzi.forEach((h, i) => {
    questions.push({
      id: `${lesson.id}-pinyin-${h.char}`,
      kind: 'mcq',
      skill: 'Pinyin & Tone · 拼音声调',
      prompt: `Choose the correct Pinyin for this character.`,
      promptZh: h.char,
      audioText: h.char,
      options: buildPinyinOptions(h.pinyin, HANZI_PINYIN_POOL, seedBase + 301 + i),
      answer: h.pinyin,
      explanation: `「${h.char}」 is read ${h.pinyin} (tone ${h.tone}) — ${h.gloss}.`,
      lexemeId: getHanziLexemeId(h),
    });
  });

  // 3. Character recognition (2)
  const pinyinChars = new Set(pinyinHanzi.map((h) => h.char));
  const remainingHanzi = lesson.hanzi.filter((h) => !pinyinChars.has(h.char));
  const charHanzi = shuffleSeeded(
    remainingHanzi.length >= 2 ? remainingHanzi : lesson.hanzi,
    seedBase + 13
  ).slice(0, 2);
  charHanzi.forEach((h, i) => {
    const distractors = pickDistractors(h.char, HANZI_CHAR_POOL, 3, seedBase + 401 + i);
    questions.push({
      id: `${lesson.id}-char-${h.char}`,
      kind: 'mcq',
      skill: 'Character Form · 字形字义',
      prompt: `Which character means “${h.gloss}”?`,
      audioText: h.char,
      options: shuffleOptions(h.char, distractors, seedBase + 501 + i),
      answer: h.char,
      explanation: `「${h.char}」 (${h.pinyin}) means “${h.gloss}”${
        h.compounds[0] ? `, as in ${h.compounds[0].word} (${h.compounds[0].gloss})` : ''
      }.`,
      lexemeId: getHanziLexemeId(h),
    });
  });

  // 4. Listening discrimination (2)
  const listenPool = shuffleSeeded(
    allVocab.filter((v) => !meaningIds.has(v.id)),
    seedBase + 14
  );
  const listenVocab = (listenPool.length >= 2 ? listenPool : shuffleSeeded(allVocab, seedBase + 15)).slice(
    0,
    2
  );
  listenVocab.forEach((v, i) => {
    const distractors = pickDistractors(v.gloss, VOCAB_GLOSS_POOL, 3, seedBase + 601 + i);
    questions.push({
      id: `${lesson.id}-listen-${v.id}`,
      kind: 'mcq',
      skill: 'Listening · 听力辨词',
      prompt: 'Listen carefully — choose the meaning of the word you hear.',
      audioText: v.word,
      hint: `Pinyin hint: ${v.pinyin}`,
      options: shuffleOptions(v.gloss, distractors, seedBase + 701 + i),
      answer: v.gloss,
      explanation: `You heard 「${v.word}」 (${v.pinyin}) — “${v.gloss}”.`,
      lexemeId: v.id,
    });
  });

  // 5. Spelling & usage: fill in the blank by typing Hanzi (2)
  const fillCandidates = shuffleSeeded(
    allVocab.filter((v) => v.exampleSentence.includes(v.word)),
    seedBase + 16
  ).slice(0, 2);
  fillCandidates.forEach((v) => {
    const masked = v.exampleSentence.replace(v.word, '____');
    const accepted = Array.from(new Set([v.word, v.traditional].filter(Boolean) as string[]));
    questions.push({
      id: `${lesson.id}-fill-${v.id}`,
      kind: 'fill-blank',
      skill: 'Spelling & Usage · 拼写运用',
      prompt: 'Complete the sentence with the correct Chinese word.',
      detail: `${masked} — ${v.exampleEnglish}`,
      audioText: v.exampleSentence,
      hint: `Pinyin: ${v.pinyin} · ${v.word.length} character(s)`,
      answer: v.word,
      acceptedAnswers: accepted,
      acceptedPinyin: [pinyinSyllables(v.word, v.pinyin)],
      explanation: `「${v.word}」 (${v.pinyin}) — ${v.exampleSentence} (${v.exampleEnglish})`,
      lexemeId: v.id,
    });
  });

  // 6. Sentence comprehension (2)
  const targetSentences = shuffleSeeded(
    lesson.keySentences.length > 0 ? lesson.keySentences : lesson.mainText,
    seedBase + 17
  ).slice(0, 2);
  targetSentences.forEach((s, i) => {
    const text = sentenceText(s);
    const translationKey = normalizeQuizAnswer(s.translation);
    const distractorPool = ALL_SENTENCES.filter(
      (cand) =>
        cand.text !== text && normalizeQuizAnswer(cand.translation) !== translationKey
    ).map((cand) => cand.text);
    const distractors = pickDistractors(text, distractorPool, 3, seedBase + 801 + i);
    questions.push({
      id: `${lesson.id}-sentence-${s.id}`,
      kind: 'mcq',
      skill: 'Sentence Comprehension · 句意理解',
      prompt: `Which sentence means: “${s.translation}”?`,
      audioText: text,
      options: shuffleOptions(text, distractors, seedBase + 901 + i),
      answer: text,
      explanation: `「${text}」 (${sentencePinyin(s)}) — ${s.translation}`,
    });
  });

  return {
    id: lesson.id,
    variant,
    kind: 'lesson',
    lessonId: lesson.id,
    unitNumber: lesson.unit,
    title: `Lesson ${lesson.number} · ${lesson.title}`,
    subtitle: `${lesson.titleEn} — ${lesson.titlePinyin}`,
    questions: shuffleSeeded(questions, seedBase + 999),
  };
}

// ---------------------------------------------------------------------------
// Unit Review & Final Review quizzes (5): convert the existing review banks
// into a scored, auto-graded quiz covering each review's distinct drills.
// ---------------------------------------------------------------------------

function buildCumulativeQuestions(seedBase: number): QuizQuestion[] {
  const out: QuizQuestion[] = [];

  const vocab = shuffleSeeded(ALL_VOCAB_ITEMS, seedBase + 31).slice(0, 4);
  vocab.forEach((v, i) => {
    const distractors = pickDistractors(v.gloss, VOCAB_GLOSS_POOL, 3, seedBase + 1131 + i);
    out.push({
      id: `final-cum-meaning-${v.id}`,
      kind: 'mcq',
      skill: 'Cumulative Vocabulary · 词汇总复习',
      prompt: 'Book 5 cumulative check — what does this word mean?',
      promptZh: v.word,
      audioText: v.word,
      options: shuffleOptions(v.gloss, distractors, seedBase + 1231 + i),
      answer: v.gloss,
      explanation: `「${v.word}」 (${v.pinyin}) means “${v.gloss}”.`,
      lexemeId: v.id,
    });
  });

  const mainHanzi = ALL_HANZI.filter((h) => !h.isReadingOnly);
  const hanzi = shuffleSeeded(mainHanzi, seedBase + 32).slice(0, 3);
  hanzi.forEach((h, i) => {
    out.push({
      id: `final-cum-pinyin-${h.char}`,
      kind: 'mcq',
      skill: 'Cumulative Pinyin · 拼音总复习',
      prompt: 'Book 5 cumulative check — choose the correct Pinyin.',
      promptZh: h.char,
      audioText: h.char,
      options: buildPinyinOptions(h.pinyin, HANZI_PINYIN_POOL, seedBase + 1331 + i),
      answer: h.pinyin,
      explanation: `「${h.char}」 is read ${h.pinyin} (tone ${h.tone}) — ${h.gloss}.`,
      lexemeId: getHanziLexemeId(h),
    });
  });

  const sentences = shuffleSeeded(ALL_SENTENCES, seedBase + 33).slice(0, 3);
  sentences.forEach((s, i) => {
    const translationKey = normalizeQuizAnswer(s.translation);
    const distractorPool = ALL_SENTENCES.filter(
      (cand) => cand.text !== s.text && normalizeQuizAnswer(cand.translation) !== translationKey
    ).map((cand) => cand.text);
    const distractors = pickDistractors(s.text, distractorPool, 3, seedBase + 1431 + i);
    out.push({
      id: `final-cum-sentence-${i}-${hashString(s.text)}`,
      kind: 'mcq',
      skill: 'Cumulative Comprehension · 句意总复习',
      prompt: `Which sentence means: “${s.translation}”?`,
      audioText: s.text,
      options: shuffleOptions(s.text, distractors, seedBase + 1531 + i),
      answer: s.text,
      explanation: `「${s.text}」 (${s.pinyin}) — ${s.translation}`,
    });
  });

  return out;
}

function buildReviewQuiz(review: UnitReviewData, variant = 0): Quiz {
  const seedBase = hashString(variant === 0 ? review.id : `${review.id}#v${variant}`);
  const questions: QuizQuestion[] = [];

  // Pinyin dictation → typed answer
  (review.pinyinDictation ?? []).slice(0, 2).forEach((item) => {
    const lexemeId = resolveLexemeId(item.answer);
    questions.push({
      id: `${review.id}-dict-${item.id}`,
      kind: 'fill-blank',
      skill: 'Pinyin Dictation · 看拼音写词语',
      prompt: '看拼音写词语 — type the Chinese word for this Pinyin.',
      detail: `${item.pinyin} — ${item.gloss}`,
      audioText: item.answer,
      hint: `${item.answer.length} character(s)`,
      answer: item.answer,
      acceptedPinyin: [pinyinSyllables(item.answer, item.pinyin)],
      explanation: `${item.pinyin} → ${item.answer} (${item.gloss})`,
      lexemeId,
    });
  });

  // Pronunciation MCQs
  (review.pronunciationMcqs ?? []).slice(0, 4).forEach((q) => {
    const correctText = q.options.find((o) => o.key === q.correct)?.text ?? '';
    questions.push({
      id: `${review.id}-pron-${q.id}`,
      kind: 'mcq',
      skill: 'Pronunciation · 多音字读音',
      prompt: `Choose the correct Pinyin for the bracketed character 「${q.dottedChar}」.`,
      promptZh: q.promptSentence,
      audioText: q.promptSentence.replace(/[【】]/g, ''),
      options: q.options.map((o) => o.text),
      answer: correctText,
      explanation: q.explanation,
    });
  });

  // Component drills (radical add / extract)
  (review.componentDrills ?? []).slice(0, 3).forEach((item) => {
    const isExtract = item.mode === 'extract-radical';
    questions.push({
      id: `${review.id}-comp-${item.id}`,
      kind: 'mcq',
      skill: 'Components · 偏旁部首',
      prompt: isExtract
        ? `Extract the shared radical from 「${item.base}」 that also builds 「${item.target}」.`
        : `Which radical do you add to 「${item.base}」 to build 「${item.target}」?`,
      promptZh: `${item.base} → ${item.target}`,
      options: item.radicalChoices,
      answer: item.radical,
      explanation: item.gloss,
    });
  });

  // Collocations
  const collocationItems: Array<{ item: CollocationMatchItem; group: CollocationMatchItem[] }> = [];
  for (const group of review.collocationGroups ?? []) {
    for (const item of group) collocationItems.push({ item, group });
  }
  collocationItems.slice(0, 4).forEach(({ item, group }) => {
    const rights = Array.from(new Set(group.map((x) => x.right)));
    questions.push({
      id: `${review.id}-colloc-${item.id}`,
      kind: 'mcq',
      skill: 'Collocation · 词语搭配',
      prompt: `Which word completes this collocation?`,
      promptZh: `${item.left} + ？`,
      options: rights,
      answer: item.right,
      explanation: `${item.left} + ${item.right} = ${item.result} (${item.gloss})`,
    });
  });

  // Typo fixes (character correction MCQ)
  (review.typoFixes ?? []).slice(0, 3).forEach((item, i) => {
    const wrong = item.wrongChars[0];
    const right = item.rightChars[0];
    if (!wrong || !right) return;
    const distractors = pickDistractors(right, TYPO_CHAR_POOL, 3, seedBase + 1601 + i);
    questions.push({
      id: `${review.id}-typo-${item.id}`,
      kind: 'mcq',
      skill: 'Typo Fix · 改错别字',
      prompt: `改正错别字 — which character should replace 【${wrong}】?`,
      detail: item.promptSentence,
      options: shuffleOptions(right, distractors, seedBase + 1701 + i),
      answer: right,
      explanation: `${item.hint} Full correction: ${item.rightChars.join(' / ')}`,
    });
  });

  // Cloze banks
  const clozeQuestions: QuizQuestion[] = [];
  for (const group of review.clozeBanks ?? []) {
    for (const item of group.items) {
      clozeQuestions.push({
        id: `${review.id}-cloze-${item.id}`,
        kind: 'mcq',
        skill: 'Cloze · 选词填空',
        prompt: '选词填空 — choose the best word for the blank.',
        detail: `${item.before} ____ ${item.after}`,
        options: group.bank,
        answer: item.answer,
        explanation: item.explanation,
      });
    }
  }
  questions.push(...clozeQuestions.slice(0, 5));

  // Word-order MCQs
  (review.wordOrderMcqs ?? []).slice(0, 4).forEach((q) => {
    const correctText = q.options.find((o) => o.key === q.correct)?.text ?? '';
    questions.push({
      id: `${review.id}-wordorder-${q.id}`,
      kind: 'mcq',
      skill: 'Word Order · 语序',
      prompt: q.prompt,
      options: q.options.map((o) => o.text),
      answer: correctText,
      explanation: q.ruleNote,
    });
  });

  // Sentence scrambles
  (review.scrambles ?? []).slice(0, 5).forEach((item, i) => {
    let displayChunks = shuffleSeeded(item.chunks, seedBase + 1801 + i);
    if (displayChunks.length > 1 && displayChunks.join('') === item.correctSentence) {
      displayChunks = [...displayChunks.slice(1), displayChunks[0]];
    }
    questions.push({
      id: `${review.id}-scramble-${item.id}`,
      kind: 'scramble',
      skill: 'Sentence Scramble · 连词成句',
      prompt: '连词成句 — tap the tiles in the correct order.',
      detail: item.hint,
      chunks: displayChunks,
      answer: item.correctSentence,
      acceptedAnswers: [item.correctSentence],
      explanation: `Correct sentence: ${item.correctSentence}`,
    });
  });

  // True / False comprehension
  const tfItems: QuizQuestion[] = (review.trueFalseItems ?? []).map((item) => ({
    id: `${review.id}-tf-${item.id}`,
    kind: 'true-false',
    skill: 'Comprehension · 判断对错',
    prompt: item.statement,
    options: ['true', 'false'],
    answer: item.isTrue ? 'true' : 'false',
    explanation: item.explanation,
  }));
  questions.push(...tfItems.slice(0, 4));

  // Short reading passage comprehension (shown with passage context)
  if (review.shortPassage) {
    const passage = review.shortPassage;
    passage.questions.slice(0, 4).forEach((q) => {
      questions.push({
        id: `${review.id}-passage-${q.id}`,
        kind: 'true-false',
        skill: 'Reading Passage · 短文理解',
        prompt: q.statement,
        passageTitle: passage.title,
        passageText: passage.paragraphs.join('\n\n'),
        options: ['true', 'false'],
        answer: q.isTrue ? 'true' : 'false',
        explanation: q.explanation,
      });
    });
  }

  // Final review: add cumulative Book 5 checks so the capstone covers all lessons
  if (review.id === 'final-review') {
    questions.push(...buildCumulativeQuestions(seedBase));
  }

  const shortLabel =
    review.id === 'final-review'
      ? '总练习 · Book 5 Final Review'
      : `综合练习（${['一', '二', '三', '四'][(review.unitNumber ?? 1) - 1]}）· Unit ${review.unitNumber} Review`;

  return {
    id: review.id,
    variant,
    kind: 'review',
    reviewId: review.id,
    unitNumber: review.unitNumber,
    title: shortLabel,
    subtitle: review.subtitle,
    questions: shuffleSeeded(questions, seedBase + 999),
  };
}

export const LESSON_QUIZZES: Quiz[] = ALL_LESSONS.map((lesson) => buildLessonQuiz(lesson));
export const REVIEW_QUIZZES: Quiz[] = BOOK5_REVIEWS.map((review) => buildReviewQuiz(review));
export const ALL_QUIZZES: Quiz[] = [...LESSON_QUIZZES, ...REVIEW_QUIZZES];
export const QUIZ_BY_ID: Map<string, Quiz> = new Map(ALL_QUIZZES.map((quiz) => [quiz.id, quiz]));

/** Number of distinct item/distractor variants rotated across retakes. */
export const QUIZ_VARIANT_COUNT = 3;

const variantCache = new Map<string, Quiz>();

/**
 * Returns the canonical quiz (variant 0) or an alternate variant generated with
 * a different seed so selections, distractors and order rotate across retakes.
 */
export function getQuizVariant(id: string | undefined | null, variant = 0): Quiz | undefined {
  if (!id) return undefined;
  const canonical = QUIZ_BY_ID.get(id);
  if (!canonical) return undefined;
  const v = ((Math.floor(variant) % QUIZ_VARIANT_COUNT) + QUIZ_VARIANT_COUNT) % QUIZ_VARIANT_COUNT;
  if (v === 0) return canonical;
  const key = `${id}#${v}`;
  const cached = variantCache.get(key);
  if (cached) return cached;
  let built: Quiz | undefined;
  if (canonical.kind === 'lesson') {
    const lesson = ALL_LESSONS.find((l) => l.id === canonical.lessonId);
    if (lesson) built = buildLessonQuiz(lesson, v);
  } else {
    const review = BOOK5_REVIEWS.find((r) => r.id === canonical.reviewId);
    if (review) built = buildReviewQuiz(review, v);
  }
  if (built) variantCache.set(key, built);
  return built;
}

export function getQuizById(id: string | undefined | null): Quiz | undefined {
  if (!id) return undefined;
  return QUIZ_BY_ID.get(id);
}

export const ALL_QUESTION_PROMPTS: Map<string, { prompt: string; skill: string; quizId: string }> = (() => {
  const map = new Map<string, { prompt: string; skill: string; quizId: string }>();
  for (const quiz of ALL_QUIZZES) {
    for (const q of quiz.questions) {
      const label = q.promptZh ? `${q.promptZh} — ${q.prompt}` : q.prompt;
      map.set(q.id, { prompt: label, skill: q.skill, quizId: quiz.id });
    }
  }
  return map;
})();
