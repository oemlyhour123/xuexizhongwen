import type { TextToken, ToneNum } from '../types/curriculum.ts';
import { LEXEME_MAP, resolveCharacterLexemeId, resolveLexemeId } from '../data/curriculum.ts';
import { getWordLexicon, type LexiconEntry } from '../data/wordLexicon.ts';

export interface SegmentedWord {
  /** Unique within the sentence: `${index}-${text}`. */
  key: string;
  text: string;
  traditional?: string;
  pinyin: string;
  tones: ToneNum[];
  sandhi?: string;
  pos: string;
  en: string;
  /** Optional Khmer gloss — populated only when a verified translation exists. */
  km?: string;
  /** Context-specific gloss when it differs from the dictionary definition. */
  contextualMeaning?: string;
  /** Direct canonical `LEXEME_MAP` id when enrolled as one unit. */
  lexemeId?: string;
  /** Canonical per-character `LEXEME_MAP` ids for safe FSRS constituent fallback. */
  constituentLexemeIds: string[];
  /** True when this token is (one occurrence of) the requested target word. */
  isTarget: boolean;
  isPunct: boolean;
  source: LexiconEntry['source'] | 'pre-tokenized' | 'punct';
}

export interface SegmentSentenceOptions {
  targetWord?: string;
  preTokens?: TextToken[];
  lessonId?: string;
}

/**
 * Curated segmentation boundaries where a longer textbook compound should be
 * split into its meaningful parts for word-by-word study.
 */
const SEGMENT_OVERRIDES: Record<string, readonly string[]> = {
  好主意: ['好', '主意'],
  切成小块: ['切成', '小块'],
};
const OVERRIDE_KEYS = Object.keys(SEGMENT_OVERRIDES).sort((a, b) => b.length - a.length);

const HAN_RE = /\p{Script=Han}/u;
const PUNCT_OR_SYMBOL_RE = /[\p{P}\p{S}]/u;
const WHITESPACE_RE = /\s/u;

let cachedIntlSegmenter: Intl.Segmenter | null | undefined;

function getIntlSegmenter(): Intl.Segmenter | null {
  if (cachedIntlSegmenter !== undefined) return cachedIntlSegmenter;
  try {
    cachedIntlSegmenter =
      typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter('zh-Hans', { granularity: 'word' })
        : null;
  } catch {
    cachedIntlSegmenter = null;
  }
  return cachedIntlSegmenter;
}

function hasHan(text: string): boolean {
  for (const ch of text) {
    if (HAN_RE.test(ch)) return true;
  }
  return false;
}

