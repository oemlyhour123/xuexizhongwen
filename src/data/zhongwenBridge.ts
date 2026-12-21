import type {
  HanziComponent,
  HanziItem,
  PrereqChar,
  TextToken,
} from '../types/curriculum.ts';
import type { AdaptiveVisibilityState } from '../lib/pinyinTools.ts';
import { PREREQS_BOOKS_1_TO_4 } from './prereqsBooks1to4.ts';
import { ALL_LESSONS } from './curriculum.ts';
import { BOOK5_POLYPHONES } from './book5Reviews.ts';

// ============================================================================
// Types
// ============================================================================

export interface Book1To4LessonMeta {
  book: 1 | 2 | 3 | 4;
  lesson: number;
  unit: 1 | 2 | 3 | 4;
  title: string;
  titleEn: string;
  readingTitle?: string;
  readingTitleEn?: string;
  keySentence?: string;
  keySentenceEn?: string;
}

export interface Book1To4GlossaryEntry {
  word: string;
  book: 1 | 2 | 3 | 4;
  lesson: number;
}

export interface LessonCurriculumBridgePredecessor {
  book: 1 | 2 | 3 | 4;
  lesson: number;
  connection: string;
}

export interface LessonCurriculumBridge {
  predecessors: LessonCurriculumBridgePredecessor[];
}

export interface GrammarPrerequisiteBridge {
  book: 1 | 2 | 3 | 4;
  lesson: number;
  keySentence: string;
  keySentenceEn: string;
  bridgeNote: string;
}

export interface CharOrigin {
  char: string;
  book: number;
  lesson: number;
  lessonTitle: string;
  pinyin: string;
  gloss: string;
}

export interface Book5FirstLesson {
  lessonNumber: number;
  lessonId: string;
  lessonTitle: string;
  isReadingOnly: boolean;
}

export interface HanziComponentOrigin extends HanziComponent {
  origin?: CharOrigin;
}

export interface PolyphonePriorEntry {
  book: number;
  lesson: number;
  lessonTitle: string;
  pinyin: string;
  gloss: string;
}

export interface PolyphoneEvolution {
  char: string;
  priorEntries: PolyphonePriorEntry[];
  book5Readings: string[];
  newInBook5Readings: string[];
  book5LessonRef?: string;
  summary: string;
}

export type TokenProvenanceKind =
  | 'punct'
  | 'proper'
  | 'book1-4'
  | 'book5-current'
  | 'book5-earlier'
  | 'book5-upcoming'
  | 'extension';

export interface TokenProvenance {
  kind: TokenProvenanceKind;
  badgeLabel: string;
  charOrigins: CharOrigin[];
  book5Origin?: { lessonNumber: number; lessonId: string; lessonTitle: string };
  glossaryWords: string[];
  untaughtChars: string[];
}

export interface EnrichedLessonPredecessor extends LessonCurriculumBridgePredecessor {
  lessonMeta?: Book1To4LessonMeta;
}

export interface LessonBridgeStats {
  totalHanziOccurrences: number;
  b14Occurrences: number;
  b14SharePct: number;
  uniqueB14Chars: string[];
  b14ByBook: Record<1 | 2 | 3 | 4, number>;
  clearedCount: number;
  flaggedCount: number;
  unassessedCount: number;
  flaggedChars: string[];
  predecessors: EnrichedLessonPredecessor[];
}

export interface PrereqOriginResult {
  entries: Array<PrereqChar & { lessonMeta?: Book1To4LessonMeta }>;
  glossaryWords: Array<{ word: string; book: number; lesson: number }>;
}

// ============================================================================
// 1. Books 1–4 complete 48-lesson catalog (verified against Z1–Z4 TOCs & 句子)
// ============================================================================

