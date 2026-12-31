/**
 * Grammar ruby-alignment helpers for the 造句 / Grammar Workshop.
 *
 * Pure TypeScript: no DOM, no React, no side effects. Everything here is a
 * deterministic string transformation so it can be unit-tested in Node and
 * reused by any renderer (Reader, Workshop, print sheets).
 *
 * Two jobs:
 *  1. `splitPinyinSyllables` — chop a tone-marked pinyin string into one
 *     syllable per Hanzi (tone marks are the disambiguating signal).
 *  2. `alignExampleRuby` — glue that onto the characters of an example and
 *     mark the grammar-frame spans so the UI can draw ruby text.
 */

import { splitPinyinSyllables } from './pinyinTools.ts';
export { splitPinyinSyllables } from './pinyinTools.ts';

export interface RubyGrammarToken {
  text: string;
  pinyin: string;
  highlight: boolean;
  isPunct: boolean;
}

export interface PatternRubyPart {
  text: string;
  pinyin?: string;
  isKeyword: boolean;
}

/* ------------------------------------------------------------------ */
/* Grammar frame phrases                                               */
/* ------------------------------------------------------------------ */

/**
 * Curated highlight spans per Book 5 grammar point, derived from the actual
 * examples in src/data/lesson01.ts … lesson12.ts. Spans are matched
 * longest-first and never overlap, so frames like 越来越 win over 越.
 */
const GRAMMAR_PHRASES: Record<string, string[]> = {
  // Lesson 1
  'g-l1-yaoshi': ['要是', '就', '吧'],
  'g-l1-mw': ['几支', '两本', '一双', '两件', '一支', '三本', '这件', '这把', '这家', '支', '双', '件', '把', '家', '行', '张'],
  // Lesson 2
  'g-l2-de': ['得很', '得真', '得'],
  'g-l2-jile': ['极了', '才'],
  // Lesson 3
  'g-l3-ba': ['把', '干干净净', '得'],
  'g-l3-xianranhou': ['先', '然后', '再'],
  // Lesson 4
  'g-l4-ba': ['把', '弄脏了', '喝完了', '了'],
  'g-l4-zenme': ['怎么会', '怎么敢', '怎么能', '呢'],
  // Lesson 5
  'g-l5-potential': ['得着', '不到', '得', '不', '到', '着'],
  'g-l5-conglai': ['从来', '没见过', '没', '过', '不到'],
  // Lesson 6
  'g-l6-shide': ['是从', '下去的', '来的', '是'],
  'g-l6-tiantian': ['天天', '每天', '人人', '都'],
  // Lesson 7
  'g-l7-lin': ['临走', '临行', '临睡前', '临', '恐怕', '赶不上'],
  'g-l7-measure-shoushi': ['那首', '首'],
  // Lesson 8
  'g-l8-yuelaiyue': ['越来越'],
  'g-l8-weile': ['为了'],
  // Lesson 9
  'g-l9-duration': ['二十多个小时', '两节课', '了'],
  'g-l9-zhongyu': ['终于'],
  // Lesson 10
  'g-l10-duozhong': ['多重', '多高', '多远', '多大', '多'],
  'g-l10-yundirection': ['从南方', '用船', '运来', '从', '来'],
  // Lesson 11
  'g-l11-yijiu': ['就', '一'],
  'g-l11-pivotal': ['请', '让', '叫'],
  // Lesson 12
  'g-l12-yinwei': ['因为', '所以', '但是', '虽然'],
  'g-l12-passive': ['被', '成了', '成'],
};

const HAN_RUN_RE = /\p{Script=Han}+/gu;

/** Hanzi-only fallback when a grammar point has no curated entry. */
function phrasesFromPattern(pattern: string): string[] {
  const runs = pattern.match(HAN_RUN_RE) ?? [];
  return runs.map((run) => run.trim()).filter((run) => run.length > 0);
}

/**
 * Highlight spans for one grammar point. Always returns at least one phrase
 * for a non-empty pattern so callers can rely on a non-empty result.
 */
export function getGrammarHighlightPhrases(grammarId: string, pattern: string): string[] {
  const curated = GRAMMAR_PHRASES[grammarId];
  const phrases = curated && curated.length > 0 ? curated : phrasesFromPattern(pattern);

  // De-duplicate while preserving curated order.
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const phrase of phrases) {
    if (!phrase || seen.has(phrase)) continue;
    seen.add(phrase);
    unique.push(phrase);
  }
  return unique;
}

/* ------------------------------------------------------------------ */
/* Example alignment                                                   */
/* ------------------------------------------------------------------ */

const PUNCT_RE = /[\p{P}\p{S}\s]/u;

function isPunctuation(ch: string): boolean {
  return PUNCT_RE.test(ch);
}

/**
 * Align an example sentence with its pinyin, one syllable per Hanzi, and mark
 * the grammar-frame spans.
 *
 * Punctuation keeps `pinyin: ''` and is never highlighted. If the source data
 * has more syllables than characters (a known typo in lesson05), the leading
 * extras are dropped; if it has fewer, the tail is padded with empty strings.
 */
