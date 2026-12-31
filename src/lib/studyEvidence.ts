import type { BookId } from '../types/curriculum.ts';
import type { PrereqKnowledgeStatus, PrereqStatusRecord, ZaojuEntry } from './db.ts';
import type { ReviewLogEntry, StudyRecord } from './fsrs.ts';
import { computeHanziMastery, isHanziStageLog } from './hanziGuidedPractice.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';
import { getGuidedActivityLessonId, isGuidedSpeakingPass } from './studyActivity.ts';
import {
  getFoundationListenCompleteKey,
  getFoundationReadCompleteKey,
  isFoundationBook,
  parseCanonicalLessonId,
  resolveQuizBook,
  type LessonStudyContext,
} from './studyContext.ts';

export type StudyStep = 'prepare' | 'read-listen' | 'write' | 'output' | 'quiz' | 'review';
export type StepStatus = 'available' | 'in-progress' | 'complete' | 'not-applicable';

export interface StepEvidence {
  step: StudyStep;
  label: string;
  zhLabel: string;
  status: StepStatus;
  completedCount?: number;
  totalCount?: number;
  recommended: boolean;
  detail: string;
  ctaLabel: string;
  sealLabel?: string;
}

export interface LessonEvidenceInput {
  context: LessonStudyContext;
  records: readonly StudyRecord[] | ReadonlyMap<string, StudyRecord>;
  prereqs:
    | readonly PrereqStatusRecord[]
    | ReadonlyMap<string, PrereqStatusRecord | PrereqKnowledgeStatus>;
  logs: readonly ReviewLogEntry[];
  quizAttempts: readonly QuizAttemptRecord[];
  zaojuEntries: readonly ZaojuEntry[];
}

export interface LessonEvidenceSummary {
  bookId: BookId;
  lessonNumber: number;
  canonicalLessonId: string;
  canonicalQuizId: string;
  steps: Record<StudyStep, StepEvidence>;
  orderedSteps: StepEvidence[];
  prepare: {
    knownCount: number;
    needsReviewCount: number;
    unknownCount: number;
    totalCount: number;
  };
  readListen: {
    readComplete: boolean;
    listenSentencesCount: number;
    listenComplete: boolean;
    totalSentences: number;
  };
  write: {
    writtenCount: number;
    masteredCount: number;
    totalCount: number;
  };
  output: {
    applicable: boolean;
    zaojuCount: number;
    speakingCount: number;
  };
  quiz: {
    attemptCount: number;
    bestScore: number | null;
  };
  review: {
    enrolledCount: number;
    reviewedCount: number;
    missingCount: number;
    totalCount: number;
  };
  coreComplete: boolean;
}

export interface BookActivityData {
  logs?: readonly ReviewLogEntry[];
  quizAttempts?: readonly QuizAttemptRecord[];
  zaojuEntries?: readonly ZaojuEntry[];
}

function dedupeStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function toRecordMap(
  records: readonly StudyRecord[] | ReadonlyMap<string, StudyRecord>
): ReadonlyMap<string, StudyRecord> {
  if (records instanceof Map) return records;
  return new Map((records as readonly StudyRecord[]).map((r) => [r.lexemeId, r]));
}

function toPrereqStatusMap(
  prereqs:
    | readonly PrereqStatusRecord[]
    | ReadonlyMap<string, PrereqStatusRecord | PrereqKnowledgeStatus>
): ReadonlyMap<string, PrereqKnowledgeStatus> {
  if (prereqs instanceof Map) {
    const out = new Map<string, PrereqKnowledgeStatus>();
    for (const [char, val] of prereqs.entries()) {
      out.set(char, typeof val === 'string' ? val : val.status);
    }
    return out;
  }
  return new Map((prereqs as readonly PrereqStatusRecord[]).map((p) => [p.char, p.status]));
}

function hasExactSpeakingLog(
  logs: readonly ReviewLogEntry[],
  canonicalLessonId: string
): number {
  const prefix = `speak-${canonicalLessonId}-`;
  const indices = new Set<string>();
  for (const log of logs) {
    if (isGuidedSpeakingPass(log, canonicalLessonId)) indices.add(log.lexemeId);
    if (isHanziStageLog(log)) continue;
    if (log.lexemeId.startsWith(prefix)) {
      const suffix = log.lexemeId.slice(prefix.length);
      if (/^\d+$/.test(suffix)) {
        indices.add(suffix);
      }
    }
  }
  return indices.size;
}

/**
 * Computes exact-equality persisted evidence for all 6 ordered study steps of a lesson.
 * Never uses `.includes(lessonId)` substring matching, never counts session-only mastery,
 * never counts recognition reviews as writing, and excludes soft-deleted zaoju entries.
 */
