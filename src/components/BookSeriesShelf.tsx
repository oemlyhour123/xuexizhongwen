import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { type KeyboardEvent } from 'react';
import { getBookVolumeMeta, type ZhongwenBookNumber } from '../data/bookCatalog.ts';
import { handleRovingTabKeyDown } from './AccessibleTabs.tsx';
import { BookCoverImage } from './BookCoverImage.tsx';

export interface BookShelfProgress {
  completed: number;
  total: number;
  metricLabel: string;
  footnote?: string;
}

interface BookSeriesShelfProps {
  selectedBook?: ZhongwenBookNumber;
  onSelectBook: (book: ZhongwenBookNumber) => void;
  progressByBook: Partial<Record<ZhongwenBookNumber, BookShelfProgress>>;
  books?: readonly ZhongwenBookNumber[];
  variant?: 'tabs' | 'cards';
  ariaLabel?: string;
  /** 'generic' keeps the shared Start/Continue Learning CTA; 'volume' names the book. */
  ctaMode?: 'generic' | 'volume';
  /** Calm recommendation badge for the suggested volume without selecting it. */
  suggestedBook?: ZhongwenBookNumber;
  /** Show tier + theme capability info on card covers (defaults to true for cards). */
  showCapabilityBadge?: boolean;
}

const DEFAULT_BOOKS: readonly ZhongwenBookNumber[] = [1, 2, 3, 4, 5];

