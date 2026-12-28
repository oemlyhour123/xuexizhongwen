import type { BookId } from '../types/curriculum.ts';
import { getBookIdFromNumber, getBookNumberFromId } from '../data/bookCatalog.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';
import type { AppTab } from './router.ts';
import {
  getFinalReviewQuizId,
  getMasteryQuizId,
  getUnitLessonIds,
  getUnitReviewQuizId,
  isFoundationBook,
  type StudyUnitNumber,
} from './studyContext.ts';
import type { LessonEvidenceSummary, StepEvidence, StudyStep } from './studyEvidence.ts';

export interface StudyRecommendation {
  step: StudyStep | 'unit-review' | 'final-review' | 'next-book';
  title: string;
  detail: string;
  ctaLabel: string;
  bookId: BookId;
  lessonNumber?: number;
  quizId?: string;
  targetTab: AppTab;
}

export interface ComputeStudyRecommendationParams {
  evidence: LessonEvidenceSummary;
  globalReviewDueNow: number;
  quizAttempts: readonly QuizAttemptRecord[];
  logs?: readonly { lexemeId: string }[];
  unitNumber?: StudyUnitNumber;
}

function hasProgressedBeyondPrepare(evidence: LessonEvidenceSummary): boolean {
  return (
    evidence.readListen.readComplete ||
    evidence.readListen.listenComplete ||
    evidence.readListen.listenSentencesCount > 0 ||
    evidence.write.writtenCount > 0 ||
    evidence.output.zaojuCount > 0 ||
    evidence.output.speakingCount > 0 ||
    evidence.quiz.attemptCount > 0
  );
}

function pickNextLessonStep(
  evidence: LessonEvidenceSummary,
  includeReviewStep: boolean
): StudyStep | null {
  const { steps } = evidence;

  if (
    (steps.prepare.status === 'available' || steps.prepare.status === 'in-progress') &&
    !hasProgressedBeyondPrepare(evidence)
  ) {
    return 'prepare';
  }

  const sequence: StudyStep[] = includeReviewStep
    ? ['read-listen', 'write', 'output', 'quiz', 'review']
    : ['read-listen', 'write', 'output', 'quiz'];

  for (const step of sequence) {
    const status = steps[step].status;
    if (status === 'available' || status === 'in-progress') {
      return step;
    }
  }

  return null;
}

/**
 * Returns the ordered 6-step study path for a lesson with at most ONE
 * `recommended: true` step pointing to the lesson's next unfinished stage
 * (so lesson continuation remains clear even when global reviews are due).
 */
export function buildLessonStudyPath(
  evidence: LessonEvidenceSummary,
  reviewDueNow = 0
): StepEvidence[] {
  const recommendedStep = pickNextLessonStep(evidence, reviewDueNow === 0);

  return evidence.orderedSteps.map((step) => {
    const cloned: StepEvidence = {
      ...step,
      recommended: recommendedStep === step.step,
    };

    if (step.step === 'review' && reviewDueNow > 0 && step.status !== 'not-applicable') {
      cloned.detail = `${reviewDueNow} due now · ${step.detail}`;
    }

    return cloned;
  });
}

function getUnitNumber(lessonNumber: number): StudyUnitNumber {
  const clamped = Math.min(12, Math.max(1, Math.floor(lessonNumber)));
  return (Math.floor((clamped - 1) / 3) + 1) as StudyUnitNumber;
}

/**
 * Computes the single next-step study recommendation following the ordered progression:
 * 1. Global due reviews first (when globalReviewDueNow > 0)
 * 2. Next unfinished lesson stage (prepare only before learner moves past it)
 * 3. Unit review quiz after completing a 3-lesson unit (lessons 3, 6, 9, 12)
 * 4. Final Review / Mastery Test after lesson 12 (never loops back to lesson 1)
 * 5. Explicit next-volume offer after completing a Foundation volume (never auto-switches)
 */
