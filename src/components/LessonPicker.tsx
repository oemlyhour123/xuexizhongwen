import type { ReactNode } from 'react';
import { BOOK5_UNITS, getUnitForLesson } from '../data/curriculum.ts';

interface LessonPickerProps {
  selectedLessonId: string;
  onSelectLesson: (lessonId: string) => void;
  rightSlot?: ReactNode;
  showUnitSubtitle?: boolean;
}

export function LessonPicker({
  selectedLessonId,
  onSelectLesson,
  rightSlot,
  showUnitSubtitle = false,
}: LessonPickerProps) {
  const activeUnit = getUnitForLesson(selectedLessonId);

  return (
    <div className="space-y-2.5">
      {/* Row 1: Unit 1–4 tabs + optional right controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {BOOK5_UNITS.map((unit) => {
            const active = unit.number === activeUnit.number;
            return (
              <button
                key={unit.id}
                type="button"
                onClick={() => {
                  if (!active) {
                    onSelectLesson(unit.lessons[0].id);
                  }
                }}
                className={`min-h-[44px] inline-flex items-center px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                    : 'bg-[var(--surface)] text-[var(--ink-muted)] border-[var(--border)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                {unit.titleZh}
              </button>
            );
          })}
        </div>
        {rightSlot && <div className="flex flex-wrap items-center gap-2">{rightSlot}</div>}
      </div>

      {showUnitSubtitle && (
        <div className="text-xs text-[var(--ink-muted)]">
          {activeUnit.title}: {activeUnit.subtitle}
        </div>
      )}

      {/* Row 2: 3 lessons in the active unit */}
      <div className="flex flex-wrap gap-2">
        {activeUnit.lessons.map((l) => {
          const active = l.id === selectedLessonId;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => onSelectLesson(l.id)}
              className={`min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                active
                  ? 'bg-[var(--seal-fill)] text-white border-[var(--seal-fill)]'
                  : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <span>
                L{l.number} · {l.title}
              </span>
              {showUnitSubtitle && (
                <span
                  className={`ml-1.5 font-normal ${
                    active ? 'text-white/85' : 'text-[var(--ink-muted)]'
                  }`}
                >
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