export const BOOK1_TO_4_LESSONS: Book1To4LessonMeta[] = [
  // ---------------------------- Book 1 (Z1) ----------------------------
  { book: 1, lesson: 1, unit: 1, title: '识字（一）', titleEn: 'Character Recognition 1 (Numbers)' },
  { book: 1, lesson: 2, unit: 1, title: '识字（二）', titleEn: 'Character Recognition 2 (Body & Size)' },
  { book: 1, lesson: 3, unit: 1, title: '识字（三）', titleEn: 'Character Recognition 3 (Nature)' },
  { book: 1, lesson: 4, unit: 2, title: '识字（四）', titleEn: 'Character Recognition 4 (Position & Motion)' },
  { book: 1, lesson: 5, unit: 2, title: '识字（五）', titleEn: 'Character Recognition 5 (Weather & Seasons)' },
  { book: 1, lesson: 6, unit: 2, title: '识字（六）', titleEn: 'Character Recognition 6 (Colors & Animals)' },
  {
    book: 1,
    lesson: 7,
    unit: 3,
    title: '小学生',
    titleEn: 'Primary School Student',
    readingTitle: '中文学校是我家',
    keySentence: '我是小学生。',
    keySentenceEn: 'I am a primary school student.',
  },
  {
    book: 1,
    lesson: 8,
    unit: 3,
    title: '我去学校',
    titleEn: 'I Go to School',
    readingTitle: '去学校',
    keySentence: '我去学校。',
    keySentenceEn: 'I go to school.',
  },
  {
    book: 1,
    lesson: 9,
    unit: 3,
    title: '我的家',
    titleEn: 'My Family',
    readingTitle: '放学歌',
    keySentence: '这是我的家。',
    keySentenceEn: 'This is my home.',
  },
  {
    book: 1,
    lesson: 10,
    unit: 4,
    title: '花园',
    titleEn: 'The Garden',
    readingTitle: '公园里',
    keySentence: '我家有个小花园。',
    keySentenceEn: 'My home has a small garden.',
  },
  {
    book: 1,
    lesson: 11,
    unit: 4,
    title: '认方向',
    titleEn: 'Learning Directions',
    readingTitle: '大象的朋友',
    keySentence: '前面是东，后面是西。',
    keySentenceEn: 'East is in front, west is behind.',
  },
  {
    book: 1,
    lesson: 12,
    unit: 4,
    title: '新年到',
    titleEn: 'New Year Is Here',
    readingTitle: '过新年',
    keySentence: '新年真热闹。',
    keySentenceEn: 'New Year is so lively.',
  },

  // ---------------------------- Book 2 (Z2) ----------------------------
  {
    book: 2,
    lesson: 1,
    unit: 1,
    title: '在中文学校',
    titleEn: 'At a Chinese School',
    readingTitle: '中文学校真是好',
    readingTitleEn: 'What a Great Chinese School',
    keySentence: '我在中文学校学习。',
    keySentenceEn: 'I study at a Chinese school.',
  },
  {
    book: 2,
    lesson: 2,
    unit: 1,
    title: '教室里',
    titleEn: 'In the Classroom',
    readingTitle: '我长大了',
    readingTitleEn: 'I Have Grown Up',
    keySentence: '这是你的书吗？',
    keySentenceEn: 'Is this your book?',
  },
  {
    book: 2,
    lesson: 3,
    unit: 1,
    title: '放学了',
    titleEn: 'Class Is Over',
    readingTitle: '云云画画儿',
    readingTitleEn: 'Yunyun Is Drawing Pictures',
    keySentence: '他是谁？',
    keySentenceEn: 'Who is he?',
  },
  {
    book: 2,
    lesson: 4,
    unit: 2,
    title: '讲礼貌',
    titleEn: 'Practise Good Manners',
    readingTitle: '拍手歌',
    readingTitleEn: 'Clapping Hands',
    keySentence: '小朋友讲礼貌。',
    keySentenceEn: 'Children practise good manners.',
  },
  {
    book: 2,
    lesson: 5,
    unit: 2,
    title: '买东西',
    titleEn: 'Go Shopping',
    readingTitle: '加横歌',
    readingTitleEn: 'Magic Chinese Characters',
    keySentence: '妈妈买了面包。',
    keySentenceEn: 'Mom bought bread.',
  },
  {
    book: 2,
    lesson: 6,
    unit: 2,
    title: '我会做的事',
    titleEn: 'Things I Can Do',
    readingTitle: '绕口令',
    readingTitleEn: 'Tongue Twister',
    keySentence: '我会收拾小房间。',
    keySentenceEn: 'I can tidy up my small room.',
  },
  {
    book: 2,
    lesson: 7,
    unit: 3,
    title: '人有两件宝',
    titleEn: 'Two Precious Organs of Man',
    readingTitle: '猜一猜',
    readingTitleEn: 'Make a Guess',
    keySentence: '用手不用脑，工作做不好。',
    keySentenceEn: "If you use your hands but not your brain, the work won't be done well.",
  },
  {
    book: 2,
    lesson: 8,
    unit: 3,
    title: '月亮会不会跟人走',
    titleEn: 'Does the Moon Follow Us',
    readingTitle: '弯弯的月亮',
    readingTitleEn: 'A Crescent Moon',
    keySentence: '月亮会不会跟人走？',
    keySentenceEn: 'Does the moon follow people?',
  },
  {
    book: 2,
    lesson: 9,
    unit: 3,
    title: '为什么',
    titleEn: 'Why',
    readingTitle: '小好奇',
    readingTitleEn: 'Curious Kid',
    keySentence: '为什么河水会流动？',
    keySentenceEn: 'Why does the river water flow?',
  },
  {
    book: 2,
    lesson: 10,
    unit: 4,
    title: '春雨',
    titleEn: 'Spring Rain',
    readingTitle: '种子',
    readingTitleEn: 'Seeds',
    keySentence: '我要种瓜。',
    keySentenceEn: 'I want to plant melons.',
  },
  {
    book: 2,
    lesson: 11,
    unit: 4,
    title: '江河',
    titleEn: 'Rivers',
    readingTitle: '泉水和大海',
    readingTitleEn: 'Spring Water and Sea',
    keySentence: '长江从西流到东。',
    keySentenceEn: 'The Yangtze River flows from west to east.',
  },
  {
    book: 2,
    lesson: 12,
    unit: 4,
    title: '放假了',
    titleEn: 'School Is Over',
    readingTitle: '我们绝不开门',
    readingTitleEn: 'We Will Never Open the Door',
    keySentence: '我想去中国旅游。',
    keySentenceEn: 'I want to travel to China.',
  },

  // ---------------------------- Book 3 (Z3) ----------------------------
  {
    book: 3,
    lesson: 1,
    unit: 1,
    title: '红绿灯',
    titleEn: 'Traffic Lights',
    readingTitle: '交通歌',
    readingTitleEn: 'A Song of Traffic',
    keySentence: '看见绿灯往前走。',
    keySentenceEn: 'When you see the green light, walk forward.',
  },
  {
    book: 3,
    lesson: 2,
    unit: 1,
    title: '去书店',
    titleEn: 'Going to the Bookstore',
    readingTitle: '\"一\"和\"万\"',
    readingTitleEn: 'One and Ten Thousand',
    keySentence: '我高高兴兴地走出了书店。',
    keySentenceEn: 'Happily, I walked out of the bookstore.',
  },
  {
    book: 3,
    lesson: 3,
    unit: 1,
    title: '在医院里',
    titleEn: 'In the Hospital',
    readingTitle: '虚惊一场',
    readingTitleEn: 'A False Alarm',
    keySentence: '我去医院看病。',
    keySentenceEn: 'I go to the hospital to see a doctor.',
  },
  {
    book: 3,
    lesson: 4,
    unit: 2,
    title: '猜一猜',
    titleEn: 'Make a Guess',
    readingTitle: '猜谜语',
    readingTitleEn: 'Make a Guess',
    keySentence: '一边说话一边听。',
    keySentenceEn: 'Talk on one side and listen on the other.',
  },
  {
    book: 3,
    lesson: 5,
    unit: 2,
    title: '我是谁',
    titleEn: 'Who Am I',
    readingTitle: '猜猜我是谁',
    readingTitleEn: 'Guess Who I Am',
    keySentence: '你们知道我是谁吗？',
    keySentenceEn: 'Do you know who I am?',
  },
  {
    book: 3,
    lesson: 6,
    unit: 2,
    title: '雪',
    titleEn: 'Snow',
    readingTitle: '白云娃娃',
    readingTitleEn: 'Baby White Cloud',
    keySentence: '大家尝一尝就知道了。',
    keySentenceEn: 'Everyone will know once they taste it.',
  },
  {
    book: 3,
    lesson: 7,
    unit: 3,
    title: '古诗二首',
    titleEn: 'Two Ancient Poems',
    readingTitle: '古诗二首今译',
    readingTitleEn: 'Contemporary Translation of the Two Ancient Poems',
    keySentence: '床前明月光，疑是地上霜。',
    keySentenceEn: 'Moonlight shines before my bed; I suspect it is frost on the ground.',
  },
  {
    book: 3,
    lesson: 8,
    unit: 3,
    title: '壶盖为什么会动',
    titleEn: 'Why Does the Kettle Lid Move',
    readingTitle: '鲁班与锯子',
    readingTitleEn: 'Lu Ban and the Saw',
    keySentence: '水蒸气能让壶盖动起来。',
    keySentenceEn: 'Steam can make the kettle lid move.',
  },
  {
    book: 3,
    lesson: 9,
    unit: 3,
    title: '蔡伦造纸',
    titleEn: 'Cai Lun Invented the Paper',
    readingTitle: '古代的纸',
    readingTitleEn: 'Ancient Paper',
    keySentence: '纸是蔡伦发明的。',
    keySentenceEn: 'Paper was invented by Cai Lun.',
  },
  {
    book: 3,
    lesson: 10,
    unit: 4,
    title: '龟兔赛跑',
    titleEn: 'A Race between the Hare and the Tortoise',
    readingTitle: '龟兔第二次赛跑',
    readingTitleEn: 'The Second Round Race between the Hare and the Tortoise',
    keySentence: '兔子飞快地跑了出去。',
    keySentenceEn: 'The hare ran out very fast.',
  },
  {
    book: 3,
    lesson: 11,
    unit: 4,
    title: '小猫钓鱼',
    titleEn: 'The Kitten Goes Fishing',
    readingTitle: '小白猫和小黑猫',
    readingTitleEn: 'White Kitten and Black Kitten',
    keySentence: '我怎么钓不到鱼呢？',
    keySentenceEn: "Why can't I catch any fish?",
  },
  {
    book: 3,
    lesson: 12,
    unit: 4,
    title: '狼来了',
    titleEn: 'Wolves Are Coming Soon',
    readingTitle: '诚实的孩子',
    readingTitleEn: 'An Honest Child',
    keySentence: '人们又被他欺骗了。',
    keySentenceEn: 'People were deceived by him again.',
  },

  // ---------------------------- Book 4 (Z4) ----------------------------
  {
    book: 4,
    lesson: 1,
    unit: 1,
    title: '给爷爷的信',
    titleEn: 'A Letter to Grandfather',
    readingTitle: '给亮亮的回信',
    readingTitleEn: 'A Letter in Reply to Liangliang',
    keySentence: '我的中文水平是不是有了很大提高？',
    keySentenceEn: "Hasn't my Chinese improved a lot?",
  },
  {
    book: 4,
    lesson: 2,
    unit: 1,
    title: '颐和园',
    titleEn: 'The Summer Palace',
    readingTitle: '天坛',
    readingTitleEn: 'The Garden of Heaven',
    keySentence: '这儿的景色可真美啊！',
    keySentenceEn: 'The scenery here is really beautiful!',
  },
  {
    book: 4,
    lesson: 3,
    unit: 1,
    title: '凡尔赛宫',
    titleEn: 'The Versailles Palace',
    readingTitle: '故宫',
    readingTitleEn: 'The Forbidden City',
    keySentence: '凡尔赛宫有七百多间大厅和房间。',
    keySentenceEn: 'The Palace of Versailles has more than 700 halls and rooms.',
  },
  {
    book: 4,
    lesson: 4,
    unit: 2,
    title: '晒太阳',
    titleEn: 'Enjoy the Sunshine',
    readingTitle: '太阳和彩虹',
    readingTitleEn: 'The Sun and the Rainbow',
    keySentence: '太阳不晒草不绿。',
    keySentenceEn: 'Grass is not green without sunshine.',
  },
  {
    book: 4,
    lesson: 5,
    unit: 2,
    title: '小马过河',
    titleEn: 'The Little Horse Crosses the River',
    readingTitle: '折筷子',
    readingTitleEn: 'Breaking Chopsticks',
    keySentence: '河水既不像老牛说的那样浅，也不像松鼠说的那样深。',
    keySentenceEn:
      'The river water is neither as shallow as the old ox said nor as deep as the squirrel said.',
  },
  {
    book: 4,
    lesson: 6,
    unit: 2,
    title: '猴子捞月亮',
    titleEn: 'Monkeys Try to Scoop up the Moon',
    readingTitle: '猴子掰玉米',
    readingTitleEn: 'A Monkey Harvests Corns',
    keySentence: '月亮不是还在天上吗？',
    keySentenceEn: "Isn't the moon still in the sky?",
  },
  {
    book: 4,
    lesson: 7,
    unit: 3,
    title: '古诗二首',
    titleEn: 'Two Ancient Poems',
    readingTitle: '古诗二首',
    readingTitleEn: 'Two Ancient Poems',
    keySentence: '春眠不觉晓，处处闻啼鸟。',
    keySentenceEn: "Sleeping in spring, I don't notice dawn; everywhere I hear birds singing.",
  },
  {
    book: 4,
    lesson: 8,
    unit: 3,
    title: '司马光',
    titleEn: 'Sima Guang',
    readingTitle: '华盛顿的故事',
    readingTitleEn: 'The Story of President Washington',
    keySentence: '他们在花园里玩儿，有的做游戏，有的爬树。',
    keySentenceEn:
      'They were playing in the garden: some were playing games, some were climbing trees.',
  },
  {
    book: 4,
    lesson: 9,
    unit: 3,
    title: '数星星的孩子',
    titleEn: 'The Boy Who Counted Stars',
    readingTitle: '聪明的爱迪生',
    readingTitleEn: 'Clever Edison',
    keySentence: '爷爷过来了。',
    keySentenceEn: 'Grandpa came over.',
  },
  {
    book: 4,
    lesson: 10,
    unit: 4,
    title: '问答',
    titleEn: 'Ask and Answer',
    readingTitle: '特别的朋友',
    readingTitleEn: 'A Special Friend',
    keySentence: '什么弯弯挂天边？',
    keySentenceEn: 'What hangs curved in the sky?',
  },
  {
    book: 4,
    lesson: 11,
    unit: 4,
    title: '大自然的语言',
    titleEn: 'The Language of Nature',
    readingTitle: '要下雨了',
    readingTitleEn: 'It Will Soon Rain',
    keySentence: '他们正在忙着搬家呢。',
    keySentenceEn: 'They are busy moving house.',
  },
  {
    book: 4,
    lesson: 12,
    unit: 4,
    title: '月亮上有什么',
    titleEn: "What's There on the Moon",
    readingTitle: '人造卫星',
    readingTitleEn: 'Satellites',
    keySentence: '一九六九年七月二十日，他们登上了月球。',
    keySentenceEn: 'On July 20, 1969, they landed on the moon.',
  },
];