function constituentLexemeIds(text: string): string[] {
  const ids: string[] = [];
  for (const ch of text) {
    if (!HAN_RE.test(ch)) continue;
    const id = resolveCharacterLexemeId(ch);
    if (id && LEXEME_MAP.has(id) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

interface EntryPushOptions {
  pinyin?: string;
  tones?: ToneNum[];
  sandhi?: string;
  pos?: string;
  en?: string;
  lexemeId?: string;
  source?: SegmentedWord['source'];
}

interface PlainSegmentOptions {
  markTarget: boolean;
  targetWord?: string;
}

/**
 * Segments a Chinese sentence into clickable words.
 *
 * Order of resolution:
 * 1. Optional pre-tokenized `TextToken[]` passthrough (exact Reader Pinyin/tones/sandhi).
 * 2. `targetWord` boundary lock (segments prefix/suffix around the exact target occurrence).
 * 3. Deterministic Forward Maximum Matching over the cached lexicon Trie,
 *    with curated split overrides and optional `Intl.Segmenter` fallback for
 *    unknown multi-character runs.
 */
export function segmentSentence(
  sentence: string,
  options: SegmentSentenceOptions = {}
): SegmentedWord[] {
  const text = typeof sentence === 'string' ? sentence : '';
  const out: SegmentedWord[] = [];
  if (!text) return out;

  const lexicon = getWordLexicon();
  const targetWord = options.targetWord?.trim() || undefined;

  const pushPunct = (value: string, source: SegmentedWord['source'] = 'punct') => {
    out.push({
      key: `${out.length}-${value}`,
      text: value,
      pinyin: '',
      tones: [],
      pos: 'punctuation',
      en: '',
      constituentLexemeIds: [],
      isTarget: false,
      isPunct: true,
      source,
    });
  };

  const pushNumericOrLoan = (value: string) => {
    const existing = lexicon.lookup(value);
    if (existing) {
      pushEntry(value, existing, false);
      return;
    }
    const numeric = /^[0-9０-９]+(?:\.[0-9０-９]+)?$/u.test(value);
    const fallback = lexicon.fallbackFor(value);
    out.push({
      key: `${out.length}-${value}`,
      text: value,
      pinyin: value,
      tones: [],
      pos: numeric ? 'number' : 'loanword',
      en: numeric ? `number ${value}` : `“${value}”`,
      lexemeId: undefined,
      constituentLexemeIds: [],
      isTarget: false,
      isPunct: false,
      source: fallback.source,
    });
  };

  function pushEntry(
    value: string,
    entry: LexiconEntry,
    isTarget: boolean,
    extra?: EntryPushOptions
  ) {
    const fallback = entry.pinyin?.trim() && entry.tones?.length ? null : lexicon.fallbackFor(value);
    const pinyin =
      extra?.pinyin?.trim() || entry.pinyin?.trim() || fallback?.pinyin || value;
    const tones =
      extra?.tones && extra.tones.length > 0
        ? [...extra.tones]
        : entry.tones && entry.tones.length > 0
          ? [...entry.tones]
          : fallback?.tones.length
            ? [...fallback.tones]
            : ([5] as ToneNum[]);
    const pos = extra?.pos?.trim() || entry.pos?.trim() || 'word';
    const en = extra?.en?.trim() || entry.en?.trim() || `Chinese word “${value}”`;
    const safeId = resolveLexemeId(value, extra?.lexemeId ?? entry.lexemeId);

    const segment: SegmentedWord = {
      key: `${out.length}-${value}`,
      text: value,
      traditional: entry.traditional,
      pinyin,
      tones,
      pos,
      en,
      km: entry.km,
      contextualMeaning: entry.contextNote,
      lexemeId: safeId,
      constituentLexemeIds: constituentLexemeIds(value),
      isTarget,
      isPunct: false,
      source: extra?.source ?? entry.source,
    };
    if (extra?.sandhi !== undefined) segment.sandhi = extra.sandhi;
    out.push(segment);
  }

  const tryIntlWordAt = (value: string, start: number): string | null => {
    const segmenter = getIntlSegmenter();
    if (!segmenter) return null;
    try {
      const rest = value.slice(start);
      for (const part of segmenter.segment(rest)) {
        const piece = part.segment;
        if (!piece) continue;
        const hanCount = Array.from(piece).filter((ch) => HAN_RE.test(ch)).length;
        if (part.isWordLike === false || hanCount === 0) return null;
        return hanCount > 1 ? piece : null;
      }
    } catch {
      return null;
    }
    return null;
  };

  function segmentPlain(segmentText: string, opts: PlainSegmentOptions) {
    const { markTarget, targetWord: word } = opts;
    let i = 0;
    while (i < segmentText.length) {
      // 1. Curated split overrides (e.g. 好主意 → 好 + 主意). ────────────────
      const overrideKey = OVERRIDE_KEYS.find((key) => segmentText.startsWith(key, i));
      if (overrideKey) {
        for (const part of SEGMENT_OVERRIDES[overrideKey]) {
          const partEntry = lexicon.lookup(part) ?? lexicon.fallbackFor(part);
          pushEntry(part, partEntry, Boolean(markTarget && word && part === word));
        }
        i += overrideKey.length;
        continue;
      }

      const ch = String.fromCodePoint(segmentText.codePointAt(i)!);

      // 2. Hanzi: longest lexicon match via Trie (FMM). ─────────────────────
      if (HAN_RE.test(ch)) {
        const match = lexicon.matchLongest(segmentText, i);
        if (match) {
          const entry = match.entry;
          pushEntry(entry.word, entry, Boolean(markTarget && word && entry.word === word));
          i += match.length;
          continue;
        }
        // 3. Optional Intl.Segmenter fallback for unknown multi-char runs. ───
        const intlWord = tryIntlWordAt(segmentText, i);
        if (intlWord) {
          const entry = lexicon.lookup(intlWord) ?? lexicon.fallbackFor(intlWord);
          pushEntry(intlWord, entry, Boolean(markTarget && word && intlWord === word));
          i += intlWord.length;
          continue;
        }
        // 4. Single-character fallback (never empty pinyin/pos/en). ──────────
        const entry = lexicon.lookup(ch) ?? lexicon.fallbackFor(ch);
        pushEntry(ch, entry, Boolean(markTarget && word && ch === word));
        i += ch.length;
        continue;
      }

      // 5. Non-Hanzi: punctuation/symbols/whitespace vs digits/Latin runs. ───
      if (WHITESPACE_RE.test(ch) || PUNCT_OR_SYMBOL_RE.test(ch)) {
        pushPunct(ch);
        i += ch.length;
        continue;
      }
      let j = i + ch.length;
      while (j < segmentText.length) {
        const next = String.fromCodePoint(segmentText.codePointAt(j)!);
        if (HAN_RE.test(next) || WHITESPACE_RE.test(next) || PUNCT_OR_SYMBOL_RE.test(next)) break;
        j += next.length;
      }
      pushNumericOrLoan(segmentText.slice(i, j));
      i = j;
    }
  }

  // ── Pre-tokenized Reader passthrough ───────────────────────────────────────
  if (options.preTokens && options.preTokens.length > 0) {
    for (const token of options.preTokens) {
      const value = token.text;
      if (!value) continue;
      if (token.source === 'punct') {
        pushPunct(value);
        continue;
      }
      if (targetWord && value === targetWord) {
        const entry = lexicon.lookup(value) ?? lexicon.fallbackFor(value);
        pushEntry(value, entry, true, {
          pinyin: token.pinyin,
          tones: token.tones,
          sandhi: token.sandhi,
          en: token.gloss,
          lexemeId: token.lexemeId,
          source: 'pre-tokenized',
        });
        continue;
      }
      if (targetWord && value.includes(targetWord) && Array.from(value).length > Array.from(targetWord).length) {
        const at = value.indexOf(targetWord);
        const before = value.slice(0, at);
        const after = value.slice(at + targetWord.length);
        if (before) segmentPlain(before, { markTarget: true, targetWord });
        const targetEntry = lexicon.lookup(targetWord) ?? lexicon.fallbackFor(targetWord);
        pushEntry(targetWord, targetEntry, true, { source: 'pre-tokenized' });
        if (after) segmentPlain(after, { markTarget: true, targetWord });
        continue;
      }
      if (hasHan(value)) {
        const entry = lexicon.lookup(value) ?? lexicon.fallbackFor(value);
        pushEntry(value, entry, false, {
          pinyin: token.pinyin,
          tones: token.tones,
          sandhi: token.sandhi,
          en: token.gloss,
          lexemeId: token.lexemeId,
          source: 'pre-tokenized',
        });
      } else {
        pushNumericOrLoan(value);
      }
    }
    return out;
  }

  // ── Target word boundary lock ─────────────────────────────────────────────
  if (targetWord) {
    const at = text.indexOf(targetWord);
    if (at >= 0) {
      const before = text.slice(0, at);
      const after = text.slice(at + targetWord.length);
      if (before) segmentPlain(before, { markTarget: true, targetWord });
      const entry = lexicon.lookup(targetWord) ?? lexicon.fallbackFor(targetWord);
      pushEntry(targetWord, entry, true);
      if (after) segmentPlain(after, { markTarget: true, targetWord });
      return out;
    }
  }

  segmentPlain(text, { markTarget: true, targetWord });
  return out;
}

/** Joins the surface text of segmented tokens back into the original sentence. */
export function segmentsToText(segments: readonly SegmentedWord[]): string {
  return segments.map((segment) => segment.text).join('');
}

/** Returns the first segment marked as target (or undefined when absent). */
export function findTargetSegment(segments: readonly SegmentedWord[]): SegmentedWord | undefined {
  return segments.find((segment) => segment.isTarget);
}
