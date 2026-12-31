import type { BookId } from '../types/curriculum.ts';
import { getBookNumberFromId, getBookVolumeMeta } from '../data/bookCatalog.ts';
import { getLessonStudyContext } from './studyContext.ts';
import type { ReviewLogEntry, StudyRecord } from './fsrs.ts';
import type { PrereqStatusRecord, ZaojuEntry } from './db.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';
import { isRecognitionMastered, isWritingMastered, parseHanziStageLogKey } from './hanziGuidedPractice.ts';

const NO_BOOK_LABEL = 'Choose a textbook';
const NO_LESSON_LABEL = 'No lesson selected';

export interface StudyDataSummary {
  currentBookLabel: string;
  currentLessonLabel: string;
  hasChosenBook: boolean;
  fsrsEnrolledCount: number;
  quarantinedCount: number;
  recognitionMasteredCount: number;
  writingMasteredCount: number;
  prereqsCheckedCount: number;
  prereqsKnownCount: number;
  quizAttemptsCount: number;
  activeZaojuCount: number;
  activityLogCount: number;
}

export interface ComputeStudyDataSummaryInput {
  activeBookId?: BookId;
  activeLessonNumber?: number;
  hasChosenBook: boolean;
  records: readonly StudyRecord[];
  prereqs: readonly PrereqStatusRecord[];
  quizAttempts: readonly QuizAttemptRecord[];
  zaojuEntries: readonly ZaojuEntry[];
  logs: readonly ReviewLogEntry[];
}

/**
 * Pure, DOM-free summary of the learner's study data for the Account &
 * Study Data screen. Deduplicates records and prereqs by their natural keys
 * so duplicate rows can never inflate counts, and never labels every
 * activity log entry as a flashcard review.
 */
export function computeStudyDataSummary(input: ComputeStudyDataSummaryInput): StudyDataSummary {
  const {
    activeBookId,
    activeLessonNumber,
    hasChosenBook,
    records,
    prereqs,
    quizAttempts,
    zaojuEntries,
    logs,
  } = input;

  const bookChosen = Boolean(hasChosenBook && activeBookId);

  let currentBookLabel = NO_BOOK_LABEL;
  let currentLessonLabel = NO_LESSON_LABEL;

  if (bookChosen && activeBookId) {
    const bookMeta = getBookVolumeMeta(getBookNumberFromId(activeBookId));
    const lessonContext = getLessonStudyContext(activeBookId, activeLessonNumber ?? 1);
    const lessonTitle = lessonContext.titleZh.trim();

    currentBookLabel = `${bookMeta.titleEn} · ${bookMeta.titleZh}`;
    currentLessonLabel = lessonTitle
      ? `Lesson ${lessonContext.lessonNumber} · ${lessonTitle}`
      : `Lesson ${lessonContext.lessonNumber}`;
  }

  // Deduplicate by lexemeId; if duplicates exist, the last entry wins cleanly.
  const uniqueRecords = new Map<string, StudyRecord>();
  for (const record of records) {
    uniqueRecords.set(record.lexemeId, record);
  }

  let quarantinedCount = 0;
  let fsrsEnrolledCount = 0;
  let recognitionMasteredCount = 0;
  let writingMasteredCount = 0;

  const writingLogs = new Map<string, ReviewLogEntry[]>();
  for (const log of logs) {
    const stage = parseHanziStageLogKey(log.lexemeId);
    if (!stage) continue;
    const entries = writingLogs.get(stage.lexemeId);
    if (entries) entries.push(log);
    else writingLogs.set(stage.lexemeId, [log]);
  }
  for (const record of uniqueRecords.values()) {
    if (record.quarantined) {
      quarantinedCount += 1;
      continue;
    }

    fsrsEnrolledCount += 1;
    if (isRecognitionMastered(record)) recognitionMasteredCount += 1;
    if (isWritingMastered(record, writingLogs.get(record.lexemeId))) writingMasteredCount += 1;
  }

  // Deduplicate prereq statuses by character; the last entry wins cleanly.
  const uniquePrereqs = new Map<string, PrereqStatusRecord>();
  for (const prereq of prereqs) {
    uniquePrereqs.set(prereq.char, prereq);
  }

  let prereqsCheckedCount = 0;
  let prereqsKnownCount = 0;

  for (const prereq of uniquePrereqs.values()) {
    if (prereq.status === 'known' || prereq.status === 'needs-review') {
      prereqsCheckedCount += 1;
    }
    if (prereq.status === 'known') {
      prereqsKnownCount += 1;
    }
  }

  return {
    currentBookLabel,
    currentLessonLabel,
    hasChosenBook: bookChosen,
    fsrsEnrolledCount,
    quarantinedCount,
    recognitionMasteredCount,
    writingMasteredCount,
    prereqsCheckedCount,
    prereqsKnownCount,
    quizAttemptsCount: quizAttempts.length,
    activeZaojuCount: zaojuEntries.filter((entry) => !entry.deletedAt).length,
    activityLogCount: logs.length,
  };
}
