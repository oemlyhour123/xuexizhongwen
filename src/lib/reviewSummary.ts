import type { BookId } from '../types/curriculum.ts';
import {
  buildUnifiedQueue,
  isSameLocalDay,
  reviveFsrsCard,
  State,
  type QueueConfig,
  type ReviewLogEntry,
  type StudyRecord,
} from './fsrs.ts';
import {
  getBookUnitSummaries,
  getUnitLessonIds,
  type LessonStudyContext,
  type StudyUnitNumber,
} from './studyContext.ts';

export type EnrollmentStatus = 'added' | 'already-enrolled' | 'unavailable' | 'error';

export interface EnrollmentOutcome {
  status: EnrollmentStatus;
  added: number;
  error?: string;
}

export interface GlobalReviewSummaryParams {
  records: StudyRecord[];
  logs: readonly ReviewLogEntry[];
  config: QueueConfig;
  now: Date;
  isPlayable?: (lexemeId: string) => boolean;
  isWritable?: (lexemeId: string) => boolean;
}

export interface GlobalReviewSummary {
  /** Total recognition queue items available right now (due + capped new). */
  recognitionDueNow: number;
  /** Recognition cards that are already due reviews / learning steps (not State.New). */
  recognitionReviewDueNow: number;
  /** New recognition cards available within today's new-card budget. */
  recognitionNewAvailable: number;
  /** Total writing queue items available right now (due + capped new). */
  writingDueNow: number;
  /** Writing cards that are already due reviews / learning steps (not State.New). */
  writingReviewDueNow: number;
  /** New writing cards available within today's new-card budget. */
  writingNewAvailable: number;
  /** Deduplicated unified session count matching ReviewPage and shell badge. */
  totalDueNow: number;
  /** Deduplicated new cards available across the unified queue. */
  newAvailableCount: number;
  /** Uncapped recognition backlog overflow deferred to future days. */
  backlogOverflow: number;
  /** Uncapped writing backlog overflow deferred to future days. */
  writingBacklogOverflow: number;
  /** Earliest strictly future learning/relearning step timestamp (> now.getTime()) across both tracks. */
  futureNextDueAt: number | null;
  /** True when zero cards are due now but a same-day learning/relearning step is scheduled later. */
  isWaitingForNextStep: boolean;
  /** Count of actual review log entries recorded on the same local calendar day as `now`. */
  todayReviewedCount: number;
  /** Count of recognition cards reviewed today (by `lastReviewedAt`). */
  recognitionReviewedTodayCount: number;
  /** Count of writing cards practiced today (by `lastWrittenAt`). */
  writingReviewedTodayCount: number;
  /** True only when verified review activity happened today and zero due/waiting items remain across both tracks. */
  canShowTodayCompleteSeal: boolean;
}

export interface LessonEnrollmentSummary {
  context: LessonStudyContext;
  enrolledCount: number;
  totalCount: number;
  unenrolledCount: number;
}

export interface UnitEnrollmentSummary {
  unitNumber: StudyUnitNumber;
  title: string;
  lessons: LessonEnrollmentSummary[];
  unenrolledLessons: LessonEnrollmentSummary[];
  enrolledCount: number;
  totalCount: number;
  unenrolledCount: number;
}

export interface BookEnrollmentSummary {
  bookId: BookId;
  units: UnitEnrollmentSummary[];
  unenrolledUnits: UnitEnrollmentSummary[];
  enrolledCount: number;
  totalCount: number;
  unenrolledCount: number;
}

/**
 * Matches non-FSRS activity logs written by Reader, LessonStudio, HanziLab,
 * Workshop, SpeakingWorkshop, and QuizPage so `todayReviewedCount` counts
 * actual review activity only.
 */
const SYNTHETIC_ACTIVITY_PREFIX_RE = /^(?:read|listen|shadow|rec|speak|zaoju|py|poly|quiz)-/i;

function isActualReviewLog(
  log: ReviewLogEntry,
  isPlayable?: (lexemeId: string) => boolean
): boolean {
  if (!log || typeof log.lexemeId !== 'string' || !log.lexemeId) return false;
  if (SYNTHETIC_ACTIVITY_PREFIX_RE.test(log.lexemeId)) return false;
  if (isPlayable && !isPlayable(log.lexemeId)) return false;
  return true;
}

function isValidSameLocalDay(isoOrDate: string | Date | undefined, now: Date): boolean {
  if (!isoOrDate) return false;
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return false;
  return isSameLocalDay(d, now);
}

/**
 * Single pure review summary wrapping `buildUnifiedQueue` (`buildDailyQueue` + `buildWritingQueue`)
 * with one shared `now` clock so the shell badge, Dashboard, and ReviewPage always agree.
 */
