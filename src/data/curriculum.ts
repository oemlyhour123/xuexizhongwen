import type { HanziItem, LessonData, PrereqChar, ToneNum, VocabWord } from '../types/curriculum.ts';
import { LESSON_01 } from './lesson01.ts';
import { LESSON_02 } from './lesson02.ts';
import { LESSON_03 } from './lesson03.ts';
import { LESSON_04 } from './lesson04.ts';
import { LESSON_05 } from './lesson05.ts';
import { LESSON_06 } from './lesson06.ts';
import { LESSON_07 } from './lesson07.ts';
import { LESSON_08 } from './lesson08.ts';
import { LESSON_09 } from './lesson09.ts';
import { LESSON_10 } from './lesson10.ts';
import { LESSON_11 } from './lesson11.ts';
import { LESSON_12 } from './lesson12.ts';
import { PREREQS_BOOKS_1_TO_4 } from './prereqsBooks1to4.ts';

export interface UnitMeta {
  id: string;
  number: number;
  title: string;
  titleZh: string;
  subtitle: string;
  reviewId: 'review-1' | 'review-2' | 'review-3' | 'review-4';
  lessons: LessonData[];
}

export const UNIT1_LESSONS: LessonData[] = [LESSON_01, LESSON_02, LESSON_03];
export const UNIT2_LESSONS: LessonData[] = [LESSON_04, LESSON_05, LESSON_06];
export const UNIT3_LESSONS: LessonData[] = [LESSON_07, LESSON_08, LESSON_09];
export const UNIT4_LESSONS: LessonData[] = [LESSON_10, LESSON_11, LESSON_12];

export const ALL_LESSONS: LessonData[] = [
  ...UNIT1_LESSONS,
  ...UNIT2_LESSONS,
  ...UNIT3_LESSONS,
  ...UNIT4_LESSONS,
];

export const BOOK5_UNITS: UnitMeta[] = [
  {
    id: 'unit-1',
    number: 1,
    title: 'Unit 1 · Everyday Commerce',
    titleZh: '第一单元 · 日常与出行',
    subtitle: 'Shopping, Highway Gas Stop & Dining Out (L1–L3)',
    reviewId: 'review-1',
    lessons: UNIT1_LESSONS,
  },
  {
    id: 'unit-2',
    number: 2,
    title: 'Unit 2 · Fables & Idioms',
    titleZh: '第二单元 · 寓言与成语',
    subtitle: 'Wolf & Lamb, Fox & Grapes, Classical Chengyu (L4–L6)',
    reviewId: 'review-2',
    lessons: UNIT2_LESSONS,
  },
  {
    id: 'unit-3',
    number: 3,
    title: 'Unit 3 · Poetry, Heritage & Space',
    titleZh: '第三单元 · 诗词、华埠与飞天',
    subtitle: 'Classical Poems, Chinatown & Shenzhou-5 (L7–L9)',
    reviewId: 'review-3',
    lessons: UNIT3_LESSONS,
  },
  {
    id: 'unit-4',
    number: 4,
    title: 'Unit 4 · Wisdom & Dedication',
    titleZh: '第四单元 · 智慧与钻研',
    subtitle: 'Cao Chong, Einstein & Li Shizhen (L10–L12)',
    reviewId: 'review-4',
    lessons: UNIT4_LESSONS,
  },
];

function extractHanziChars(str: string): string[] {
  return str.match(/\p{Script=Han}/gu) ?? [];
}

