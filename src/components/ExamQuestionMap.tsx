import { Check, LayoutGrid, X } from 'lucide-react';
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
  /** Optional wrapper classes (useful when placed inside a CSS grid column). */
  className?: string;
  /** Override sticky top offset for the wide desktop rail. */
  stickyTopClass?: string;
}

/**
 * Single shared responsive question navigator across all breakpoints.
 * - Below `xl`: compact 44px+ trigger opening an accessible bottom Sheet.
 * - At `xl` and wider: persistent 280px sticky rail with 5-column numbered grid.
 *
 * Strictly hides correctness metadata while `examMode` is active.
 */
export function ExamQuestionMap({
  items,
  currentIndex,
  examMode,
  onSelect,
  className = '',
  stickyTopClass = 'xl:top-[calc(var(--safe-top)+6.25rem)]',
}: ExamQuestionMapProps) {
  const [open, setOpen] = useState(false);
  const total = items.length;
  const answeredCount = items.filter((item) => item.answered).length;

  const buttonClass = (item: ExamQuestionMapItem) => {
    const isCurrent = item.index === currentIndex;
    const isChecked = !examMode && Boolean(item.checked);
    const base =
      'relative min-w-[44px] min-h-[44px] rounded-[10px] border text-xs font-mono font-semibold tabular-nums inline-flex items-center justify-center cursor-pointer transition-[background-color,border-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]';

    let stateClass =
      'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]';
    if (isChecked) {
      stateClass = item.correct
        ? 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]'
        : 'border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger-text)]';
    } else if (item.answered) {
      stateClass =
        'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]';
    }

    const currentRing = isCurrent
      ? isChecked
        ? ' ring-2 ring-[var(--ink)] ring-offset-1 ring-offset-[var(--surface)]'
        : ' ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--surface)] border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
      : '';

    return `${base} ${stateClass}${currentRing}`;
  };

  const statusLabel = (item: ExamQuestionMapItem) => {
    const parts: string[] = [];
    if (!examMode && item.checked) {
      parts.push(item.correct ? 'correct' : 'incorrect');
    } else {
      parts.push(item.answered ? 'answered' : 'unanswered');
    }
    if (item.index === currentIndex) {
      parts.push('current');
    }
    return parts.join(', ');
  };

  const renderBadge = (item: ExamQuestionMapItem) => {
    if (!examMode && item.checked) {
      return item.correct ? (
        <Check
          aria-hidden="true"
          className="w-2.5 h-2.5 absolute top-1 right-1 text-[var(--jade-text)]"
          strokeWidth={3}
        />
      ) : (
        <X
          aria-hidden="true"
          className="w-2.5 h-2.5 absolute top-1 right-1 text-[var(--danger-text)]"
          strokeWidth={3}
        />
      );
    }
    if (item.answered) {
      return (
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full bg-[var(--accent-fill)] absolute top-1.5 right-1.5"
        />
      );
    }
    return null;
  };

  const renderLegend = () => (
    <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-[var(--ink-muted)]">
      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="w-2.5 h-2.5 rounded-[3px] border-2 border-[var(--accent)] bg-[var(--accent-soft)]"
        />
        Current
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="w-2.5 h-2.5 rounded-[3px] border border-[var(--accent)] bg-[var(--accent-soft)] inline-flex items-center justify-center"
        >
          <span className="w-1 h-1 rounded-full bg-[var(--accent-fill)]" />
        </span>
        Answered
      </span>
      {!examMode && (
        <>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="w-2.5 h-2.5 rounded-[3px] border border-[var(--jade)] bg-[var(--jade-soft)]"
            />
            Correct
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="w-2.5 h-2.5 rounded-[3px] border border-[var(--danger)] bg-[var(--danger-soft)]"
            />
            Incorrect
          </span>
        </>
      )}
    </div>
  );

  return (
    <div data-question-map="true" className={className}>
      {/* Compact trigger for mobile & tablet (< xl) */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Open question navigator. Question ${currentIndex + 1} of ${total}, ${answeredCount} answered.`}
        className="xl:hidden min-h-[44px] w-full sm:w-auto px-3.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-xs font-semibold text-[var(--ink)] inline-flex items-center justify-between sm:justify-start gap-2.5 cursor-pointer transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
      >
        <span className="inline-flex items-center gap-2">
          <LayoutGrid className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
          <span>Questions</span>
        </span>
        <span className="inline-flex items-center gap-2 font-mono tabular-nums text-[var(--ink-muted)]">
          <span className="text-[var(--ink)]">
            {currentIndex + 1} / {total}
          </span>
          <span className="text-xs font-normal">({answeredCount} done)</span>
        </span>
      </button>

      {/* Persistent 280px sticky rail for wide desktop (>= xl) */}
      <aside
        aria-label="Question navigator"
        className={`hidden xl:block xl:sticky ${stickyTopClass} rounded-[18px] bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3.5`}
      >
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--divider)]">
          <h2 className="text-xs font-semibold text-[var(--ink)]">Questions</h2>
          <span className="text-xs font-mono font-semibold tabular-nums text-[var(--ink-muted)]">
            {answeredCount} / {total}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1.5" role="navigation" aria-label="Jump to question">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.index)}
              aria-current={item.index === currentIndex ? 'step' : undefined}
              aria-label={`Question ${item.index + 1}, ${statusLabel(item)}`}
              className={buttonClass(item)}
            >
              <span>{item.index + 1}</span>
              {renderBadge(item)}
            </button>
          ))}
        </div>

        <div className="pt-2.5 border-t border-[var(--divider)]">{renderLegend()}</div>
      </aside>

      {/* Mobile / tablet Sheet */}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        titleId="exam-question-map-title"
        backdropLabel="Close question navigator"
        variant="bottom-sheet"
        header={
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--divider)]">
            <h2
              id="exam-question-map-title"
              className="text-sm font-semibold text-[var(--ink)] tabular-nums"
            >
              Questions · {answeredCount} / {total} answered
            </h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close question navigator"
              className="min-w-[44px] min-h-[44px] -mr-2 rounded-[10px] inline-flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        }
      >
        <div className="space-y-4 p-4 pb-[calc(1rem+var(--safe-bottom))]">
          {renderLegend()}
          <div
            className="grid grid-cols-5 sm:grid-cols-6 gap-2"
            role="navigation"
            aria-label="Question navigator"
          >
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
                <span>{item.index + 1}</span>
                {renderBadge(item)}
              </button>
            ))}
          </div>
        </div>
      </Sheet>
    </div>
  );
}
