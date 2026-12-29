import { useCallback, useEffect, useRef } from 'react';
import {
  createRecallAutoplayController,
  isEligibleRecallRetryEvent,
  type RecallAutoplayBlockedCode,
  type RecallAutoplayController,
  type RecallRetryEventLike,
} from './recallAutoplay.ts';

export interface UseRecallAutoplayOptions {
  enabled: boolean;
  /** Unique key per recall occurrence (revisits/requeues must bump the key). */
  occurrenceKey: string | null;
  play: (onBlocked: (code: RecallAutoplayBlockedCode) => void) => void;
  /** Keys that represent manual playback shortcuts and must not consume auto-retry. */
  ignoreRetryKeys?: readonly string[];
}

export interface UseRecallAutoplayResult {
  /** Call when the user explicitly plays/replays audio to cancel any pending auto/retry. */
  notifyManualPlayback: () => void;
  /** Call on reveal, completion, exit, or mode switch to disarm pending auto/retry. */
  cancelPendingAutoplay: () => void;
}

/**
 * Thin React wrapper around `createRecallAutoplayController` with capture-phase
 * one-shot user-activating gesture retry recovery (mouse `pointerdown`, touch/pen
 * `pointerup`, `touchend` fallback, and eligible `keydown`).
 */
export function useRecallAutoplay({
  enabled,
  occurrenceKey,
  play,
  ignoreRetryKeys,
}: UseRecallAutoplayOptions): UseRecallAutoplayResult {
  const enabledRef = useRef(enabled);
  const occurrenceKeyRef = useRef(occurrenceKey);
  const playRef = useRef(play);
  const ignoreRetryKeysRef = useRef(ignoreRetryKeys);
  const lastRetryTsRef = useRef(-1);
  enabledRef.current = enabled;
  occurrenceKeyRef.current = occurrenceKey;
  playRef.current = play;
  ignoreRetryKeysRef.current = ignoreRetryKeys;

  const controllerRef = useRef<RecallAutoplayController | null>(null);
  const detachGestureRef = useRef<(() => void) | null>(null);

  const detachGestureListeners = useCallback(() => {
    if (detachGestureRef.current) {
      const cleanup = detachGestureRef.current;
      detachGestureRef.current = null;
      cleanup();
    }
  }, []);

  if (!controllerRef.current) {
    controllerRef.current = createRecallAutoplayController({
      onRetryArmedChange: (armed) => {
        if (typeof window === 'undefined') return;
        if (!armed) {
          detachGestureListeners();
          return;
        }
        if (detachGestureRef.current) return;
        const onGesture = (event: Event) => {
          if (
            !isEligibleRecallRetryEvent(event as RecallRetryEventLike, {
              ignoreKeys: ignoreRetryKeysRef.current,
            })
          ) {
            return;
          }
          const ts =
            typeof event.timeStamp === 'number' && event.timeStamp > 0
              ? event.timeStamp
              : Date.now();
          if (lastRetryTsRef.current >= 0 && Math.abs(ts - lastRetryTsRef.current) < 25) {
            return;
          }
          lastRetryTsRef.current = ts;
          controllerRef.current?.triggerGestureRetry();
        };
        const events: Array<'pointerdown' | 'pointerup' | 'touchend' | 'keydown'> = [
          'pointerdown',
          'pointerup',
          'touchend',
          'keydown',
        ];
        for (const name of events) {
          window.addEventListener(name, onGesture, { capture: true, passive: true });
        }
        detachGestureRef.current = () => {
          for (const name of events) {
            window.removeEventListener(name, onGesture, { capture: true });
          }
        };
      },
    });
  }

  const cancelPendingAutoplay = useCallback(() => {
    controllerRef.current?.cancelPending();
    detachGestureListeners();
  }, [detachGestureListeners]);

  const notifyManualPlayback = useCallback(() => {
    cancelPendingAutoplay();
  }, [cancelPendingAutoplay]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (!enabled || !occurrenceKey) {
      controller.cancelPending();
      controller.clearKey();
      return;
    }
    const scheduled = controller.schedule({
      key: occurrenceKey,
      isEligible: () => enabledRef.current && occurrenceKeyRef.current === occurrenceKey,
      play: (onBlocked) => playRef.current(onBlocked),
    });
    return () => {
      scheduled.cancel();
    };
  }, [enabled, occurrenceKey]);

  useEffect(() => {
    return () => {
      controllerRef.current?.cancelPending();
      detachGestureListeners();
    };
  }, [detachGestureListeners]);

  return { notifyManualPlayback, cancelPendingAutoplay };
}
