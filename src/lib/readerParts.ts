import type { ReviewLogEntry } from './fsrs.ts';
import { LEXEME_MAP } from '../data/curriculum.ts';
import { getLessonIllustrations } from '../data/lessonIllustrations.ts';
import { LESSON7_POEMS, type PoemMeta } from '../data/poetryParaphrases.ts';
import type { LessonData, Sentence } from '../types/curriculum.ts';
import { buildPronunciationChoices } from './focusReview.ts';
import type { GuidedPracticeItem } from './guidedVocabularyPractice.ts';

export type ReaderRegisterTab = 'main' | 'dialogue' | 'reading' | 'adult';
export type ReaderPassageMode = 'parts' | 'full';

export interface ReaderPartItem extends Sentence {
  fragmentId: string;
  sentenceId: string;
  tokenStart: number;
  tokenEnd: number;
  /** Half-open offsets into the joined original token text. */
  charStart: number;
  charEnd: number;
  illustrationIds: readonly string[];
  isFragment: boolean;
  isFinalFragment: boolean;
}

export interface ReaderPart {
  id: string;
  title: string;
  objective: string;
  items: ReaderPartItem[];
  illustrationIds: string[];
  poemId?: PoemMeta['id'];
}

export function buildFoundationReadingParts<T>(keySentence: string | undefined, words: readonly T[]) {
  const clauses = keySentence?.match(/[^，、；。？！]*[，、；。？！]+|[^，、；。？！]+$/gu) ?? [];
  const total = Math.max(1, clauses.length, Math.ceil(words.length / 4));
  return Array.from({ length: total }, (_, index) => ({
    id: 'foundation-' + index,
    text: clauses[index],
    words: words.slice(index * 4, (index + 1) * 4),
  }));
}

const PART_LENGTH = 55;
const REGISTERS = {
  main: 'mainText',
  dialogue: 'dialogue',
  reading: 'readingText',
  adult: 'adultDialogue',
} as const;

export function canMarkWholeLessonRead(
  register: ReaderRegisterTab,
  partIndex: number,
  totalParts: number,
  viewMode: ReaderPassageMode
): boolean {
  return register === 'main' && totalParts > 0 && (viewMode === 'full' || partIndex === totalParts - 1);
}

export function getReaderRegisterSentences(lesson: LessonData, register: ReaderRegisterTab): Sentence[] {
  return lesson[REGISTERS[register]];
}

export function buildFragmentSentence(
  sentence: Sentence,
  tokenStart: number,
  tokenEnd: number,
  fragmentId: string,
  illustrationIds: readonly string[] = []
): ReaderPartItem {
  const isFragment = tokenStart > 0 || tokenEnd < sentence.tokens.length;
  const offset = (end: number) => sentence.tokens.slice(0, end).reduce((sum, token) => sum + token.text.length, 0);
  return {
    ...sentence,
    id: isFragment ? fragmentId : sentence.id,
    fragmentId: isFragment ? fragmentId : sentence.id,
    sentenceId: sentence.id,
    tokenStart,
    tokenEnd,
    charStart: offset(tokenStart),
    charEnd: offset(tokenEnd),
    tokens: isFragment ? sentence.tokens.slice(tokenStart, tokenEnd) : sentence.tokens,
    audioKey: isFragment ? undefined : sentence.audioKey,
    illustrationIds,
    isFragment,
    isFinalFragment: tokenEnd === sentence.tokens.length,
  };
}

function sliceSentence(sentence: Sentence, illustrationIds: string[], split: boolean): ReaderPartItem[] {
  const { tokens } = sentence;
  const offsets = [0];
  for (const token of tokens) offsets.push(offsets[offsets.length - 1] + token.text.length);
  if (!split || offsets[tokens.length] <= PART_LENGTH) {
    return [buildFragmentSentence(sentence, 0, tokens.length, sentence.id, illustrationIds)];
  }

  const sentenceEnds: number[] = [];
  const clauseEnds: number[] = [];
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if (tokens[i].source !== 'punct') continue;
    if (/[。！？；]/u.test(tokens[i].text)) {
      // Grouped punctuation may also contain the next opening quote.
      while (tokens[i + 1]?.source === 'punct' && /^[。！？；”’」』》）】]+$/u.test(tokens[i + 1].text)) i += 1;
      sentenceEnds.push(i + 1);
    } else if (/[，、：]/u.test(tokens[i].text)) {
      clauseEnds.push(i + 1);
    }
  }
  sentenceEnds.push(tokens.length);

  const items: ReaderPartItem[] = [];
  let start = 0;
  while (start < tokens.length) {
    const fits = (end: number) => end > start && offsets[end] - offsets[start] <= PART_LENGTH;
    const end = sentenceEnds.findLast(fits) ?? clauseEnds.findLast(fits) ??
      sentenceEnds.find((index) => index > start)!;
    items.push(buildFragmentSentence(sentence, start, end, [sentence.id, start, end].join('~'), illustrationIds));
    start = end;
  }
  return items;
}

