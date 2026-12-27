import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_LESSONS,
  getHanziLexemeId,
  LEXEME_MAP,
} from '../src/data/curriculum.ts';
import { PREREQS_BOOKS_1_TO_4 } from '../src/data/prereqsBooks1to4.ts';
import {
  BOOK5_LOOK_ALIKES,
  BOOK5_POLYPHONES,
  BOOK5_REVIEWS,
} from '../src/data/book5Reviews.ts';
import { ZHONGWEN_BOOK_VOLUMES } from '../src/data/bookCatalog.ts';
import { EXAMPLE_WORD_LEXICON } from '../src/data/exampleWordLexicon.ts';
import { getWordLexicon } from '../src/data/wordLexicon.ts';
import { splitMarkedSyllables } from '../src/lib/pinyinTools.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const hanziDir = path.join(rootDir, 'public', 'hanzi-data');

const errors = [];

// 1. Verify Books 1–4 catalog count == 597
if (PREREQS_BOOKS_1_TO_4.length !== 597) {
  errors.push(`Expected 597 Books 1–4 prereq entries, found ${PREREQS_BOOKS_1_TO_4.length}`);
}

const VALID_PINYIN_RE = /^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü\s'·/-]+$/i;
const MOJIBAKE_RE = /[糟澡佟燥倮侉伽]/;

for (const p of PREREQS_BOOKS_1_TO_4) {
  if (!/\p{Script=Han}/u.test(p.char)) {
    errors.push(`Invalid prereq char: ${p.char}`);
  }
  if (!VALID_PINYIN_RE.test(p.pinyin)) {
    errors.push(`Invalid prereq pinyin for ${p.char}: "${p.pinyin}"`);
  }
}

// 2. Verify Book 5 lesson coverage (12 lessons, Units 1–4) & unique IDs
if (ALL_LESSONS.length !== 12) {
  errors.push(`Expected 12 Book 5 lessons, found ${ALL_LESSONS.length}`);
}

const seenVocabIds = new Set();
const seenMainHanziIds = new Set();
let totalTokens = 0;
let hanziTokens = 0;
let totalHanzi = 0;
let totalVocab = 0;

for (const lesson of ALL_LESSONS) {
  for (const h of lesson.hanzi) {
    totalHanzi += 1;
    const lid = getHanziLexemeId(h);
    if (seenMainHanziIds.has(lid)) {
      errors.push(`Duplicate main 生字 lexemeId "${lid}" in ${lesson.id}`);
    }
    seenMainHanziIds.add(lid);
  }
  totalHanzi += lesson.readingHanzi.length;

  for (const v of [...lesson.vocab, ...lesson.readingVocab]) {
    totalVocab += 1;
    if (seenVocabIds.has(v.id)) {
      errors.push(`Duplicate VocabWord.id "${v.id}" in ${lesson.id}`);
    }
    seenVocabIds.add(v.id);
  }

  const sentenceGroups = [
    ...lesson.mainText,
    ...lesson.dialogue,
    ...lesson.readingText,
    ...lesson.adultDialogue,
    ...lesson.keySentences,
  ];

  for (const s of sentenceGroups) {
    for (const tok of s.tokens) {
      totalTokens += 1;
      if (tok.source === 'punct') continue;

      if (MOJIBAKE_RE.test(tok.pinyin)) {
        errors.push(`Mojibake detected in pinyin (${lesson.id}/${s.id}): ${tok.pinyin}`);
      }
      if (!VALID_PINYIN_RE.test(tok.pinyin)) {
        errors.push(`Unexpected characters in pinyin (${lesson.id}/${s.id}): "${tok.pinyin}"`);
      }

      const hanziChars = tok.text.match(/\p{Script=Han}/gu) ?? [];
      if (hanziChars.length > 0) {
        hanziTokens += 1;
        if (tok.tones.length !== hanziChars.length) {
          errors.push(
            `Tone array length mismatch in ${lesson.id}/${s.id}: "${tok.text}" (${hanziChars.length} chars vs ${tok.tones.length} tones)`
          );
        }
        const syllables = splitMarkedSyllables(tok.pinyin, hanziChars.length);
        if (syllables.length !== hanziChars.length) {
          errors.push(
            `Syllable count mismatch in ${lesson.id}/${s.id}: "${tok.text}" pinyin="${tok.pinyin}" (got ${syllables.length} syllables)`
          );
        }
      }
    }
  }

  // Verify every main/reading 生字 has local stroke JSON
  for (const h of [...lesson.hanzi, ...lesson.readingHanzi]) {
    const cp = h.char.codePointAt(0)?.toString(16).toLowerCase();
    const file = path.join(hanziDir, `u${cp}.json`);
    if (!fs.existsSync(file)) {
      errors.push(`Missing stroke data JSON for 生字 "${h.char}" (u${cp}.json) in ${lesson.id}`);
    }
  }
}

