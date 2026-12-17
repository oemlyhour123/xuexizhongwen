import {
  audioClipUrl,
  isTimingManifest,
  normalizeAudioBaseUrl,
  timingManifestUrl,
  tokenIndexAtTime,
  type KaraokeTimingManifest,
} from './karaoke.ts';

export type VoiceGender = 'female' | 'male';

export interface AudioProgressInfo {
  /** Approximate spoken character offset within the text (0..text.length). */
  charIndex: number;
  /** Normalized playback progress 0..1. */
  fraction: number;
  /** Exact token index when word-boundary timing metadata is available. */
  tokenIndex?: number;
  /** Where the timing came from. */
  timingSource?: 'manifest' | 'boundary' | 'estimate';
}

export interface PlayMandarinAudioOptions {
  text: string;
  audioKey?: string;
  voice?: VoiceGender;
  rate?: number;
  onProgress?: (info: AudioProgressInfo) => void;
  onStart?: () => void;
}

// Keep active audio & utterance pinned at module scope to prevent Chrome GC mid-sentence cutoff
let activeAudioEl: HTMLAudioElement | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeToken = 0;
let activeCleanup: (() => void) | null = null;
const timingManifestCache = new Map<string, KaraokeTimingManifest | null>();
const failedAudioUrls = new Set<string>();

function resolveAudioBaseUrl(): string {
  const raw = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_AUDIO_BASE_URL : undefined;
  return normalizeAudioBaseUrl(raw);
}

async function loadTimingManifest(
  voice: VoiceGender,
  audioKey: string,
  baseUrl: string
): Promise<KaraokeTimingManifest | null> {
  const url = timingManifestUrl(voice, audioKey, baseUrl);
  if (timingManifestCache.has(url)) return timingManifestCache.get(url) ?? null;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      timingManifestCache.set(url, null);
      return null;
    }
    const data: unknown = await res.json();
    const manifest = isTimingManifest(data) ? data : null;
    timingManifestCache.set(url, manifest);
    return manifest;
  } catch {
    timingManifestCache.set(url, null);
    return null;
  }
}

function runActiveCleanup(): void {
  const cleanup = activeCleanup;
  activeCleanup = null;
  if (cleanup) cleanup();
}

export function hasActiveSpeech(): boolean {
  return Boolean(activeAudioEl || activeUtterance);
}

export function stopAllAudio(): void {
  activeToken += 1;
  runActiveCleanup();
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // ignore elements already detached by the browser
    }
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  activeUtterance = null;
}

function pickZhVoice(gender: VoiceGender): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const zhVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('zh'));
  if (zhVoices.length === 0) return null;

  const zhCn = zhVoices.filter(
    (v) => v.lang.toLowerCase().includes('cn') || v.lang.toLowerCase().includes('hans')
  );
  const pool = zhCn.length > 0 ? zhCn : zhVoices;

  const femaleHints = ['xiaoxiao', 'tingting', 'yaoyao', 'huihui', 'meijia', 'female', 'woman'];
  const maleHints = ['yunxi', 'yunjian', 'kangkang', 'yunyang', 'male', 'man'];
  const targetHints = gender === 'female' ? femaleHints : maleHints;

  const matched = pool.find((v) => targetHints.some((h) => v.name.toLowerCase().includes(h)));
  if (matched) return matched;
  return gender === 'male' && pool.length > 1 ? pool[1] : pool[0];
}

