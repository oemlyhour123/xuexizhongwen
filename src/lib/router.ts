import type { UnitReviewData } from '../types/curriculum.ts';

export type AppTab =
  | 'dashboard'
  | 'reader'
  | 'hanzi'
  | 'quiz'
  | 'review'
  | 'workshop'
  | 'diagnostic';

export const DEFAULT_BOOK_ID = 'b5';

export interface AppRouteState {
  tab: AppTab;
  bookId: string;
  lessonId?: string;
  quizId?: string;
  quizBook?: 1 | 2 | 3 | 4 | 5;
  char?: string;
  hanziMode?: 'lesson' | 'contrast';
  hanziContrastSubTab?: 'lookalikes' | 'polyphones';
  workshopTab?: 'grammar' | 'zaoju' | 'speaking' | 'reviews';
  reviewId?: UnitReviewData['id'];
}

const VALID_REVIEW_IDS = new Set<UnitReviewData['id']>([
  'review-1',
  'review-2',
  'review-3',
  'review-4',
  'final-review',
]);

function parseLessonIdSegment(raw: string | undefined, bookId: string): string {
  const cleaned = (raw ?? '').replace(/^lesson-/i, '').trim();
  const n = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(n) || n < 1) return 'lesson-1';
  if (bookId === DEFAULT_BOOK_ID && n > 12) return 'lesson-12';
  return `lesson-${n}`;
}

function lessonNumberFromId(lessonId?: string): string {
  if (!lessonId) return '1';
  const m = lessonId.match(/(\d+)/);
  return m ? m[1] : '1';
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

  // Top-level book-agnostic destinations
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
    return {
      tab: 'reader',
      bookId,
      lessonId: parseLessonIdSegment(rest[1] ?? params.get('lesson') ?? undefined, bookId),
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
  if (section === 'diagnostic') return { tab: 'diagnostic', bookId };

  return { tab: 'dashboard', bookId: DEFAULT_BOOK_ID };
}

/**
 * Serializes AppRouteState to a bookmarkable, Vercel-compatible SPA path.
 */
export function buildAppPath(state: AppRouteState): string {
  const book = state.bookId || DEFAULT_BOOK_ID;

  switch (state.tab) {
    case 'dashboard':
      return book === DEFAULT_BOOK_ID ? '/' : `/${book}`;
    case 'review':
      return '/review';
    case 'diagnostic':
      return state.lessonId ? `/diagnostic?lesson=${lessonNumberFromId(state.lessonId)}` : '/diagnostic';
    case 'reader': {
      const n = lessonNumberFromId(state.lessonId);
      return `/${book}/lesson/${n}`;
    }
    case 'hanzi': {
      const params = new URLSearchParams();
      if (state.hanziMode === 'contrast') {
        params.set('mode', 'contrast');
        params.set('sub', state.hanziContrastSubTab ?? 'lookalikes');
      } else if (state.lessonId) {
        params.set('lesson', lessonNumberFromId(state.lessonId));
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
      if (state.quizBook && state.quizBook !== 5) return `/${book}/quiz?book=${state.quizBook}`;
      return `/${book}/quiz`;
    case 'workshop': {
      const sub = state.workshopTab ?? 'zaoju';
      const params = new URLSearchParams();
      if (sub === 'reviews') {
        if (state.reviewId && state.reviewId !== 'review-1') {
          params.set('review', state.reviewId);
        }
      } else if (state.lessonId) {
        params.set('lesson', lessonNumberFromId(state.lessonId));
      }
      const base = `/${book}/workshop/${sub}`;
      const qs = params.toString();
      return qs ? `${base}?${qs}` : base;
    }
  }
}
