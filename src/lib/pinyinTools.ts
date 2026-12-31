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

/* ------------------------------------------------------------------ */
/* Tone marks                                                          */
/* ------------------------------------------------------------------ */

/** Tone-marked vowel → plain vowel. */
const TONE_MARKS: Record<string, string> = {
  ā: 'a', á: 'a', ǎ: 'a', à: 'a',
  ē: 'e', é: 'e', ě: 'e', è: 'e',
  ī: 'i', í: 'i', ǐ: 'i', ì: 'i',
  ō: 'o', ó: 'o', ǒ: 'o', ò: 'o',
  ū: 'u', ú: 'u', ǔ: 'u', ù: 'u',
  ǖ: 'ü', ǘ: 'ü', ǚ: 'ü', ǜ: 'ü',
  ń: 'n', ň: 'n', ǹ: 'n',
  ḿ: 'm',
  Ā: 'a', Á: 'a', Ǎ: 'a', À: 'a',
  Ē: 'e', É: 'e', Ě: 'e', È: 'e',
  Ī: 'i', Í: 'i', Ǐ: 'i', Ì: 'i',
  Ō: 'o', Ó: 'o', Ǒ: 'o', Ò: 'o',
  Ū: 'u', Ú: 'u', Ǔ: 'u', Ù: 'u',
  Ǖ: 'ü', Ǘ: 'ü', Ǚ: 'ü', Ǜ: 'ü',
};

const TONE_MARKED = new Set(Object.keys(TONE_MARKS));

/** Strip everything that cannot appear inside a pinyin syllable. */
const NON_PINYIN_RE = /[^A-Za-züÜāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹḿĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛ]/gu;

function stripToneMarks(text: string): string {
  let out = '';
  for (const ch of text) out += TONE_MARKS[ch] ?? ch;
  return out.toLowerCase().replace(/v/g, 'ü');
}

function countToneMarks(text: string): number {
  let n = 0;
  for (const ch of text) if (TONE_MARKED.has(ch)) n += 1;
  return n;
}

/* ------------------------------------------------------------------ */
/* Syllable inventory                                                  */
/* ------------------------------------------------------------------ */

/**
 * Standard Hanyu Pinyin syllable inventory (toneless, ü written as ü).
 * Used as the dictionary for the longest-match splitter.
 */
const SYLLABLE_SOURCE = `
a ai an ang ao
ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu
ca cai can cang cao ce cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo
da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo
e ei en eng er
fa fan fang fei fen feng fo fou fu
ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo
ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo
ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun
ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo
la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lü lüe
ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu
na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nuo nü nüe
o ou
pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu
qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun
ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo
sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo
ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo
wa wai wan wang wei wen weng wo wu
xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun
za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo
`;

const SYLLABLES = new Set(SYLLABLE_SOURCE.split(/\s+/).filter(Boolean));

const MAX_SYLLABLE_LENGTH = 6; // zhuang / chuang / shuang

function isSyllableChunk(chunk: string, atTokenEnd: boolean): boolean {
  if (!chunk) return false;
  if (countToneMarks(chunk) > 1) return false;
  const base = stripToneMarks(chunk);
  if (SYLLABLES.has(base)) return true;
  // Er-hua tail: 这儿 = zhèr → [zhè, r]. Only valid as the final chunk.
  return atTokenEnd && base === 'r';
}

/**
 * Pick the best syllable split for one whitespace-delimited token.
 * Preference order: fewest syllables, then the largest minimum syllable
 * length (this keeps "gāngān" → gān+gān instead of gāng+ān).
 */
function bestSplit(token: string): string[] | null {
  const n = token.length;
  const memo = new Map<number, string[] | null>();

  const compare = (a: string[], b: string[]): number => {
    if (a.length !== b.length) return a.length - b.length;
    const minA = a.reduce((m, s) => Math.min(m, s.length), Infinity);
    const minB = b.reduce((m, s) => Math.min(m, s.length), Infinity);
    return minB - minA;
  };

  const solve = (start: number): string[] | null => {
    if (start === n) return [];
    const cached = memo.get(start);
    if (cached !== undefined) return cached;

    let best: string[] | null = null;
    const maxLen = Math.min(MAX_SYLLABLE_LENGTH, n - start);
    for (let len = maxLen; len >= 1; len -= 1) {
      const chunk = token.slice(start, start + len);
      if (!isSyllableChunk(chunk, start + len === n)) continue;
      const rest = solve(start + len);
      if (!rest) continue;
      const candidate = [chunk, ...rest];
      if (!best || compare(candidate, best) < 0) best = candidate;
    }

    memo.set(start, best);
    return best;
  };

  return solve(0);
}

/**
 * Split a tone-marked Mandarin pinyin string into one syllable per Hanzi.
 *
 * Handles spaces, apostrophes (xī'ān), joined words (gāngānjìngjìng),
 * digraph initials (zh/ch/sh), ü, and er-hua (zhèr → zhè + r).
 * Never throws and never returns `[]` for non-empty input.
 */
export function splitPinyinSyllables(pinyinStr: string): string[] {
  if (!pinyinStr) return [];

  const normalized = pinyinStr.replace(/[’‘`´]/g, "'");
  const tokens = normalized.split(/[\s']+/);
  const out: string[] = [];

  for (const raw of tokens) {
    const token = raw.replace(NON_PINYIN_RE, '');
    if (!token) continue;

    const parts = bestSplit(token);
    if (parts && parts.length > 0) {
      out.push(...parts);
    } else {
      // Unknown/loanword syllable: keep the text rather than dropping it.
      out.push(token);
    }
  }

  if (out.length === 0) {
    const fallback = pinyinStr.trim();
    return fallback ? [fallback] : [];
  }
  return out;
}

/** Return one clean authored reading when syllable alignment is uncertain. */
export function splitMarkedSyllables(markedPinyin: string, expectedCount: number): string[] {
  const cleaned = markedPinyin.trim().replace(/\s+/g, ' ');
  if (!cleaned) return [];
  if (expectedCount <= 1) return [cleaned];
  const syllables = splitPinyinSyllables(cleaned);
  return syllables.length === expectedCount ? syllables : [cleaned];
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