export function BookSeriesShelf({
  selectedBook,
  onSelectBook,
  progressByBook,
  books = DEFAULT_BOOKS,
  variant = 'tabs',
  ariaLabel = 'Zhongwen textbook volumes',
  ctaMode = 'generic',
  suggestedBook,
  showCapabilityBadge,
}: BookSeriesShelfProps) {
  const isTabs = variant === 'tabs';
  const bookTabIds = books.map((b) => String(b));
  const gridColsClass =
    books.length === 4
      ? 'flex gap-3 overflow-x-auto pb-1 snap-x snap-mandatory scrollbar-none -mx-1 px-1 @[680px]:grid @[680px]:grid-cols-4 @[680px]:overflow-visible @[680px]:mx-0 @[680px]:px-0 @[680px]:pb-0'
      : 'flex gap-3 overflow-x-auto pb-1 snap-x snap-mandatory scrollbar-none -mx-1 px-1 @[840px]:grid @[840px]:grid-cols-5 @[840px]:overflow-visible @[840px]:mx-0 @[840px]:px-0 @[840px]:pb-0';
  const cardMinWidthClass = books.length === 4 ? '@[680px]:min-w-0' : '@[840px]:min-w-0';

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, bookNum: ZhongwenBookNumber) => {
    if (!isTabs) return;
    handleRovingTabKeyDown(event, bookTabIds, String(selectedBook ?? bookNum), (nextId) => {
      const nextBook = Number(nextId) as ZhongwenBookNumber;
      if (books.includes(nextBook)) onSelectBook(nextBook);
    });
  };

  return (
    <div className="@container">
      <div
        role={isTabs ? 'tablist' : undefined}
        aria-label={ariaLabel}
        className={gridColsClass}
      >
        {books.map((bookNum) => {
          const meta = getBookVolumeMeta(bookNum);
          const progress = progressByBook[bookNum];
          const active = selectedBook === bookNum;
          const isSuggested = suggestedBook === bookNum;
          const showCapabilities = showCapabilityBadge ?? true;
          const ratio =
            progress && progress.total > 0
              ? Math.min(1, Math.max(0, progress.completed / progress.total))
              : 0;
          const progressLabel = progress?.metricLabel || progress?.footnote || '';
          const ctaLabel = (progress?.completed ?? 0) > 0 ? 'Continue Learning' : 'Start Learning';
          const buttonLabel =
            ctaMode === 'volume'
              ? (progress?.completed ?? 0) > 0
                ? `Continue ${meta.titleEn}`
                : `Start ${meta.titleEn}`
              : ctaLabel;

          if (isTabs) {
            return (
              <button
                key={bookNum}
                type="button"
                role="tab"
                data-tab-id={String(bookNum)}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => onSelectBook(bookNum)}
                onKeyDown={(e) => handleKeyDown(e, bookNum)}
                style={
                  active
                    ? {
                        borderColor: `var(${meta.accentVar})`,
                        backgroundColor: `var(${meta.softVar})`,
                      }
                    : undefined
                }
                className={`book-volume-card group relative flex min-h-[60px] min-w-[168px] shrink-0 snap-start items-center gap-2.5 rounded-[12px] border px-2.5 py-2 text-left cursor-pointer ${cardMinWidthClass} ${
                  active
                    ? ''
                    : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="w-9 shrink-0">
                  <BookCoverImage
                    src={meta.coverSrc}
                    alt={meta.coverAlt}
                    titleZh={meta.titleZh}
                    titleEn={meta.titleEn}
                    hskBadge={meta.hskBadge}
                    accentVar={meta.accentVar}
                    softVar={meta.softVar}
                    textVar={meta.textVar}
                    size="thumb"
                  />
                </div>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span
                      lang="zh-Hans"
                      className="font-songti text-base font-semibold leading-tight shrink-0"
                      style={{ color: active ? `var(${meta.textVar})` : 'var(--ink)' }}
                    >
                      {meta.shortZh}
                    </span>
                    <span className="truncate text-xs font-medium text-[var(--ink-secondary-text)]">
                      {meta.titleEn}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-[var(--ink-muted)]">
                    {meta.hskBadge}
                    {progressLabel ? ` · ${progressLabel}` : ''}
                  </span>
                </span>
                {active && (
                  <Check
                    className="w-4 h-4 shrink-0"
                    style={{ color: `var(${meta.textVar})` }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          }

          return (
            <button
              key={bookNum}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectBook(bookNum)}
              style={active ? { borderColor: `var(${meta.accentVar})` } : undefined}
              className={`book-volume-card group relative flex min-w-[228px] shrink-0 snap-start flex-col rounded-[16px] border bg-[var(--surface)] p-3 text-left cursor-pointer ${cardMinWidthClass} ${
                active
                  ? ''
                  : 'border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="relative">
                <BookCoverImage
                  src={meta.coverSrc}
                  alt={meta.coverAlt}
                  titleZh={meta.titleZh}
                  titleEn={meta.titleEn}
                  hskBadge={meta.hskBadge}
                  accentVar={meta.accentVar}
                  softVar={meta.softVar}
                  textVar={meta.textVar}
                  size="card"
                />
                <span
                  className="absolute left-4 top-2 inline-flex min-h-[24px] items-center rounded-[var(--radius-xs)] border px-1.5 py-0.5 text-xs font-semibold leading-none shadow-[var(--shadow-subtle)]"
                  style={{
                    borderColor: `var(${meta.accentVar})`,
                    backgroundColor: 'var(--surface)',
                    color: `var(${meta.textVar})`,
                  }}
                >
                  {meta.hskBadge}
                </span>
                {(isSuggested || active) && (
                  <div className="absolute right-2 top-2 flex flex-col items-end gap-1">
                    {isSuggested && (
                      <span className="inline-flex min-h-[24px] items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--border-strong)] bg-[var(--surface)] px-1.5 py-0.5 text-xs font-semibold leading-none text-[var(--ink-secondary-text)] shadow-[var(--shadow-subtle)]">
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        Suggested
                      </span>
                    )}
                    {active && (
                      <span className="inline-flex min-h-[24px] items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--border-strong)] bg-[var(--surface)] px-1.5 py-0.5 text-xs font-semibold leading-none text-[var(--ink)] shadow-[var(--shadow-subtle)]">
                        <Check
                          className="w-3.5 h-3.5"
                          style={{ color: `var(${meta.accentVar})` }}
                          aria-hidden="true"
                        />
                        Current
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-3 flex min-w-0 flex-1 flex-col gap-2">
                <div className="min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      lang="zh-Hans"
                      className="font-songti text-lg font-semibold leading-snug"
                      style={{ color: active ? `var(${meta.textVar})` : 'var(--ink)' }}
                    >
                      {meta.titleZh}
                    </span>
                    <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--ink-secondary-text)]">
                      {meta.titleEn}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-xs font-medium text-[var(--ink-secondary-text)]">
                    {meta.difficultyLabel}
                  </div>
                  {showCapabilities && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-semibold leading-snug text-[var(--ink-secondary-text)]">
                        {meta.tierLabel}
                      </span>
                      <span className="text-xs leading-snug text-[var(--ink-muted)]">
                        {meta.theme}
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-auto space-y-1.5 pt-1">
                  <div
                    role="progressbar"
                    aria-label={`${meta.titleEn} progress`}
                    aria-valuemin={0}
                    aria-valuemax={progress?.total ?? 100}
                    aria-valuenow={progress?.completed ?? 0}
                    className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--surface-muted)]"
                  >
                    <div
                      className="h-full w-full origin-left rounded-full transition-transform duration-[var(--dur-progress)] ease-[var(--ease-out)] motion-reduce:transition-none"
                      style={{
                        transform: `scaleX(${ratio})`,
                        backgroundColor: `var(${meta.accentVar})`,
                      }}
                    />
                  </div>
                  <div className="truncate text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                    {progressLabel || 'Not started yet'}
                  </div>
                </div>

                <span
                  className={`mt-1 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[10px] border px-3 text-sm font-semibold transition-[background-color,border-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)] ${
                    active
                      ? 'border-transparent bg-[var(--accent-fill)] text-[var(--ink-on-fill)]'
                      : 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--ink)] group-hover:border-[var(--border-strong)]'
                  }`}
                >
                  {buttonLabel}
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
