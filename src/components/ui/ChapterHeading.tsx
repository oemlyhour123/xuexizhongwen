import type { ReactNode } from 'react';

export interface ChapterHeadingProps {
  /** Lesson, pattern, question, or volume number (e.g. 1 -> "01", or "第1课"). */
  number?: string | number;
  /** Primary Chinese heading rendered in Songti. */
  titleZh: string;
  /** Optional Pinyin line rendered with lang="zh-Latn". */
  pinyin?: string;
  /** Optional English subtitle. */
  titleEn?: string;
  /** Optional script language tag for Chinese title. */
  scriptLang?: 'zh-Hans' | 'zh-Hant';
  /** Heading scale. */
  size?: 'sm' | 'md' | 'lg';
  /** Semantic heading element. */
  headingAs?: 'h1' | 'h2' | 'h3' | 'div';
  /** Optional custom rule color CSS value (defaults to cinnabar or indigo). */
  ruleColor?: string;
  /** Optional trailing slot (e.g. SealStamp or action button). */
  trailing?: ReactNode;
  className?: string;
}

function formatChapterNumber(num: string | number): string {
  if (typeof num === 'number') {
    return String(num).padStart(2, '0');
  }
  return num;
}

const TITLE_SIZE_CLASSES: Record<NonNullable<ChapterHeadingProps['size']>, string> = {
  sm: 'text-xl sm:text-2xl',
  md: 'text-2xl sm:text-[2rem]',
  lg: 'text-[var(--type-chapter)]',
};

const NUM_SIZE_CLASSES: Record<NonNullable<ChapterHeadingProps['size']>, string> = {
  sm: 'text-sm pt-1',
  md: 'text-base pt-1.5',
  lg: 'text-lg sm:text-xl pt-2',
};

/**
 * Signature chapter-margin element for 书房 · The Modern Chinese Study:
 * tabular editorial number | vertical rule | Songti Chinese title + Pinyin + English.
 */
export function ChapterHeading({
  number,
  titleZh,
  pinyin,
  titleEn,
  scriptLang = 'zh-Hans',
  size = 'md',
  headingAs = 'h2',
  ruleColor = 'var(--accent)',
  trailing,
  className = '',
}: ChapterHeadingProps) {
  const HeadingTag = headingAs;
  const formattedNum = number !== undefined ? formatChapterNumber(number) : null;

  return (
    <div className={`flex items-start justify-between gap-4 ${className}`}>
      <div className="flex items-stretch gap-3 sm:gap-4 min-w-0">
        {formattedNum !== null && (
          <span
            className={`font-mono tabular-nums font-semibold text-[var(--ink-muted)] leading-none select-none shrink-0 ${NUM_SIZE_CLASSES[size]}`}
            aria-hidden="true"
          >
            {formattedNum}
          </span>
        )}
        <div
          className="min-w-0 border-l-2 pl-3 sm:pl-4 space-y-1"
          style={{ borderColor: ruleColor }}
        >
          <HeadingTag
            lang={scriptLang}
            className={`font-songti font-semibold text-[var(--ink)] leading-[var(--leading-heading)] ${TITLE_SIZE_CLASSES[size]}`}
          >
            {titleZh}
          </HeadingTag>
          {(pinyin || titleEn) && (
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              {pinyin && (
                <span
                  lang="zh-Latn"
                  className="font-pinyin text-[var(--type-pinyin)] text-[var(--ink-secondary-text)] leading-snug"
                >
                  {pinyin}
                </span>
              )}
              {titleEn && (
                <span className="text-sm sm:text-[0.9375rem] text-[var(--ink-muted)] leading-snug">
                  {titleEn}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      {trailing && <div className="shrink-0 pt-0.5">{trailing}</div>}
    </div>
  );
}
