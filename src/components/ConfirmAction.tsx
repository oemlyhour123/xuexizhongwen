import type { ReactNode } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Sheet } from './Sheet.tsx';
import { Button } from './ui/Button.tsx';

export interface ConfirmActionProps {
  open: boolean;
  title: string;
  description: string;
  details?: ReactNode;
  confirmLabel?: string;
  /** Label for the non-destructive dismissal button. */
  cancelLabel?: string;
  /** Optional explicit secondary/alternative action (separate from generic modal dismissal). */
  alternateLabel?: string;
  alternateTone?: 'secondary' | 'danger' | 'quiet';
  /** Optional extra escape button (e.g., Sign out & keep local data). */
  dismissLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  /** When false, Escape/backdrop/close icon cannot dismiss the prompt. */
  dismissible?: boolean;
  onConfirm: () => void;
  /** Separate alternative action handler — never invoked by generic dismissal. */
  onAlternateAction?: () => void;
  /** Generic modal dismissal handler (Escape, backdrop click, X button). */
  onDismiss?: () => void;
  /** Backward-compatible alias for `onDismiss` when `onDismiss` is omitted. */
  onCancel?: () => void;
}

export function ConfirmAction({
  open,
  title,
  description,
  details,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  alternateLabel,
  alternateTone = 'secondary',
  dismissLabel,
  tone = 'primary',
  busy = false,
  dismissible = true,
  onConfirm,
  onAlternateAction,
  onDismiss,
  onCancel,
}: ConfirmActionProps) {
  const titleId = `confirm-action-title-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const handleDismiss = onDismiss ?? onCancel ?? (() => {});
  const canDismiss = dismissible && !busy;

  return (
    <Sheet
      open={open}
      onClose={canDismiss ? handleDismiss : () => {}}
      dismissible={canDismiss}
      titleId={titleId}
      backdropLabel={cancelLabel}
      variant="responsive-modal"
      zIndexClass="z-[var(--z-confirm)]"
      header={
        <div className="pl-[calc(1.25rem+var(--safe-left))] pr-[calc(1.25rem+var(--safe-right))] sm:px-6 pt-2 pb-3.5 flex items-start justify-between gap-3 border-b border-[var(--divider)]">
          <div className="flex items-start gap-3 min-w-0">
            {tone === 'danger' && (
              <span
                className="mt-0.5 text-[var(--danger-text)] inline-flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <AlertTriangle className="w-5 h-5" />
              </span>
            )}
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-base sm:text-[1.0625rem] font-semibold text-[var(--ink)] leading-snug"
              >
                {title}
              </h2>
            </div>
          </div>
          {dismissible && (
            <button
              type="button"
              disabled={busy}
              onClick={handleDismiss}
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] shrink-0 disabled:text-[var(--ink-muted)] cursor-pointer"
              aria-label={cancelLabel}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-4 text-sm pt-4 pb-[calc(1.25rem+var(--safe-bottom))] sm:pb-6 pl-[calc(1.25rem+var(--safe-left))] pr-[calc(1.25rem+var(--safe-right))] sm:px-6">
        <p className="text-sm text-[var(--ink-secondary-text)] leading-[var(--leading-body)]">
          {description}
        </p>
        {details && (
          <div className="rounded-[12px] bg-[var(--surface-muted)]/60 border border-[var(--divider)] p-3.5 text-[0.8125rem] space-y-1.5 text-[var(--ink)]">
            {details}
          </div>
        )}
        <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-2 pt-2">
          {dismissible && !alternateLabel && (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={handleDismiss}
            >
              {cancelLabel}
            </Button>
          )}
          {dismissLabel && (
            <Button
              variant="quiet"
              size="sm"
              disabled={busy}
              onClick={handleDismiss}
              className="sm:mr-auto"
            >
              {dismissLabel}
            </Button>
          )}
          {alternateLabel && onAlternateAction && (
            <Button
              variant={alternateTone === 'danger' ? 'danger' : alternateTone === 'quiet' ? 'quiet' : 'secondary'}
              size="sm"
              disabled={busy}
              onClick={onAlternateAction}
            >
              {alternateLabel}
            </Button>
          )}
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            size="sm"
            busy={busy}
            busyLabel="Working…"
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
