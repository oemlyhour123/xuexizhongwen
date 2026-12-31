import type { BookId } from '../types/curriculum.ts';
import { isValidBookId } from '../data/bookCatalog.ts';
import type { PrereqStatusRecord, ZaojuEntry } from './db.ts';
import type { ReviewLogEntry, StudyRecord } from './fsrs.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';
import { isHanziStageLog } from './hanziGuidedPractice.ts';
import { getGuidedActivityLessonId } from './studyActivity.ts';
import { resolveCanonicalRoute } from './router.ts';
import {
  getLessonStudyContext,
  parseCanonicalLessonId,
  resolveQuizBook,
} from './studyContext.ts';

export interface BookPreferenceV1 {
  version: 1;
  activeBook: BookId;
  lastLessonByBook: Partial<Record<BookId, number>>;
}

export type BootResolutionResult =
  | {
      kind: 'route';
      bookId: BookId;
      lessonNumber?: number;
      source: 'url' | 'legacy-quiz' | 'preference' | 'inferred';
    }
  | {
      kind: 'chooser';
      suggestedBook?: BookId;
      reason: 'clean' | 'ambiguous';
    };

export interface LearnerActivitySnapshot {
  records?: readonly StudyRecord[];
  logs?: readonly ReviewLogEntry[];
  quizAttempts?: readonly QuizAttemptRecord[];
  zaojuEntries?: readonly ZaojuEntry[];
  prereqs?: readonly PrereqStatusRecord[];
}

export interface ResolveBootBookContextParams extends LearnerActivitySnapshot {
  pathname: string;
  search?: string;
  ownerScope: string;
  preference?: BookPreferenceV1 | null;
  storage?: Pick<Storage, 'getItem'> | null;
}

const BOOK_PREF_KEY_PREFIX = 'zhongwen_studio_book_pref_v1:';
const memoryPreferenceFallback = new Map<string, BookPreferenceV1>();

let cachedBook5Lesson1EnrollableSet: ReadonlySet<string> | null = null;

function getBook5Lesson1EnrollableSet(): ReadonlySet<string> {
  if (!cachedBook5Lesson1EnrollableSet) {
    cachedBook5Lesson1EnrollableSet = new Set(
      getLessonStudyContext('b5', 1).enrollableLexemeIds
    );
  }
  return cachedBook5Lesson1EnrollableSet;
}

function clampLessonNumber(value: number): number {
  const truncated = Math.floor(value);
  if (truncated < 1) return 1;
  if (truncated > 12) return 12;
  return truncated;
}

function clonePreference(pref: BookPreferenceV1): BookPreferenceV1 {
  return {
    version: 1,
    activeBook: pref.activeBook,
    lastLessonByBook: { ...pref.lastLessonByBook },
  };
}

function normalizeBookPreference(raw: unknown): BookPreferenceV1 | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Record<string, unknown>;
  if (candidate.version !== 1) return null;
  if (typeof candidate.activeBook !== 'string' || !isValidBookId(candidate.activeBook)) {
    return null;
  }

  const lastLessonByBook: Partial<Record<BookId, number>> = {};
  if (
    candidate.lastLessonByBook &&
    typeof candidate.lastLessonByBook === 'object' &&
    !Array.isArray(candidate.lastLessonByBook)
  ) {
    for (const [key, val] of Object.entries(candidate.lastLessonByBook)) {
      if (!isValidBookId(key)) continue;
      if (typeof val !== 'number' || !Number.isFinite(val)) continue;
      lastLessonByBook[key] = clampLessonNumber(val);
    }
  }

  return {
    version: 1,
    activeBook: candidate.activeBook,
    lastLessonByBook,
  };
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function getBookPreferenceOwnerScope(userId?: string | null): string {
  const trimmed = typeof userId === 'string' ? userId.trim() : '';
  return trimmed ? `user:${trimmed}` : 'guest';
}

