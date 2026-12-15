import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LESSON_01 } from '../src/data/lesson01.ts';
import { LESSON_02 } from '../src/data/lesson02.ts';
import { LESSON_03 } from '../src/data/lesson03.ts';
import { PREREQS_BOOKS_1_TO_4 } from '../src/data/prereqsBooks1to4.ts';
import { UNIT1_LOOK_ALIKES } from '../src/data/unit1Review.ts';
import { splitMarkedSyllables } from '../src/lib/pinyinTools.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const hanziDir = path.join(rootDir, 'public', 'hanzi-data');

const lessons = [LESSON_01, LESSON_02, LESSON_03];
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

let totalTokens = 0;
let hanziTokens = 0;

for (const lesson of lessons) {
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
            `Syllable count mismatch in ${lesson.id}/${s.id}: "${tok.text}" pinyin="${tok.pinyin}"`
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

// Verify 比一比 characters have local stroke JSON
for (const pair of UNIT1_LOOK_ALIKES) {
  for (const ch of pair.chars) {
    const cp = ch.codePointAt(0)?.toString(16).toLowerCase();
    const file = path.join(hanziDir, `u${cp}.json`);
    if (!fs.existsSync(file)) {
      errors.push(`Missing stroke data JSON for 比一比 char "${ch}" (u${cp}.json)`);
    }
  }
}

// Verify critical polyphones in Unit 1 texts
const l1LineToken = LESSON_01.mainText.flatMap((s) => s.tokens).find((tk) => tk.text === '行');
if (!l1LineToken || l1LineToken.pinyin !== 'háng') {
  errors.push(`L1 polyphone 行 must be locked to háng, got: ${l1LineToken?.pinyin}`);
}
const l2EmptyToken = LESSON_02.mainText.flatMap((s) => s.tokens).find((tk) => tk.text === '空');
if (!l2EmptyToken || l2EmptyToken.pinyin !== 'kòng') {
  errors.push(`L2 polyphone 空 must be locked to kòng, got: ${l2EmptyToken?.pinyin}`);
}
const l3NumToken = LESSON_03.mainText.flatMap((s) => s.tokens).find((tk) => tk.text === '数字');
if (!l3NumToken || l3NumToken.pinyin !== 'shùzì') {
  errors.push(`L3 polyphone 数字 must be locked to shùzì, got: ${l3NumToken?.pinyin}`);
}

if (errors.length > 0) {
  console.error('CORPUS VERIFICATION FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

console.log('CORPUS VERIFICATION PASSED:');
console.log(`  - Books 1–4 prerequisites: ${PREREQS_BOOKS_1_TO_4.length} entries`);
console.log(`  - Unit 1 lessons checked: ${lessons.length}`);
console.log(`  - Tokens verified: ${totalTokens} (${hanziTokens} Hanzi tokens)`);
console.log(`  - Polyphone locks verified: 行(háng), 空(kòng), 数字(shùzì)`);
console.log(`  - Local hanzi-data files verified for all Unit 1 生字 & 比一比`);
