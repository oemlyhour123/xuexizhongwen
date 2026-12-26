import { useEffect, useRef, type ReactNode } from 'react';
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
  const activeLessonBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeLessonBtnRef.current?.scrollIntoView({
      inline: 'nearest',
      block: 'nearest',
      behavior: 'auto',
    });
  }, [selectedLessonId]);

  const goToOffset = (offset: number) => {
    const total = ALL_LESSONS.length;
    if (total === 0) return;
    const next = ALL_LESSONS[(safeIndex + offset + total) % total];
    if (next) onSelectLesson(next.id);
  };

  const unitIds = BOOK5_UNITS.map((u) => u.id);

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      {/* Mobile (<md): compact single-row Prev / Select / Next lesson bar */}
      <div className="md:hidden space-y-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => goToOffset(-1)}
            aria-label="Previous lesson"
            className="min-w-[44px] min-h-[44px] shrink-0 inline-flex items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <select
            aria-label="Select lesson"
            value={selectedLessonId}
            onChange={(e) => onSelectLesson(e.target.value)}
            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-base font-medium text-[var(--ink)]"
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
            className="min-w-[44px] min-h-[44px] shrink-0 inline-flex items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        {rightSlot && <div className="flex flex-wrap items-center gap-2">{rightSlot}</div>}
      </div>

      {/* md+: Editorial Unit Tab Bar with bottom indigo underline */}
      <div className="hidden md:flex md:flex-nowrap items-end justify-between gap-3 border-b border-[var(--divider)]">
        <div
          role="tablist"
          aria-label="Curriculum units"
          className="flex flex-nowrap overflow-x-auto scrollbar-none items-center gap-1 -mb-px min-w-0"
        >
          {BOOK5_UNITS.map((unit) => {
            const active = unit.number === activeUnit.number;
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
                className={`min-h-[44px] shrink-0 inline-flex items-center px-3 py-2 text-sm border-b-2 transition-[border-color,color] duration-[180ms] ease-[var(--ease-out)] whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[var(--accent-fill)] text-[var(--accent-text)] font-semibold'
                    : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium'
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
        <div className="text-[0.8125rem] text-[var(--ink-muted)]">
          <span className="font-medium text-[var(--ink)]">{activeUnit.title}:</span>{' '}
          {activeUnit.subtitle}
        </div>
      )}

      {/* md+ Row 2: Flat editorial chapter list */}
      <div className="hidden md:flex flex-nowrap overflow-x-auto scrollbar-none gap-1.5 pb-0.5">
        {activeUnit.lessons.map((l) => {
          const active = l.id === selectedLessonId;
          const numStr = String(l.number).padStart(2, '0');
          return (
            <button
              key={l.id}
              ref={active ? activeLessonBtnRef : undefined}
              type="button"
              onClick={() => onSelectLesson(l.id)}
              aria-pressed={active}
              className={`min-h-[44px] shrink-0 whitespace-nowrap inline-flex items-center gap-2 rounded-[10px] transition-[background-color,color,border-color] duration-[var(--dur-fast)] cursor-pointer border ${
                compact ? 'px-3 py-1.5 text-sm' : 'px-3.5 py-2 text-sm'
              } ${
                active
                  ? 'bg-[var(--surface-selected)] text-[var(--ink)] border-[var(--accent)]/30 font-semibold'
                  : 'bg-transparent text-[var(--ink-secondary-text)] border-transparent hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] font-normal'
              }`}
            >
              <span
                className={`font-mono tabular-nums text-xs ${
                  active ? 'text-[var(--accent-text)] font-semibold' : 'text-[var(--ink-muted)]'
                }`}
              >
                {numStr}
              </span>
              <span lang="zh-Hans" className="font-songti text-[0.9375rem]">
                {l.title}
              </span>
              {showUnitSubtitle && !compact && (
                <span className="text-xs font-normal text-[var(--ink-muted)]">
                  {l.titleEn}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
