import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { ReactNode } from 'react';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export interface StatusLineProps {
  tone?: StatusTone;
  message: ReactNode;
  action?: ReactNode;
  role?: 'status' | 'alert';
  className?: string;
}

const TONE_META: Record<StatusTone, { colorClass: string; icon: typeof Info }> = {
  neutral: { colorClass: 'text-[var(--ink-muted)]', icon: Info },
  info: { colorClass: 'text-[var(--accent-text)]', icon: Info },
  success: { colorClass: 'text-[var(--jade-text)]', icon: CheckCircle2 },
  warning: { colorClass: 'text-[var(--amber-text)]', icon: AlertTriangle },
  danger: { colorClass: 'text-[var(--danger-text)]', icon: AlertCircle },
};

export function StatusLine({
  tone = 'neutral',
  message,
  action,
  role,
  className = '',
}: StatusLineProps) {
  const { colorClass, icon: Icon } = TONE_META[tone];
  const resolvedRole = role ?? (tone === 'danger' ? 'alert' : 'status');

  return (
    <div
      role={resolvedRole}
      aria-live={resolvedRole === 'alert' ? 'assertive' : 'polite'}
      className={`flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] leading-snug ${colorClass} ${className}`}
    >
      <span className="inline-flex items-start gap-2 min-w-0">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <span className="min-w-0 break-words">{message}</span>
      </span>
      {action && <span className="shrink-0">{action}</span>}
    </div>
  );
}
