import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { ALL_LESSONS, BOOK5_UNITS, getUnitForLesson } from '../data/curriculum.ts';
import { handleRovingTabKeyDown } from './AccessibleTabs.tsx';
import { IconButton } from './ui/index.ts';

interface LessonPickerProps {
  selectedLessonId: string;
  onSelectLesson: (lessonId: string) => void;
  rightSlot?: ReactNode;
  showUnitSubtitle?: boolean;
  compact?: boolean;
  /**
   * `tabs` (default): editorial unit tab bar + chapter pill row on md+.
   * `bar`: single-row workspace bar (Prev · lesson dropdown · Next) on md+
   * to reclaim vertical reading/writing height while keeping the mobile
   * Prev/Select/Next row unchanged.
   */
  layout?: 'tabs' | 'bar';
}

export function LessonPicker({
  selectedLessonId,
  onSelectLesson,
  rightSlot,
  showUnitSubtitle = false,
  compact = false,
  layout = 'tabs',
}: LessonPickerProps) {
  const activeUnit = getUnitForLesson(selectedLessonId);
  const currentIndex = ALL_LESSONS.findIndex((l) => l.id === selectedLessonId);
  const safeIndex = currentIndex >= 0 ? currentIndex : 0;
  const activeLesson = ALL_LESSONS[safeIndex] ?? ALL_LESSONS[0];
  const activeLessonBtnRef = useRef<HTMLButtonElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [barOpen, setBarOpen] = useState(false);

  useEffect(() => {
    activeLessonBtnRef.current?.scrollIntoView({
      inline: 'nearest',
      block: 'nearest',
      behavior: 'auto',
    });
  }, [selectedLessonId]);

  // Close the desktop bar dropdown when switching layouts/lessons.
  useEffect(() => {
    setBarOpen(false);
  }, [selectedLessonId, layout]);

  // Dismiss the bar dropdown on outside pointerdown or Escape.
  useEffect(() => {
    if (!barOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && barRef.current?.contains(target)) return;
      setBarOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      setBarOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [barOpen]);

  // Move focus into the menu on open (WAI-ARIA listbox button pattern).
  useEffect(() => {
    if (!barOpen) return;
    const selectedOption = menuRef.current?.querySelector<HTMLElement>(
      '[role="option"][aria-selected="true"]'
    );
    const firstOption = menuRef.current?.querySelector<HTMLElement>('[role="option"]');
    const option = selectedOption ?? firstOption;
    option?.focus({ preventScroll: true });
    option?.scrollIntoView({ block: 'nearest' });
  }, [barOpen]);

  const goToOffset = (offset: number) => {
    const total = ALL_LESSONS.length;
    if (total === 0) return;
    const next = ALL_LESSONS[(safeIndex + offset + total) % total];
    if (next) onSelectLesson(next.id);
  };

  const unitIds = BOOK5_UNITS.map((u) => u.id);

  const handleBarMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const options = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []
    );
    if (options.length === 0) return;
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const index = activeEl ? options.indexOf(activeEl) : -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = index < 0 ? (step > 0 ? 0 : options.length - 1) : (index + step + options.length) % options.length;
      options[nextIdx]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      options[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      options[options.length - 1]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setBarOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    } else if (event.key === 'Tab') {
      triggerRef.current?.focus({ preventScroll: true });
      setBarOpen(false);
    }
  };

  const renderBarDesktop = () => (
    <div
      ref={barRef}
      className="hidden md:flex min-h-[var(--workspace-bar-h)] items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] px-2"
    >
      <IconButton label="Previous lesson" variant="secondary" onClick={() => goToOffset(-1)}>
        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
      </IconButton>

      <div className="relative min-w-0 flex-1 md:max-w-[19rem]">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={barOpen}
          aria-label={`Select lesson (current: 第${activeLesson.number}课 ${activeLesson.title})`}
          onClick={() => setBarOpen((open) => !open)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setBarOpen(true);
            }
          }}
          className="w-full min-h-[44px] inline-flex items-center justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 text-left hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]/50 transition-[background-color,border-color,color] duration-[var(--dur-fast)] cursor-pointer"
        >
          <span className="inline-flex min-w-0 items-baseline gap-2">
            <span className="font-mono tabular-nums text-xs font-semibold text-[var(--accent-text)]">
              {String(activeLesson.number).padStart(2, '0')}
            </span>
            <span
              lang="zh-Hans"
              className="truncate font-songti text-[0.9375rem] font-semibold text-[var(--ink)]"
            >
              {activeLesson.title}
            </span>
            <span
              lang="en"
              className="hidden truncate text-xs font-normal text-[var(--ink-muted)] lg:inline"
            >
              {activeLesson.titleEn}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`w-4 h-4 shrink-0 text-[var(--ink-muted)] transition-[transform] duration-150 ${
              barOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {barOpen && (
          <div
            ref={menuRef}
            role="listbox"
            aria-label="Lessons"
            onKeyDown={handleBarMenuKeyDown}
            className="absolute left-0 top-[calc(100%+0.375rem)] z-[var(--z-popover)] w-[min(22rem,calc(100vw-2rem))] max-h-[min(70dvh,420px)] overflow-y-auto overscroll-contain rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-popover)]"
          >
            {BOOK5_UNITS.map((unit) => (
              <div key={unit.id} role="group" aria-label={unit.titleZh} className="pb-1 last:pb-0">
                <div className="px-2.5 pb-1 pt-2 text-xs font-semibold text-[var(--ink-muted)]">
                  {unit.titleZh}
                </div>
                {unit.lessons.map((l) => {
                  const active = l.id === selectedLessonId;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={active}
                      onClick={() => {
                        onSelectLesson(l.id);
                        setBarOpen(false);
                        triggerRef.current?.focus({ preventScroll: true });
                      }}
                      className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-[10px] border px-2.5 py-1.5 text-left transition-[background-color,border-color,color] duration-[var(--dur-fast)] cursor-pointer ${
                        active
                          ? 'border-[var(--accent)]/30 bg-[var(--surface-selected)] text-[var(--ink)]'
                          : 'border-transparent text-[var(--ink-secondary-text)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <span
                        className={`font-mono tabular-nums text-xs ${
                          active
                            ? 'font-semibold text-[var(--accent-text)]'
                            : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {String(l.number).padStart(2, '0')}
                      </span>
                      <span
                        lang="zh-Hans"
                        className={`min-w-0 flex-1 truncate font-songti text-[0.9375rem] ${
                          active ? 'font-semibold' : 'font-normal'
                        }`}
                      >
                        {l.title}
                      </span>
                      <span className="hidden truncate text-xs font-normal text-[var(--ink-muted)] sm:inline">
                        {l.titleEn}
                      </span>
                      {active && (
                        <Check
                          aria-hidden="true"
                          className="w-4 h-4 shrink-0 text-[var(--accent-text)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>

      <IconButton label="Next lesson" variant="secondary" onClick={() => goToOffset(1)}>
        <ChevronRight className="w-4 h-4" aria-hidden="true" />
      </IconButton>

      {rightSlot && (
        <div className="ml-auto flex shrink-0 items-center gap-2">{rightSlot}</div>
      )}
    </div>
  );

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

      {layout === 'bar' ? (
        renderBarDesktop()
      ) : (
        <>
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
        </>
      )}

      {layout === 'bar' && showUnitSubtitle && (
        <div className="hidden md:block text-[0.8125rem] text-[var(--ink-muted)]">
          <span className="font-medium text-[var(--ink)]">{activeUnit.title}:</span>{' '}
          {activeUnit.subtitle}
        </div>
      )}
    </div>
  );
}