export function getBookPreferenceStorageKey(ownerScope: string): string {
  return `${BOOK_PREF_KEY_PREFIX}${ownerScope}`;
}

export function readBookPreference(
  ownerScope: string,
  storage?: Pick<Storage, 'getItem'> | null
): BookPreferenceV1 | null {
  const key = getBookPreferenceStorageKey(ownerScope);
  const store = storage === undefined ? getDefaultStorage() : storage;

  if (!store) {
    const fallback = memoryPreferenceFallback.get(key);
    return fallback ? clonePreference(fallback) : null;
  }

  try {
    const raw = store.getItem(key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as unknown;
    return normalizeBookPreference(parsed);
  } catch {
    const fallback = memoryPreferenceFallback.get(key);
    return fallback ? clonePreference(fallback) : null;
  }
}

export function writeBookPreference(
  ownerScope: string,
  pref: BookPreferenceV1,
  storage?: Pick<Storage, 'setItem'> | null
): boolean {
  const normalized = normalizeBookPreference(pref);
  if (!normalized) return false;

  const key = getBookPreferenceStorageKey(ownerScope);
  memoryPreferenceFallback.set(key, clonePreference(normalized));

  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return false;

  try {
    store.setItem(key, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function clearBookPreference(
  ownerScope: string,
  storage?: Pick<Storage, 'removeItem'> | null
): void {
  const key = getBookPreferenceStorageKey(ownerScope);
  memoryPreferenceFallback.delete(key);

  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;

  try {
    store.removeItem(key);
  } catch {
    // Ignore storage removal errors (private mode / blocked storage).
  }
}

export function updateActiveBookPreference(
  ownerScope: string,
  bookId: BookId,
  lessonNumber?: number,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
): BookPreferenceV1 | null {
  if (!isValidBookId(bookId)) return null;

  const existing = readBookPreference(ownerScope, storage);
  const nextLastLessons: Partial<Record<BookId, number>> = {
    ...(existing?.lastLessonByBook ?? {}),
  };

  if (typeof lessonNumber === 'number' && Number.isFinite(lessonNumber)) {
    nextLastLessons[bookId] = clampLessonNumber(lessonNumber);
  }

  const next: BookPreferenceV1 = {
    version: 1,
    activeBook: bookId,
    lastLessonByBook: nextLastLessons,
  };

  writeBookPreference(ownerScope, next, storage);
  return clonePreference(next);
}

function isRecordMeaningful(rec: StudyRecord): boolean {
  return (
    (rec.fsrsCard?.reps ?? 0) > 0 ||
    (rec.lapses ?? 0) > 0 ||
    Boolean(rec.lastReviewedAt) ||
    Boolean(rec.lastWrittenAt) ||
    Boolean(rec.requestedReviewAt) ||
    Boolean(rec.writingFsrsCard) ||
    (rec.tapCount ?? 0) > 0
  );
}

/**
 * Detects untouched legacy Book 5 Lesson 1 auto-seed records without deleting them.
 */
export function isSeedOnlyStudyRecords(
  records: readonly StudyRecord[],
  logs: readonly ReviewLogEntry[]
): boolean {
  if (records.length === 0 || logs.length > 0) return false;
  const b5Lesson1Set = getBook5Lesson1EnrollableSet();
  return records.every(
    (rec) => b5Lesson1Set.has(rec.lexemeId) && !isRecordMeaningful(rec)
  );
}

/**
 * Returns true when the learner has real historical activity beyond untouched
 * legacy Book 5 Lesson 1 seed rows and soft-deleted zaoju entries.
 */
export function hasMeaningfulLearnerActivity(data: LearnerActivitySnapshot): boolean {
  const records = data.records ?? [];
  const logs = data.logs ?? [];
  const quizAttempts = data.quizAttempts ?? [];
  const zaojuEntries = data.zaojuEntries ?? [];
  const prereqs = data.prereqs ?? [];

  if (logs.length > 0) return true;
  if (quizAttempts.length > 0) return true;
  if (zaojuEntries.some((entry) => !entry.deletedAt && entry.input.trim().length > 0)) {
    return true;
  }
  if (prereqs.some((item) => item.status !== 'unknown')) return true;
  if (records.length > 0 && !isSeedOnlyStudyRecords(records, logs)) {
    return records.some(isRecordMeaningful);
  }
  return false;
}

function parseTimestamp(iso: string | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function extractLessonNumberFromQuizId(quizId: string): number | undefined {
  const match = /^(?:b[1-5]-)?lesson-(\d+)$/i.exec(quizId.trim());
  if (!match) return undefined;
  return clampLessonNumber(Number.parseInt(match[1], 10));
}

function extractLessonNumberFromRoute(lessonId: string | undefined): number | undefined {
  if (!lessonId) return undefined;
  const match = /(\d+)/.exec(lessonId);
  if (!match) return undefined;
  return clampLessonNumber(Number.parseInt(match[1], 10));
}

function attributeExplicitLog(
  lexemeId: string
): { bookId: BookId; lessonNumber?: number } | null {
  const readMatch = /^read-complete-(b[1-5]-lesson-\d+|lesson-\d+)$/i.exec(lexemeId);
  if (readMatch) {
    const parsed = parseCanonicalLessonId(readMatch[1], 'b5');
    return { bookId: parsed.bookId, lessonNumber: parsed.lessonNumber };
  }

  const listenMatch = /^listen-complete-(b[1-5]-lesson-\d+|lesson-\d+)$/i.exec(lexemeId);
  if (listenMatch) {
    const parsed = parseCanonicalLessonId(listenMatch[1], 'b5');
    return { bookId: parsed.bookId, lessonNumber: parsed.lessonNumber };
  }

  const zaojuMatch = /^zaoju-(lesson-\d+)$/i.exec(lexemeId);
  if (zaojuMatch) {
    const parsed = parseCanonicalLessonId(zaojuMatch[1], 'b5');
    return { bookId: 'b5', lessonNumber: parsed.lessonNumber };
  }

  const speakMatch = /^speak-(lesson-\d+)-\d+$/i.exec(lexemeId);
  if (speakMatch) {
    const parsed = parseCanonicalLessonId(speakMatch[1], 'b5');
    return { bookId: 'b5', lessonNumber: parsed.lessonNumber };
  }

  return null;
}

interface BookAttributionStats {
  count: number;
  latestTs: number;
  latestLesson?: number;
}

/**
 * Resolves the initial book context at boot following the exact 6-step priority:
 * 1. Explicit valid book URL
 * 2. Legacy quiz URL with identifiable book
 * 3. Valid persisted BookPreferenceV1 for settled owner
 * 4. Unambiguous meaningful historical activity with reliable book attribution
 * 5. Ambiguous meaningful activity → chooser with optional suggestedBook
 * 6. Clean profile → chooser with no preselected volume
 */
export function resolveBootBookContext(
  params: ResolveBootBookContextParams
): BootResolutionResult {
  const resolvedRoute = resolveCanonicalRoute(params.pathname, params.search ?? '');

  // 1. Explicit valid book URL
  if (
    !resolvedRoute.invalidRoute &&
    resolvedRoute.explicitBook &&
    isValidBookId(resolvedRoute.route.bookId)
  ) {
    const lessonNumber =
      extractLessonNumberFromRoute(resolvedRoute.route.lessonId) ??
      (resolvedRoute.route.quizId
        ? extractLessonNumberFromQuizId(resolvedRoute.route.quizId)
        : undefined);
    return {
      kind: 'route',
      bookId: resolvedRoute.route.bookId,
      ...(lessonNumber !== undefined ? { lessonNumber } : {}),
      source: 'url',
    };
  }

  // 2. Legacy quiz URL with identifiable book (e.g. /b5/quiz?book=2, /b5/quiz/b2-lesson-5)
  if (
    !resolvedRoute.invalidRoute &&
    resolvedRoute.wasLegacyAlias &&
    resolvedRoute.route.tab === 'quiz' &&
    isValidBookId(resolvedRoute.route.bookId)
  ) {
    const lessonNumber = resolvedRoute.route.quizId
      ? extractLessonNumberFromQuizId(resolvedRoute.route.quizId)
      : undefined;
    return {
      kind: 'route',
      bookId: resolvedRoute.route.bookId,
      ...(lessonNumber !== undefined ? { lessonNumber } : {}),
      source: 'legacy-quiz',
    };
  }

  // 3. Valid persisted preference for settled owner
  const pref =
    params.preference !== undefined
      ? normalizeBookPreference(params.preference)
      : readBookPreference(params.ownerScope, params.storage);
  if (pref) {
    return {
      kind: 'route',
      bookId: pref.activeBook,
      lessonNumber: pref.lastLessonByBook[pref.activeBook] ?? 1,
      source: 'preference',
    };
  }

  // 6 (early exit): Clean profile with no meaningful historical activity
  if (!hasMeaningfulLearnerActivity(params)) {
    return { kind: 'chooser', reason: 'clean' };
  }

  // 4 & 5: Attribute meaningful activity strictly without guessing from shared characters
  const statsByBook = new Map<BookId, BookAttributionStats>();
  const recordEvidence = (bookId: BookId, ts: number, lessonNumber?: number) => {
    const prev = statsByBook.get(bookId) ?? { count: 0, latestTs: -1 };
    prev.count += 1;
    if (ts > prev.latestTs || (ts === prev.latestTs && lessonNumber !== undefined)) {
      prev.latestTs = ts;
      if (lessonNumber !== undefined) {
        prev.latestLesson = lessonNumber;
      }
    }
    statsByBook.set(bookId, prev);
  };

  for (const attempt of params.quizAttempts ?? []) {
    const bookId = resolveQuizBook(attempt.quizId);
    if (!bookId) continue;
    recordEvidence(
      bookId,
      parseTimestamp(attempt.takenAt),
      extractLessonNumberFromQuizId(attempt.quizId)
    );
  }

  for (const log of params.logs ?? []) {
    if (isHanziStageLog(log)) continue;
    const guidedLesson = getGuidedActivityLessonId(log);
    const attr = guidedLesson ? parseCanonicalLessonId(guidedLesson, 'b5') : attributeExplicitLog(log.lexemeId);
    if (!attr) continue;
    recordEvidence(attr.bookId, parseTimestamp(log.timestamp), attr.lessonNumber);
  }

  for (const entry of params.zaojuEntries ?? []) {
    if (entry.deletedAt || entry.input.trim().length === 0) continue;
    const parsed = parseCanonicalLessonId(entry.lessonId, 'b5');
    recordEvidence(
      parsed.bookId,
      parseTimestamp(entry.updatedAt ?? entry.createdAt),
      parsed.lessonNumber
    );
  }

  // 4. Unambiguous single-book attribution
  if (statsByBook.size === 1) {
    const [[onlyBook, stats]] = [...statsByBook.entries()];
    return {
      kind: 'route',
      bookId: onlyBook,
      ...(stats.latestLesson !== undefined ? { lessonNumber: stats.latestLesson } : {}),
      source: 'inferred',
    };
  }

  // 5. Ambiguous activity across multiple books (or unattributable prereq/shared-char-only activity)
  if (statsByBook.size > 1) {
    const ranked = [...statsByBook.entries()].sort((a, b) => {
      if (b[1].latestTs !== a[1].latestTs) return b[1].latestTs - a[1].latestTs;
      return b[1].count - a[1].count;
    });
    return {
      kind: 'chooser',
      suggestedBook: ranked[0][0],
      reason: 'ambiguous',
    };
  }

  return { kind: 'chooser', reason: 'ambiguous' };
}
