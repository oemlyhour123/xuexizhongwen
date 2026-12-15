import type { HanziItem, LessonData, PrereqChar, ToneNum, VocabWord } from '../types/curriculum.ts';
import { LESSON_01 } from './lesson01.ts';
import { LESSON_02 } from './lesson02.ts';
import { LESSON_03 } from './lesson03.ts';
import { PREREQS_BOOKS_1_TO_4 } from './prereqsBooks1to4.ts';

export const UNIT1_LESSONS: LessonData[] = [LESSON_01, LESSON_02, LESSON_03];

const HANZI_REGEX = /\p{Script=Han}/gu;

export function extractHanziChars(text: string): string[] {
  return text.match(HANZI_REGEX) ?? [];
}

// Collect all Hanzi appearing in Unit 1 textbook passages (main + dialogue + reading)
export const UNIT1_TEXT_CHAR_SET: Set<string> = (() => {
  const set = new Set<string>();
  for (const lesson of UNIT1_LESSONS) {
    const groups = [lesson.mainText, lesson.dialogue, lesson.readingText, lesson.keySentences];
    for (const list of groups) {
      for (const s of list) {
        for (const tok of s.tokens) {
          for (const ch of extractHanziChars(tok.text)) {
            set.add(ch);
          }
        }
      }
    }
  }
  return set;
})();

export const PREREQS_CATALOG: PrereqChar[] = PREREQS_BOOKS_1_TO_4.map((item) => ({
  ...item,
  inUnit1: UNIT1_TEXT_CHAR_SET.has(item.char),
}));

// Unique character view for Diagnostic status tracking (deduplicates polyphones across books)
export const UNIQUE_PREREQ_CATALOG: PrereqChar[] = (() => {
  const map = new Map<string, PrereqChar>();
  for (const item of PREREQS_CATALOG) {
    const existing = map.get(item.char);
    if (!existing) {
      map.set(item.char, { ...item });
    } else {
      if (!existing.pinyin.includes(item.pinyin)) {
        existing.pinyin = `${existing.pinyin} / ${item.pinyin}`;
      }
      if (!existing.gloss.includes(item.gloss)) {
        existing.gloss = `${existing.gloss}; ${item.gloss}`;
      }
    }
  }
  return Array.from(map.values());
})();

export interface LexemeEntry {
  lexemeId: string;
  kind: 'hanzi' | 'vocab' | 'prereq';
  lessonId: string;
  word: string;
  traditional?: string;
  pinyin: string;
  tones: ToneNum[];
  gloss: string;
  tonePair?: string;
  exampleSentence?: string;
  examplePinyin?: string;
  exampleEnglish?: string;
  hanziItem?: HanziItem;
  vocabItem?: VocabWord;
}

export const ALL_HANZI: HanziItem[] = UNIT1_LESSONS.flatMap((l) => [
  ...l.hanzi,
  ...l.readingHanzi,
]);

export const ALL_VOCAB: VocabWord[] = UNIT1_LESSONS.flatMap((l) => [
  ...l.vocab,
  ...l.readingVocab,
]);

export const HANZI_BY_CHAR = new Map<string, HanziItem>(
  ALL_HANZI.map((h) => [h.char, h])
);

export const VOCAB_BY_WORD = new Map<string, VocabWord>(
  ALL_VOCAB.map((v) => [v.word, v])
);

export const LEXEME_MAP: Map<string, LexemeEntry> = (() => {
  const map = new Map<string, LexemeEntry>();

  for (const h of ALL_HANZI) {
    const id = `c-${h.char}`;
    map.set(id, {
      lexemeId: id,
      kind: 'hanzi',
      lessonId: h.lessonId,
      word: h.char,
      traditional: h.traditional,
      pinyin: h.pinyin,
      tones: [h.tone],
      gloss: h.gloss,
      exampleSentence: h.compounds[0]?.word,
      examplePinyin: h.compounds[0]?.pinyin,
      exampleEnglish: h.compounds[0]?.gloss,
      hanziItem: h,
    });
  }

  for (const v of ALL_VOCAB) {
    map.set(v.id, {
      lexemeId: v.id,
      kind: 'vocab',
      lessonId: v.lessonId,
      word: v.word,
      traditional: v.traditional,
      pinyin: v.pinyin,
      tones: v.tones,
      gloss: v.gloss,
      tonePair: v.tonePair,
      exampleSentence: v.exampleSentence,
      examplePinyin: v.examplePinyin,
      exampleEnglish: v.exampleEnglish,
      vocabItem: v,
    });
  }

  // Register Unit 1 prerequisite characters so "Need Review" prereqs can enter FSRS seamlessly
  for (const p of UNIQUE_PREREQ_CATALOG) {
    if (p.inUnit1) {
      const id = `p-${p.char}`;
      if (!map.has(`c-${p.char}`)) {
        map.set(id, {
          lexemeId: id,
          kind: 'prereq',
          lessonId: `book${p.book}-l${p.lesson}`,
          word: p.char,
          traditional: p.traditional,
          pinyin: p.pinyin,
          tones: [p.tone],
          gloss: p.gloss,
        });
      }
    }
  }

  return map;
})();

export function resolveLexemeId(text: string, explicitId?: string): string | undefined {
  if (explicitId && LEXEME_MAP.has(explicitId)) return explicitId;
  const v = VOCAB_BY_WORD.get(text);
  if (v) return v.id;
  if (text.length === 1) {
    if (LEXEME_MAP.has(`c-${text}`)) return `c-${text}`;
    if (LEXEME_MAP.has(`p-${text}`)) return `p-${text}`;
  }
  return explicitId;
}

export function getLessonById(id: string): LessonData {
  return UNIT1_LESSONS.find((l) => l.id === id) ?? LESSON_01;
}
