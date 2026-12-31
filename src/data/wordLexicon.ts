import { pinyin } from 'pinyin-pro';
import {
  ALL_HANZI,
  getHanziLexemeId,
  PREREQS_CATALOG,
  resolveCharacterLexemeId,
  resolveLexemeId,
  VOCAB_BY_WORD,
} from './curriculum.ts';
import { BOOK1_TO_4_GLOSSARY } from './zhongwenBridge.ts';
import { EXAMPLE_WORD_LEXICON } from './exampleWordLexicon.ts';
import { splitMarkedSyllables } from '../lib/pinyinTools.ts';
import type { ToneNum } from '../types/curriculum.ts';

export type LexiconSource =
  | 'book5-vocab'
  | 'book5-hanzi'
  | 'book1-4'
  | 'example-lexicon'
  | 'fallback';

export interface LexiconEntry {
  word: string;
  traditional?: string;
  /** Tone-marked Pinyin; multi-character words are space-separated per syllable. */
  pinyin: string;
  tones: ToneNum[];
  /** Part of speech label, e.g. 'noun', 'verb', 'adjective', 'phrase', 'character'. */
  pos: string;
  /** English definition. */
  en: string;
  /** Optional Khmer definition — only present when a verified translation is populated. */
  km?: string;
  /** Optional contextual / usage note shown as a contextual meaning. */
  contextNote?: string;
  /** Canonical LEXEME_MAP key when this word is directly enrollable. */
  lexemeId?: string;
  source: LexiconSource;
}

const HAN_RE = /\p{Script=Han}/u;
const ALL_HAN_RE = /^\p{Script=Han}+$/u;

