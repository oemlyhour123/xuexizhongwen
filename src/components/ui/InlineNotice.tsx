import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { ReactNode } from 'react';

export type InlineNoticeTone = 'info' | 'success' | 'warning' | 'danger';

export interface InlineNoticeProps {
  tone?: InlineNoticeTone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  role?: 'status' | 'alert';
  className?: string;
}

const TONE_STYLES: Record<
  InlineNoticeTone,
  {
    wrapper: string;
    rule: string;
    text: string;
    icon: typeof Info;
  }
> = {
  info: {
    wrapper: 'bg-[var(--accent-soft)]/60',
    rule: 'border-[var(--accent-fill)]',
    text: 'text-[var(--accent-text)]',
    icon: Info,
  },
  success: {
    wrapper: 'bg-[var(--jade-soft)]/70',
    rule: 'border-[var(--jade-fill)]',
    text: 'text-[var(--jade-text)]',
    icon: CheckCircle2,
  },
  warning: {
    wrapper: 'bg-[var(--amber-soft)]/80',
    rule: 'border-[var(--amber-fill)]',
    text: 'text-[var(--amber-text)]',
    icon: AlertTriangle,
  },
  danger: {
    wrapper: 'bg-[var(--danger-soft)]/80',
    rule: 'border-[var(--danger-fill)]',
    text: 'text-[var(--danger-text)]',
    icon: AlertCircle,
  },
};

export function InlineNotice({
  tone = 'info',
  title,
  children,
  action,
  role,
  className = '',
}: InlineNoticeProps) {
  const style = TONE_STYLES[tone];
  const Icon = style.icon;
  const resolvedRole = role ?? (tone === 'danger' ? 'alert' : 'status');

  return (
    <div
      role={resolvedRole}
      aria-live={resolvedRole === 'alert' ? 'assertive' : 'polite'}
      className={`border-l-[3px] rounded-r-[10px] px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${style.wrapper} ${style.rule} ${className}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${style.text}`} aria-hidden="true" />
        <div className="min-w-0 text-[0.8125rem] leading-relaxed text-[var(--ink)]">
          {title && <div className={`font-semibold mb-0.5 ${style.text}`}>{title}</div>}
          <div className="text-[var(--ink-secondary-text)] break-words">{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0 flex items-center gap-2 pl-6 sm:pl-0">{action}</div>}
    </div>
  );
}
