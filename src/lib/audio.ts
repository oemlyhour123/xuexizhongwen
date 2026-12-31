import {
  audioClipUrl,
  isTimingManifest,
  normalizeAudioBaseUrl,
  timingManifestUrl,
  tokenIndexAtTime,
  type KaraokeTimingManifest,
} from './karaoke.ts';
import type { ToneNum } from '../types/curriculum.ts';
import { validateTtsPinyin } from './ttsPinyin.mjs';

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
  /** Optional expected pinyin reading used to gate bundled polyphone clips and neural TTS. */
  expectedPinyin?: string;
  /** Active reading tones (1-5) for the lexeme, when known. */
  tones?: readonly number[];
  /** Canonical lexeme identifier, when known. */
  lexemeId?: string;
  /** Prefer neural MP3 `/api/tts` over Web Speech even on non-Apple engines. */
  preferNeural?: boolean;
  /** Never accept partial word playback (missing first/middle/last syllable). */
  strictCompleteWord?: boolean;
  voice?: VoiceGender;
  rate?: number;
  /** Suppress not-allowed/timeout feedback for auto-started playback (no user gesture yet). */
  silentOnAutoplayBlock?: boolean;
  /** Called when autoplay is blocked or times out, even when silentOnAutoplayBlock is true. */
  onAutoplayBlocked?: (code: 'not-allowed' | 'timeout') => void;
  onProgress?: (info: AudioProgressInfo) => void;
  onStart?: () => void;
  onError?: (code: AudioErrorCode, message: string) => void;
}

export type AudioSessionMode = 'playback' | 'play-and-record';

interface NavigatorAudioSession {
  type: string;
}

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: NavigatorAudioSession;
}

/**
 * Characters with multiple common Mandarin readings across Books 1–5 (includes all 24
 * BOOK5_POLYPHONES characters plus high-frequency dual-reading lesson characters).
 * Bundled `/mandarin/{codePoint}.mp3` clips have no reading manifest, so unverified
 * polyphones fall back to speech synthesis unless audited in
 * VERIFIED_BUNDLED_POLYPHONE_READINGS.
 */
export const BUNDLED_POLYPHONE_CHARS: ReadonlySet<string> = new Set([
  '行', '得', '着', '好', '空', '数', '重', '称',
  '切', '为', '相', '正', '中', '干', '待', '长',
  '背', '见', '载', '假', '都', '还', '散', '曲',
  '乐', '种', '发', '觉', '只', '地', '教',
  // Audited quarantine groups: bundled clips that played the wrong reading.
  '漂', '飘', '亮', '辆', '量',
  '什', '十', '实', '拾', '时', '石',
  '几', '机', '鸡', '息', '西',
  '脏', '缝', '应', '纪',
]);

/**
 * Verified reading per polyphone character once its bundled `/mandarin/{cp}.mp3`
 * file is audited. Intentionally empty until clips are reading-verified.
 */
export const VERIFIED_BUNDLED_POLYPHONE_READINGS: Readonly<Record<string, string>> = {};

function normalizeReadingForCompare(pinyin?: string): string {
  return (pinyin ?? '').trim().toLowerCase().replace(/\s+/g, '');
}

/**
 * Decide whether a single Han character can safely use `/mandarin/{codePoint}.mp3`.
 * Rejects non-Han or multi-character strings and unverified polyphones so an
 * ambiguous bundled clip never silently plays the wrong reading.
 */
export function canUseBundledCharacterClip(
  text: string,
  opts?: { lessonCharacter?: boolean; expectedPinyin?: string }
): boolean {
  if (!opts?.lessonCharacter) return false;
  if (!/^\p{Script=Han}$/u.test(text)) return false;
  if (!BUNDLED_POLYPHONE_CHARS.has(text)) return true;
  const verifiedReading = VERIFIED_BUNDLED_POLYPHONE_READINGS[text];
  const expected = normalizeReadingForCompare(opts.expectedPinyin);
  return Boolean(
    verifiedReading && expected && normalizeReadingForCompare(verifiedReading) === expected
  );
}

/** Same-origin endpoint that renders a real MP3 for on-demand playback on iOS. */
export const TTS_API_PATH = '/api/tts';
/** Bump when the endpoint contract or voice mapping changes to bust CDN/SW caches. */
export const TTS_CACHE_VERSION = '2';
/** Maximum characters sent to /api/tts per request (matches api/tts.mjs). */
export const IOS_TTS_MAX_CHARS = 180;
/** How long a single HTMLAudioElement candidate may load before we try the next source. */
export const IOS_MEDIA_LOAD_TIMEOUT_MS = 8000;

export interface IosAudioCandidate {
  kind: 'tts' | 'character';
  src: string;
  /** UTF-16 offset in the original text where this candidate starts. */
  startChar: number;
  /** UTF-16 offset in the original text where this candidate ends. */
  endChar: number;
}

export interface TtsTextChunk {
  text: string;
  startChar: number;
  endChar: number;
}

const TTS_BREAK_CHARS = new Set([
  '。', '！', '？', '!', '?', '；', ';', '，', ',', '、', '：', ':', '\n',
]);

export function hasSpeakableText(text: string): boolean {
  return /[\p{Script=Han}A-Za-z0-9\u00C0-\u024F]/u.test(text);
}

/**
 * Split arbitrary text into <= maxChars pieces at punctuation boundaries so
 * `/api/tts` can speak long sentences/passages without exceeding URL limits.
 * Offsets always refer to the original text so karaoke progress stays aligned.
 */
export function splitTextForTts(
  text: string,
  maxChars: number = IOS_TTS_MAX_CHARS
): TtsTextChunk[] {
  const limit = Math.max(1, Math.floor(maxChars));
  const chunks: TtsTextChunk[] = [];
  const length = text.length;
  let start = 0;
  while (start < length) {
    while (start < length && /\s/.test(text[start])) start += 1;
    if (start >= length) break;
    let end = Math.min(length, start + limit);
    if (end < length) {
      // Never cut a surrogate pair in half.
      const lastCode = text.charCodeAt(end - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff && end - 1 > start) end -= 1;
      const minBreak = start + Math.ceil(limit * 0.4);
      for (let i = end - 1; i >= minBreak; i -= 1) {
        if (TTS_BREAK_CHARS.has(text[i])) {
          end = i + 1;
          break;
        }
      }
    }
    const raw = text.slice(start, end);
    if (hasSpeakableText(raw)) {
      const leading = raw.length - raw.trimStart().length;
      const trimmed = raw.trim();
      if (trimmed) chunks.push({ text: trimmed, startChar: start + leading, endChar: end });
    }
    start = end;
  }
  return chunks;
}

