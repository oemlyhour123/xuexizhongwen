/**
 * Curated study expressions for quiet contextual encouragement.
 *
 * Pure, dependency-free data module (safe to import directly in Node tests).
 * Exactly six expressions keyed by study context. No author attributions are
 * attached and no sayings beyond these six are included.
 */

export type StudyExpressionContext =
  | 'today'
  | 'study-path'
  | 'readiness-review'
  | 'listen-speak'
  | 'reading'
  | 'writing';

export interface StudyExpression {
  context: StudyExpressionContext;
  /** Simplified Chinese text. */
  simplified: string;
  /** Traditional Chinese text (curated, not mechanically converted). */
  traditional: string;
  /** Hanyu Pinyin with tone marks. */
  pinyin: string;
  /** Plain English meaning. */
  meaning: string;
}

export const STUDY_EXPRESSION_CONTEXTS: readonly StudyExpressionContext[] = [
  'today',
  'study-path',
  'readiness-review',
  'listen-speak',
  'reading',
  'writing',
] as const;

export const STUDY_EXPRESSIONS: Readonly<Record<StudyExpressionContext, StudyExpression>> = {
  today: {
    context: 'today',
    simplified: '学而时习之',
    traditional: '學而時習之',
    pinyin: 'Xué ér shí xí zhī',
    meaning: 'Learn and practise what you have learned regularly.',
  },
  'study-path': {
    context: 'study-path',
    simplified: '循序渐进',
    traditional: '循序漸進',
    pinyin: 'Xún xù jiàn jìn',
    meaning: 'Advance gradually, step by step.',
  },
  'readiness-review': {
    context: 'readiness-review',
    simplified: '温故而知新',
    traditional: '溫故而知新',
    pinyin: 'Wēn gù ér zhī xīn',
    meaning: 'Review what you know to discover something new.',
  },
  'listen-speak': {
    context: 'listen-speak',
    simplified: '字正腔圆',
    traditional: '字正腔圓',
    pinyin: 'Zì zhèng qiāng yuán',
    meaning: 'Pronounce clearly, with well-rounded articulation.',
  },
  reading: {
    context: 'reading',
    simplified: '读书百遍，其义自见',
    traditional: '讀書百遍，其義自見',
    pinyin: 'Dú shū bǎi biàn, qí yì zì xiàn',
    meaning: 'With repeated reading, the meaning becomes clear.',
  },
  writing: {
    context: 'writing',
    simplified: '熟能生巧',
    traditional: '熟能生巧',
    pinyin: 'Shú néng shēng qiǎo',
    meaning: 'Practice develops skill.',
  },
};

export function getStudyExpression(context: StudyExpressionContext): StudyExpression {
  return STUDY_EXPRESSIONS[context];
}
