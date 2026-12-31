/**
 * Unified Reader media context tracker.
 * Ensures lesson/register/poem switches cleanly invalidate any in-flight
 * playback, recording, or ASR result so stale captures can never attach to
 * a different sentence or poem.
 */

export type ReaderMediaStatus = 'idle' | 'playing' | 'playing-all' | 'looping' | 'recording' | 'listening';

export interface ReaderMediaContext {
  lessonId: string;
  register: 'main' | 'dialogue' | 'reading' | 'adult';
  selectedPoemId: string | null;
  partId: string | null;
  sentenceId: string | null;
  status: ReaderMediaStatus;
  takeId: number;
}

export function createReaderMediaContext(
  lessonId: string,
  register: ReaderMediaContext['register'] = 'main',
  selectedPoemId: string | null = null
): ReaderMediaContext {
  return {
    lessonId,
    register,
    selectedPoemId,
    partId: null,
    sentenceId: null,
    status: 'idle',
    takeId: 0,
  };
}

export function switchReaderMediaScope(
  ctx: ReaderMediaContext,
  next: {
    lessonId?: string;
    register?: ReaderMediaContext['register'];
    selectedPoemId?: string | null;
    partId?: string | null;
  }
): { context: ReaderMediaContext; changed: boolean } {
  const lessonId = next.lessonId ?? ctx.lessonId;
  const register = next.register ?? ctx.register;
  const selectedPoemId = next.selectedPoemId !== undefined ? next.selectedPoemId : ctx.selectedPoemId;
  const partId = next.partId !== undefined ? next.partId : ctx.partId;
  const changed =
    lessonId !== ctx.lessonId ||
    register !== ctx.register ||
    selectedPoemId !== ctx.selectedPoemId ||
    partId !== ctx.partId;
  if (!changed) return { context: ctx, changed: false };
  return {
    context: {
      lessonId,
      register,
      selectedPoemId,
      partId,
      sentenceId: null,
      status: 'idle',
      takeId: ctx.takeId + 1,
    },
    changed: true,
  };
}

export function isReaderMediaRunCurrent(active: ReaderMediaContext, captured: ReaderMediaContext): boolean {
  return active.lessonId === captured.lessonId &&
    active.register === captured.register &&
    active.selectedPoemId === captured.selectedPoemId &&
    active.partId === captured.partId &&
    active.takeId === captured.takeId;
}

export function isAsrResultAttachable(
  activeContext: ReaderMediaContext,
  capturedContext: { lessonId: string; sentenceId: string; takeId: number },
  activeSentenceRecordingTakeId: number | null
): boolean {
  if (activeContext.lessonId !== capturedContext.lessonId) return false;
  if (activeSentenceRecordingTakeId === null) return false;
  return activeSentenceRecordingTakeId === capturedContext.takeId;
}
