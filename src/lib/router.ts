import type { UnitReviewData } from '../types/curriculum.ts';
import {
  getBookIdFromNumber,
  getBookNumberFromId,
  isValidBookId,
} from '../data/bookCatalog.ts';
import { parseCanonicalLessonId, resolveQuizBook } from './studyContext.ts';

export type AppTab =
  | 'books'
  | 'dashboard'
  | 'reader'
  | 'hanzi'
  | 'quiz'
  | 'practice'
  | 'review'
  | 'workshop'
  | 'diagnostic';

export const DEFAULT_BOOK_ID = 'b5';

export type LessonRouteMode = 'reader' | 'read' | 'listen' | 'speak' | 'words' | 'quiz' | 'parts';

export interface AppRouteState {
  tab: AppTab;
  bookId: string;
  lessonId?: string;
  lessonMode?: LessonRouteMode;
  practiceSkill?: 'words';
  quizId?: string;
  quizBook?: 1 | 2 | 3 | 4 | 5;
  char?: string;
  hanziMode?: 'lesson' | 'contrast';
  hanziContrastSubTab?: 'lookalikes' | 'polyphones';
  workshopTab?: 'grammar' | 'zaoju' | 'speaking' | 'reviews';
  reviewId?: UnitReviewData['id'];
  invalidBookRequested?: boolean;
  isAuthCallback?: boolean;
}

export interface CanonicalRouteResolution {
  route: AppRouteState;
  canonicalPath: string;
  isEntryRoot: boolean;
  explicitBook: boolean;
  wasLegacyAlias: boolean;
  invalidRoute: boolean;
  isAuthCallback?: boolean;
}

const VALID_REVIEW_IDS = new Set<UnitReviewData['id']>([
  'review-1',
  'review-2',
  'review-3',
  'review-4',
  'final-review',
]);

function parseLessonIdSegment(raw: string | undefined, bookId: string): string {
  const cleaned = (raw ?? '').replace(/^(?:b\d+[-:])?lesson-/i, '').trim();
  const n = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(n) || n < 1) return 'lesson-1';
  if (isValidBookId(bookId) && n > 12) return 'lesson-12';
  return `lesson-${n}`;
}

function isValidLessonSegment(raw: string | undefined | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  const match = /^(?:lesson-)?(\d+)$/i.exec(trimmed);
  if (!match) return false;
  const n = Number.parseInt(match[1], 10);
  return Number.isInteger(n) && n >= 1 && n <= 12;
}

function lessonNumberFromId(lessonId?: string, bookId?: string): string {
  if (!lessonId) return '1';
  const trimmed = lessonId.trim();
  if (!trimmed) return '1';
  const explicit = /(?:^|[-:])lesson-(\d+)$/i.exec(trimmed);
  if (explicit) {
    const n = Number.parseInt(explicit[1], 10);
    if (Number.isFinite(n) && n >= 1) {
      return String(isValidBookId(bookId) ? Math.min(12, n) : n);
    }
  }
  if (/^\d+$/.test(trimmed)) {
    const n = Number.parseInt(trimmed, 10);
    if (Number.isFinite(n) && n >= 1) {
      return String(isValidBookId(bookId) ? Math.min(12, n) : n);
    }
  }
  const fallbackBook = isValidBookId(bookId) ? bookId : DEFAULT_BOOK_ID;
  return String(parseCanonicalLessonId(trimmed, fallbackBook).lessonNumber);
}

