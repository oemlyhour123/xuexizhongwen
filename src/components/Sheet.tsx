import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type SheetVariant = 'bottom-sheet' | 'responsive-modal';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  titleId: string;
  backdropLabel: string;
  variant: SheetVariant;
  zIndexClass?: string;
  containerClassName?: string;
  panelClassName?: string;
  surfaceClassName?: string;
  header: ReactNode;
  children: ReactNode;
}

// Reference-counted body scroll lock + #root inert so switching directly from
// one sheet (More) to another (Settings) never leaves the app root stuck inert.
let activeSheetLocks = 0;
let savedBodyOverflow = '';

function acquireSheetLock(): void {
  activeSheetLocks += 1;
  if (activeSheetLocks === 1) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const root = document.getElementById('root');
    if (root) {
      root.inert = true;
      root.setAttribute('aria-hidden', 'true');
    }
  }
}

function releaseSheetLock(): void {
  activeSheetLocks = Math.max(0, activeSheetLocks - 1);
  if (activeSheetLocks === 0) {
    document.body.style.overflow = savedBodyOverflow;
    const root = document.getElementById('root');
    if (root) {
      root.inert = false;
      root.removeAttribute('inert');
      root.removeAttribute('aria-hidden');
    }
  }
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const INTERACTIVE_SELECTOR = 'button, a, input, select, textarea';

const TAILWIND_HIDE_FROM_SM = '(min-width: 640px)';

export function Sheet({
  open,
  onClose,
  titleId,
  backdropLabel,
  variant,
  zIndexClass = 'z-40',
  containerClassName = '',
  panelClassName = '',
  surfaceClassName = 'bg-[var(--surface)]',
  header,
  children,
}: SheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startTime: number;
  } | null>(null);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    acquireSheetLock();
    setDragY(0);
    setDragging(false);
    dragRef.current = null;

    let rafId: number | null = null;
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => {
        panelRef.current?.focus({ preventScroll: true });
      });
    } else {
      panelRef.current?.focus({ preventScroll: true });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter(
        (el) =>
          el.tabIndex !== -1 &&
          !el.hasAttribute('hidden') &&
          (el.getClientRects().length > 0 || el.offsetWidth > 0 || el.offsetHeight > 0)
      );
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (event.shiftKey) {
        if (!active || active === panel || active === first || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      document.removeEventListener('keydown', handleKeyDown);
      releaseSheetLock();
      const previous = previousFocusRef.current;
      if (activeSheetLocks === 0 && previous && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const dismissableByDrag =
    variant !== 'responsive-modal' ||
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function' ||
    !window.matchMedia(TAILWIND_HIDE_FROM_SM).matches;

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dismissableByDrag) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.(INTERACTIVE_SELECTOR)) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTime: performance.now(),
    };
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // ignore pointer capture failures
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const nextY = Math.max(0, event.clientY - drag.startY);
    setDragY(nextY);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // ignore pointer capture release failures
    }
    if (cancelled) {
      setDragY(0);
      return;
    }
    const currentY = Math.max(0, event.clientY - drag.startY);
    const elapsed = Math.max(1, performance.now() - drag.startTime);
    const velocity = currentY / elapsed;
    if (currentY > 110 || (currentY > 40 && velocity > 0.45)) {
      setDragY(0);
      onCloseRef.current();
      return;
    }
    // Snap back to the resting position (animated via the panel transition class).
    setDragY(0);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => finishDrag(event, false);
  const handlePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => finishDrag(event, true);

  const isModal = variant === 'responsive-modal';

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex justify-center ${
        isModal ? 'items-end sm:items-center sm:p-4' : 'items-end'
      } ${containerClassName}`}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={backdropLabel}
        onClick={() => onCloseRef.current()}
        className="absolute inset-0 bg-black/40"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
        className={`relative flex flex-col overflow-hidden outline-none ${surfaceClassName} border border-[var(--border)] shadow-[var(--shadow-popover)] ${
          isModal
            ? 'w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[90dvh]'
            : 'w-full rounded-t-3xl max-h-[85dvh]'
        } ${dragging ? '' : 'transition-transform duration-200 motion-reduce:transition-none'} ${panelClassName}`}
      >
        {/* Drag-handle strip: touch-action is disabled ONLY here, never on the scrollable body. */}
        <div
          className="touch-none select-none shrink-0"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
        >
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Drag handle, swipe down to close"
            className={`flex justify-center pt-2.5 pb-1 ${isModal ? 'sm:hidden' : ''}`}
          >
            <span
              className="w-9 h-1 rounded-full bg-[var(--ink-muted)]/35"
              aria-hidden="true"
            />
          </div>
          {header}
        </div>
        <div className="overflow-y-auto overscroll-contain flex-1 min-h-0">{children}</div>
      </div>
    </div>,
    document.body
  );
}
