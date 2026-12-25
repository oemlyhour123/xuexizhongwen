import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { computePointerVelocity, projectMomentum, rubberbandOffset } from '../lib/fluidPhysics.ts';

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

/** Keep the portal mounted long enough for the exit transition (200ms curve + buffer). */
const SHEET_EXIT_MS = 220;
/** Upward overscroll beyond the top resting point resists against this virtual travel. */
const UPWARD_RUBBER_DIMENSION = 240;
const UPWARD_RUBBER_CONSTANT = 0.35;
/** Deceleration retention used for momentum projection when flicking the sheet closed. */
const SHEET_DECELERATION = 0.992;
/** Max pointer samples kept for velocity estimation. */
const MAX_POINTER_SAMPLES = 8;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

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

  // Lifecycle: `mounted` keeps the portal in the DOM through the exit transition,
  // `entered` drives the resting (open) vs off-screen/transparent (closed) styles.
  const [mounted, setMounted] = useState(open);
  const [entered, setEntered] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    samples: Array<{ y: number; t: number }>;
  } | null>(null);

  // Enter / exit lifecycle: interruptible, reduced-motion aware.
  useEffect(() => {
    if (typeof document === 'undefined') return;

    if (open) {
      // Re-opening before the exit timer fires must cancel the pending unmount.
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setMounted(true);

      if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
        setEntered(true);
        return;
      }

      // Double rAF: the first frame commits the mounted closed state so the second
      // frame flips to `entered` with a real style change to transition from.
      let cancelled = false;
      let innerId: number | null = null;
      const outerId = requestAnimationFrame(() => {
        innerId = requestAnimationFrame(() => {
          if (!cancelled) setEntered(true);
        });
      });

      return () => {
        cancelled = true;
        if (typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(outerId);
          if (innerId !== null) cancelAnimationFrame(innerId);
        }
      };
    }

    // Closing: play the exit transition, then unmount.
    setEntered(false);
    setDragging(false);
    dragRef.current = null;
    const delay = prefersReducedMotion() ? 0 : SHEET_EXIT_MS;
    const timer = window.setTimeout(() => {
      closeTimerRef.current = null;
      setMounted(false);
    }, delay);
    closeTimerRef.current = timer;

    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open]);

  // Lock/focus/Escape lifecycle is scoped to `open` only: as soon as `open` flips
  // false the cleanup releases #root inert + scroll lock so the app is never locked
  // out while the exit transition is still playing.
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

  if (!mounted || typeof document === 'undefined') return null;

  const nowMs = () =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();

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
      samples: [{ y: event.clientY, t: nowMs() }],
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
    drag.samples.push({ y: event.clientY, t: nowMs() });
    if (drag.samples.length > MAX_POINTER_SAMPLES) {
      drag.samples.splice(0, drag.samples.length - MAX_POINTER_SAMPLES);
    }
    const rawDelta = event.clientY - drag.startY;
    if (rawDelta < 0) {
      // Upward pull past the resting point meets Apple-style rubber-band resistance.
      setDragY(rubberbandOffset(rawDelta, UPWARD_RUBBER_DIMENSION, UPWARD_RUBBER_CONSTANT));
    } else {
      setDragY(rawDelta);
    }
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
    const vPxPerSec = computePointerVelocity(drag.samples, 100);
    const currentY = Math.max(0, event.clientY - drag.startY);
    const projectedY = currentY + projectMomentum(vPxPerSec, SHEET_DECELERATION);
    // Dismiss on a deliberate drag OR a quick downward flick whose momentum projects far enough.
    if (vPxPerSec >= -150 && (currentY > 110 || (currentY > 28 && projectedY > 180))) {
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

  const backdropStyle = dragY > 0 ? { opacity: Math.max(0.08, 1 - dragY / 320) } : undefined;

  const panelStateClass = dragging
    ? ''
    : isModal
      ? entered
        ? 'translate-y-0 opacity-100 sm:scale-100 sm:opacity-100'
        : 'translate-y-full opacity-100 sm:translate-y-0 sm:scale-[0.96] sm:opacity-0'
      : entered
        ? 'translate-y-0 opacity-100'
        : 'translate-y-full opacity-100';

  // Tailwind v4 emits translate-*/scale-* via the `translate`/`scale` properties, so they
  // must be listed alongside transform/opacity for the enter/exit curve to interpolate.
  const panelCurveClass = dragging
    ? ''
    : `transition-[transform,translate,scale,opacity] ${
        entered
          ? 'duration-300 ease-[var(--ease-drawer)] sm:duration-200 sm:ease-[var(--ease-out)]'
          : 'duration-200 ease-[var(--ease-drawer)] sm:duration-150 sm:ease-[var(--ease-out)]'
      } motion-reduce:transition-opacity motion-reduce:duration-150`;

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex justify-center ${
        isModal ? 'items-end sm:items-center sm:p-4' : 'items-end'
      } ${open ? '' : 'pointer-events-none'} ${containerClassName}`}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={backdropLabel}
        onClick={() => onCloseRef.current()}
        style={backdropStyle}
        className={`absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200 ease-[var(--ease-out)] motion-reduce:transition-none ${
          dragY > 0 ? '' : entered ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        data-modal-open={open ? 'true' : undefined}
        aria-labelledby={titleId}
        tabIndex={-1}
        style={dragging ? { translate: `0 ${dragY}px` } : undefined}
        className={`relative flex flex-col overflow-hidden outline-none ${surfaceClassName} border border-[var(--border)] shadow-[inset_0_1px_0_var(--glass-edge),var(--shadow-popover)] ${
          isModal
            ? 'w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[90dvh]'
            : 'w-full rounded-t-3xl max-h-[85dvh]'
        } ${panelStateClass} ${panelCurveClass} ${panelClassName}`}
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
