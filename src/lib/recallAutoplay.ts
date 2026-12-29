export type HanziLabStage = 'trace' | 'ghost' | 'recall';
export type HanziLabStartReason = 'manual' | 'advance' | 'recalibrate';

export interface ReviewRecallEligibilityInput {
  hasCard: boolean;
  hasLexeme: boolean;
  revealed: boolean;
  hasHanzi: boolean;
  activeTrack: 'recognition' | 'writing';
  skillStage?: string;
  produceMode?: 'pinyin' | 'stroke';
}

export function isReviewStrokeRecallActive(input: ReviewRecallEligibilityInput): boolean {
  if (!input.hasCard || !input.hasLexeme || input.revealed || !input.hasHanzi) {
    return false;
  }
  return (
    input.activeTrack === 'writing' ||
    (input.activeTrack === 'recognition' &&
      input.skillStage === 'produce' &&
      input.produceMode === 'stroke')
  );
}

/**
 * Only auto-play Hanzi Lab recall audio on manual entry or Ghost → Recall advance.
 * Pointer-type recalibration MUST never replay audio, even at stroke 0.
 */
export function shouldAutoplayHanziLabRecall(
  stage: HanziLabStage,
  reason: HanziLabStartReason
): boolean {
  return stage === 'recall' && (reason === 'manual' || reason === 'advance');
}

export function isLessonStudioRecallActive(
  modeIndex: number,
  writeMode: 'guided' | 'recall',
  hasWord: boolean
): boolean {
  return modeIndex === 1 && writeMode === 'recall' && hasWord;
}

export interface QuizRecallEligibilityInput {
  screen: 'list' | 'quiz' | 'results';
  sessionMode: 'exam' | 'study';
  examMode: boolean;
  question: { kind: string; audioText?: string } | null | undefined;
  pinyinMode: 'type' | 'write';
  isChecked: boolean;
  allowAudio: boolean;
}

/**
 * Study-mode stroke recall autoplay eligibility for QuizPage.
 * Timed Exam Mode (F-05) ALWAYS returns false.
 */
export function isQuizStrokeRecallEligible(input: QuizRecallEligibilityInput): boolean {
  if (input.screen !== 'quiz') return false;
  if (input.sessionMode !== 'study') return false;
  if (input.examMode) return false;
  if (!input.question) return false;
  if (!input.question.audioText || !input.question.audioText.trim()) return false;
  if (!input.allowAudio) return false;
  if (input.isChecked) return false;
  return (
    input.question.kind === 'stroke' ||
    (input.question.kind === 'pinyin-to-hanzi' && input.pinyinMode === 'write')
  );
}

export interface RecallRetryEventLike {
  type: string;
  isTrusted?: boolean;
  pointerType?: string;
  key?: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: { closest?: (selector: string) => unknown } | null;
}

const NON_ACTIVATING_KEYS = new Set([
  'shift',
  'control',
  'alt',
  'meta',
  'capslock',
  'escape',
  'tab',
  'dead',
]);

/**
 * Determine whether an input event represents a user-activating gesture that may
 * safely consume the single blocked-autoplay retry.
 *
 * Per the HTML user-activation model, mouse activation fires on `pointerdown`,
 * whereas touch and pen activation fires on `pointerup` / `touchend`. Consuming
 * the retry on touch/pen `pointerdown` wastes the only attempt before playback
 * is permitted.
 */
export function isEligibleRecallRetryEvent(
  event: RecallRetryEventLike,
  opts?: { ignoreKeys?: readonly string[] }
): boolean {
  if ('isTrusted' in event && event.isTrusted === false) return false;
  if (event.target?.closest?.('[data-recall-replay="true"]')) return false;

  if (event.type === 'pointerdown') {
    return event.pointerType === 'mouse';
  }
  if (event.type === 'pointerup') {
    return event.pointerType !== 'mouse';
  }
  if (event.type === 'touchend') {
    return true;
  }
  if (event.type === 'keydown') {
    if (event.repeat === true) return false;
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const key = (event.key ?? '').toLowerCase();
    if (!key || NON_ACTIVATING_KEYS.has(key)) return false;
    if (opts?.ignoreKeys?.some((ignored) => ignored.toLowerCase() === key)) {
      return false;
    }
    return true;
  }
  return false;
}

export type RecallAutoplayBlockedCode = 'not-allowed' | 'timeout';

export interface RecallAutoplayScheduleResult {
  cancel: () => void;
}

