import { pinyin } from 'pinyin-pro';
import {
  ALL_HANZI,
  ALL_LESSONS,
  BOOK5_UNITS,
  VOCAB_BY_WORD,
  getHanziLexemeId,
  resolveLexemeId,
} from './curriculum.ts';
import { BOOK5_LOOK_ALIKES, BOOK5_REVIEWS } from './book5Reviews.ts';
import {
  CURATED_CONCRETE_CUES,
  getCuratedConcreteCue,
  type WordVisualCue,
} from './wordVisuals.ts';
import {
  hashString,
  normalizeQuizAnswer,
  serializeMatchingAnswer,
  shuffleSeeded,
  type HskSection,
  type MatchingPair,
  type Quiz,
  type QuizQuestion,
} from '../lib/quizEngine.ts';
import type {
  CollocationMatchItem,
  HanziItem,
  LessonData,
  LookAlikePair,
  ReviewClozePassageBlank,
  Sentence,
  UnitReviewData,
  VocabWord,
  ZaojuPrompt,
} from '../types/curriculum.ts';

function sentenceText(s: Sentence): string {
  return s.tokens.map((tk) => tk.text).join('');
}

/**
 * Splits the app's taught Pinyin string into syllables using the Hanzi answer
 * for syllable boundaries, so tone checks match the pinyin shown in lessons.
 */
