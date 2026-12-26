import type { ReactNode } from 'react';

export interface SectionHeaderProps {
  title: ReactNode;
  count?: number | string;
  description?: ReactNode;
  action?: ReactNode;
  headingAs?: 'h2' | 'h3' | 'h4';
  id?: string;
  className?: string;
}

export function SectionHeader({
  title,
  count,
  description,
  action,
  headingAs = 'h2',
  id,
  className = '',
}: SectionHeaderProps) {
  const HeadingTag = headingAs;

  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 ${className}`}>
      <div className="min-w-0 space-y-0.5">
        <div className="flex items-baseline gap-2.5">
          <HeadingTag
            id={id}
            className="text-[var(--type-section)] font-semibold leading-[var(--leading-heading)] text-[var(--ink)]"
          >
            {title}
          </HeadingTag>
          {count !== undefined && (
            <span className="text-[0.8125rem] font-mono tabular-nums text-[var(--ink-muted)]">
              {count}
            </span>
          )}
        </div>
        {description && (
          <p className="text-sm text-[var(--ink-muted)] leading-[var(--leading-ui)]">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
    </div>
  );
}
