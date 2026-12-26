import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Sheet } from './Sheet.tsx';
import { IconButton } from './ui/index.ts';

export interface ReaderOptionsPanelProps {
  open: boolean;
  title: string;
  onClose: () => void;
  restoreFocusRef?: React.RefObject<HTMLElement | null>;
  children: ReactNode;
}

const SHELL_DESKTOP_QUERY = '(min-width: 768px) and (min-height: 560px)';

function useIsShellDesktop(): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(SHELL_DESKTOP_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia(SHELL_DESKTOP_QUERY);
    const update = () => setMatches(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  return matches;
}

/**
 * Consolidated Reader options surface:
 * - On desktop (`shell-desktop`), renders a viewport-safe anchored popover beneath the Aa trigger
 *   with Escape dismissal, outside click backdrop, and focus restoration.
 * - On mobile / compact heights, reuses `Sheet` (`bottom-sheet`) so there are never competing
 *   focus traps or scroll locks.
 */
export function ReaderOptionsPanel({
  open,
  title,
  onClose,
  restoreFocusRef,
  children,
}: ReaderOptionsPanelProps) {
  const isDesktop = useIsShellDesktop();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Desktop popover focus management, Escape handling & focus restoration.
  // (Mobile Sheet manages its own focus trap, inert lock, Escape & restoration.)
  useEffect(() => {
    if (!open || !isDesktop) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const frame = window.requestAnimationFrame(() => {
      const firstFocusable = panelRef.current?.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (firstFocusable) {
        firstFocusable.focus({ preventScroll: true });
      } else {
        panelRef.current?.focus({ preventScroll: true });
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      const returnTarget = restoreFocusRef?.current ?? previousFocusRef.current;
      if (returnTarget && returnTarget.isConnected && typeof returnTarget.focus === 'function') {
        window.requestAnimationFrame(() => returnTarget.focus({ preventScroll: true }));
      }
    };
  }, [open, isDesktop, restoreFocusRef]);

  if (!isDesktop) {
    return (
      <Sheet
        open={open}
        onClose={onClose}
        titleId="reader-options-sheet-title"
        backdropLabel={`Close ${title}`}
        variant="bottom-sheet"
        surfaceClassName="bg-[var(--surface)]"
        header={
          <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-1 border-b border-[var(--divider)]">
            <h2
              id="reader-options-sheet-title"
              className="text-sm font-semibold text-[var(--ink)]"
            >
              {title}
            </h2>
            <IconButton label={`Close ${title}`} onClick={onClose}>
              <X className="w-4 h-4" aria-hidden="true" />
            </IconButton>
          </div>
        }
      >
        <div className="px-5 py-4 pb-[calc(1.25rem+var(--safe-bottom))] space-y-5">
          {children}
        </div>
      </Sheet>
    );
  }

  if (!open) return null;

  return (
    <>
      <button
        type="button"
        aria-label={`Close ${title}`}
        onClick={onClose}
        className="fixed inset-0 z-[calc(var(--z-popover)-1)] cursor-default bg-transparent"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="absolute right-0 top-[calc(100%+0.5rem)] z-[var(--z-popover)] w-[320px] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-var(--safe-top)-var(--safe-bottom)-6rem)] overflow-y-auto overscroll-contain rounded-[18px] bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-popover)] p-4 space-y-5 origin-top-right popover-enter outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[var(--divider)] pb-2.5">
          <h2 className="text-sm font-semibold text-[var(--ink)]">{title}</h2>
          <IconButton
            label={`Close ${title}`}
            onClick={onClose}
            className="-mr-2 -my-1.5"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </IconButton>
        </div>
        {children}
      </div>
    </>
  );
}
