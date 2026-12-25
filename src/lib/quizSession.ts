import { parseMatchingAnswer, type QuizQuestion } from './quizEngine.ts';

/**
 * Pure, Node-safe helpers for quiz session integrity:
 * - Question-aware completeness checks (partial scramble / matching are NOT complete)
 * - Absolute deadline countdown math immune to background tab throttling
 * - Resumable sessionStorage draft persistence keyed by quizId
 */

export function isQuestionAnswered(
  question: Pick<QuizQuestion, 'id' | 'kind' | 'chunks' | 'pairs'>,
  rawAnswer: string | undefined,
  scramblePicks?: readonly number[]
): boolean {
  if (rawAnswer === undefined || rawAnswer === null) {
    return false;
  }

  if (question.kind === 'scramble') {
    const totalChunks = question.chunks?.length ?? 0;
    if (totalChunks === 0) return false;
    if (scramblePicks) {
      return scramblePicks.length === totalChunks;
    }
    return rawAnswer.trim().length > 0;
  }

  if (question.kind === 'matching') {
    const pairs = question.pairs ?? [];
    if (pairs.length === 0) return false;
    const map = parseMatchingAnswer(rawAnswer);
    return pairs.every((p) => typeof map[p.id] === 'string' && map[p.id].trim().length > 0);
  }

  return rawAnswer.trim().length > 0;
}

/**
 * Computes an absolute epoch millisecond deadline for a timed exam.
 */
export function createExamDeadlineMs(durationSec: number, nowMs = Date.now()): number {
  const safeSec = Math.max(0, Math.floor(durationSec));
  return nowMs + safeSec * 1000;
}

/**
 * Returns remaining whole seconds until an absolute exam deadline.
 * Immune to setInterval throttling while the tab is backgrounded.
 */
export function getRemainingSeconds(deadlineMs: number, nowMs = Date.now()): number {
  if (!Number.isFinite(deadlineMs)) return 0;
  return Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
}

export interface PersistedQuizSession {
  version: 1;
  quizId: string;
  variant: number;
  sessionMode: 'exam' | 'study';
  questionIndex: number;
  answers: Record<string, string>;
  checkedIds: Record<string, boolean>;
  scramblePicks: Record<string, number[]>;
  audioPlays: Record<string, number>;
  startedAtMs: number;
  deadlineMs: number | null;
  savedAtMs: number;
}

const SESSION_KEY_PREFIX = 'zhongwen5-quiz-session:';

export function quizSessionStorageKey(quizId: string): string {
  return `${SESSION_KEY_PREFIX}${quizId}`;
}

function getSessionStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // ignore storage access errors in private/restricted modes
  }
  return null;
}

export function savePersistedQuizSession(
  session: Omit<PersistedQuizSession, 'version' | 'savedAtMs'>,
  storage: Storage | null = getSessionStorage()
): void {
  if (!storage) return;
  try {
    const payload: PersistedQuizSession = {
      ...session,
      version: 1,
      savedAtMs: Date.now(),
    };
    storage.setItem(quizSessionStorageKey(session.quizId), JSON.stringify(payload));
  } catch {
    // ignore quota or serialization failures
  }
}

export function loadPersistedQuizSession(
  quizId: string,
  storage: Storage | null = getSessionStorage()
): PersistedQuizSession | null {
  if (!storage || !quizId) return null;
  try {
    const raw = storage.getItem(quizSessionStorageKey(quizId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedQuizSession>;
    if (parsed.version !== 1 || parsed.quizId !== quizId) return null;
    if (typeof parsed.variant !== 'number' || typeof parsed.questionIndex !== 'number') {
      return null;
    }
    if (!parsed.answers || typeof parsed.answers !== 'object') return null;
    return {
      version: 1,
      quizId,
      variant: parsed.variant,
      sessionMode: parsed.sessionMode === 'exam' ? 'exam' : 'study',
      questionIndex: Math.max(0, Math.floor(parsed.questionIndex)),
      answers: { ...parsed.answers },
      checkedIds:
        parsed.checkedIds && typeof parsed.checkedIds === 'object' ? { ...parsed.checkedIds } : {},
      scramblePicks:
        parsed.scramblePicks && typeof parsed.scramblePicks === 'object'
          ? { ...parsed.scramblePicks }
          : {},
      audioPlays:
        parsed.audioPlays && typeof parsed.audioPlays === 'object' ? { ...parsed.audioPlays } : {},
      startedAtMs: typeof parsed.startedAtMs === 'number' ? parsed.startedAtMs : Date.now(),
      deadlineMs: typeof parsed.deadlineMs === 'number' ? parsed.deadlineMs : null,
      savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearPersistedQuizSession(
  quizId: string,
  storage: Storage | null = getSessionStorage()
): void {
  if (!storage || !quizId) return;
  try {
    storage.removeItem(quizSessionStorageKey(quizId));
  } catch {
    // ignore storage removal failures
  }
}

/**
 * Generates a neutral, non-answer-leaking accessible description for a
 * picture-match MCQ option so screen readers announce more than "Picture A".
 */
export function neutralPictureOptionLabel(
  optionIndex: number,
  category?: string
): string {
  const letter = String.fromCharCode(65 + Math.max(0, optionIndex));
  const cleanCategory = (category ?? '').trim();
  if (cleanCategory) {
    return `Picture option ${letter}, category: ${cleanCategory}`;
  }
  return `Picture option ${letter}`;
}
