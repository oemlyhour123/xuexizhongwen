import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_LESSONS,
  getHanziLexemeId,
} from '../src/data/curriculum.ts';
import { PREREQS_BOOKS_1_TO_4 } from '../src/data/prereqsBooks1to4.ts';
import {
  BOOK5_LOOK_ALIKES,
  BOOK5_POLYPHONES,
  BOOK5_REVIEWS,
} from '../src/data/book5Reviews.ts';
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
