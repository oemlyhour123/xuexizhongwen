import type { BookId, BookNumber } from '../types/curriculum.ts';

export type ZhongwenBookNumber = BookNumber;

export interface BookCapabilities {
  reader: boolean;
  write: boolean;
  listen: boolean;
  quiz: boolean;
  workshop: boolean;
}

export interface BookVolumeMeta {
  book: ZhongwenBookNumber;
  bookId: BookId;
  titleZh: string;
  shortZh: string;
  titleEn: string;
  tier: 'foundation' | 'studio';
  tierLabel: string;
  hskBadge: string;
  difficultyLabel: string;
  coverSrc: string;
  coverAlt: string;
  coverWidth: number;
  coverHeight: number;
  theme: string;
  quizSummary: string;
  lessonCount: 12;
  quizCount: 17 | 22;
  masteryQuizId: string;
  accentVar: string;
  fillVar: string;
  textVar: string;
  softVar: string;
  /** Four unit display titles (one per unit 1–4). */
  unitTitles: readonly [string, string, string, string];
  /** Which studio workspaces are fully authored for this volume. */
  capabilities: BookCapabilities;
}

const FOUNDATION_CAPABILITIES: BookCapabilities = {
  reader: true,
  write: true,
  listen: true,
  quiz: true,
  workshop: false,
};

const STUDIO_CAPABILITIES: BookCapabilities = {
  reader: true,
  write: true,
  listen: true,
  quiz: true,
  workshop: true,
};