/** Reject source labels and untranslated headwords when selecting a definition. */
export function getVerifiedEnglishGloss(gloss: string | undefined, word: string): string | undefined {
  const value = gloss?.trim();
  if (!value || value === word || /^Books 1[–-]4 vocabulary\s*\(/i.test(value)) return undefined;
  return value;
}

export function countHanzi(text: string): number {
  let count = 0;
  for (const ch of text) {
    if (HAN_RE.test(ch)) count += 1;
  }
  return count;
}

/** Ensures multi-syllable Pinyin is normalized to space-separated tone-marked syllables. */
export function normalizeLexiconPinyin(raw: string, word: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  const count = countHanzi(word);
  if (count <= 1) return clean.replace(/\s+/g, ' ');
  // Preserve erhua syllables such as 点儿 diǎnr / 一会儿 yí huìr as one unit.
  if (clean.endsWith('r') && word.endsWith('儿')) return clean;
  const syllables = splitMarkedSyllables(clean, count);
  return syllables.length === count ? syllables.join(' ') : clean;
}

function parseToneNumber(entry: string): ToneNum {
  const match = /(\d)\s*$/.exec(entry);
  const num = match ? Number(match[1]) : 5;
  const clamped = num === 0 ? 5 : Math.min(5, Math.max(1, num));
  return clamped as ToneNum;
}

/** Deterministic pinyin-pro derivation used when curated data does not pin a reading. */
export function derivePinyinAndTones(text: string): { pinyin: string; tones: ToneNum[] } {
  const count = Math.max(1, countHanzi(text));
  try {
    const syllableList = pinyin(text, { toneType: 'symbol', type: 'array' }) as unknown as string[];
    const numberList = pinyin(text, { toneType: 'num', type: 'array' }) as unknown as string[];
    const syllables = Array.isArray(syllableList) ? syllableList.filter((s) => typeof s === 'string' && s.trim()) : [];
    const marks = Array.isArray(numberList) ? numberList.map(parseToneNumber) : [];
    const marked = syllables.length > 0 ? syllables.join(' ') : text;
    const tones =
      marks.length === syllables.length && marks.length > 0
        ? marks
        : Array.from({ length: syllables.length || count }, () => 5 as ToneNum);
    return { pinyin: marked, tones };
  } catch {
    return { pinyin: text, tones: Array.from({ length: count }, () => 5 as ToneNum) };
  }
}

interface TrieNode {
  children: Map<string, TrieNode>;
  entry?: LexiconEntry;
}

export interface WordLexicon {
  entries: ReadonlyMap<string, LexiconEntry>;
  lookup(word: string): LexiconEntry | undefined;
  /** Longest lexicon match starting at `start` (FMM Trie traversal). */
  matchLongest(text: string, start: number): { entry: LexiconEntry; length: number } | null;
  /** Returns a cached lexicon entry for unknown Han text (single charset fallback). */
  fallbackFor(text: string): LexiconEntry;
  maxWordLength: number;
}

let singleton: WordLexicon | null = null;

function buildWordLexicon(): WordLexicon {
  const entries = new Map<string, LexiconEntry>();

  // ── Layer 1 (highest): Book 5 vocabulary (authoritative pinyin, tones, pos, lexemeId) ──
  for (const [word, vocab] of VOCAB_BY_WORD) {
    if (!word) continue;
    const auto = vocab.pinyin?.trim() && vocab.tones?.length ? null : derivePinyinAndTones(word);
    const rawPinyin = vocab.pinyin?.trim() || auto?.pinyin || word;
    const py = normalizeLexiconPinyin(rawPinyin, word);
    const tones = vocab.tones?.length ? [...vocab.tones] : auto?.tones ?? [];
    entries.set(word, {
      word,
      traditional: vocab.traditional,
      pinyin: py || auto?.pinyin || word,
      tones: tones.length ? tones : auto?.tones ?? [5],
      pos: vocab.pos?.trim() || 'word',
      en: getVerifiedEnglishGloss(vocab.gloss, word) ?? word,
      lexemeId: resolveLexemeId(word, vocab.id),
      source: 'book5-vocab',
    });
  }

  // ── Layer 2: Book 5 生字 compounds ──────────────────────────────────────────
  for (const hanzi of ALL_HANZI) {
    for (const comp of hanzi.compounds) {
      const word = comp.word?.trim();
      if (!word || entries.has(word)) continue;
      const auto = comp.pinyin?.trim() && comp.tones?.length ? null : derivePinyinAndTones(word);
      entries.set(word, {
        word,
        pinyin: normalizeLexiconPinyin(comp.pinyin?.trim() || auto?.pinyin || word, word),
        tones: comp.tones?.length ? [...comp.tones] : auto?.tones ?? [5],
        pos: 'compound',
        en: getVerifiedEnglishGloss(comp.gloss, word) ?? word,
        lexemeId: resolveLexemeId(word),
        source: 'book5-hanzi',
      });
    }
  }

  // ── Layer 3: Curated example-sentence lexicon (adds pos/gloss/context & polyphone fixes) ──
  for (const seed of EXAMPLE_WORD_LEXICON) {
    const word = seed.word?.trim();
    if (!word) continue;
    const needsAuto = !seed.pinyin || !seed.tones?.length;
    const auto = needsAuto ? derivePinyinAndTones(word) : null;
    const seedPinyin = normalizeLexiconPinyin(seed.pinyin || auto?.pinyin || word, word);
    const seedTones = seed.tones?.length ? [...seed.tones] : auto?.tones ?? [5];
    const existing = entries.get(word);
    if (existing) {
      const compoundSource = existing.source === 'book5-hanzi';
      entries.set(word, {
        ...existing,
        traditional: existing.traditional ?? seed.traditional,
        pinyin: compoundSource && seed.pinyin ? seedPinyin : existing.pinyin || seedPinyin,
        tones: compoundSource && seed.tones?.length ? seedTones : existing.tones.length ? existing.tones : seedTones,
        pos: existing.pos && existing.pos !== 'compound' ? existing.pos : seed.pos,
        en: getVerifiedEnglishGloss(existing.en, word) ?? getVerifiedEnglishGloss(seed.en, word) ?? word,
        km: existing.km ?? seed.km,
        contextNote: seed.contextNote ?? existing.contextNote,
        lexemeId: resolveLexemeId(word, existing.lexemeId ?? seed.lexemeId),
      });
    } else {
      entries.set(word, {
        word,
        traditional: seed.traditional,
        pinyin: seedPinyin,
        tones: seedTones,
        pos: seed.pos,
        en: getVerifiedEnglishGloss(seed.en, word) ?? word,
        km: seed.km,
        contextNote: seed.contextNote,
        lexemeId: resolveLexemeId(word, seed.lexemeId),
        source: 'example-lexicon',
      });
    }
  }

  // ── Layer 4: Book 5 single characters (生字) ────────────────────────────────
  for (const hanzi of ALL_HANZI) {
    if (entries.has(hanzi.char)) continue;
    const auto = hanzi.pinyin?.trim() ? null : derivePinyinAndTones(hanzi.char);
    entries.set(hanzi.char, {
      word: hanzi.char,
      traditional: hanzi.traditional,
      pinyin: hanzi.pinyin?.trim() || auto?.pinyin || hanzi.char,
      tones: [hanzi.tone],
      pos: 'character',
      en: getVerifiedEnglishGloss(hanzi.gloss, hanzi.char) ?? hanzi.char,
      lexemeId: resolveLexemeId(hanzi.char, getHanziLexemeId(hanzi)),
      source: 'book5-hanzi',
    });
  }

  // ── Layer 5: Books 1–4 prerequisite characters ──────────────────────────────
  for (const prereq of PREREQS_CATALOG) {
    if (entries.has(prereq.char)) continue;
    const auto = prereq.pinyin?.trim() ? null : derivePinyinAndTones(prereq.char);
    const primaryPinyin = (prereq.pinyin || '').split(' / ')[0]?.trim() || auto?.pinyin || prereq.char;
    entries.set(prereq.char, {
      word: prereq.char,
      traditional: prereq.traditional,
      pinyin: primaryPinyin,
      tones: [prereq.tone],
      pos: 'character',
      en: getVerifiedEnglishGloss(prereq.gloss, prereq.char) ?? prereq.char,
      lexemeId: resolveCharacterLexemeId(prereq.char),
      source: 'book1-4',
    });
  }

  // ── Layer 6: Books 1–4 glossary words (lowest static precedence) ────────────
  for (const item of BOOK1_TO_4_GLOSSARY) {
    const word = item.word?.trim();
    if (!word || entries.has(word)) continue;
    const auto = derivePinyinAndTones(word);
    entries.set(word, {
      word,
      pinyin: auto.pinyin || word,
      tones: auto.tones,
      pos: 'word',
      en: word,
      lexemeId: resolveLexemeId(word),
      source: 'book1-4',
    });
  }

  // ── Trie construction (Han-only keys for FMM) ───────────────────────────────
  const root: TrieNode = { children: new Map() };
  let maxWordLength = 1;
  for (const [word, entry] of entries) {
    if (!ALL_HAN_RE.test(word)) continue;
    const chars = Array.from(word);
    maxWordLength = Math.max(maxWordLength, chars.length);
    let node = root;
    for (const ch of chars) {
      let next = node.children.get(ch);
      if (!next) {
        next = { children: new Map() };
        node.children.set(ch, next);
      }
      node = next;
    }
    node.entry = entry;
  }

  const fallbackCache = new Map<string, LexiconEntry>();

  const lexicon: WordLexicon = {
    entries,
    maxWordLength,
    lookup(word: string) {
      return entries.get(word.trim());
    },
    matchLongest(text: string, start: number) {
      let node: TrieNode | undefined = root;
      let cursor = start;
      let best: { entry: LexiconEntry; length: number } | null = null;
      while (cursor < text.length && node) {
        const ch = String.fromCodePoint(text.codePointAt(cursor)!);
        const next: TrieNode | undefined = node.children.get(ch);
        if (!next) break;
        node = next;
        cursor += ch.length;
        if (node.entry) {
          best = { entry: node.entry, length: cursor - start };
        }
      }
      return best;
    },
    fallbackFor(text: string) {
      const key = text.trim();
      const existing = entries.get(key);
      if (existing) return existing;
      const cached = fallbackCache.get(key);
      if (cached) return cached;
      const auto = derivePinyinAndTones(key);
      const single = Array.from(key).filter((ch) => HAN_RE.test(ch)).length <= 1;
      const entry: LexiconEntry = {
        word: key,
        pinyin: auto.pinyin || key,
        tones: auto.tones.length ? auto.tones : [5],
        pos: single ? 'character' : 'word',
        en: single ? `Chinese character “${key}”` : `Chinese word “${key}”`,
        lexemeId: resolveLexemeId(key),
        source: 'fallback',
      };
      fallbackCache.set(key, entry);
      return entry;
    },
  };

  return lexicon;
}

/** Cached singleton structured lexicon (Trie + Map) merging every curriculum source. */
export function getWordLexicon(): WordLexicon {
  if (!singleton) singleton = buildWordLexicon();
  return singleton;
}

export function lookupLexiconEntry(word: string): LexiconEntry | undefined {
  return getWordLexicon().lookup(word);
}