export interface RecallAutoplayScheduleParams {
  key: string;
  isEligible: () => boolean;
  play: (onBlocked: (code: RecallAutoplayBlockedCode) => void) => void;
}

export interface RecallAutoplayController {
  schedule: (params: RecallAutoplayScheduleParams) => RecallAutoplayScheduleResult;
  /** Fire the single armed gesture retry (only armed on 'not-allowed'). */
  triggerGestureRetry: () => boolean;
  /** Cancel any pending deferred playback and disarm any pending gesture retry. */
  cancelPending: () => void;
  /** Clear deduplication key (all keys, or only if matching `key`). */
  clearKey: (key?: string) => void;
  isRetryArmed: () => boolean;
  getLastAttemptedKey: () => string | null;
}

export interface RecallAutoplayControllerOptions {
  scheduleTimeout?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancelTimeout?: (id: ReturnType<typeof setTimeout>) => void;
  onRetryArmedChange?: (armed: boolean) => void;
}

interface PendingRetry {
  scheduleId: number;
  key: string;
  isEligible: () => boolean;
  play: (onBlocked: (code: RecallAutoplayBlockedCode) => void) => void;
}

/**
 * Pure, StrictMode-safe controller for automatic stroke-recall pronunciation.
 *
 * - Defers playback by one macrotask (`setTimeout(..., 0)`) so React StrictMode
 *   mount → cleanup → remount cancels the first scheduled start without consuming
 *   the occurrence key and plays exactly once on the second mount.
 * - Marks the occurrence key only when playback is actually attempted.
 * - Arms a single trusted-gesture retry ONLY on `'not-allowed'` (never `'timeout'`).
 * - Re-checks `isEligible()` immediately before delayed playback AND gesture retry.
 */
export function createRecallAutoplayController(
  options: RecallAutoplayControllerOptions = {}
): RecallAutoplayController {
  const scheduleTimeout =
    options.scheduleTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const cancelTimeout =
    options.cancelTimeout ?? ((id) => clearTimeout(id));

  let nextScheduleId = 1;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingScheduleId: number | null = null;
  let activePlayId = 0;
  let attemptedKey: string | null = null;
  let pendingRetry: PendingRetry | null = null;

  const setRetryArmed = (next: PendingRetry | null) => {
    const wasArmed = pendingRetry !== null;
    pendingRetry = next;
    const isArmed = pendingRetry !== null;
    if (wasArmed !== isArmed) {
      options.onRetryArmedChange?.(isArmed);
    }
  };

  const clearPendingTimer = () => {
    if (pendingTimer !== null) {
      cancelTimeout(pendingTimer);
      pendingTimer = null;
    }
    pendingScheduleId = null;
  };

  const cancelPending = () => {
    clearPendingTimer();
    activePlayId += 1;
    setRetryArmed(null);
  };

  const clearKey = (key?: string) => {
    if (key === undefined || attemptedKey === key) {
      attemptedKey = null;
    }
  };

  const schedule = (params: RecallAutoplayScheduleParams): RecallAutoplayScheduleResult => {
    const { key, isEligible, play } = params;

    // Already attempted for this exact occurrence key — never replay on rerender/resize.
    if (attemptedKey === key) {
      return { cancel: () => {} };
    }

    // Replace any older pending timer or armed retry when a new key arrives.
    cancelPending();

    const myId = nextScheduleId;
    nextScheduleId += 1;
    pendingScheduleId = myId;

    pendingTimer = scheduleTimeout(() => {
      if (pendingScheduleId !== myId) return;
      pendingTimer = null;
      pendingScheduleId = null;

      if (!isEligible()) return;

      attemptedKey = key;
      activePlayId = myId;

      play((code) => {
        if (activePlayId !== myId) return;
        if (code !== 'not-allowed') return;
        if (!isEligible()) return;
        setRetryArmed({ scheduleId: myId, key, isEligible, play });
      });
    }, 0);

    return {
      cancel: () => {
        if (pendingScheduleId === myId) {
          clearPendingTimer();
        }
      },
    };
  };

  const triggerGestureRetry = (): boolean => {
    if (!pendingRetry) return false;
    const retry = pendingRetry;
    // Consume the single retry slot before checking eligibility or invoking play.
    setRetryArmed(null);
    if (!retry.isEligible()) return false;
    retry.play(() => {
      // Single retry only: do not re-arm on repeated failure.
    });
    return true;
  };

  return {
    schedule,
    triggerGestureRetry,
    cancelPending,
    clearKey,
    isRetryArmed: () => pendingRetry !== null,
    getLastAttemptedKey: () => attemptedKey,
  };
}
