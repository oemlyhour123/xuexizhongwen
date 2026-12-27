export type ToneNum = 1 | 2 | 3 | 4 | 5;

/** Textbook volume number across the 5-book Zhongwen series. */
export type BookNumber = 1 | 2 | 3 | 4 | 5;
/** Canonical URL / registry book id. */
export type BookId = 'b1' | 'b2' | 'b3' | 'b4' | 'b5';
/** Editorial genre of a lesson (drives Reader layout, e.g. primer or poetry). */
export type LessonGenre = 'primer' | 'prose' | 'dialogue' | 'fable' | 'poetry' | 'biography';

export type TokenSource =
  | 'book1-4'
  | 'book5-new'
  | 'book5-reading'
  | 'proper'
  | 'punct';

export interface TextToken {
  text: string;
  pinyin: string;
  tones: ToneNum[];
  sandhi?: string;
  gloss: string;
  lexemeId?: string;
  source: TokenSource;
}

export interface Sentence {
  id: string;
  speaker?: string;
  tokens: TextToken[];
  translation: string;
  audioKey?: string;
}

export interface HanziComponent {
  part: string;
  role: 'semantic' | 'phonetic' | 'structural';
  hint: string;
}

export interface HanziCompound {
  word: string;
  pinyin: string;
  tones: ToneNum[];
  gloss: string;
}

export interface HanziItem {
  char: string;
  traditional: string;
  pinyin: string;
  tone: ToneNum;
  gloss: string;
  lessonId: string;
  lexemeId?: string;
  isReadingOnly?: boolean;
  radical: string;
  radicalName: string;
  components: HanziComponent[];
  etymologyNote: string;
  polyphoneAlert?: string;
  compounds: HanziCompound[];
}

export interface VocabWord {
  id: string;
  word: string;
  traditional?: string;
  pinyin: string;
  tones: ToneNum[];
  gloss: string;
  pos: string;
  lessonId: string;
  isReadingOnly?: boolean;
  exampleSentence: string;
  examplePinyin: string;
  exampleEnglish: string;
  tonePair?: string;
}

export interface GrammarExample {
  zh: string;
  pinyin: string;
  en: string;
}

export interface GrammarPoint {
  id: string;
  lessonId: string;
  pattern: string;
  title: string;
  explanation: string;
  l1Pitfall: string;
  examples: GrammarExample[];
  snowball?: string[];
  substitution?: {
    template: string;
    slots: string[][];
  };
}

export interface LookAlikePair {
  id: string;
  unitId: string;
  chars: [string, string];
  pinyins: [string, string];
  glosses: [string, string];
  distinctionHint: string;
  sampleWords: [string[], string[]];
}

export interface PrereqChar {
  char: string;
  traditional?: string;
  pinyin: string;
  tone: ToneNum;
  book: 1 | 2 | 3 | 4;
  lesson: number;
  gloss: string;
  inUnit1?: boolean;
  inUnits?: number[];
  inBook5?: boolean;
}

export interface ComponentBuilderItem {
  id: string;
  base: string;
  radical: string;
  target: string;
  pinyin: string;
  gloss: string;
  radicalChoices: string[];
  mode?: 'add-radical' | 'extract-radical';
}

export interface CollocationMatchItem {
  id: string;
  left: string;
  right: string;
  result: string;
  pinyin: string;
  gloss: string;
}

export interface MeasureWordClozeItem {
  id: string;
  before: string;
  after: string;
  answer: string;
  explanation: string;
}

export interface WordOrderMcqItem {
  id: string;
  prompt: string;
  options: { key: 'A' | 'B' | 'C' | 'D'; text: string }[];
  correct: 'A' | 'B' | 'C' | 'D';
  ruleNote: string;
}

export interface PolyphoneReading {
  pinyin: string;
  tone: ToneNum;
  gloss: string;
  exampleWords: string[];
  contextSentence: string;
  contextBlankPrompt: string;
  lessonRef: string;
}

export interface PolyphoneItem {
  id: string;
  char: string;
  unitIds: string[];
  summaryHint: string;
  readings: PolyphoneReading[];
}

export interface ReviewPinyinDictationItem {
  id: string;
  pinyin: string;
  answer: string;
  gloss: string;
}

export interface ReviewPronunciationMcqItem {
  id: string;
  promptSentence: string;
  dottedChar: string;
  options: { key: 'A' | 'B' | 'C' | 'D'; text: string }[];
  correct: 'A' | 'B' | 'C' | 'D';
  explanation: string;
}