export { sanitizeTtsPinyin, TTS_MAX_PINYIN_LENGTH } from './ttsPinyin.mjs';

/** Attach a linked lexeme's reading only to audio that speaks its headword. */
export function getWordAudioMetadata(
  text: string,
  lexeme?: { word: string; traditional?: string; lexemeId: string; pinyin: string; tones: readonly ToneNum[] }
) {
  const spoken = text.trim().normalize('NFC');
  if (!lexeme || (spoken !== lexeme.word.normalize('NFC') && spoken !== lexeme.traditional?.normalize('NFC'))) {
    return {};
  }
  return {
    expectedPinyin: lexeme.pinyin,
    tones: lexeme.tones,
    lexemeId: lexeme.lexemeId,
    strictCompleteWord: true,
  };
}

/** Build the cacheable URL for one TTS chunk. */
export function buildTtsAudioUrl(
  text: string,
  voice: VoiceGender,
  expectedPinyin?: string
): string {
  const params = new URLSearchParams();
  params.set('text', text);
  params.set('voice', voice);
  params.set('v', TTS_CACHE_VERSION);
  const pinyin = validateTtsPinyin(expectedPinyin, text);
  if (pinyin) params.set('pinyin', pinyin);
  return `${TTS_API_PATH}?${params.toString()}`;
}

/**
 * Primary iOS/iPadOS real-media source: neural MP3 clips served by /api/tts.
 * Uses HTMLAudioElement, which ignores the hardware Ring/Silent switch.
 * The optional pinyin hint is only attached when the text is a single chunk.
 */
export function buildIosTtsCandidates(
  text: string,
  voice: VoiceGender,
  expectedPinyin?: string
): IosAudioCandidate[] {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return [];
  const chunks = splitTextForTts(text);
  const singleChunk = chunks.length === 1;
  return chunks.map((chunk) => ({
    kind: 'tts',
    src: buildTtsAudioUrl(chunk.text, voice, singleChunk ? expectedPinyin : undefined),
    startChar: chunk.startChar,
    endChar: chunk.endChar,
  }));
}

/**
 * Last-resort offline real-media source: bundled `/mandarin/{codePoint}.mp3`
 * character clips played one after another. Only used when /api/tts cannot
 * produce a clip (offline/static hosting), never as the first choice because
 * isolated character clips lose tone sandhi and natural prosody.
 *
 * Polyphone characters without an audited bundled reading are skipped rather
 * than risk playing the wrong reading (same gate as the single-character clip
 * path). For a single-character request `expectedPinyin` is honored; multi-
 * character requests have no per-character pinyin, so only verified polyphone
 * readings are included.
 */