export function computeLessonEvidence(input: LessonEvidenceInput): LessonEvidenceSummary {
  const { context, logs, quizAttempts, zaojuEntries } = input;
  const recordMap = toRecordMap(input.records);
  const prereqMap = toPrereqStatusMap(input.prereqs);
  const isFoundation = isFoundationBook(context.bookId);

  // 1. Prepare
  const prepChars = dedupeStrings(context.preparationChars);
  let knownCount = 0;
  let needsReviewCount = 0;
  let unknownCount = 0;
  for (const ch of prepChars) {
    const status = prereqMap.get(ch) ?? 'unknown';
    if (status === 'known') knownCount += 1;
    else if (status === 'needs-review') needsReviewCount += 1;
    else unknownCount += 1;
  }
  const prepTotal = prepChars.length;
  const prepareStep: StepEvidence = {
    step: 'prepare',
    label: 'Prepare',
    zhLabel: '预习',
    status:
      prepTotal === 0
        ? 'not-applicable'
        : knownCount === prepTotal && needsReviewCount === 0
          ? 'complete'
          : knownCount > 0 || needsReviewCount > 0
            ? 'in-progress'
            : 'available',
    completedCount: prepTotal > 0 ? knownCount : undefined,
    totalCount: prepTotal > 0 ? prepTotal : undefined,
    recommended: false,
    detail:
      prepTotal === 0
        ? 'No prerequisite characters required.'
        : needsReviewCount > 0
          ? `${knownCount}/${prepTotal} known · ${needsReviewCount} flagged`
          : `${knownCount}/${prepTotal} ready`,
    ctaLabel: 'Check prerequisites',
    ...(prepTotal > 0 && knownCount === prepTotal && needsReviewCount === 0
      ? { sealLabel: '已备' }
      : {}),
  };

  // 2. Read & Listen (exact equality ONLY)
  const readKey = getFoundationReadCompleteKey(context.bookId, context.lessonNumber);
  const listenKey = getFoundationListenCompleteKey(context.bookId, context.lessonNumber);
  const readComplete = logs.some((log) => log.lexemeId === readKey);

  const sentenceIds = dedupeStrings(context.sentenceIds);
  const sentenceIdSet = new Set(sentenceIds);
  const listenedSentences = new Set<string>();
  let explicitListenComplete = false;

  for (const log of logs) {
    if (isHanziStageLog(log)) continue;
    if (log.strand !== 'input' && log.strand !== 'fluency') continue;
    if (log.lexemeId === listenKey) {
      explicitListenComplete = true;
      continue;
    }
    if (!isFoundation && sentenceIdSet.size > 0) {
      let sid: string | null = null;
      if (log.lexemeId.startsWith('listen-')) sid = log.lexemeId.slice(7);
      else if (log.lexemeId.startsWith('shadow-')) sid = log.lexemeId.slice(7);
      else if (log.lexemeId.startsWith('read-')) sid = log.lexemeId.slice(5);
      if (sid && sentenceIdSet.has(sid)) {
        listenedSentences.add(sid);
      }
    }
  }

  const listenSentencesCount = listenedSentences.size;
  const totalSentences = sentenceIds.length;
  const listenComplete =
    explicitListenComplete || (totalSentences > 0 && listenSentencesCount === totalSentences);

  const readListenStatus: StepStatus = readComplete
    ? 'complete'
    : listenComplete || listenSentencesCount > 0
      ? 'in-progress'
      : 'available';

  const readListenStep: StepEvidence = {
    step: 'read-listen',
    label: 'Read & Listen',
    zhLabel: '诵读',
    status: readListenStatus,
    ...(totalSentences > 0
      ? {
          completedCount: readComplete ? totalSentences : listenSentencesCount,
          totalCount: totalSentences,
        }
      : {}),
    recommended: false,
    detail: readComplete
      ? listenComplete || totalSentences === 0
        ? 'Lesson reading completed'
        : `Read complete · ${listenSentencesCount}/${totalSentences} listened`
      : listenComplete
        ? 'Listening completed · mark reading finished'
        : listenSentencesCount > 0
          ? `${listenSentencesCount}/${totalSentences} sentences listened`
          : 'Read and listen to the lesson',
    ctaLabel: 'Open lesson',
    ...(readComplete ? { sealLabel: '已读' } : {}),
  };

  // 3. Write & Recall (recognition reviews NEVER count; no session-only mastery shortcut)
  const writableIds = dedupeStrings(context.writableLexemeIds);
  let writtenCount = 0;
  let masteredCount = 0;
  for (const id of writableIds) {
    const rec = recordMap.get(id);
    if (!rec) continue;
    if (
      (rec.writingFsrsCard?.reps ?? 0) > 0 ||
      Boolean(rec.lastWrittenAt) ||
      Boolean(rec.hanziDrill?.recallAt)
    ) {
      writtenCount += 1;
    }
    if (computeHanziMastery(rec).tier === 'mastered') {
      masteredCount += 1;
    }
  }
  const writeTotal = writableIds.length;
  const writeStatus: StepStatus =
    writeTotal === 0
      ? 'not-applicable'
      : writtenCount === writeTotal
        ? 'complete'
        : writtenCount > 0
          ? 'in-progress'
          : 'available';
  const writeSeal =
    writeTotal > 0 && masteredCount === writeTotal
      ? '写会'
      : writtenCount > 0
        ? '已练'
        : undefined;

  const writeStep: StepEvidence = {
    step: 'write',
    label: 'Write & Recall',
    zhLabel: '书写',
    status: writeStatus,
    ...(writeTotal > 0 ? { completedCount: writtenCount, totalCount: writeTotal } : {}),
    recommended: false,
    detail:
      writeTotal === 0
        ? 'No writing characters in this lesson.'
        : masteredCount > 0
          ? `${writtenCount}/${writeTotal} written · ${masteredCount} mastered`
          : `${writtenCount}/${writeTotal} written`,
    ctaLabel: 'Practice writing',
    ...(writeSeal ? { sealLabel: writeSeal } : {}),
  };

  // 4. Output (Book 5 Workshop only; exact lessonId matching, active non-deleted non-empty zaoju)
  const outputApplicable = !isFoundation && context.hasFullWorkshop;
  const zaojuCount = outputApplicable
    ? zaojuEntries.filter(
        (entry) =>
          !entry.deletedAt &&
          entry.lessonId === context.canonicalLessonId &&
          entry.input.trim().length > 0
      ).length
    : 0;
  const speakingCount = outputApplicable
    ? hasExactSpeakingLog(logs, context.canonicalLessonId)
    : 0;
  const outputComplete = zaojuCount > 0 || speakingCount > 0;

  const outputStep: StepEvidence = {
    step: 'output',
    label: 'Output',
    zhLabel: '运用',
    status: !outputApplicable ? 'not-applicable' : outputComplete ? 'complete' : 'available',
    ...(outputApplicable
      ? {
          completedCount: outputComplete ? 1 : 0,
          totalCount: 1,
        }
      : {}),
    recommended: false,
    detail: !outputApplicable
      ? 'Available in Book 5 Workshop.'
      : outputComplete
        ? [
            zaojuCount > 0 ? `${zaojuCount} ${zaojuCount === 1 ? 'sentence' : 'sentences'}` : null,
            speakingCount > 0
              ? `${speakingCount} speaking ${speakingCount === 1 ? 'prompt' : 'prompts'}`
              : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : 'Write a 造句 sentence or complete a speaking prompt',
    ctaLabel: outputApplicable ? 'Open Workshop' : 'Book 5 only',
    ...(outputApplicable && outputComplete ? { sealLabel: '已练' } : {}),
  };

  // 5. Quiz (exact quizId equality; local meaning drills never count)
  const matchingAttempts = quizAttempts.filter((a) => a.quizId === context.canonicalQuizId);
  const attemptCount = matchingAttempts.length;
  const bestScore =
    attemptCount > 0 ? Math.max(...matchingAttempts.map((a) => a.scorePct)) : null;

  const quizStep: StepEvidence = {
    step: 'quiz',
    label: 'Quiz',
    zhLabel: '自测',
    status: attemptCount > 0 ? 'complete' : 'available',
    completedCount: attemptCount > 0 ? 1 : 0,
    totalCount: 1,
    recommended: false,
    detail:
      bestScore !== null
        ? `Best ${Math.round(bestScore)}% · ${attemptCount} ${attemptCount === 1 ? 'attempt' : 'attempts'}`
        : 'Take the official lesson quiz',
    ctaLabel: attemptCount > 0 ? 'Retake quiz' : 'Take quiz',
    ...(bestScore !== null ? { sealLabel: bestScore >= 80 ? '优秀' : '完成' } : {}),
  };

  // 6. Review (enrollment alone is not review completion)
  const enrollableIds = dedupeStrings(context.enrollableLexemeIds);
  let enrolledCount = 0;
  let reviewedCount = 0;
  for (const id of enrollableIds) {
    const rec = recordMap.get(id);
    if (!rec || rec.quarantined) continue;
    enrolledCount += 1;
    if ((rec.fsrsCard?.reps ?? 0) > 0) {
      reviewedCount += 1;
    }
  }
  const enrollTotal = enrollableIds.length;
  const missingCount = enrollTotal - enrolledCount;
  const reviewStatus: StepStatus =
    enrollTotal === 0
      ? 'not-applicable'
      : missingCount > 0
        ? 'available'
        : reviewedCount === enrollTotal
          ? 'complete'
          : 'in-progress';

  const reviewStep: StepEvidence = {
    step: 'review',
    label: 'Review',
    zhLabel: '复习',
    status: reviewStatus,
    ...(enrollTotal > 0 ? { completedCount: reviewedCount, totalCount: enrollTotal } : {}),
    recommended: false,
    detail:
      enrollTotal === 0
        ? 'No review cards in this lesson.'
        : missingCount > 0
          ? `${enrolledCount}/${enrollTotal} in review · Add ${missingCount} remaining ${missingCount === 1 ? 'word' : 'words'} to Review`
          : reviewedCount === enrollTotal
            ? `${reviewedCount}/${enrollTotal} reviewed`
            : `${enrolledCount}/${enrollTotal} in review · ${reviewedCount} reviewed`,
    ctaLabel: missingCount > 0 ? 'Add to Review' : 'Open Review',
  };

  const steps: Record<StudyStep, StepEvidence> = {
    prepare: prepareStep,
    'read-listen': readListenStep,
    write: writeStep,
    output: outputStep,
    quiz: quizStep,
    review: reviewStep,
  };

  const orderedSteps: StepEvidence[] = [
    prepareStep,
    readListenStep,
    writeStep,
    outputStep,
    quizStep,
    reviewStep,
  ];

  const coreComplete =
    readListenStep.status === 'complete' &&
    (writeStep.status === 'complete' || writeStep.status === 'not-applicable') &&
    quizStep.status === 'complete' &&
    (!outputApplicable || outputStep.status === 'complete');

  return {
    bookId: context.bookId,
    lessonNumber: context.lessonNumber,
    canonicalLessonId: context.canonicalLessonId,
    canonicalQuizId: context.canonicalQuizId,
    steps,
    orderedSteps,
    prepare: {
      knownCount,
      needsReviewCount,
      unknownCount,
      totalCount: prepTotal,
    },
    readListen: {
      readComplete,
      listenSentencesCount,
      listenComplete,
      totalSentences,
    },
    write: {
      writtenCount,
      masteredCount,
      totalCount: writeTotal,
    },
    output: {
      applicable: outputApplicable,
      zaojuCount,
      speakingCount,
    },
    quiz: {
      attemptCount,
      bestScore,
    },
    review: {
      enrolledCount,
      reviewedCount,
      missingCount,
      totalCount: enrollTotal,
    },
    coreComplete,
  };
}

/**
 * Returns true when a specific volume has exact attributable meaningful activity
 * (used for earned-only `开卷` seal gating on Today). Never infers from shared characters
 * or untouched seed records.
 */
export function hasBookMeaningfulActivity(bookId: BookId, data: BookActivityData): boolean {
  for (const attempt of data.quizAttempts ?? []) {
    if (resolveQuizBook(attempt.quizId) === bookId) return true;
  }

  for (const log of data.logs ?? []) {
    if (isHanziStageLog(log)) continue;
    const guidedLesson = getGuidedActivityLessonId(log);
    if (guidedLesson && parseCanonicalLessonId(guidedLesson, 'b5').bookId === bookId) return true;
    const readMatch = /^read-complete-(b[1-5]-lesson-\d+|lesson-\d+)$/i.exec(log.lexemeId);
    if (readMatch && parseCanonicalLessonId(readMatch[1], 'b5').bookId === bookId) {
      return true;
    }
    const listenMatch = /^listen-complete-(b[1-5]-lesson-\d+|lesson-\d+)$/i.exec(log.lexemeId);
    if (listenMatch && parseCanonicalLessonId(listenMatch[1], 'b5').bookId === bookId) {
      return true;
    }
    if (bookId === 'b5') {
      if (/^zaoju-lesson-\d+$/i.test(log.lexemeId) || /^speak-lesson-\d+-\d+$/i.test(log.lexemeId)) {
        return true;
      }
    }
  }

  if (bookId === 'b5') {
    for (const entry of data.zaojuEntries ?? []) {
      if (entry.deletedAt || entry.input.trim().length === 0) continue;
      if (parseCanonicalLessonId(entry.lessonId, 'b5').bookId === 'b5') return true;
    }
  }

  return false;
}
