import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  chineseMark?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  description,
  icon,
  chineseMark,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`py-10 px-6 text-center flex flex-col items-center justify-center gap-3 ${className}`}
    >
      {chineseMark ? (
        <div
          lang="zh-Hans"
          aria-hidden="true"
          className="font-songti text-4xl font-semibold text-[var(--ink-muted)]/70 leading-none select-none"
        >
          {chineseMark}
        </div>
      ) : (
        icon && (
          <div className="text-[var(--ink-muted)]" aria-hidden="true">
            {icon}
          </div>
        )
      )}
      <div className="space-y-1 max-w-md">
        <h3 className="text-base font-semibold text-[var(--ink)]">{title}</h3>
        {description && (
          <p className="text-sm text-[var(--ink-muted)] leading-[var(--leading-body)]">
            {description}
          </p>
        )}
      </div>
      {action && <div className="pt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
