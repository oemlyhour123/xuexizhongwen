import type { ReactNode } from 'react';
import { BOOK5_UNITS, getUnitForLesson } from '../data/curriculum.ts';

interface LessonPickerProps {
  selectedLessonId: string;
  onSelectLesson: (lessonId: string) => void;
  rightSlot?: ReactNode;
  showUnitSubtitle?: boolean;
  compact?: boolean;
}

export function LessonPicker({
  selectedLessonId,
  onSelectLesson,
  rightSlot,
  showUnitSubtitle = false,
  compact = false,
}: LessonPickerProps) {
  const activeUnit = getUnitForLesson(selectedLessonId);

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {/* Row 1: Editorial Unit Tab Bar with bottom cinnabar underline */}
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[var(--border)]">
        <div
          role="tablist"
          aria-label="Curriculum units"
          className="flex flex-wrap items-center gap-1 -mb-px"
        >
          {BOOK5_UNITS.map((unit) => {
            const active = unit.number === activeUnit.number;
            return (
              <button
                key={unit.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (!active) {
                    onSelectLesson(unit.lessons[0].id);
                  }
                }}
                className={`min-h-[44px] inline-flex items-center px-3 py-2 text-xs border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[var(--seal-fill)] text-[var(--seal-text)] font-semibold'
                    : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border)] font-medium'
                }`}
              >
                {unit.titleZh}
              </button>
            );
          })}
        </div>
        {rightSlot && <div className="flex flex-wrap items-center gap-2 pb-1.5">{rightSlot}</div>}
      </div>

      {showUnitSubtitle && (
        <div className="text-xs text-[var(--ink-muted)]">
          <span className="font-medium text-[var(--ink)]">{activeUnit.title}:</span>{' '}
          {activeUnit.subtitle}
        </div>
      )}

      {/* Row 2: Editorial chapter selector strip */}
      <div className="flex flex-wrap gap-2">
        {activeUnit.lessons.map((l) => {
          const active = l.id === selectedLessonId;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => onSelectLesson(l.id)}
              aria-pressed={active}
              className={`min-h-[44px] inline-flex items-center rounded-xl border transition-colors ${
                compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
              } ${
                active
                  ? 'bg-[var(--seal-soft)] text-[var(--ink)] border-[var(--seal)] font-semibold shadow-[var(--shadow-subtle)]'
                  : 'bg-[var(--surface)] text-[var(--ink-muted)] border-[var(--border)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <span
                className={`font-songti text-sm ${
                  active ? 'text-[var(--seal-text)] font-bold' : 'text-[var(--ink)] font-semibold'
                }`}
              >
                第{l.number}课
              </span>
              <span className="mx-1.5 opacity-45" aria-hidden="true">
                ·
              </span>
              <span className={`font-songti text-sm ${active ? 'text-[var(--ink)]' : ''}`}>
                {l.title}
              </span>
              {showUnitSubtitle && !compact && (
                <span className="ml-1.5 font-normal text-[var(--ink-muted)]">
                  ({l.titleEn})
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