export function pinyinSyllables(answer: string, taughtPinyin: string): string[] {
  const toneless = pinyin(answer, { toneType: 'none', type: 'array' }) as unknown as string[];
  const rawChars = Array.from(taughtPinyin.replace(/[\s'’]/g, ''));
  if (Array.isArray(toneless) && toneless.length > 0) {
    const out: string[] = [];
    let cursor = 0;
    let ok = true;
    for (const syl of toneless) {
      const len = Array.from(String(syl)).length;
      if (cursor + len > rawChars.length) {
        ok = false;
        break;
      }
      out.push(rawChars.slice(cursor, cursor + len).join(''));
      cursor += len;
    }
    if (ok && cursor === rawChars.length) return out;
  }
  const numeric = pinyin(answer, { toneType: 'num', type: 'array' }) as unknown as string[];
  return Array.isArray(numeric) ? numeric.map(String) : [];
}

function sentencePinyin(s: Sentence): string {
  return s.tokens
    .filter((tk) => tk.source !== 'punct')
    .map((tk) => tk.pinyin)
    .join(' ');
}

function pickDistractors(
  correct: string,
  pool: readonly string[],
  count: number,
  seed: number
): string[] {
  const target = normalizeQuizAnswer(correct);
  const seen = new Set<string>([target]);
  const out: string[] = [];
  for (const candidate of shuffleSeeded(pool, seed)) {
    const norm = normalizeQuizAnswer(candidate);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(candidate);
    if (out.length >= count) break;
  }
  return out;
}

const TONE_GROUPS: Record<string, string[]> = {
  a: ['ā', 'á', 'ǎ', 'à', 'a'],
  e: ['ē', 'é', 'ě', 'è', 'e'],
  i: ['ī', 'í', 'ǐ', 'ì', 'i'],
  o: ['ō', 'ó', 'ǒ', 'ò', 'o'],
  u: ['ū', 'ú', 'ǔ', 'ù', 'u'],
  'ü': ['ǖ', 'ǘ', 'ǚ', 'ǜ', 'ü'],
};

const MARKED_VOWEL_INFO: Map<string, { group: string; index: number }> = (() => {
  const map = new Map<string, { group: string; index: number }>();
  for (const [group, forms] of Object.entries(TONE_GROUPS)) {
    forms.forEach((form, index) => {
      if (index < 4) map.set(form, { group, index });
    });
  }
  return map;
})();

/** Produces a tone-shifted variant of a marked Pinyin string for plausible distractors. */
export function shiftPinyinTone(pinyin: string, shift: number): string {
  const chars = Array.from(pinyin);
  let idx = chars.findIndex((ch) => MARKED_VOWEL_INFO.has(ch));
  if (idx === -1) {
    idx = chars.findIndex((ch) => Object.prototype.hasOwnProperty.call(TONE_GROUPS, ch));
    if (idx === -1) return pinyin;
    const group = TONE_GROUPS[chars[idx]];
    const start = chars[idx] === 'a' ? 0 : 1;
    const next = (start + Math.abs(shift)) % 4;
    chars[idx] = group[next];
    return chars.join('');
  }
  const info = MARKED_VOWEL_INFO.get(chars[idx])!;
  const group = TONE_GROUPS[info.group];
  const next = (info.index + Math.abs(shift)) % 4;
  chars[idx] = group[next];
  return chars.join('');
}

function buildPinyinOptions(correct: string, pool: readonly string[], seed: number): string[] {
  const seen = new Set<string>([normalizeQuizAnswer(correct)]);
  const out: string[] = [correct];
  const tryAdd = (candidate: string) => {
    if (out.length >= 4) return;
    const norm = normalizeQuizAnswer(candidate);
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    out.push(candidate);
  };
  tryAdd(shiftPinyinTone(correct, 1));
  tryAdd(shiftPinyinTone(correct, 2));
  tryAdd(shiftPinyinTone(correct, 3));
  for (const candidate of shuffleSeeded(pool, seed)) {
    tryAdd(candidate);
    if (out.length >= 4) break;
  }
  return shuffleSeeded(out, seed + 7);
}

const ALL_VOCAB_ITEMS: VocabWord[] = (() => {
  const seen = new Set<string>();
  const out: VocabWord[] = [];
  for (const lesson of ALL_LESSONS) {
    for (const v of [...lesson.vocab, ...lesson.readingVocab]) {
      if (seen.has(v.id)) continue;
      seen.add(v.id);
      out.push(v);
    }
  }
  return out;
})();

const VOCAB_GLOSS_POOL: string[] = Array.from(new Set(ALL_VOCAB_ITEMS.map((v) => v.gloss)));
const HANZI_PINYIN_POOL: string[] = Array.from(new Set(ALL_HANZI.map((h) => h.pinyin)));
const HANZI_CHAR_POOL: string[] = Array.from(new Set(ALL_HANZI.map((h) => h.char)));

const ALL_SENTENCES: Array<{ text: string; translation: string; pinyin: string }> = (() => {
  const seen = new Set<string>();
  const out: Array<{ text: string; translation: string; pinyin: string }> = [];
  for (const lesson of ALL_LESSONS) {
    for (const s of [...lesson.keySentences, ...lesson.mainText.slice(0, 2)]) {
      const text = sentenceText(s);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push({ text, translation: s.translation, pinyin: sentencePinyin(s) });
    }
  }
  return out;
})();

const TYPO_CHAR_POOL: string[] = (() => {
  const set = new Set<string>(HANZI_CHAR_POOL);
  for (const review of BOOK5_REVIEWS) {
    for (const item of review.typoFixes ?? []) {
      for (const ch of [...item.wrongChars, ...item.rightChars]) {
        for (const single of Array.from(ch)) set.add(single);
      }
    }
  }
  return Array.from(set);
})();

function shuffleOptions(correct: string, distractors: string[], seed: number): string[] {
  return shuffleSeeded([correct, ...distractors], seed);
}

// ---------------------------------------------------------------------------
// Shared pools, smart distractors, radical labels & sentence-scramble chunker
// ---------------------------------------------------------------------------

const HANZI_TEST_RE = /\p{Script=Han}/u;

function posTokens(pos: string): string[] {
  return pos
    .toLowerCase()
    .split(/[^a-z]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * POS- and length-aware vocabulary distractor picker: prefers Book 5 vocab
 * items sharing a POS token (noun/verb/adjective…) with a similar gloss length
 * before falling back to the broader gloss pool.
 */
function pickVocabDistractors(
  correct: VocabWord,
  pool: readonly VocabWord[],
  count: number,
  seed: number
): string[] {
  const targetGloss = normalizeQuizAnswer(correct.gloss);
  const correctPos = new Set(posTokens(correct.pos));
  const correctLen = Array.from(correct.gloss).length;
  const seen = new Set<string>([targetGloss]);
  const out: string[] = [];

  const take = (candidates: readonly VocabWord[]) => {
    for (const v of candidates) {
      if (out.length >= count) break;
      const norm = normalizeQuizAnswer(v.gloss);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(v.gloss);
    }
  };

  const shuffled = shuffleSeeded(pool, seed);
  const samePos = shuffled
    .filter((v) => posTokens(v.pos).some((token) => correctPos.has(token)))
    .map((v, idx) => ({
      v,
      idx,
      diff: Math.abs(Array.from(v.gloss).length - correctLen),
    }))
    .sort((a, b) => (a.diff !== b.diff ? a.diff - b.diff : a.idx - b.idx))
    .map((entry) => entry.v);
  take(samePos);
  take(shuffled);
  for (const gloss of pickDistractors(correct.gloss, VOCAB_GLOSS_POOL, count, seed + 13)) {
    if (out.length >= count) break;
    const norm = normalizeQuizAnswer(gloss);
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(gloss);
  }
  return out.slice(0, count);
}

/** POS- and length-aware Chinese WORD distractor picker for cloze options. */
function pickVocabWordDistractors(
  correct: VocabWord,
  pool: readonly VocabWord[],
  count: number,
  seed: number
): string[] {
  const seen = new Set<string>([correct.word]);
  const correctPos = new Set(posTokens(correct.pos));
  const correctLen = Array.from(correct.word).length;
  const out: string[] = [];
  const take = (candidates: readonly VocabWord[]) => {
    for (const v of candidates) {
      if (out.length >= count) break;
      if (seen.has(v.word)) continue;
      seen.add(v.word);
      out.push(v.word);
    }
  };
  const shuffled = shuffleSeeded(pool, seed);
  const samePos = shuffled
    .filter((v) => posTokens(v.pos).some((token) => correctPos.has(token)))
    .map((v, idx) => ({
      v,
      idx,
      diff: Math.abs(Array.from(v.word).length - correctLen),
    }))
    .sort((a, b) => (a.diff !== b.diff ? a.diff - b.diff : a.idx - b.idx))
    .map((entry) => entry.v);
  take(samePos);
  take(shuffled);
  for (const ch of shuffleSeeded(HANZI_CHAR_POOL, seed + 17)) {
    if (out.length >= count) break;
    if (seen.has(ch)) continue;
    seen.add(ch);
    out.push(ch);
  }
  return out.slice(0, count);
}

/** Semantic labels for Book 5 radicals (偏旁部首). */
export const RADICAL_LABELS: Record<string, string> = {
  氵: '氵 (water · 三点水)',
  水: '水 (water · 水字旁)',
  木: '木 (wood/tree · 木字旁)',
  口: '口 (mouth · 口字旁)',
  扌: '扌 (hand · 提手旁)',
  手: '手 (hand · 手字旁)',
  讠: '讠 (speech/words · 言字旁)',
  心: '心 (heart/mind · 心字底)',
  忄: '忄 (heart/emotion · 竖心旁)',
  纟: '纟 (silk/thread · 绞丝旁)',
  糸: '糸 (silk/thread · 糸字底)',
  月: '月 (flesh/body or moon · 月字旁)',
  肉: '肉 (flesh/meat · 肉字旁)',
  宀: '宀 (roof · 宝盖头)',
  穴: '穴 (cave · 穴宝盖)',
  亻: '亻 (person · 单人旁)',
  彳: '彳 (step · 双人旁)',
  日: '日 (sun/day · 日字旁)',
  辶: '辶 (walk/motion · 走之儿)',
  刂: '刂 (knife · 立刀旁)',
  刀: '刀 (knife · 刀字旁)',
  艹: '艹 (grass/plants · 草字头)',
  钅: '钅 (metal/gold · 金字旁)',
  革: '革 (leather · 革字旁)',
  页: '页 (head/page · 页字旁)',
  走: '走 (walk/run · 走字旁)',
  冫: '冫 (ice/cold · 两点水)',
  攵: '攵 (action/strike · 反文旁)',
  夂: '夂 (go · 折文儿)',
  十: '十 (ten · 十字头)',
  火: '火 (fire · 火字旁)',
  土: '土 (earth/soil · 提土旁)',
  石: '石 (stone · 石字旁)',
  竹: '竹 (bamboo · 竹字头)',
  米: '米 (rice · 米字旁)',
  目: '目 (eye · 目字旁)',
  耳: '耳 (ear · 耳字旁)',
  足: '足 (foot · 足字旁)',
  车: '车 (vehicle/cart · 车字旁)',
  门: '门 (door/gate · 门字框)',
  雨: '雨 (rain · 雨字头)',
  山: '山 (mountain · 山字旁)',
  虫: '虫 (insect · 虫字旁)',
  犭: '犭 (dog/animal · 反犬旁)',
  马: '马 (horse · 马字旁)',
  鸟: '鸟 (bird · 鸟字旁)',
  女: '女 (woman · 女字旁)',
  广: '广 (shelter · 广字头)',
  疒: '疒 (sickness · 病字旁)',
  礻: '礻 (spirit/rite · 示字旁)',
  衤: '衤 (clothing · 衣字旁)',
  衣: '衣 (clothing · 衣字底)',
  饣: '饣 (food/eat · 食字旁)',
  尸: '尸 (body/roof · 尸字头)',
  支: '支 (branch · 支字旁)',
  行: '行 (walk/row · 行字框)',
  户: '户 (door/household · 户字旁)',
  巾: '巾 (cloth · 巾字旁)',
  囗: '囗 (enclosure · 国字框)',
  又: '又 (again/hand · 又字旁)',
  皿: '皿 (vessel · 皿字底)',
  田: '田 (field · 田字旁)',
  禾: '禾 (grain · 禾木旁)',
  贝: '贝 (shell/money · 贝字旁)',
  欠: '欠 (lack/yawn · 欠字旁)',
  力: '力 (strength · 力字旁)',
  斤: '斤 (axe/weight · 斤字旁)',
  毋: '毋 (mother · 母字底)',
  隹: '隹 (short-tailed bird · 隹字旁)',
  几: '几 (table · 几字旁)',
  八: '八 (eight · 八字底)',
  亠: '亠 (lid · 点横头)',
  立: '立 (stand · 立字旁)',
  方: '方 (square/direction · 方字旁)',
  夕: '夕 (evening · 夕字旁)',
  酉: '酉 (wine jar · 酉字旁)',
  羽: '羽 (feather · 羽字旁)',
  鱼: '鱼 (fish · 鱼字旁)',
  大: '大 (big · 大字头)',
  寸: '寸 (inch · 寸字旁)',
  弓: '弓 (bow · 弓字旁)',
  阝: '阝 (mound/city · 耳刀旁)',
  厂: '厂 (cliff · 偏厂儿)',
  止: '止 (stop · 止字旁)',
  歹: '歹 (bad · 歹字旁)',
  干: '干 (dry/shield · 干字旁)',
  青: '青 (blue-green · 青字旁)',
  里: '里 (village/inside · 里字旁)',
  川: '川 (river · 川字部)',
  齐: '齐 (even · 齐字头)',
  父: '父 (father · 父字头)',
  角: '角 (horn/corner · 角字旁)',
  豕: '豕 (pig · 豕字底)',
  氏: '氏 (clan · 氏字旁)',
  卩: '卩 (seal · 单耳刀)',
  彐: '彐 (snout · 横山)',
  一: '一 (one · 横)',
  丶: '丶 (dot · 点)',
  丿: '丿 (slash · 撇)',
  丨: '丨 (vertical stroke · 竖)',
  氺: '氺 (water · 水字底)',
};

/** Resolves a radical glyph to a semantic label with a clean fallback. */
export function radicalLabel(radical: string, radicalName?: string): string {
  return RADICAL_LABELS[radical] ?? (radicalName ? `${radical} (${radicalName})` : radical);
}

function radicalLabelOf(h: HanziItem): string {
  return radicalLabel(h.radical, h.radicalName);
}

/** Pick radical labels from DISTINCT radicals (never repeats a radical). */
function pickRadicalDistractors(
  targetRadical: string,
  pool: readonly HanziItem[],
  count: number,
  seed: number
): string[] {
  const seen = new Set<string>([targetRadical]);
  const labels = new Set<string>();
  const out: string[] = [];
  for (const h of shuffleSeeded(pool, seed)) {
    if (out.length >= count) break;
    if (seen.has(h.radical)) continue;
    const label = radicalLabelOf(h);
    if (labels.has(label)) continue;
    seen.add(h.radical);
    labels.add(label);
    out.push(label);
  }
  return out;
}

/** Pick characters from DISTINCT radicals, excluding the target radical. */
function pickRadicalDistinctHanzi(
  targetRadical: string,
  pool: readonly HanziItem[],
  count: number,
  seed: number
): HanziItem[] {
  const seen = new Set<string>([targetRadical]);
  const out: HanziItem[] = [];
  for (const h of shuffleSeeded(pool, seed)) {
    if (out.length >= count) break;
    if (seen.has(h.radical)) continue;
    seen.add(h.radical);
    out.push(h);
  }
  return out;
}

/** Build character ↔ radical matching pairs with strictly distinct radicals. */
function buildRadicalPairs(
  pool: readonly HanziItem[],
  count: number,
  seed: number,
  idPrefix: string
): MatchingPair[] {
  const seen = new Set<string>();
  const seenLabels = new Set<string>();
  const picked: HanziItem[] = [];
  for (const h of shuffleSeeded(pool, seed)) {
    if (picked.length >= count) break;
    if (seen.has(h.radical)) continue;
    const label = radicalLabelOf(h);
    if (seenLabels.has(label)) continue;
    seen.add(h.radical);
    seenLabels.add(label);
    picked.push(h);
  }
  return picked.map((h, idx) => ({
    id: `${idPrefix}-${idx + 1}`,
    left: h.char,
    right: radicalLabelOf(h),
  }));
}

/**
 * Look-alike / same-radical character distractor helper: pulls partners from
 * BOOK5_LOOK_ALIKES first, then characters sharing the same radical or tone,
 * then falls back to the supplied pool (HANZI_CHAR_POOL by default).
 */
export function pickLookAlikeCharDistractors(
  correctChar: string,
  count: number,
  seed: number,
  fallbackPool: readonly string[] = HANZI_CHAR_POOL
): string[] {
  const seen = new Set<string>(Array.from(correctChar));
  const out: string[] = [];
  const tryAdd = (ch: string) => {
    if (out.length >= count) return;
    if (!ch || seen.has(ch) || !HANZI_TEST_RE.test(ch)) return;
    seen.add(ch);
    out.push(ch);
  };
  // 1. Direct look-alike partners from Book 5 pairs.
  for (const pair of shuffleSeeded(BOOK5_LOOK_ALIKES, seed)) {
    if (out.length >= count) break;
    if (pair.chars[0] === correctChar) tryAdd(pair.chars[1]);
    if (pair.chars[1] === correctChar) tryAdd(pair.chars[0]);
  }
  // 2. Characters sharing the same radical, then the same tone.
  if (out.length < count) {
    const targetInfo = ALL_HANZI.find((h) => h.char === correctChar);
    if (targetInfo) {
      const sameRadical = ALL_HANZI.filter(
        (h) => h.char !== correctChar && h.radical === targetInfo.radical
      );
      const sameTone = ALL_HANZI.filter(
        (h) =>
          h.char !== correctChar &&
          h.radical !== targetInfo.radical &&
          h.tone === targetInfo.tone
      );
      for (const h of [...shuffleSeeded(sameRadical, seed + 1), ...shuffleSeeded(sameTone, seed + 2)]) {
        tryAdd(h.char);
        if (out.length >= count) break;
      }
    }
  }
  // 3. Fallback pool.
  for (const ch of shuffleSeeded(fallbackPool, seed + 3)) {
    tryAdd(ch);
    if (out.length >= count) break;
  }
  return out.slice(0, count);
}

// ---------------------------------------------------------------------------
// Natural sentence-scramble chunker (连词成句)
// ---------------------------------------------------------------------------

const SCRAMBLE_PARTICLES = new Set(['的', '了', '着', '过', '吗', '吧', '呢', '啊', '地', '得']);
const SCRAMBLE_NUMERAL = new Set(['一', '二', '三', '两', '四', '五', '六', '七', '八', '九', '十', '第']);
const SCRAMBLE_PREFIX = new Set([
  '不', '没', '别', '才', '都', '也', '又', '很', '最', '太', '真', '就', '还', '再', '把', '被',
  '给', '向', '从', '跟', '对', '在', '是', '有', '常', '刚', '更', '每', '只', '先', '总', '空',
  '红', '白', '黑', '大', '小', '新', '旧', '好', '坏', '蓝', '绿', '高', '低', '长', '短', '甜',
  '酸', '苦', '辣', '冷', '热', '远', '近', '美', '香', '快', '多', '少', '这', '那', '哪', '我',
  '你', '他', '她', '它', '谁', '几',
]);
const SCRAMBLE_SUFFIX = new Set([
  '里', '上', '下', '中', '内', '外', '前', '后', '时', '个', '位', '种', '些', '件', '支', '本',
  '家', '辆', '头', '只', '棵', '双', '张', '条', '块', '次', '顿', '杯', '盘', '壶', '座', '首',
  '道', '部', '艘', '颗', '吧', '呢', '啊', '吗',
]);
const SCRAMBLE_CLEAN_RE = /^[\p{Script=Han}a-zA-Z0-9，。！？、；]+$/u;
const SCRAMBLE_TOKEN_RE = /^[\p{Script=Han}a-zA-Z0-9]+$/u;

/**
 * Builds 4–6 meaningful scramble chunks from a clean lesson sentence.
 * Filters out sentences with quotes/colons/em-dashes or awkward token counts,
 * merges trailing particles onto the preceding token, strips punctuation,
 * verifies stripped chunk equality, and guarantees the shuffled display order
 * never equals the canonical answer. Returns null when the sentence is not
 * suitable for a scramble.
 */
export function buildSentenceScrambleChunks(
  sentence: Sentence,
  seed: number
): { answer: string; chunks: string[] } | null {
  const answer = sentenceText(sentence);
  if (!answer || !SCRAMBLE_CLEAN_RE.test(answer)) return null;
  const tokens = sentence.tokens
    .filter((tk) => tk.source !== 'punct')
    .map((tk) => tk.text.trim())
    .filter(Boolean);
  if (tokens.length < 4 || tokens.length > 12) return null;
  if (tokens.some((tk) => !SCRAMBLE_TOKEN_RE.test(tk))) return null;

  const chunks: string[] = [];
  for (const tk of tokens) {
    if (SCRAMBLE_PARTICLES.has(tk) && chunks.length > 0) chunks[chunks.length - 1] += tk;
    else chunks.push(tk);
  }
  // Attach a numeral to a following single-character measure word (一个, 两棵…).
  for (let i = 0; i + 1 < chunks.length; ) {
    const nextLen = Array.from(chunks[i + 1]).length;
    if (
      SCRAMBLE_NUMERAL.has(chunks[i]) &&
      nextLen === 1 &&
      !SCRAMBLE_PREFIX.has(chunks[i + 1]) &&
      !SCRAMBLE_SUFFIX.has(chunks[i])
    ) {
      chunks.splice(i, 2, chunks[i] + chunks[i + 1]);
    } else {
      i += 1;
    }
  }
  while (chunks.length > 6) {
    let merged = false;
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (Array.from(c).length !== 1) continue;
      if ((SCRAMBLE_PREFIX.has(c) || SCRAMBLE_NUMERAL.has(c)) && i + 1 < chunks.length) {
        chunks.splice(i, 2, c + chunks[i + 1]);
        merged = true;
        break;
      }
      if (SCRAMBLE_SUFFIX.has(c) && i > 0) {
        chunks.splice(i - 1, 2, chunks[i - 1] + c);
        merged = true;
        break;
      }
    }
    if (merged) continue;
    let best = 0;
    let bestLen = Infinity;
    for (let i = 0; i + 1 < chunks.length; i++) {
      const len = Array.from(chunks[i]).length + Array.from(chunks[i + 1]).length;
      if (len < bestLen) {
        bestLen = len;
        best = i;
      }
    }
    chunks.splice(best, 2, chunks[best] + chunks[best + 1]);
  }
  if (chunks.length < 4 || chunks.length > 6) return null;

  const strip = (s: string) => s.replace(/[^\p{Script=Han}a-zA-Z0-9]/gu, '');
  if (strip(chunks.join('')) !== strip(answer)) return null;

  let display = shuffleSeeded(chunks, seed);
  if (display.join('') === answer) display = [...display.slice(1), display[0]];
  if (display.join('') === answer) display = [...display].reverse();
  if (display.join('') === answer) return null;
  return { answer, chunks: display };
}

// ---------------------------------------------------------------------------
// Data helpers & reusable question builders
// ---------------------------------------------------------------------------

interface QuestionMeta {
  section?: HskSection;
  part?: string;
}

function dedupeVocab(items: readonly VocabWord[]): VocabWord[] {
  const seen = new Set<string>();
  const out: VocabWord[] = [];
  for (const v of items) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    out.push(v);
  }
  return out;
}

function dedupeHanzi(items: readonly HanziItem[]): HanziItem[] {
  const seen = new Set<string>();
  const out: HanziItem[] = [];
  for (const h of items) {
    if (seen.has(h.char)) continue;
    seen.add(h.char);
    out.push(h);
  }
  return out;
}

function dedupeZaoju(items: readonly ZaojuPrompt[]): ZaojuPrompt[] {
  const seen = new Set<string>();
  const out: ZaojuPrompt[] = [];
  for (const p of items) {
    if (seen.has(p.word)) continue;
    seen.add(p.word);
    out.push(p);
  }
  return out;
}

interface SentenceInfo {
  text: string;
  translation: string;
  pinyin: string;
}

function collectLessonSentences(lessons: readonly LessonData[]): SentenceInfo[] {
  const seen = new Set<string>();
  const out: SentenceInfo[] = [];
  for (const lesson of lessons) {
    const groups = [
      lesson.keySentences,
      lesson.mainText,
      lesson.readingText,
      lesson.dialogue,
      lesson.adultDialogue,
    ];
    for (const group of groups) {
      for (const s of group) {
        const text = sentenceText(s);
        if (!text || !s.translation || seen.has(text)) continue;
        seen.add(text);
        out.push({ text, translation: s.translation, pinyin: sentencePinyin(s) });
      }
    }
  }
  return out;
}

function collectScrambles(
  lessons: readonly LessonData[],
  seed: number
): Array<{ answer: string; chunks: string[] }> {
  const seen = new Set<string>();
  const out: Array<{ answer: string; chunks: string[] }> = [];
  for (const lesson of lessons) {
    const groups = [
      lesson.mainText,
      lesson.keySentences,
      lesson.dialogue,
      lesson.readingText,
      lesson.adultDialogue,
    ];
    for (const group of groups) {
      for (const s of group) {
        const built = buildSentenceScrambleChunks(s, seed + hashString(s.id));
        if (!built || seen.has(built.answer)) continue;
        seen.add(built.answer);
        out.push(built);
      }
    }
  }
  return out;
}

function buildRadicalOfCharQuestion(
  target: HanziItem,
  pool: readonly HanziItem[],
  seed: number,
  meta: { id: string } & QuestionMeta
): QuizQuestion {
  const label = radicalLabelOf(target);
  const distractors = pickRadicalDistractors(target.radical, pool, 3, seed);
  return {
    id: meta.id,
    kind: 'mcq',
    skill: 'Radicals · 偏旁部首',
    prompt: `Which radical (偏旁部首) does 「${target.char}」 use?`,
    promptZh: target.char,
    audioText: target.char,
    options: shuffleOptions(label, distractors, seed + 3),
    answer: label,
    explanation: `「${target.char}」 (${target.pinyin}, ${target.gloss}) uses the ${label} radical.`,
    lexemeId: getHanziLexemeId(target),
    hskSection: meta.section,
    hskPart: meta.part,
  };
}

function buildRadicalPickCharQuestion(
  target: HanziItem,
  pool: readonly HanziItem[],
  seed: number,
  meta: { id: string } & QuestionMeta
): QuizQuestion {
  const label = radicalLabelOf(target);
  const distractors = pickRadicalDistinctHanzi(target.radical, pool, 3, seed).map((h) => h.char);
  return {
    id: meta.id,
    kind: 'mcq',
    skill: 'Radicals · 偏旁部首',
    prompt: `Which character uses the ${label} radical?`,
    audioText: target.char,
    options: shuffleOptions(target.char, distractors, seed + 5),
    answer: target.char,
    explanation: `「${target.char}」 (${target.pinyin}, ${target.gloss}) uses the ${label} radical. The other choices use different radicals.`,
    lexemeId: getHanziLexemeId(target),
    hskSection: meta.section,
    hskPart: meta.part,
  };
}

function buildPinyinToHanziQuestion(
  prefix: string,
  h: HanziItem,
  meta: QuestionMeta
): QuizQuestion {
  const accepted = Array.from(
    new Set([h.char, h.traditional].filter((x): x is string => Boolean(x)))
  );
  return {
    id: `${prefix}-${h.char}`,
    kind: 'pinyin-to-hanzi',
    skill: 'Dictation · 看拼音写汉字',
    prompt: '看拼音写汉字 — write the Chinese character for this Pinyin.',
    detail: `${h.pinyin} — ${h.gloss}`,
    audioText: h.char,
    hint: `Radical: ${radicalLabelOf(h)}`,
    answer: h.char,
    acceptedAnswers: accepted,
    explanation: `${h.pinyin} → 「${h.char}」 — ${h.gloss}.`,
    lexemeId: getHanziLexemeId(h),
    hskSection: meta.section,
    hskPart: meta.part,
  };
}

function buildStrokeHanziQuestion(
  prefix: string,
  h: HanziItem,
  meta: QuestionMeta
): QuizQuestion {
  return {
    id: `${prefix}-${h.char}`,
    kind: 'stroke',
    skill: 'Stroke Writing · 笔画手写',
    prompt: '笔画手写 — write the character from memory.',
    detail: `${h.pinyin} — ${h.gloss}`,
    audioText: h.char,
    hint: `Radical: ${radicalLabelOf(h)}`,
    answer: h.char,
    strokeTarget: h.char,
    visualCueWord: h.char,
    explanation: `${h.pinyin} → 「${h.char}」 — ${h.gloss}.`,
    lexemeId: getHanziLexemeId(h),
    hskSection: meta.section,
    hskPart: meta.part,
  };
}

function buildStrokeVocabQuestion(
  prefix: string,
  v: VocabWord,
  meta: QuestionMeta
): QuizQuestion {
  const charCount = (v.word.match(/\p{Script=Han}/gu) ?? []).length;
  return {
    id: `${prefix}-${v.id}`,
    kind: 'stroke',
    skill: 'Stroke Writing · 笔画手写',
    prompt: '笔画手写 — write the word from memory.',
    detail: `${v.pinyin} — ${v.gloss}`,
    audioText: v.word,
    hint: `${charCount} ${charCount === 1 ? 'character' : 'characters'}`,
    answer: v.word,
    strokeTarget: v.word,
    visualCueWord: v.word,
    explanation: `${v.pinyin} → 「${v.word}」 — ${v.gloss}.`,
    lexemeId: v.id,
    hskSection: meta.section,
    hskPart: meta.part,
  };
}

function buildZaojuQuestion(prefix: string, p: ZaojuPrompt, meta: QuestionMeta): QuizQuestion {
  return {
    id: `${prefix}-zaoju-${p.word}`,
    kind: 'zaoju',
    skill: 'Sentence Creation · 造句',
    prompt: `造句 — write your own sentence using 「${p.word}」.`,
    detail: `${p.pinyin} — ${p.gloss}`,
    hint: p.hint,
    answer: p.models[0],
    zaojuTargetWord: p.word,
    zaojuMinChars: 6,
    zaojuModels: p.models,
    explanation: `Model sentences: ${p.models.join(' / ')}`,
    hskSection: meta.section,
    hskPart: meta.part,
  };
}

function buildMatchingQuestion(params: {
  id: string;
  skill: string;
  prompt: string;
  pairs: MatchingPair[];
  explanation: string;
  section?: HskSection;
  part?: string;
}): QuizQuestion {
  return {
    id: params.id,
    kind: 'matching',
    skill: params.skill,
    prompt: params.prompt,
    pairs: params.pairs,
    answer: serializeMatchingAnswer(params.pairs),
    explanation: params.explanation,
    hskSection: params.section,
    hskPart: params.part,
  };
}

function buildVocabPairsFromOrdered(
  candidates: readonly VocabWord[],
  count: number,
  idPrefix: string
): MatchingPair[] {
  const seenLeft = new Set<string>();
  const seenRight = new Set<string>();
  const picked: VocabWord[] = [];
  for (const v of candidates) {
    if (picked.length >= count) break;
    const rightKey = normalizeQuizAnswer(v.gloss);
    if (!rightKey || seenLeft.has(v.word) || seenRight.has(rightKey)) continue;
    seenLeft.add(v.word);
    seenRight.add(rightKey);
    picked.push(v);
  }
  return picked.map((v, idx) => ({
    id: `${idPrefix}-${idx + 1}`,
    left: v.word,
    right: v.gloss,
    leftSub: v.pinyin,
  }));
}

function buildCollocationPairs(
  group: readonly CollocationMatchItem[],
  idPrefix: string
): MatchingPair[] {
  const seenLeft = new Set<string>();
  const seenRight = new Set<string>();
  const pairs: MatchingPair[] = [];
  for (const item of group) {
    if (pairs.length >= 4) break;
    const leftKey = normalizeQuizAnswer(item.left);
    const rightKey = normalizeQuizAnswer(item.right);
    if (!leftKey || !rightKey || seenLeft.has(leftKey) || seenRight.has(rightKey)) continue;
    seenLeft.add(leftKey);
    seenRight.add(rightKey);
    pairs.push({ id: `${idPrefix}-${pairs.length + 1}`, left: item.left, right: item.right });
  }
  return pairs;
}

function buildLookAlikeQuestion(
  pair: LookAlikePair,
  seed: number,
  meta: { id: string } & QuestionMeta
): QuizQuestion {
  const [a, b] = pair.chars;
  const [glossA, glossB] = pair.glosses;
  const pool = shuffleSeeded(
    BOOK5_LOOK_ALIKES.flatMap((p) => p.chars).filter((ch) => ch !== a && ch !== b),
    seed
  );
  const distractors: string[] = [];
  for (const ch of pool) {
    if (distractors.length >= 3) break;
    if (!distractors.includes(ch)) distractors.push(ch);
  }
  return {
    id: meta.id,
    kind: 'mcq',
    skill: 'Look-Alike · 形近字辨析',
    prompt: `Look-alike check — 「${a}」 means “${glossA}”. Which similar-looking character means “${glossB}”?`,
    promptZh: a,
    audioText: a,
    options: shuffleOptions(b, distractors, seed + 7),
    answer: b,
    explanation: `${pair.distinctionHint} 「${a}」 (${pair.pinyins[0]}) = ${glossA}; 「${b}」 (${pair.pinyins[1]}) = ${glossB}.`,
    hskSection: meta.section,
    hskPart: meta.part,
  };
}

// ---------------------------------------------------------------------------
// Per-lesson quizzes (12): vocabulary, Pinyin/tone, character form, listening,
// spelling/usage, and sentence comprehension — all auto-graded from Book 5.
// ---------------------------------------------------------------------------

function buildLessonQuiz(lesson: LessonData, variant = 0): Quiz {
  const seedBase = hashString(variant === 0 ? lesson.id : `${lesson.id}#v${variant}`);
  const allVocab = dedupeVocab([...lesson.vocab, ...lesson.readingVocab]);
  const allHanzi = dedupeHanzi([...lesson.hanzi, ...lesson.readingHanzi]);
  const mainHanzi = lesson.hanzi.length > 0 ? dedupeHanzi(lesson.hanzi) : allHanzi;
  const lessonSentences = collectLessonSentences([lesson]);
  const radicalPool = [...allHanzi, ...ALL_HANZI];
  const multiCharVocab = allVocab.filter(
    (v) => (v.word.match(/\p{Script=Han}/gu) ?? []).length >= 2
  );

  // ============================ LISTENING (5) ============================
  const listening: QuizQuestion[] = [];

  // 1-2. Listening vocabulary meaning (smart POS distractors, no visual cue to prevent answer leaks)
  const listenVocab = shuffleSeeded(allVocab, seedBase + 1101).slice(0, 2);
  listenVocab.forEach((v, i) => {
    listening.push({
      id: `${lesson.id}-listen-${v.id}`,
      kind: 'mcq',
      skill: 'Listening · 听力辨词',
      prompt: 'Listen carefully — choose the meaning of the word you hear.',
      audioText: v.word,
      hskSection: 'listening',
      hskPart: '听力第一部分 · 听词辨义',
      hint: `Pinyin hint: ${v.pinyin}`,
      options: shuffleOptions(
        v.gloss,
        pickVocabDistractors(v, ALL_VOCAB_ITEMS, 3, seedBase + 601 + i),
        seedBase + 701 + i
      ),
      answer: v.gloss,
      explanation: `You heard 「${v.word}」 (${v.pinyin}) — “${v.gloss}”.`,
      lexemeId: v.id,
    });
  });

  // 3-4. Listening sentence True / False (one true, one mismatched translation)
  const tfSentences = shuffleSeeded(lessonSentences, seedBase + 1201);
  const trueSentence = tfSentences[0];
  const falseSentence = tfSentences[1] ?? tfSentences[0];
  if (trueSentence) {
    listening.push({
      id: `${lesson.id}-listen-tf-true`,
      kind: 'true-false',
      skill: 'Listening · 听力判断',
      prompt: `Listen carefully — True or False: the speaker's sentence means “${trueSentence.translation}”.`,
      audioText: trueSentence.text,
      hskSection: 'listening',
      hskPart: '听力第二部分 · 听句判断',
      options: ['true', 'false'],
      answer: 'true',
      explanation: `True. 「${trueSentence.text}」 (${trueSentence.pinyin}) means “${trueSentence.translation}”.`,
    });
  }
  if (falseSentence) {
    const actualKey = normalizeQuizAnswer(falseSentence.translation);
    const otherTranslations = ALL_SENTENCES.filter(
      (cand) => normalizeQuizAnswer(cand.translation) !== actualKey && cand.text !== falseSentence.text
    );
    const wrong = shuffleSeeded(otherTranslations, seedBase + 1207)[0] ?? {
      translation: 'a completely different idea',
      text: '',
      pinyin: '',
    };
    listening.push({
      id: `${lesson.id}-listen-tf-false`,
      kind: 'true-false',
      skill: 'Listening · 听力判断',
      prompt: `Listen carefully — True or False: the speaker's sentence means “${wrong.translation}”.`,
      audioText: falseSentence.text,
      hskSection: 'listening',
      hskPart: '听力第二部分 · 听句判断',
      options: ['true', 'false'],
      answer: 'false',
      explanation: `False. 「${falseSentence.text}」 (${falseSentence.pinyin}) actually means “${falseSentence.translation}”, not “${wrong.translation}”.`,
    });
  }

  // 5. Listening sentence comprehension (pick the sentence you heard)
  const listenCompPool = shuffleSeeded(lessonSentences, seedBase + 1301);
  const listenCompSentence =
    listenCompPool.find((s) => s.text !== trueSentence?.text && s.text !== falseSentence?.text) ??
    listenCompPool[0] ??
    trueSentence;
  if (listenCompSentence) {
    const distractorPool = ALL_SENTENCES.filter(
      (cand) =>
        cand.text !== listenCompSentence.text &&
        normalizeQuizAnswer(cand.translation) !== normalizeQuizAnswer(listenCompSentence.translation)
    ).map((cand) => cand.text);
    const distractors = pickDistractors(
      listenCompSentence.text,
      distractorPool,
      3,
      seedBase + 1303
    );
    listening.push({
      id: `${lesson.id}-listen-comp`,
      kind: 'mcq',
      skill: 'Listening · 听力理解',
      prompt: 'Listen carefully — which sentence did you hear?',
      audioText: listenCompSentence.text,
      hskSection: 'listening',
      hskPart: '听力第三部分 · 句意/对话理解',
      options: shuffleOptions(listenCompSentence.text, distractors, seedBase + 1307),
      answer: listenCompSentence.text,
      explanation: `「${listenCompSentence.text}」 (${listenCompSentence.pinyin}) — ${listenCompSentence.translation}`,
    });
  }

  // ============================ READING (9) ============================
  const reading: QuizQuestion[] = [];

  // 6-7. Vocabulary meaning (visual recognition, not audio)
  const nonListenVocab = allVocab.filter((v) => !listenVocab.some((lv) => lv.id === v.id));
  const readingVocab = shuffleSeeded(
    nonListenVocab.length >= 2 ? nonListenVocab : allVocab,
    seedBase + 1401
  ).slice(0, 2);
  readingVocab.forEach((v, i) => {
    reading.push({
      id: `${lesson.id}-meaning-${v.id}`,
      kind: 'mcq',
      skill: 'Vocabulary · 词义',
      prompt: 'What does this word mean?',
      promptZh: v.word,
      audioText: v.word,
      hskSection: 'reading',
      hskPart: '阅读第一部分 · 词义辨认',
      options: shuffleOptions(
        v.gloss,
        pickVocabDistractors(v, ALL_VOCAB_ITEMS, 3, seedBase + 101 + i),
        seedBase + 201 + i
      ),
      answer: v.gloss,
      explanation: `「${v.word}」 (${v.pinyin}) means “${v.gloss}”.`,
      lexemeId: v.id,
    });
  });

  // 8-9. Pinyin & Tone
  const pinyinHanzi = shuffleSeeded(
    mainHanzi.length >= 2 ? mainHanzi : allHanzi,
    seedBase + 12
  ).slice(0, 2);
  pinyinHanzi.forEach((h, i) => {
    reading.push({
      id: `${lesson.id}-pinyin-${h.char}`,
      kind: 'mcq',
      skill: 'Pinyin & Tone · 拼音声调',
      prompt: 'Choose the correct Pinyin for this character.',
      promptZh: h.char,
      audioText: h.char,
      hskSection: 'reading',
      hskPart: '阅读第二部分 · 拼音声调',
      options: buildPinyinOptions(h.pinyin, HANZI_PINYIN_POOL, seedBase + 301 + i),
      answer: h.pinyin,
      explanation: `「${h.char}」 is read ${h.pinyin} (tone ${h.tone}) — ${h.gloss}.`,
      lexemeId: getHanziLexemeId(h),
    });
  });

  // 10-11. Radicals MCQ (distinct radicals across options)
  const radicalHanzi = shuffleSeeded(allHanzi, seedBase + 13);
  const radTargetA = radicalHanzi[0] ?? ALL_HANZI[0];
  const radTargetB = radicalHanzi[1] ?? radTargetA;
  reading.push(
    buildRadicalOfCharQuestion(radTargetA, radicalPool, seedBase + 401, {
      id: `${lesson.id}-radical-meaning`,
      section: 'reading',
      part: '阅读第三部分 · 偏旁部首',
    })
  );
  reading.push(
    buildRadicalPickCharQuestion(radTargetB, radicalPool, seedBase + 405, {
      id: `${lesson.id}-radical-char`,
      section: 'reading',
      part: '阅读第三部分 · 偏旁部首',
    })
  );

  // 12. Radical matching (4 distinct-radical characters)
  const radicalPairs = buildRadicalPairs(radicalPool, 4, seedBase + 14, `${lesson.id}-radpair`);
  if (radicalPairs.length >= 3) {
    reading.push(
      buildMatchingQuestion({
        id: `${lesson.id}-radical-match`,
        skill: 'Radicals · 偏旁配对',
        prompt: '偏旁配对 — match each character to its radical (偏旁部首).',
        pairs: radicalPairs,
        explanation: radicalPairs.map((p) => `${p.left} → ${p.right}`).join(' · '),
        section: 'reading',
        part: '阅读第四部分 · 偏旁配对',
      })
    );
  }

  // 13. Vocabulary matching (word ↔ gloss, with pinyin sub-labels)
  const vocabPairs = buildVocabPairsFromOrdered(
    [
      ...shuffleSeeded(allVocab, seedBase + 15),
      ...shuffleSeeded(ALL_VOCAB_ITEMS, seedBase + 16),
    ],
    4,
    `${lesson.id}-vpair`
  );
  if (vocabPairs.length >= 3) {
    reading.push(
      buildMatchingQuestion({
        id: `${lesson.id}-vocab-match`,
        skill: 'Matching · 词语配对',
        prompt: '词语配对 — match each word to its meaning.',
        pairs: vocabPairs,
        explanation: vocabPairs
          .map((p) => `${p.left} (${p.leftSub ?? ''}) → ${p.right}`)
          .join(' · '),
        section: 'reading',
        part: '阅读第五部分 · 词语配对',
      })
    );
  }

  // 14. Sentence comprehension
  const compPool = lessonSentences.filter((s) => s.text !== listenCompSentence?.text);
  const compSentence =
    shuffleSeeded(compPool.length > 0 ? compPool : lessonSentences, seedBase + 1701)[0] ??
    listenCompSentence;
  if (compSentence) {
    const translationKey = normalizeQuizAnswer(compSentence.translation);
    const distractorPool = ALL_SENTENCES.filter(
      (cand) =>
        cand.text !== compSentence.text && normalizeQuizAnswer(cand.translation) !== translationKey
    ).map((cand) => cand.text);
    const distractors = pickDistractors(compSentence.text, distractorPool, 3, seedBase + 801);
    reading.push({
      id: `${lesson.id}-sentence`,
      kind: 'mcq',
      skill: 'Sentence Comprehension · 句意理解',
      prompt: `Which sentence means: “${compSentence.translation}”?`,
      audioText: compSentence.text,
      hskSection: 'reading',
      hskPart: '阅读第六部分 · 句意理解',
      options: shuffleOptions(compSentence.text, distractors, seedBase + 901),
      answer: compSentence.text,
      explanation: `「${compSentence.text}」 (${compSentence.pinyin}) — ${compSentence.translation}`,
    });
  }

  // ============================ WRITING (8) ============================
  const writing: QuizQuestion[] = [];

  // 15-16. 看拼音写汉字 — strict Hanzi-only dictation (no acceptedPinyin)
  const dictationHanzi = shuffleSeeded(
    mainHanzi.length >= 2 ? mainHanzi : allHanzi,
    seedBase + 18
  ).slice(0, 2);
  dictationHanzi.forEach((h, i) => {
    writing.push(
      buildPinyinToHanziQuestion(`${lesson.id}-dict-${i + 1}`, h, {
        section: 'writing',
        part: '书写第二部分 · 看拼音写汉字',
      })
    );
  });

  // 17-18. Stroke writing: 1 single-char Hanzi + 1 multi-char vocab word
  const strokeHanzi =
    shuffleSeeded(mainHanzi, seedBase + 19)[0] ?? shuffleSeeded(ALL_HANZI, seedBase + 19)[0];
  const strokeVocab = shuffleSeeded(
    multiCharVocab.length > 0 ? multiCharVocab : ALL_VOCAB_ITEMS,
    seedBase + 20
  )[0];
  writing.push(
    buildStrokeHanziQuestion(`${lesson.id}-stroke-char`, strokeHanzi, {
      section: 'writing',
      part: '书写第二部分 · 笔画手写',
    })
  );
  writing.push(
    buildStrokeVocabQuestion(`${lesson.id}-stroke-vocab`, strokeVocab, {
      section: 'writing',
      part: '书写第二部分 · 笔画手写',
    })
  );

  // 19. Typed contextual cloze (keeps acceptedPinyin)
  const fillCandidates = shuffleSeeded(
    allVocab.filter((v) => v.exampleSentence.includes(v.word)),
    seedBase + 16
  );
  const fillVocab =
    fillCandidates[0] ??
    shuffleSeeded(
      ALL_VOCAB_ITEMS.filter((v) => v.exampleSentence.includes(v.word)),
      seedBase + 161
    )[0];
  if (fillVocab) {
    const masked = fillVocab.exampleSentence.replace(fillVocab.word, '____');
    const accepted = Array.from(
      new Set([fillVocab.word, fillVocab.traditional].filter(Boolean) as string[])
    );
    writing.push({
      id: `${lesson.id}-fill-${fillVocab.id}`,
      kind: 'fill-blank',
      skill: 'Spelling & Usage · 拼写运用',
      prompt: 'Complete the sentence with the correct Chinese word.',
      detail: `${masked} — ${fillVocab.exampleEnglish}`,
      audioText: fillVocab.exampleSentence,
      hint: `Pinyin: ${fillVocab.pinyin} · ${fillVocab.word.length} ${fillVocab.word.length === 1 ? 'character' : 'characters'}`,
      answer: fillVocab.word,
      acceptedAnswers: accepted,
      acceptedPinyin: [pinyinSyllables(fillVocab.word, fillVocab.pinyin)],
      explanation: `「${fillVocab.word}」 (${fillVocab.pinyin}) — ${fillVocab.exampleSentence} (${fillVocab.exampleEnglish})`,
      lexemeId: fillVocab.id,
      hskSection: 'writing',
      hskPart: '书写第三部分 · 拼写运用',
    });
  }

  // 20-21. Sentence scramble (连词成句)
  const lessonScrambles = collectScrambles([lesson], seedBase + 21);
  const chosenScrambles = shuffleSeeded(lessonScrambles, seedBase + 22).slice(0, 2);
  chosenScrambles.forEach((sc, i) => {
    writing.push({
      id: `${lesson.id}-scramble-${i + 1}`,
      kind: 'scramble',
      skill: 'Sentence Build · 连词成句',
      prompt: '连词成句 — tap the tiles in the correct order.',
      hskSection: 'writing',
      hskPart: '书写第一部分 · 连词成句',
      chunks: sc.chunks,
      answer: sc.answer,
      acceptedAnswers: [sc.answer],
      explanation: `Correct sentence: ${sc.answer}`,
    });
  });

  // 22. Sentence creation (造句)
  const zaojuPool = dedupeZaoju(lesson.zaojuPrompts ?? []);
  const zaojuPrompt =
    shuffleSeeded(zaojuPool, seedBase + 23)[0] ??
    ALL_LESSONS.flatMap((l) => l.zaojuPrompts)[0];
  if (zaojuPrompt) {
    writing.push(
      buildZaojuQuestion(lesson.id, zaojuPrompt, {
        section: 'writing',
        part: '书写第三部分 · 关键词造句',
      })
    );
  }

  const ordered = [
    ...shuffleSeeded(listening, seedBase + 31),
    ...shuffleSeeded(reading, seedBase + 32),
    ...shuffleSeeded(writing, seedBase + 33),
  ];

  return {
    id: lesson.id,
    variant,
    kind: 'lesson',
    lessonId: lesson.id,
    unitNumber: lesson.unit,
    title: `Lesson ${lesson.number} · ${lesson.title}`,
    subtitle: `${lesson.titleEn} — ${lesson.titlePinyin}`,
    questions: ordered,
  };
}

function buildCumulativeQuestions(seedBase: number): QuizQuestion[] {
  const out: QuizQuestion[] = [];

  const vocab = shuffleSeeded(ALL_VOCAB_ITEMS, seedBase + 31).slice(0, 4);
  vocab.forEach((v, i) => {
    const distractors = pickVocabDistractors(v, ALL_VOCAB_ITEMS, 3, seedBase + 1131 + i);
    out.push({
      id: `final-cum-meaning-${v.id}`,
      kind: 'mcq',
      skill: 'Cumulative Vocabulary · 词汇总复习',
      prompt: 'Book 5 cumulative check — what does this word mean?',
      promptZh: v.word,
      audioText: v.word,
      options: shuffleOptions(v.gloss, distractors, seedBase + 1231 + i),
      answer: v.gloss,
      explanation: `「${v.word}」 (${v.pinyin}) means “${v.gloss}”.`,
      lexemeId: v.id,
    });
  });

  const mainHanzi = ALL_HANZI.filter((h) => !h.isReadingOnly);
  const hanzi = shuffleSeeded(mainHanzi, seedBase + 32).slice(0, 3);
  hanzi.forEach((h, i) => {
    out.push({
      id: `final-cum-pinyin-${h.char}`,
      kind: 'mcq',
      skill: 'Cumulative Pinyin · 拼音总复习',
      prompt: 'Book 5 cumulative check — choose the correct Pinyin.',
      promptZh: h.char,
      audioText: h.char,
      options: buildPinyinOptions(h.pinyin, HANZI_PINYIN_POOL, seedBase + 1331 + i),
      answer: h.pinyin,
      explanation: `「${h.char}」 is read ${h.pinyin} (tone ${h.tone}) — ${h.gloss}.`,
      lexemeId: getHanziLexemeId(h),
    });
  });

  const sentences = shuffleSeeded(ALL_SENTENCES, seedBase + 33).slice(0, 3);
  sentences.forEach((s, i) => {
    const translationKey = normalizeQuizAnswer(s.translation);
    const distractorPool = ALL_SENTENCES.filter(
      (cand) => cand.text !== s.text && normalizeQuizAnswer(cand.translation) !== translationKey
    ).map((cand) => cand.text);
    const distractors = pickDistractors(s.text, distractorPool, 3, seedBase + 1431 + i);
    out.push({
      id: `final-cum-sentence-${i}-${hashString(s.text)}`,
      kind: 'mcq',
      skill: 'Cumulative Comprehension · 句意总复习',
      prompt: `Which sentence means: “${s.translation}”?`,
      audioText: s.text,
      options: shuffleOptions(s.text, distractors, seedBase + 1531 + i),
      answer: s.text,
      explanation: `「${s.text}」 (${s.pinyin}) — ${s.translation}`,
    });
  });

  return out;
}

function buildReviewQuiz(review: UnitReviewData, variant = 0): Quiz {
  const seedBase = hashString(variant === 0 ? review.id : `${review.id}#v${variant}`);
  const questions: QuizQuestion[] = [];
  const unitLessons = review.unitNumber
    ? ALL_LESSONS.filter((l) => l.unit === review.unitNumber)
    : ALL_LESSONS;
  const unitHanzi = dedupeHanzi(unitLessons.flatMap((l) => [...l.hanzi, ...l.readingHanzi]));
  const unitVocab = dedupeVocab(unitLessons.flatMap((l) => [...l.vocab, ...l.readingVocab]));
  const radicalPool = [...unitHanzi, ...ALL_HANZI];

  // 1. Pinyin dictation → STRICT Hanzi-only pinyin-to-hanzi (no acceptedPinyin)
  (review.pinyinDictation ?? []).slice(0, 2).forEach((item) => {
    const lexemeId = resolveLexemeId(item.answer);
    questions.push({
      id: `${review.id}-dict-${item.id}`,
      kind: 'pinyin-to-hanzi',
      skill: 'Dictation · 看拼音写汉字',
      prompt: '看拼音写汉字 — write the Chinese word for this Pinyin.',
      detail: `${item.pinyin} — ${item.gloss}`,
      audioText: item.answer,
      hint: `${item.answer.length} ${item.answer.length === 1 ? 'character' : 'characters'}`,
      answer: item.answer,
      acceptedAnswers: [item.answer],
      explanation: `${item.pinyin} → ${item.answer} (${item.gloss})`,
      lexemeId,
    });
  });

  // 2. Pronunciation MCQs
  (review.pronunciationMcqs ?? []).slice(0, 4).forEach((q) => {
    const correctText = q.options.find((o) => o.key === q.correct)?.text ?? '';
    questions.push({
      id: `${review.id}-pron-${q.id}`,
      kind: 'mcq',
      skill: 'Pronunciation · 多音字读音',
      prompt: `Choose the correct Pinyin for the bracketed character 「${q.dottedChar}」.`,
      promptZh: q.promptSentence,
      audioText: q.promptSentence.replace(/[【】]/g, ''),
      options: q.options.map((o) => o.text),
      answer: correctText,
      explanation: q.explanation,
    });
  });

  // 3. Radicals (偏旁部首): componentDrills if present, else generated MCQs
  if ((review.componentDrills ?? []).length > 0) {
    (review.componentDrills ?? []).slice(0, 3).forEach((item) => {
      const isExtract = item.mode === 'extract-radical';
      questions.push({
        id: `${review.id}-comp-${item.id}`,
        kind: 'mcq',
        skill: 'Components · 偏旁部首',
        prompt: isExtract
          ? `Extract the shared radical from 「${item.base}」 that also builds 「${item.target}」.`
          : `Which radical do you add to 「${item.base}」 to build 「${item.target}」?`,
        promptZh: `${item.base} → ${item.target}`,
        options: item.radicalChoices,
        answer: item.radical,
        explanation: item.gloss,
      });
    });
  } else {
    const radHanzi = shuffleSeeded(
      unitHanzi.length > 0 ? unitHanzi : ALL_HANZI,
      seedBase + 301
    );
    const radA = radHanzi[0] ?? ALL_HANZI[0];
    const radB = radHanzi[1] ?? radA;
    questions.push(
      buildRadicalOfCharQuestion(radA, radicalPool, seedBase + 311, {
        id: `${review.id}-rad-meaning`,
      })
    );
    questions.push(
      buildRadicalPickCharQuestion(radB, radicalPool, seedBase + 315, {
        id: `${review.id}-rad-char`,
      })
    );
  }

  // 4. Radical matching item — always included, strictly distinct radicals
  const reviewRadicalPairs = buildRadicalPairs(
    radicalPool,
    4,
    seedBase + 320,
    `${review.id}-radpair`
  );
  if (reviewRadicalPairs.length >= 3) {
    questions.push(
      buildMatchingQuestion({
        id: `${review.id}-radical-match`,
        skill: 'Radicals · 偏旁配对',
        prompt: '偏旁配对 — match each character to its radical (偏旁部首).',
        pairs: reviewRadicalPairs,
        explanation: reviewRadicalPairs.map((p) => `${p.left} → ${p.right}`).join(' · '),
      })
    );
  }

  // 5. Collocation groups → interactive matching (4 unique left/right pairs)
  const collocGroups = shuffleSeeded(review.collocationGroups ?? [], seedBase + 330).slice(0, 2);
  collocGroups.forEach((group, gi) => {
    const pairs = buildCollocationPairs(group, `${review.id}-collocpair-${gi}`);
    if (pairs.length < 3) return;
    questions.push(
      buildMatchingQuestion({
        id: `${review.id}-colloc-match-${gi}`,
        skill: 'Collocation Matching · 词语搭配配对',
        prompt: '词语搭配配对 — match each word to the word it pairs with.',
        pairs,
        explanation: pairs
          .map((p) => {
            const item = group.find((g) => g.left === p.left && g.right === p.right);
            return item ? `${item.left} + ${item.right} = ${item.result} (${item.gloss})` : `${p.left} + ${p.right}`;
          })
          .join(' · '),
      })
    );
  });

  // 6. Typo fixes (character correction MCQ with look-alike/same-radical distractors)
  (review.typoFixes ?? []).slice(0, 3).forEach((item, i) => {
    const wrong = item.wrongChars[0];
    const right = item.rightChars[0];
    if (!wrong || !right) return;
    const distractors = pickLookAlikeCharDistractors(
      right,
      3,
      seedBase + 1601 + i,
      TYPO_CHAR_POOL
    );
    questions.push({
      id: `${review.id}-typo-${item.id}`,
      kind: 'mcq',
      skill: 'Typo Fix · 改错别字',
      prompt: `改正错别字 — which character should replace 【${wrong}】?`,
      detail: item.promptSentence,
      options: shuffleOptions(right, distractors, seedBase + 1701 + i),
      answer: right,
      explanation: `${item.hint} Full correction: ${item.rightChars.join(' / ')}`,
    });
  });

  // 6b. Sentence corrections (改病句): rewrite the flawed sentence
  (review.sentenceCorrections ?? []).slice(0, 3).forEach((item) => {
    questions.push({
      id: `${review.id}-correct-${item.id}`,
      kind: 'fill-blank',
      skill: 'Error Correction · 改病句',
      prompt: '修改病句 — rewrite the sentence to fix the grammar or word-order error.',
      detail: item.wrongSentence,
      hint: item.trapWord ? `Focus on: ${item.trapWord}` : undefined,
      answer: item.modelCorrection,
      acceptedAnswers: [item.modelCorrection],
      explanation: item.explanation,
    });
  });

  // 6c. Cloze passage (短文填空): show one numbered passage and emit one MCQ per blank
  if (review.clozePassage) {
    const cp = review.clozePassage;
    const numberedBlanks = cp.segments
      .map((seg) => seg.blank)
      .filter((blank): blank is ReviewClozePassageBlank => Boolean(blank))
      .map((blank, idx) => ({ blank, number: idx + 1 }));
    const blankNumber = new Map(numberedBlanks.map((b) => [b.blank.id, b.number]));
    const passageText = cp.segments
      .map((seg) =>
        seg.blank ? `（${blankNumber.get(seg.blank.id) ?? '?'}）____` : seg.text
      )
      .join('');
    numberedBlanks.slice(0, 4).forEach(({ blank, number }) => {
      questions.push({
        id: `${review.id}-clozepass-${blank.id}`,
        kind: 'mcq',
        skill: 'Cloze Passage · 短文填空',
        passageTitle: cp.title,
        passageText,
        prompt: `短文填空 — choose the best word for blank (${number}).`,
        options: shuffleSeeded(blank.choices, seedBase + 1570 + number),
        answer: blank.answer,
        explanation: blank.explanation,
      });
    });
  }

  // 7. Cloze banks
  const clozeQuestions: QuizQuestion[] = [];
  for (const group of review.clozeBanks ?? []) {
    for (const item of group.items) {
      clozeQuestions.push({
        id: `${review.id}-cloze-${item.id}`,
        kind: 'mcq',
        skill: 'Cloze · 选词填空',
        prompt: '选词填空 — choose the best word for the blank.',
        detail: `${item.before} ____ ${item.after}`,
        options: group.bank,
        answer: item.answer,
        explanation: item.explanation,
      });
    }
  }
  questions.push(...clozeQuestions.slice(0, 5));

  // 8. Word-order MCQs
  (review.wordOrderMcqs ?? []).slice(0, 4).forEach((q) => {
    const correctText = q.options.find((o) => o.key === q.correct)?.text ?? '';
    questions.push({
      id: `${review.id}-wordorder-${q.id}`,
      kind: 'mcq',
      skill: 'Word Order · 语序',
      prompt: q.prompt,
      options: q.options.map((o) => o.text),
      answer: correctText,
      explanation: q.ruleNote,
    });
  });

  // 9. Sentence scrambles (use review.scrambles if present, else generate)
  if ((review.scrambles ?? []).length > 0) {
    (review.scrambles ?? []).slice(0, 5).forEach((item, i) => {
      let displayChunks = shuffleSeeded(item.chunks, seedBase + 1801 + i);
      if (displayChunks.length > 1 && displayChunks.join('') === item.correctSentence) {
        displayChunks = [...displayChunks.slice(1), displayChunks[0]];
      }
      questions.push({
        id: `${review.id}-scramble-${item.id}`,
        kind: 'scramble',
        skill: 'Sentence Scramble · 连词成句',
        prompt: '连词成句 — tap the tiles in the correct order.',
        detail: item.hint,
        chunks: displayChunks,
        answer: item.correctSentence,
        acceptedAnswers: [item.correctSentence],
        explanation: `Correct sentence: ${item.correctSentence}`,
      });
    });
  } else {
    const generated = shuffleSeeded(
      collectScrambles(unitLessons, seedBase + 1801),
      seedBase + 1811
    ).slice(0, 3);
    generated.forEach((sc, i) => {
      questions.push({
        id: `${review.id}-scramble-gen-${i + 1}`,
        kind: 'scramble',
        skill: 'Sentence Scramble · 连词成句',
        prompt: '连词成句 — tap the tiles in the correct order.',
        chunks: sc.chunks,
        answer: sc.answer,
        acceptedAnswers: [sc.answer],
        explanation: `Correct sentence: ${sc.answer}`,
      });
    });
  }

  // 10. True / False comprehension
  const tfItems: QuizQuestion[] = (review.trueFalseItems ?? []).map((item) => ({
    id: `${review.id}-tf-${item.id}`,
    kind: 'true-false',
    skill: 'Comprehension · 判断对错',
    prompt: item.statement,
    options: ['true', 'false'],
    answer: item.isTrue ? 'true' : 'false',
    explanation: item.explanation,
  }));
  questions.push(...tfItems.slice(0, 4));

  // 11. Short reading passage comprehension (shown with passage context)
  if (review.shortPassage) {
    const passage = review.shortPassage;
    passage.questions.slice(0, 4).forEach((q) => {
      questions.push({
        id: `${review.id}-passage-${q.id}`,
        kind: 'true-false',
        skill: 'Reading Passage · 短文理解',
        prompt: q.statement,
        passageTitle: passage.title,
        passageText: passage.paragraphs.join('\n\n'),
        options: ['true', 'false'],
        answer: q.isTrue ? 'true' : 'false',
        explanation: q.explanation,
      });
    });
  }

  // 12. Stroke Writing (笔画手写): 1 single-char Hanzi + 1 multi-char vocab word
  const strokeHanzi =
    shuffleSeeded(unitHanzi.length > 0 ? unitHanzi : ALL_HANZI, seedBase + 4001)[0] ??
    ALL_HANZI[0];
  const multiCharVocab = unitVocab.filter(
    (v) => (v.word.match(/\p{Script=Han}/gu) ?? []).length >= 2
  );
  const strokeVocab =
    shuffleSeeded(multiCharVocab.length > 0 ? multiCharVocab : ALL_VOCAB_ITEMS, seedBase + 4002)[0];
  questions.push(buildStrokeHanziQuestion(`${review.id}-stroke-char`, strokeHanzi, {}));
  if (strokeVocab) {
    questions.push(buildStrokeVocabQuestion(`${review.id}-stroke-vocab`, strokeVocab, {}));
  }

  // 13. Sentence Creation (造句): 1x from the unit's (or full-book) zaoju prompts
  const zaojuPool = dedupeZaoju(unitLessons.flatMap((l) => l.zaojuPrompts));
  const reviewZaoju =
    shuffleSeeded(zaojuPool, seedBase + 5001)[0] ??
    ALL_LESSONS.flatMap((l) => l.zaojuPrompts)[0];
  if (reviewZaoju) {
    questions.push(buildZaojuQuestion(review.id, reviewZaoju, {}));
  }

  // Final review: add cumulative Book 5 checks so the capstone covers all lessons
  if (review.id === 'final-review') {
    questions.push(...buildCumulativeQuestions(seedBase));
  }

  const shortLabel =
    review.id === 'final-review'
      ? '总练习 · Book 5 Final Review'
      : `综合练习（${['一', '二', '三', '四'][(review.unitNumber ?? 1) - 1]}）· Unit ${review.unitNumber} Review`;

  return {
    id: review.id,
    variant,
    kind: 'review',
    reviewId: review.id,
    unitNumber: review.unitNumber,
    title: shortLabel,
    subtitle: review.subtitle,
    questions: shuffleSeeded(questions, seedBase + 999),
  };
}

// ---------------------------------------------------------------------------
// HSK-pattern Mock Exams (5): 4 unit exams (24 Qs) + 1 Book 5 capstone (36 Qs).
// 8 Listening / 8 Reading / 8 Writing per unit exam; 12/12/12 for the capstone.
// ---------------------------------------------------------------------------

const HSK_UNIT_LABEL = 'HSK 2.0 Level 3 / HSK 3.0 Band 2-3';
const HSK_FULL_LABEL = 'HSK 2.0 Level 3 / HSK 3.0 Band 3 Capstone';

interface HskMockCounts {
  vocabListen: number;
  tfListen: number;
  compListen: number;
  /** Reading Part 2 · 选词填空 (cloze). */
  cloze: number;
  /** Reading Part 3 · 改病句 / 改错别字 MCQ. */
  errorFix: number;
  passageTf: number;
  radical: number;
  lookAlike: number;
  scramble: number;
  dictation: number;
  stroke: number;
  zaoju: number;
}

// Reading = matching(1) + cloze(2) + errorFix(1) + passageTf(2) + radical(1) + lookAlike(1) = 8
const HSK_UNIT_COUNTS: HskMockCounts = {
  vocabListen: 3,
  tfListen: 2,
  compListen: 3,
  cloze: 2,
  errorFix: 1,
  passageTf: 2,
  radical: 1,
  lookAlike: 1,
  scramble: 2,
  dictation: 2,
  stroke: 2,
  zaoju: 2,
};

// Reading = matching(2) + cloze(3) + errorFix(1) + passageTf(3) + radical(2) + lookAlike(1) = 12
const HSK_FULL_COUNTS: HskMockCounts = {
  vocabListen: 5,
  tfListen: 3,
  compListen: 4,
  cloze: 3,
  errorFix: 1,
  passageTf: 3,
  radical: 2,
  lookAlike: 1,
  scramble: 3,
  dictation: 3,
  stroke: 3,
  zaoju: 3,
};

interface HskMockSpec {
  id: string;
  lessons: LessonData[];
  unitNumber?: number;
  full: boolean;
  title: string;
  subtitle: string;
}

const HSK_LISTEN_P1 = '听力第一部分 · 听音辨词';
const HSK_LISTEN_P1_PIC = '听力第一部分 · 听词选图';
const HSK_LISTEN_P2 = '听力第二部分 · 听句判断';
const HSK_LISTEN_P3 = '听力第三部分 · 句意/对话理解';
const HSK_LISTEN_P3_DIALOG = '听力第三部分 · 短对话理解';
const HSK_READ_P1 = '阅读第一部分 · 词语配对';
const HSK_READ_P2 = '阅读第二部分 · 选词填空';
const HSK_READ_P3 = '阅读第三部分 · 短文理解与偏旁字形';
const HSK_READ_P3_FIX = '阅读第三部分 · 改病句/改错别字';
const HSK_WRITE_P1 = '书写第一部分 · 连词成句';
const HSK_WRITE_P2 = '书写第二部分 · 看拼音写汉字与笔画手写';
const HSK_WRITE_P3 = '书写第三部分 · 关键词造句';

interface DialogueExchange {
  text: string;
  translation: string;
  lessonId: string;
}

/**
 * Real 2-turn short dialogue exchanges mined from every lesson's dialogue and
 * adultDialogue (adjacent turns with non-empty text + translation).
 */
const DIALOGUE_EXCHANGES: DialogueExchange[] = (() => {
  const out: DialogueExchange[] = [];
  const seen = new Set<string>();
  for (const lesson of ALL_LESSONS) {
    for (const turns of [lesson.dialogue, lesson.adultDialogue]) {
      for (let i = 0; i + 1 < (turns?.length ?? 0); i++) {
        const a = turns[i];
        const b = turns[i + 1];
        const aText = sentenceText(a).trim();
        const bText = sentenceText(b).trim();
        const aTr = (a.translation ?? '').trim();
        const bTr = (b.translation ?? '').trim();
        if (!aText || !bText || !aTr || !bTr) continue;
        const key = `${aText}|||${bText}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ text: `${aText} ${bText}`, translation: `${aTr} ${bTr}`, lessonId: lesson.id });
      }
    }
  }
  return out;
})();

const ALL_SENTENCE_CORRECTIONS = BOOK5_REVIEWS.flatMap((r) => r.sentenceCorrections ?? []);

/**
 * HSK Reading Part 3 error-correction item: 改错别字 (typoFixes) →
 * 改病句 (sentenceCorrections) → unavoidable fallback 语序 (wordOrderMcqs,
 * e.g. Unit 1 whose review has neither typo fixes nor sentence corrections).
 */
function buildHskErrorFixQuestion(
  reviews: readonly UnitReviewData[],
  id: string,
  seed: number
): QuizQuestion | null {
  const typoItems = reviews.flatMap((r) => r.typoFixes ?? []);
  const correctionItems = reviews.flatMap((r) => r.sentenceCorrections ?? []);
  const orderItems = reviews.flatMap((r) => r.wordOrderMcqs ?? []);

  const buildTypo = (): QuizQuestion | null => {
    if (typoItems.length === 0) return null;
    const item = shuffleSeeded(typoItems, seed + 11)[0];
    const wrong = item.wrongChars[0];
    const right = item.rightChars[0];
    if (!wrong || !right) return null;
    const distractors = pickLookAlikeCharDistractors(right, 3, seed + 12, TYPO_CHAR_POOL);
    if (distractors.length < 3) return null;
    return {
      id,
      kind: 'mcq',
      skill: 'Reading · 改错别字',
      prompt: `阅读第三部分 — 改错别字: which character should replace 【${wrong}】?`,
      detail: item.promptSentence,
      options: shuffleOptions(right, distractors, seed + 13),
      answer: right,
      hskSection: 'reading',
      hskPart: HSK_READ_P3_FIX,
      explanation: `${item.hint} Full correction: ${item.rightChars.join(' / ')}`,
    };
  };

  const buildCorrection = (): QuizQuestion | null => {
    if (correctionItems.length === 0) return null;
    const item = shuffleSeeded(correctionItems, seed + 21)[0];
    const pool = ALL_SENTENCE_CORRECTIONS.map((c) => c.modelCorrection);
    const distractors = pickDistractors(item.modelCorrection, pool, 3, seed + 22);
    if (distractors.length < 3) return null;
    return {
      id,
      kind: 'mcq',
      skill: 'Reading · 改病句',
      prompt:
        '阅读第三部分 — 改病句: choose the sentence that correctly rewrites the flawed sentence above.',
      promptZh: item.wrongSentence,
      options: shuffleOptions(item.modelCorrection, distractors, seed + 23),
      answer: item.modelCorrection,
      hskSection: 'reading',
      hskPart: HSK_READ_P3_FIX,
      explanation: item.explanation,
    };
  };

  const buildWordOrder = (): QuizQuestion | null => {
    if (orderItems.length === 0) return null;
    const item = shuffleSeeded(orderItems, seed + 31)[0];
    const correctText = item.options.find((o) => o.key === item.correct)?.text ?? '';
    if (!correctText) return null;
    return {
      id,
      kind: 'mcq',
      skill: 'Reading · 语序',
      prompt: `阅读第三部分 — 语序: ${item.prompt}`,
      options: item.options.map((o) => o.text),
      answer: correctText,
      hskSection: 'reading',
      hskPart: HSK_READ_P3_FIX,
      explanation: item.ruleNote,
    };
  };

  const preferTypo =
    typoItems.length > 0 &&
    (correctionItems.length === 0 || Math.abs(Math.trunc(seed)) % 2 === 0);
  const builders = preferTypo
    ? [buildTypo, buildCorrection, buildWordOrder]
    : [buildCorrection, buildTypo, buildWordOrder];
  for (const build of builders) {
    const built = build();
    if (built) return built;
  }
  return null;
}

function buildHskMockExam(spec: HskMockSpec, variant = 0): Quiz {
  const { id, lessons, full } = spec;
  const counts = full ? HSK_FULL_COUNTS : HSK_UNIT_COUNTS;
  const seedBase = hashString(variant === 0 ? id : `${id}#v${variant}`);

  const vocabPool = dedupeVocab(lessons.flatMap((l) => [...l.vocab, ...l.readingVocab]));
  const hanziPool = dedupeHanzi(lessons.flatMap((l) => [...l.hanzi, ...l.readingHanzi]));
  const radicalPool = [...hanziPool, ...ALL_HANZI];
  const sentences = collectLessonSentences(lessons);
  const scrambles = collectScrambles(lessons, seedBase + 21);
  const lookAlikePool = full
    ? BOOK5_LOOK_ALIKES
    : BOOK5_LOOK_ALIKES.filter(
        (p) => spec.unitNumber !== undefined && p.unitId === `unit-${spec.unitNumber}`
      );

  // ============================ LISTENING ============================
  const listening: QuizQuestion[] = [];

  // Part 1a — 听词选图: unlabeled Picture-Match using ONLY curated concrete cues.
  // Words come from vocabPool first, then unit hanzi (chars + compounds) if needed.
  const vocabBank = dedupeVocab([...vocabPool, ...ALL_VOCAB_ITEMS]);
  const pictureTarget = Math.min(counts.vocabListen, full ? 3 : 2);
  const pictureCandidates: Array<{ word: string; lexemeId?: string }> = [];
  const seenPictureWords = new Set<string>();
  const addPictureCandidate = (word: string, lexemeId?: string) => {
    if (seenPictureWords.has(word)) return;
    if (!getCuratedConcreteCue(word)) return;
    seenPictureWords.add(word);
    pictureCandidates.push({ word, lexemeId });
  };
  for (const v of shuffleSeeded(vocabPool, seedBase + 1001)) {
    addPictureCandidate(v.word, v.id);
  }
  if (pictureCandidates.length < pictureTarget) {
    for (const h of shuffleSeeded(hanziPool, seedBase + 1002)) {
      addPictureCandidate(h.char);
      for (const comp of h.compounds ?? []) addPictureCandidate(comp.word);
    }
  }
  const picturePicks = pictureCandidates.slice(0, pictureTarget);
  const usedPart1Words = new Set<string>(picturePicks.map((p) => p.word));

  picturePicks.forEach((pick, i) => {
    const cue = getCuratedConcreteCue(pick.word);
    if (!cue) return;
    const distractorCues: WordVisualCue[] = [];
    const usedGlyphs = new Set<string>([cue.glyph]);
    const usedWords = new Set<string>([pick.word]);
    for (const cand of shuffleSeeded(CURATED_CONCRETE_CUES, seedBase + 1050 + i)) {
      if (distractorCues.length >= 3) break;
      if (usedGlyphs.has(cand.glyph) || usedWords.has(cand.word)) continue;
      usedGlyphs.add(cand.glyph);
      usedWords.add(cand.word);
      distractorCues.push(cand);
    }
    if (distractorCues.length < 3) return;
    const options = shuffleOptions(
      pick.word,
      distractorCues.map((c) => c.word),
      seedBase + 1080 + i
    );
    const optionVisuals: Record<string, { glyph: string; category: string }> = {};
    for (const opt of options) {
      const optCue = getCuratedConcreteCue(opt);
      if (optCue) optionVisuals[opt] = { glyph: optCue.glyph, category: optCue.category };
    }
    const vocabInfo = VOCAB_BY_WORD.get(pick.word);
    const lexemeId = pick.lexemeId ?? vocabInfo?.id ?? resolveLexemeId(pick.word);
    listening.push({
      id: `${id}-l1-pic-${i + 1}`,
      kind: 'mcq',
      skill: 'Listening · 听词选图',
      prompt: '听力第一部分 — Listen to the word and choose the matching picture.',
      audioText: pick.word,
      maxAudioPlays: 2,
      hskSection: 'listening',
      hskPart: HSK_LISTEN_P1_PIC,
      options,
      optionVisuals,
      answer: pick.word,
      explanation: `You heard 「${pick.word}」 (${vocabInfo?.pinyin ?? pinyin(pick.word)}) — picture: ${
        vocabInfo?.gloss ?? cue.sceneLabel
      }.`,
      ...(lexemeId ? { lexemeId } : {}),
    });
  });

  // Part 1b — 听音辨词: Chinese Word Recognition (4 Hanzi options, ZERO English).
  const pictureBuiltCount = listening.filter((q) => q.hskPart === HSK_LISTEN_P1_PIC).length;
  const wordRecognitionCount = Math.max(0, counts.vocabListen - pictureBuiltCount);
  shuffleSeeded(vocabPool, seedBase + 1001)
    .filter((v) => !usedPart1Words.has(v.word))
    .slice(0, wordRecognitionCount)
    .forEach((v, i) => {
      const wordDistractors = pickVocabWordDistractors(v, vocabBank, 3, seedBase + 1100 + i);
      listening.push({
        id: `${id}-l1-${v.id}`,
        kind: 'mcq',
        skill: 'Listening · 听音辨词',
        prompt: '听力第一部分 — Listen and choose the word you hear.',
        audioText: v.word,
        maxAudioPlays: 2,
        hskSection: 'listening',
        hskPart: HSK_LISTEN_P1,
        options: shuffleOptions(v.word, wordDistractors, seedBase + 1200 + i),
        answer: v.word,
        explanation: `You heard 「${v.word}」 (${v.pinyin}) — “${v.gloss}”.`,
        lexemeId: v.id,
      });
    });

  // Part 2 — 听句判断 (audio sentence true/false)
  const tfSentences = shuffleSeeded(sentences, seedBase + 1301).slice(0, counts.tfListen);
  tfSentences.forEach((s, i) => {
    const makeFalse = i % 2 === 1;
    if (!makeFalse) {
      listening.push({
        id: `${id}-l2-${i + 1}`,
        kind: 'true-false',
        skill: 'Listening · 听句判断',
        prompt: `听力第二部分 — True or False: the speaker's sentence means “${s.translation}”.`,
        audioText: s.text,
        maxAudioPlays: 2,
        hskSection: 'listening',
        hskPart: HSK_LISTEN_P2,
        options: ['true', 'false'],
        answer: 'true',
        explanation: `True. 「${s.text}」 (${s.pinyin}) means “${s.translation}”.`,
      });
    } else {
      const key = normalizeQuizAnswer(s.translation);
      const wrong = shuffleSeeded(
        ALL_SENTENCES.filter(
          (cand) => normalizeQuizAnswer(cand.translation) !== key && cand.text !== s.text
        ),
        seedBase + 1350 + i
      )[0];
      const claim = wrong?.translation ?? 'something completely different.';
      listening.push({
        id: `${id}-l2-${i + 1}`,
        kind: 'true-false',
        skill: 'Listening · 听句判断',
        prompt: `听力第二部分 — True or False: the speaker's sentence means “${claim}”.`,
        audioText: s.text,
        maxAudioPlays: 2,
        hskSection: 'listening',
        hskPart: HSK_LISTEN_P2,
        options: ['true', 'false'],
        answer: 'false',
        explanation: `False. 「${s.text}」 (${s.pinyin}) actually means “${s.translation}”, not “${claim}”.`,
      });
    }
  });

  // Part 3a — 短对话理解: real 2-turn dialogue exchanges (up to 2 per exam)
  const lessonIdSet = new Set(lessons.map((l) => l.id));
  const unitExchanges = DIALOGUE_EXCHANGES.filter((ex) => lessonIdSet.has(ex.lessonId));
  const exchangeDistractorPool = Array.from(
    new Set([
      ...DIALOGUE_EXCHANGES.map((ex) => ex.translation),
      ...unitExchanges.map((ex) => ex.translation),
    ])
  );
  const dialoguePicks = shuffleSeeded(unitExchanges, seedBase + 1381).slice(
    0,
    Math.min(2, counts.compListen)
  );
  let dialogueBuiltCount = 0;
  dialoguePicks.forEach((ex, i) => {
    const distractors = pickDistractors(
      ex.translation,
      exchangeDistractorPool,
      3,
      seedBase + 1390 + i
    );
    if (distractors.length < 3) return;
    dialogueBuiltCount += 1;
    listening.push({
      id: `${id}-l3-dialog-${i + 1}`,
      kind: 'mcq',
      skill: 'Listening · 短对话理解',
      prompt: '听力第三部分 — Listen to the short dialogue and choose the best summary.',
      audioText: ex.text,
      maxAudioPlays: 2,
      hskSection: 'listening',
      hskPart: HSK_LISTEN_P3_DIALOG,
      options: shuffleOptions(ex.translation, distractors, seedBase + 1430 + i),
      answer: ex.translation,
      explanation: `「${ex.text}」 — ${ex.translation}`,
    });
  });

  // Part 3b — Single-sentence comprehension for any remaining Part 3 slots
  const singleCompCount = Math.max(0, counts.compListen - dialogueBuiltCount);
  shuffleSeeded(sentences, seedBase + 1401)
    .slice(0, singleCompCount)
    .forEach((s, i) => {
      const key = normalizeQuizAnswer(s.translation);
      const distractorPool = ALL_SENTENCES.filter(
        (cand) => cand.text !== s.text && normalizeQuizAnswer(cand.translation) !== key
      ).map((cand) => cand.translation);
      const distractors = pickDistractors(s.translation, distractorPool, 3, seedBase + 1410 + i);
      listening.push({
        id: `${id}-l3-${i + 1}`,
        kind: 'mcq',
        skill: 'Listening · 句意理解',
        prompt: '听力第三部分 — Listen carefully and choose what the speaker means.',
        audioText: s.text,
        maxAudioPlays: 2,
        hskSection: 'listening',
        hskPart: HSK_LISTEN_P3,
        options: shuffleOptions(s.translation, distractors, seedBase + 1450 + i),
        answer: s.translation,
        explanation: `「${s.text}」 (${s.pinyin}) — ${s.translation}`,
      });
    });

  // ============================ READING ============================
  const reading: QuizQuestion[] = [];

  // Part 1 — 词语配对 (interactive matching)
  const vocabPairs = buildVocabPairsFromOrdered(
    [
      ...shuffleSeeded(vocabPool, seedBase + 2001),
      ...shuffleSeeded(ALL_VOCAB_ITEMS, seedBase + 2002),
    ],
    4,
    `${id}-r1p`
  );
  if (vocabPairs.length >= 3) {
    reading.push(
      buildMatchingQuestion({
        id: `${id}-r1-vocab-match`,
        skill: 'Matching · 词语配对',
        prompt: '阅读第一部分 — 词语配对: match each word to its meaning.',
        pairs: vocabPairs,
        explanation: vocabPairs
          .map((p) => `${p.left} (${p.leftSub ?? ''}) → ${p.right}`)
          .join(' · '),
        section: 'reading',
        part: HSK_READ_P1,
      })
    );
  }
  if (full) {
    const collocCandidates = shuffleSeeded(
      BOOK5_REVIEWS.flatMap((r) => r.collocationGroups ?? []),
      seedBase + 2005
    );
    let secondMatching: MatchingPair[] = [];
    let secondExplanation = '';
    for (const group of collocCandidates) {
      const candidate = buildCollocationPairs(group, `${id}-r1c`);
      if (candidate.length >= 4) {
        secondMatching = candidate;
        secondExplanation = candidate
          .map((p) => {
            const item = group.find((g) => g.left === p.left && g.right === p.right);
            return item ? `${item.left} + ${item.right} = ${item.result} (${item.gloss})` : '';
          })
          .filter(Boolean)
          .join(' · ');
        break;
      }
    }
    let secondSkill = 'Matching · 词语搭配配对';
    let secondPrompt = '阅读第一部分 — 词语搭配配对: match each word to the word it pairs with.';
    if (secondMatching.length < 3) {
      secondMatching = buildVocabPairsFromOrdered(
        [...shuffleSeeded(vocabPool, seedBase + 2006), ...shuffleSeeded(ALL_VOCAB_ITEMS, seedBase + 2007)].filter(
          (v) => !vocabPairs.some((p) => p.left === v.word)
        ),
        4,
        `${id}-r1p2`
      );
      secondSkill = 'Matching · 词语配对';
      secondPrompt = '阅读第一部分 — 词语配对: match each word to its meaning.';
      secondExplanation = secondMatching
        .map((p) => `${p.left} (${p.leftSub ?? ''}) → ${p.right}`)
        .join(' · ');
    }
    if (secondMatching.length >= 3) {
      reading.push(
        buildMatchingQuestion({
          id: `${id}-r1-second-match`,
          skill: secondSkill,
          prompt: secondPrompt,
          pairs: secondMatching,
          explanation: secondExplanation,
          section: 'reading',
          part: HSK_READ_P1,
        })
      );
    }
  }

  // Part 2 — 选词填空 (cloze with POS-aware word distractors)
  const clozePool = dedupeVocab([
    ...shuffleSeeded(vocabPool, seedBase + 2101),
    ...shuffleSeeded(ALL_VOCAB_ITEMS, seedBase + 2102),
  ]).filter((v) => v.exampleSentence.includes(v.word));
  clozePool.slice(0, counts.cloze).forEach((v, i) => {
    const masked = v.exampleSentence.replace(v.word, '____');
    const distractors = pickVocabWordDistractors(v, ALL_VOCAB_ITEMS, 3, seedBase + 2110 + i);
    reading.push({
      id: `${id}-r2-cloze-${v.id}`,
      kind: 'mcq',
      skill: 'Cloze · 选词填空',
      prompt: '阅读第二部分 — 选词填空: choose the best word for the blank.',
      detail: masked,
      audioText: v.exampleSentence,
      hskSection: 'reading',
      hskPart: HSK_READ_P2,
      options: shuffleOptions(v.word, distractors, seedBase + 2150 + i),
      answer: v.word,
      explanation: `「${v.exampleSentence}」 — ${v.word} (${v.pinyin}): ${v.gloss}. ${v.exampleEnglish}`,
      lexemeId: v.id,
    });
  });

  // Part 3a — 改病句 / 改错别字: sourced from the matching unit's BOOK5_REVIEWS
  // (typoFixes → sentenceCorrections → wordOrderMcqs fallback), keeping the
  // exact Reading section totals via counts.errorFix.
  const reviewScopes: UnitReviewData[] = spec.unitNumber
    ? BOOK5_REVIEWS.filter((r) => r.unitNumber === spec.unitNumber)
    : BOOK5_REVIEWS;
  for (let i = 0; i < counts.errorFix; i++) {
    const fixQuestion = buildHskErrorFixQuestion(
      reviewScopes,
      `${id}-r3-errorfix-${i + 1}`,
      seedBase + 2270 + i * 37
    );
    if (fixQuestion) reading.push(fixQuestion);
  }

  // Part 3 — 短文理解 (passage true/false) + 偏旁/形近字 MCQ
  const passageSentences = shuffleSeeded(sentences, seedBase + 2201).slice(0, full ? 5 : 3);
  const passageTitle = full
    ? 'Book 5 短文 · Full-Book Passage'
    : `第 ${spec.unitNumber} 单元短文 · Unit ${spec.unitNumber} Passage`;
  const passageText = passageSentences.map((s) => s.text).join('');
  const passageKeys = new Set(passageSentences.map((s) => normalizeQuizAnswer(s.translation)));
  const outsideInfo = ALL_SENTENCES.filter(
    (cand) =>
      !passageSentences.some((ps) => ps.text === cand.text) &&
      !passageText.includes(cand.text) &&
      !passageKeys.has(normalizeQuizAnswer(cand.translation))
  );
  passageSentences.slice(0, counts.passageTf).forEach((s, i) => {
    const makeFalse = i === 1;
    if (!makeFalse) {
      reading.push({
        id: `${id}-r3-passage-${i + 1}`,
        kind: 'true-false',
        skill: 'Reading Passage · 短文理解',
        prompt: `短文理解 — True or False: the passage says “${s.translation}”.`,
        passageTitle,
        passageText,
        hskSection: 'reading',
        hskPart: HSK_READ_P3,
        options: ['true', 'false'],
        answer: 'true',
        explanation: `True — the passage includes 「${s.text}」 (${s.pinyin}): “${s.translation}”.`,
      });
    } else {
      const wrong = shuffleSeeded(outsideInfo, seedBase + 2250 + i)[0];
      const claim = wrong?.translation ?? 'something not mentioned in the passage.';
      reading.push({
        id: `${id}-r3-passage-${i + 1}`,
        kind: 'true-false',
        skill: 'Reading Passage · 短文理解',
        prompt: `短文理解 — True or False: the passage says “${claim}”.`,
        passageTitle,
        passageText,
        hskSection: 'reading',
        hskPart: HSK_READ_P3,
        options: ['true', 'false'],
        answer: 'false',
        explanation: `False — the passage does not mention “${claim}”. It says 「${s.text}」: “${s.translation}”.`,
      });
    }
  });

  const hskRadHanzi = shuffleSeeded(hanziPool, seedBase + 2301);
  if (counts.radical >= 1) {
    reading.push(
      buildRadicalOfCharQuestion(hskRadHanzi[0] ?? ALL_HANZI[0], radicalPool, seedBase + 2311, {
        id: `${id}-r3-radical-1`,
        section: 'reading',
        part: HSK_READ_P3,
      })
    );
  }
  if (counts.radical >= 2) {
    reading.push(
      buildRadicalPickCharQuestion(hskRadHanzi[1] ?? ALL_HANZI[0], radicalPool, seedBase + 2315, {
        id: `${id}-r3-radical-2`,
        section: 'reading',
        part: HSK_READ_P3,
      })
    );
  }
  const lookAlikePicks = shuffleSeeded(
    lookAlikePool.length > 0 ? lookAlikePool : BOOK5_LOOK_ALIKES,
    seedBase + 2401
  ).slice(0, counts.lookAlike);
  lookAlikePicks.forEach((pair, i) => {
    reading.push(
      buildLookAlikeQuestion(pair, seedBase + 2410 + i, {
        id: `${id}-r3-lookalike-${i + 1}`,
        section: 'reading',
        part: HSK_READ_P3,
      })
    );
  });

  // ============================ WRITING ============================
  const writing: QuizQuestion[] = [];

  // Part 1 — 连词成句 (sentence scramble)
  const chosenScrambles = shuffleSeeded(scrambles, seedBase + 3001).slice(0, counts.scramble);
  chosenScrambles.forEach((sc, i) => {
    writing.push({
      id: `${id}-w1-scramble-${i + 1}`,
      kind: 'scramble',
      skill: 'Sentence Build · 连词成句',
      prompt: '书写第一部分 — 连词成句: tap the tiles in the correct order.',
      hskSection: 'writing',
      hskPart: HSK_WRITE_P1,
      chunks: sc.chunks,
      answer: sc.answer,
      acceptedAnswers: [sc.answer],
      explanation: `Correct sentence: ${sc.answer}`,
    });
  });

  // Part 2 — 看拼音写汉字 (strict) + 笔画手写 (multi-char stroke writing)
  const dictationHanzi = shuffleSeeded(hanziPool, seedBase + 3101).slice(0, counts.dictation);
  dictationHanzi.forEach((h, i) => {
    writing.push(
      buildPinyinToHanziQuestion(`${id}-w2-dict-${i + 1}`, h, {
        section: 'writing',
        part: HSK_WRITE_P2,
      })
    );
  });
  const strokeHanzi = shuffleSeeded(hanziPool, seedBase + 3201)[0] ?? ALL_HANZI[0];
  writing.push(
    buildStrokeHanziQuestion(`${id}-w2-stroke-char`, strokeHanzi, {
      section: 'writing',
      part: HSK_WRITE_P2,
    })
  );
  const multiVocabPool = dedupeVocab([...vocabPool, ...ALL_VOCAB_ITEMS]).filter(
    (v) => (v.word.match(/\p{Script=Han}/gu) ?? []).length >= 2
  );
  const strokeVocabs = shuffleSeeded(multiVocabPool, seedBase + 3301).slice(
    0,
    Math.max(0, counts.stroke - 1)
  );
  strokeVocabs.forEach((v, i) => {
    writing.push(
      buildStrokeVocabQuestion(`${id}-w2-stroke-vocab-${i + 1}`, v, {
        section: 'writing',
        part: HSK_WRITE_P2,
      })
    );
  });

  // Part 3 — 关键词造句 (linter-evaluated zaoju)
  const zaojuPool = dedupeZaoju(lessons.flatMap((l) => l.zaojuPrompts));
  const zaojuPicks = shuffleSeeded(
    zaojuPool.length > 0 ? zaojuPool : ALL_LESSONS.flatMap((l) => l.zaojuPrompts),
    seedBase + 3401
  ).slice(0, counts.zaoju);
  zaojuPicks.forEach((p, i) => {
    writing.push(
      buildZaojuQuestion(`${id}-w3-${i + 1}`, p, {
        section: 'writing',
        part: HSK_WRITE_P3,
      })
    );
  });

  return {
    id,
    variant,
    kind: 'hsk-mock',
    unitNumber: spec.unitNumber,
    title: spec.title,
    subtitle: spec.subtitle,
    timeLimitSec: full ? 2700 : 1500,
    hskLevelLabel: full ? HSK_FULL_LABEL : HSK_UNIT_LABEL,
    questions: [...listening, ...reading, ...writing],
  };
}

const HSK_MOCK_SPECS: HskMockSpec[] = [
  ...BOOK5_UNITS.map((unit) => ({
    id: `hsk-unit-${unit.number}`,
    lessons: unit.lessons,
    unitNumber: unit.number,
    full: false,
    title: `HSK Mock Exam · Unit ${unit.number} (Lessons ${unit.lessons[0].number}–${
      unit.lessons[unit.lessons.length - 1].number
    })`,
    subtitle: `${unit.titleZh} · ${unit.title}`,
  })),
  {
    id: 'hsk-book5-full',
    lessons: ALL_LESSONS,
    full: true,
    title: 'HSK Mock Exam · Book 5 Capstone (Lessons 1–12)',
    subtitle: '第五册综合模拟考试 (36 questions, 45 min)',
  },
];

export const LESSON_QUIZZES: Quiz[] = ALL_LESSONS.map((lesson) => buildLessonQuiz(lesson));
export const REVIEW_QUIZZES: Quiz[] = BOOK5_REVIEWS.map((review) => buildReviewQuiz(review));
export const HSK_MOCK_EXAMS: Quiz[] = HSK_MOCK_SPECS.map((spec) => buildHskMockExam(spec, 0));
export const ALL_QUIZZES: Quiz[] = [...LESSON_QUIZZES, ...REVIEW_QUIZZES, ...HSK_MOCK_EXAMS];
export const QUIZ_BY_ID: Map<string, Quiz> = new Map(ALL_QUIZZES.map((quiz) => [quiz.id, quiz]));

/** Number of distinct item/distractor variants rotated across retakes. */
export const QUIZ_VARIANT_COUNT = 3;

const variantCache = new Map<string, Quiz>();

/**
 * Returns the canonical quiz (variant 0) or an alternate variant generated with
 * a different seed so selections, distractors and order rotate across retakes.
 */
export function getQuizVariant(id: string | undefined | null, variant = 0): Quiz | undefined {
  if (!id) return undefined;
  const canonical = QUIZ_BY_ID.get(id);
  if (!canonical) return undefined;
  const v = ((Math.floor(variant) % QUIZ_VARIANT_COUNT) + QUIZ_VARIANT_COUNT) % QUIZ_VARIANT_COUNT;
  if (v === 0) return canonical;
  const key = `${id}#${v}`;
  const cached = variantCache.get(key);
  if (cached) return cached;
  let built: Quiz | undefined;
  if (canonical.kind === 'lesson') {
    const lesson = ALL_LESSONS.find((l) => l.id === canonical.lessonId);
    if (lesson) built = buildLessonQuiz(lesson, v);
  } else if (canonical.kind === 'review') {
    const review = BOOK5_REVIEWS.find((r) => r.id === canonical.reviewId);
    if (review) built = buildReviewQuiz(review, v);
  } else {
    const spec = HSK_MOCK_SPECS.find((s) => s.id === canonical.id);
    if (spec) built = buildHskMockExam(spec, v);
  }
  if (built) variantCache.set(key, built);
  return built;
}

export function getQuizById(id: string | undefined | null): Quiz | undefined {
  if (!id) return undefined;
  return QUIZ_BY_ID.get(id);
}

export const ALL_QUESTION_PROMPTS: Map<string, { prompt: string; skill: string; quizId: string }> = (() => {
  const map = new Map<string, { prompt: string; skill: string; quizId: string }>();
  for (const quiz of ALL_QUIZZES) {
    for (const q of quiz.questions) {
      const label = q.promptZh ? `${q.promptZh} — ${q.prompt}` : q.prompt;
      map.set(q.id, { prompt: label, skill: q.skill, quizId: quiz.id });
    }
  }
  return map;
})();