export const ZHONGWEN_BOOK_VOLUMES: readonly BookVolumeMeta[] = [
  {
    book: 1,
    bookId: 'b1',
    titleZh: '第一册',
    shortZh: '一册',
    titleEn: 'Book 1',
    tier: 'foundation',
    tierLabel: 'Foundation',
    hskBadge: 'HSK 1',
    difficultyLabel: 'Beginner · HSK 1',
    coverSrc: '/covers/book-1.webp',
    coverAlt: 'Zhongwen Book 1 Revised Edition textbook cover',
    coverWidth: 420,
    coverHeight: 588,
    theme: 'Basics, Numbers & Nature',
    quizSummary: '12 lesson quizzes · 4 unit reviews · 1 mastery test',
    lessonCount: 12,
    quizCount: 17,
    masteryQuizId: 'b1-final-test',
    accentVar: '--book-1',
    fillVar: '--book-1-fill',
    textVar: '--book-1-text',
    softVar: '--book-1-soft',
    unitTitles: ['识字（一～三）', '识字（四～六）', '小学生 · 我去学校 · 我的家', '花园 · 认方向 · 新年到'],
    capabilities: FOUNDATION_CAPABILITIES,
  },
  {
    book: 2,
    bookId: 'b2',
    titleZh: '第二册',
    shortZh: '二册',
    titleEn: 'Book 2',
    tier: 'foundation',
    tierLabel: 'Foundation',
    hskBadge: 'HSK 1-2',
    difficultyLabel: 'Elementary · HSK 1-2',
    coverSrc: '/covers/book-2.webp',
    coverAlt: 'Zhongwen Book 2 Revised Edition textbook cover',
    coverWidth: 420,
    coverHeight: 588,
    theme: 'School, Seasons & Daily Life',
    quizSummary: '12 lesson quizzes · 4 unit reviews · 1 mastery test',
    lessonCount: 12,
    quizCount: 17,
    masteryQuizId: 'b2-final-test',
    accentVar: '--book-2',
    fillVar: '--book-2-fill',
    textVar: '--book-2-text',
    softVar: '--book-2-soft',
    unitTitles: ['在中文学校 · 教室里 · 放学了', '讲礼貌 · 买东西 · 我会做的事', '人有两件宝 · 月亮会不会跟人走 · 为什么', '春雨 · 江河 · 放假了'],
    capabilities: FOUNDATION_CAPABILITIES,
  },
  {
    book: 3,
    bookId: 'b3',
    titleZh: '第三册',
    shortZh: '三册',
    titleEn: 'Book 3',
    tier: 'foundation',
    tierLabel: 'Foundation',
    hskBadge: 'HSK 2',
    difficultyLabel: 'Intermediate · HSK 2',
    coverSrc: '/covers/book-3.webp',
    coverAlt: 'Zhongwen Book 3 Revised Edition textbook cover',
    coverWidth: 420,
    coverHeight: 588,
    theme: 'Fables, Poetry & Discovery',
    quizSummary: '12 lesson quizzes · 4 unit reviews · 1 mastery test',
    lessonCount: 12,
    quizCount: 17,
    masteryQuizId: 'b3-final-test',
    accentVar: '--book-3',
    fillVar: '--book-3-fill',
    textVar: '--book-3-text',
    softVar: '--book-3-soft',
    unitTitles: ['红绿灯 · 去书店 · 在医院里', '猜一猜 · 我是谁 · 雪', '古诗二首 · 壶盖为什么会动 · 蔡伦造纸', '龟兔赛跑 · 小猫钓鱼 · 狼来了'],
    capabilities: FOUNDATION_CAPABILITIES,
  },
  {
    book: 4,
    bookId: 'b4',
    titleZh: '第四册',
    shortZh: '四册',
    titleEn: 'Book 4',
    tier: 'foundation',
    tierLabel: 'Foundation',
    hskBadge: 'HSK 2-3',
    difficultyLabel: 'Upper Intermediate · HSK 2-3',
    coverSrc: '/covers/book-4.webp',
    coverAlt: 'Zhongwen Book 4 Revised Edition textbook cover',
    coverWidth: 420,
    coverHeight: 588,
    theme: 'Culture, Idioms & Science',
    quizSummary: '12 lesson quizzes · 4 unit reviews · 1 mastery test',
    lessonCount: 12,
    quizCount: 17,
    masteryQuizId: 'b4-final-test',
    accentVar: '--book-4',
    fillVar: '--book-4-fill',
    textVar: '--book-4-text',
    softVar: '--book-4-soft',
    unitTitles: ['给爷爷的信 · 颐和园 · 凡尔赛宫', '晒太阳 · 小马过河 · 猴子捞月亮', '古诗二首 · 司马光 · 数星星的孩子', '问答 · 大自然的语言 · 月亮上有什么'],
    capabilities: FOUNDATION_CAPABILITIES,
  },
  {
    book: 5,
    bookId: 'b5',
    titleZh: '第五册',
    shortZh: '五册',
    titleEn: 'Book 5',
    tier: 'studio',
    tierLabel: 'Full Studio',
    hskBadge: 'Studio · HSK 3',
    difficultyLabel: 'Studio · HSK 3',
    coverSrc: '/covers/book-5.webp',
    coverAlt: 'Zhongwen Book 5 Revised Edition textbook cover',
    coverWidth: 420,
    coverHeight: 588,
    theme: 'Reader, Hanzi Lab, 造句 & HSK',
    quizSummary: '12 lesson quizzes · 5 unit/final reviews · 5 HSK mock exams',
    lessonCount: 12,
    quizCount: 22,
    masteryQuizId: 'hsk-book5-full',
    accentVar: '--book-5',
    fillVar: '--book-5-fill',
    textVar: '--book-5-text',
    softVar: '--book-5-soft',
    unitTitles: ['第一单元 · 日常与出行', '第二单元 · 寓言与成语', '第三单元 · 诗词、华埠与飞天', '第四单元 · 智慧与钻研'],
    capabilities: STUDIO_CAPABILITIES,
  },
] as const;

export function getBookVolumeMeta(book: ZhongwenBookNumber): BookVolumeMeta {
  return ZHONGWEN_BOOK_VOLUMES[book - 1];
}

export function isValidBookId(value: string | null | undefined): value is BookId {
  return value === 'b1' || value === 'b2' || value === 'b3' || value === 'b4' || value === 'b5';
}

/** Maps a canonical book id ('b1'..'b5') to its volume number; unknown ids fall back to 5. */
export function getBookNumberFromId(bookId: string | null | undefined): BookNumber {
  switch (bookId) {
    case 'b1':
      return 1;
    case 'b2':
      return 2;
    case 'b3':
      return 3;
    case 'b4':
      return 4;
    default:
      return 5;
  }
}

/** Maps a volume number (1..5) to its canonical book id. */
export function getBookIdFromNumber(book: BookNumber | number): BookId {
  switch (book) {
    case 1:
      return 'b1';
    case 2:
      return 'b2';
    case 3:
      return 'b3';
    case 4:
      return 'b4';
    default:
      return 'b5';
  }
}
