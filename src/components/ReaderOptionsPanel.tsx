import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

export interface ReaderOptionsPanelProps {
  open: boolean;
  title: string;
  onClose: () => void;
  restoreFocusRef?: React.RefObject<HTMLElement | null>;
  children: ReactNode;
}

/**
 * Viewport-constrained, focus-managed dialog for Reader typography/display
 * options so small viewports never clip controls off-screen and keyboard focus
 * returns cleanly to the trigger button on close.
 */
export function ReaderOptionsPanel({
  open,
  title,
  onClose,
  restoreFocusRef,
  children,
}: ReaderOptionsPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const frame = window.requestAnimationFrame(() => {
      const firstFocusable = panelRef.current?.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (firstFocusable) {
        firstFocusable.focus();
      } else {
        panelRef.current?.focus();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      const returnTarget = restoreFocusRef?.current ?? previousFocusRef.current;
      if (returnTarget && typeof returnTarget.focus === 'function') {
        window.requestAnimationFrame(() => returnTarget.focus());
      }
    };
  }, [open, onClose, restoreFocusRef]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="presentation"
    >
      <div
        className="absolute inset-0 bg-[var(--ink)]/35 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="relative z-10 w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-raised)] p-5 space-y-4 outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <h2 className="text-sm font-semibold text-[var(--ink)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="min-w-[44px] min-h-[44px] -my-2 -mr-2 rounded-xl flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
