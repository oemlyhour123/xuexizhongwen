import { STUDY_EXPRESSIONS, type StudyExpressionContext } from '../../data/studyExpressions.ts';
import type { ScriptMode } from '../../lib/scriptConverter.ts';

export interface StudyExpressionProps {
  /** Study context used to select one of the six curated expressions. */
  context: StudyExpressionContext;
  /** Script preference: Simplified (default) or Traditional. */
  scriptMode?: ScriptMode;
  /** Compact single-line variant: Chinese + Pinyin only (meaning available on hover). */
  compact?: boolean;
  className?: string;
}

/**
 * Quiet, contextual study expression (e.g. 循序渐进 on the study path).
 * Editorial ink tokens only, >=12px text, normal CJK/Pinyin letter-spacing.
 * Callers must hide this during timed assessments.
 */
export function StudyExpression({
  context,
  scriptMode = 'simplified',
  compact = false,
  className = '',
}: StudyExpressionProps) {
  const expression = STUDY_EXPRESSIONS[context];
  const isTraditional = scriptMode === 'traditional';
  const hanzi = isTraditional ? expression.traditional : expression.simplified;
  const zhLang = isTraditional ? 'zh-Hant' : 'zh-Hans';

  return (
    <span
      data-study-expression={context}
      className={`inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5 align-baseline tracking-normal ${
        compact ? 'text-xs' : 'text-xs sm:text-[0.8125rem]'
      } ${className}`}
      title={compact ? expression.meaning : undefined}
    >
      <span
        lang={zhLang}
        className={`font-songti font-medium tracking-normal text-[var(--ink-secondary-text)] ${
          compact ? 'text-xs' : 'text-sm'
        }`}
      >
        {hanzi}
      </span>
      <span lang="zh-Latn" className="font-pinyin tracking-normal text-[var(--ink-muted)]">
        {expression.pinyin}
      </span>
      {!compact && (
        <span className="basis-full text-xs leading-relaxed tracking-normal text-[var(--ink-muted)]">
          {expression.meaning}
        </span>
      )}
    </span>
  );
}
