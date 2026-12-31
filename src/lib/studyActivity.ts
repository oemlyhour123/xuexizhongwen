import { isHanziStageLog } from './hanziGuidedPractice.ts';

import type { ReviewLogEntry } from './fsrs.ts';

type ActivityLog = { lexemeId: string };

const activityPrefix = /^(?:read|listen|shadow|rec|speak|zaoju|py|poly|quiz|vocab-practice|guided-speak)-/i;
const guidedLessonActivity = /^(?:vocab-practice|guided-speak)-((?:b[1-4]-)?lesson-(?:[1-9]|1[0-2]))$/;

export function isNonReviewActivityLog(log: ActivityLog): boolean {
  return isHanziStageLog(log) || activityPrefix.test(log.lexemeId);
}

export function getGuidedActivityLessonId(log: ActivityLog): string | undefined {
  return guidedLessonActivity.exec(log.lexemeId)?.[1];
}

export function getVocabularyPracticeKey(canonicalLessonId: string): string {
  return 'vocab-practice-' + canonicalLessonId;
}

export function isGuidedSpeakingPass(
  log: Pick<ReviewLogEntry, 'lexemeId' | 'strand' | 'rating'>,
  canonicalLessonId: string
): boolean {
  return log.lexemeId === 'guided-speak-' + canonicalLessonId && log.strand === 'output' && log.rating === 4;
}