// ============================================================================
// 2. Official Z1–Z4 音序生词表 multi-character compounds (243 entries, verbatim)
// ============================================================================

export const BOOK1_TO_4_GLOSSARY: Book1To4GlossaryEntry[] = [
  // Book 1 (29)
  { word: '爸爸', book: 1, lesson: 9 },
  { word: '大家', book: 1, lesson: 12 },
  { word: '大门', book: 1, lesson: 10 },
  { word: '方向', book: 1, lesson: 11 },
  { word: '高兴', book: 1, lesson: 8 },
  { word: '好看', book: 1, lesson: 10 },
  { word: '后门', book: 1, lesson: 10 },
  { word: '后面', book: 1, lesson: 11 },
  { word: '花园', book: 1, lesson: 10 },
  { word: '开学', book: 1, lesson: 8 },
  { word: '老师', book: 1, lesson: 7 },
  { word: '妈妈', book: 1, lesson: 9 },
  { word: '奶奶', book: 1, lesson: 9 },
  { word: '你们', book: 1, lesson: 8 },
  { word: '前面', book: 1, lesson: 11 },
  { word: '热闹', book: 1, lesson: 12 },
  { word: '身体', book: 1, lesson: 12 },
  { word: '太阳', book: 1, lesson: 11 },
  { word: '同学', book: 1, lesson: 7 },
  { word: '校车', book: 1, lesson: 8 },
  { word: '新年', book: 1, lesson: 12 },
  { word: '学生', book: 1, lesson: 7 },
  { word: '学习', book: 1, lesson: 12 },
  { word: '学校', book: 1, lesson: 7 },
  { word: '爷爷', book: 1, lesson: 9 },
  { word: '右面', book: 1, lesson: 11 },
  { word: '早上', book: 1, lesson: 8 },
  { word: '中文', book: 1, lesson: 7 },
  { word: '左面', book: 1, lesson: 11 },

  // Book 2 (60)
  { word: '本子', book: 2, lesson: 2 },
  { word: '不少', book: 2, lesson: 6 },
  { word: '唱歌', book: 2, lesson: 5 },
  { word: '大人', book: 2, lesson: 9 },
  { word: '点儿', book: 2, lesson: 12 },
  { word: '冬天', book: 2, lesson: 9 },
  { word: '东西', book: 2, lesson: 5 },
  { word: '动物', book: 2, lesson: 12 },
  { word: '动物园', book: 2, lesson: 12 },
  { word: '对不起', book: 2, lesson: 4 },
  { word: '房间', book: 2, lesson: 6 },
  { word: '放假', book: 2, lesson: 12 },
  { word: '放学', book: 2, lesson: 3 },
  { word: '告诉', book: 2, lesson: 3 },
  { word: '哥哥', book: 2, lesson: 5 },
  { word: '工作', book: 2, lesson: 7 },
  { word: '公园', book: 2, lesson: 12 },
  { word: '古老', book: 2, lesson: 11 },
  { word: '光明', book: 2, lesson: 9 },
  { word: '孩子', book: 2, lesson: 4 },
  { word: '海洋', book: 2, lesson: 12 },
  { word: '汉语', book: 2, lesson: 1 },
  { word: '汉字', book: 2, lesson: 1 },
  { word: '教室', book: 2, lesson: 2 },
  { word: '姐姐', book: 2, lesson: 5 },
  { word: '今年', book: 2, lesson: 5 },
  { word: '今天', book: 2, lesson: 3 },
  { word: '觉得', book: 2, lesson: 8 },
  { word: '开花', book: 2, lesson: 10 },
  { word: '开心', book: 2, lesson: 3 },
  { word: '可是', book: 2, lesson: 6 },
  { word: '快乐', book: 2, lesson: 12 },
  { word: '没关系', book: 2, lesson: 4 },
  { word: '面包', book: 2, lesson: 5 },
  { word: '名字', book: 2, lesson: 11 },
  { word: '明白', book: 2, lesson: 8 },
  { word: '母亲', book: 2, lesson: 11 },
  { word: '哪里', book: 2, lesson: 9 },
  { word: '牛奶', book: 2, lesson: 5 },
  { word: '朋友', book: 2, lesson: 3 },
  { word: '生日', book: 2, lesson: 5 },
  { word: '收拾', book: 2, lesson: 6 },
  { word: '水果', book: 2, lesson: 5 },
  { word: '它们', book: 2, lesson: 11 },
  { word: '玩具', book: 2, lesson: 5 },
  { word: '为什么', book: 2, lesson: 8 },
  { word: '我们', book: 2, lesson: 1 },
  { word: '喜欢', book: 2, lesson: 1 },
  { word: '下午', book: 2, lesson: 3 },
  { word: '夏天', book: 2, lesson: 9 },
  { word: '谢谢', book: 2, lesson: 4 },
  { word: '星期', book: 2, lesson: 3 },
  { word: '以后', book: 2, lesson: 12 },
  { word: '游泳', book: 2, lesson: 12 },
  { word: '月亮', book: 2, lesson: 8 },
  { word: '再见', book: 2, lesson: 4 },
  { word: '这么', book: 2, lesson: 9 },
  { word: '中华', book: 2, lesson: 11 },
  { word: '种子', book: 2, lesson: 10 },
  { word: '昨天', book: 2, lesson: 5 },

  // Book 3 (70)
  { word: '鼻子', book: 3, lesson: 4 },
  { word: '别人', book: 3, lesson: 12 },
  { word: '常常', book: 3, lesson: 8 },
  { word: '出来', book: 3, lesson: 5 },
  { word: '出去', book: 3, lesson: 10 },
  { word: '从前', book: 3, lesson: 12 },
  { word: '打开', book: 3, lesson: 6 },
  { word: '打针', book: 3, lesson: 3 },
  { word: '弟弟', book: 3, lesson: 1 },
  { word: '儿童', book: 3, lesson: 2 },
  { word: '耳朵', book: 3, lesson: 4 },
  { word: '发明', book: 3, lesson: 8 },
  { word: '发烧', book: 3, lesson: 3 },
  { word: '方便', book: 3, lesson: 9 },
  { word: '放心', book: 3, lesson: 3 },
  { word: '感冒', book: 3, lesson: 3 },
  { word: '干活儿', book: 3, lesson: 12 },
  { word: '根本', book: 3, lesson: 12 },
  { word: '公元', book: 3, lesson: 9 },
  { word: '古代', book: 3, lesson: 9 },
  { word: '故事', book: 3, lesson: 2 },
  { word: '故乡', book: 3, lesson: 7 },
  { word: '故意', book: 3, lesson: 12 },
  { word: '过来', book: 3, lesson: 6 },
  { word: '过去', book: 3, lesson: 10 },
  { word: '还是', book: 3, lesson: 8 },
  { word: '后来', book: 3, lesson: 8 },
  { word: '护士', book: 3, lesson: 3 },
  { word: '画报', book: 3, lesson: 2 },
  { word: '交通', book: 3, lesson: 1 },
  { word: '街道', book: 3, lesson: 1 },
  { word: '结果', book: 3, lesson: 11 },
  { word: '决心', book: 3, lesson: 9 },
  { word: '看见', book: 3, lesson: 1 },
  { word: '科学家', book: 3, lesson: 8 },
  { word: '可以', book: 3, lesson: 10 },
  { word: '课本', book: 3, lesson: 2 },
  { word: '劳动', book: 3, lesson: 4 },
  { word: '立刻', book: 3, lesson: 12 },
  { word: '马上', book: 3, lesson: 6 },
  { word: '妹妹', book: 3, lesson: 1 },
  { word: '欺骗', book: 3, lesson: 12 },
  { word: '奇怪', book: 3, lesson: 8 },
  { word: '起来', book: 3, lesson: 2 },
  { word: '人们', book: 3, lesson: 5 },
  { word: '仍然', book: 3, lesson: 10 },
  { word: '三心二意', book: 3, lesson: 11 },
  { word: '身边', book: 3, lesson: 10 },
  { word: '生气', book: 3, lesson: 11 },
  { word: '时候', book: 3, lesson: 8 },
  { word: '试验', book: 3, lesson: 8 },
  { word: '书店', book: 3, lesson: 2 },
  { word: '睡觉', book: 3, lesson: 5 },
  { word: '他们', book: 3, lesson: 6 },
  { word: '听见', book: 3, lesson: 6 },
  { word: '下来', book: 3, lesson: 5 },
  { word: '现在', book: 3, lesson: 2 },
  { word: '眼睛', book: 3, lesson: 4 },
  { word: '医院', book: 3, lesson: 3 },
  { word: '已经', book: 3, lesson: 11 },
  { word: '一边', book: 3, lesson: 4 },
  { word: '一点儿', book: 3, lesson: 3 },
  { word: '一会儿', book: 3, lesson: 11 },
  { word: '有名', book: 3, lesson: 8 },
  { word: '有时候', book: 3, lesson: 5 },
  { word: '怎么', book: 3, lesson: 11 },
  { word: '这样', book: 3, lesson: 10 },
  { word: '知道', book: 3, lesson: 5 },
  { word: '专心', book: 3, lesson: 11 },
  { word: '自己', book: 3, lesson: 6 },

  // Book 4 (84)
  { word: '安静', book: 4, lesson: 12 },
  { word: '安全', book: 4, lesson: 12 },
  { word: '办法', book: 4, lesson: 8 },
  { word: '被子', book: 4, lesson: 4 },
  { word: '别的', book: 4, lesson: 8 },
  { word: '伯伯', book: 4, lesson: 5 },
  { word: '春天', book: 4, lesson: 11 },
  { word: '聪明', book: 4, lesson: 8 },
  { word: '到处', book: 4, lesson: 12 },
  { word: '地球', book: 4, lesson: 12 },
  { word: '多么', book: 4, lesson: 11 },
  { word: '非常', book: 4, lesson: 12 },
  { word: '丰富', book: 4, lesson: 11 },
  { word: '观察', book: 4, lesson: 11 },
  { word: '广场', book: 4, lesson: 1 },
  { word: '国家', book: 4, lesson: 3 },
  { word: '好处', book: 4, lesson: 4 },
  { word: '火箭', book: 4, lesson: 10 },
  { word: '健康', book: 4, lesson: 4 },
  { word: '今后', book: 4, lesson: 1 },
  { word: '进步', book: 4, lesson: 1 },
  { word: '可爱', book: 4, lesson: 2 },
  { word: '里面', book: 4, lesson: 3 },
  { word: '毛笔', book: 4, lesson: 10 },
  { word: '美丽', book: 4, lesson: 2 },
  { word: '名字', book: 4, lesson: 2 },
  { word: '明亮', book: 4, lesson: 9 },
  { word: '明天', book: 4, lesson: 11 },
  { word: '那里', book: 4, lesson: 1 },
  { word: '那么', book: 4, lesson: 5 },
  { word: '那时', book: 4, lesson: 1 },
  { word: '那样', book: 4, lesson: 5 },
  { word: '努力', book: 4, lesson: 9 },
  { word: '苹果', book: 4, lesson: 10 },
  { word: '葡萄', book: 4, lesson: 10 },
  { word: '亲爱', book: 4, lesson: 1 },
  { word: '人类', book: 4, lesson: 12 },
  { word: '上来', book: 4, lesson: 6 },
  { word: '勺子', book: 4, lesson: 9 },
  { word: '什么', book: 4, lesson: 10 },
  { word: '生动', book: 4, lesson: 2 },
  { word: '声音', book: 4, lesson: 12 },
  { word: '十分', book: 4, lesson: 2 },
  { word: '石头', book: 4, lesson: 8 },
  { word: '实现', book: 4, lesson: 12 },
  { word: '世界', book: 4, lesson: 12 },
  { word: '水平', book: 4, lesson: 1 },
  { word: '首都', book: 4, lesson: 1 },
  { word: '提高', book: 4, lesson: 1 },
  { word: '突然', book: 4, lesson: 5 },
  { word: '晚上', book: 4, lesson: 6 },
  { word: '文物', book: 4, lesson: 3 },
  { word: '西北', book: 4, lesson: 2 },
  { word: '细心', book: 4, lesson: 11 },
  { word: '下面', book: 4, lesson: 6 },
  { word: '小时', book: 4, lesson: 12 },
  { word: '小心', book: 4, lesson: 5 },
  { word: '信封', book: 4, lesson: 1 },
  { word: '星星', book: 4, lesson: 9 },
  { word: '阳光', book: 4, lesson: 12 },
  { word: '夜晚', book: 4, lesson: 9 },
  { word: '衣服', book: 4, lesson: 4 },
  { word: '一定', book: 4, lesson: 5 },
  { word: '一样', book: 4, lesson: 3 },
  { word: '以前', book: 4, lesson: 3 },
  { word: '一直', book: 4, lesson: 6 },
  { word: '邮票', book: 4, lesson: 1 },
  { word: '游戏', book: 4, lesson: 8 },
  { word: '有的', book: 4, lesson: 8 },
  { word: '有趣', book: 4, lesson: 3 },
  { word: '于是', book: 4, lesson: 6 },
  { word: '雨伞', book: 4, lesson: 11 },
  { word: '语言', book: 4, lesson: 11 },
  { word: '原来', book: 4, lesson: 5 },
  { word: '月球', book: 4, lesson: 12 },
  { word: '这些', book: 4, lesson: 3 },
  { word: '争取', book: 4, lesson: 1 },
  { word: '正在', book: 4, lesson: 11 },
  { word: '只好', book: 4, lesson: 5 },
  { word: '只有', book: 4, lesson: 8 },
  { word: '中心', book: 4, lesson: 2 },
  { word: '著名', book: 4, lesson: 9 },
  { word: '自然', book: 4, lesson: 11 },
  { word: '最好', book: 4, lesson: 5 },
];

