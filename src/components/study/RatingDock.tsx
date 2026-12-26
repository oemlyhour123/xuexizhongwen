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
  buttonClass: string;
  badgeClass: string;
}> = [
  {
    grade: Rating.Again,
    keyHint: '1',
    label: 'Again',
    buttonClass:
      'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger-text)] hover:border-[var(--danger)]/75 hover:bg-[var(--danger-soft)]/80',
    badgeClass:
      'bg-[var(--surface)]/90 text-[var(--danger-text)] border border-[var(--danger)]/30',
  },
  {
    grade: Rating.Hard,
    keyHint: '2',
    label: 'Hard',
    buttonClass:
      'border-[var(--amber)]/40 bg-[var(--amber-soft)] text-[var(--amber-text)] hover:border-[var(--amber)]/75 hover:bg-[var(--amber-soft)]/80',
    badgeClass:
      'bg-[var(--surface)]/90 text-[var(--amber-text)] border border-[var(--amber)]/30',
  },
  {
    grade: Rating.Good,
    keyHint: '3',
    label: 'Good',
    buttonClass:
      'border-[var(--accent-fill)] bg-[var(--accent-fill)] text-[var(--ink-on-fill)] hover:bg-[var(--accent-hover)] active:bg-[var(--accent-pressed)]',
    badgeClass:
      'bg-white/20 text-[var(--ink-on-fill)] border border-white/25',
  },
  {
    grade: Rating.Easy,
    keyHint: '4',
    label: 'Easy',
    buttonClass:
      'border-[var(--jade)]/40 bg-[var(--jade-soft)] text-[var(--jade-text)] hover:border-[var(--jade)]/75 hover:bg-[var(--jade-soft)]/80',
    badgeClass:
      'bg-[var(--surface)]/90 text-[var(--jade-text)] border border-[var(--jade)]/30',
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
              className={`min-h-[52px] px-3 py-2 rounded-[12px] border flex flex-col items-center justify-center gap-0.5 text-center cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed transition-[background-color,border-color,color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--focus-ring)] ${option.buttonClass}`}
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
                  className="hidden fine-pointer:inline font-mono text-xs opacity-75"
                  aria-hidden="true"
                >
                  [{option.keyHint}]
                </span>
                <span>{option.label}</span>
              </span>
              <span className="text-xs font-mono tabular-nums leading-tight opacity-90">
                {interval}
              </span>
            </button>
          );
        })}
      </div>
    </ActionDock>
  );
}
