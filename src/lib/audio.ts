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
  lessonCharacter?: boolean;
  voice?: VoiceGender;
  rate?: number;
  /** Suppress not-allowed/timeout feedback for auto-started playback (no user gesture yet). */
  silentOnAutoplayBlock?: boolean;
  onProgress?: (info: AudioProgressInfo) => void;
  onStart?: () => void;
  onError?: (code: AudioErrorCode, message: string) => void;
}

export type AudioErrorCode =
  | 'interrupted'
  | 'not-allowed'
  | 'synthesis-unavailable'
  | 'timeout'
  | 'network';

/** Window event emitted whenever audible playback fails in a user-visible way. */
export const AUDIO_ERROR_EVENT = 'zhongwen5-audio-error';

export interface AudioErrorDetail {
  code: AudioErrorCode;
  message: string;
}

export function emitAudioError(code: AudioErrorCode, message: string): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<AudioErrorDetail>(AUDIO_ERROR_EVENT, { detail: { code, message } })
    );
  } catch {
    // ignore environments without a functional window event target
  }
}

/** iOS Eloquence / novelty voices to exclude whenever real Mandarin voices exist. */
export const NOVELTY_VOICE_HINTS = [
  'eddy',
  'flo',
  'grandma',
  'grandpa',
  'reed',
  'rocko',
  'sandy',
  'shelley',
  'albert',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'jester',
  'organ',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
] as const;

const FEMALE_VOICE_HINTS = [
  'tingting',
  'ting-ting',
  'meijia',
  'sinji',
  'sin-ji',
  'lili',
  'xiaoxiao',
  'xiaoyi',
  'yaoyao',
  'huihui',
  'yating',
  'female',
  'woman',
];
const MALE_VOICE_HINTS = [
  'li-mu',
  'limu',
  'yu-shu',
  'yushu',
  'binbin',
  'yunxi',
  'yunjian',
  'kangkang',
  'yunyang',
  'male',
  'man',
];

function isNoveltyVoice(name: string): boolean {
  const lower = name.toLowerCase();
  return NOVELTY_VOICE_HINTS.some((h) => lower.includes(h));
}

function normalizeVoiceLang(lang: string): string {
  return lang.replace(/_/g, '-').toLowerCase();
}

export function pickZhVoiceFromList<
  T extends Pick<SpeechSynthesisVoice, 'name' | 'lang'> & { localService?: boolean },
>(voices: readonly T[], gender: VoiceGender): T | null {
  const zhVoices = voices.filter((v) => normalizeVoiceLang(v.lang).startsWith('zh'));
  if (zhVoices.length === 0) return null;
  const nonNovelty = zhVoices.filter((v) => !isNoveltyVoice(v.name));
  const usable = nonNovelty.length > 0 ? nonNovelty : zhVoices;
  const localVoices = usable.filter((v) => v.localService === true);
  const servicePool = localVoices.length > 0 ? localVoices : usable;
  const zhCn = servicePool.filter((v) => {
    const lang = normalizeVoiceLang(v.lang);
    return lang.includes('cn') || lang.includes('hans');
  });
  const pool = zhCn.length > 0 ? zhCn : servicePool;
  const targetHints = gender === 'female' ? FEMALE_VOICE_HINTS : MALE_VOICE_HINTS;
  const matched = pool.find((v) => targetHints.some((h) => v.name.toLowerCase().includes(h)));
  if (matched) return matched;
  return gender === 'male' && pool.length > 1 ? pool[1] : pool[0];
}

export function getMandarinVoiceCount(): number {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return 0;
  try {
    const zhVoices = window.speechSynthesis
      .getVoices()
      .filter((v) => normalizeVoiceLang(v.lang).startsWith('zh'));
    const nonNovelty = zhVoices.filter((v) => !isNoveltyVoice(v.name));
    return nonNovelty.length > 0 ? nonNovelty.length : zhVoices.length;
  } catch {
    return 0;
  }
}

export function isAppleWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isAppleWebKit = /AppleWebKit/i.test(ua) && !/Chrome|Chromium|Android/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isIPadOS = /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
  return isAppleWebKit && (isIOS || isIPadOS);
}

