import type { BookId, BookNumber } from '../types/curriculum.ts';
import {
  getBookIdFromNumber,
  getBookNumberFromId,
  getBookVolumeMeta,
  isValidBookId,
} from '../data/bookCatalog.ts';
import {
  BOOK5_UNITS,
  LEXEME_MAP,
  PREREQS_CATALOG,
  getHanziLexemeId,
  getLessonById,
  resolveCharacterLexemeId,
} from '../data/curriculum.ts';
import {
  getBook1To4Lesson,
  getLessonBridgeStats,
  type PrereqStatus,
} from '../data/zhongwenBridge.ts';

export type StudyUnitNumber = 1 | 2 | 3 | 4;
export type LessonReadingMode = 'primer' | 'key-sentence' | 'full-reader';

export interface ParsedCanonicalLessonId {
  bookId: BookId;
  bookNumber: BookNumber;
  lessonNumber: number;
  canonicalLessonId: string;
}

export interface LessonStudyContext {
  bookId: BookId;
  bookNumber: BookNumber;
  lessonNumber: number;
  unitNumber: StudyUnitNumber;
  canonicalLessonId: string;
  canonicalQuizId: string;
  titleZh: string;
  titleEn: string;
  pinyin?: string;
  readingMode: LessonReadingMode;
  keySentence?: string;
  keySentenceEn?: string;
  hasFullWorkshop: boolean;
  hasPdfSupport: boolean;
  targetChars: string[];
  enrollableLexemeIds: string[];
  writableLexemeIds: string[];
  preparationChars: string[];
  sentenceIds: string[];
}

export interface BookUnitSummary {
  unitNumber: StudyUnitNumber;
  title: string;
  lessons: LessonStudyContext[];
  unitReviewQuizId: string;
}

const MIN_LESSON_NUMBER = 1;
const MAX_LESSON_NUMBER = 12;
const UNIT_NUMBERS: readonly StudyUnitNumber[] = [1, 2, 3, 4];
const FOUNDATION_BOOK_IDS: readonly Exclude<BookId, 'b5'>[] = ['b1', 'b2', 'b3', 'b4'];
const EMPTY_PREREQ_MAP = new Map<string, PrereqStatus>();

function clampLessonNumber(lessonNumber: number): number {
  if (!Number.isFinite(lessonNumber)) return MIN_LESSON_NUMBER;
  const intVal = Math.floor(lessonNumber);
  if (intVal < MIN_LESSON_NUMBER) return MIN_LESSON_NUMBER;
  if (intVal > MAX_LESSON_NUMBER) return MAX_LESSON_NUMBER;
  return intVal;
}