export function buildIosCharacterCandidates(
  text: string,
  opts?: { expectedPinyin?: string; requireCompleteCoverage?: boolean }
): IosAudioCandidate[] {
  const candidates: IosAudioCandidate[] = [];
  const singleChar = /^\p{Script=Han}$/u.test(text);
  let hanCount = 0;
  let index = 0;
  while (index < text.length) {
    const codePoint = text.codePointAt(index);
    if (codePoint === undefined) break;
    const ch = String.fromCodePoint(codePoint);
    const next = index + ch.length;
    if (/^\p{Script=Han}$/u.test(ch)) {
      hanCount += 1;
      if (
        canUseBundledCharacterClip(ch, {
          lessonCharacter: true,
          expectedPinyin: singleChar ? opts?.expectedPinyin : VERIFIED_BUNDLED_POLYPHONE_READINGS[ch],
        })
      ) {
        candidates.push({
          kind: 'character',
          src: `/mandarin/${codePoint}.mp3`,
          startChar: index,
          endChar: next,
        });
      }
    }
    index = next;
  }
  if (opts?.requireCompleteCoverage && candidates.length !== hanCount) {
    return [];
  }
  return candidates;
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

function isMainlandMandarinLang(lang: string): boolean {
  const normalized = normalizeVoiceLang(lang);
  return (
    normalized === 'zh-cn' ||
    normalized === 'zh-hans' ||
    normalized === 'zh-hans-cn' ||
    normalized === 'cmn' ||
    normalized === 'cmn-cn' ||
    normalized === 'cmn-hans-cn' ||
    (normalized.startsWith('cmn-') && !normalized.includes('tw') && !normalized.includes('hk'))
  );
}

export function pickZhVoiceFromList<
  T extends Pick<SpeechSynthesisVoice, 'name' | 'lang'> & { localService?: boolean },
>(voices: readonly T[], gender: VoiceGender): T | null {
  const zhVoices = voices.filter((v) => normalizeVoiceLang(v.lang).startsWith('zh') || normalizeVoiceLang(v.lang).startsWith('cmn'));
  if (zhVoices.length === 0) return null;
  const nonNovelty = zhVoices.filter((v) => !isNoveltyVoice(v.name));
  const usable = nonNovelty.length > 0 ? nonNovelty : zhVoices;
  const mainlandVoices = usable.filter((v) => isMainlandMandarinLang(v.lang));
  // Mainland Mandarin beats a local zh-HK voice; within the chosen region, prefer local voices.
  const regionPool = mainlandVoices.length > 0 ? mainlandVoices : usable;
  const localVoices = regionPool.filter((v) => v.localService === true);
  const pool = localVoices.length > 0 ? localVoices : regionPool;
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
let sharedAudioUnlocked = false;
const MAX_TTS_BLOB_CACHE = 120;
const MAX_TTS_DATA_URL_BYTES = 512 * 1024;
type TtsBlob = { url: string; blob: Blob };
const ttsBlobUrlCache = new Map<string, TtsBlob>();
let silentKeepaliveEl: HTMLAudioElement | null = null;
let keepaliveOwnerToken: number | null = null;
let sharedAudioCtx: AudioContext | null = null;
let unlockAudioCtxInFlight: Promise<boolean> | null = null;
let unlockSilentElInFlight: Promise<boolean> | null = null;
let cachedSilentWavDataUri: string | null = null;
let lastUnlockTickAt = -1;
let gestureListenersCleanup: (() => void) | null = null;
let lifecycleListenersCleanup: (() => void) | null = null;
const activeRecorderOwners = new Set<number>();
let nextRecorderOwnerId = 1;

function getNavigatorAudioSession(): NavigatorAudioSession | null {
  if (typeof navigator === 'undefined') return null;
  const session = (navigator as NavigatorWithAudioSession).audioSession;
  return session && typeof session === 'object' ? session : null;
}

/**
 * Configure W3C Audio Session API (`navigator.audioSession.type`) when supported.
 * Never overwrites `'play-and-record'` with `'playback'` while any recorder owner
 * is pending or active.
 */
export function configurePlaybackAudioSession(mode: AudioSessionMode = 'playback'): boolean {
  if (mode === 'playback' && activeRecorderOwners.size > 0) return false;
  const session = getNavigatorAudioSession();
  if (!session) return false;
  try {
    session.type = mode;
    return true;
  } catch {
    return false;
  }
}

function reassertPlaybackAudioSession(): boolean {
  if (activeRecorderOwners.size > 0) return false;
  try {
    const session = getNavigatorAudioSession();
    if (!session) return false;
    if (isAppleWebKit() && !hasActiveSpeech() && session.type === 'playback') {
      // WebKit can skip committing an assignment that matches its current type.
      session.type = 'auto';
    }
    session.type = 'playback';
    return true;
  } catch {
    return false;
  }
}

function syncNavigatorMediaSession(state: 'playing' | 'none', title?: string): void {
  if (typeof navigator === 'undefined') return;
  try {
    const session = navigator.mediaSession;
    if (!session) return;
    try {
      session.playbackState = state;
    } catch {
      // Older WebKit builds may reject playbackState assignments.
    }
    try {
      if (typeof MediaMetadata === 'function') {
        session.metadata = state === 'playing' ? new MediaMetadata({ title }) : null;
      }
    } catch {
      // Metadata is optional for playback.
    }
    for (const action of ['pause', 'stop'] as const) {
      try {
        session.setActionHandler(action, state === 'playing' ? stopAllAudio : null);
      } catch {
        // WebKit support varies by action.
      }
    }
  } catch {
    // MediaSession is optional for playback.
  }
}

function acquireRecorderOwner(): number {
  const id = nextRecorderOwnerId;
  nextRecorderOwnerId += 1;
  activeRecorderOwners.add(id);
  configurePlaybackAudioSession('play-and-record');
  return id;
}

function releaseRecorderOwner(ownerId: number): void {
  if (!activeRecorderOwners.delete(ownerId)) return;
  if (activeRecorderOwners.size === 0) {
    configurePlaybackAudioSession('playback');
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += alphabet[(triple >> 18) & 63];
    out += alphabet[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? alphabet[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? alphabet[triple & 63] : '=';
  }
  return out;
}

/**
 * Generate and cache a valid 0.5-second mono 16-bit signed PCM silent WAV data URI
 * at 8000 Hz (4000 zero samples = 8000 data bytes, 44-byte RIFF/WAVE header).
 */
export function createSilentWavDataUri(): string {
  if (cachedSilentWavDataUri) return cachedSilentWavDataUri;
  const numChannels = 1;
  const sampleRate = 8000;
  const bitsPerSample = 16;
  const numSamples = 4000;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const headerSize = 44;
  const buffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  cachedSilentWavDataUri = `data:audio/wav;base64,${bytesToBase64(new Uint8Array(buffer))}`;
  return cachedSilentWavDataUri;
}

function applyPlaybackElementProps(el: HTMLAudioElement): void {
  try {
    el.muted = false;
  } catch {
    // ignore read-only shims
  }
  try {
    el.volume = 1;
  } catch {
    // ignore read-only shims
  }
  try {
    el.setAttribute?.('playsinline', 'true');
    el.setAttribute?.('webkit-playsinline', 'true');
  } catch {
    // ignore attribute failures on non-DOM audio shims
  }
}

/**
 * Prepare an HTMLAudioElement for unmuted inline playback on mobile silent mode.
 */
export function preparePlaybackAudioElement(el: HTMLAudioElement): void {
  configurePlaybackAudioSession('playback');
  applyPlaybackElementProps(el);
}

function applyPlaybackRate(el: HTMLAudioElement, rate: number): void {
  el.playbackRate = rate;
  if ('preservesPitch' in el) el.preservesPitch = true;
}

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
    applyPlaybackElementProps(sharedAudioEl);
  }
  const el = sharedAudioEl;
  if (
    typeof document !== 'undefined' &&
    document.body &&
    typeof document.body.appendChild === 'function' &&
    typeof Node !== 'undefined' &&
    el instanceof Node &&
    !el.isConnected
  ) {
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;width:0;height:0;opacity:0;pointer-events:none;';
    document.body.appendChild(el);
  }
  return el;
}

function getSilentKeepaliveElement(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!silentKeepaliveEl) {
    silentKeepaliveEl = new Audio();
    silentKeepaliveEl.preload = 'auto';
    applyPlaybackElementProps(silentKeepaliveEl);
    silentKeepaliveEl.src = createSilentWavDataUri();
  }
  return silentKeepaliveEl;
}

function stopKeepalive(ownerToken?: number): void {
  if (ownerToken !== undefined && keepaliveOwnerToken !== ownerToken) return;
  keepaliveOwnerToken = null;
  if (!silentKeepaliveEl) return;
  try {
    silentKeepaliveEl.loop = false;
    silentKeepaliveEl.pause();
    silentKeepaliveEl.currentTime = 0;
  } catch {
    // ignore shims / detached elements
  }
}

function startKeepalive(token: number): void {
  if (!isAppleWebKit()) return;
  const el = getSilentKeepaliveElement();
  if (!el) return;
  configurePlaybackAudioSession('playback');
  applyPlaybackElementProps(el);
  el.loop = true;
  try {
    if (!el.src) el.src = createSilentWavDataUri();
  } catch {
    // ignore src errors on read-only shims
  }
  keepaliveOwnerToken = token;
  try {
    const p = el.play();
    if (p && typeof p.then === 'function') {
      p.then(
        () => {
          mobileAudioUnlocked = true;
          maybeDetachGestureUnlockListeners();
        },
        () => {
          if (keepaliveOwnerToken === token) {
            stopKeepalive(token);
          }
        }
      );
    } else {
      mobileAudioUnlocked = true;
      maybeDetachGestureUnlockListeners();
    }
  } catch {
    if (keepaliveOwnerToken === token) {
      stopKeepalive(token);
    }
  }
}

function isKeepalivePlaying(): boolean {
  return Boolean(
    keepaliveOwnerToken !== null ||
      (silentKeepaliveEl && !silentKeepaliveEl.paused && !silentKeepaliveEl.ended)
  );
}

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

function maybeDetachGestureUnlockListeners(): void {
  const needsAudioCtx = Boolean(getAudioContextConstructor());
  const needsHtmlAudio = typeof Audio !== 'undefined';
  const ctxReady = !needsAudioCtx || audioCtxUnlocked;
  const htmlReady = !needsHtmlAudio || mobileAudioUnlocked;
  if (ctxReady && htmlReady && gestureListenersCleanup) {
    const cleanup = gestureListenersCleanup;
    gestureListenersCleanup = null;
    cleanup();
  }
}

function attachGestureUnlockListeners(): void {
  if (gestureListenersCleanup || typeof window === 'undefined') return;
  const onGesture = (ev: Event) => {
    if ('isTrusted' in ev && ev.isTrusted === false) return;
    const ts = typeof ev.timeStamp === 'number' && ev.timeStamp > 0 ? ev.timeStamp : Date.now();
    // Deduplicate paired gesture events fired in the same interaction tick (e.g. touchend + pointerup).
    if (lastUnlockTickAt >= 0 && Math.abs(ts - lastUnlockTickAt) < 12) return;
    lastUnlockTickAt = ts;
    unlockMobileAudio();
    maybeDetachGestureUnlockListeners();
  };
  const events: Array<'pointerdown' | 'pointerup' | 'touchend' | 'keydown'> = [
    'pointerdown',
    'pointerup',
    'touchend',
    'keydown',
  ];
  for (const name of events) {
    window.addEventListener(name, onGesture, { capture: true, passive: true });
  }
  gestureListenersCleanup = () => {
    for (const name of events) {
      window.removeEventListener(name, onGesture, { capture: true });
    }
  };
}

/**
 * Unlock HTMLAudio + reusable AudioContext + speechSynthesis voices on the first trusted
 * gesture without queueing any dummy speech utterance (which can jam AVSpeechSynthesizer on iOS).
 * Unlock flags are set strictly after `play()` / `resume()` resolves so rejected unlocks retry.
 */
export function unlockMobileAudio(): void {
  if (typeof window === 'undefined') return;
  configurePlaybackAudioSession('playback');
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
    } catch {
      // ignore speech synthesis unlock failures
    }
  }
  const Ctx = getAudioContextConstructor();
  if (Ctx) {
    try {
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new Ctx();
        audioCtxUnlocked = false;
      }
      const ctx = sharedAudioCtx;
      if (!audioCtxUnlocked && !unlockAudioCtxInFlight) {
        const playSilentBuffer = () => {
          try {
            const buffer = ctx.createBuffer(1, 1, 22050);
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            source.connect(ctx.destination);
            source.start(0);
          } catch {
            // ignore buffer start failures
          }
        };
        if (ctx.state === 'suspended') {
          const resumePromise = ctx.resume();
          if (resumePromise && typeof resumePromise.then === 'function') {
            unlockAudioCtxInFlight = resumePromise.then(
              () => {
                unlockAudioCtxInFlight = null;
                if (sharedAudioCtx === ctx && ctx.state !== 'suspended' && ctx.state !== 'closed') {
                  audioCtxUnlocked = true;
                  playSilentBuffer();
                  maybeDetachGestureUnlockListeners();
                  return true;
                }
                return false;
              },
              () => {
                unlockAudioCtxInFlight = null;
                audioCtxUnlocked = false;
                return false;
              }
            );
          } else {
            audioCtxUnlocked = false;
          }
        } else if (ctx.state === 'running') {
          audioCtxUnlocked = true;
          playSilentBuffer();
        }
      }
    } catch {
      unlockAudioCtxInFlight = null;
      audioCtxUnlocked = false;
    }
  }
  if (
    !mobileAudioUnlocked &&
    !unlockSilentElInFlight &&
    !activeAudioEl &&
    keepaliveOwnerToken === null &&
    typeof Audio !== 'undefined'
  ) {
    try {
      const el = getSilentKeepaliveElement();
      if (el) {
        applyPlaybackElementProps(el);
        if (!el.src) el.src = createSilentWavDataUri();
        el.loop = false;
        try {
          el.currentTime = 0;
        } catch {
          // ignore seek errors before metadata loads
        }
        const p = el.play();
        if (p && typeof p.then === 'function') {
          unlockSilentElInFlight = p.then(
            () => {
              unlockSilentElInFlight = null;
              mobileAudioUnlocked = true;
              // Do not stop a keepalive that was started for active speech while unlock resolved.
              if (keepaliveOwnerToken === null && silentKeepaliveEl === el) {
                try {
                  el.pause();
                  el.currentTime = 0;
                } catch {
                  // ignore pause errors
                }
              }
              maybeDetachGestureUnlockListeners();
              return true;
            },
            () => {
              unlockSilentElInFlight = null;
              if (keepaliveOwnerToken === null) {
                mobileAudioUnlocked = false;
              }
              return false;
            }
          );
        } else {
          mobileAudioUnlocked = true;
        }
      }
    } catch {
      unlockSilentElInFlight = null;
      mobileAudioUnlocked = false;
    }
  }
  maybeDetachGestureUnlockListeners();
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