function speakWithWebSpeech(
  text: string,
  voice: VoiceGender,
  rate: number,
  token: number,
  hooks: {
    onStart?: () => void;
    onProgress?: (charIndex: number, timingSource: 'boundary' | 'estimate') => void;
  }
): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang = 'zh-CN';
    const clampedRate = Math.min(1.5, Math.max(0.6, rate));
    utt.rate = clampedRate;
    utt.pitch = voice === 'male' ? 0.92 : 1.04;

    const chosen = pickZhVoice(voice);
    if (chosen) utt.voice = chosen;

    let resolved = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let startWatchdog: ReturnType<typeof setTimeout> | null = null;
    let startedAt = 0;
    let lastBoundary: { charIndex: number; at: number } | null = null;
    let reportedChar = 0;
    // Fallback estimate for engines that do not emit usable word boundary events.
    const estDurationMs = Math.max(650, (text.length * 230) / clampedRate);

    const stopTimer = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      if (startWatchdog !== null) {
        clearTimeout(startWatchdog);
        startWatchdog = null;
      }
    };
    const finish = () => {
      if (resolved) return;
      resolved = true;
      stopTimer();
      utt.onstart = null;
      utt.onboundary = null;
      utt.onend = null;
      utt.onerror = null;
      if (activeToken === token) {
        activeUtterance = null;
        activeCleanup = null;
      }
      resolve();
    };
    const reportChar = (charIndex: number, timingSource: 'boundary' | 'estimate' = 'estimate') => {
      if (!hooks.onProgress || activeToken !== token) return;
      // Monotonic: never let the estimated timer jump backward after a boundary event.
      const clamped = Math.max(0, Math.min(text.length, Math.round(charIndex)));
      if (clamped < reportedChar) return;
      reportedChar = clamped;
      hooks.onProgress(clamped, timingSource);
    };

    activeUtterance = utt;
    activeCleanup = () => {
      stopTimer();
      finish();
    };

    // If the engine is blocked (e.g. no voices or autoplay restriction) resolve instead of hanging.
    startWatchdog = setTimeout(() => {
      if (resolved || startedAt !== 0) return;
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore cancellation failures
      }
      finish();
    }, 2500);

    utt.onstart = () => {
      if (activeToken !== token) return;
      startedAt = performance.now();
      hooks.onStart?.();
      reportChar(0);
      stopTimer();
      timer = setInterval(() => {
        if (activeToken !== token) {
          stopTimer();
          return;
        }
        const now = performance.now();
        if (lastBoundary && now - lastBoundary.at < 700) {
          reportChar(lastBoundary.charIndex);
          return;
        }
        const frac = Math.min(1, (now - startedAt) / estDurationMs);
        const estimated = frac * text.length;
        reportChar(Math.max(lastBoundary?.charIndex ?? 0, estimated));
      }, 90);
    };
    utt.onboundary = (ev) => {
      if (activeToken !== token) return;
      if (typeof ev.charIndex !== 'number') return;
      // Some engines emit only a single sentence-level boundary at offset 0;
      // keep the timed estimator running in that case.
      if ((ev.name === 'sentence' || ev.name === '') && ev.charIndex === 0) return;
      lastBoundary = { charIndex: ev.charIndex, at: performance.now() };
      reportChar(ev.charIndex, 'boundary');
    };
    utt.onend = finish;
    utt.onerror = finish;
    try {
      window.speechSynthesis.speak(utt);
    } catch {
      finish();
    }
  });
}

