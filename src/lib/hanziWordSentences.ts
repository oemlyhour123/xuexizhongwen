import { pinyin } from 'pinyin-pro';
import { BOOK5_POLYPHONES } from '../data/book5Reviews.ts';
import { COMPOUND_EXAMPLE_SENTENCES } from '../data/compoundExampleSentences.ts';
import {
  ALL_LESSONS,
  getLessonById,
  HANZI_BY_CHAR,
  VOCAB_BY_WORD,
} from '../data/curriculum.ts';
import type { LessonData, ToneNum } from '../types/curriculum.ts';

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
}

export interface WordSentenceLookupOptions {
  /** MSW-style lesson hint used when the word itself is not in a vocab list. */
  lessonId?: string;
  /** When no sentence contains the whole word, retry with its individual characters. */
  fallbackChar?: boolean;
}

function toSentencePinyin(sentence: string): string {
  try {
    return pinyin(sentence, { toneType: 'symbol' });
  } catch {
    return '';
  }
}

export function getWordPinyin(word: string): string {
  try {
    return pinyin(word, { toneType: 'symbol' });
  } catch {
    return '';
  }
}

export function getWordTones(word: string): ToneNum[] {
  try {
    return pinyin(word, { toneType: 'num', type: 'array' }).map((entry): ToneNum => {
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
  translation?: string
): WordExampleSentence {
  return {
    word,
    sentence,
    sentencePinyin: toSentencePinyin(sentence),
    pinyin: getWordPinyin(word),
    translation,
    source,
    lessonId,
  };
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
        return makeResult(word, text, group.source, lesson.id, sentence.translation);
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
