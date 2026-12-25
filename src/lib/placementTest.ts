import { UNIQUE_PREREQ_CATALOG } from '../data/curriculum.ts';
import type { PrereqChar } from '../types/curriculum.ts';
import { getPrereqContext } from './prereqContext.ts';
import { shuffleSeeded } from './quizEngine.ts';

export interface PlacementItem {
  char: string;
  book: 1 | 2 | 3 | 4;
  lesson: number;
  pinyin: string;
  gloss: string;
  contextWords: string[];
  options: string[];
  answer: string;
}

export type PlacementBook = 1 | 2 | 3 | 4;

export interface PlacementBookScore {
  book: PlacementBook;
  correct: number;
  total: number;
  pct: number;
  recommendedKnown: boolean;
}

export interface PlacementResult {
  books: PlacementBookScore[];
  totalCorrect: number;
  totalItems: number;
  recommendedKnownBooks: PlacementBook[];
  missedChars: string[];
}

export interface PlacementUpdates {
  knownChars: string[];
  reviewChars: string[];
  directlyTestedKnownChars: string[];
  inferredKnownChars: string[];
  preservedFlaggedChars: string[];
}

/**
 * Generates a fresh reproducible integer seed for each placement attempt so retakes
 * sample different characters instead of repeating the exact same 28 items.
 */
export function createPlacementSeed(prevSeed?: number): number {
  let candidate = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
  if (candidate === 0 || candidate === prevSeed) {
    candidate = ((prevSeed ?? 2026) + 7919) >>> 0;
  }
  return candidate;
}

const PLACEMENT_BOOKS: readonly PlacementBook[] = [1, 2, 3, 4];
const ITEMS_PER_BOOK = 7;
const RECOMMENDED_KNOWN_PCT = 80;

function formatPlacementOption(item: Pick<PrereqChar, 'pinyin' | 'gloss'>): string {
  return `${item.pinyin} — ${item.gloss}`;
}

function buildOptions(correct: PrereqChar, seed: number): string[] {
  const answer = formatPlacementOption(correct);
  const usedPinyin = new Set<string>([correct.pinyin]);
  const usedGloss = new Set<string>([correct.gloss.trim().toLowerCase()]);
  const usedOptions = new Set<string>([answer]);
  const distractors: string[] = [];

  const candidates = shuffleSeeded(
    UNIQUE_PREREQ_CATALOG.filter((c) => c.char !== correct.char),
    seed
  );
  // Prefer same-tone distractors so the pinyin choices are genuinely plausible.
  const ordered = [
    ...candidates.filter((c) => c.tone === correct.tone),
    ...candidates.filter((c) => c.tone !== correct.tone),
  ];
  for (const cand of ordered) {
    if (distractors.length >= 3) break;
    const glossKey = cand.gloss.trim().toLowerCase();
    if (usedPinyin.has(cand.pinyin) || usedGloss.has(glossKey)) continue;
    const opt = formatPlacementOption(cand);
    if (usedOptions.has(opt)) continue;
    usedPinyin.add(cand.pinyin);
    usedGloss.add(glossKey);
    usedOptions.add(opt);
    distractors.push(opt);
  }
  return shuffleSeeded([answer, ...distractors], seed + 7919);
}

/**
 * Deterministically builds the 28-item (7 per book) diagnostic placement test.
 * Within each book, `inBook5` characters are prioritized and picks are spread
 * across early / mid / late lessons.
 */
export function buildPlacementTest(seed = 2026): PlacementItem[] {
  const items: PlacementItem[] = [];

  for (const book of PLACEMENT_BOOKS) {
    const pool = UNIQUE_PREREQ_CATALOG.filter((c) => c.book === book);
    if (pool.length === 0) continue;

    const lessons = pool.map((c) => c.lesson);
    const minLesson = Math.min(...lessons);
    const maxLesson = Math.max(...lessons);
    const span = Math.max(1, maxLesson - minLesson + 1);
    const earlyMax = minLesson + Math.ceil(span / 3) - 1;
    const midMax = minLesson + Math.ceil((span * 2) / 3) - 1;

    const bands: PrereqChar[][] = [
      pool.filter((c) => c.lesson <= earlyMax),
      pool.filter((c) => c.lesson > earlyMax && c.lesson <= midMax),
      pool.filter((c) => c.lesson > midMax),
    ];
    const bandQuota = [2, 2, 3];
    const bandSeeds = [seed + book * 101, seed + book * 131 + 11, seed + book * 157 + 23];

    const picks: PrereqChar[] = [];
    const chosen = new Set<string>();
    bands.forEach((band, bandIdx) => {
      if (band.length === 0) return;
      const bandSeed = bandSeeds[bandIdx];
      const ordered = [
        ...shuffleSeeded(band.filter((c) => c.inBook5), bandSeed),
        ...shuffleSeeded(band.filter((c) => !c.inBook5), bandSeed + 7),
      ];
      let taken = 0;
      for (const cand of ordered) {
        if (taken >= bandQuota[bandIdx] || picks.length >= ITEMS_PER_BOOK) break;
        if (chosen.has(cand.char)) continue;
        chosen.add(cand.char);
        picks.push(cand);
        taken += 1;
      }
    });

    // Fill any shortfall (small bands) with remaining inBook5-first candidates.
    if (picks.length < ITEMS_PER_BOOK) {
      const fillSeed = seed + book * 173 + 37;
      const remaining = [
        ...shuffleSeeded(pool.filter((c) => c.inBook5), fillSeed),
        ...shuffleSeeded(pool.filter((c) => !c.inBook5), fillSeed + 13),
      ];
      for (const cand of remaining) {
        if (picks.length >= ITEMS_PER_BOOK) break;
        if (chosen.has(cand.char)) continue;
        chosen.add(cand.char);
        picks.push(cand);
      }
    }

    // Present each book's items in lesson order (early → late).
    picks.sort((a, b) => a.lesson - b.lesson || a.char.localeCompare(b.char));

    picks.forEach((pick, idx) => {
      items.push({
        char: pick.char,
        book: pick.book,
        lesson: pick.lesson,
        pinyin: pick.pinyin,
        gloss: pick.gloss,
        contextWords: getPrereqContext(pick.char).compounds,
        options: buildOptions(pick, seed + book * 211 + idx * 41),
        answer: formatPlacementOption(pick),
      });
    });
  }

  return items;
}