function groupExchanges(sentences: Sentence[]): Sentence[][] {
  const groups: Sentence[][] = [];
  for (let i = 0; i < sentences.length;) {
    const remaining = sentences.length - i;
    let size = Math.min(remaining, remaining === 4 ? 4 : 3);
    // Prefer a complete exchange when speakers alternate, without leaving a lone turn.
    if (remaining >= 5 && sentences[i].speaker === sentences[i + 2].speaker) size = 2;
    groups.push(sentences.slice(i, i + size));
    i += size;
  }
  return groups;
}

export function buildReaderParts(lesson: LessonData, register: ReaderRegisterTab): ReaderPart[] {
  const sentences = getReaderRegisterSentences(lesson, register);
  if (!sentences.length) return [];
  const plates = getLessonIllustrations(lesson.id, register);
  const parts: ReaderPart[] = [];
  const addPart = (items: ReaderPartItem[], title: string, objective: string, poemId?: PoemMeta['id']) => {
    if (!items.length) return;
    parts.push({
      id: poemId ?? [register, items[0].fragmentId].join('-'),
      title,
      objective,
      items,
      illustrationIds: [...new Set(items.flatMap((item) => item.illustrationIds))],
      poemId,
    });
  };
  const addProse = (items: ReaderPartItem[], title: string, objective: string) => {
    let group: ReaderPartItem[] = [];
    let length = 0;
    for (const item of items) {
      const itemLength = item.charEnd - item.charStart;
      if (group.length && (group.length >= 3 || length + itemLength > 100)) {
        addPart(group, title, objective);
        group = [];
        length = 0;
      }
      group.push(item);
      length += itemLength;
    }
    addPart(group, title, objective);
  };

  const poems = lesson.id === 'lesson-7' ? LESSON7_POEMS.filter((poem) => poem.register === register) : [];
  if (poems.length) {
    for (const [index, poem] of poems.entries()) {
      const plate = plates[index];
      const items = sentences.filter((sentence) => poem.sentenceIds.includes(sentence.id))
        .flatMap((sentence) => sliceSentence(sentence, plate ? [plate.id] : [], false));
      addPart(items, poem.title, 'Listen for the rhythm of each line.', poem.id);
    }
    return parts;
  }

  if (lesson.id === 'lesson-6' && register === 'main') {
    const secondStory = sentences.findIndex((sentence) => sentence.speaker === '《刻舟求剑》');
    if (secondStory > 0) {
      const storyItems = (story: Sentence[], plateIndex: number) =>
        story.flatMap((sentence) => sliceSentence(sentence, plates[plateIndex] ? [plates[plateIndex].id] : [], true));
      const firstStory = sentences.slice(0, secondStory);
      addProse(storyItems(firstStory.slice(0, 2), 0), '守株待兔', 'Follow what happens when the farmer finds the hare.');
      addProse(storyItems(firstStory.slice(2), 0), '守株待兔', 'Read what happens when the farmer waits for another hare.');
      addProse(storyItems(sentences.slice(secondStory), 1), '刻舟求剑', 'Follow the search for the sword.');
      return parts;
    }
  }

  if (register === 'dialogue' || register === 'adult') {
    for (const group of groupExchanges(sentences)) {
      addPart(group.flatMap((sentence) => sliceSentence(sentence, [], false)),
        register === 'dialogue' ? 'Dialogue' : 'Adult dialogue',
        'Listen to the exchange, then repeat a line aloud.');
    }
    return parts;
  }

  // Assign the opening illustration to the original first paragraph before slicing.
  const firstParagraphEnd = sentences.length === 4 ? 2 : Math.min(sentences.length, 3);
  const items = sentences.flatMap((sentence, index) =>
    sliceSentence(sentence, index < firstParagraphEnd ? plates.map((plate) => plate.id) : [], true));
  addProse(items, register === 'main' ? lesson.title : lesson.readingTitle,
    'Listen to this passage and read it at your own pace.');
  return parts;
}