// Keep active audio & utterance pinned at module scope to prevent Chrome GC mid-sentence cutoff
let activeAudioEl: HTMLAudioElement | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeToken = 0;
let activeCleanup: (() => void) | null = null;
let activeOnError: ((code: AudioErrorCode, message: string) => void) | null = null;
let audioLifecycleBound = false;
const timingManifestCache = new Map<string, KaraokeTimingManifest | null>();
const failedAudioUrls = new Set<string>();
const failedAudioAttempts = new Map<string, number>();
const unavailableAudioBases = new Set<string>();
const baseFailureCounts = new Map<string, number>();
const MAX_REMOTE_CLIP_FAILURES = 2;
let localAudioAvailable = false;
let localAudioProbeStarted = false;
let mobileAudioUnlocked = false;
let audioCtxUnlocked = false;
let sharedAudioEl: HTMLAudioElement | null = null;
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

function hasExplicitAudioBase(): boolean {
  const raw = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_AUDIO_BASE_URL : undefined;
  return Boolean((raw ?? '').trim());
}

export function shouldAttemptClipForBase(
  audioKey: string | undefined,
  baseUrl: string,
  hasExplicitBase: boolean,
  localProbeReady: boolean,
  baseUnavailable: boolean
): boolean {
  if (!audioKey || !baseUrl || baseUnavailable) return false;
  return hasExplicitBase ? true : localProbeReady;
}

function getSharedAudioElement(): HTMLAudioElement {
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
    try {
      sharedAudioEl.setAttribute('playsinline', 'true');
      sharedAudioEl.setAttribute('webkit-playsinline', 'true');
    } catch {
      // ignore attribute failures on non-DOM audio shims
    }
  }
  return sharedAudioEl;
}

/**
 * Unlock HTMLAudio + AudioContext + speechSynthesis voices on the first user gesture
 * without queueing any dummy speech utterance (which can jam AVSpeechSynthesizer on iOS).
 */
export function unlockMobileAudio(): void {
  if (typeof window === 'undefined') return;
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
    } catch {
      // ignore speech synthesis unlock failures
    }
  }
  if (!audioCtxUnlocked) {
    audioCtxUnlocked = true;
    try {
      const Ctx =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
      }
    } catch {
      // ignore Web Audio unlock failures
    }
  }
  if (!mobileAudioUnlocked && !activeAudioEl && typeof Audio !== 'undefined') {
    mobileAudioUnlocked = true;
    try {
      const el = getSharedAudioElement();
      el.muted = true;
      if (!el.src) el.src = SILENT_WAV_DATA_URI;
      try {
        el.currentTime = 0;
      } catch {
        // ignore seek errors before metadata loads
      }
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // ignore unlock failures
    }
  }
}

export function shouldAttemptRemoteClip(src: string): boolean {
  if (!src) return false;
  if (failedAudioUrls.has(src)) return false;
  return (failedAudioAttempts.get(src) ?? 0) < MAX_REMOTE_CLIP_FAILURES;
}

function recordRemoteClipFailure(src: string, baseUrl?: string): void {
  const next = (failedAudioAttempts.get(src) ?? 0) + 1;
  failedAudioAttempts.set(src, next);
  if (next >= MAX_REMOTE_CLIP_FAILURES) failedAudioUrls.add(src);
  if (baseUrl) {
    const baseNext = (baseFailureCounts.get(baseUrl) ?? 0) + 1;
    baseFailureCounts.set(baseUrl, baseNext);
    if (baseNext >= MAX_REMOTE_CLIP_FAILURES) unavailableAudioBases.add(baseUrl);
  }
}

export async function probeLocalAudioAvailability(
  src: string,
  timeoutMs = 1200
): Promise<boolean> {
  if (!src || typeof fetch !== 'function') return false;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller !== null
        ? setTimeout(() => controller.abort(), Math.max(200, timeoutMs))
        : null;
    try {
      const res = await fetch(src, {
        method: 'HEAD',
        signal: controller?.signal,
      });
      if (!res.ok) return false;
      const contentType = (res.headers?.get('content-type') || '').toLowerCase();
      return contentType.includes('audio');
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

function cancelSpeechIfActive(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) {
      synth.cancel();
      return true;
    }
  } catch {
    // ignore engines without cancel support
  }
  return false;
}

