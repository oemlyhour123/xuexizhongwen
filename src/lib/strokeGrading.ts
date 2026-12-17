/**
 * Pure stroke-quiz grading helpers (no React / DOM imports) so the same rules
 * run in the browser canvas and in Node unit tests.
 */

export interface StrokePerformanceGrade {
  clean: boolean;
  maxMistakes: number;
  suggestedRating: 1 | 2 | 3 | 4;
  label: string;
}

export function extractHanziChars(word: string): string[] {
  return word.match(/\p{Script=Han}/gu) ?? [];
}

/**
 * Maps an observed stroke-writing performance to a suggested FSRS rating.
 * The mistake budget scales with the number of characters being written.
 */
export function gradeStrokePerformance(
  totalMistakes: number,
  charCount: number,
  hintsUsed: number
): StrokePerformanceGrade {
  const count = Math.max(1, charCount);
  const maxMistakes = Math.max(2, count * 2);
  const clean = totalMistakes <= maxMistakes && hintsUsed === 0;

  if (hintsUsed >= 2 || totalMistakes > maxMistakes + 2) {
    return {
      clean,
      maxMistakes,
      suggestedRating: 1,
      label: 'Again — review strokes',
    };
  }

  if (hintsUsed >= 1 || totalMistakes > maxMistakes) {
    return {
      clean,
      maxMistakes,
      suggestedRating: 2,
      label: 'Hard — needed hints/retries',
    };
  }

  if (totalMistakes === 0 && hintsUsed === 0) {
    return {
      clean,
      maxMistakes,
      suggestedRating: 4,
      label: 'Easy — clean stroke recall',
    };
  }

  return {
    clean,
    maxMistakes,
    suggestedRating: 3,
    label: 'Good — solid recall',
  };
}
