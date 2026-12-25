import { useRef, type KeyboardEvent } from 'react';
import { getBookVolumeMeta, type ZhongwenBookNumber } from '../data/bookCatalog.ts';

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
}

const DEFAULT_BOOKS: readonly ZhongwenBookNumber[] = [1, 2, 3, 4, 5];

export function BookSeriesShelf({
  selectedBook,
  onSelectBook,
  progressByBook,
  books = DEFAULT_BOOKS,
  variant = 'tabs',
  ariaLabel = 'Zhongwen textbook volumes',
}: BookSeriesShelfProps) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isTabs = variant === 'tabs';
  const gridColsClass =
    books.length === 4
      ? 'flex gap-2.5 overflow-x-auto pb-1 snap-x snap-mandatory scrollbar-none -mx-1 px-1 @[680px]:grid @[680px]:grid-cols-4 @[680px]:overflow-visible @[680px]:mx-0 @[680px]:px-0 @[680px]:pb-0'
      : 'flex gap-2.5 overflow-x-auto pb-1 snap-x snap-mandatory scrollbar-none -mx-1 px-1 @[840px]:grid @[840px]:grid-cols-5 @[840px]:overflow-visible @[840px]:mx-0 @[840px]:px-0 @[840px]:pb-0';
  const cardMinWidthClass = books.length === 4 ? '@[680px]:min-w-0' : '@[840px]:min-w-0';

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!isTabs) return;
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % books.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + books.length) % books.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = books.length - 1;
    if (nextIndex < 0) return;

    event.preventDefault();
    const nextBook = books[nextIndex];
    onSelectBook(nextBook);
    buttonRefs.current[nextIndex]?.focus();
  };

  return (
    <div className="@container">
      <div
        role={isTabs ? 'tablist' : undefined}
        aria-label={ariaLabel}
        className={gridColsClass}
      >
        {books.map((bookNum, index) => {
        const meta = getBookVolumeMeta(bookNum);
        const progress = progressByBook[bookNum];
        const active = selectedBook === bookNum;
        const ratio =
          progress && progress.total > 0
            ? Math.min(1, Math.max(0, progress.completed / progress.total))
            : 0;

        return (
          <button
            key={bookNum}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role={isTabs ? 'tab' : undefined}
            aria-selected={isTabs ? active : undefined}
            tabIndex={isTabs ? (active ? 0 : -1) : undefined}
            onClick={() => onSelectBook(bookNum)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            style={
              active
                ? {
                    borderColor: `var(${meta.accentVar})`,
                    boxShadow: `0 0 0 1px var(${meta.accentVar}), var(--shadow-subtle)`,
                  }
                : undefined
            }
            className={`relative overflow-hidden text-left rounded-2xl border min-w-[154px] shrink-0 snap-start ${cardMinWidthClass} min-h-[104px] pl-4 pr-3 py-3 flex flex-col justify-between gap-2 book-volume-card ${
              active
                ? 'bg-[var(--surface)]'
                : 'bg-[var(--surface)]/85 border-[var(--border)] hover:bg-[var(--surface)]'
            }`}
          >
            {/* Left bookbinding spine */}
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-1.5"
              style={{
                backgroundColor: `var(${meta.accentVar})`,
                opacity: active ? 1 : 0.55,
              }}
            />

            {/* Header row */}
            <div className="flex items-center justify-between gap-1.5">
              <span
                className="font-songti text-base font-bold leading-none"
                style={{ color: active ? `var(${meta.textVar})` : 'var(--ink)' }}
              >
                {meta.titleZh}
              </span>
              <span
                className="px-1.5 py-0.5 rounded-md text-[0.6875rem] font-semibold leading-none whitespace-nowrap"
                style={{
                  backgroundColor: `var(${meta.softVar})`,
                  color: `var(${meta.textVar})`,
                }}
              >
                {meta.book === 5 ? 'Studio' : meta.hskBadge}
              </span>
            </div>

            {/* Volume title & theme */}
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5">
                <span>{meta.titleEn}</span>
                {active && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: `var(${meta.accentVar})` }}
                    aria-hidden="true"
                  />
                )}
              </div>
              <div
                className="text-[0.6875rem] text-[var(--ink-muted)] truncate mt-0.5"
                title={meta.theme}
              >
                {meta.theme}
              </div>
            </div>

            {/* Progress bar & metric */}
            <div className="space-y-1">
              <div className="h-[3px] w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
                <div
                  className="h-full w-full origin-left rounded-full transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                  style={{
                    transform: `scaleX(${ratio})`,
                    backgroundColor: `var(${meta.accentVar})`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between gap-1 text-[0.6875rem] font-mono tabular-nums text-[var(--ink-muted)]">
                <span>{progress?.metricLabel ?? ''}</span>
                {progress?.footnote && <span className="opacity-80">{progress.footnote}</span>}
              </div>
            </div>
          </button>
        );
      })}
      </div>
    </div>
  );
}
