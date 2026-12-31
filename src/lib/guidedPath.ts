import type { ReviewLogEntry } from './fsrs.ts';
import type { BookId } from '../types/curriculum.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';
import type { AppRouteState } from './router.ts';
import { getVocabularyPracticeKey, isGuidedSpeakingPass } from './studyActivity.ts';
import { getLessonStudyContext, isFoundationBook } from './studyContext.ts';
import type { LessonEvidenceSummary, StepEvidence } from './studyEvidence.ts';
import { computeStudyRecommendation } from './studyPath.ts';

export { isNonReviewActivityLog } from './studyActivity.ts';

export type GuidedNodeId = 'words' | 'read' | 'write' | 'speak' | 'quiz';
export type GuidedPathTarget = AppRouteState & { bookId: BookId };

export interface GuidedLessonNode {
  id: GuidedNodeId;
  titleEn: string;
  titleZh: string;
  subtitle: string;
  progress: number;
  status: 'completed' | 'active' | 'upcoming';
  recommended: boolean;
  actionLabel: string;
  target: GuidedPathTarget;
}

interface GuidedAction {
  title: string;
  detail: string;
  actionLabel: string;
  target: GuidedPathTarget;
}

interface GuidedLessonPathInput {
  evidence: LessonEvidenceSummary;
  logs?: readonly Pick<ReviewLogEntry, 'lexemeId' | 'strand' | 'rating'>[];
  quizAttempts?: readonly QuizAttemptRecord[];
  readerPartProgress?: number;
}

const percent = (count: number, total: number) => total > 0
  ? Math.max(0, Math.min(100, Math.floor(100 * count / total)))
  : 0;

function getNextStep(
  evidence: LessonEvidenceSummary,
  quizAttempts: readonly QuizAttemptRecord[],
  logs: readonly { lexemeId: string }[],
): GuidedAction {
  // Project a completed guided lesson to preview the curriculum handoff even during a lesson.
  const completedSteps = { ...evidence.steps };
  for (const key of ['prepare', 'read-listen', 'write', 'output', 'quiz'] as const) {
    completedSteps[key] = { ...completedSteps[key], status: 'complete' };
  }
  const recommendation = computeStudyRecommendation({
    evidence: { ...evidence, steps: completedSteps },
    globalReviewDueNow: 0,
    quizAttempts,
    logs: [...logs, { lexemeId: 'read-complete-' + evidence.canonicalLessonId }],
  });

  const { bookId, lessonNumber, quizId, step, targetTab } = recommendation;
  const nextLesson = lessonNumber ? getLessonStudyContext(bookId, lessonNumber) : undefined;
  const target: GuidedPathTarget = {
    tab: step === 'next-book' ? 'dashboard' : targetTab,
    bookId,
    ...(nextLesson ? { lessonId: nextLesson.canonicalLessonId } : {}),
    ...(targetTab === 'quiz' ? { quizId, lessonId: evidence.canonicalLessonId } : {}),
  };
  if (target.tab === 'reader') target.lessonMode = isFoundationBook(bookId) ? 'words' : 'parts';
  return {
    title: step === 'read-listen' && nextLesson
      ? `Lesson ${nextLesson.lessonNumber} · ${nextLesson.titleEn}`
      : recommendation.title,
    detail: step === 'read-listen' ? 'Open the next lesson when you’re ready.' : recommendation.detail,
    actionLabel: recommendation.ctaLabel,
    target,
  };
}

function stepProgress(step: StepEvidence): number {
  return step.status === 'complete' || step.status === 'not-applicable'
    ? 100
    : Math.min(99, percent(step.completedCount ?? 0, step.totalCount ?? 0));
}

