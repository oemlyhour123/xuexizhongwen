import type { ReactNode } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Sheet } from './Sheet.tsx';

export interface ConfirmActionProps {
  open: boolean;
  title: string;
  description: string;
  details?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmAction({
  open,
  title,
  description,
  details,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmActionProps) {
  const titleId = `confirm-action-title-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return (
    <Sheet
      open={open}
      onClose={busy ? () => {} : onCancel}
      titleId={titleId}
      backdropLabel={cancelLabel}
      variant="responsive-modal"
      zIndexClass="z-[60]"
      header={
        <div className="pl-[calc(1.25rem+var(--safe-left))] pr-[calc(1.25rem+var(--safe-right))] sm:px-5 pt-1 pb-3 flex items-start justify-between gap-3 border-b border-[var(--border)]">
          <div className="flex items-start gap-2.5 min-w-0">
            {tone === 'danger' && (
              <span className="mt-0.5 w-7 h-7 rounded-lg bg-[var(--seal-soft)] text-[var(--seal-text)] inline-flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </span>
            )}
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold text-[var(--ink)]">
                {title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] shrink-0 disabled:opacity-40"
            aria-label={cancelLabel}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-sm pt-4 pb-[calc(1.25rem+var(--safe-bottom))] sm:pb-5 pl-[calc(1.25rem+var(--safe-left))] pr-[calc(1.25rem+var(--safe-right))] sm:px-5">
        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{description}</p>
        {details && (
          <div className="rounded-xl bg-[var(--bg)] border border-[var(--border)] p-3 text-xs space-y-1.5">
            {details}
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)] disabled:opacity-40"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-white disabled:opacity-50 ${
              tone === 'danger'
                ? 'bg-[var(--seal-fill)] hover:opacity-95'
                : 'bg-[var(--jade-fill)] hover:opacity-95'
            }`}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </Sheet>
  );
}
