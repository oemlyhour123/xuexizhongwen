import { type KeyboardEvent } from 'react';
import { getBookVolumeMeta, type ZhongwenBookNumber } from '../data/bookCatalog.ts';
import { handleRovingTabKeyDown } from './AccessibleTabs.tsx';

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
          const ratio =
            progress && progress.total > 0
              ? Math.min(1, Math.max(0, progress.completed / progress.total))
              : 0;

          return (
            <button
              key={bookNum}
              type="button"
              role={isTabs ? 'tab' : undefined}
              data-tab-id={isTabs ? String(bookNum) : undefined}
              aria-selected={isTabs ? active : undefined}
              tabIndex={isTabs ? (active ? 0 : -1) : undefined}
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
              className={`relative overflow-hidden text-left rounded-[12px] border min-w-[164px] shrink-0 snap-start ${cardMinWidthClass} min-h-[100px] pl-4 pr-3.5 py-3 flex flex-col justify-between gap-2.5 book-volume-card cursor-pointer ${
                active
                  ? ''
                  : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              {/* Thin textbook spine */}
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-1"
                style={{
                  backgroundColor: `var(${meta.accentVar})`,
                  opacity: active ? 1 : 0.7,
                }}
              />

              {/* Volume identity */}
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span
                    lang="zh-Hans"
                    className="font-songti text-base font-semibold leading-snug"
                    style={{ color: active ? `var(${meta.textVar})` : 'var(--ink)' }}
                  >
                    {meta.titleZh}
                  </span>
                  {active && (
                    <span
                      className="text-xs font-medium"
                      style={{ color: `var(${meta.textVar})` }}
                    >
                      Current
                    </span>
                  )}
                </div>
                <div className="text-[0.8125rem] font-medium text-[var(--ink-secondary-text)] leading-snug">
                  {meta.titleEn}
                </div>
              </div>

              {/* Single progress metric + thin progress line */}
              <div className="space-y-1.5">
                <div
                  role="progressbar"
                  aria-label={`${meta.titleEn} progress`}
                  aria-valuemin={0}
                  aria-valuemax={progress?.total ?? 100}
                  aria-valuenow={progress?.completed ?? 0}
                  className="h-[3px] w-full rounded-full bg-[var(--divider)] overflow-hidden"
                >
                  <div
                    className="h-full w-full origin-left rounded-full transition-transform duration-[var(--dur-progress)] ease-[var(--ease-out)] motion-reduce:transition-none"
                    style={{
                      transform: `scaleX(${ratio})`,
                      backgroundColor: `var(${meta.accentVar})`,
                    }}
                  />
                </div>
                <div className="text-xs font-mono tabular-nums text-[var(--ink-muted)] truncate">
                  {progress?.metricLabel || progress?.footnote || ''}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