export function buildGuidedLessonPath({
  evidence, logs = [], quizAttempts = [], readerPartProgress = 0,
}: GuidedLessonPathInput) {
  const { bookId, lessonNumber, canonicalLessonId: lessonId, steps, review, readListen, output, canonicalQuizId } = evidence;
  const foundation = isFoundationBook(bookId);
  const keys = new Set(logs.map(({ lexemeId }) => lexemeId));
  const scope = { bookId, lessonId };
  const wordsComplete = keys.has(getVocabularyPracticeKey(lessonId));
  const speakingPrefix = 'speak-' + lessonId + '-';
  const speechComplete = logs.some((log) => isGuidedSpeakingPass(log, lessonId)) || (!foundation && (
    output.speakingCount > 0 || [...keys].some((key) =>
      key.startsWith(speakingPrefix) && /^\d+$/.test(key.slice(speakingPrefix.length)),
    )
  ));
  const readingComplete = readListen.readComplete || keys.has('read-complete-' + lessonId);
  const readProgress = readingComplete ? 100 : Math.min(99, Math.max(
    Number.isFinite(readerPartProgress) ? Math.round(readerPartProgress) : 0,
    readListen.listenComplete ? 75 : percent(readListen.listenSentencesCount, readListen.totalSentences),
  ));
  const definitions: Omit<GuidedLessonNode, 'status' | 'recommended'>[] = [
    {
      id: 'words', titleEn: 'Words & Hanzi', titleZh: '词语生字',
      subtitle: 'Meet the characters, then try a few choices.',
      progress: wordsComplete ? 100 : percent(review.reviewedCount, review.totalCount),
      actionLabel: 'Explore words',
      target: foundation
        ? { ...scope, tab: 'reader', lessonMode: 'words' }
        : { ...scope, tab: 'practice', practiceSkill: 'words' },
    },
    {
      id: 'read', titleEn: 'Read in Parts', titleZh: '课文',
      subtitle: 'Read one short part at a time.',
      progress: readProgress,
      actionLabel: 'Open reading',
      target: { ...scope, tab: 'reader', lessonMode: foundation ? 'read' : 'parts' },
    },
    {
      id: 'write', titleEn: 'Write & Trace', titleZh: '书写',
      subtitle: 'Trace, write with a faint guide, then recall.',
      progress: stepProgress(steps.write),
      actionLabel: 'Practice strokes',
      target: { ...scope, tab: 'hanzi', hanziMode: 'lesson' },
    },
    {
      id: 'speak', titleEn: 'Speak Aloud', titleZh: '口语',
      subtitle: 'Listen to a model and repeat a short prompt.',
      progress: speechComplete ? 100 : 0,
      actionLabel: 'Try a prompt',
      target: foundation
        ? { ...scope, tab: 'reader', lessonMode: 'speak' }
        : { ...scope, tab: 'workshop', workshopTab: 'speaking' },
    },
    {
      id: 'quiz', titleEn: 'Practice & Quiz', titleZh: '自测',
      subtitle: 'Check what you remember with the lesson quiz.',
      progress: stepProgress(steps.quiz),
      actionLabel: steps.quiz.status === 'complete' ? 'Retake quiz' : 'Take lesson quiz',
      target: { ...scope, tab: 'quiz', quizId: canonicalQuizId },
    },
  ];
  const unfinishedIndex = definitions.findIndex(({ progress }) => progress < 100);
  const isComplete = unfinishedIndex === -1;
  // Keep a single active node when the full path is complete. The banner then leads to the handoff.
  const activeIndex = isComplete ? definitions.length - 1 : unfinishedIndex;
  const nodes: GuidedLessonNode[] = definitions.map((node, index) => ({
    ...node,
    status: index === activeIndex ? 'active' : node.progress === 100 ? 'completed' : 'upcoming',
    recommended: index === activeIndex,
  }));

  const { unknownCount, needsReviewCount, totalCount } = evidence.prepare;
  const readinessBridge = !foundation && unknownCount + needsReviewCount > 0 ? {
    totalCount,
    unknownCount,
    needsReviewCount,
    target: { tab: 'diagnostic', ...scope } satisfies GuidedPathTarget,
  } : undefined;

  return {
    nodes,
    isComplete,
    readinessBridge,
    nextStep: getNextStep(evidence, quizAttempts, logs),
    lessonNumber,
  };
}