export function buildGlobalReviewSummary({
  records,
  logs,
  config,
  now,
  isPlayable,
  isWritable,
}: GlobalReviewSummaryParams): GlobalReviewSummary {
  const unified = buildUnifiedQueue(records, config, now, isWritable, isPlayable);
  const daily = unified.recognitionQueue;
  const writing = unified.writingQueue;

  let recognitionNewAvailable = 0;
  for (const rec of daily.queue) {
    if (reviveFsrsCard(rec.fsrsCard).state === State.New) {
      recognitionNewAvailable += 1;
    }
  }
  const recognitionDueNow = daily.queue.length;
  const recognitionReviewDueNow = recognitionDueNow - recognitionNewAvailable;

  let writingNewAvailable = 0;
  for (const rec of writing.queue) {
    if (
      !rec.writingFsrsCard ||
      reviveFsrsCard(rec.writingFsrsCard).state === State.New
    ) {
      writingNewAvailable += 1;
    }
  }
  const writingDueNow = writing.queue.length;
  const writingReviewDueNow = writingDueNow - writingNewAvailable;

  let newAvailableCount = 0;
  for (const item of unified.items) {
    const isNew =
      item.track === 'writing'
        ? !item.record.writingFsrsCard ||
          reviveFsrsCard(item.record.writingFsrsCard).state === State.New
        : reviveFsrsCard(item.record.fsrsCard).state === State.New;
    if (isNew) newAvailableCount += 1;
  }

  const totalDueNow = unified.items.length;

  const nowMs = now.getTime();
  const futureCandidates: number[] = [];
  for (const iso of [daily.nextDueAt, writing.nextDueAt]) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms) && ms > nowMs) {
      futureCandidates.push(ms);
    }
  }
  const futureNextDueAt =
    futureCandidates.length > 0 ? Math.min(...futureCandidates) : null;
  const isWaitingForNextStep = totalDueNow === 0 && futureNextDueAt !== null;

  let todayReviewedCount = 0;
  for (const log of logs) {
    if (
      isActualReviewLog(log, isPlayable) &&
      isValidSameLocalDay(log.timestamp, now)
    ) {
      todayReviewedCount += 1;
    }
  }

  const canShowTodayCompleteSeal =
    todayReviewedCount > 0 && totalDueNow === 0 && !isWaitingForNextStep;

  return {
    recognitionDueNow,
    recognitionReviewDueNow,
    recognitionNewAvailable,
    writingDueNow,
    writingReviewDueNow,
    writingNewAvailable,
    totalDueNow,
    newAvailableCount,
    backlogOverflow: daily.backlogOverflow,
    writingBacklogOverflow: writing.backlogOverflow,
    futureNextDueAt,
    isWaitingForNextStep,
    todayReviewedCount,
    recognitionReviewedTodayCount: daily.reviewedTodayCount,
    writingReviewedTodayCount: writing.reviewedTodayCount,
    canShowTodayCompleteSeal,
  };
}

/**
 * Computes per-unit and per-lesson canonical enrollment counts (excluding quarantined
 * records) for ANY volume (`b1`..`b5`).
 */
export function getActiveBookEnrollmentSummary(
  bookId: BookId,
  records: readonly StudyRecord[]
): BookEnrollmentSummary {
  const enrolledIds = new Set<string>();
  for (const rec of records) {
    if (!rec.quarantined) {
      enrolledIds.add(rec.lexemeId);
    }
  }

  const unitSummaries = getBookUnitSummaries(bookId);
  let bookEnrolled = 0;
  let bookTotal = 0;

  const units: UnitEnrollmentSummary[] = unitSummaries.map((unit) => {
    let unitEnrolled = 0;
    let unitTotal = 0;

    const lessons: LessonEnrollmentSummary[] = unit.lessons.map((ctx) => {
      const totalCount = ctx.enrollableLexemeIds.length;
      const enrolledCount = ctx.enrollableLexemeIds.filter((id) =>
        enrolledIds.has(id)
      ).length;
      unitEnrolled += enrolledCount;
      unitTotal += totalCount;
      return {
        context: ctx,
        enrolledCount,
        totalCount,
        unenrolledCount: totalCount - enrolledCount,
      };
    });

    bookEnrolled += unitEnrolled;
    bookTotal += unitTotal;

    const unenrolledLessons = lessons.filter((l) => l.unenrolledCount > 0);
    return {
      unitNumber: unit.unitNumber,
      title: unit.title,
      lessons,
      unenrolledLessons,
      enrolledCount: unitEnrolled,
      totalCount: unitTotal,
      unenrolledCount: unitTotal - unitEnrolled,
    };
  });

  return {
    bookId,
    units,
    unenrolledUnits: units.filter((u) => u.unenrolledCount > 0),
    enrolledCount: bookEnrolled,
    totalCount: bookTotal,
    unenrolledCount: bookTotal - bookEnrolled,
  };
}

/**
 * Pure, Node-testable helper that enrolls all 3 canonical lessons of a unit
 * (`b{1..4}-lesson-N` for Foundation, `lesson-N` for Book 5) using the injected
 * per-lesson enrollment function.
 */
export async function enrollBookUnitWith(
  bookId: BookId,
  unitNumber: StudyUnitNumber,
  enrollLessonFn: (lessonId: string) => Promise<number>
): Promise<number> {
  const lessonIds = getUnitLessonIds(bookId, unitNumber);
  let totalAdded = 0;
  for (const id of lessonIds) {
    totalAdded += await enrollLessonFn(id);
  }
  return totalAdded;
}

export const enrollBookUnitIntoFsrs = enrollBookUnitWith;

/**
 * Normalizes awaited callback results (`EnrollmentOutcome | number | void`) into
 * a consistent `EnrollmentOutcome` so callers never misreport enrollment state.
 */
export function normalizeEnrollmentOutcome(
  result: EnrollmentOutcome | number | void,
  unavailableMessage?: string
): EnrollmentOutcome {
  if (result && typeof result === 'object' && 'status' in result) {
    return result;
  }
  if (typeof result === 'number') {
    if (result > 0) return { status: 'added', added: result };
    return unavailableMessage
      ? { status: 'unavailable', added: 0, error: unavailableMessage }
      : { status: 'already-enrolled', added: 0 };
  }
  return { status: 'already-enrolled', added: 0 };
}
