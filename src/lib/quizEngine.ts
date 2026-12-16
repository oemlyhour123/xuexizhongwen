export type QuizQuestionKind = 'mcq' | 'true-false' | 'scramble' | 'fill-blank';

export interface QuizQuestion {
  id: string;
  kind: QuizQuestionKind;
  /** Human-readable skill label used for the results breakdown and badges. */
  skill: string;
  prompt: string;
  /** Optional secondary prompt line (sentence with a blank, context hint, etc.). */
  detail?: string;
  /** Text spoken by the audio replay button. */
  audioText?: string;
  /** Optional reading passage shown above a comprehension question. */
  passageTitle?: string;
  passageText?: string;
  /** Show the prompt in a larger Kaiti font (for Chinese prompt sentences). */
  promptZh?: string;
  /** mcq / true-false: answer options (mcq) or ['true', 'false']. */
  options?: string[];
  /** scramble: tiles in display order. */
  chunks?: string[];
  /** Canonical correct answer (option text, 'true'/'false', or full sentence). */
  answer: string;
  /** Additional accepted typed variants (e.g. traditional form). */
  acceptedAnswers?: string[];
  /** Optional hint (pinyin, first character, …) revealed on demand. */
  hint?: string;
  explanation: string;
  /** Linked FSRS lexeme id for missed-question remediation. */
  lexemeId?: string;
}

export interface Quiz {
  id: string;
  kind: 'lesson' | 'review';
  title: string;
  subtitle: string;
  lessonId?: string;
  unitNumber?: number;
  reviewId?: string;
  questions: QuizQuestion[];
}

export interface QuizSkillStat {
  skill: string;
  correct: number;
  total: number;
}

export interface QuizResult {
  total: number;
  answered: number;
  correct: number;
  scorePct: number;
  bySkill: QuizSkillStat[];
  wrongQuestionIds: string[];
}

export interface QuizAttemptRecord {
  id?: number;
  quizId: string;
  quizTitle: string;
  correct: number;
  total: number;
  scorePct: number;
  durationSec: number;
  takenAt: string;
  wrongQuestionIds: string[];
  bySkill: Record<string, { correct: number; total: number }>;
}

export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleSeeded<T>(items: readonly T[], seed: number): T[] {
  const rng = createRng(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Normalizes a learner response for comparison: trims, lowercases, drops spaces
 * and common Chinese/ASCII punctuation while preserving Hanzi and tone marks.
 */
export function normalizeQuizAnswer(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。！？、；：""''“”‘’（）()【】\[\],.!?;:'"`~·…—\-_/\\]/g, '');
}

export function isAnswerCorrect(question: QuizQuestion, answer: string | undefined): boolean {
  if (answer === undefined || answer === null) return false;
  if (normalizeQuizAnswer(answer).length === 0) return false;
  const target = normalizeQuizAnswer(answer);
  if (question.kind === 'fill-blank' || question.kind === 'scramble') {
    const candidates = [question.answer, ...(question.acceptedAnswers ?? [])];
    return candidates.some((c) => normalizeQuizAnswer(c) === target);
  }
  return normalizeQuizAnswer(question.answer) === target;
}

export function computeQuizResult(
  questions: readonly QuizQuestion[],
  answers: Readonly<Record<string, string>>
): QuizResult {
  const skillMap = new Map<string, { correct: number; total: number }>();
  let correct = 0;
  let answered = 0;
  const wrongQuestionIds: string[] = [];

  for (const q of questions) {
    const response = answers[q.id];
    const hasResponse = response !== undefined && normalizeQuizAnswer(response).length > 0;
    if (hasResponse) answered += 1;
    const ok = hasResponse && isAnswerCorrect(q, response);
    if (ok) correct += 1;
    else wrongQuestionIds.push(q.id);

    const bucket = skillMap.get(q.skill) ?? { correct: 0, total: 0 };
    bucket.total += 1;
    if (ok) bucket.correct += 1;
    skillMap.set(q.skill, bucket);
  }

  const total = questions.length;
  const scorePct = total > 0 ? Math.round((correct / total) * 100) : 0;
  const bySkill: QuizSkillStat[] = Array.from(skillMap.entries()).map(([skill, stat]) => ({
    skill,
    correct: stat.correct,
    total: stat.total,
  }));

  return { total, answered, correct, scorePct, bySkill, wrongQuestionIds };
}

/** Maps a quiz score to a 1–4 self-grade equivalent for study-log rating. */
export function quizRatingForScore(scorePct: number): number {
  if (scorePct >= 85) return 4;
  if (scorePct >= 65) return 3;
  if (scorePct >= 40) return 2;
  return 1;
}
