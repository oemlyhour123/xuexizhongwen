import { gradeStrokePerformance } from './strokeGrading.ts';

/**
 * Per-character and whole-word stroke attempt tracking.
 *
 * Guarantees:
 * - Every character in a multi-character word must be completed before
 *   emitting whole-word completion (jumping to the last char cannot credit it).
 * - Per-character mistakes and hints are preserved across recalibration and
 *   across resets in Exam Mode.
 * - Assisted (hints/outline/demo) attempts are distinct from unaided recall.
 */

export interface CharacterAttempt {
  char: string;
  completed: boolean;
  mistakes: number;
  hints: number;
  assisted: boolean;
}

export interface WordAttemptSummary {
  word: string;
  chars: string[];
  totalMistakes: number;
  charMistakes: number[];
  charHints: number[];
  hintsUsed: number;
  assisted: boolean;
  completedChars: boolean[];
  allCompleted: boolean;
  clean: boolean;
  suggestedRating: 1 | 2 | 3 | 4;
}

export function createCharacterAttempts(chars: readonly string[]): CharacterAttempt[] {
  return chars.map((char) => ({
    char,
    completed: false,
    mistakes: 0,
    hints: 0,
    assisted: false,
  }));
}

export function recordCharacterMistake(
  attempts: readonly CharacterAttempt[],
  index: number,
  count = 1
): CharacterAttempt[] {
  return attempts.map((entry, idx) =>
    idx === index ? { ...entry, mistakes: entry.mistakes + Math.max(1, count) } : entry
  );
}

export function recordCharacterHint(
  attempts: readonly CharacterAttempt[],
  index: number,
  count = 1
): CharacterAttempt[] {
  return attempts.map((entry, idx) =>
    idx === index
      ? {
          ...entry,
          hints: entry.hints + Math.max(1, count),
          assisted: true,
        }
      : entry
  );
}

export function markCharacterAssisted(
  attempts: readonly CharacterAttempt[],
  index: number
): CharacterAttempt[] {
  return attempts.map((entry, idx) => (idx === index ? { ...entry, assisted: true } : entry));
}

export function markCharacterCompleted(
  attempts: readonly CharacterAttempt[],
  index: number
): CharacterAttempt[] {
  return attempts.map((entry, idx) => (idx === index ? { ...entry, completed: true } : entry));
}

/**
 * Resets character completion state. In Exam Mode, mistake/hint/assisted history
 * is preserved across resets so learners cannot wipe penalties.
 */
export function resetWordAttempts(
  attempts: readonly CharacterAttempt[],
  preserveHistory: boolean
): CharacterAttempt[] {
  if (preserveHistory) {
    return attempts.map((entry) => ({
      ...entry,
      completed: false,
    }));
  }
  return createCharacterAttempts(attempts.map((a) => a.char));
}

export function areAllCharactersCompleted(attempts: readonly CharacterAttempt[]): boolean {
  return attempts.length > 0 && attempts.every((a) => a.completed);
}

/** Returns the index of the next incomplete character, or -1 if all are completed. */
export function findNextIncompleteCharIndex(
  attempts: readonly CharacterAttempt[],
  fromIndex = 0
): number {
  if (attempts.length === 0) return -1;
  for (let i = Math.max(0, fromIndex); i < attempts.length; i += 1) {
    if (!attempts[i].completed) return i;
  }
  for (let i = 0; i < Math.min(fromIndex, attempts.length); i += 1) {
    if (!attempts[i].completed) return i;
  }
  return -1;
}

export function summarizeWordAttempt(
  word: string,
  attempts: readonly CharacterAttempt[]
): WordAttemptSummary {
  const chars = attempts.map((a) => a.char);
  const charMistakes = attempts.map((a) => a.mistakes);
  const charHints = attempts.map((a) => a.hints);
  const completedChars = attempts.map((a) => a.completed);
  const totalMistakes = charMistakes.reduce((sum, n) => sum + n, 0);
  const hintsUsed = charHints.reduce((sum, n) => sum + n, 0);
  const assisted = attempts.some((a) => a.assisted || a.hints > 0);
  const allCompleted = areAllCharactersCompleted(attempts);
  const grade = gradeStrokePerformance(totalMistakes, Math.max(1, chars.length), hintsUsed);

  return {
    word,
    chars,
    totalMistakes,
    charMistakes,
    charHints,
    hintsUsed,
    assisted,
    completedChars,
    allCompleted,
    clean: grade.clean && !assisted && allCompleted,
    suggestedRating: assisted && grade.suggestedRating === 4 ? 3 : grade.suggestedRating,
  };
}
