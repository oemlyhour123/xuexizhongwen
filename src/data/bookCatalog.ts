export type ZhongwenBookNumber = 1 | 2 | 3 | 4 | 5;

export interface BookVolumeMeta {
  book: ZhongwenBookNumber;
  titleZh: string;
  shortZh: string;
  titleEn: string;
  tier: 'foundation' | 'studio';
  tierLabel: string;
  hskBadge: string;
  theme: string;
  quizSummary: string;
  lessonCount: 12;
  quizCount: 17 | 22;
  masteryQuizId: string;
  accentVar: string;
  fillVar: string;
  textVar: string;
  softVar: string;
}

export const ZHONGWEN_BOOK_VOLUMES: readonly BookVolumeMeta[] = [
  {
    book: 1,
    titleZh: '第一册',
    shortZh: '一册',
    titleEn: 'Book 1',
    tier: 'foundation',
    tierLabel: 'Foundation',
    hskBadge: 'HSK 1',
    theme: 'Basics, Numbers & Nature',
    quizSummary: '12 lesson quizzes · 4 unit reviews · 1 mastery test',
    lessonCount: 12,
    quizCount: 17,
    masteryQuizId: 'b1-final-test',
    accentVar: '--book-1',
    fillVar: '--book-1-fill',
    textVar: '--book-1-text',
    softVar: '--book-1-soft',
  },
  {
    book: 2,
    titleZh: '第二册',
    shortZh: '二册',
    titleEn: 'Book 2',
    tier: 'foundation',
    tierLabel: 'Foundation',
    hskBadge: 'HSK 1-2',
    theme: 'School, Seasons & Daily Life',
    quizSummary: '12 lesson quizzes · 4 unit reviews · 1 mastery test',
    lessonCount: 12,
    quizCount: 17,
    masteryQuizId: 'b2-final-test',
    accentVar: '--book-2',
    fillVar: '--book-2-fill',
    textVar: '--book-2-text',
    softVar: '--book-2-soft',
  },
  {
    book: 3,
    titleZh: '第三册',
    shortZh: '三册',
    titleEn: 'Book 3',
    tier: 'foundation',
    tierLabel: 'Foundation',
    hskBadge: 'HSK 2',
    theme: 'Fables, Poetry & Discovery',
    quizSummary: '12 lesson quizzes · 4 unit reviews · 1 mastery test',
    lessonCount: 12,
    quizCount: 17,
    masteryQuizId: 'b3-final-test',
    accentVar: '--book-3',
    fillVar: '--book-3-fill',
    textVar: '--book-3-text',
    softVar: '--book-3-soft',
  },
  {
    book: 4,
    titleZh: '第四册',
    shortZh: '四册',
    titleEn: 'Book 4',
    tier: 'foundation',
    tierLabel: 'Foundation',
    hskBadge: 'HSK 2-3',
    theme: 'Culture, Idioms & Science',
    quizSummary: '12 lesson quizzes · 4 unit reviews · 1 mastery test',
    lessonCount: 12,
    quizCount: 17,
    masteryQuizId: 'b4-final-test',
    accentVar: '--book-4',
    fillVar: '--book-4-fill',
    textVar: '--book-4-text',
    softVar: '--book-4-soft',
  },
  {
    book: 5,
    titleZh: '第五册',
    shortZh: '五册',
    titleEn: 'Book 5',
    tier: 'studio',
    tierLabel: 'Full Studio',
    hskBadge: 'Studio · HSK 3',
    theme: 'Reader, Hanzi Lab, 造句 & HSK',
    quizSummary: '12 lesson quizzes · 5 unit/final reviews · 5 HSK mock exams',
    lessonCount: 12,
    quizCount: 22,
    masteryQuizId: 'hsk-book5-full',
    accentVar: '--book-5',
    fillVar: '--book-5-fill',
    textVar: '--book-5-text',
    softVar: '--book-5-soft',
  },
] as const;

export function getBookVolumeMeta(book: ZhongwenBookNumber): BookVolumeMeta {
  return ZHONGWEN_BOOK_VOLUMES[book - 1];
}
