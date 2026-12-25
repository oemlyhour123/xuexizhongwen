import { useEffect, useState } from 'react';

/** Keyboard inset (px) above which the iOS software keyboard is considered open. */
export const KEYBOARD_OPEN_THRESHOLD = 120;

export interface VisualViewportState {
  keyboardInset: number;
  keyboardOpen: boolean;
}

/**
 * Pure keyboard-inset calculation: the portion of the layout viewport that is
 * covered by the software keyboard / browser chrome below the visual viewport.
 * Pinch-zoom (`visualViewportScale > 1.05`) shrinks the visual viewport height
 * without opening a keyboard and is never misclassified as an open keyboard.
 */
export function computeKeyboardInset(
  layoutHeight: number,
  visualViewportHeight: number,
  visualViewportOffsetTop = 0,
  visualViewportScale = 1
): number {
  if (!Number.isFinite(layoutHeight) || !Number.isFinite(visualViewportHeight)) return 0;
  if (Number.isFinite(visualViewportScale) && visualViewportScale > 1.05) return 0;
  const offsetTop = Number.isFinite(visualViewportOffsetTop) ? visualViewportOffsetTop : 0;
  return Math.max(0, Math.round(layoutHeight - (visualViewportHeight + offsetTop)));
}

function isEditableTarget(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return ![
      'checkbox',
      'radio',
      'range',
      'file',
      'button',
      'submit',
      'reset',
      'hidden',
    ].includes(type);
  }
  return target.isContentEditable;
}

/**
 * Tracks the iOS visual viewport keyboard inset, publishes `--kb-inset` and
 * `data-kb-open` on <html>, and scrolls focused text fields out from behind
 * the software keyboard.
 */
export function useVisualViewport(): VisualViewportState {
  const [keyboardInset, setKeyboardInset] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const root = document.documentElement;
    const vv = window.visualViewport;
    let focusTimer: ReturnType<typeof setTimeout> | null = null;

    const measure = (): number => {
      if (!vv) return 0;
      return computeKeyboardInset(window.innerHeight, vv.height, vv.offsetTop, vv.scale);
    };

    const sync = () => {
      const inset = measure();
      root.style.setProperty('--kb-inset', `${inset}px`);
      if (inset > KEYBOARD_OPEN_THRESHOLD) {
        root.dataset.kbOpen = 'true';
      } else {
        delete root.dataset.kbOpen;
      }
      setKeyboardInset((prev) => (prev === inset ? prev : inset));
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!isEditableTarget(target)) return;
      if (focusTimer !== null) clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        focusTimer = null;
        const currentVv = window.visualViewport;
        if (!currentVv) return;
        const inset = computeKeyboardInset(
          window.innerHeight,
          currentVv.height,
          currentVv.offsetTop,
          currentVv.scale
        );
        if (inset <= KEYBOARD_OPEN_THRESHOLD) return;
        const rect = target.getBoundingClientRect();
        const clippedByKeyboard = rect.bottom > currentVv.offsetTop + currentVv.height - 24;
        const clippedByTopBar = rect.top < currentVv.offsetTop + 64;
        if (!clippedByKeyboard && !clippedByTopBar) return;
        const prefersReducedMotion =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({
          block: 'center',
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      }, 100);
    };

    sync();

    vv?.addEventListener('resize', sync);
    vv?.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    document.addEventListener('focusin', handleFocusIn);

    return () => {
      if (focusTimer !== null) clearTimeout(focusTimer);
      focusTimer = null;
      vv?.removeEventListener('resize', sync);
      vv?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      document.removeEventListener('focusin', handleFocusIn);
      root.style.setProperty('--kb-inset', '0px');
      delete root.dataset.kbOpen;
    };
  }, []);

  return {
    keyboardInset,
    keyboardOpen: keyboardInset > KEYBOARD_OPEN_THRESHOLD,
  };
}