export function computeStudyRecommendation(
  params: ComputeStudyRecommendationParams
): StudyRecommendation {
  const { evidence, globalReviewDueNow, quizAttempts, logs = [] } = params;
  const { bookId, lessonNumber, canonicalQuizId } = evidence;

  if (globalReviewDueNow > 0) {
    return {
      step: 'review',
      title: 'Review due cards',
      detail: `${globalReviewDueNow} ${globalReviewDueNow === 1 ? 'card is' : 'cards are'} due now in your review queue.`,
      ctaLabel: 'Start review',
      bookId,
      targetTab: 'review',
    };
  }

  const nextLessonStep = pickNextLessonStep(evidence, false);
  if (nextLessonStep) {
    switch (nextLessonStep) {
      case 'prepare':
        return {
          step: 'prepare',
          title: 'Prepare key characters',
          detail: evidence.steps.prepare.detail,
          ctaLabel: 'Check prerequisites',
          bookId,
          lessonNumber,
          targetTab: 'diagnostic',
        };
      case 'read-listen':
        return {
          step: 'read-listen',
          title: `Read & listen to Lesson ${lessonNumber}`,
          detail: evidence.steps['read-listen'].detail,
          ctaLabel: 'Open lesson',
          bookId,
          lessonNumber,
          targetTab: 'reader',
        };
      case 'write':
        return {
          step: 'write',
          title: `Write Lesson ${lessonNumber} characters`,
          detail: evidence.steps.write.detail,
          ctaLabel: 'Practice writing',
          bookId,
          lessonNumber,
          targetTab: 'hanzi',
        };
      case 'output':
        return {
          step: 'output',
          title: `Practice Lesson ${lessonNumber} output`,
          detail: evidence.steps.output.detail,
          ctaLabel: 'Open Workshop',
          bookId,
          lessonNumber,
          targetTab: 'workshop',
        };
      case 'quiz':
        return {
          step: 'quiz',
          title: `Take Lesson ${lessonNumber} quiz`,
          detail: evidence.steps.quiz.detail,
          ctaLabel: 'Take quiz',
          bookId,
          lessonNumber,
          quizId: canonicalQuizId,
          targetTab: 'quiz',
        };
    }
  }

  // All core stages of the lesson are complete.
  const completedQuizIds = new Set(quizAttempts.map((a) => a.quizId));
  const readCompleteKeys = new Set(logs.map((l) => l.lexemeId));
  const unit = params.unitNumber ?? getUnitNumber(lessonNumber);

  if (lessonNumber % 3 === 0) {
    const unitLessonIds = getUnitLessonIds(bookId, unit);
    const allUnitLessonsDone = unitLessonIds.every(
      (id) => completedQuizIds.has(id) || readCompleteKeys.has(`read-complete-${id}`)
    );
    const unitReviewQuizId = getUnitReviewQuizId(bookId, unit);

    if (allUnitLessonsDone && !completedQuizIds.has(unitReviewQuizId)) {
      return {
        step: 'unit-review',
        title: `Take Unit ${unit} Review`,
        detail: `All 3 lessons in Unit ${unit} are complete. Check retention with the unit review.`,
        ctaLabel: 'Start unit review',
        bookId,
        quizId: unitReviewQuizId,
        targetTab: 'quiz',
      };
    }
  }

  if (lessonNumber === 12) {
    const isFoundation = isFoundationBook(bookId);
    const finalReviewQuizId = getFinalReviewQuizId(bookId);
    const masteryQuizId = getMasteryQuizId(bookId);

    if (!completedQuizIds.has(finalReviewQuizId)) {
      return {
        step: 'final-review',
        title: isFoundation ? 'Volume Mastery Test' : 'Final Review',
        detail: isFoundation
          ? `Lesson 12 is complete. Take the Book ${getBookNumberFromId(bookId)} mastery test.`
          : 'Lesson 12 is complete. Take the Book 5 final review next.',
        ctaLabel: isFoundation ? 'Take mastery test' : 'Take final review',
        bookId,
        quizId: finalReviewQuizId,
        targetTab: 'quiz',
      };
    }

    if (!isFoundation && !completedQuizIds.has(masteryQuizId)) {
      return {
        step: 'final-review',
        title: 'HSK Book 5 Mock Exam',
        detail: 'Final review is complete. Take the full capstone mock exam next.',
        ctaLabel: 'Take mock exam',
        bookId,
        quizId: masteryQuizId,
        targetTab: 'quiz',
      };
    }

    if (isFoundation) {
      const nextBookNumber = getBookNumberFromId(bookId) + 1;
      const nextBookId = getBookIdFromNumber(nextBookNumber);
      return {
        step: 'next-book',
        title: `Continue to Book ${nextBookNumber}`,
        detail: `Book ${getBookNumberFromId(bookId)} is complete. Open Book ${nextBookNumber} when you are ready.`,
        ctaLabel: `Open Book ${nextBookNumber}`,
        bookId: nextBookId,
        lessonNumber: 1,
        targetTab: 'reader',
      };
    }

    return {
      step: 'review',
      title: 'Maintain mastery in Review',
      detail: 'Book 5 is complete. Keep your memory fresh in your daily review queue.',
      ctaLabel: 'Open Review',
      bookId,
      targetTab: 'review',
    };
  }

  const nextLessonNumber = Math.min(12, lessonNumber + 1);
  return {
    step: 'read-listen',
    title: `Continue to Lesson ${nextLessonNumber}`,
    detail: `Lesson ${lessonNumber} core steps are complete. Move ahead to Lesson ${nextLessonNumber}.`,
    ctaLabel: `Start Lesson ${nextLessonNumber}`,
    bookId,
    lessonNumber: nextLessonNumber,
    targetTab: 'reader',
  };
}