function normalizeBookId(bookId: string | null | undefined): BookId {
  return isValidBookId(bookId) ? bookId : 'b5';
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

function getUnitNumberForLesson(lessonNumber: number): StudyUnitNumber {
  const clamped = clampLessonNumber(lessonNumber);
  return (Math.floor((clamped - 1) / 3) + 1) as StudyUnitNumber;
}

/**
 * Verified canonical quiz ID → owning BookId lookup table.
 * Matches every definition in `src/data/books1to4QuizBank.ts` (68 quizzes)
 * and `src/data/quizBank.ts` (22 quizzes) without eagerly importing either bank
 * or `pinyin-pro` into lightweight shell/router bundles.
 */
const CANONICAL_QUIZ_BOOK_MAP: ReadonlyMap<string, BookId> = (() => {
  const map = new Map<string, BookId>();

  // Books 1–4: 12 lesson quizzes + 4 unit reviews + 1 volume mastery/final test each (68 total).
  for (const bookId of FOUNDATION_BOOK_IDS) {
    for (let lesson = MIN_LESSON_NUMBER; lesson <= MAX_LESSON_NUMBER; lesson += 1) {
      map.set(`${bookId}-lesson-${lesson}`, bookId);
    }
    for (const unit of UNIT_NUMBERS) {
      map.set(`${bookId}-review-${unit}`, bookId);
    }
    map.set(`${bookId}-final-test`, bookId);
  }

  // Book 5: 12 lesson quizzes + 4 unit reviews + final-review + 4 HSK unit mocks + full capstone (22 total).
  for (let lesson = MIN_LESSON_NUMBER; lesson <= MAX_LESSON_NUMBER; lesson += 1) {
    map.set(`lesson-${lesson}`, 'b5');
  }
  for (const unit of UNIT_NUMBERS) {
    map.set(`review-${unit}`, 'b5');
    map.set(`hsk-unit-${unit}`, 'b5');
  }
  map.set('final-review', 'b5');
  map.set('hsk-book5-full', 'b5');

  return map;
})();

/** Returns true for Foundation volumes (Books 1–4) and false for Full Studio (Book 5). */
export function isFoundationBook(bookId: BookId): boolean {
  return bookId !== 'b5';
}

/**
 * Returns the canonical lesson ID for FSRS enrollment, activity logs, and matching:
 * - Book 5 (`'b5'`): `'lesson-N'`
 * - Books 1–4 (`'b1'..'b4'`): `'b{1..4}-lesson-N'`
 * Never uses the legacy colon `qualifyBookId()` format.
 */
export function getCanonicalLessonId(bookId: BookId, lessonNumber: number): string {
  const clamped = clampLessonNumber(lessonNumber);
  return isFoundationBook(bookId) ? `${bookId}-lesson-${clamped}` : `lesson-${clamped}`;
}

/**
 * Parses canonical lesson IDs (`'b2-lesson-5'`, `'lesson-5'`), legacy colon IDs
 * (`'b2:lesson-5'`, read-only), or prefixed Book 5 IDs (`'b5-lesson-5'`) into a
 * normalized descriptor with `lessonNumber` clamped to `1..12`.
 */
export function parseCanonicalLessonId(
  lessonId: string,
  fallbackBookId: BookId = 'b5'
): ParsedCanonicalLessonId {
  const fallback = normalizeBookId(fallbackBookId);
  const raw = typeof lessonId === 'string' ? lessonId.trim() : '';

  // Legacy read-only colon form: 'b2:lesson-5' or 'b5:lesson-5' (or 'b2:5')
  const legacyMatch = /^b([1-5]):(?:lesson-)?(-?\d+)$/i.exec(raw);
  if (legacyMatch) {
    const bookNumber = Number(legacyMatch[1]) as BookNumber;
    const bookId = getBookIdFromNumber(bookNumber);
    const lessonNumber = clampLessonNumber(Number(legacyMatch[2]));
    return {
      bookId,
      bookNumber,
      lessonNumber,
      canonicalLessonId: getCanonicalLessonId(bookId, lessonNumber),
    };
  }

  // Canonical Foundation form (and normalized 'b5-lesson-N' alias)
  const prefixedMatch = /^b([1-5])-lesson-(-?\d+)$/i.exec(raw);
  if (prefixedMatch) {
    const bookNumber = Number(prefixedMatch[1]) as BookNumber;
    const bookId = getBookIdFromNumber(bookNumber);
    const lessonNumber = clampLessonNumber(Number(prefixedMatch[2]));
    return {
      bookId,
      bookNumber,
      lessonNumber,
      canonicalLessonId: getCanonicalLessonId(bookId, lessonNumber),
    };
  }

  // Bare Book 5 or fallback-scoped lesson ID: 'lesson-5'
  const bareMatch = /^lesson-(-?\d+)$/i.exec(raw);
  if (bareMatch) {
    const lessonNumber = clampLessonNumber(Number(bareMatch[1]));
    return {
      bookId: fallback,
      bookNumber: getBookNumberFromId(fallback),
      lessonNumber,
      canonicalLessonId: getCanonicalLessonId(fallback, lessonNumber),
    };
  }

  // Pure numeric fallback (e.g. '5') or unrecognized string → clamp with fallback book
  const numMatch = /^(-?\d+)$/.exec(raw);
  const lessonNumber = numMatch ? clampLessonNumber(Number(numMatch[1])) : MIN_LESSON_NUMBER;
  return {
    bookId: fallback,
    bookNumber: getBookNumberFromId(fallback),
    lessonNumber,
    canonicalLessonId: getCanonicalLessonId(fallback, lessonNumber),
  };
}

/**
 * Returns the verified canonical lesson quiz ID:
 * - Book 5: `'lesson-1'`..`'lesson-12'` (`src/data/quizBank.ts`)
 * - Books 1–4: `'b{1..4}-lesson-1'`..`'b{1..4}-lesson-12'` (`src/data/books1to4QuizBank.ts`)
 */
export function getCanonicalQuizId(bookId: BookId, lessonNumber: number): string {
  return getCanonicalLessonId(bookId, lessonNumber);
}

/** Returns the exact 3 canonical lesson IDs belonging to a unit (1–3, 4–6, 7–9, 10–12). */
export function getUnitLessonIds(bookId: BookId, unitNumber: StudyUnitNumber): string[] {
  const start = (unitNumber - 1) * 3 + 1;
  return [
    getCanonicalLessonId(bookId, start),
    getCanonicalLessonId(bookId, start + 1),
    getCanonicalLessonId(bookId, start + 2),
  ];
}

/**
 * Returns the verified unit review quiz ID:
 * - Book 5: `'review-1'`..`'review-4'` (`src/data/quizBank.ts`)
 * - Books 1–4: `'b{1..4}-review-1'`..`'b{1..4}-review-4'` (`src/data/books1to4QuizBank.ts`)
 */
export function getUnitReviewQuizId(bookId: BookId, unitNumber: StudyUnitNumber): string {
  return isFoundationBook(bookId) ? `${bookId}-review-${unitNumber}` : `review-${unitNumber}`;
}

/**
 * Returns the verified final review quiz ID for a volume:
 * - Book 5: `'final-review'` (`src/data/quizBank.ts`)
 * - Books 1–4: `'b{1..4}-final-test'` (`src/data/books1to4QuizBank.ts`) — Foundation volumes
 *   have no separate `final-review` quiz; their volume final/mastery test serves this role.
 */
export function getFinalReviewQuizId(bookId: BookId): string {
  return isFoundationBook(bookId) ? `${bookId}-final-test` : 'final-review';
}

/**
 * Returns the verified volume mastery/capstone quiz ID:
 * - Book 5: `'hsk-book5-full'` (`src/data/quizBank.ts`)
 * - Books 1–4: `'b{1..4}-final-test'` (`src/data/books1to4QuizBank.ts`)
 */
export function getMasteryQuizId(bookId: BookId): string {
  return getBookVolumeMeta(getBookNumberFromId(bookId)).masteryQuizId;
}

/**
 * Resolves any known canonical quiz ID across Books 1–5 to its owning `BookId`.
 * Verifies exact membership against all 68 Foundation and 22 Book 5 quiz IDs;
 * returns `null` for unknown or malformed IDs.
 */
export function resolveQuizBook(quizId: string): BookId | null {
  if (typeof quizId !== 'string') return null;
  const trimmed = quizId.trim();
  if (!trimmed) return null;
  return CANONICAL_QUIZ_BOOK_MAP.get(trimmed) ?? null;
}

/**
 * Returns the durable activity-log key marking reading completion for a lesson:
 * - Books 1–4: `'read-complete-b{1..4}-lesson-{N}'`
 * - Book 5: `'read-complete-lesson-{N}'` (unified helper matching `read-complete-${canonicalLessonId}`)
 */
export function getFoundationReadCompleteKey(bookId: BookId, lessonNumber: number): string {
  return `read-complete-${getCanonicalLessonId(bookId, lessonNumber)}`;
}

/**
 * Returns the durable activity-log key marking listening completion for a lesson:
 * - Books 1–4: `'listen-complete-b{1..4}-lesson-{N}'`
 * - Book 5: `'listen-complete-lesson-{N}'` (unified helper matching `listen-complete-${canonicalLessonId}`)
 */
export function getFoundationListenCompleteKey(bookId: BookId, lessonNumber: number): string {
  return `listen-complete-${getCanonicalLessonId(bookId, lessonNumber)}`;
}

/**
 * Builds the canonical study context for any lesson across Books 1–5.
 * - Book 5 uses authored `ALL_LESSONS` data, `LEXEME_MAP`-verified IDs,
 *   `getLessonBridgeStats(lesson.id, new Map()).uniqueB14Chars` for preparation,
 *   and real sentence IDs across `mainText`, `dialogue`, and `readingText`.
 *   `hasPdfSupport` is `false` because `src/lib/originalReading.ts` ships editions for Books 1–4 only.
 * - Books 1–4 use exact `book` + `lesson` entries from `PREREQS_CATALOG` (preserving
 *   per-volume deduplicated counts: 133 / 143 / 158 / 160), `'primer'` when no authored
 *   `keySentence` exists (Book 1 L1–L6), and `resolveCharacterLexemeId(char)` for FSRS IDs.
 */
export function getLessonStudyContext(bookId: BookId, lessonNumber: number): LessonStudyContext {
  const clampedLesson = clampLessonNumber(lessonNumber);
  const bookNumber = getBookNumberFromId(bookId);
  const canonicalLessonId = getCanonicalLessonId(bookId, clampedLesson);
  const canonicalQuizId = getCanonicalQuizId(bookId, clampedLesson);

  if (!isFoundationBook(bookId)) {
    const lesson = getLessonById(canonicalLessonId);
    const unitNumber = getUnitNumberForLesson(clampedLesson);
    const targetChars = dedupeStrings(lesson.hanzi.map((h) => h.char));
    const writableLexemeIds = dedupeStrings(
      lesson.hanzi.map(getHanziLexemeId).filter((id) => LEXEME_MAP.has(id))
    );
    const enrollableLexemeIds = dedupeStrings([
      ...writableLexemeIds,
      ...lesson.vocab.map((v) => v.id).filter((id) => LEXEME_MAP.has(id)),
    ]);
    const preparationChars = [...getLessonBridgeStats(lesson.id, EMPTY_PREREQ_MAP).uniqueB14Chars];
    const sentenceIds = dedupeStrings(
      [...lesson.mainText, ...lesson.dialogue, ...lesson.readingText]
        .map((s) => (typeof s.id === 'string' ? s.id.trim() : ''))
        .filter(Boolean)
    );
    const firstKeySentence = lesson.keySentences[0];
    const keySentenceText = firstKeySentence
      ? firstKeySentence.tokens.map((tok) => tok.text).join('')
      : undefined;

    return {
      bookId: 'b5',
      bookNumber: 5,
      lessonNumber: clampedLesson,
      unitNumber,
      canonicalLessonId,
      canonicalQuizId,
      titleZh: lesson.title,
      titleEn: lesson.titleEn,
      ...(lesson.titlePinyin ? { pinyin: lesson.titlePinyin } : {}),
      readingMode: 'full-reader',
      ...(keySentenceText ? { keySentence: keySentenceText } : {}),
      ...(firstKeySentence?.translation ? { keySentenceEn: firstKeySentence.translation } : {}),
      hasFullWorkshop: true,
      hasPdfSupport: false,
      targetChars,
      enrollableLexemeIds,
      writableLexemeIds,
      preparationChars,
      sentenceIds,
    };
  }

  const meta = getBook1To4Lesson(bookNumber, clampedLesson);
  const unitNumber: StudyUnitNumber = meta?.unit ?? getUnitNumberForLesson(clampedLesson);
  const targetChars = dedupeStrings(
    PREREQS_CATALOG.filter(
      (item) => item.book === bookNumber && item.lesson === clampedLesson
    ).map((item) => item.char)
  );
  const lexemeIds = dedupeStrings(
    targetChars
      .map((ch) => resolveCharacterLexemeId(ch))
      .filter((id): id is string => Boolean(id && LEXEME_MAP.has(id)))
  );

  return {
    bookId,
    bookNumber,
    lessonNumber: clampedLesson,
    unitNumber,
    canonicalLessonId,
    canonicalQuizId,
    titleZh: meta?.title ?? '',
    titleEn: meta?.titleEn ?? `Book ${bookNumber} Lesson ${clampedLesson}`,
    readingMode: meta?.keySentence ? 'key-sentence' : 'primer',
    ...(meta?.keySentence ? { keySentence: meta.keySentence } : {}),
    ...(meta?.keySentenceEn ? { keySentenceEn: meta.keySentenceEn } : {}),
    hasFullWorkshop: false,
    hasPdfSupport: true,
    targetChars,
    enrollableLexemeIds: lexemeIds,
    writableLexemeIds: [...lexemeIds],
    preparationChars: [...targetChars],
    sentenceIds: [],
  };
}

/** Returns all 4 units for a book with their 3 lesson contexts and verified unit review quiz ID. */
export function getBookUnitSummaries(bookId: BookId): BookUnitSummary[] {
  const bookNumber = getBookNumberFromId(bookId);
  const meta = getBookVolumeMeta(bookNumber);

  return UNIT_NUMBERS.map((unitNumber) => {
    const startLesson = (unitNumber - 1) * 3 + 1;
    const title = isFoundationBook(bookId)
      ? meta.unitTitles[unitNumber - 1]
      : (BOOK5_UNITS[unitNumber - 1]?.title ?? meta.unitTitles[unitNumber - 1]);

    return {
      unitNumber,
      title,
      lessons: [
        getLessonStudyContext(bookId, startLesson),
        getLessonStudyContext(bookId, startLesson + 1),
        getLessonStudyContext(bookId, startLesson + 2),
      ],
      unitReviewQuizId: getUnitReviewQuizId(bookId, unitNumber),
    };
  });
}
