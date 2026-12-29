import { formatIntervalShort, Grades, Rating, type Grade } from '../../lib/fsrs.ts';
import type { previewSchedules } from '../../lib/fsrs.ts';
import { ActionDock } from '../ui/index.ts';

type SchedulePreview = ReturnType<typeof previewSchedules>;

export interface RatingDockProps {
  schedulePreview: SchedulePreview;
  now: Date;
  isGrading: boolean;
  suggestedRating?: 1 | 2 | 3 | 4;
  maxWidthClass?: string;
  onGrade: (grade: Grade) => void;
}

const RATING_OPTIONS: Array<{
  grade: Grade;
  keyHint: string;
  label: string;
  baseClass: string;
  suggestedClass: string;
  badgeClass: string;
}> = [
  {
    grade: Rating.Again,
    keyHint: '1',
    label: 'Again',
    baseClass:
      'border-[var(--border)] bg-[var(--surface)] text-[var(--danger-text)] hover:border-[var(--danger)] hover:bg-[var(--surface-muted)]',
    suggestedClass: 'border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger-text)]',
    badgeClass:
      'bg-[var(--surface)] text-[var(--danger-text)] border border-[var(--danger)]',
  },
  {
    grade: Rating.Hard,
    keyHint: '2',
    label: 'Hard',
    baseClass:
      'border-[var(--border)] bg-[var(--surface)] text-[var(--amber-text)] hover:border-[var(--amber)] hover:bg-[var(--surface-muted)]',
    suggestedClass: 'border-[var(--amber)] bg-[var(--amber-soft)] text-[var(--amber-text)]',
    badgeClass:
      'bg-[var(--surface)] text-[var(--amber-text)] border border-[var(--amber)]',
  },
  {
    grade: Rating.Good,
    keyHint: '3',
    label: 'Good',
    baseClass:
      'border-[var(--border)] bg-[var(--surface)] text-[var(--accent-text)] hover:border-[var(--accent)] hover:bg-[var(--surface-muted)]',
    suggestedClass: 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]',
    badgeClass:
      'bg-[var(--surface)] text-[var(--accent-text)] border border-[var(--accent)]',
  },
  {
    grade: Rating.Easy,
    keyHint: '4',
    label: 'Easy',
    baseClass:
      'border-[var(--border)] bg-[var(--surface)] text-[var(--jade-text)] hover:border-[var(--jade)] hover:bg-[var(--surface-muted)]',
    suggestedClass: 'border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade-text)]',
    badgeClass:
      'bg-[var(--surface)] text-[var(--jade-text)] border border-[var(--jade)]',
  },
];

/**
 * Floating/sticky FSRS rating dock displaying exact computed next intervals.
 * Renders a 2×2 grid on phones and a 4-column row on tablet & desktop inside
 * the shared measured `ActionDock`.
 */
export function RatingDock({
  schedulePreview,
  now,
  isGrading,
  suggestedRating,
  maxWidthClass = 'max-w-[672px] xl:max-w-[1080px]',
  onGrade,
}: RatingDockProps) {
  return (
    <ActionDock
      ariaLabel="Rate recall quality"
      position="sticky"
      maxWidthClass={maxWidthClass}
      className="bar-slide-up"
    >
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {RATING_OPTIONS.map((option) => {
          const previewItem = schedulePreview[option.grade as (typeof Grades)[number]];
          const interval = previewItem
            ? formatIntervalShort(previewItem.card.due, now)
            : '—';
          const isSuggested = suggestedRating === option.grade;

          return (
            <button
              key={option.grade}
              type="button"
              disabled={isGrading}
              aria-busy={isGrading || undefined}
              onClick={() => onGrade(option.grade)}
              className={`min-h-[52px] px-3 py-2 rounded-[12px] border flex flex-col items-center justify-center gap-0.5 text-center cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--focus-ring)] ${isSuggested ? option.suggestedClass : option.baseClass}`}
            >
              {isSuggested && (
                <span
                  className={`mb-0.5 px-1.5 py-[1px] rounded-full text-[0.6875rem] font-semibold leading-tight ${option.badgeClass}`}
                >
                  Suggested
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-sm font-semibold leading-tight">
                <span
                  className="hidden fine-pointer:inline font-mono text-xs"
                  aria-hidden="true"
                >
                  [{option.keyHint}]
                </span>
                <span>{option.label}</span>
              </span>
              <span className="text-xs font-mono tabular-nums leading-tight">
                {interval}
              </span>
            </button>
          );
        })}
      </div>
    </ActionDock>
  );
}