function collectCharSetForLessons(lessons: LessonData[]): Set<string> {
  const set = new Set<string>();
  for (const lesson of lessons) {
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
}

// Collect all Hanzi appearing in Unit 1–4 textbook passages (main + dialogue + reading + key sentences)
export const UNIT1_TEXT_CHAR_SET: Set<string> = collectCharSetForLessons(UNIT1_LESSONS);

export const UNIT_TEXT_CHAR_SETS: Record<number, Set<string>> = {
  1: UNIT1_TEXT_CHAR_SET,
  2: collectCharSetForLessons(UNIT2_LESSONS),
  3: collectCharSetForLessons(UNIT3_LESSONS),
  4: collectCharSetForLessons(UNIT4_LESSONS),
};

export const BOOK5_TEXT_CHAR_SET: Set<string> = (() => {
  const all = new Set<string>();
  for (const set of Object.values(UNIT_TEXT_CHAR_SETS)) {
    for (const ch of set) all.add(ch);
  }
  return all;
})();

export const PREREQS_CATALOG: PrereqChar[] = PREREQS_BOOKS_1_TO_4.map((item) => {
  const inUnits = [1, 2, 3, 4].filter((u) => UNIT_TEXT_CHAR_SETS[u].has(item.char));
  return {
    ...item,
    inUnit1: inUnits.includes(1),
    inUnits,
    inBook5: inUnits.length > 0,
  };
});

// Unique character view for Diagnostic status tracking (deduplicates polyphones across books)
export const UNIQUE_PREREQ_CATALOG: PrereqChar[] = (() => {
  const map = new Map<string, PrereqChar>();
  for (const item of PREREQS_CATALOG) {
    const existing = map.get(item.char);
    if (!existing) {
      map.set(item.char, { ...item, inUnits: [...(item.inUnits ?? [])] });
    } else {
      if (!existing.pinyin.includes(item.pinyin)) {
        existing.pinyin = `${existing.pinyin} / ${item.pinyin}`;
      }
      if (!existing.gloss.includes(item.gloss)) {
        existing.gloss = `${existing.gloss}; ${item.gloss}`;
      }
      const mergedUnits = new Set([...(existing.inUnits ?? []), ...(item.inUnits ?? [])]);
      existing.inUnits = Array.from(mergedUnits).sort((a, b) => a - b);
      existing.inUnit1 = Boolean(existing.inUnit1 || item.inUnit1);
      existing.inBook5 = Boolean(existing.inBook5 || item.inBook5);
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

export const ALL_HANZI: HanziItem[] = ALL_LESSONS.flatMap((l) => [
  ...l.hanzi,
  ...l.readingHanzi,
]);

export const ALL_VOCAB: VocabWord[] = ALL_LESSONS.flatMap((l) => [
  ...l.vocab,
  ...l.readingVocab,
]);

// Core main 生字 always wins over earlier/later reading-only occurrences on collision (e.g. 每, 因, 所, 旁, 越, 暗, 晨, 民, 重, 杀)
export const HANZI_BY_CHAR: Map<string, HanziItem> = (() => {
  const map = new Map<string, HanziItem>();
  for (const h of ALL_HANZI) {
    if (h.isReadingOnly) map.set(h.char, h);
  }
  for (const h of ALL_HANZI) {
    if (!h.isReadingOnly) map.set(h.char, h);
  }
  return map;
})();

export const VOCAB_BY_WORD = new Map<string, VocabWord>(
  ALL_VOCAB.map((v) => [v.word, v])
);

export function getHanziLexemeId(h: Pick<HanziItem, 'char' | 'lexemeId'>): string {
  return h.lexemeId ?? `c-${h.char}`;
}

export const LEXEME_MAP: Map<string, LexemeEntry> = (() => {
  const map = new Map<string, LexemeEntry>();

  const readingHanzi = ALL_HANZI.filter((h) => h.isReadingOnly);
  const mainHanzi = ALL_HANZI.filter((h) => !h.isReadingOnly);

  for (const h of [...readingHanzi, ...mainHanzi]) {
    const id = getHanziLexemeId(h);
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

  // Register ALL 597 Books 1-4 prerequisite characters so any prereq can enter FSRS cleanly
  for (const p of UNIQUE_PREREQ_CATALOG) {
    if (!map.has(`c-${p.char}`)) {
      const id = `p-${p.char}`;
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

  return map;
})();

export function resolveCharacterLexemeId(char: string): string | undefined {
  if (!char || char.length !== 1) return undefined;
  if (LEXEME_MAP.has(`c-${char}`)) return `c-${char}`;
  if (LEXEME_MAP.has(`p-${char}`)) return `p-${char}`;
  return undefined;
}

export function resolveLexemeId(text: string, explicitId?: string): string | undefined {
  if (explicitId) {
    if (LEXEME_MAP.has(explicitId)) return explicitId;
    if (explicitId.startsWith('c-')) {
      const ch = explicitId.slice(2);
      if (ch.length === 1 && LEXEME_MAP.has(`p-${ch}`)) return `p-${ch}`;
    } else if (explicitId.startsWith('p-')) {
      const ch = explicitId.slice(2);
      if (ch.length === 1 && LEXEME_MAP.has(`c-${ch}`)) return `c-${ch}`;
    }
  }
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const v = VOCAB_BY_WORD.get(trimmed);
  if (v && LEXEME_MAP.has(v.id)) return v.id;
  if (trimmed.length === 1) {
    return resolveCharacterLexemeId(trimmed);
  }
  return undefined;
}

export function getLessonById(id: string): LessonData {
  return ALL_LESSONS.find((l) => l.id === id) ?? LESSON_01;
}

export function getUnitForLesson(lessonId: string): UnitMeta {
  return BOOK5_UNITS.find((u) => u.lessons.some((l) => l.id === lessonId)) ?? BOOK5_UNITS[0];
}

export function getHanziInLesson(lessonId: string, char: string): HanziItem | undefined {
  const lesson = getLessonById(lessonId);
  return (
    lesson.hanzi.find((h) => h.char === char) ??
    lesson.readingHanzi.find((h) => h.char === char) ??
    HANZI_BY_CHAR.get(char)
  );
}