// ============================================================================
// 3. Curated everyday compounds for Z1–Z4 characters not covered by the
//    official glossary / Book 5 fallback sources (87 characters -> 590/590)
// ============================================================================

export const EXTRA_BOOK1_TO_4_COMPOUNDS: Record<string, string[]> = {
  戴: ['戴帽子', '穿戴', '佩戴'],
  黄: ['黄色', '黄河', '黄牛'],
  季: ['季节', '四季', '春季'],
  蓝: ['蓝色', '蓝天', '天蓝'],
  帽: ['帽子', '草帽', '礼帽'],
  入: ['入口', '进入', '入门'],
  足: ['足球', '手足', '满足'],
  吧: ['好吧', '走吧', '来吧'],
  帮: ['帮忙', '帮助', '帮手'],
  宝: ['宝贝', '宝石', '宝物'],
  瓜: ['西瓜', '冬瓜', '南瓜'],
  湖: ['湖水', '西湖', '湖边'],
  苗: ['禾苗', '树苗', '苗条'],
  她: ['她们', '她的'],
  洗: ['洗手', '洗澡', '洗衣'],
  芽: ['发芽', '豆芽', '嫩芽'],
  鼻: ['鼻子', '鼻孔', '鼻音'],
  猜: ['猜一猜', '猜谜', '猜想'],
  采: ['采花', '采集', '采茶'],
  层: ['一层', '楼层', '上层'],
  尝: ['尝一尝', '品尝', '尝尝'],
  弟: ['弟弟', '兄弟', '小弟'],
  钓: ['钓鱼', '钓到', '垂钓'],
  朵: ['一朵', '花朵', '云朵'],
  粉: ['粉色', '花粉', '面粉'],
  付: ['付钱', '支付', '付款'],
  狗: ['小狗', '狗叫', '猎狗'],
  龟: ['乌龟', '海龟', '龟壳'],
  喊: ['大喊', '喊叫', '叫喊'],
  壶: ['水壶', '茶壶', '壶盖'],
  护: ['护士', '保护', '爱护'],
  谎: ['说谎', '谎话', '撒谎'],
  交: ['交通', '交往', '交朋友'],
  拉: ['拉手', '拉开', '拉车'],
  狼: ['大灰狼', '狼狗', '狼群'],
  蜜: ['蜂蜜', '蜜蜂', '甜蜜'],
  爬: ['爬山', '爬树', '爬行'],
  飘: ['飘落', '飘扬', '飘动'],
  破: ['破了', '打破', '破旧'],
  烧: ['烧水', '发烧', '烧火'],
  糖: ['糖果', '白糖', '糖水'],
  通: ['交通', '通过', '通知'],
  童: ['儿童', '童话', '童年'],
  温: ['温度', '温暖', '温水'],
  盐: ['盐水', '食盐', '盐巴'],
  疑: ['怀疑', '疑问', '无疑'],
  之: ['之间', '之后', '之前'],
  竹: ['竹子', '竹竿', '竹叶'],
  搬: ['搬家', '搬运', '搬走'],
  冰: ['冰块', '冰水', '冰雪'],
  达: ['到达', '达到', '发达'],
  岛: ['海岛', '小岛', '岛上'],
  登: ['登山', '登上', '登记'],
  滴: ['水滴', '一滴', '滴答'],
  缸: ['水缸', '鱼缸', '茶缸'],
  宫: ['宫殿', '王宫', '故宫'],
  既: ['既然', '既是', '既而'],
  尖: ['尖尖', '笔尖', '尖子'],
  皆: ['人人皆知', '皆大欢喜', '皆是'],
  劲: ['使劲', '干劲', '有劲'],
  哭: ['哭了', '大哭', '哭声'],
  啦: ['来啦', '好啦', '走啦'],
  粒: ['一粒', '米粒', '颗粒'],
  落: ['落下', '落叶', '日落'],
  迷: ['迷路', '迷人', '球迷'],
  眠: ['睡眠', '冬眠', '失眠'],
  妙: ['奇妙', '美妙', '妙计'],
  泥: ['泥土', '泥巴', '水泥'],
  暖: ['暖和', '温暖', '暖气'],
  盘: ['盘子', '棋盘', '圆盘'],
  碰: ['碰到', '碰见', '碰撞'],
  浅: ['浅色', '很浅', '深浅'],
  桥: ['大桥', '小桥', '石桥'],
  晴: ['晴天', '晴朗', '天晴'],
  群: ['一群', '羊群', '群众'],
  晒: ['晒太阳', '日晒', '暴晒'],
  啼: ['啼叫', '鸟啼', '啼哭'],
  弯: ['弯弯', '弯曲', '弯路'],
  握: ['握手', '握紧', '把握'],
  吓: ['吓人', '吓了一跳', '惊吓'],
  晓: ['晓得', '知晓', '拂晓'],
  辛: ['辛苦', '艰辛', '辛勤'],
  寻: ['寻找', '寻人', '寻求'],
  仰: ['仰头', '仰望', '敬仰'],
  影: ['影子', '电影', '倒影'],
  砸: ['砸坏', '砸碎', '砸破'],
  照: ['照片', '照相', '照顾'],
};

