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

export function describeSpeechError(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone or speech recognition permission was denied. Enable it in Safari / iOS Settings and retry.';
    case 'audio-capture':
      return 'No microphone was detected. Check your microphone connection and try again.';
    case 'no-speech':
      return 'No speech was detected. Speak clearly close to the microphone and try again.';
    case 'network':
      return 'Speech recognition requires an internet connection on this device.';
    case 'aborted':
      return 'Listening cancelled.';
    default:
      return `Speech recognition error: ${code}`;
  }
}

export interface SpeechRecognizer {
  isSupported: boolean;
  listenOnce: (
    timeoutMs?: number,
    opts?: { onStatus?: (status: 'listening' | 'stopped') => void }
  ) => Promise<{ transcript: string; confidence: number }>;
  abort: () => void;
  stop: () => void;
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
  let activeSession: { abort: (err: Error) => void; stop: () => void } | null = null;

  const abort = () => {
    activeSession?.abort(new Error('Listening cancelled.'));
  };

  return {
    isSupported,
    abort,
    stop: () => activeSession?.stop(),
    listenOnce(timeoutMs = 7000, opts) {
      return new Promise((resolve, reject) => {
        if (!Ctor) {
          reject(new Error('Speech recognition is not supported in this browser.'));
          return;
        }
        // Only one recognition session may run at a time; cancel any previous one.
        activeSession?.abort(new Error('Listening cancelled.'));
        const rec = new Ctor();
        rec.lang = 'zh-CN';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        let done = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const removeVisibilityListener = () => {
          if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onVisibilityChange);
          }
        };
        const finish = (fn: () => void, hardAbort = false) => {
          if (done) return;
          done = true;
          if (timer !== null) {
            clearTimeout(timer);
            timer = null;
          }
          removeVisibilityListener();
          if (activeSession === session) activeSession = null;
          try {
            if (hardAbort && typeof rec.abort === 'function') rec.abort();
            else rec.stop();
          } catch {
            // ignore
          }
          opts?.onStatus?.('stopped');
          fn();
        };
        const onVisibilityChange = () => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            session.abort(new Error('Listening stopped because the app moved to the background.'));
          }
        };
        const session = {
          abort: (err: Error) => finish(() => reject(err), true),
          stop: () => {
            try {
              rec.stop();
            } catch {
              finish(() => reject(new Error('Listening cancelled.')), true);
            }
          },
        };
        activeSession = session;
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', onVisibilityChange);
        }
        rec.onresult = (ev) => {
          const first = ev.results[0]?.[0];
          finish(() => {
            if (first) resolve({ transcript: first.transcript?.trim() ?? '', confidence: first.confidence ?? 0 });
            else reject(new Error('No speech was recognized.'));
          });
        };
        rec.onerror = (ev) => {
          const code = ev.error ?? 'unknown';
          finish(() => reject(new Error(describeSpeechError(code))));
        };
        rec.onend = () => {
          finish(() => reject(new Error('No speech was recognized.')));
        };
        timer = setTimeout(() => {
          finish(() => reject(new Error('Speech recognition timed out.')));
        }, timeoutMs);
        try {
          rec.start();
          opts?.onStatus?.('listening');
        } catch (err) {
          finish(() => reject(err instanceof Error ? err : new Error('Could not start recognition.')));
        }
      });
    },
  };
}
