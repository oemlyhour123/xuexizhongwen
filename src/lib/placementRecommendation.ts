import { getBookIdFromNumber } from '../data/bookCatalog.ts';
import type { BookId, BookNumber } from '../types/curriculum.ts';
import type { PlacementBook, PlacementResult } from './placementTest.ts';

export interface PlacementBookRecommendation {
  suggestedBook: BookNumber;
  suggestedBookId: BookId;
  headline: string;
  rationale: string;
  clearedBooks: PlacementBook[];
  firstGapBook: PlacementBook | null;
  caveat: string;
}

const FOUNDATION_BOOKS: readonly PlacementBook[] = [1, 2, 3, 4];

const PLACEMENT_CAVEAT =
  'This suggestion reflects sampled prerequisite character recognition only, not formal textbook certification. You may choose any other volume at any time.';

/**
 * Pure recommendation helper mapping a 28-item placement score to the earliest
 * Foundation volume that needs study (below the 80% threshold), or Book 5 when
 * all four Foundation volumes meet the threshold.
 */
export function computePlacementRecommendation(
  result: PlacementResult
): PlacementBookRecommendation {
  const byBook = new Map(result.books.map((entry) => [entry.book, entry]));
  const clearedBooks: PlacementBook[] = [];
  let firstGapBook: PlacementBook | null = null;

  for (const book of FOUNDATION_BOOKS) {
    const score = byBook.get(book);
    if (score?.recommendedKnown) {
      clearedBooks.push(book);
    } else if (firstGapBook === null) {
      firstGapBook = book;
    }
  }

  if (firstGapBook !== null) {
    const gapScore = byBook.get(firstGapBook);
    const gapDetail = gapScore
      ? `${gapScore.correct}/${gapScore.total} (${gapScore.pct}%)`
      : 'no sampled items cleared';
    const clearedSummary =
      clearedBooks.length > 0
        ? `Volume${clearedBooks.length === 1 ? '' : 's'} reaching the 80% threshold: Book${clearedBooks.length === 1 ? '' : 's'} ${clearedBooks.join(', ')}. `
        : '';

    return {
      suggestedBook: firstGapBook,
      suggestedBookId: getBookIdFromNumber(firstGapBook),
      headline: `Start with Book ${firstGapBook}`,
      rationale: `${clearedSummary}Book ${firstGapBook} is the earliest Foundation volume below the 80% sampled recognition threshold (${gapDetail}).`,
      clearedBooks,
      firstGapBook,
      caveat: PLACEMENT_CAVEAT,
    };
  }

  return {
    suggestedBook: 5,
    suggestedBookId: 'b5',
    headline: 'Start with Book 5',
    rationale: `All four Foundation volumes (Books 1–4) met the 80% sampled recognition threshold (${result.totalCorrect}/${result.totalItems} overall), so you are ready to begin Book 5 Full Studio.`,
    clearedBooks,
    firstGapBook: null,
    caveat: PLACEMENT_CAVEAT,
  };
}