// ============================================================================
// 4. Book 5 thematic predecessor arcs (12 lessons)
// ============================================================================

export const LESSON_CURRICULUM_BRIDGES: Record<string, LessonCurriculumBridge> = {
  'lesson-1': {
    predecessors: [
      {
        book: 2,
        lesson: 5,
        connection: 'Shopping dialogue, money and measure words (买东西: 买, 东西, 面包, 水果, 玩具) seed the stationery-store exchange.',
      },
      {
        book: 3,
        lesson: 2,
        connection: 'Bookstore browsing and paying (去书店: 书店, 课本, 付钱, 买) transfer to buying notebooks and pens at the 文具店.',
      },
      {
        book: 2,
        lesson: 2,
        connection: 'Classroom supplies and possession questions (教室里: 教室, 本子, 笔, 书) return in the stationery shopping list.',
      },
    ],
  },
  'lesson-2': {
    predecessors: [
      {
        book: 2,
        lesson: 5,
        connection: 'Food and shopping vocabulary (买东西: 买, 面包, 水果, 牛奶, 鸡蛋) expands into ordering dishes at a restaurant.',
      },
      {
        book: 3,
        lesson: 6,
        connection: 'Taste words 甜, 咸, 尝 from 雪 return for describing and tasting dishes (尝一尝).',
      },
      {
        book: 2,
        lesson: 4,
        connection: 'Polite requests and thanks (讲礼貌: 请, 谢谢, 对不起, 没关系) frame ordering and service talk at the table.',
      },
    ],
  },
  'lesson-3': {
    predecessors: [
      {
        book: 3,
        lesson: 1,
        connection: 'Street, traffic and direction words (红绿灯: 交通, 街道, 停, 往, 灯) set the roadside gas-station scene.',
      },
      {
        book: 1,
        lesson: 8,
        connection: 'Vehicle and school-commute words (我去学校: 车, 校车, 走, 去) extend to 汽车, 开车 and 加油站.',
      },
      {
        book: 4,
        lesson: 3,
        connection: 'Numbers and quantity phrasing (凡尔赛宫有七百多间大厅和房间) support prices, litres and pump readings.',
      },
    ],
  },
  'lesson-4': {
    predecessors: [
      {
        book: 3,
        lesson: 12,
        connection: 'Wolf-and-deception fable (狼来了: 狼, 喊, 谎, 骗, 被) is the direct narrative predecessor for 狼和小羊.',
      },
      {
        book: 1,
        lesson: 6,
        connection: 'Animal and nature characters 羊, 草, 鱼, 鸟, 牛 from 识字（六） form the fable cast and setting.',
      },
      {
        book: 3,
        lesson: 11,
        connection: "Rhetorical 怎么…呢 pattern (我怎么钓不到鱼呢？) recurs in the lamb's indignant questions.",
      },
    ],
  },
  'lesson-5': {
    predecessors: [
      {
        book: 4,
        lesson: 5,
        connection: "Aesop-style animal dialogue with 既不像…也不像… reasoning (小马过河) previews the fox's self-justification.",
      },
      {
        book: 4,
        lesson: 6,
        connection: "Animal fable built on mistaken perception (猴子捞月亮) parallels the fox's sour-grapes misjudgement.",
      },
      {
        book: 4,
        lesson: 10,
        connection: '葡萄, 弯弯 and question-answer rhyming (问答) supply the key vocabulary and riddle-like phrasing.',
      },
    ],
  },
  'lesson-6': {
    predecessors: [
      {
        book: 3,
        lesson: 10,
        connection: 'Classic fable-to-idiom lesson (龟兔赛跑) models how a story yields a four-character idiom.',
      },
      {
        book: 3,
        lesson: 11,
        connection: '三心二意 from 小猫钓鱼 introduced four-character idioms and patience/focus morals, setting up 守株待兔 and 刻舟求剑.',
      },
      {
        book: 3,
        lesson: 9,
        connection: 'The 是…的 emphasis pattern and historical narrative (蔡伦造纸) carry over into explaining idiom origins.',
      },
    ],
  },
  'lesson-7': {
    predecessors: [
      {
        book: 3,
        lesson: 7,
        connection: 'First two-poem classical lesson (床前明月光，疑是地上霜 / 登鹳雀楼) builds classical-poem reading routines.',
      },
      {
        book: 4,
        lesson: 7,
        connection: 'Second two-poem lesson (春眠不觉晓，处处闻啼鸟) extends classical metre, imagery and the 首/诗 measure words.',
      },
      {
        book: 1,
        lesson: 5,
        connection: 'Weather and sky characters 雪, 风, 天, 云, 雨 supply recurring classical imagery.',
      },
    ],
  },
  'lesson-8': {
    predecessors: [
      {
        book: 1,
        lesson: 12,
        connection: "New Year celebration vocabulary (新年到 / 过新年: 新年, 热闹, 穿, 祝) carries into Chinatown's Spring Festival scenes.",
      },
      {
        book: 4,
        lesson: 2,
        connection: 'Chinese cultural-landmark description (颐和园: 美丽, 景色, 桥) frames Chinatown as a heritage landmark.',
      },
      {
        book: 2,
        lesson: 11,
        connection: '中华, 江河 and 古老/故乡 vocabulary from 江河 anchor the Chinese-identity theme.',
      },
    ],
  },
  'lesson-9': {
    predecessors: [
      {
        book: 4,
        lesson: 12,
        connection: 'Moon landing and 人造卫星 reading (月亮上有什么) set up spaceflight and 飞船 vocabulary.',
      },
      {
        book: 2,
        lesson: 8,
        connection: 'Curious sky-and-moon questions (月亮会不会跟人走) spark the space-exploration theme.',
      },
      {
        book: 4,
        lesson: 9,
        connection: 'Stars and astronomy vocabulary (数星星的孩子: 星星, 夜空, 著名) feed the Shenzhou mission text.',
      },
    ],
  },
  'lesson-10': {
    predecessors: [
      {
        book: 4,
        lesson: 8,
        connection: 'Clever-child problem-solving story (司马光) is the structural model for 曹冲称象.',
      },
      {
        book: 1,
        lesson: 11,
        connection: 'Elephant vocabulary and direction words (大象的朋友 / 认方向: 大象, 前面, 后面) return in weighing the elephant.',
      },
      {
        book: 3,
        lesson: 8,
        connection: 'Observation-driven science story (壶盖为什么会动: 水蒸气, 试验) parallels the displacement insight.',
      },
    ],
  },
  'lesson-11': {
    predecessors: [
      {
        book: 3,
        lesson: 8,
        connection: 'Scientist and invention theme (壶盖为什么会动: 科学家, 发明, 试验) previews Einstein at Princeton.',
      },
      {
        book: 4,
        lesson: 9,
        connection: 'The 聪明的爱迪生 reading pairs with the brilliant-scientist portrait in 普林斯顿的老人.',
      },
      {
        book: 2,
        lesson: 4,
        connection: "Politeness and respect vocabulary (讲礼貌: 请, 谢谢, 礼貌) shapes the young narrator's tone toward the old man.",
      },
    ],
  },
  'lesson-12': {
    predecessors: [
      {
        book: 3,
        lesson: 3,
        connection: "Hospital and medicine vocabulary (在医院里: 医院, 医生, 病, 药) returns for Li Shizhen's 医生/药物 story.",
      },
      {
        book: 3,
        lesson: 9,
        connection: 'Ancient Chinese inventor biography (蔡伦造纸: 古代, 发明, 纸) mirrors the Li Shizhen biography genre.',
      },
      {
        book: 3,
        lesson: 12,
        connection: "The 被 passive (人们又被他欺骗了) expands to the resultative 被…成… in the book's final lesson.",
      },
    ],
  },
};