/**
 * Idempotent app-startup bootstrap for mobile silent-mode audio lifecycle:
 * configures playback audio session, attaches background cleanup (stopping both
 * active speech and any independently playing keepalive), and arms global
 * trusted-gesture unlock listeners for the user's very first interaction.
 */
export function initMobileAudioLifecycle(): void {
  configurePlaybackAudioSession('playback');
  if (audioLifecycleBound) return;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  audioLifecycleBound = true;
  if (!hasExplicitAudioBase() && !localAudioProbeStarted) {
    localAudioProbeStarted = true;
    void probeLocalAudioAvailability(audioClipUrl('female', 'l1-m1', '/audio')).then((ok) => {
      localAudioAvailable = ok;
    });
  }
  const handleBackground = () => {
    sharedAudioUnlocked = false;
    const active = hasActiveSpeech();
    const keepalive = isKeepalivePlaying();
    if (!active && !keepalive) return;
    const notify = activeOnError;
    stopAllAudio();
    if (active) {
      notify?.('interrupted', 'Playback paused because the app moved to the background.');
    }
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') handleBackground();
    else if (document.visibilityState === 'visible') reassertPlaybackAudioSession();
  };
  const onVoicesChanged = () => {
    try {
      window.speechSynthesis.getVoices();
    } catch {
      // ignore voice fetch errors
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', handleBackground);
  window.addEventListener('focus', reassertPlaybackAudioSession);
  window.addEventListener('pageshow', reassertPlaybackAudioSession);
  let synthVoicesBound = false;
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.addEventListener('voiceschanged', onVoicesChanged);
      synthVoicesBound = true;
    } catch {
      // ignore engines without EventTarget speechSynthesis
    }
  }
  lifecycleListenersCleanup = () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', handleBackground);
    window.removeEventListener('focus', reassertPlaybackAudioSession);
    window.removeEventListener('pageshow', reassertPlaybackAudioSession);
    if (synthVoicesBound && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged);
      } catch {
        // ignore engines without EventTarget speechSynthesis
      }
    }
  };
  attachGestureUnlockListeners();
}