function ensureAudioLifecycleListeners(): void {
  if (audioLifecycleBound) return;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  audioLifecycleBound = true;
  if (!hasExplicitAudioBase() && !localAudioProbeStarted) {
    localAudioProbeStarted = true;
    void probeLocalAudioAvailability(audioClipUrl('female', 'l1-m1', '/audio')).then((ok) => {
      localAudioAvailable = ok;
    });
  }
  const warmVoicesOnce = () => {
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // ignore voice warm failures
      }
    }
  };
  window.addEventListener('pointerdown', warmVoicesOnce, { once: true, passive: true });
  const handleBackground = () => {
    if (!hasActiveSpeech()) return;
    const notify = activeOnError;
    stopAllAudio();
    notify?.('interrupted', 'Playback paused because the app moved to the background.');
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') handleBackground();
  });
  window.addEventListener('pagehide', handleBackground);
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.addEventListener('voiceschanged', () => {
        window.speechSynthesis.getVoices();
      });
    } catch {
      // ignore engines without EventTarget speechSynthesis
    }
  }
}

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

function stopAllAudioInternal(): boolean {
  activeToken += 1;
  runActiveCleanup();
  activeOnError = null;
  if (activeAudioEl) {
    try {
      activeAudioEl.onpause = null;
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // ignore elements already detached by the browser
    }
    activeAudioEl = null;
  }
  const didCancelSpeech = cancelSpeechIfActive();
  activeUtterance = null;
  return didCancelSpeech;
}

export function stopAllAudio(): void {
  void stopAllAudioInternal();
}

function pickZhVoice(gender: VoiceGender): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  return pickZhVoiceFromList(window.speechSynthesis.getVoices(), gender);
}

function speakWithWebSpeech(
  text: string,
  voice: VoiceGender,
  rate: number,
  token: number,
  didCancelSpeech: boolean,
  hooks: {
    onStart?: () => void;
    onProgress?: (charIndex: number, timingSource: 'boundary' | 'estimate') => void;
    onError?: (code: AudioErrorCode, message: string) => void;
  }
): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      hooks.onError?.('synthesis-unavailable', 'Speech synthesis is not available in this browser.');
      resolve();
      return;
    }
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang = 'zh-CN';
    const clampedRate = Math.min(1.5, Math.max(0.6, rate));
    utt.rate = clampedRate;
    utt.pitch = isAppleWebKit() ? 1.0 : voice === 'male' ? 0.92 : 1.04;

    const chosen = pickZhVoice(voice);
    if (chosen) utt.voice = chosen;

    let resolved = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    let startWatchdog: ReturnType<typeof setTimeout> | null = null;
    let maxFinishTimer: ReturnType<typeof setTimeout> | null = null;
    let speakTimer: ReturnType<typeof setTimeout> | null = null;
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
      if (maxFinishTimer !== null) {
        clearTimeout(maxFinishTimer);
        maxFinishTimer = null;
      }
      if (speakTimer !== null) {
        clearTimeout(speakTimer);
        speakTimer = null;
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
        activeOnError = null;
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
    activeOnError = hooks.onError ?? null;
    activeCleanup = () => {
      stopTimer();
      finish();
    };

    const beginStarted = () => {
      if (resolved || startedAt !== 0) return;
      startedAt = performance.now();
      hooks.onStart?.();
      reportChar(0);
      if (startWatchdog !== null) {
        clearTimeout(startWatchdog);
        startWatchdog = null;
      }
      if (timer !== null) clearInterval(timer);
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
      // Safety net: some engines never fire `end`; resolve after a generous ceiling.
      maxFinishTimer = setTimeout(() => finish(), estDurationMs * 3 + 4000);
    };

    // If the engine is blocked (e.g. no voices or autoplay restriction) resolve instead of hanging.
    startWatchdog = setTimeout(() => {
      if (resolved || startedAt !== 0) return;
      try {
        if (window.speechSynthesis.speaking) {
          beginStarted();
          return;
        }
      } catch {
        // fall through to timeout handling
      }
      hooks.onError?.('timeout', 'Voice did not start in time. Tap Play to retry.');
      cancelSpeechIfActive();
      finish();
    }, 4500);

    utt.onstart = () => {
      if (activeToken !== token) return;
      beginStarted();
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
    utt.onerror = (ev) => {
      if (resolved) return;
      const code = ev.error;
      if (code === 'canceled' && activeToken !== token) return;
      if (activeToken === token) {
        if (code === 'interrupted') {
          hooks.onError?.('interrupted', 'Audio playback was interrupted.');
        } else if (code === 'not-allowed') {
          hooks.onError?.(
            'not-allowed',
            'Audio playback was blocked. Tap Play to allow sound.'
          );
        } else if (
          code === 'synthesis-unavailable' ||
          code === 'voice-unavailable' ||
          code === 'language-unavailable'
        ) {
          hooks.onError?.('synthesis-unavailable', 'Mandarin voice is unavailable on this device.');
        } else if (code === 'network') {
          hooks.onError?.('network', 'Network error while loading speech voice.');
        }
      }
      finish();
    };
    const startSpeaking = () => {
      if (resolved || activeToken !== token) return;
      try {
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
        window.speechSynthesis.speak(utt);
      } catch {
        hooks.onError?.('synthesis-unavailable', 'Could not start speech synthesis on this device.');
        finish();
      }
    };
    // Apple WebKit drops utterances queued in the same tick as a cancel() call,
    // so wait briefly ONLY when an active utterance was actually canceled.
    const speakDelayMs = didCancelSpeech && isAppleWebKit() ? 50 : 0;
    if (speakDelayMs > 0) {
      speakTimer = setTimeout(() => {
        speakTimer = null;
        startSpeaking();
      }, speakDelayMs);
    } else {
      startSpeaking();
    }
  });
}