// ============================================================================
// 5. Book 5 grammar -> Z1–Z4 model sentence bridges (24 grammar points)
// ============================================================================

export const GRAMMAR_PREREQUISITE_BRIDGES: Record<string, GrammarPrerequisiteBridge> = {
  'g-l1-yaoshi': {
    book: 3,
    lesson: 6,
    keySentence: '大家尝一尝就知道了。',
    keySentenceEn: 'Everyone will know once they taste it.',
    bridgeNote: "Expands Book 3's compact …就… conditional (V一V就知道了) into the explicit hypothetical frame 要是…就… (\"if… then…\").",
  },
  'g-l1-mw': {
    book: 4,
    lesson: 3,
    keySentence: '凡尔赛宫有七百多间大厅和房间。',
    keySentenceEn: 'The Palace of Versailles has more than 700 halls and rooms.',
    bridgeNote: "Upgrades general 个/间 measure words (also Book 1 L10 我家有个小花园) to Book 5's specialized measure words 支/本/双/件/把/张.",
  },
  'g-l2-de': {
    book: 2,
    lesson: 7,
    keySentence: '用手不用脑，工作做不好。',
    keySentenceEn: "If you use your hands but not your brain, the work won't be done well.",
    bridgeNote: 'Shifts from the potential complement 做不好 to the descriptive degree complement V + 得 + 很/真 + Adj.',
  },
  'g-l2-jile': {
    book: 4,
    lesson: 2,
    keySentence: '这儿的景色可真美啊！',
    keySentenceEn: 'The scenery here is really beautiful!',
    bridgeNote: 'Upgrades the pre-adjective 可真…啊 exclamation to the post-adjective superlative Adj + 极了.',
  },
  'g-l3-ba': {
    book: 3,
    lesson: 10,
    keySentence: '兔子飞快地跑了出去。',
    keySentenceEn: 'The hare ran out very fast.',
    bridgeNote: "Adds 把 object-fronting before the V + 得 + result complement seen in Book 3's action narrative.",
  },
  'g-l3-xianranhou': {
    book: 2,
    lesson: 11,
    keySentence: '长江从西流到东。',
    keySentenceEn: 'The Yangtze River flows from west to east.',
    bridgeNote: "Parallels Book 2's spatial sequence 从…到… with the temporal sequence 先…然后再….",
  },
  'g-l4-ba': {
    book: 3,
    lesson: 12,
    keySentence: '人们又被他欺骗了。',
    keySentenceEn: 'People were deceived by him again.',
    bridgeNote: "Active disposal counterpart: 把 moves the patient before the verb, paired against Book 3's passive 被.",
  },
  'g-l4-zenme': {
    book: 3,
    lesson: 11,
    keySentence: '我怎么钓不到鱼呢？',
    keySentenceEn: "Why can't I catch any fish?",
    bridgeNote: "Elevates Book 3's puzzled 怎么…呢？ into the emphatic rhetorical refutation 怎么会/怎么敢…呢？.",
  },
  'g-l5-potential': {
    book: 3,
    lesson: 11,
    keySentence: '我怎么钓不到鱼呢？',
    keySentenceEn: "Why can't I catch any fish?",
    bridgeNote: 'Generalizes 钓不到 (小猫钓鱼) into the productive affirmative/negative potential complements V + 得/不 + 到/着.',
  },
  'g-l5-conglai': {
    book: 4,
    lesson: 5,
    keySentence: '河水既不像老牛说的那样浅，也不像松鼠说的那样深。',
    keySentenceEn:
      'The river water is neither as shallow as the old ox said nor as deep as the squirrel said.',
    bridgeNote: "Builds absolute negation 从来没…过 on Book 4's emphatic negation frame 既不…也不….",
  },
  'g-l6-shide': {
    book: 3,
    lesson: 9,
    keySentence: '纸是蔡伦发明的。',
    keySentenceEn: 'Paper was invented by Cai Lun.',
    bridgeNote: "Expands Book 3's agent-focus 是…的 to emphasize place/origin (是从这儿掉下去的).",
  },
  'g-l6-tiantian': {
    book: 4,
    lesson: 7,
    keySentence: '春眠不觉晓，处处闻啼鸟。',
    keySentenceEn: "Sleeping in spring, I don't notice dawn; everywhere I hear birds singing.",
    bridgeNote: 'Builds on the reduplicated universal quantifier 处处 (处处闻啼鸟) with 天天 / 人人 + 都.',
  },
  'g-l7-lin': {
    book: 3,
    lesson: 1,
    keySentence: '看见绿灯往前走。',
    keySentenceEn: 'When you see the green light, walk forward.',
    bridgeNote: 'Shifts from 看见 + action (看见绿灯往前走) to the literary pre-verbal 临 + action (临行 / 临走).',
  },
  'g-l7-measure-shoushi': {
    book: 3,
    lesson: 7,
    keySentence: '床前明月光，疑是地上霜。',
    keySentenceEn: 'Moonlight shines before my bed; I suspect it is frost on the ground.',
    bridgeNote: 'Lesson 7 (古诗二首) introduced 首 and 诗; Book 5 reinforces the measure word in 一首诗/歌.',
  },
  'g-l8-yuelaiyue': {
    book: 4,
    lesson: 1,
    keySentence: '我的中文水平是不是有了很大提高？',
    keySentenceEn: "Hasn't my Chinese improved a lot?",
    bridgeNote: 'Upgrades static progress statements (有了很大提高) into the continuous-change pattern 越来越 + Adj.',
  },
  'g-l8-weile': {
    book: 2,
    lesson: 9,
    keySentence: '为什么河水会流动？',
    keySentenceEn: 'Why does the river water flow?',
    bridgeNote: "Turns Book 2's question word 为什么 into the goal-oriented preposition 为了 + [Goal].",
  },
  'g-l9-duration': {
    book: 2,
    lesson: 1,
    keySentence: '我在中文学校学习。',
    keySentenceEn: 'I study at a Chinese school.',
    bridgeNote: 'Expands 在 + Place + V (我在中文学校学习) by appending the duration complement V + 了 + Duration.',
  },
  'g-l9-zhongyu': {
    book: 4,
    lesson: 12,
    keySentence: '一九六九年七月二十日，他们登上了月球。',
    keySentenceEn: 'On July 20, 1969, they landed on the moon.',
    bridgeNote: "Mirrors Book 4's big-to-small date format Y年M月D日 (一九六九年七月二十日) with the milestone adverb 终于.",
  },
  'g-l10-duozhong': {
    book: 4,
    lesson: 3,
    keySentence: '凡尔赛宫有七百多间大厅和房间。',
    keySentenceEn: 'The Palace of Versailles has more than 700 halls and rooms.',
    bridgeNote: 'Upgrades 多少 / 多 + MW (七百多间) into extent questions 有多 + Adj?.',
  },
  'g-l10-yundirection': {
    book: 2,
    lesson: 11,
    keySentence: '长江从西流到东。',
    keySentenceEn: 'The Yangtze River flows from west to east.',
    bridgeNote: "Adds means (用船) and the directional complement (运来) onto Book 2's 从 [Source] frame.",
  },
  'g-l11-yijiu': {
    book: 3,
    lesson: 6,
    keySentence: '大家尝一尝就知道了。',
    keySentenceEn: 'Everyone will know once they taste it.',
    bridgeNote: 'Upgrades V一V就 (尝一尝就知道了) into the immediate two-event sequence 一 + Event A + 就 + Event B.',
  },
  'g-l11-pivotal': {
    book: 3,
    lesson: 8,
    keySentence: '水蒸气能让壶盖动起来。',
    keySentenceEn: 'Steam can make the kettle lid move.',
    bridgeNote: "Expands Book 3's causative 让 pivotal frame (水蒸气能让壶盖动起来) to 请 / 让 / 叫 + Person + V.",
  },
  'g-l12-yinwei': {
    book: 2,
    lesson: 9,
    keySentence: '为什么河水会流动？',
    keySentenceEn: 'Why does the river water flow?',
    bridgeNote: "Answers Book 2's 为什么 question with formal paired conjunctions 因为…所以… contrasted with 但是.",
  },
  'g-l12-passive': {
    book: 3,
    lesson: 12,
    keySentence: '人们又被他欺骗了。',
    keySentenceEn: 'People were deceived by him again.',
    bridgeNote: "Upgrades Book 3's simple 被 + Agent + V + 了 (人们又被他欺骗了) to the resultative 被 + V + 成 + Result.",
  },
};

