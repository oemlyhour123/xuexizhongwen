import { pinyin } from 'pinyin-pro';
import { BOOK5_POLYPHONES } from '../data/book5Reviews.ts';
import { COMPOUND_EXAMPLE_SENTENCES } from '../data/compoundExampleSentences.ts';
import {
  ALL_HANZI,
  ALL_LESSONS,
  getLessonById,
  HANZI_BY_CHAR,
  VOCAB_BY_WORD,
} from '../data/curriculum.ts';
import type { LessonData, TextToken, ToneNum } from '../types/curriculum.ts';
import { splitMarkedSyllables } from './pinyinTools.ts';

export type WordSentenceSource =
  | 'vocab'
  | 'lesson-key'
  | 'lesson-dialogue'
  | 'lesson-main'
  | 'lesson-reading'
  | 'lesson-adult'
  | 'grammar'
  | 'polyphone'
  | 'curated'
  | 'fallback-char';

export interface WordExampleSentence {
  /** The looked-up target word (or fallback character) the sentence contains. */
  word: string;
  sentence: string;
  sentencePinyin: string;
  pinyin: string;
  translation?: string;
  source: WordSentenceSource;
  lessonId?: string;
  /** Pre-tokenized Reader tokens when this sentence came from a LessonData passage. */
  tokens?: TextToken[];
}

export interface WordSentenceLookupOptions {
  /** MSW-style lesson hint used when the word itself is not in a vocab list. */
  lessonId?: string;
  /** When no sentence contains the whole word, retry with its individual characters. */
  fallbackChar?: boolean;
}

/**
 * Curated pronunciation lookup built from Book 5 vocab, hanzi compounds,
 * single characters, and explicit polyphone overrides so words like 有空
 * (yǒu kòng) and 找得到 (zhǎo de dào) never drift under pinyin-pro fallback.
 */
const CURATED_PRONUNCIATION_MAP: Map<string, { pinyin: string; tones: ToneNum[] }> = (() => {
  const map = new Map<string, { pinyin: string; tones: ToneNum[] }>();
  const register = (word: string, rawPinyin: string, tones: ToneNum[]) => {
    const key = word.trim();
    if (!key || !rawPinyin.trim()) return;
    if (map.has(key)) return;
    const hanziCount = Array.from(key).filter((ch) => /\p{Script=Han}/u.test(ch)).length;
    const syllables = splitMarkedSyllables(rawPinyin, hanziCount);
    const spaced =
      syllables.length === hanziCount && hanziCount > 1 ? syllables.join(' ') : rawPinyin.trim();
    map.set(key, { pinyin: spaced, tones: [...tones] });
  };

  for (const [word, vocab] of VOCAB_BY_WORD) {
    register(word, vocab.pinyin, vocab.tones);
  }
  for (const h of ALL_HANZI) {
    for (const comp of h.compounds) {
      register(comp.word, comp.pinyin, comp.tones);
    }
  }
  for (const [ch, h] of HANZI_BY_CHAR) {
    register(ch, h.pinyin, [h.tone]);
  }
  // Explicit high-impact Book 5 polyphone compound locks
  register('有空', 'yǒu kòng', [3, 4]);
  register('没空', 'méi kòng', [2, 4]);
  register('找得到', 'zhǎo de dào', [3, 5, 4]);
  return map;
})();

function toSentencePinyin(sentence: string): string {
  try {
    return pinyin(sentence, { toneType: 'symbol' });
  } catch {
    return '';
  }
}

export function getWordPinyin(word: string): string {
  const key = word.trim();
  const curated = CURATED_PRONUNCIATION_MAP.get(key);
  if (curated) return curated.pinyin;
  try {
    return pinyin(key, { toneType: 'symbol' });
  } catch {
    return '';
  }
}

export function getWordTones(word: string): ToneNum[] {
  const key = word.trim();
  const curated = CURATED_PRONUNCIATION_MAP.get(key);
  if (curated && curated.tones.length > 0) return [...curated.tones];
  try {
    return pinyin(key, { toneType: 'num', type: 'array' }).map((entry): ToneNum => {
      const match = /(\d)$/.exec(entry);
      const num = match ? Number(match[1]) : 5;
      const clamped = num === 0 ? 5 : Math.min(5, Math.max(1, num));
      return clamped as ToneNum;
    });
  } catch {
    return [];
  }
}

