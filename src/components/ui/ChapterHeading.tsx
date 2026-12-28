import type { ReactNode } from 'react';
import { UnitMotif, type UnitMotifNumber } from './UnitMotif.tsx';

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
  /** Optional Chinese unit margin tag: vertical at lg+, horizontal pill/text on compact screens. */
  unitTagZh?: string;
  /** Optional English unit margin tag: vertical at lg+, horizontal pill/text on compact screens. */
  unitTagEn?: string;
  /** Optional accessible prefix replacing the default "Lesson NN: " within the heading name. */
  chapterAriaLabel?: string;
  /** Optional 四君子 unit motif (1 梅, 2 兰, 3 竹, 4 菊). */
  motifUnit?: UnitMotifNumber;
}

function formatChapterNumber(num: string | number): string {
  if (typeof num === 'number') {
    return String(num).padStart(2, '0');
  }
  return num;
}

function formatAriaPrefix(formattedNum: string, chapterAriaLabel?: string): string | null {
  if (chapterAriaLabel) return chapterAriaLabel;
  if (/^\d+$/.test(formattedNum)) return `Lesson ${formattedNum}: `;
  if (formattedNum === '?') return null;
  return `${formattedNum}: `;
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
 *
 * The visible number is aria-hidden and mirrored inside the heading name so
 * assistive technology announces the chapter number exactly once.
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
  unitTagZh,
  unitTagEn,
  chapterAriaLabel,
  motifUnit,
}: ChapterHeadingProps) {
  const HeadingTag = headingAs;
  const formattedNum = number !== undefined ? formatChapterNumber(number) : null;
  const ariaPrefix =
    formattedNum !== null ? formatAriaPrefix(formattedNum, chapterAriaLabel) : null;
  const hasUnitTag = Boolean(unitTagZh || unitTagEn);
  const zhLang = scriptLang === 'zh-Hant' ? 'zh-Hant' : 'zh-Hans';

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
          {motifUnit && <UnitMotif unit={motifUnit} className="mb-1 block h-7 w-7" />}
          <HeadingTag
            lang={scriptLang}
            className={`font-songti font-semibold text-[var(--ink)] leading-[var(--leading-heading)] ${TITLE_SIZE_CLASSES[size]}`}
          >
            {ariaPrefix && <span className="sr-only">{ariaPrefix}</span>}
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
          {hasUnitTag && (
            <div
              className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pt-0.5 lg:hidden"
              data-unit-tag="inline"
            >
              {unitTagZh && (
                <span
                  lang={zhLang}
                  className="font-songti text-xs tracking-normal text-[var(--ink-muted)]"
                >
                  {unitTagZh}
                </span>
              )}
              {unitTagEn && (
                <span className="font-mono text-xs uppercase tracking-[0.08em] text-[var(--ink-muted)]">
                  {unitTagEn}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      {(hasUnitTag || trailing) && (
        <div className="flex items-start gap-3 shrink-0">
          {hasUnitTag && (
            <div
              className="hidden lg:flex items-start gap-1.5 pt-1"
              data-unit-tag="margin"
            >
              {unitTagZh && (
                <span
                  lang={zhLang}
                  className="font-songti text-xs leading-none tracking-normal text-[var(--ink-muted)] [writing-mode:vertical-rl]"
                >
                  {unitTagZh}
                </span>
              )}
              {unitTagEn && (
                <span className="font-mono text-xs uppercase tracking-[0.08em] text-[var(--ink-muted)] [writing-mode:vertical-rl]">
                  {unitTagEn}
                </span>
              )}
            </div>
          )}
          {trailing && <div className="shrink-0 pt-0.5">{trailing}</div>}
        </div>
      )}
    </div>
  );
}