// ============================================================================
// Shared indexes (built once)
// ============================================================================

const HAN_CHAR_RE = /\p{Script=Han}/u;

function extractUniqueHanzi(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const ch of Array.from(text)) {
    if (HAN_CHAR_RE.test(ch) && !seen.has(ch)) {
      seen.add(ch);
      out.push(ch);
    }
  }
  return out;
}

export const PREREQ_CHAR_SET: Set<string> = new Set(PREREQS_BOOKS_1_TO_4.map((p) => p.char));

const LESSON_META_INDEX: Map<string, Book1To4LessonMeta> = new Map(
  BOOK1_TO_4_LESSONS.map((m) => [`${m.book}-${m.lesson}`, m] as const)
);

export function getBook1To4Lesson(book: number, lesson: number): Book1To4LessonMeta | undefined {
  return LESSON_META_INDEX.get(`${book}-${lesson}`);
}

function sortByBookLesson<T extends { book: number; lesson: number }>(entries: T[]): T[] {
  return [...entries].sort((a, b) => a.book - b.book || a.lesson - b.lesson);
}

const PREREQ_ENTRIES_BY_CHAR: Map<string, PrereqChar[]> = (() => {
  const map = new Map<string, PrereqChar[]>();
  for (const p of PREREQS_BOOKS_1_TO_4) {
    const list = map.get(p.char);
    if (list) list.push(p);
    else map.set(p.char, [p]);
  }
  for (const [ch, list] of map) map.set(ch, sortByBookLesson(list));
  return map;
})();

const GLOSSARY_BY_CHAR: Map<string, Book1To4GlossaryEntry[]> = (() => {
  const map = new Map<string, Book1To4GlossaryEntry[]>();
  for (const entry of BOOK1_TO_4_GLOSSARY) {
    for (const ch of extractUniqueHanzi(entry.word)) {
      const list = map.get(ch);
      if (list) {
        if (!list.some((e) => e.word === entry.word && e.book === entry.book && e.lesson === entry.lesson)) {
          list.push(entry);
        }
      } else {
        map.set(ch, [entry]);
      }
    }
  }
  return map;
})();

/** Earliest Books 1–4 origin (lowest book, then lowest lesson) for every prereq character. */
const EARLIEST_ORIGIN_BY_CHAR: Map<string, CharOrigin> = (() => {
  const map = new Map<string, CharOrigin>();
  for (const p of PREREQS_BOOKS_1_TO_4) {
    const existing = map.get(p.char);
    if (existing && (existing.book < p.book || (existing.book === p.book && existing.lesson <= p.lesson))) {
      continue;
    }
    const meta = getBook1To4Lesson(p.book, p.lesson);
    map.set(p.char, {
      char: p.char,
      book: p.book,
      lesson: p.lesson,
      lessonTitle: meta?.title ?? '',
      pinyin: p.pinyin,
      gloss: p.gloss,
    });
  }
  return map;
})();

function getEarliestOrigin(char: string): CharOrigin | undefined {
  return EARLIEST_ORIGIN_BY_CHAR.get(char);
}

// ============================================================================
// 6. Book 5 first-lesson index (main + reading 生字, earliest lesson wins)
// ============================================================================

export const BOOK5_FIRST_LESSON_BY_CHAR: Map<string, Book5FirstLesson> = (() => {
  const map = new Map<string, Book5FirstLesson>();
  for (const lesson of ALL_LESSONS) {
    const base = { lessonNumber: lesson.number, lessonId: lesson.id, lessonTitle: lesson.title };
    for (const h of lesson.hanzi) {
      if (!map.has(h.char)) map.set(h.char, { ...base, isReadingOnly: Boolean(h.isReadingOnly) });
    }
    for (const h of lesson.readingHanzi) {
      if (!map.has(h.char)) map.set(h.char, { ...base, isReadingOnly: true });
    }
  }
  return map;
})();

/** Compact `char -> first Book 5 lesson number` view used by Pinyin visibility. */
const BOOK5_FIRST_LESSON_NUMBER_BY_CHAR: Map<string, number> = new Map(
  Array.from(BOOK5_FIRST_LESSON_BY_CHAR, ([ch, entry]) => [ch, entry.lessonNumber] as const)
);

// ============================================================================
// Pure query helpers
// ============================================================================

export function getPrereqOrigin(char: string): PrereqOriginResult {
  const key = Array.from((char ?? '').trim())[0] ?? '';
  const entries = PREREQ_ENTRIES_BY_CHAR.get(key) ?? [];
  const glossary = GLOSSARY_BY_CHAR.get(key) ?? [];
  return {
    entries: entries.map((e) => ({ ...e, lessonMeta: getBook1To4Lesson(e.book, e.lesson) })),
    glossaryWords: glossary.map((g) => ({ word: g.word, book: g.book, lesson: g.lesson })),
  };
}

export function getHanziComponentOrigins(hanziItem: HanziItem): HanziComponentOrigin[] {
  return (hanziItem.components ?? []).map((component) => {
    const part = component.part ?? '';
    const isSingleHanzi = Array.from(part).length === 1 && PREREQ_CHAR_SET.has(part);
    if (!isSingleHanzi) return { ...component };
    const origin = getEarliestOrigin(part);
    return origin ? { ...component, origin } : { ...component };
  });
}

function normalizeReading(pinyin: string): string {
  return pinyin.trim().toLowerCase();
}

export function getPolyphoneEvolution(char: string): PolyphoneEvolution | null {
  const key = Array.from((char ?? '').trim())[0] ?? '';
  if (!key) return null;
  const poly = BOOK5_POLYPHONES.find((p) => p.char === key);
  const prereqEntries = PREREQ_ENTRIES_BY_CHAR.get(key);
  if (!poly || !prereqEntries || prereqEntries.length === 0) return null;

  const priorEntries: PolyphonePriorEntry[] = prereqEntries.map((p) => ({
    book: p.book,
    lesson: p.lesson,
    lessonTitle: getBook1To4Lesson(p.book, p.lesson)?.title ?? '',
    pinyin: p.pinyin,
    gloss: p.gloss,
  }));

  const priorReadings = new Set<string>();
  for (const p of prereqEntries) {
    for (const piece of p.pinyin.split('/')) {
      const norm = normalizeReading(piece);
      if (norm) priorReadings.add(norm);
    }
  }

  const book5Readings: string[] = [];
  const seenB5 = new Set<string>();
  for (const reading of poly.readings ?? []) {
    const py = reading.pinyin?.trim();
    if (!py) continue;
    const norm = normalizeReading(py);
    if (!seenB5.has(norm)) {
      seenB5.add(norm);
      book5Readings.push(py);
    }
  }

  const newInBook5Readings = book5Readings.filter((py) => !priorReadings.has(normalizeReading(py)));

  const firstB5 = BOOK5_FIRST_LESSON_BY_CHAR.get(key);
  const book5LessonRef = firstB5
    ? `Book 5 · L${firstB5.lessonNumber} ${firstB5.lessonTitle}`
    : undefined;

  const priorLabel = priorEntries.map((e) => `Book ${e.book}·L${e.lesson} ${e.pinyin}`).join(' / ');
  const summary = newInBook5Readings.length > 0
    ? `${priorLabel} -> Book 5 adds ${newInBook5Readings.join(' / ')}`
    : `${priorLabel} -> Book 5 contrasts ${book5Readings.join(' / ')}`;

  return {
    char: key,
    priorEntries,
    book5Readings,
    newInBook5Readings,
    ...(book5LessonRef ? { book5LessonRef } : {}),
    summary,
  };
}

export function getGrammarBridge(
  grammarId: string
): (GrammarPrerequisiteBridge & { lessonMeta?: Book1To4LessonMeta }) | undefined {
  const bridge = GRAMMAR_PREREQUISITE_BRIDGES[grammarId];
  if (!bridge) return undefined;
  return {
    ...bridge,
    lessonMeta: getBook1To4Lesson(bridge.book, bridge.lesson),
  };
}