export async function playMandarinAudio(options: PlayMandarinAudioOptions): Promise<void> {
  const { text, audioKey, voice = 'female', rate = 1.0, onProgress, onStart } = options;
  stopAllAudio();
  const token = activeToken;

  const reportFraction = (fraction: number) => {
    if (!onProgress || activeToken !== token) return;
    const clamped = Math.max(0, Math.min(1, fraction));
    const charIndex = Math.min(text.length, Math.floor(clamped * text.length));
    onProgress({ charIndex, fraction: clamped, timingSource: 'estimate' });
  };

  if (audioKey && typeof window !== 'undefined') {
    const baseUrl = resolveAudioBaseUrl();
    const src = audioClipUrl(voice, audioKey, baseUrl);
    if (!failedAudioUrls.has(src)) {
      let timingManifest: KaraokeTimingManifest | null = null;
      void loadTimingManifest(voice, audioKey, baseUrl).then((m) => {
        timingManifest = m;
      });
      const reportAtTime = (el: HTMLAudioElement, progress: number) => {
        const clamped = Math.max(0, Math.min(1, progress));
        if (!onProgress || activeToken !== token) return;
        if (timingManifest && timingManifest.tokens.length > 0) {
          const { tokenIndex } = tokenIndexAtTime(timingManifest, el.currentTime * 1000);
          onProgress({
            charIndex: Math.min(text.length, Math.floor(clamped * text.length)),
            fraction: clamped,
            tokenIndex,
            timingSource: 'manifest',
          });
          return;
        }
        reportFraction(clamped);
      };
      const played = await new Promise<boolean>((resolve) => {
        const el = new Audio();
        if (/^https?:\/\//i.test(src)) {
          el.crossOrigin = 'anonymous';
        }
        el.src = src;
        el.playbackRate = rate;
        if ('preservesPitch' in el) {
          (el as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
        }
        activeAudioEl = el;

        let done = false;
        let fallbackTimer: ReturnType<typeof setInterval> | null = null;
        let fallbackStart = 0;
        const estDurationMs = Math.max(
          650,
          (text.length * 230) / Math.max(0.6, Math.min(1.5, rate))
        );
        const stopFallback = () => {
          if (fallbackTimer !== null) {
            clearInterval(fallbackTimer);
            fallbackTimer = null;
          }
        };
        const finish = (ok: boolean, markFailed = false) => {
          if (done) return;
          done = true;
          stopFallback();
          if (markFailed && activeToken === token) {
            failedAudioUrls.add(src);
          }
          if (activeToken === token) {
            activeAudioEl = null;
            activeCleanup = null;
          }
          resolve(ok);
        };

        activeCleanup = () => {
          stopFallback();
          finish(false, false);
        };

        el.onplaying = () => {
          if (activeToken !== token) return;
          onStart?.();
          stopFallback();
          fallbackStart = performance.now();
          fallbackTimer = setInterval(() => {
            if (activeToken !== token) {
              stopFallback();
              return;
            }
            if (Number.isFinite(el.duration) && el.duration > 0) {
              reportAtTime(el, el.currentTime / el.duration);
            } else {
              reportAtTime(el, (performance.now() - fallbackStart) / estDurationMs);
            }
          }, 90);
        };
        el.ontimeupdate = () => {
          if (Number.isFinite(el.duration) && el.duration > 0) {
            reportAtTime(el, el.currentTime / el.duration);
          }
        };
        el.onended = () => finish(true, false);
        el.onerror = () => finish(false, true);
        el.play().catch((err) => {
          const isAbort = err instanceof DOMException && err.name === 'AbortError';
          finish(false, !isAbort && activeToken === token);
        });
      });
      if (played || activeToken !== token) return;
    }
  }

  if (activeToken !== token) return;
  await speakWithWebSpeech(text, voice, rate, token, {
    onStart,
    onProgress: onProgress
      ? (charIndex, timingSource) => {
          if (activeToken !== token) return;
          onProgress({
            charIndex,
            fraction: text.length > 0 ? Math.min(1, charIndex / text.length) : 1,
            timingSource,
          });
        }
      : undefined,
  });
}

export interface ShadowingRecorder {
  isSupported: boolean;
  start: () => Promise<void>;
  stop: () => Promise<{ url: string; blob: Blob; mimeType: string } | null>;
  cancel: () => void;
}

export function createShadowingRecorder(): ShadowingRecorder {
  const isSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let chunks: BlobPart[] = [];

  const releaseStream = () => {
    stream?.getTracks().forEach((tr) => tr.stop());
    stream = null;
  };

  const cancel = () => {
    chunks = [];
    if (recorder) {
      recorder.onstop = null;
      recorder.ondataavailable = null;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore recorder already stopped
      }
      recorder = null;
    }
    releaseStream();
  };

  return {
    isSupported,
    async start() {
      if (!isSupported) {
        throw new Error('Microphone recording is not supported in this browser.');
      }
      // Clean up any previous recorder/stream before requesting a new one.
      cancel();
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        chunks = [];
        const activeStream = stream;
        const mr = new MediaRecorder(activeStream);
        recorder = mr;
        mr.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        mr.start();
      } catch (err) {
        cancel();
        throw err;
      }
    },
    cancel,
    stop() {
      return new Promise((resolve) => {
        const mr = recorder;
        if (!mr || mr.state === 'inactive') {
          cancel();
          resolve(null);
          return;
        }
        const activeStream = stream;
        mr.onstop = () => {
          const mimeType = mr.mimeType || 'audio/webm';
          const blob = new Blob(chunks, { type: mimeType });
          activeStream?.getTracks().forEach((tr) => tr.stop());
          if (stream === activeStream) stream = null;
          if (recorder === mr) recorder = null;
          chunks = [];
          resolve({ url: URL.createObjectURL(blob), blob, mimeType });
        };
        try {
          mr.stop();
        } catch {
          cancel();
          resolve(null);
        }
      });
    },
  };
}
