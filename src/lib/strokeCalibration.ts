/**
 * Shared stroke-writing calibration helpers (pure ES module, Node-importable).
 *
 * Pointer-specific leniency / drawing-width tuning, palm rejection, responsive
 * canvas sizing, and safe localStorage-backed writing preferences shared by
 * StrokeQuizCanvas and HanziLabPage.
 */

export const PEN_ONLY_STORAGE_KEY = 'zhongwen5-pen-only';
export const WRITING_HAND_STORAGE_KEY = 'zhongwen5-writing-hand';
export const WRITING_PREFS_EVENT = 'zhongwen5-writing-prefs-changed';

export type WritingHand = 'right' | 'left';

/**
 * Tolerance for hanzi-writer stroke matching by pointer type.
 * Apple Pencil and mouse/trackpad share precision (never looser than fingertip);
 * touch gets fair compensation for fingertip occlusion (never stricter than mouse).
 */
export function getStrokeLeniency(pointerType?: string): number {
  if (pointerType === 'pen') return 1.15;
  if (pointerType === 'mouse') return 1.15;
  if (pointerType === 'touch') return 1.25;
  return 1.2;
}

/**
 * Stroke width for the drawn ink. Scales with canvas size, clamped to [12, 28];
 * Apple Pencil pressure modulates the base within [10, 32].
 */
export function getStrokeDrawingWidth(
  canvasSize: number,
  pointerType?: string,
  pressure?: number
): number {
  const base = Math.max(12, Math.min(28, Math.round(canvasSize / 12)));
  if (
    pointerType === 'pen' &&
    typeof pressure === 'number' &&
    Number.isFinite(pressure) &&
    pressure > 0
  ) {
    const scaled = Math.round(base * (0.8 + Math.min(1, Math.max(0.1, pressure)) * 0.5));
    return Math.max(10, Math.min(32, scaled));
  }
  return base;
}

/**
 * Palm rejection: when "Pencil Only" is enabled, block every non-pen input
 * (touch / mouse / unknown). Apple Pencil arrives as pointerType 'pen' or
 * touchType 'stylus'.
 */
export function shouldBlockNonPenEvent(
  penOnly: boolean,
  pointerType?: string,
  touchType?: string
): boolean {
  if (!penOnly) return false;
  return !(pointerType === 'pen' || touchType === 'stylus');
}

/**
 * Clamp a measured container width into [minSize, maxSize]. Missing / zero /
 * negative / non-finite measurements fall back to maxSize.
 */
export function computeResponsiveCanvasSize(
  measuredWidth: number,
  maxSize: number,
  minSize = 160
): number {
  if (!Number.isFinite(measuredWidth) || measuredWidth <= 0) {
    return Math.max(minSize, Math.floor(maxSize));
  }
  return Math.max(minSize, Math.min(Math.floor(maxSize), Math.floor(measuredWidth)));
}

function dispatchWritingPrefsChanged(): void {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event(WRITING_PREFS_EVENT));
    }
  } catch {
    // ignore dispatch failures
  }
}

/** Safe in SSR / Node / private mode. */
export function readPenOnlyPreference(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(PEN_ONLY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writePenOnlyPreference(enabled: boolean): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(PEN_ONLY_STORAGE_KEY, enabled ? '1' : '0');
    }
  } catch {
    // ignore storage access failures
  }
  dispatchWritingPrefsChanged();
}

/** Safe in SSR / Node / private mode; defaults to 'right'. */
export function readWritingHandPreference(): WritingHand {
  try {
    if (typeof window === 'undefined') return 'right';
    return window.localStorage.getItem(WRITING_HAND_STORAGE_KEY) === 'left' ? 'left' : 'right';
  } catch {
    return 'right';
  }
}

export function writeWritingHandPreference(hand: WritingHand): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(WRITING_HAND_STORAGE_KEY, hand);
    }
  } catch {
    // ignore storage access failures
  }
  dispatchWritingPrefsChanged();
}
