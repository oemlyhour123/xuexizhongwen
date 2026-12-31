import { getBookIdFromNumber, ZHONGWEN_BOOK_VOLUMES } from '../data/bookCatalog.ts';
import { ALL_LESSONS, BOOK5_UNITS, getHanziLexemeId, PREREQS_CATALOG, resolveCharacterLexemeId } from '../data/curriculum.ts';
import { derivePinyinAndTones, getVerifiedEnglishGloss, getWordLexicon, normalizeLexiconPinyin } from '../data/wordLexicon.ts';
import { BOOK1_TO_4_GLOSSARY, BOOK1_TO_4_LESSONS } from '../data/zhongwenBridge.ts';
import type { BookId, HanziItem, ToneNum } from '../types/curriculum.ts';

export interface CurriculumLocation {
  readonly bookId: BookId;
  readonly lessonNumber: number;
  readonly unitNumber: number;
}

export interface CharacterTileEntry extends CurriculumLocation {
  readonly char: string;
  readonly pinyin: string;
  readonly tone: ToneNum;
  readonly en: string;
  readonly lexemeId?: string;
}

interface WordExample {
  readonly text: string;
  readonly pinyin: string;
  readonly en: string;
}

export interface WordOccurrence extends CurriculumLocation {
  readonly word: string;
  readonly pinyin: string;
  readonly tones: readonly ToneNum[];
  readonly en: string;
  readonly lexemeId?: string;
  readonly source: 'vocab' | 'reading-vocab' | 'glossary' | 'compound';
  readonly compoundOf?: string;
  readonly example?: WordExample;
}

export interface RelatedWordEntry extends WordOccurrence {
  readonly occurrences: readonly WordOccurrence[];
  readonly locked: boolean;
  readonly unlocksAt: CurriculumLocation;
}

interface VocabularyScope {
  readonly bookId: BookId;
  readonly unitNumber: number;
  readonly title: string;
  readonly introduced: readonly CharacterTileEntry[];
  readonly reused: readonly CharacterTileEntry[];
  readonly supplementary: readonly CharacterTileEntry[];
  readonly futureConstituents: readonly CharacterTileEntry[];
  readonly unmappedConstituents: readonly string[];
  readonly occurrences: readonly WordOccurrence[];
  readonly newWords: readonly WordOccurrence[];
}

export interface LessonVocabularyResult extends VocabularyScope {
  readonly scope: 'lesson';
  readonly lessonNumber: number;
}

export interface UnitVocabularyResult extends VocabularyScope {
  readonly scope: 'unit';
  readonly lessonNumbers: readonly number[];
}

interface LessonSource extends CurriculumLocation {
  title: string;
  core: CharacterTileEntry[];
  reading: CharacterTileEntry[];
  words: WordOccurrence[];
}

interface CurriculumWordIndex {
  getLesson(bookId: BookId, lessonNumber: number): LessonVocabularyResult | undefined;
  getUnit(bookId: BookId, unitNumber: number): UnitVocabularyResult | undefined;
  getWordOccurrences(word: string): readonly WordOccurrence[];
  getWordsContaining(char: string): readonly string[];
  getIntroduction(char: string): CharacterTileEntry | undefined;
}

const scopeKey = (bookId: BookId, number: number) => `${bookId}:${number}`;
const compareLocation = (a: CurriculumLocation, b: CurriculumLocation) =>
  a.bookId.localeCompare(b.bookId) || a.lessonNumber - b.lessonNumber;
const hanzi = (word: string) => new Set(word.match(/\p{Script=Han}/gu) ?? []);
const EMPTY = Object.freeze([]);
let cachedIndex: CurriculumWordIndex | undefined;

