import type { TextToken, ToneNum } from '../types/curriculum.ts';

export type PinyinMode = 'textbook' | 'adaptive' | 'new-only' | 'full' | 'off';

const TONE_MAP: Record<string, [string, string, string, string, string]> = {
  a: ['ā', 'á', 'ǎ', 'à', 'a'],
  e: ['ē', 'é', 'ě', 'è', 'e'],
  i: ['ī', 'í', 'ǐ', 'ì', 'i'],
  o: ['ō', 'ó', 'ǒ', 'ò', 'o'],
  u: ['ū', 'ú', 'ǔ', 'ù', 'u'],
  ü: ['ǖ', 'ǘ', 'ǚ', 'ǜ', 'ü'],
  v: ['ǖ', 'ǘ', 'ǚ', 'ǜ', 'ü'],
};

/**
 * Converts a numbered Pinyin syllable like "chao1" or "lv4" into "chāo" or "lǜ".
 * Also handles multi-syllable strings like "chao1shi4" -> "chāoshì".
 */
export function numberedToMarkedPinyin(input: string): string {
  const normalized = input.trim().toLowerCase().replace(/u:/g, 'ü').replace(/v/g, 'ü');
  return normalized.replace(/([a-zü]+)([1-5])/g, (_full, rawSyl: string, toneStr: string) => {
    const toneIdx = Number(toneStr) - 1;
    const syl = rawSyl;

    // Priority placement rules (standard Hanyu Pinyin): a/e > ou > last vowel
    let targetVowelIdx = -1;
    if (syl.includes('a')) {
      targetVowelIdx = syl.indexOf('a');
    } else if (syl.includes('e')) {
      targetVowelIdx = syl.indexOf('e');
    } else if (syl.includes('ou')) {
      targetVowelIdx = syl.indexOf('o');
    } else {
      for (let i = syl.length - 1; i >= 0; i--) {
        if ('iuü'.includes(syl[i])) {
          targetVowelIdx = i;
          break;
        }
      }
    }

    if (targetVowelIdx === -1) return syl;
    const ch = syl[targetVowelIdx];
    const marked = TONE_MAP[ch]?.[toneIdx] ?? ch;
    return syl.slice(0, targetVowelIdx) + marked + syl.slice(targetVowelIdx + 1);
  });
}

export function normalizeNumberedPinyinInput(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/u:/g, 'ü')
    .replace(/v/g, 'ü');
}

/**
 * Formats tone marks onto a single character/word match check.
 */
