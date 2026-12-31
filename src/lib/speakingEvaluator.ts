import { normalizePinyinForSpeech } from './pronunciation.ts';
import { toSimplified } from './scriptConverter.ts';

export interface SpeakingEvaluationResult {
  verdict: 'pass' | 'retry';
  score: number;
  coverage: number;
  f1: number;
  transcript: string;
  matchedIndices: number[];
  missingChars: string[];
  usedPinyin: boolean;
}

const HAN = /\p{Script=Han}/u;
const IGNORABLE = /[\p{P}\p{Z}\s]/u;
const DIGITS = '零一二三四五六七八九';
const PLACES = ['', '十', '百', '千'];

function speakNumber(digits: string): string {
  if (digits.length > PLACES.length || (digits[0] === '0' && digits.length > 1)) {
    return Array.from(digits, (digit) => DIGITS[Number(digit)]).join('');
  }
  let result = '';
  let pendingZero = false;
  for (const [index, char] of Array.from(digits).entries()) {
    const digit = Number(char);
    const place = digits.length - index - 1;
    if (digit === 0) {
      pendingZero = result.length > 0;
      continue;
    }
    if (pendingZero) result += DIGITS[0];
    if (!(index === 0 && place === 1 && digit === 1)) result += DIGITS[digit];
    result += PLACES[place];
    pendingZero = false;
  }
  return result || DIGITS[0];
}

function normalizeSpeech(text: string) {
  const display = Array.from(text, (char) => ({ char, indices: [] as number[] }));
  const characters = display.flatMap(({ char }, index) =>
    Array.from(char.normalize('NFKC')).filter((value) => !IGNORABLE.test(value)).map((value) => ({ value, index })));
  const normalized = Array.from(toSimplified(characters.map(({ value }) => value).join('')));
  const units: string[] = [];
  let hanCount = 0;
  for (let i = 0; i < normalized.length;) {
    const first = normalized[i];
    let end = i + 1;
    if (/^\d$/.test(first)) {
      while (end < normalized.length && /^\d$/.test(normalized[end])) end += 1;
    }
    const values = /^\d$/.test(first) ? speakNumber(normalized.slice(i, end).join('')) : first;
    // Conflate 两 and 二 only in a numeric context or as an isolated prompt.
    const numeral = first === '两' && (normalized.length === 1 ||
      /[零一二三四五六七八九十百千点分年月天时秒个只件本份位张条杯块次岁辆米斤元种人遍周日对双袋碗盒家门层]/u.test(normalized[i + 1] ?? ''));
    for (const value of values) {
      units.push(numeral ? '二' : value === '〇' ? '零' : value);
      if (!HAN.test(value)) continue;
      for (let j = i; j < end; j += 1) display[characters[j].index].indices.push(hanCount);
      hanCount += 1;
    }
    i = end;
  }
  return { units, display };
}

/** Maps the same normalized Han indices used by the evaluator onto the displayed prompt. */
export function getSpokenTargetCharacters(text: string) {
  return normalizeSpeech(text).display;
}

function align(target: readonly string[], heard: readonly string[]): number[] {
  const lengths = Array.from({ length: target.length + 1 }, () => new Uint32Array(heard.length + 1));
  for (let i = target.length - 1; i >= 0; i -= 1) {
    for (let j = heard.length - 1; j >= 0; j -= 1) {
      lengths[i][j] = target[i] === heard[j]
        ? 1 + lengths[i + 1][j + 1]
        : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }

  const matches: number[] = [];
  for (let i = 0, j = 0; i < target.length && j < heard.length;) {
    if (target[i] === heard[j]) {
      matches.push(i);
      i += 1;
      j += 1;
    } else if (lengths[i][j + 1] === lengths[i][j]) {
      j += 1;
    } else {
      i += 1;
    }
  }
  return matches;
}

function normalizeLatin(raw: string): string {
  const text = raw.normalize('NFKC').toLowerCase().replace(/u:/g, 'ü');
  const syllableText = text.replace(/(\p{Script=Latin})[1-5]/gu, '$1');
  if (!/^[\p{Script=Latin}\p{P}\s]+$/u.test(syllableText)) return '';
  return normalizePinyinForSpeech(syllableText);
}

export function evaluateSpokenAttempt(targetZh: string, transcript: string, targetPinyin?: string): SpeakingEvaluationResult {
  const target = normalizeSpeech(targetZh).units.filter((char) => HAN.test(char));
  const heard = normalizeSpeech(transcript).units;
  const expectedLatin = targetPinyin ? normalizeLatin(targetPinyin) : '';
  const heardLatin = HAN.test(transcript) ? '' : normalizeLatin(transcript);
  const usedPinyin = Boolean(expectedLatin && heardLatin);
  const pinyinMatch = usedPinyin && expectedLatin === heardLatin;
  const matchedIndices = pinyinMatch ? target.map((_, index) => index) : align(target, heard);
  const matched = matchedIndices.length;
  const coverage = target.length ? matched / target.length : 0;
  const f1 = pinyinMatch && target.length ? 1 : matched ? (2 * matched) / (target.length + heard.length) : 0;
  const pass = target.length > 0 && (target.length <= 4
    ? pinyinMatch || (matched === target.length && heard.length === target.length)
    : coverage >= 0.75 && f1 >= 0.72);
  const matches = new Set(matchedIndices);
  return {
    verdict: pass ? 'pass' : 'retry',
    score: Math.round(f1 * 100),
    coverage,
    f1,
    transcript,
    matchedIndices,
    missingChars: target.filter((_, index) => !matches.has(index)),
    usedPinyin,
  };
}