/**
 * Scores placement answers. `answers` may be an array aligned with `items`
 * (option string per index) or a record keyed by character (or index string).
 */
export function scorePlacementTest(
  items: readonly PlacementItem[],
  answers: Readonly<Record<string, string | null | undefined>> | ReadonlyArray<string | null | undefined>
): PlacementResult {
  const bookStats = new Map<PlacementBook, { correct: number; total: number }>();
  for (const book of PLACEMENT_BOOKS) bookStats.set(book, { correct: 0, total: 0 });

  const missedChars: string[] = [];
  let totalCorrect = 0;

  items.forEach((item, idx) => {
    let selected: string | null | undefined;
    if (Array.isArray(answers)) {
      selected = answers[idx];
    } else {
      const rec = answers as Readonly<Record<string, string | null | undefined>>;
      selected = rec[item.char] ?? rec[String(idx)];
    }
    const isCorrect =
      typeof selected === 'string' && selected.trim() === item.answer;
    const stats = bookStats.get(item.book) ?? { correct: 0, total: 0 };
    stats.total += 1;
    if (isCorrect) {
      stats.correct += 1;
      totalCorrect += 1;
    } else {
      missedChars.push(item.char);
    }
    bookStats.set(item.book, stats);
  });

  const books: PlacementBookScore[] = PLACEMENT_BOOKS.map((book) => {
    const stats = bookStats.get(book) ?? { correct: 0, total: 0 };
    const pct = stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;
    return {
      book,
      correct: stats.correct,
      total: stats.total,
      pct,
      recommendedKnown: stats.total > 0 && pct >= RECOMMENDED_KNOWN_PCT,
    };
  });

  return {
    books,
    totalCorrect,
    totalItems: items.length,
    recommendedKnownBooks: books.filter((b) => b.recommendedKnown).map((b) => b.book),
    missedChars,
  };
}

/**
 * Turns a chosen set of "known" books plus missed placement chars into bulk
 * Prereq updates: known books' characters become Known (minus any missed and
 * minus existing manually flagged needs-review characters when preserveFlagged is enabled),
 * and every missed char goes to Review.
 */
export function buildPlacementUpdates(
  selectedKnownBooks: readonly number[],
  missedChars: readonly string[],
  catalog: readonly PrereqChar[] = UNIQUE_PREREQ_CATALOG,
  options?: {
    existingStatuses?: ReadonlyMap<string, 'unknown' | 'known' | 'needs-review'>;
    preserveFlagged?: boolean;
    passedChars?: readonly string[];
  }
): PlacementUpdates {
  const selected = new Set(selectedKnownBooks);
  const missed = new Set((missedChars ?? []).filter((ch) => Boolean(ch)));
  const passed = new Set((options?.passedChars ?? []).filter((ch) => Boolean(ch)));
  const preserveFlagged = options?.preserveFlagged !== false;
  const existingStatuses = options?.existingStatuses;

  const knownChars: string[] = [];
  const directlyTestedKnownChars: string[] = [];
  const inferredKnownChars: string[] = [];
  const preservedFlaggedChars: string[] = [];
  const seenKnown = new Set<string>();

  for (const item of catalog) {
    if (!selected.has(item.book)) continue;
    if (missed.has(item.char)) continue;
    if (seenKnown.has(item.char)) continue;
    if (
      preserveFlagged &&
      existingStatuses?.get(item.char) === 'needs-review' &&
      !passed.has(item.char)
    ) {
      preservedFlaggedChars.push(item.char);
      continue;
    }
    seenKnown.add(item.char);
    knownChars.push(item.char);
    if (passed.has(item.char)) {
      directlyTestedKnownChars.push(item.char);
    } else {
      inferredKnownChars.push(item.char);
    }
  }

  const reviewChars: string[] = [];
  const seenReview = new Set<string>();
  for (const ch of missedChars ?? []) {
    if (!ch || seenReview.has(ch)) continue;
    seenReview.add(ch);
    reviewChars.push(ch);
  }

  return {
    knownChars,
    reviewChars,
    directlyTestedKnownChars,
    inferredKnownChars,
    preservedFlaggedChars,
  };
}
