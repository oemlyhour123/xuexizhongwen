import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ALL_LESSONS, BOOK5_UNITS, getUnitForLesson } from '../data/curriculum.ts';
import { handleRovingTabKeyDown } from './AccessibleTabs.tsx';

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
  const currentIndex = ALL_LESSONS.findIndex((l) => l.id === selectedLessonId);
  const safeIndex = currentIndex >= 0 ? currentIndex : 0;

  const goToOffset = (offset: number) => {
    const total = ALL_LESSONS.length;
    if (total === 0) return;
    const next = ALL_LESSONS[(safeIndex + offset + total) % total];
    if (next) onSelectLesson(next.id);
  };

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {/* Mobile (<md): compact single-row Prev / Select / Next lesson bar */}
      <div className="md:hidden space-y-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => goToOffset(-1)}
            aria-label="Previous lesson"
            className="min-w-[44px] min-h-[44px] shrink-0 inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <select
            aria-label="Select lesson"
            value={selectedLessonId}
            onChange={(e) => onSelectLesson(e.target.value)}
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-base font-medium text-[var(--ink)]"
          >
            {BOOK5_UNITS.map((unit) => (
              <optgroup key={unit.id} label={unit.titleZh}>
                {unit.lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    第{l.number}课 · {l.title} ({l.titleEn})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button
            type="button"
            onClick={() => goToOffset(1)}
            aria-label="Next lesson"
            className="min-w-[44px] min-h-[44px] shrink-0 inline-flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        {rightSlot && <div className="flex flex-wrap items-center gap-2">{rightSlot}</div>}
      </div>

      {/* md+: Editorial Unit Tab Bar with bottom cinnabar underline (single-row, scrollable) */}
      <div className="hidden md:flex md:flex-nowrap items-end justify-between gap-2 border-b border-[var(--border)]">
        <div
          role="tablist"
          aria-label="Curriculum units"
          className="flex flex-nowrap overflow-x-auto scrollbar-none items-center gap-1 -mb-px min-w-0"
        >
          {BOOK5_UNITS.map((unit) => {
            const active = unit.number === activeUnit.number;
            const unitIds = BOOK5_UNITS.map((u) => u.id);
            return (
              <button
                key={unit.id}
                type="button"
                role="tab"
                data-tab-id={unit.id}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) =>
                  handleRovingTabKeyDown(e, unitIds, activeUnit.id, (nextId) => {
                    const targetUnit = BOOK5_UNITS.find((u) => u.id === nextId);
                    if (targetUnit && targetUnit.number !== activeUnit.number) {
                      onSelectLesson(targetUnit.lessons[0].id);
                    }
                  })
                }
                onClick={() => {
                  if (!active) {
                    onSelectLesson(unit.lessons[0].id);
                  }
                }}
                lang="zh-Hans"
                className={`min-h-[44px] shrink-0 inline-flex items-center px-3 py-2 text-xs border-b-2 transition-colors whitespace-nowrap ${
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
        {rightSlot && (
          <div className="flex flex-wrap items-center gap-2 pb-1.5 shrink-0">{rightSlot}</div>
        )}
      </div>

      {showUnitSubtitle && (
        <div className="text-xs text-[var(--ink-muted)]">
          <span className="font-medium text-[var(--ink)]">{activeUnit.title}:</span>{' '}
          {activeUnit.subtitle}
        </div>
      )}

      {/* md+ Row 2: Editorial chapter selector strip (single-row, scrollable) */}
      <div className="hidden md:flex flex-nowrap overflow-x-auto scrollbar-none gap-2 pb-0.5">
        {activeUnit.lessons.map((l) => {
          const active = l.id === selectedLessonId;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => onSelectLesson(l.id)}
              aria-pressed={active}
              className={`min-h-[44px] shrink-0 whitespace-nowrap inline-flex items-center rounded-xl border transition-colors ${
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