function ensureAudioLifecycleListeners(): void {
  initMobileAudioLifecycle();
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
  if (sharedAudioEl) sharedAudioEl.loop = false;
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
  stopKeepalive();
  syncNavigatorMediaSession('none');
  return didCancelSpeech;
}

export function stopAllAudio(): void {
  void stopAllAudioInternal();
}

/**
 * Reset module-scoped audio engine state for isolated Node unit tests.
 */
export function __resetAudioStateForTests(): void {
  stopAllAudioInternal();
  if (gestureListenersCleanup) {
    const cleanup = gestureListenersCleanup;
    gestureListenersCleanup = null;
    cleanup();
  }
  if (lifecycleListenersCleanup) {
    const cleanup = lifecycleListenersCleanup;
    lifecycleListenersCleanup = null;
    cleanup();
  }
  audioLifecycleBound = false;
  localAudioAvailable = false;
  localAudioProbeStarted = false;
  mobileAudioUnlocked = false;
  audioCtxUnlocked = false;
  unlockAudioCtxInFlight = null;
  unlockSilentElInFlight = null;
  lastUnlockTickAt = -1;
  sharedAudioEl?.remove?.();
  sharedAudioEl = null;
  sharedAudioUnlocked = false;
  for (const { url } of ttsBlobUrlCache.values()) URL.revokeObjectURL(url);
  ttsBlobUrlCache.clear();
  silentKeepaliveEl = null;
  keepaliveOwnerToken = null;
  if (sharedAudioCtx) {
    try {
      const closeRes = sharedAudioCtx.close?.();
      if (closeRes && typeof closeRes.catch === 'function') closeRes.catch(() => {});
    } catch {
      // ignore close errors on shims
    }
    sharedAudioCtx = null;
  }
  activeRecorderOwners.clear();
  nextRecorderOwnerId = 1;
  timingManifestCache.clear();
  failedAudioUrls.clear();
  failedAudioAttempts.clear();
  unavailableAudioBases.clear();
  baseFailureCounts.clear();
  cachedSilentWavDataUri = null;
  activeToken = 0;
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
    utt.volume = 1;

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
      stopKeepalive(token);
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
        configurePlaybackAudioSession('playback');
        // Synchronously start the silent-WAV keepalive right before speak() on Apple WebKit
        // without awaiting play() so user-gesture activation is preserved.
        startKeepalive(token);
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
        window.speechSynthesis.speak(utt);
      } catch {
        stopKeepalive(token);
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

type IosSequenceOutcome = 'played' | 'failed' | 'blocked' | 'cancelled';

/**
 * Play a list of real audio URLs (TTS chunks or bundled character clips)
 * sequentially through the shared HTMLAudioElement. HTML media is routed
 * through the page's playback audio session, so iOS/iPadOS Safari outputs it
 * even when the Ring/Silent switch is on.
 */
function playIosAudioSequence(
  candidates: readonly IosAudioCandidate[],
  opts: {
    rate: number;
    token: number;
    title: string;
    /** When true, any missing/failed syllable makes the whole sequence fail. */
    strictCompleteWord?: boolean;
    onStart?: () => void;
    onCharProgress?: (charPosition: number) => void;
    /** Shared error reporter; also stored in activeOnError for background stop notices. */
    onError: (code: AudioErrorCode, message: string) => void;
  }
): Promise<IosSequenceOutcome> {
  if (candidates.length === 0) return Promise.resolve('failed');
  return new Promise((resolve) => {
    const el = getSharedAudioElement();
    let cursor = 0;
    let settled = false;
    let playedAny = false;
    let completedCount = 0;
    let sequenceStarted = false;
    let candidate: IosAudioCandidate = candidates[0];
    let candidateStart = 0;
    let interval: ReturnType<typeof setInterval> | null = null;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    let activeFetchController: AbortController | null = null;
    let ephemeralBlob: TtsBlob | null = null;

    const stopInterval = () => {
      if (interval !== null) {
        clearInterval(interval);
        interval = null;
      }
    };
    const stopWatchdog = () => {
      if (watchdog !== null) {
        clearTimeout(watchdog);
        watchdog = null;
      }
    };
    const detachHandlers = () => {
      el.onplaying = null;
      el.onended = null;
      el.onerror = null;
      el.onpause = null;
      el.ontimeupdate = null;
    };
    const pauseElement = () => {
      try {
        if (!el.paused) el.pause();
      } catch {
        // Ignore pause errors on unloaded elements.
      }
    };
    const clearCandidate = () => {
      stopInterval();
      stopWatchdog();
      detachHandlers();
      el.loop = false;
      activeFetchController?.abort();
      activeFetchController = null;
      if (ephemeralBlob !== null) {
        URL.revokeObjectURL(ephemeralBlob.url);
        ephemeralBlob = null;
      }
    };
    const settle = (outcome: IosSequenceOutcome) => {
      if (settled) return;
      settled = true;
      clearCandidate();
      // When stopAllAudioInternal() cancels us it has already advanced the token
      // and still needs activeAudioEl set so it can pause the shared element.
      if (activeToken === opts.token) {
        activeAudioEl = null;
        activeCleanup = null;
        activeOnError = null;
        syncNavigatorMediaSession('none');
      }
      resolve(outcome);
    };
    const reportChar = (charPosition: number) => {
      if (!opts.onCharProgress || settled || activeToken !== opts.token) return;
      opts.onCharProgress(charPosition);
    };
    const reportCurrentTime = () => {
      if (settled || activeToken !== opts.token) return;
      const span = Math.max(0, candidate.endChar - candidate.startChar);
      let local = 0;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        local = Math.max(0, Math.min(1, el.currentTime / el.duration));
      } else {
        const estimateMs = Math.max(220, span * 230) / Math.max(0.6, Math.min(1.5, opts.rate));
        local = Math.max(0, Math.min(1, (performance.now() - candidateStart) / estimateMs));
      }
      reportChar(candidate.startChar + local * span);
    };

    const loadCandidate = () => {
      if (settled) return;
      if (activeToken !== opts.token) {
        settle('cancelled');
        return;
      }
      if (cursor >= candidates.length) {
        if (opts.strictCompleteWord && completedCount !== candidates.length) {
          settle('failed');
          return;
        }
        settle(playedAny ? 'played' : 'failed');
        return;
      }
      candidate = candidates[cursor];
      const current = candidate;
      let candidateDone = false;
      let candidateStarted = false;
      const isCurrentCandidate = () => !candidateDone && !settled && activeToken === opts.token;

      // Reassert before marking the element active so WebKit can cycle an idle session.
      if (!sharedAudioUnlocked) reassertPlaybackAudioSession();
      else configurePlaybackAudioSession('playback');
      applyPlaybackElementProps(el);
      detachHandlers();
      activeAudioEl = el;

      const advance = (completed: boolean) => {
        if (!isCurrentCandidate()) return;
        candidateDone = true;
        clearCandidate();
        if (!completed) pauseElement();
        // Only advance karaoke progress for clips that actually finished; a
        // failed chunk must not jump the highlight to its end (or to 100%).
        if (completed) {
          completedCount += 1;
          reportChar(current.endChar);
        } else if (opts.strictCompleteWord) {
          // A word with a missing first/middle/last syllable is never a success;
          // stop before/after any partial playback and let the caller fall back.
          settle('failed');
          return;
        }
        cursor += 1;
        loadCandidate();
      };

      const blockPlayback = (err: unknown): boolean => {
        if (!(err && typeof err === 'object' && 'name' in err && err.name === 'NotAllowedError')) {
          return false;
        }
        if (isCurrentCandidate()) {
          candidateDone = true;
          sharedAudioUnlocked = false;
          settle('blocked');
          pauseElement();
          opts.onError('not-allowed', 'Audio playback was blocked. Tap Play to allow sound.');
        }
        return true;
      };
      const playSource = (src: string, fallback?: ArrayBuffer | Blob) => {
        let sourceFailed = false;
        const isCurrentSource = () => !sourceFailed && isCurrentCandidate();
        const handleSourceError = async () => {
          if (!isCurrentSource()) return;
          // A failed load may both dispatch an error and reject the play promise.
          sourceFailed = true;
          if (!candidateStarted && fallback) {
            try {
              const buffer = fallback instanceof Blob ? await fallback.arrayBuffer() : fallback;
              if (isCurrentCandidate()) {
                playSource(`data:audio/mpeg;base64,${bytesToBase64(new Uint8Array(buffer))}`);
              }
              return;
            } catch {
              // Continue to the next candidate if the fallback cannot be prepared.
            }
          }
          advance(false);
        };

        stopWatchdog();
        detachHandlers();
        el.loop = false;
        el.src = src;
        el.load?.();
        applyPlaybackRate(el, opts.rate);
        el.onplaying = () => {
          if (!isCurrentSource()) return;
          stopWatchdog();
          sharedAudioUnlocked = true;
          applyPlaybackRate(el, opts.rate);
          if (!candidateStarted) {
            candidateStarted = true;
            candidateStart = performance.now();
            syncNavigatorMediaSession('playing', opts.title);
          }
          if (!sequenceStarted) {
            sequenceStarted = true;
            opts.onStart?.();
          }
          playedAny = true;
          reportChar(current.startChar);
          if (!isCurrentCandidate()) return;
          stopInterval();
          interval = setInterval(reportCurrentTime, 90);
        };
        el.onended = () => {
          if (isCurrentSource()) advance(true);
        };
        el.onerror = () => void handleSourceError();
        el.onpause = () => {
          // Replacing a source can queue a pause event for the previous clip.
          if (!candidateStarted || !isCurrentSource() || el.ended) return;
          candidateDone = true;
          opts.onError('interrupted', 'Audio playback was paused by the system.');
          settle('cancelled');
        };
        watchdog = setTimeout(() => advance(false), IOS_MEDIA_LOAD_TIMEOUT_MS);

        const handlePlayFailure = (err: unknown) => {
          if (isCurrentSource() && !blockPlayback(err)) void handleSourceError();
        };
        try {
          el.play()?.catch(handlePlayFailure);
        } catch (err) {
          handlePlayFailure(err);
        }
      };

      if (
        current.kind !== 'tts' ||
        typeof fetch !== 'function' ||
        typeof Blob === 'undefined' ||
        typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function'
      ) {
        playSource(current.src);
        return;
      }

      const cachedBlob = ttsBlobUrlCache.get(current.src);
      if (cachedBlob) {
        ttsBlobUrlCache.delete(current.src);
        ttsBlobUrlCache.set(current.src, cachedBlob);
        const fallback = cachedBlob.blob.size <= MAX_TTS_DATA_URL_BYTES ? cachedBlob.blob : undefined;
        playSource(cachedBlob.url, fallback);
        return;
      }

      let primePromise: Promise<void> | undefined;
      if (!sharedAudioUnlocked) {
        // Start the shared element while the initiating gesture is still active.
        el.loop = true;
        el.src = createSilentWavDataUri();
        try {
          primePromise = Promise.resolve(el.play()).then(
            () => {
              if (isCurrentCandidate()) sharedAudioUnlocked = true;
            },
            (err) => {
              blockPlayback(err);
            }
          );
        } catch (err) {
          if (blockPlayback(err)) return;
        }
      }

      const fetchTts = async () => {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        activeFetchController = controller;
        watchdog = setTimeout(() => advance(false), IOS_MEDIA_LOAD_TIMEOUT_MS);
        let response: Response | undefined;
        let buffer: ArrayBuffer | undefined;
        let useDirectSource = false;
        try {
          response = await fetch(current.src, { method: 'GET', signal: controller?.signal });
          if (!isCurrentCandidate()) return;
          useDirectSource = typeof response?.arrayBuffer !== 'function';
          const contentType = response?.headers?.get?.('content-type');
          if (!useDirectSource && response.ok && (!contentType || /^audio\//i.test(contentType))) {
            buffer = await response.arrayBuffer();
          }
        } catch {
          // Fetch and body errors follow the normal candidate fallback.
        }

        await primePromise;
        if (!isCurrentCandidate()) return;
        if (useDirectSource) {
          activeFetchController = null;
          playSource(current.src);
          return;
        }
        if (!buffer || buffer.byteLength <= 128) {
          advance(false);
          return;
        }

        activeFetchController = null;
        let entry: TtsBlob;
        try {
          const blob = new Blob([buffer], { type: 'audio/mpeg' });
          entry = { url: URL.createObjectURL(blob), blob };
        } catch {
          advance(false);
          return;
        }
        if (response?.headers?.get?.('x-tts-cacheable') === '0') {
          ephemeralBlob = entry;
        } else {
          ttsBlobUrlCache.set(current.src, entry);
          if (ttsBlobUrlCache.size > MAX_TTS_BLOB_CACHE) {
            const oldest = ttsBlobUrlCache.entries().next().value;
            if (oldest) {
              const [url, evictedBlob] = oldest;
              ttsBlobUrlCache.delete(url);
              URL.revokeObjectURL(evictedBlob.url);
            }
          }
        }
        playSource(entry.url, buffer.byteLength <= MAX_TTS_DATA_URL_BYTES ? buffer : undefined);
      };
      void fetchTts();
    };

    activeOnError = opts.onError;
    activeCleanup = () => {
      // stopAllAudioInternal() advances activeToken before running cleanup, so
      // settle() leaves activeAudioEl set for it to pause right afterwards.
      settle('cancelled');
    };
    loadCandidate();
  });
}

export async function playMandarinAudio(options: PlayMandarinAudioOptions): Promise<void> {
  const {
    text,
    audioKey,
    expectedPinyin,
    tones: _tones,
    lexemeId: _lexemeId,
    preferNeural: preferNeuralOption,
    strictCompleteWord = false,
    voice = 'female',
    rate = 1.0,
    silentOnAutoplayBlock = false,
    onAutoplayBlocked,
    onProgress,
    onStart,
    onError,
  } = options;
  const preferNeural =
    isAppleWebKit() || preferNeuralOption === true || strictCompleteWord === true;
  ensureAudioLifecycleListeners();
  unlockMobileAudio();
  const didCancelSpeech = stopAllAudioInternal();
  const token = activeToken;

  const handleError = (code: AudioErrorCode, message: string) => {
    if (code === 'not-allowed' || code === 'timeout') {
      onAutoplayBlocked?.(code);
      if (silentOnAutoplayBlock) return;
    }
    onError?.(code, message);
    if (code !== 'interrupted') emitAudioError(code, message);
  };

  const reportFraction = (fraction: number) => {
    if (!onProgress || activeToken !== token) return;
    const clamped = Math.max(0, Math.min(1, fraction));
    const charIndex = Math.min(text.length, Math.floor(clamped * text.length));
    onProgress({ charIndex, fraction: clamped, timingSource: 'estimate' });
  };

  const character = canUseBundledCharacterClip(text, {
    lessonCharacter: options.lessonCharacter,
    expectedPinyin,
  });
  const preferBundledClip = character && voice === 'female';
  const clipKey = preferBundledClip ? String(text.codePointAt(0)) : audioKey;
  if (clipKey && typeof window !== 'undefined') {
    const baseUrl = preferBundledClip ? '/mandarin' : resolveAudioBaseUrl();
    const src = preferBundledClip ? `/mandarin/${clipKey}.mp3` : audioClipUrl(voice, clipKey, baseUrl);
    if (
      (preferBundledClip || shouldAttemptClipForBase(
        clipKey,
        baseUrl,
        hasExplicitAudioBase(),
        localAudioAvailable,
        unavailableAudioBases.has(baseUrl)
      )) &&
      shouldAttemptRemoteClip(src)
    ) {
      let timingManifest: KaraokeTimingManifest | null = null;
      if (!preferBundledClip) void loadTimingManifest(voice, clipKey, baseUrl).then((m) => {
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
        if (!sharedAudioUnlocked) reassertPlaybackAudioSession();
        else configurePlaybackAudioSession('playback');
        applyPlaybackElementProps(el);
        el.src = src;
        el.load?.();
        applyPlaybackRate(el, rate);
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
            syncNavigatorMediaSession('none');
          }
          resolve(ok);
        };

        activeCleanup = () => {
          stopFallback();
          finish(false, false);
        };

        el.onplaying = () => {
          if (done || activeToken !== token) return;
          sharedAudioUnlocked = true;
          applyPlaybackRate(el, rate);
          baseFailureCounts.set(baseUrl, 0);
          syncNavigatorMediaSession('playing', text);
          onStart?.();
          if (done || activeToken !== token) return;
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
          if (done || activeToken !== token) return;
          const name = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
          const isAbort = name === 'AbortError';
          const isNotAllowed = name === 'NotAllowedError';
          if (isNotAllowed) {
            blockedByAutoplay = true;
            sharedAudioUnlocked = false;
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
  if (preferNeural || (character && voice === 'male')) {
    // iOS/iPadOS Safari runs speechSynthesis on a separate audio session that
    // the hardware Ring/Silent switch mutes regardless of navigator.audioSession.
    // Strict review playback also prefers real neural MP3s over local voices.
    // Order: /api/tts (online) -> complete bundled character clips -> Web Speech.
    const reportCharProgress = onProgress
      ? (charPosition: number) => {
          if (activeToken !== token) return;
          const clamped = Math.max(0, Math.min(text.length, charPosition));
          onProgress({
            charIndex: Math.floor(clamped),
            fraction: text.length > 0 ? Math.min(1, clamped / text.length) : 1,
            timingSource: 'estimate',
          });
        }
      : undefined;
    const sequenceOptions = {
      rate,
      token,
      title: text,
      strictCompleteWord,
      onStart,
      onCharProgress: reportCharProgress,
      onError: handleError,
    };
    const ttsOutcome = await playIosAudioSequence(
      buildIosTtsCandidates(text, voice, expectedPinyin),
      sequenceOptions
    );
    if (ttsOutcome === 'blocked' || ttsOutcome === 'cancelled') return;
    if (ttsOutcome === 'played') return;
    if (activeToken !== token) return;
    // Never accept a partial word: offline clips must cover every Hanzi, and
    // if any single character clip fails the strict sequence reports failure.
    const characterCandidates = buildIosCharacterCandidates(text, {
      expectedPinyin,
      requireCompleteCoverage: strictCompleteWord,
    });
    if (characterCandidates.length > 0) {
      const characterOutcome = await playIosAudioSequence(
        characterCandidates,
        sequenceOptions
      );
      if (characterOutcome !== 'failed') return;
      if (activeToken !== token) return;
    }
  }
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
  start: () => Promise<boolean>;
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
  let onPageHide: (() => void) | null = null;
  let generation = 0;
  let currentOwnerId: number | null = null;
  let trackEndCleanups: Array<() => void> = [];
  let pendingStopResolve:
    | ((value: { url: string; blob: Blob; mimeType: string } | null) => void)
    | null = null;

  const detachVisibilityListener = () => {
    if (onVisibilityChange && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    onVisibilityChange = null;
    if (onPageHide && typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide);
    }
    onPageHide = null;
  };

  const detachTrackListeners = () => {
    for (const cleanup of trackEndCleanups) cleanup();
    trackEndCleanups = [];
  };

  const releaseCurrentOwner = () => {
    if (currentOwnerId === null) return;
    const id = currentOwnerId;
    currentOwnerId = null;
    releaseRecorderOwner(id);
  };

  const settlePendingStop = (
    value: { url: string; blob: Blob; mimeType: string } | null
  ) => {
    if (!pendingStopResolve) return;
    const resolve = pendingStopResolve;
    pendingStopResolve = null;
    resolve(value);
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
    // Resolve any pending stop() promise BEFORE nulling mr.onstop so callers never hang.
    settlePendingStop(null);
    if (recorder) {
      recorder.onstop = null;
      recorder.ondataavailable = null;
      recorder.onerror = null;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // ignore recorder already stopped
      }
      recorder = null;
    }
    releaseStream();
    releaseCurrentOwner();
  };

  return {
    isSupported,
    async start() {
      if (!isSupported) {
        throw new Error('Microphone recording is not supported in this browser.');
      }
      // Clean up any previous recorder/stream before requesting a new one.
      cancel();
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        onInterrupt?.('Recording stopped because the app moved to the background.');
        return false;
      }
      const myGeneration = generation;
      // Stop any active silent-WAV keepalive before switching the session to capture.
      stopKeepalive();
      // Acquire audio-session ownership BEFORE getUserMedia so concurrent playback
      // cannot overwrite 'play-and-record' while permission or capture is active.
      const ownerId = acquireRecorderOwner();
      currentOwnerId = ownerId;
      // Install backgrounding listeners BEFORE awaiting getUserMedia so hiding
      // while the permission prompt is pending immediately cancels ownership.
      const handleBackgroundInterrupt = () => {
        if (myGeneration !== generation) return;
        cancel();
        onInterrupt?.('Recording stopped because the app moved to the background.');
      };
      if (typeof document !== 'undefined') {
        onVisibilityChange = () => {
          if (document.visibilityState === 'hidden') handleBackgroundInterrupt();
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        onPageHide = handleBackgroundInterrupt;
        window.addEventListener('pagehide', onPageHide);
      }
      try {
        const acquiredStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (myGeneration !== generation) {
          releaseStream(acquiredStream);
          releaseRecorderOwner(ownerId);
          return false;
        }
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          releaseStream(acquiredStream);
          cancel();
          onInterrupt?.('Recording stopped because the app moved to the background.');
          return false;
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
        mr.onerror = () => {
          if (myGeneration !== generation) return;
          cancel();
          onInterrupt?.('Recording stopped due to a recorder error.');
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
        mr.start();
        return true;
      } catch (err) {
        if (myGeneration === generation) cancel();
        else releaseRecorderOwner(ownerId);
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
        pendingStopResolve = resolve;
        mr.onstop = () => {
          detachVisibilityListener();
          detachTrackListeners();
          const mimeType = mr.mimeType || preferredMime || 'audio/mp4';
          preferredMime = undefined;
          const blob = new Blob(chunks, { type: mimeType });
          releaseStream(activeStream);
          if (recorder === mr) recorder = null;
          chunks = [];
          releaseCurrentOwner();
          settlePendingStop({ url: URL.createObjectURL(blob), blob, mimeType });
        };
        try {
          mr.stop();
        } catch {
          cancel();
          settlePendingStop(null);
        }
      });
    },
  };
}