function safeDecode(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function qualifyBookId(bookId: string, localId: string): string {
  return !bookId || bookId === DEFAULT_BOOK_ID ? localId : `${bookId}:${localId}`;
}

export function stripBookPrefix(id: string): { bookId: string; localId: string } {
  const idx = id.indexOf(':');
  if (idx > 0 && /^b\d+$/i.test(id.slice(0, idx))) {
    return { bookId: id.slice(0, idx).toLowerCase(), localId: id.slice(idx + 1) };
  }
  return { bookId: DEFAULT_BOOK_ID, localId: id };
}

/**
 * Parses URL pathname + query string into normalized AppRouteState.
 * Pure string function — safe to unit-test in Node without window/DOM.
 */
export function parseAppRoute(pathname: string, search = ''): AppRouteState {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  const segments = normalizedPath === '/' ? [] : normalizedPath.slice(1).split('/');
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  if (segments.length === 0) {
    return { tab: 'dashboard', bookId: DEFAULT_BOOK_ID };
  }

  if (segments[0] === 'auth' && segments[1] === 'callback' && segments.length === 2) {
    return { tab: 'dashboard', bookId: DEFAULT_BOOK_ID, isAuthCallback: true };
  }

  // Top-level book-agnostic destinations
  if (segments[0] === 'books') {
    return { tab: 'books', bookId: DEFAULT_BOOK_ID };
  }
  if (segments[0] === 'review') return { tab: 'review', bookId: DEFAULT_BOOK_ID };
  if (segments[0] === 'diagnostic') {
    const lessonParam = params.get('lesson')
      ? parseLessonIdSegment(params.get('lesson') ?? undefined, DEFAULT_BOOK_ID)
      : undefined;
    return {
      tab: 'diagnostic',
      bookId: DEFAULT_BOOK_ID,
      ...(lessonParam ? { lessonId: lessonParam } : {}),
    };
  }

  // Detect optional /:bookId prefix (e.g. /b5/... or /b6/...); bare section aliases map to b5
  let bookId = DEFAULT_BOOK_ID;
  let rest = segments;
  if (/^b\d+$/i.test(segments[0])) {
    bookId = segments[0].toLowerCase();
    rest = segments.slice(1);
    if (rest.length === 0) {
      return { tab: 'dashboard', bookId };
    }
  }

  const section = rest[0];

  if (section === 'lesson' || section === 'reader') {
    const mode = params.get('mode');
    const lessonMode = mode === 'listen' || (bookId === 'b5' && mode === 'parts') || (bookId !== 'b5' &&
      (mode === 'read' || mode === 'speak' || mode === 'words' || mode === 'quiz')) ? mode : undefined;
    return {
      tab: 'reader',
      bookId,
      lessonId: parseLessonIdSegment(rest[1] ?? params.get('lesson') ?? undefined, bookId),
      ...(lessonMode ? { lessonMode } : {}),
    };
  }

  if (section === 'practice') {
    const lesson = params.get('lesson');
    return {
      tab: 'practice',
      bookId,
      ...(lesson ? { lessonId: parseLessonIdSegment(lesson, bookId) } : {}),
      ...(params.get('skill') === 'words' ? { practiceSkill: 'words' } : {}),
    };
  }

  if (section === 'hanzi') {
    const modeParam = params.get('mode') === 'contrast' ? 'contrast' : 'lesson';
    const subParam = params.get('sub') === 'polyphones' ? 'polyphones' : 'lookalikes';
    const charParam = safeDecode(rest[1]);
    const lessonParam = params.get('lesson')
      ? parseLessonIdSegment(params.get('lesson') ?? undefined, bookId)
      : undefined;

    return {
      tab: 'hanzi',
      bookId,
      hanziMode: modeParam,
      hanziContrastSubTab: modeParam === 'contrast' ? subParam : undefined,
      char: charParam || undefined,
      lessonId: lessonParam,
    };
  }

  if (section === 'quiz') {
    const rawBook = Number.parseInt(params.get('book') ?? '', 10);
    const quizBook = rawBook >= 1 && rawBook <= 5 ? (rawBook as 1 | 2 | 3 | 4 | 5) : undefined;
    const quizId = safeDecode(rest[1]) || undefined;
    return {
      tab: 'quiz',
      bookId,
      ...(quizId ? { quizId } : {}),
      ...(quizBook ? { quizBook } : {}),
    };
  }

  if (section === 'workshop') {
    const rawSub = rest[1];
    const workshopTab: 'grammar' | 'zaoju' | 'speaking' | 'reviews' =
      rawSub === 'grammar' || rawSub === 'zaoju' || rawSub === 'speaking' || rawSub === 'reviews'
        ? rawSub
        : 'zaoju';
    const rawReview = params.get('review') as UnitReviewData['id'] | null;
    const reviewId = rawReview && VALID_REVIEW_IDS.has(rawReview) ? rawReview : undefined;
    const lessonParam = params.get('lesson')
      ? parseLessonIdSegment(params.get('lesson') ?? undefined, bookId)
      : undefined;
    return {
      tab: 'workshop',
      bookId,
      workshopTab,
      lessonId: workshopTab === 'reviews' ? undefined : lessonParam,
      reviewId: workshopTab === 'reviews' ? (reviewId ?? 'review-1') : undefined,
    };
  }

  if (section === 'review') return { tab: 'review', bookId };
  if (section === 'diagnostic') {
    const lessonParam = params.get('lesson')
      ? parseLessonIdSegment(params.get('lesson') ?? undefined, bookId)
      : undefined;
    return {
      tab: 'diagnostic',
      bookId,
      ...(lessonParam ? { lessonId: lessonParam } : {}),
    };
  }

  return { tab: 'dashboard', bookId: DEFAULT_BOOK_ID };
}

/**
 * Serializes AppRouteState to a bookmarkable, Vercel-compatible SPA path.
 */
export function buildAppPath(state: AppRouteState): string {
  const book = state.bookId || DEFAULT_BOOK_ID;

  switch (state.tab) {
    case 'books':
      return '/books';
    case 'dashboard':
      return book === DEFAULT_BOOK_ID ? '/' : `/${book}`;
    case 'review':
      return '/review';
    case 'practice': {
      const params = new URLSearchParams();
      if (state.lessonId) params.set('lesson', lessonNumberFromId(state.lessonId, book));
      if (state.practiceSkill) params.set('skill', state.practiceSkill);
      return `/${book}/practice${params.size ? `?${params}` : ''}`;
    }
    case 'diagnostic': {
      const base =
        book !== DEFAULT_BOOK_ID && isValidBookId(book) ? `/${book}/diagnostic` : '/diagnostic';
      return state.lessonId ? `${base}?lesson=${lessonNumberFromId(state.lessonId, book)}` : base;
    }
    case 'reader': {
      const n = lessonNumberFromId(state.lessonId, book);
      const base = `/${book}/lesson/${n}`;
      const mode = state.lessonMode;
      return mode === 'listen' || (book === 'b5' && mode === 'parts') ||
        (book !== 'b5' && mode && mode !== 'reader' && mode !== 'parts') ? base + '?mode=' + mode : base;
    }
    case 'hanzi': {
      const params = new URLSearchParams();
      if (state.hanziMode === 'contrast') {
        params.set('mode', 'contrast');
        params.set('sub', state.hanziContrastSubTab ?? 'lookalikes');
      } else if (state.lessonId) {
        params.set('lesson', lessonNumberFromId(state.lessonId, book));
      }
      const base =
        state.hanziMode !== 'contrast' && state.char
          ? `/${book}/hanzi/${encodeURIComponent(state.char)}`
          : `/${book}/hanzi`;
      const qs = params.toString();
      return qs ? `${base}?${qs}` : base;
    }
    case 'quiz':
      if (state.quizId) return `/${book}/quiz/${encodeURIComponent(state.quizId)}`;
      if (state.quizBook && getBookIdFromNumber(state.quizBook) !== book) {
        return `/${book}/quiz?book=${state.quizBook}`;
      }
      return `/${book}/quiz`;
    case 'workshop': {
      const sub = state.workshopTab ?? 'zaoju';
      const params = new URLSearchParams();
      if (sub === 'reviews') {
        if (state.reviewId && state.reviewId !== 'review-1') {
          params.set('review', state.reviewId);
        }
      } else if (state.lessonId) {
        params.set('lesson', lessonNumberFromId(state.lessonId, book));
      }
      const base = `/${book}/workshop/${sub}`;
      const qs = params.toString();
      return qs ? `${base}?${qs}` : base;
    }
  }
}

function makeInvalidRouteResolution(): CanonicalRouteResolution {
  return {
    route: {
      tab: 'books',
      bookId: DEFAULT_BOOK_ID,
      invalidBookRequested: true,
    },
    canonicalPath: '/books',
    isEntryRoot: false,
    explicitBook: false,
    wasLegacyAlias: false,
    invalidRoute: true,
  };
}

/**
 * Resolves a URL into its canonical route state with explicit-book tracking,
 * legacy quiz-URL normalization, and strict invalid-book / invalid-lesson rejection.
 * Pure string function — safe to unit-test in Node without window/DOM.
 */
export function resolveCanonicalRoute(pathname: string, search = ''): CanonicalRouteResolution {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  const segments = normalizedPath === '/' ? [] : normalizedPath.slice(1).split('/');
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  if (segments.length === 0) {
    return {
      route: { tab: 'dashboard', bookId: DEFAULT_BOOK_ID },
      canonicalPath: '/',
      isEntryRoot: true,
      explicitBook: false,
      wasLegacyAlias: false,
      invalidRoute: false,
    };
  }

  if (segments[0] === 'auth' && segments[1] === 'callback' && segments.length === 2) {
    return {
      route: { tab: 'dashboard', bookId: DEFAULT_BOOK_ID, isAuthCallback: true },
      canonicalPath: '/auth/callback',
      isEntryRoot: false,
      explicitBook: false,
      wasLegacyAlias: false,
      invalidRoute: false,
      isAuthCallback: true,
    };
  }

  if (segments[0] === 'books') {
    const route: AppRouteState = { tab: 'books', bookId: DEFAULT_BOOK_ID };
    return {
      route,
      canonicalPath: '/books',
      isEntryRoot: false,
      explicitBook: false,
      wasLegacyAlias: false,
      invalidRoute: false,
    };
  }

  if (segments[0] === 'review') {
    const route: AppRouteState = { tab: 'review', bookId: DEFAULT_BOOK_ID };
    return {
      route,
      canonicalPath: '/review',
      isEntryRoot: false,
      explicitBook: false,
      wasLegacyAlias: false,
      invalidRoute: false,
    };
  }

  if (segments[0] === 'diagnostic') {
    const rawLesson = params.get('lesson');
    if (rawLesson !== null && !isValidLessonSegment(rawLesson)) {
      return makeInvalidRouteResolution();
    }
    const route = parseAppRoute(normalizedPath, search);
    return {
      route,
      canonicalPath: buildAppPath(route),
      isEntryRoot: false,
      // Preserve historical /diagnostic?lesson=N meaning as Book 5.
      explicitBook: rawLesson !== null,
      wasLegacyAlias: false,
      invalidRoute: false,
    };
  }

  let hasBookPrefix = false;
  let bookId = DEFAULT_BOOK_ID;
  let rest = segments;

  if (/^b\d+$/i.test(segments[0])) {
    const candidate = segments[0].toLowerCase();
    if (!isValidBookId(candidate)) {
      return makeInvalidRouteResolution();
    }
    hasBookPrefix = true;
    bookId = candidate;
    rest = segments.slice(1);
    if (rest.length === 0) {
      const route: AppRouteState = { tab: 'dashboard', bookId };
      return {
        route,
        canonicalPath: `/${bookId}`,
        isEntryRoot: false,
        explicitBook: true,
        wasLegacyAlias: false,
        invalidRoute: false,
      };
    }
  }

  const section = rest[0];

  if (section === 'lesson' || section === 'reader') {
    const rawLesson = rest[1] ?? params.get('lesson') ?? undefined;
    if (rawLesson !== undefined && !isValidLessonSegment(rawLesson)) {
      return makeInvalidRouteResolution();
    }
    const route = parseAppRoute(normalizedPath, search);
    return {
      route,
      canonicalPath: buildAppPath(route),
      isEntryRoot: false,
      explicitBook: hasBookPrefix,
      wasLegacyAlias: section === 'reader',
      invalidRoute: false,
    };
  }

  if (section === 'practice') {
    const rawLesson = params.get('lesson');
    if (rest.length !== 1 || (rawLesson !== null && !isValidLessonSegment(rawLesson))) {
      return makeInvalidRouteResolution();
    }
    const route = parseAppRoute(normalizedPath, search);
    return {
      route,
      canonicalPath: buildAppPath(route),
      isEntryRoot: false,
      explicitBook: hasBookPrefix,
      wasLegacyAlias: !hasBookPrefix,
      invalidRoute: false,
    };
  }

  if (section === 'hanzi') {
    const rawLesson = params.get('lesson');
    if (rawLesson !== null && !isValidLessonSegment(rawLesson)) {
      return makeInvalidRouteResolution();
    }
    const route = parseAppRoute(normalizedPath, search);
    return {
      route,
      canonicalPath: buildAppPath(route),
      isEntryRoot: false,
      explicitBook: hasBookPrefix,
      wasLegacyAlias: false,
      invalidRoute: false,
    };
  }

  if (section === 'quiz') {
    const route = parseAppRoute(normalizedPath, search);
    let wasLegacyAlias = false;

    if (route.quizId) {
      const quizOwner = resolveQuizBook(route.quizId);
      if (quizOwner && (quizOwner !== route.bookId || !hasBookPrefix)) {
        const ownerNum = getBookNumberFromId(quizOwner);
        if (quizOwner !== route.bookId) {
          wasLegacyAlias = true;
        }
        route.bookId = quizOwner;
        route.quizBook = ownerNum;
      }
    } else if (route.quizBook) {
      const targetBook = getBookIdFromNumber(route.quizBook);
      if (targetBook !== route.bookId) {
        route.bookId = targetBook;
        wasLegacyAlias = true;
      }
    }

    return {
      route,
      canonicalPath: buildAppPath(route),
      isEntryRoot: false,
      explicitBook: hasBookPrefix && !wasLegacyAlias,
      wasLegacyAlias,
      invalidRoute: false,
    };
  }

  if (section === 'workshop') {
    const rawSub = rest[1];
    const rawLesson = params.get('lesson');
    if (rawSub !== 'reviews' && rawLesson !== null && !isValidLessonSegment(rawLesson)) {
      return makeInvalidRouteResolution();
    }
    const route = parseAppRoute(normalizedPath, search);
    return {
      route,
      canonicalPath: buildAppPath(route),
      isEntryRoot: false,
      explicitBook: hasBookPrefix,
      wasLegacyAlias: false,
      invalidRoute: false,
    };
  }

  if (section === 'review') {
    const route = parseAppRoute(normalizedPath, search);
    return {
      route,
      canonicalPath: buildAppPath(route),
      isEntryRoot: false,
      explicitBook: hasBookPrefix,
      wasLegacyAlias: false,
      invalidRoute: false,
    };
  }

  if (section === 'diagnostic') {
    const rawLesson = params.get('lesson');
    if (rawLesson !== null && !isValidLessonSegment(rawLesson)) {
      return makeInvalidRouteResolution();
    }
    const route = parseAppRoute(normalizedPath, search);
    return {
      route,
      canonicalPath: buildAppPath(route),
      isEntryRoot: false,
      explicitBook: hasBookPrefix,
      wasLegacyAlias: false,
      invalidRoute: false,
    };
  }

  return makeInvalidRouteResolution();
}