// 3. Verify 比一比 & 多音字 characters and IDs
const seenLookAlikeIds = new Set();
for (const pair of BOOK5_LOOK_ALIKES) {
  if (seenLookAlikeIds.has(pair.id)) {
    errors.push(`Duplicate LookAlikePair.id "${pair.id}"`);
  }
  seenLookAlikeIds.add(pair.id);
  for (const ch of pair.chars) {
    const cp = ch.codePointAt(0)?.toString(16).toLowerCase();
    const file = path.join(hanziDir, `u${cp}.json`);
    if (!fs.existsSync(file)) {
      errors.push(`Missing stroke data JSON for 比一比 char "${ch}" (u${cp}.json)`);
    }
  }
}

if (BOOK5_POLYPHONES.length < 24) {
  errors.push(`Expected 24 BOOK5_POLYPHONES, found ${BOOK5_POLYPHONES.length}`);
}

const seenPolyIds = new Set();
for (const poly of BOOK5_POLYPHONES) {
  if (seenPolyIds.has(poly.id)) {
    errors.push(`Duplicate PolyphoneItem.id "${poly.id}"`);
  }
  seenPolyIds.add(poly.id);
  const cp = poly.char.codePointAt(0)?.toString(16).toLowerCase();
  const file = path.join(hanziDir, `u${cp}.json`);
  if (!fs.existsSync(file)) {
    errors.push(`Missing stroke data JSON for 多音字 "${poly.char}" (u${cp}.json)`);
  }
}

if (BOOK5_REVIEWS.length !== 5) {
  errors.push(`Expected 5 BOOK5_REVIEWS (review-1..4 + final-review), found ${BOOK5_REVIEWS.length}`);
}

// 4. Verify 13 critical polyphone token locks across Book 5 Lessons 1–12
function hasTokenLock(lessonId, text, pinyin) {
  const lesson = ALL_LESSONS.find((l) => l.id === lessonId);
  if (!lesson) return false;
  const allTokens = [
    ...lesson.mainText,
    ...lesson.dialogue,
    ...lesson.readingText,
    ...lesson.adultDialogue,
    ...lesson.keySentences,
  ].flatMap((s) => s.tokens);
  return allTokens.some((tk) => tk.text === text && tk.pinyin === pinyin);
}

const POLYPHONE_LOCKS = [
  ['lesson-1', '行', 'háng'],
  ['lesson-2', '空', 'kòng'],
  ['lesson-3', '数字', 'shùzì'],
  ['lesson-4', '行', 'xíng'],
  ['lesson-4', '得', 'děi'],
  ['lesson-5', '得', 'děi'],
  ['lesson-6', '干活儿', 'gànhuór'],
  ['lesson-6', '只', 'zhǐ'],
  ['lesson-7', '见', 'xiàn'],
  ['lesson-8', '为', 'wèi'],
  ['lesson-9', '载', 'zài'],
  ['lesson-10', '称', 'chēng'],
  ['lesson-12', '得', 'děi'],
];

