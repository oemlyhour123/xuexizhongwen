import type { ReactNode } from 'react';
import { handleRovingTabKeyDown } from '../AccessibleTabs.tsx';

export interface SegmentedOption<T extends string> {
  id: T;
  label: ReactNode;
  disabled?: boolean;
  /** Optional accessible label when `label` contains mixed scripts or icons. */
  ariaLabel?: string;
  /** Optional associated tab panel ID (used when semantics === 'tabs'). */
  controlsId?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  /**
   * 'underline' for view/chapter tabs, 'pill' for compact grouped controls.
   */
  mode?: 'underline' | 'pill';
  /**
   * Use 'tabs' when switching panels; use 'radiogroup' for setting values.
   */
  semantics?: 'tabs' | 'radiogroup';
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  mode = 'pill',
  semantics = 'tabs',
  fullWidth = false,
  className = '',
}: SegmentedControlProps<T>) {
  const ids = options.filter((o) => !o.disabled).map((o) => o.id);

  const handleRadioKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentId: T) => {
    const idx = ids.indexOf(currentId);
    if (idx < 0 || ids.length === 0) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % ids.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + ids.length) % ids.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = ids.length - 1;
    }
    if (nextIdx < 0) return;
    e.preventDefault();
    const nextId = ids[nextIdx];
    onChange(nextId);
    const group = e.currentTarget.closest('[role="radiogroup"]');
    const target = group?.querySelector<HTMLElement>(`[data-radio-id="${nextId}"]`);
    target?.focus();
  };

  if (mode === 'underline') {
    return (
      <div
        role={semantics === 'tabs' ? 'tablist' : 'radiogroup'}
        aria-label={ariaLabel}
        className={`flex items-center gap-1 border-b border-[var(--divider)] overflow-x-auto scrollbar-none ${className}`}
      >
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={opt.disabled}
              role={semantics === 'tabs' ? 'tab' : 'radio'}
              data-tab-id={semantics === 'tabs' ? opt.id : undefined}
              data-radio-id={semantics === 'radiogroup' ? opt.id : undefined}
              aria-selected={semantics === 'tabs' ? active : undefined}
              aria-checked={semantics === 'radiogroup' ? active : undefined}
              aria-controls={semantics === 'tabs' ? opt.controlsId : undefined}
              aria-label={opt.ariaLabel}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(opt.id)}
              onKeyDown={(e) =>
                semantics === 'tabs'
                  ? handleRovingTabKeyDown(e, ids, value, (next) => onChange(next as T))
                  : handleRadioKeyDown(e, opt.id)
              }
              className={`min-h-[44px] px-3.5 py-2 -mb-px shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-2 text-sm border-b-2 cursor-pointer disabled:cursor-not-allowed transition-[border-color,color] duration-[180ms] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] ${
                fullWidth ? 'flex-1' : ''
              } ${
                active
                  ? 'border-[var(--accent)] text-[var(--accent-text)] font-semibold'
                  : 'border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] font-medium'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role={semantics === 'tabs' ? 'tablist' : 'radiogroup'}
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1 p-1 rounded-[12px] bg-[var(--surface-muted)] ${fullWidth ? 'w-full' : ''} ${className}`}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={opt.disabled}
            role={semantics === 'tabs' ? 'tab' : 'radio'}
            data-tab-id={semantics === 'tabs' ? opt.id : undefined}
            data-radio-id={semantics === 'radiogroup' ? opt.id : undefined}
            aria-selected={semantics === 'tabs' ? active : undefined}
            aria-checked={semantics === 'radiogroup' ? active : undefined}
            aria-controls={semantics === 'tabs' ? opt.controlsId : undefined}
            aria-label={opt.ariaLabel}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.id)}
            onKeyDown={(e) =>
              semantics === 'tabs'
                ? handleRovingTabKeyDown(e, ids, value, (next) => onChange(next as T))
                : handleRadioKeyDown(e, opt.id)
            }
            className={`min-h-[44px] px-3.5 py-2 rounded-[9px] shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-2 text-sm cursor-pointer disabled:cursor-not-allowed transition-[background-color,color,border-color] duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] ${
              fullWidth ? 'flex-1' : ''
            } ${
              active
                ? 'bg-[var(--surface-raised)] text-[var(--accent-text)] font-semibold border border-[var(--accent)] shadow-[var(--shadow-subtle)]'
                : 'text-[var(--ink-muted)] border border-transparent hover:text-[var(--ink)] font-medium'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
