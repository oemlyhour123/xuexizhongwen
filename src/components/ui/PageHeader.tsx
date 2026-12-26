import type { ReactNode } from 'react';

export interface PageHeaderProps {
  title: string;
  eyebrow?: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  eyebrow,
  description,
  meta,
  action,
  className = '',
}: PageHeaderProps) {
  return (
    <header
      className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-4 border-b border-[var(--divider)] ${className}`}
    >
      <div className="min-w-0 space-y-1.5">
        {eyebrow && (
          <div className="text-xs font-medium text-[var(--ink-muted)]">{eyebrow}</div>
        )}
        <h1 className="text-[var(--type-page)] font-semibold leading-[var(--leading-heading)] text-[var(--ink)]">
          {title}
        </h1>
        {description && (
          <p className="text-sm sm:text-base text-[var(--ink-secondary-text)] leading-[var(--leading-body)] max-w-2xl">
            {description}
          </p>
        )}
        {meta && (
          <div className="text-[0.8125rem] text-[var(--ink-muted)] pt-0.5">{meta}</div>
        )}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>}
    </header>
  );
}