for (const [lessonId, text, expectedPinyin] of POLYPHONE_LOCKS) {
  if (!hasTokenLock(lessonId, text, expectedPinyin)) {
    errors.push(`Polyphone lock missing in ${lessonId}: expected "${text}" locked to "${expectedPinyin}"`);
  }
}

// 5. Verify authentic book cover assets (5 × 5:7 WebP, 420×588)
function readWebpDimensions(buf) {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === 'VP8L') {
    if (buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  if (chunk === 'VP8X') {
    return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  }
  return null;
}

if (ZHONGWEN_BOOK_VOLUMES.length !== 5) {
  errors.push(`Expected 5 ZHONGWEN_BOOK_VOLUMES entries, found ${ZHONGWEN_BOOK_VOLUMES.length}`);
}

let coverBytes = 0;
const seenCoverSrcs = new Set();
for (const vol of ZHONGWEN_BOOK_VOLUMES) {
  if (seenCoverSrcs.has(vol.coverSrc)) {
    errors.push(`Duplicate coverSrc "${vol.coverSrc}" for Book ${vol.book}`);
  }
  seenCoverSrcs.add(vol.coverSrc);

  if (!Number.isInteger(vol.book) || vol.book < 1 || vol.book > 5 || vol.coverSrc !== `/covers/book-${vol.book}.webp`) {
    errors.push(`Book ${vol.book} coverSrc must be /covers/book-${vol.book}.webp (got "${vol.coverSrc}")`);
    continue;
  }
  if (!vol.coverAlt?.trim() || !vol.hskBadge?.trim() || !vol.difficultyLabel?.trim()) {
    errors.push(`Book ${vol.book} is missing coverAlt / hskBadge / difficultyLabel metadata`);
  }

  const coverFile = path.join(rootDir, 'public', vol.coverSrc.replace(/^\//, ''));
  if (!fs.existsSync(coverFile)) {
    errors.push(`Missing book cover asset: public${vol.coverSrc}`);
    continue;
  }
  const buf = fs.readFileSync(coverFile);
  coverBytes += buf.length;
  if (buf.length < 1024) {
    errors.push(`Book cover ${vol.coverSrc} is unexpectedly small (${buf.length} bytes)`);
  }
  const dims = readWebpDimensions(buf);
  if (!dims) {
    errors.push(`Book cover ${vol.coverSrc} is not a valid RIFF/WEBP image`);
  } else if (dims.width !== 420 || dims.height !== 588 || vol.coverWidth !== 420 || vol.coverHeight !== 588) {
    errors.push(
      `Book cover ${vol.coverSrc} must be 420×588 (5:7); got ${dims.width}×${dims.height}, metadata ${vol.coverWidth}×${vol.coverHeight}`
    );
  }
}

// 6. Verify structured word lexicon schema & LEXEME_MAP integrity
const HAN_ONLY_RE = /^\p{Script=Han}+$/u;
const TONE_RE = /^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü\s'·-]+$/i;
const KHMER_SCRIPT_RE = /[\u1780-\u17FF]/;

let seedWithExplicitPinyin = 0;
for (const seed of EXAMPLE_WORD_LEXICON) {
  if (!seed.word || !HAN_ONLY_RE.test(seed.word)) {
    errors.push(`Example lexicon seed has invalid Han word: "${seed.word}"`);
  }
  if (!seed.pos?.trim()) {
    errors.push(`Example lexicon seed "${seed.word}" is missing pos`);
  }
  if (!seed.en?.trim()) {
    errors.push(`Example lexicon seed "${seed.word}" is missing en definition`);
  }
  if (seed.pinyin !== undefined) {
    seedWithExplicitPinyin += 1;
    if (!TONE_RE.test(seed.pinyin.trim())) {
      errors.push(`Example lexicon seed "${seed.word}" has invalid pinyin "${seed.pinyin}"`);
    }
  }
  if (seed.tones !== undefined) {
    // Erhua words such as 一点儿 / 干活儿 may carry fewer tones than characters.
    if (seed.tones.length < 1 || seed.tones.some((t) => !Number.isInteger(t) || t < 1 || t > 5)) {
      errors.push(`Example lexicon seed "${seed.word}" has invalid tones [${seed.tones}]`);
    }
  }
  if (seed.km !== undefined && !seed.km.trim()) {
    errors.push(`Example lexicon seed "${seed.word}" has an empty km translation`);
  }
  if (seed.lexemeId && !LEXEME_MAP.has(seed.lexemeId)) {
    errors.push(`Example lexicon seed "${seed.word}" references unknown lexemeId "${seed.lexemeId}"`);
  }
}

const lexicon = getWordLexicon();
let lexiconKmCount = 0;
let lexiconLexemeLinked = 0;
for (const [key, entry] of lexicon.entries) {
  if (entry.word !== key) {
    errors.push(`Lexicon entry key "${key}" does not match entry.word "${entry.word}"`);
  }
  if (!entry.pinyin?.trim() || !entry.pos?.trim() || !entry.en?.trim()) {
    errors.push(`Lexicon entry "${key}" is missing pinyin / pos / en`);
  }
  if (!Array.isArray(entry.tones) || entry.tones.length < 1) {
    errors.push(`Lexicon entry "${key}" is missing tones`);
  } else if (entry.tones.some((t) => !Number.isInteger(t) || t < 1 || t > 5)) {
    errors.push(`Lexicon entry "${key}" has out-of-range tones [${entry.tones}]`);
  }
  if (MOJIBAKE_RE.test(entry.pinyin)) {
    errors.push(`Lexicon entry "${key}" has mojibake pinyin "${entry.pinyin}"`);
  }
  // Khmer is strictly optional: must be a non-empty verified string when present, never blank.
  if (entry.km !== undefined) {
    lexiconKmCount += 1;
    if (typeof entry.km !== 'string' || !entry.km.trim() || !KHMER_SCRIPT_RE.test(entry.km)) {
      errors.push(`Lexicon entry "${key}" has invalid km translation (must be verified Khmer text)`);
    }
  }
  if (entry.lexemeId !== undefined) {
    if (!LEXEME_MAP.has(entry.lexemeId)) {
      errors.push(`Lexicon entry "${key}" references orphan lexemeId "${entry.lexemeId}"`);
    } else {
      lexiconLexemeLinked += 1;
    }
  }
}
if (lexicon.maxWordLength < 2) {
  errors.push(`Lexicon maxWordLength should cover multi-character words (got ${lexicon.maxWordLength})`);
}

if (errors.length > 0) {
  console.error('CORPUS VERIFICATION FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log('CORPUS VERIFICATION PASSED:');
console.log(`  - Books 1–4 prerequisites: ${PREREQS_BOOKS_1_TO_4.length} entries`);
console.log(`  - Book 5 lessons checked: ${ALL_LESSONS.length} (${totalHanzi} 生字 entries, ${totalVocab} vocab entries)`);
console.log(`  - Tokens verified: ${totalTokens} (${hanziTokens} Hanzi tokens)`);
console.log(`  - Book 5 reviews: ${BOOK5_REVIEWS.length}, 比一比 pairs: ${BOOK5_LOOK_ALIKES.length}, 多音字: ${BOOK5_POLYPHONES.length}`);
console.log(`  - Critical polyphone locks verified: ${POLYPHONE_LOCKS.length}/13`);
console.log(`  - Local hanzi-data files verified for all 生字, 比一比, and 多音字`);
console.log(
  `  - Book covers verified: ${ZHONGWEN_BOOK_VOLUMES.length} WebP assets (${(coverBytes / 1024).toFixed(1)} KiB total, 420×588)`
);
console.log(
  `  - Word lexicon verified: ${lexicon.entries.size} entries (${EXAMPLE_WORD_LEXICON.length} curated seeds, ${seedWithExplicitPinyin} pinned pinyin, ${lexiconLexemeLinked} LEXEME_MAP-linked, ${lexiconKmCount} Khmer glosses)`
);