export function areAllFragmentsListened(
  sentenceId: string,
  fragmentsBySentenceId: ReadonlyMap<string, readonly ReaderPartItem[]>,
  listenedIds: ReadonlySet<string>
): boolean {
  const fragments = fragmentsBySentenceId.get(sentenceId);
  return Boolean(fragments?.length && fragments.every(({ fragmentId }) => listenedIds.has(fragmentId)));
}

export function buildPartWordCheck(part: ReaderPart, lesson: LessonData): GuidedPracticeItem | undefined {
  const pool = [...lesson.vocab, ...lesson.readingVocab].flatMap(({ id }) => {
    const entry = LEXEME_MAP.get(id);
    return entry ? [entry] : [];
  });
  for (const item of part.items) {
    for (const token of item.tokens) {
      const entry = pool.find((word) => word.word === token.text && word.pinyin === token.pinyin);
      if (!entry) continue;
      const { correct, options } = buildPronunciationChoices(entry, pool, part.id);
      if (options.length < 3) continue;
      return {
        id: part.id + '-word',
        kind: 'pronunciation',
        target: { word: token.text, pinyin: token.pinyin, tones: token.tones, en: token.gloss, lexemeId: entry.lexemeId },
        prompt: token.text,
        options,
        answer: correct,
      };
    }
  }
}

function readPreference(key: string): unknown {
  try {
    const value = localStorage.getItem(key);
    return value === null ? null : JSON.parse(value);
  } catch {
    return null;
  }
}

function writePreference(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The reader still works when storage is blocked.
  }
}

const partKey = (lessonId: string, register: ReaderRegisterTab) => ['zhongwen5.reader.part', lessonId, register].join('.');

export function saveLastReaderPart(lessonId: string, register: ReaderRegisterTab, partId: string): void {
  writePreference(partKey(lessonId, register), partId);
}

export function loadLastReaderPart(lessonId: string, register: ReaderRegisterTab): string | null {
  const value = readPreference(partKey(lessonId, register));
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function loadReaderPassageMode(): ReaderPassageMode {
  return readPreference('zhongwen5.reader.passage-mode') === 'full' ? 'full' : 'parts';
}

export function saveReaderPassageMode(mode: ReaderPassageMode): void {
  writePreference('zhongwen5.reader.passage-mode', mode);
}

function storedIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

export function loadCompletedReaderParts(lessonId: string, register: ReaderRegisterTab): string[] {
  return storedIds(readPreference(partKey(lessonId, register) + '.completed'));
}

export function saveCompletedReaderParts(lessonId: string, register: ReaderRegisterTab, ids: readonly string[]): void {
  writePreference(partKey(lessonId, register) + '.completed', ids);
}

interface FragmentProgress {
  listened: Set<string>;
  credited: Set<string>;
}

function fragmentProgressKey(ownerScopeKey: string, lessonId: string, register: ReaderRegisterTab): string {
  return partKey(lessonId, register) + '.listening.' + encodeURIComponent(ownerScopeKey);
}

export function getReaderListeningLogKeys(sentenceId: string): string[] {
  return ['read-', 'listen-', 'shadow-'].map((prefix) => prefix + sentenceId);
}

export function loadReaderFragmentProgress(
  ownerScopeKey: string,
  lessonId: string,
  register: ReaderRegisterTab,
  logs: readonly Pick<ReviewLogEntry, 'lexemeId'>[],
  sentenceIds: Iterable<string>
): FragmentProgress {
  const value = readPreference(fragmentProgressKey(ownerScopeKey, lessonId, register));
  const progress = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const logKeys = new Set(logs.map(({ lexemeId }) => lexemeId));
  const credited = new Set([...sentenceIds].filter((id) => getReaderListeningLogKeys(id).some((key) => logKeys.has(key))));
  return { listened: new Set(storedIds(progress.listened)), credited };
}

export function saveReaderFragmentProgress(
  ownerScopeKey: string,
  lessonId: string,
  register: ReaderRegisterTab,
  progress: FragmentProgress
): void {
  writePreference(fragmentProgressKey(ownerScopeKey, lessonId, register), {
    listened: [...progress.listened],
    credited: [...progress.credited],
  });
}