export async function playMandarinAudio(options: PlayMandarinAudioOptions): Promise<void> {
  const {
    text,
    audioKey,
    voice = 'female',
    rate = 1.0,
    silentOnAutoplayBlock = false,
    onProgress,
    onStart,
    onError,
  } = options;
  ensureAudioLifecycleListeners();
  unlockMobileAudio();
  const didCancelSpeech = stopAllAudioInternal();
  const token = activeToken;

  const handleError = (code: AudioErrorCode, message: string) => {
    if (silentOnAutoplayBlock && (code === 'not-allowed' || code === 'timeout')) return;
    onError?.(code, message);
    if (code !== 'interrupted') emitAudioError(code, message);
  };

  const reportFraction = (fraction: number) => {
    if (!onProgress || activeToken !== token) return;
    const clamped = Math.max(0, Math.min(1, fraction));
    const charIndex = Math.min(text.length, Math.floor(clamped * text.length));
    onProgress({ charIndex, fraction: clamped, timingSource: 'estimate' });
  };

  const character = options.lessonCharacter && /^\p{Script=Han}$/u.test(text);
  const clipKey = character ? String(text.codePointAt(0)) : audioKey;
  if (clipKey && typeof window !== 'undefined') {
    const baseUrl = character ? "/mandarin" : resolveAudioBaseUrl();
    const src = character ? "/mandarin/" + clipKey + ".mp3" : audioClipUrl(voice, clipKey, baseUrl);
    if (
      (character || shouldAttemptClipForBase(
        clipKey,
        baseUrl,
        hasExplicitAudioBase(),
        localAudioAvailable,
        unavailableAudioBases.has(baseUrl)
      )) &&
      shouldAttemptRemoteClip(src)
    ) {
      let timingManifest: KaraokeTimingManifest | null = null;
      if (!character) void loadTimingManifest(voice, clipKey, baseUrl).then((m) => {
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
      let blockedByAutoplay = false;
      const played = await new Promise<boolean>((resolve) => {
        const el = getSharedAudioElement();
        el.onplaying = null;
        el.ontimeupdate = null;
        el.onended = null;
        el.onerror = null;
        el.onpause = null;
        el.muted = false;
        el.src = src;
        el.playbackRate = rate;
        if ('preservesPitch' in el) {
          (el as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
        }
        activeAudioEl = el;
        activeOnError = handleError;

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
            recordRemoteClipFailure(src, baseUrl);
          }
          if (activeToken === token) {
            activeAudioEl = null;
            activeCleanup = null;
            activeOnError = null;
          }
          resolve(ok);
        };

        activeCleanup = () => {
          stopFallback();
          finish(false, false);
        };

        el.onplaying = () => {
          if (activeToken !== token) return;
          baseFailureCounts.set(baseUrl, 0);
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
        el.onpause = () => {
          if (!el.ended && !done && activeToken === token) {
            handleError('interrupted', 'Audio playback was paused by the system.');
            finish(true, false);
          }
        };
        el.play().catch((err) => {
          const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
          const isAbort = name === 'AbortError';
          const isNotAllowed = name === 'NotAllowedError';
          if (isNotAllowed) {
            blockedByAutoplay = true;
            handleError('not-allowed', 'Audio playback was blocked. Tap Play to allow sound.');
            finish(false, false);
            return;
          }
          finish(false, !isAbort && activeToken === token);
        });
      });
      if (blockedByAutoplay || activeToken !== token) return;
      if (played) return;
    }
  }

  if (activeToken !== token) return;
  await speakWithWebSpeech(text, voice, rate, token, didCancelSpeech, {
    onStart,
    onError: handleError,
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

const RECORDER_MIME_CANDIDATES = [
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/webm;codecs=opus',
  'audio/webm',
];

/**
 * Pick the best MediaRecorder container/codec for this browser, preferring
 * MP4/AAC on iOS Safari (which cannot reliably play back its own WebM).
 */
export function pickSupportedRecorderMimeType(
  isTypeSupported?: (mime: string) => boolean
): string | undefined {
  const supports =
    isTypeSupported ??
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (mime: string) => MediaRecorder.isTypeSupported(mime)
      : null);
  if (!supports) return undefined;
  for (const candidate of RECORDER_MIME_CANDIDATES) {
    try {
      if (supports(candidate)) return candidate;
    } catch {
      // ignore probes that throw
    }
  }
  return undefined;
}

export interface ShadowingRecorder {
  isSupported: boolean;
  start: () => Promise<void>;
  stop: () => Promise<{ url: string; blob: Blob; mimeType: string } | null>;
  cancel: () => void;
}

export function createShadowingRecorder(onInterrupt?: (reason: string) => void): ShadowingRecorder {
  const isSupported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let chunks: BlobPart[] = [];
  let preferredMime: string | undefined;
  let onVisibilityChange: (() => void) | null = null;
  let generation = 0;
  let trackEndCleanups: Array<() => void> = [];

  const detachVisibilityListener = () => {
    if (onVisibilityChange && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    onVisibilityChange = null;
  };

  const detachTrackListeners = () => {
    for (const cleanup of trackEndCleanups) cleanup();
    trackEndCleanups = [];
  };

  const releaseStream = (targetStream: MediaStream | null = stream) => {
    targetStream?.getTracks().forEach((tr) => {
      try {
        tr.stop();
      } catch {
        // ignore already-stopped tracks
      }
    });
    if (targetStream === stream) stream = null;
  };

  const cancel = () => {
    // Advance generation so any pending getUserMedia() promise sees it is stale
    // and immediately stops its newly acquired tracks instead of leaking the mic.
    generation += 1;
    detachVisibilityListener();
    detachTrackListeners();
    preferredMime = undefined;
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
      const myGeneration = generation;
      try {
        const acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (myGeneration !== generation) {
          releaseStream(acquiredStream);
          return;
        }
        stream = acquiredStream;
        chunks = [];
        const activeStream = acquiredStream;
        preferredMime = pickSupportedRecorderMimeType();
        const mr = preferredMime
          ? new MediaRecorder(activeStream, { mimeType: preferredMime })
          : new MediaRecorder(activeStream);
        recorder = mr;
        mr.ondataavailable = (ev) => {
          if (myGeneration !== generation) return;
          if (ev.data.size > 0) chunks.push(ev.data);
        };
        for (const track of activeStream.getTracks()) {
          const handleEnded = () => {
            if (myGeneration !== generation) return;
            cancel();
            onInterrupt?.('Recording stopped because the microphone disconnected.');
          };
          track.addEventListener?.('ended', handleEnded);
          trackEndCleanups.push(() => track.removeEventListener?.('ended', handleEnded));
        }
        if (typeof document !== 'undefined') {
          onVisibilityChange = () => {
            if (myGeneration !== generation) return;
            if (document.visibilityState === 'hidden') {
              cancel();
              onInterrupt?.('Recording stopped because the app moved to the background.');
            }
          };
          document.addEventListener('visibilitychange', onVisibilityChange);
        }
        mr.start();
      } catch (err) {
        if (myGeneration === generation) cancel();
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
          detachVisibilityListener();
          detachTrackListeners();
          const mimeType = mr.mimeType || preferredMime || 'audio/mp4';
          preferredMime = undefined;
          const blob = new Blob(chunks, { type: mimeType });
          releaseStream(activeStream);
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
