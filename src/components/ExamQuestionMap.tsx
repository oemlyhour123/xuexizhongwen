import { LayoutGrid, X } from 'lucide-react';
import { useState } from 'react';
import { Sheet } from './Sheet.tsx';

export interface ExamQuestionMapItem {
  id: string;
  index: number;
  answered: boolean;
  checked?: boolean;
  correct?: boolean;
}

export interface ExamQuestionMapProps {
  items: ExamQuestionMapItem[];
  currentIndex: number;
  examMode: boolean;
  onSelect: (index: number) => void;
}

/**
 * Compact mobile/tablet question navigator ("Question X of N" opening a Sheet)
 * paired with a clean inline desktop map so 36-button wrapping grids never
 * swallow mobile viewport height.
 */
export function ExamQuestionMap({
  items,
  currentIndex,
  examMode,
  onSelect,
}: ExamQuestionMapProps) {
  const [open, setOpen] = useState(false);
  const total = items.length;
  const answeredCount = items.filter((item) => item.answered).length;

  const buttonClass = (item: ExamQuestionMapItem) => {
    const isCurrent = item.index === currentIndex;
    const base =
      'min-w-[44px] min-h-[44px] rounded-xl border text-xs font-mono font-semibold tabular-nums inline-flex items-center justify-center transition-colors';
    if (isCurrent) {
      return `${base} border-[var(--accent)] bg-[var(--accent-fill)] text-white`;
    }
    if (!examMode && item.checked) {
      return item.correct
        ? `${base} border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]`
        : `${base} border-[var(--seal)] bg-[var(--seal-soft)] text-[var(--seal-text)]`;
    }
    if (item.answered) {
      return `${base} border-[var(--jade)]/50 bg-[var(--jade-soft)] text-[var(--jade-text)]`;
    }
    return `${base} border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]`;
  };

  const statusLabel = (item: ExamQuestionMapItem) => {
    if (item.index === currentIndex) return 'current';
    if (!examMode && item.checked) return item.correct ? 'correct' : 'incorrect';
    return item.answered ? 'answered' : 'unanswered';
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Open question map. Question ${currentIndex + 1} of ${total}, ${answeredCount} answered.`}
        className="lg:hidden min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)] inline-flex items-center gap-1.5 whitespace-nowrap"
      >
        <LayoutGrid className="w-3.5 h-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
        <span className="font-mono tabular-nums">
          {currentIndex + 1} / {total}
        </span>
        <span className="text-[var(--ink-muted)] font-normal hidden sm:inline">
          ({answeredCount} done)
        </span>
      </button>

      <div
        className="hidden lg:flex flex-wrap gap-1.5"
        role="navigation"
        aria-label="Question navigator"
      >
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.index)}
            aria-current={item.index === currentIndex ? 'step' : undefined}
            aria-label={`Question ${item.index + 1}, ${statusLabel(item)}`}
            className={buttonClass(item)}
          >
            {item.index + 1}
          </button>
        ))}
      </div>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        titleId="exam-question-map-title"
        backdropLabel="Close question map"
        variant="bottom-sheet"
        header={
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--border)]">
            <h2
              id="exam-question-map-title"
              className="text-sm font-semibold text-[var(--ink)]"
            >
              Question Map · {answeredCount} / {total} answered
            </h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close question map"
              className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        }
      >
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap gap-3 text-[0.6875rem] text-[var(--ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[var(--accent-fill)]" /> Current
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[var(--jade-soft)] border border-[var(--jade)]" />{' '}
              {examMode ? 'Answered' : 'Correct / Answered'}
            </span>
            {!examMode && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--seal-soft)] border border-[var(--seal)]" />{' '}
                Incorrect
              </span>
            )}
          </div>
          <div className="grid grid-cols-5 sm:grid-cols-6 gap-2">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelect(item.index);
                  setOpen(false);
                }}
                aria-current={item.index === currentIndex ? 'step' : undefined}
                aria-label={`Go to question ${item.index + 1}, ${statusLabel(item)}`}
                className={buttonClass(item)}
              >
                {item.index + 1}
              </button>
            ))}
          </div>
        </div>
      </Sheet>
    </>
  );
}
