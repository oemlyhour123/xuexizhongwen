import { getBook1To4QuizVariant } from '../data/books1to4QuizBank.ts';
import { LEXEME_MAP, type LexemeEntry } from '../data/curriculum.ts';
import { getQuizVariant, QUIZ_VARIANT_COUNT } from '../data/quizBank.ts';
import type { BookId } from '../types/curriculum.ts';
import { State, type Card, type ReviewTrack, type StudyRecord } from './fsrs.ts';
import type { Quiz, QuizAttemptRecord, QuizQuestion } from './quizEngine.ts';
import { getBookUnitSummaries, isFoundationBook, resolveQuizBook } from './studyContext.ts';

export interface QuizPracticeMistake {
  quizId: string;
  quizTitle: string;
  variant: number;
  question: QuizQuestion;
}

export interface ReviewPracticeMistake {
  lexeme: LexemeEntry;
  tracks: ReviewTrack[];
}

interface PracticeMistakesInput {
  bookId: BookId;
  quizAttempts: readonly QuizAttemptRecord[];
  records: readonly StudyRecord[];
  now?: Date;
}

function collectQuizMistakes(bookId: BookId, attempts: readonly QuizAttemptRecord[]): QuizPracticeMistake[] {
  const attemptsByRecency = attempts.filter(({ quizId }) => resolveQuizBook(quizId) === bookId)
    .slice().sort((a, b) => (Date.parse(b.takenAt) || 0) - (Date.parse(a.takenAt) || 0) || (b.id ?? 0) - (a.id ?? 0));
  const seen = new Set<string>();
  const quizCache = new Map<string, Quiz | undefined>();
  const mistakes: QuizPracticeMistake[] = [];
  const getVariant = isFoundationBook(bookId) ? getBook1To4QuizVariant : getQuizVariant;

  for (const attempt of attemptsByRecency) {
    const { quizId, variant = 0, questionResults } = attempt;
    if (!Number.isInteger(variant) || variant < 0 || variant >= QUIZ_VARIANT_COUNT) continue;
    const variantKey = JSON.stringify([quizId, variant]);
    if (!quizCache.has(variantKey)) quizCache.set(variantKey, getVariant(quizId, variant));
    const quiz = quizCache.get(variantKey);
    if (!quiz) continue;

    const wrongIds = new Set(attempt.wrongQuestionIds ?? []);
    const currentQuestions = new Set(quiz.questions.map(({ id }) => id));
    // Legacy submissions recorded every incorrect answer, including skipped questions.
    // Only infer correct answers when the legacy totals match the current question set.
    const hasCompleteLegacyResult = !questionResults && attempt.total === quiz.questions.length &&
      attempt.correct + wrongIds.size === attempt.total &&
      [...wrongIds].every((id) => currentQuestions.has(id));

    for (const question of quiz.questions) {
      const key = JSON.stringify([quizId, variant, question.id]);
      if (seen.has(key)) continue;
      const correct = questionResults?.[question.id]?.correct;
      const wrong = correct === false || (correct === undefined && wrongIds.has(question.id));
      if (!wrong && correct !== true && !hasCompleteLegacyResult) continue;
      seen.add(key);
      if (wrong) mistakes.push({ quizId, quizTitle: quiz.title, variant, question });
    }
  }
  return mistakes;
}

function isUnresolvedLapse(card: Card | undefined, lapses: number, now: number): boolean {
  if (!card || !(lapses > 0)) return false;
  const due = new Date(card.due).getTime();
  if (!Number.isFinite(due)) return false;
  return due <= now || card.stability < 5 || card.state === State.Relearning;
}

/**
 * Quiz evidence is keyed to the attempted variant. Review evidence is scoped to the
 * active textbook's curriculum, including the shared characters it actually teaches.
 */
export function buildPracticeMistakesSummary({
  bookId, quizAttempts, records, now = new Date(),
}: PracticeMistakesInput) {
  const quizMistakes = collectQuizMistakes(bookId, quizAttempts);
  const lessonLexemes = new Set(getBookUnitSummaries(bookId).flatMap(({ lessons }) =>
    lessons.flatMap(({ enrollableLexemeIds }) => enrollableLexemeIds),
  ));
  const reviewMistakes: ReviewPracticeMistake[] = [];
  const currentTime = now.getTime();

  for (const [lexemeId, record] of new Map(records.map((record) => [record.lexemeId, record]))) {
    if (record.quarantined) continue;
    const lexeme = LEXEME_MAP.get(lexemeId);
    if (!lexeme || (!lessonLexemes.has(lexemeId) &&
      !(bookId === 'b5' && /^lesson-\d+$/.test(lexeme.lessonId)))) continue;
    const tracks: ReviewTrack[] = [];
    if (isUnresolvedLapse(record.fsrsCard, record.lapses, currentTime)) tracks.push('recognition');
    if (isUnresolvedLapse(record.writingFsrsCard, record.writingLapses ?? 0, currentTime)) tracks.push('writing');
    if (tracks.length) reviewMistakes.push({ lexeme, tracks });
  }
  return { quizMistakes, reviewMistakes, totalUnresolved: quizMistakes.length + reviewMistakes.length };
}