/** Compounds are evidence only when a textbook Hanzi record attests the pairing. */
export function buildCurriculumWordIndex(): CurriculumWordIndex {
  if (cachedIndex) return cachedIndex;
  const lexicon = getWordLexicon();
  const sources = new Map<string, LessonSource>();
  const createLesson = (location: CurriculumLocation, title: string): LessonSource => {
    const source = { ...location, title, core: [], reading: [], words: [] };
    sources.set(scopeKey(location.bookId, location.lessonNumber), source);
    return source;
  };
  const addWord = (
    lesson: LessonSource,
    source: WordOccurrence['source'],
    authored: { word: string; pinyin?: string; tones?: readonly ToneNum[]; gloss?: string },
    details?: Pick<WordOccurrence, 'example' | 'lexemeId' | 'compoundOf'>
  ) => {
    const word = authored.word.trim();
    if (!word || (details?.compoundOf && !word.includes(details.compoundOf))) return;
    const lookup = lexicon.lookup(word);
    const auto = lookup ?? derivePinyinAndTones(word);
    lesson.words.push(Object.freeze({
      bookId: lesson.bookId,
      lessonNumber: lesson.lessonNumber,
      unitNumber: lesson.unitNumber,
      word,
      source,
      pinyin: normalizeLexiconPinyin(authored.pinyin || auto.pinyin, word),
      tones: Object.freeze([...(authored.tones?.length ? authored.tones : auto.tones)]),
      en: getVerifiedEnglishGloss(authored.gloss, word) ?? getVerifiedEnglishGloss(lookup?.en, word) ?? '',
      lexemeId: details?.lexemeId ?? lookup?.lexemeId,
      compoundOf: details?.compoundOf,
      example: details?.example,
    }));
  };

  for (const lesson of BOOK1_TO_4_LESSONS) {
    createLesson({
      bookId: getBookIdFromNumber(lesson.book),
      lessonNumber: lesson.lesson,
      unitNumber: lesson.unit,
    }, lesson.titleEn);
  }
  for (const item of PREREQS_CATALOG) {
    const lesson = sources.get(scopeKey(getBookIdFromNumber(item.book), item.lesson));
    if (!lesson) continue;
    lesson.core.push(Object.freeze({
      bookId: lesson.bookId,
      lessonNumber: lesson.lessonNumber,
      unitNumber: lesson.unitNumber,
      char: item.char,
      pinyin: item.pinyin.split(' / ')[0].trim(),
      tone: item.tone,
      en: getVerifiedEnglishGloss(item.gloss, item.char) ?? '',
      lexemeId: resolveCharacterLexemeId(item.char),
    }));
  }
  for (const item of BOOK1_TO_4_GLOSSARY) {
    const lesson = sources.get(scopeKey(getBookIdFromNumber(item.book), item.lesson));
    if (lesson) addWord(lesson, 'glossary', item);
  }

  for (const lesson of ALL_LESSONS) {
    const location = { bookId: 'b5', lessonNumber: lesson.number, unitNumber: lesson.unit } as const;
    const target = createLesson(location, lesson.titleEn);
    const addHanzi = (item: HanziItem, destination: CharacterTileEntry[]) => {
      destination.push(Object.freeze({
        ...location,
        char: item.char,
        pinyin: item.pinyin,
        tone: item.tone,
        en: getVerifiedEnglishGloss(item.gloss, item.char) ?? '',
        lexemeId: getHanziLexemeId(item),
      }));
      for (const compound of item.compounds) {
        addWord(target, 'compound', compound, { compoundOf: item.char });
      }
    };
    for (const item of lesson.hanzi) addHanzi(item, target.core);
    for (const item of lesson.readingHanzi) addHanzi(item, target.reading);
    for (const [source, entries] of [['vocab', lesson.vocab], ['reading-vocab', lesson.readingVocab]] as const) {
      for (const item of entries) {
        const example = item.exampleSentence && item.exampleEnglish
          ? Object.freeze({ text: item.exampleSentence, pinyin: item.examplePinyin, en: item.exampleEnglish })
          : undefined;
        addWord(target, source, item, { lexemeId: item.id, example });
      }
    }
  }

  const orderedLessons = [...sources.values()].sort(compareLocation);
  const introductions = new Map<string, CharacterTileEntry>();
  const byWord = new Map<string, WordOccurrence[]>();
  const byChar = new Map<string, string[]>();
  for (const lesson of orderedLessons) {
    for (const entry of lesson.core) {
      if (!introductions.has(entry.char)) introductions.set(entry.char, entry);
    }
    for (const occurrence of lesson.words) {
      const previous = byWord.get(occurrence.word);
      if (previous) previous.push(occurrence);
      else byWord.set(occurrence.word, [occurrence]);
    }
  }
  const sourceRank = { vocab: 0, 'reading-vocab': 1, glossary: 2, compound: 3 };
  for (const [word, occurrences] of byWord) {
    occurrences.sort((a, b) => compareLocation(a, b) || sourceRank[a.source] - sourceRank[b.source]);
    Object.freeze(occurrences);
    for (const char of hanzi(word)) {
      const words = byChar.get(char);
      if (words) words.push(word);
      else byChar.set(char, [word]);
    }
  }
  for (const words of byChar.values()) Object.freeze(words);

  const classify = (lessons: readonly LessonSource[]) => {
    const inScope = new Set(lessons.map((lesson) => scopeKey(lesson.bookId, lesson.lessonNumber)));
    const includes = (location: CurriculumLocation) => inScope.has(scopeKey(location.bookId, location.lessonNumber));
    // Chronology is keyed by character, while a scoped tile retains its authored reading.
    const scopedReading = new Map<string, CharacterTileEntry>();
    for (const lesson of lessons) {
      if (lesson.bookId !== 'b5') continue;
      for (const entry of [...lesson.core, ...lesson.reading]) {
        if (entry.lexemeId !== introductions.get(entry.char)?.lexemeId && !scopedReading.has(entry.char)) {
          scopedReading.set(entry.char, entry);
        }
      }
    }
    const introduced = new Map<string, CharacterTileEntry>();
    const reused = new Map<string, CharacterTileEntry>();
    const supplementary = new Map<string, CharacterTileEntry>();
    const future = new Map<string, CharacterTileEntry>();
    const unmapped = new Set<string>();
    const occurrences = lessons.flatMap((lesson) => lesson.words);
    const newWords = new Map<string, WordOccurrence>();
    for (const { word } of occurrences) {
      const earliest = byWord.get(word)![0];
      if (includes(earliest)) newWords.set(word, earliest);
    }
    for (const lesson of lessons) {
      for (const entry of lesson.core) {
        const first = introductions.get(entry.char)!;
        if (includes(first)) introduced.set(entry.char, scopedReading.get(entry.char) ?? first);
        else if (scopedReading.has(entry.char)) reused.set(entry.char, scopedReading.get(entry.char)!);
      }
      for (const entry of lesson.reading) {
        if (!supplementary.has(entry.char)) supplementary.set(entry.char, entry);
      }
    }
    for (const word of newWords.keys()) {
      for (const char of hanzi(word)) {
        const first = introductions.get(char);
        if (introduced.has(char)) continue;
        if (first && compareLocation(first, lessons[0]) < 0) reused.set(char, scopedReading.get(char) ?? first);
        else if (first) future.set(char, first);
        else if (!supplementary.has(char)) unmapped.add(char);
      }
    }
    for (const char of supplementary.keys()) {
      if (introduced.has(char) || reused.has(char)) supplementary.delete(char);
    }
    return {
      introduced: Object.freeze([...introduced.values()]),
      reused: Object.freeze([...reused.values()]),
      supplementary: Object.freeze([...supplementary.values()]),
      futureConstituents: Object.freeze([...future.values()]),
      unmappedConstituents: Object.freeze([...unmapped]),
      occurrences: Object.freeze(occurrences),
      newWords: Object.freeze([...newWords.values()]),
    };
  };

  const lessons = new Map<string, LessonVocabularyResult>();
  for (const lesson of orderedLessons) {
    const { bookId, lessonNumber, unitNumber, title } = lesson;
    lessons.set(scopeKey(bookId, lessonNumber), Object.freeze({
      scope: 'lesson', bookId, lessonNumber, unitNumber, title, ...classify([lesson]),
    }));
  }

  const units = new Map<string, UnitVocabularyResult>();
  for (const { bookId, unitTitles } of ZHONGWEN_BOOK_VOLUMES) {
    for (const [index, title] of unitTitles.entries()) {
      const unitNumber = index + 1;
      const unitLessons = orderedLessons.filter((lesson) => lesson.bookId === bookId && lesson.unitNumber === unitNumber);
      if (!unitLessons.length) continue;
      const displayTitle = bookId === 'b5' ? BOOK5_UNITS[index].title.replace(/^Unit \d+ · /i, '') : title;
      units.set(scopeKey(bookId, unitNumber), Object.freeze({
        scope: 'unit', bookId, unitNumber, title: displayTitle,
        lessonNumbers: Object.freeze(unitLessons.map((lesson) => lesson.lessonNumber)),
        ...classify(unitLessons),
      }));
    }
  }

  cachedIndex = Object.freeze({
    getLesson: (bookId, number) => lessons.get(scopeKey(bookId, number)),
    getUnit: (bookId, number) => units.get(scopeKey(bookId, number)),
    getWordOccurrences: (word) => byWord.get(word) ?? EMPTY,
    getWordsContaining: (char) => byChar.get(char) ?? EMPTY,
    getIntroduction: (char) => introductions.get(char),
  } satisfies CurriculumWordIndex);
  return cachedIndex;
}

export function getLessonVocabulary(bookId: BookId, lessonNumber: number): LessonVocabularyResult | undefined {
  return buildCurriculumWordIndex().getLesson(bookId, lessonNumber);
}

export function getUnitVocabulary(bookId: BookId, unitNumber: number): UnitVocabularyResult | undefined {
  return buildCurriculumWordIndex().getUnit(bookId, unitNumber);
}

export function getFirstCharacterIntroduction(char: string): CharacterTileEntry | undefined {
  return buildCurriculumWordIndex().getIntroduction(char);
}

export function getRelatedWordsForChar(char: string, currentBookId: BookId, currentLessonNumber: number): RelatedWordEntry[] {
  const index = buildCurriculumWordIndex();
  return index.getWordsContaining(char).filter((word) => word.includes(char)).map((word) => {
    const occurrences = index.getWordOccurrences(word);
    const first = occurrences[0];
    const { bookId, lessonNumber, unitNumber } = first;
    return {
      ...first,
      occurrences,
      unlocksAt: { bookId, lessonNumber, unitNumber },
      locked: bookId > currentBookId || (bookId === currentBookId && lessonNumber > currentLessonNumber),
    };
  }).sort(compareLocation);
}