function collectCharOrigins(chars: string[]): CharOrigin[] {
  const out: CharOrigin[] = [];
  for (const ch of chars) {
    const origin = getEarliestOrigin(ch);
    if (origin) out.push(origin);
  }
  return out;
}

function collectGlossaryWords(chars: string[], limit = 3): string[] {
  const charSet = new Set(chars);
  const out: string[] = [];
  for (const entry of BOOK1_TO_4_GLOSSARY) {
    if (out.length >= limit) break;
    if (out.includes(entry.word)) continue;
    const wordChars = extractUniqueHanzi(entry.word);
    if (wordChars.some((ch) => charSet.has(ch))) out.push(entry.word);
  }
  return out;
}

function toBook5Origin(entry: Book5FirstLesson): { lessonNumber: number; lessonId: string; lessonTitle: string } {
  return {
    lessonNumber: entry.lessonNumber,
    lessonId: entry.lessonId,
    lessonTitle: entry.lessonTitle,
  };
}

function maxBook5Entry(entries: Book5FirstLesson[]): Book5FirstLesson | undefined {
  let best: Book5FirstLesson | undefined;
  for (const entry of entries) {
    if (!best || entry.lessonNumber > best.lessonNumber) best = entry;
  }
  return best;
}

export function getTokenProvenance(
  token: Pick<TextToken, 'text' | 'source' | 'lexemeId'>,
  currentLessonNumber?: number
): TokenProvenance {
  const empty: TokenProvenance = {
    kind: 'punct',
    badgeLabel: '',
    charOrigins: [],
    glossaryWords: [],
    untaughtChars: [],
  };

  if (token.source === 'punct') return empty;

  if (token.source === 'proper') {
    return {
      kind: 'proper',
      badgeLabel: 'Proper Noun',
      charOrigins: [],
      glossaryWords: [],
      untaughtChars: [],
    };
  }

  const chars = extractUniqueHanzi(token.text ?? '');
  const charOrigins = collectCharOrigins(chars);
  const glossaryWords = collectGlossaryWords(chars);

  if (token.source === 'book5-new' || token.source === 'book5-reading') {
    const b5Entries = chars
      .map((ch) => BOOK5_FIRST_LESSON_BY_CHAR.get(ch))
      .filter((e): e is Book5FirstLesson => Boolean(e));
    const origin = maxBook5Entry(b5Entries);
    return {
      kind: 'book5-current',
      badgeLabel: token.source === 'book5-reading' ? 'Book 5 Reading 生字' : 'Book 5 Lesson 生字',
      charOrigins,
      ...(origin ? { book5Origin: toBook5Origin(origin) } : {}),
      glossaryWords,
      untaughtChars: chars.filter((ch) => !PREREQ_CHAR_SET.has(ch) && !BOOK5_FIRST_LESSON_BY_CHAR.has(ch)),
    };
  }

  // token.source === 'book1-4'
  const prereqChars = chars.filter((ch) => PREREQ_CHAR_SET.has(ch));
  const missing = chars.filter((ch) => !PREREQ_CHAR_SET.has(ch));

  if (missing.length === 0) {
    const originsInToken = charOrigins;
    let badgeLabel = 'Books 1–4';
    if (originsInToken.length > 0) {
      const first = originsInToken[0];
      const allSameLesson = originsInToken.every((o) => o.book === first.book && o.lesson === first.lesson);
      if (allSameLesson) {
        badgeLabel = `Book ${first.book} · L${first.lesson} 《${first.lessonTitle}》`;
      } else {
        const books = originsInToken.map((o) => o.book);
        const minB = Math.min(...books);
        const maxB = Math.max(...books);
        badgeLabel = `Books ${minB === maxB ? minB : `${minB}–${maxB}`}`;
      }
    } else if (prereqChars.length === 0) {
      badgeLabel = 'Books 1–4';
    }
    return {
      kind: 'book1-4',
      badgeLabel,
      charOrigins,
      glossaryWords,
      untaughtChars: [],
    };
  }

  const missingEntries = missing.map((ch) => BOOK5_FIRST_LESSON_BY_CHAR.get(ch));
  const allMissingInBook5 = missingEntries.every((e): e is Book5FirstLesson => Boolean(e));

  if (allMissingInBook5) {
    const maxEntry = maxBook5Entry(missingEntries) as Book5FirstLesson;
    if (currentLessonNumber !== undefined && maxEntry.lessonNumber >= currentLessonNumber) {
      const badgeLabel =
        maxEntry.lessonNumber === currentLessonNumber
          ? `Book 5 · L${maxEntry.lessonNumber} 生字`
          : `Ahead in Book 5 · L${maxEntry.lessonNumber}`;
      return {
        kind: 'book5-upcoming',
        badgeLabel,
        charOrigins,
        book5Origin: toBook5Origin(maxEntry),
        glossaryWords,
        untaughtChars: [],
      };
    }
    return {
      kind: 'book5-earlier',
      badgeLabel: `Book 5 · L${maxEntry.lessonNumber} 《${maxEntry.lessonTitle}》`,
      charOrigins,
      book5Origin: toBook5Origin(maxEntry),
      glossaryWords,
      untaughtChars: [],
    };
  }

  return {
    kind: 'extension',
    badgeLabel: 'Extension · Beyond B1–4',
    charOrigins,
    glossaryWords,
    untaughtChars: missing.filter((ch) => !BOOK5_FIRST_LESSON_BY_CHAR.has(ch)),
  };
}

export type PrereqStatus = 'unknown' | 'known' | 'needs-review';

export function getLessonBridgeStats(
  lessonId: string,
  prereqMap: Map<string, PrereqStatus>
): LessonBridgeStats {
  const lesson = ALL_LESSONS.find((l) => l.id === lessonId);
  const emptyByBook: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };

  const bridgePredecessors = LESSON_CURRICULUM_BRIDGES[lessonId]?.predecessors ?? [];
  const predecessors: EnrichedLessonPredecessor[] = bridgePredecessors.map((p) => ({
    ...p,
    lessonMeta: getBook1To4Lesson(p.book, p.lesson),
  }));

  if (!lesson) {
    return {
      totalHanziOccurrences: 0,
      b14Occurrences: 0,
      b14SharePct: 0,
      uniqueB14Chars: [],
      b14ByBook: emptyByBook,
      clearedCount: 0,
      flaggedCount: 0,
      unassessedCount: 0,
      flaggedChars: [],
      predecessors,
    };
  }

  let totalHanziOccurrences = 0;
  let b14Occurrences = 0;
  const uniqueB14Set = new Set<string>();
  const uniqueB14Chars: string[] = [];

  const groups = [lesson.mainText, lesson.dialogue, lesson.readingText];
  for (const sentences of groups) {
    for (const sentence of sentences ?? []) {
      for (const token of sentence.tokens ?? []) {
        if (token.source === 'punct') continue;
        for (const ch of Array.from(token.text ?? '')) {
          if (!HAN_CHAR_RE.test(ch)) continue;
          totalHanziOccurrences += 1;
          if (PREREQ_CHAR_SET.has(ch)) {
            b14Occurrences += 1;
            if (!uniqueB14Set.has(ch)) {
              uniqueB14Set.add(ch);
              uniqueB14Chars.push(ch);
            }
          }
        }
      }
    }
  }

  const b14ByBook: Record<1 | 2 | 3 | 4, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let clearedCount = 0;
  let flaggedCount = 0;
  let unassessedCount = 0;
  const flaggedChars: string[] = [];

  for (const ch of uniqueB14Chars) {
    const origin = getEarliestOrigin(ch);
    if (origin && origin.book >= 1 && origin.book <= 4) {
      b14ByBook[origin.book as 1 | 2 | 3 | 4] += 1;
    }
    const status = prereqMap.get(ch);
    if (status === 'known') {
      clearedCount += 1;
    } else if (status === 'needs-review') {
      flaggedCount += 1;
      flaggedChars.push(ch);
    } else {
      unassessedCount += 1;
    }
  }

  const b14SharePct =
    totalHanziOccurrences > 0 ? Math.round((b14Occurrences / totalHanziOccurrences) * 100) : 0;

  return {
    totalHanziOccurrences,
    b14Occurrences,
    b14SharePct,
    uniqueB14Chars,
    b14ByBook,
    clearedCount,
    flaggedCount,
    unassessedCount,
    flaggedChars,
    predecessors,
  };
}

export function buildTextbookVisibilityState(
  prereqKnownChars: Set<string>,
  prereqNeedsReviewChars: Set<string>,
  masteredLexemeIds: Set<string>,
  currentLessonNumber?: number
): AdaptiveVisibilityState {
  return {
    prereqKnownChars,
    prereqNeedsReviewChars,
    masteredLexemeIds,
    knownB14Charset: PREREQ_CHAR_SET,
    book5FirstLessonByChar: BOOK5_FIRST_LESSON_NUMBER_BY_CHAR,
    currentLessonNumber,
  };
}
