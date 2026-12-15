export type ToneNum = 1 | 2 | 3 | 4 | 5;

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

export interface LessonData {
  id: string;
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
}
