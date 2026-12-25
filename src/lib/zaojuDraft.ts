/**
 * Revision-safe draft & AI feedback envelope for 造句 (sentence-creation).
 *
 * Ensures AI feedback is strictly tied to the exact `{ lessonId, targetWord,
 * entryClientId, revision }` snapshot it was generated for, so editing the
 * draft or switching prompts/lessons immediately invalidates stale feedback.
 */

export interface ZaojuAiFeedbackSnapshot {
  corrected: string;
  explanation: string;
  clozeTarget?: string;
  forRevision: number;
  forText: string;
  forTargetWord: string;
}

export interface ZaojuDraftState {
  lessonId: string;
  targetWord: string;
  entryClientId: string | null;
  text: string;
  revision: number;
  aiFeedback: ZaojuAiFeedbackSnapshot | null;
}

export function createZaojuDraft(
  lessonId: string,
  targetWord: string,
  opts?: { entryClientId?: string | null; text?: string }
): ZaojuDraftState {
  return {
    lessonId,
    targetWord,
    entryClientId: opts?.entryClientId ?? null,
    text: opts?.text ?? '',
    revision: 0,
    aiFeedback: null,
  };
}

export function updateZaojuDraftText(
  draft: ZaojuDraftState,
  nextText: string
): ZaojuDraftState {
  if (nextText === draft.text) return draft;
  const nextRevision = draft.revision + 1;
  return {
    ...draft,
    text: nextText,
    revision: nextRevision,
    // Invalidate any AI feedback that was produced for an earlier text revision.
    aiFeedback:
      draft.aiFeedback && draft.aiFeedback.forText === nextText ? draft.aiFeedback : null,
  };
}

export function attachZaojuAiFeedback(
  draft: ZaojuDraftState,
  requestMeta: { revision: number; text: string; targetWord: string; lessonId: string; entryClientId: string | null },
  feedback: { corrected: string; explanation: string; clozeTarget?: string }
): ZaojuDraftState {
  if (!isAiFeedbackFresh(draft, requestMeta)) {
    return draft;
  }
  return {
    ...draft,
    aiFeedback: {
      ...feedback,
      forRevision: requestMeta.revision,
      forText: requestMeta.text,
      forTargetWord: requestMeta.targetWord,
    },
  };
}

export function isAiFeedbackFresh(
  draft: ZaojuDraftState,
  meta: { revision: number; text: string; targetWord: string; lessonId: string; entryClientId: string | null }
): boolean {
  return (
    draft.lessonId === meta.lessonId &&
    draft.targetWord === meta.targetWord &&
    draft.entryClientId === meta.entryClientId &&
    draft.revision === meta.revision &&
    draft.text === meta.text
  );
}

export function getActiveAiFeedback(
  draft: ZaojuDraftState
): ZaojuAiFeedbackSnapshot | null {
  const fb = draft.aiFeedback;
  if (!fb) return null;
  if (fb.forRevision !== draft.revision) return null;
  if (fb.forText !== draft.text) return null;
  if (fb.forTargetWord !== draft.targetWord) return null;
  return fb;
}

export function draftKeyFor(draft: Pick<ZaojuDraftState, 'lessonId' | 'targetWord' | 'entryClientId'>): string {
  return `${draft.lessonId}::${draft.targetWord}::${draft.entryClientId ?? 'new'}`;
}