function makeResult(
  word: string,
  sentence: string,
  source: WordSentenceSource,
  lessonId?: string,
  translation?: string,
  tokens?: TextToken[]
): WordExampleSentence {
  const result: WordExampleSentence = {
    word,
    sentence,
    sentencePinyin: toSentencePinyin(sentence),
    pinyin: getWordPinyin(word),
    translation,
    source,
    lessonId,
  };
  if (tokens && tokens.length > 0) result.tokens = tokens;
  return result;
}

function sentenceText(sentence: { tokens: Array<{ text: string }> }): string {
  return sentence.tokens.map((token) => token.text).join('');
}

type LessonSentenceGroup = 'keySentences' | 'dialogue' | 'mainText' | 'readingText' | 'adultDialogue';

const LESSON_GROUPS: Array<{ key: LessonSentenceGroup; source: WordSentenceSource }> = [
  { key: 'keySentences', source: 'lesson-key' },
  { key: 'dialogue', source: 'lesson-dialogue' },
  { key: 'mainText', source: 'lesson-main' },
  { key: 'readingText', source: 'lesson-reading' },
  { key: 'adultDialogue', source: 'lesson-adult' },
];

function findInLesson(
  lesson: LessonData,
  word: string
): WordExampleSentence | null {
  for (const group of LESSON_GROUPS) {
    const sentences = lesson[group.key] ?? [];
    for (const sentence of sentences) {
      const text = sentenceText(sentence);
      if (text.includes(word)) {
        return makeResult(
          word,
          text,
          group.source,
          lesson.id,
          sentence.translation,
          sentence.tokens
        );
      }
    }
  }
  for (const grammar of lesson.grammar ?? []) {
    for (const example of grammar.examples ?? []) {
      if (example.zh.includes(word)) {
        return makeResult(word, example.zh, 'grammar', lesson.id, example.en);
      }
    }
  }
  return null;
}

function resolveLessonHint(word: string, options: WordSentenceLookupOptions): string | undefined {
  const vocab = VOCAB_BY_WORD.get(word);
  if (vocab?.lessonId) return vocab.lessonId;
  const charItem = HANZI_BY_CHAR.get(word[0]);
  if (charItem?.lessonId) return charItem.lessonId;
  return options.lessonId;
}

/**
 * Resolve an example sentence for any Hanzi word or single character.
 * Chain: curated vocab example → lesson sentences/dialogue/main/reading →
 * grammar examples → Book 5 polyphone context sentences → curated map →
 * optional single-character fallback.
 */
export function getWordExampleSentence(
  word: string,
  options: WordSentenceLookupOptions = {}
): WordExampleSentence | null {
  const target = word.trim();
  if (!target) return null;
  const { fallbackChar = true } = options;

  const vocab = VOCAB_BY_WORD.get(target);
  if (vocab && vocab.exampleSentence.includes(target)) {
    return makeResult(
      target,
      vocab.exampleSentence,
      'vocab',
      vocab.lessonId,
      vocab.exampleEnglish
    );
  }

  const lessonHint = resolveLessonHint(target, options);
  if (lessonHint) {
    try {
      const lesson = getLessonById(lessonHint);
      const hit = findInLesson(lesson, target);
      if (hit) return hit;
    } catch {
      // Unknown lesson hint — fall through to the global sweep.
    }
  }

  for (const lesson of ALL_LESSONS) {
    if (lesson.id === lessonHint) continue;
    const hit = findInLesson(lesson, target);
    if (hit) return hit;
  }

  for (const poly of BOOK5_POLYPHONES) {
    for (const reading of poly.readings) {
      if (reading.contextSentence.includes(target)) {
        return makeResult(target, reading.contextSentence, 'polyphone');
      }
    }
  }

  const curated = COMPOUND_EXAMPLE_SENTENCES[target];
  if (curated) {
    const charLesson = HANZI_BY_CHAR.get(target[0])?.lessonId;
    return makeResult(target, curated, 'curated', charLesson);
  }

  if (fallbackChar && target.length > 1) {
    const seen = new Set<string>();
    for (const ch of target) {
      if (seen.has(ch)) continue;
      seen.add(ch);
      if (!/\p{Script=Han}/u.test(ch)) continue;
      const fallback = getWordExampleSentence(ch, {
        lessonId: lessonHint,
        fallbackChar: false,
      });
      if (fallback) {
        return { ...fallback, word: target, source: 'fallback-char' };
      }
    }
  }

  return null;
}

/** True when the target has a direct (non-fallback) example sentence. */
export function hasDirectWordSentence(word: string, lessonId?: string): boolean {
  const hit = getWordExampleSentence(word, { lessonId, fallbackChar: false });
  return Boolean(hit);
}