export interface ReviewTypoFixItem {
  id: string;
  promptSentence: string;
  wrongChars: string[];
  rightChars: string[];
  hint: string;
}

export interface ReviewTrueFalseItem {
  id: string;
  statement: string;
  isTrue: boolean;
  explanation: string;
}

export interface ReviewSentenceCorrectItem {
  id: string;
  wrongSentence: string;
  modelCorrection: string;
  explanation: string;
  trapWord?: string;
}

export interface ReviewScrambleItem {
  id: string;
  chunks: string[];
  correctSentence: string;
  hint: string;
}

export interface ReviewRewriteItem {
  id: string;
  prompt: string;
  cue: string;
  modelAnswer: string;
  explanation: string;
}

export interface ReviewClozePassageBlank {
  id: string;
  answer: string;
  choices: string[];
  explanation: string;
}

export interface ReviewShortPassage {
  title: string;
  paragraphs: string[];
  questions: ReviewTrueFalseItem[];
}

export interface ReviewClozePassage {
  title: string;
  segments: Array<{ text: string; blank?: ReviewClozePassageBlank }>;
}

export interface UnitReviewData {
  id: 'review-1' | 'review-2' | 'review-3' | 'review-4' | 'final-review';
  title: string;
  subtitle: string;
  unitNumber?: number;
  pinyinDictation?: ReviewPinyinDictationItem[];
  pronunciationMcqs?: ReviewPronunciationMcqItem[];
  componentDrills?: ComponentBuilderItem[];
  collocationGroups?: CollocationMatchItem[][];
  typoFixes?: ReviewTypoFixItem[];
  clozeBanks?: Array<{
    title: string;
    bank: string[];
    items: MeasureWordClozeItem[];
  }>;
  sentenceCorrections?: ReviewSentenceCorrectItem[];
  scrambles?: ReviewScrambleItem[];
  rewrites?: ReviewRewriteItem[];
  wordOrderMcqs?: WordOrderMcqItem[];
  trueFalseItems?: ReviewTrueFalseItem[];
  shortPassage?: ReviewShortPassage;
  clozePassage?: ReviewClozePassage;
  zaojuWords?: Array<{ word: string; lessonId: string; hint: string }>;
}

export interface ZaojuPrompt {
  word: string;
  pinyin: string;
  gloss: string;
  hint: string;
  models: string[];
}

export interface DiscussionQuestion {
  zh: string;
  en: string;
}

/** Auto-gradable listening check shown in the dedicated Listen workspace. */
export interface LessonListeningDrill {
  id: string;
  kind: 'gist' | 'detail' | 'tone-pair' | 'dictation';
  audioText: string;
  audioKey?: string;
  prompt: string;
  options?: string[];
  answer: string;
  pinyin: string;
  explanation: string;
  lexemeId?: string;
}

/** Book-agnostic unit metadata returned by the multi-book registry. */
export interface BookUnitMeta {
  /** 'unit-1'..'unit-4' (b5) | 'b1-unit-1'..'b4-unit-4' (b1-b4) */
  id: string;
  bookNumber: BookNumber;
  number: 1 | 2 | 3 | 4;
  title: string;
  titleZh: string;
  subtitle: string;
  /** 'review-1' (b5) | 'b1-review-1' (b1-b4) */
  reviewQuizId: string;
  lessons: LessonData[];
}

export interface LessonData {
  id: string;
  /** Textbook volume (defaults to 5 for legacy Book 5 records). */
  bookNumber?: BookNumber;
  /** Canonical book id (defaults to 'b5'). */
  bookId?: BookId;
  /** Editorial genre; 'primer' selects the large-type character-card Reader layout. */
  genre?: LessonGenre;
  number: number;
  title: string;
  titlePinyin: string;
  titleEn: string;
  unit: number;
  mainText: Sentence[];
  dialogue: Sentence[];
  readingTitle: string;
  readingTitleEn: string;
  readingText: Sentence[];
  adultDialogueTitle: string;
  adultDialogue: Sentence[];
  hanzi: HanziItem[];
  readingHanzi: HanziItem[];
  vocab: VocabWord[];
  readingVocab: VocabWord[];
  keySentences: Sentence[];
  grammar: GrammarPoint[];
  zaojuPrompts: ZaojuPrompt[];
  discussionQuestions: DiscussionQuestion[];
  /** Optional targeted listening checks for Listen mode. */
  listeningDrills?: LessonListeningDrill[];
}
