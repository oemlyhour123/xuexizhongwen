/**
 * Optional pronunciation hints for shadowing practice.
 * Uses the browser Web Speech Recognition API when available, and compares the
 * transcript with the target sentence using a character-level LCS score.
 * This is a rough hint, not a validated pronunciation assessment.
 */

export interface PronunciationResult {
  /** 0–100 similarity hint. */
  score: number;
  transcript: string;
  /** Target Hanzi characters that were heard, in order. */
  matched: string[];
  /** Target Hanzi characters that were not heard. */
  missing: string[];
  /** True when the match came from pinyin comparison rather than Hanzi. */
  usedPinyin: boolean;
}

const HANZI_RE = /\p{Script=Han}/gu;
const PINYIN_MAP: Record<string, string> = {
  ā: 'a', á: 'a', ǎ: 'a', à: 'a',
  ē: 'e', é: 'e', ě: 'e', è: 'e',
  ī: 'i', í: 'i', ǐ: 'i', ì: 'i',
  ō: 'o', ó: 'o', ǒ: 'o', ò: 'o',
  ū: 'u', ú: 'u', ǔ: 'u', ù: 'u',
  ǖ: 'v', ǘ: 'v', ǚ: 'v', ǜ: 'v', ü: 'v',
};

export function normalizePinyinForSpeech(raw: string): string {
  return Array.from(raw.toLowerCase())
    .map((ch) => PINYIN_MAP[ch] ?? ch)
    .join('')
    .replace(/[1-5]/g, '')
    .replace(/[^a-z]/g, '');
}

export function extractHanzi(text: string): string[] {
  return text.match(HANZI_RE) ?? [];
}

function lcsMarks(target: string[], heard: string[]): { matched: string[]; missing: string[]; length: number } {
  // DP LCS that keeps which target indices were matched.
  const n = target.length;
  const m = heard.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (target[i - 1] === heard[j - 1]) dp[i][j] = dp[i - 1][j - 1] + 1;
      else dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const matchedIdx = new Set<number>();
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (target[i - 1] === heard[j - 1]) {
      matchedIdx.add(i - 1);
      i -= 1;
      j -= 1;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i -= 1;
    } else {
      j -= 1;
    }
  }
  const matched: string[] = [];
  const missing: string[] = [];
  target.forEach((ch, idx) => {
    if (matchedIdx.has(idx)) matched.push(ch);
    else missing.push(ch);
  });
  return { matched, missing, length: dp[n][m] };
}

export function scorePronunciation(
  targetHanzi: string,
  transcript: string,
  targetPinyin?: string
): PronunciationResult {
  const targetChars = extractHanzi(targetHanzi);
  const heardChars = extractHanzi(transcript);

  if (targetChars.length > 0 && heardChars.length > 0) {
    const { matched, missing, length } = lcsMarks(targetChars, heardChars);
    const score = Math.round((length / targetChars.length) * 100);
    return { score, transcript, matched, missing, usedPinyin: false };
  }

  // Fall back to pinyin comparison when the recognizer returns Latin text.
  if (targetPinyin) {
    const targetSyllables = targetPinyin
      .split(/\s+/)
      .map((s) => normalizePinyinForSpeech(s))
      .filter(Boolean);
    const heard = normalizePinyinForSpeech(transcript);
    const targetJoined = targetSyllables.join('');
    if (targetJoined.length > 0) {
      const targetArr = Array.from(targetJoined);
      const heardArr = Array.from(heard);
      const { length } = lcsMarks(targetArr, heardArr);
      const score = Math.round((length / targetArr.length) * 100);
      const missing = targetSyllables.filter((s) => !heard.includes(s));
      return {
        score,
        transcript,
        matched: [],
        missing,
        usedPinyin: true,
      };
    }
  }

  return {
    score: 0,
    transcript,
    matched: [],
    missing: targetChars,
    usedPinyin: false,
  };
}

interface RecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}
interface RecognitionResultLike {
  isFinal: boolean;
  0: RecognitionAlternativeLike;
}
interface RecognitionEventLike {
  results: ArrayLike<RecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: RecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export interface SpeechRecognizer {
  isSupported: boolean;
  listenOnce: (timeoutMs?: number) => Promise<{ transcript: string; confidence: number }>;
}

export function createSpeechRecognizer(): SpeechRecognizer {
  const w =
    typeof window !== 'undefined'
      ? (window as unknown as {
          SpeechRecognition?: SpeechRecognitionCtor;
          webkitSpeechRecognition?: SpeechRecognitionCtor;
        })
      : undefined;
  const Ctor = w?.SpeechRecognition ?? w?.webkitSpeechRecognition;
  const isSupported = Boolean(Ctor);

  return {
    isSupported,
    listenOnce(timeoutMs = 7000) {
      return new Promise((resolve, reject) => {
        if (!Ctor) {
          reject(new Error('Speech recognition is not supported in this browser.'));
          return;
        }
        const rec = new Ctor();
        rec.lang = 'zh-CN';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        let done = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const finish = (fn: () => void) => {
          if (done) return;
          done = true;
          if (timer !== null) clearTimeout(timer);
          try {
            rec.stop();
          } catch {
            // ignore
          }
          fn();
        };
        rec.onresult = (ev) => {
          const first = ev.results[0]?.[0];
          finish(() => {
            if (first) resolve({ transcript: first.transcript?.trim() ?? '', confidence: first.confidence ?? 0 });
            else reject(new Error('No speech was recognized.'));
          });
        };
        rec.onerror = (ev) => {
          const code = ev.error ?? 'unknown';
          finish(() => reject(new Error(`Speech recognition error: ${code}`)));
        };
        rec.onend = () => {
          finish(() => reject(new Error('No speech was recognized.')));
        };
        timer = setTimeout(() => {
          finish(() => reject(new Error('Speech recognition timed out.')));
        }, timeoutMs);
        try {
          rec.start();
        } catch (err) {
          finish(() => reject(err instanceof Error ? err : new Error('Could not start recognition.')));
        }
      });
    },
  };
}
