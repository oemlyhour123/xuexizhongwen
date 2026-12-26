import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';

export interface DisclosureRowProps {
  title: ReactNode;
  subtitle?: ReactNode;
  badge?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  id?: string;
  className?: string;
  children: ReactNode;
}

export function DisclosureRow({
  title,
  subtitle,
  badge,
  defaultOpen = false,
  open: controlledOpen,
  onToggle,
  id,
  className = '',
  children,
}: DisclosureRowProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const handleClick = () => {
    const next = !isOpen;
    if (!isControlled) setUncontrolledOpen(next);
    onToggle?.(next);
  };

  return (
    <div id={id} className={`border-b border-[var(--divider)] ${className}`}>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={handleClick}
        className="w-full min-h-[48px] py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[var(--surface-muted)]/40 transition-colors duration-[var(--dur-fast)] px-1 rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)]"
      >
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-[var(--ink)] flex items-center gap-2">
            <span className="min-w-0">{title}</span>
            {badge && <span className="shrink-0">{badge}</span>}
          </div>
          {subtitle && (
            <div className="text-xs text-[var(--ink-muted)] mt-0.5 leading-snug">{subtitle}</div>
          )}
        </div>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)] motion-reduce:transition-none ${
            isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>
      {isOpen && <div className="pb-4 pt-1 px-1 panel-reveal">{children}</div>}
    </div>
  );
}