export function matchToneNumberedPinyin(
  userInput: string,
  expectedMarkedPinyin: string,
  expectedTone?: ToneNum
): { matches: boolean; markedInput: string } {
  const cleaned = normalizeNumberedPinyinInput(userInput);
  const markedInput = numberedToMarkedPinyin(cleaned).replace(/\s+/g, '');
  const target = expectedMarkedPinyin.trim().toLowerCase().replace(/\s+/g, '').replace(/'/g, '');

  // If user typed without tone number when a tone 1-4 is required, fail!
  if (expectedTone && expectedTone >= 1 && expectedTone <= 4 && !/[1-4]/.test(cleaned) && markedInput === target.replace(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/g, (m) => {
    for (const [base, forms] of Object.entries(TONE_MAP)) {
      if (forms.includes(m)) return base === 'v' ? 'ü' : base;
    }
    return m;
  })) {
    return { matches: false, markedInput };
  }

  return {
    matches: markedInput === target,
    markedInput,
  };
}

export function splitMarkedSyllables(markedPinyin: string, expectedCount: number): string[] {
  const clean = markedPinyin.trim();
  if (!clean) return [];
  if (expectedCount <= 1) return [clean];

  const byDelimiter = clean.split(/[\s'·]+/).filter(Boolean);
  if (byDelimiter.length === expectedCount) return byDelimiter;

  // Handle erhua words like nǎr / hǎowánr where trailing 儿 merges as 'r'
  if (/[^e]r$/i.test(clean)) {
    const base = clean.slice(0, -1);
    const baseSyllables = splitMarkedSyllables(base, expectedCount - 1);
    if (baseSyllables.length === expectedCount - 1) {
      return [...baseSyllables, 'r'];
    }
  }

  // Fallback: split concatenated Pinyin syllables using vowel-nucleus boundaries
  const syllableRegex = /(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:[aāáǎàoōóǒòeēéěèiīíǐìuūúǔùüǖǘǚǜ]+(?:ng|n|r)?(?![aāáǎàoōóǒòeēéěèiīíǐìuūúǔùüǖǘǚǜ]))/gi;
  const matched = clean.replace(/[\s'·]/g, '').match(syllableRegex);
  if (matched && matched.length === expectedCount) return matched;

  return Array(expectedCount).fill(clean);
}

export interface AdaptiveVisibilityState {
  prereqKnownChars: Set<string>;
  prereqNeedsReviewChars: Set<string>;
  masteredLexemeIds: Set<string>;
  /**
   * All unique Books 1–4 prerequisite characters. When provided, `textbook` mode
   * uses provenance-aware visibility so tokens tagged `book1-4` that actually
   * contain Book 5 or untaught extension characters still show Pinyin.
   */
  knownB14Charset?: Set<string>;
  /** Earliest Book 5 lesson number in which each Book 5 生字 is introduced. */
  book5FirstLessonByChar?: Map<string, number>;
  /** Lesson currently being read (1–12), used to detect same/upcoming Book 5 生字. */
  currentLessonNumber?: number;
}

/**
 * Determines whether a TextToken should display Pinyin above it under the chosen PinyinMode.
 */
export function shouldShowPinyin(
  mode: PinyinMode,
  token: Pick<TextToken, 'text' | 'source' | 'lexemeId'>,
  state: AdaptiveVisibilityState
): boolean {
  if (token.source === 'punct' || mode === 'off') return false;
  if (mode === 'full') return true;
  if (mode === 'new-only') {
    return token.source === 'book5-new' || token.source === 'book5-reading' || token.source === 'proper';
  }

  if (mode === 'textbook') {
    if (token.lexemeId && state.masteredLexemeIds.has(token.lexemeId)) {
      return false;
    }
    if (token.source === 'book5-new' || token.source === 'book5-reading' || token.source === 'proper') {
      return true;
    }
    const chars = Array.from(token.text).filter((ch) => /\p{Script=Han}/u.test(ch));
    if (chars.length === 0) return false;
    if (chars.some((ch) => state.prereqNeedsReviewChars.has(ch))) return true;

    // Provenance-aware textbook mode: a token tagged `book1-4` may still contain
    // Book 5 生字 or untaught extension characters (e.g. placed into an earlier
    // lesson than where they are formally taught). The printed textbook prints
    // Pinyin for those, so surface it here rather than silently hiding it.
    if (token.source === 'book1-4' && state.knownB14Charset) {
      for (const ch of chars) {
        if (!state.knownB14Charset.has(ch)) {
          const b5Lesson = state.book5FirstLessonByChar?.get(ch);
          if (b5Lesson === undefined) return true; // extension char outside B1–5 生字表
          if (
            state.currentLessonNumber !== undefined &&
            b5Lesson >= state.currentLessonNumber &&
            !state.masteredLexemeIds.has(`c-${ch}`)
          ) {
            return true; // same/upcoming Book 5 生字 not yet mastered
          }
        }
      }
    }
    return false;
  }

  // Adaptive mode: show Pinyin for unmastered Book 5 words AND any unmastered/flagged Book 1-4 prerequisites
  if (token.lexemeId && state.masteredLexemeIds.has(token.lexemeId)) {
    return false;
  }

  if (token.source === 'book5-new' || token.source === 'book5-reading' || token.source === 'proper') {
    return true;
  }

  // For book1-4 tokens: hide if every character in the token is marked Known (unless explicitly flagged for review)
  const chars = Array.from(token.text).filter((ch) => /\p{Script=Han}/u.test(ch));
  if (chars.length === 0) return false;

  for (const ch of chars) {
    if (state.prereqNeedsReviewChars.has(ch)) return true;
    if (!state.prereqKnownChars.has(ch)) return true;
  }
  return false;
}