export function alignExampleRuby(
  zh: string,
  pinyin: string,
  grammarId: string,
  pattern: string,
): RubyGrammarToken[] {
  const chars = Array.from(zh);
  const tokens: RubyGrammarToken[] = chars.map((ch) => ({
    text: ch,
    pinyin: '',
    highlight: false,
    isPunct: isPunctuation(ch),
  }));

  const contentIndexes: number[] = [];
  tokens.forEach((token, index) => {
    if (!token.isPunct) contentIndexes.push(index);
  });

  const syllables = splitPinyinSyllables(pinyin);
  const aligned =
    syllables.length > contentIndexes.length
      ? syllables.slice(syllables.length - contentIndexes.length)
      : syllables;

  contentIndexes.forEach((tokenIndex, order) => {
    tokens[tokenIndex].pinyin = aligned[order] ?? '';
  });

  if (contentIndexes.length === 0) return tokens;

  const contentText = contentIndexes.map((i) => tokens[i].text).join('');
  const phrases = getGrammarHighlightPhrases(grammarId, pattern)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  const covered = new Set<number>();
  for (const phrase of phrases) {
    let from = 0;
    for (;;) {
      const at = contentText.indexOf(phrase, from);
      if (at < 0) break;
      const span = Array.from({ length: phrase.length }, (_, k) => at + k);
      if (span.every((k) => !covered.has(k))) {
        for (const k of span) covered.add(k);
      }
      from = at + 1;
    }
  }

  for (const k of covered) {
    const tokenIndex = contentIndexes[k];
    if (tokenIndex !== undefined) tokens[tokenIndex].highlight = true;
  }

  return tokens;
}

/* ------------------------------------------------------------------ */
/* Pattern ruby                                                        */
/* ------------------------------------------------------------------ */

/** Pinyin for every Chinese marker used across the 24 Book 5 patterns. */
const KEYWORD_PINYIN: Record<string, string> = {
  要是: 'yàoshi',
  就: 'jiù',
  吧: 'ba',
  得: 'de',
  很: 'hěn',
  真: 'zhēn',
  极了: 'jíle',
  把: 'bǎ',
  先: 'xiān',
  然后: 'ránhòu',
  再: 'zài',
  怎么会: 'zěnme huì',
  怎么敢: 'zěnme gǎn',
  怎么能: 'zěnme néng',
  呢: 'ne',
  不: 'bù',
  到: 'dào',
  着: 'zháo',
  从来: 'cónglái',
  没: 'méi',
  有: 'yǒu',
  过: 'guo',
  是: 'shì',
  从: 'cóng',
  的: 'de',
  天天: 'tiāntiān',
  每天: 'měitiān',
  人人: 'rénrén',
  都: 'dōu',
  临: 'lín',
  临行: 'línxíng',
  临走: 'línzǒu',
  临睡前: 'línshuìqián',
  首: 'shǒu',
  诗: 'shī',
  歌: 'gē',
  越来越: 'yuèláiyuè',
  为了: 'wèile',
  在: 'zài',
  了: 'le',
  终于: 'zhōngyú',
  多: 'duō',
  多重: 'duōzhòng',
  多高: 'duōgāo',
  多远: 'duōyuǎn',
  多大: 'duōdà',
  一: 'yī',
  请: 'qǐng',
  让: 'ràng',
  叫: 'jiào',
  因为: 'yīnwèi',
  所以: 'suǒyǐ',
  但是: 'dànshì',
  被: 'bèi',
  成: 'chéng',
  这: 'zhè',
  那: 'nà',
  几: 'jǐ',
  量词: 'liàngcí',
};

const MAX_KEYWORD_LENGTH = 4;

/**
 * Split a grammar pattern into renderable parts. Chinese grammar markers
 * become `isKeyword: true` parts carrying ruby pinyin; everything else
 * (Latin words, brackets, slashes, punctuation) is passed through verbatim.
 */
export function buildPatternRuby(pattern: string, _grammarId?: string): PatternRubyPart[] {
  const parts: PatternRubyPart[] = [];
  const segments = pattern.match(/\p{Script=Han}+|[^\p{Script=Han}]+/gu) ?? [];

  for (const segment of segments) {
    if (!/\p{Script=Han}/u.test(segment)) {
      parts.push({ text: segment, isKeyword: false });
      continue;
    }

    const chars = Array.from(segment);
    let pending = '';
    let i = 0;

    while (i < chars.length) {
      let matched = '';
      const maxLen = Math.min(MAX_KEYWORD_LENGTH, chars.length - i);
      for (let len = maxLen; len >= 1; len -= 1) {
        const candidate = chars.slice(i, i + len).join('');
        if (KEYWORD_PINYIN[candidate]) {
          matched = candidate;
          break;
        }
      }

      if (matched) {
        if (pending) {
          parts.push({ text: pending, isKeyword: false });
          pending = '';
        }
        parts.push({ text: matched, pinyin: KEYWORD_PINYIN[matched], isKeyword: true });
        i += Array.from(matched).length;
      } else {
        pending += chars[i];
        i += 1;
      }
    }

    if (pending) parts.push({ text: pending, isKeyword: false });
  }

  return parts;
}
