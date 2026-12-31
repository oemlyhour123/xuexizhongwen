import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import {
  __resetAudioStateForTests,
  AUDIO_ERROR_EVENT,
  BUNDLED_POLYPHONE_CHARS,
  buildIosCharacterCandidates,
  buildIosTtsCandidates,
  buildTtsAudioUrl,
  canUseBundledCharacterClip,
  configurePlaybackAudioSession,
  createShadowingRecorder,
  createSilentWavDataUri,
  initMobileAudioLifecycle,
  IOS_TTS_MAX_CHARS,
  playMandarinAudio,
  preparePlaybackAudioElement,
  splitTextForTts,
  stopAllAudio,
  TTS_CACHE_VERSION,
  TTS_API_PATH,
  unlockMobileAudio,
} from '../src/lib/audio.ts';
import ttsHandler, {
  escapeSsmlText,
  parseByteRange,
  parseTtsQuery,
  TTS_API_VERSION,
  TTS_MAX_TEXT_LENGTH,
  TTS_VOICES,
} from '../api/tts.mjs';
import {
  createRecallAutoplayController,
  isEligibleRecallRetryEvent,
  isLessonStudioRecallActive,
  isQuizStrokeRecallEligible,
  isReviewStrokeRecallActive,
  shouldAutoplayHanziLabRecall,
} from '../src/lib/recallAutoplay.ts';
import { BOOK5_POLYPHONES } from '../src/data/book5Reviews.ts';
import { ALL_LESSONS, LEXEME_MAP, PREREQS_CATALOG } from '../src/data/curriculum.ts';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

function createEventTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn, _opts) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const set = listeners.get(event.type);
      if (!set) return true;
      for (const fn of Array.from(set)) fn(event);
      return true;
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function withMockBrowser(setup, fn) {
  const originals = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: globalThis.navigator,
    Audio: globalThis.Audio,
    Node: globalThis.Node,
    MediaMetadata: globalThis.MediaMetadata,
    SpeechSynthesisUtterance: globalThis.SpeechSynthesisUtterance,
    MediaRecorder: globalThis.MediaRecorder,
    CustomEvent: globalThis.CustomEvent,
    URL: globalThis.URL,
    fetch: globalThis.fetch,
    Blob: globalThis.Blob,
    performance: globalThis.performance,
  };

  const windowTarget = createEventTarget();
  const documentTarget = createEventTarget();
  documentTarget.visibilityState = 'visible';

  const audioInstances = [];
  const speechCalls = [];
  const speechCancelCalls = [];
  const audioContexts = [];
  const dispatchedAudioErrors = [];
  const createdBlobUrls = [];
  const revokedBlobUrls = [];

  class MockNode {}
  if (setup.mountAudio) {
    documentTarget.body = {
      children: new Set(),
      appendChild(el) {
        this.children.add(el);
        el.isConnected = true;
      },
    };
  }

  class MockAudio extends MockNode {
    constructor(src = '') {
      super();
      this.src = src;
      this.preload = '';
      this.muted = true;
      this.volume = 0;
      this.loop = false;
      this.currentTime = 0;
      this.duration = 1;
      this.paused = true;
      this.ended = false;
      this.playbackRate = 1;
      this.preservesPitch = true;
      this.attrs = {};
      this.style = {};
      this.isConnected = false;
      this.loadedSources = [];
      this.playCalls = 0;
      this.pauseCalls = 0;
      this.onplaying = null;
      this.ontimeupdate = null;
      this.onended = null;
      this.onerror = null;
      this.onpause = null;
      audioInstances.push(this);
    }
    setAttribute(k, v) {
      this.attrs[k] = v;
    }
    getAttribute(k) {
      return this.attrs[k];
    }
    load() {
      this.loadedSources.push(this.src);
    }
    remove() {
      documentTarget.body?.children.delete(this);
      this.isConnected = false;
    }
    play() {
      this.playCalls += 1;
      this.paused = false;
      this.ended = false;
      return setup.onAudioPlay ? setup.onAudioPlay(this) : Promise.resolve();
    }
    pause() {
      this.pauseCalls += 1;
      this.paused = true;
    }
  }

  class MockUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.rate = 1;
      this.pitch = 1;
      this.volume = 0;
      this.voice = null;
      this.onstart = null;
      this.onboundary = null;
      this.onend = null;
      this.onerror = null;
    }
  }

  class MockAudioContext {
    constructor() {
      this.state = setup.initialAudioCtxState ?? 'suspended';
      this.resumeCalls = 0;
      this.closed = false;
      this.destination = {};
      audioContexts.push(this);
    }
    resume() {
      this.resumeCalls += 1;
      if (setup.onAudioCtxResume) return setup.onAudioCtxResume(this);
      this.state = 'running';
      return Promise.resolve();
    }
    createBuffer() {
      return {};
    }
    createBufferSource() {
      return {
        buffer: null,
        connect() {},
        start() {},
      };
    }
    close() {
      this.closed = true;
      this.state = 'closed';
      return Promise.resolve();
    }
  }

  const synthTarget = createEventTarget();
  synthTarget.speaking = false;
  synthTarget.pending = false;
  synthTarget.paused = false;
  synthTarget.getVoices = () =>
    setup.voices ?? [{ name: 'Ting-Ting', lang: 'zh-CN', localService: true }];
  synthTarget.resume = () => {
    synthTarget.paused = false;
  };
  synthTarget.cancel = () => {
    speechCancelCalls.push(Date.now());
    synthTarget.speaking = false;
    synthTarget.pending = false;
  };
  synthTarget.speak = (utt) => {
    speechCalls.push(utt);
    synthTarget.speaking = true;
    if (setup.onSpeak) setup.onSpeak(utt, synthTarget);
  };

  const mockWindow = Object.assign(windowTarget, {
    AudioContext: setup.disableAudioContext ? undefined : MockAudioContext,
    speechSynthesis: setup.disableSpeech ? undefined : synthTarget,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });
  mockWindow.addEventListener(AUDIO_ERROR_EVENT, (ev) => dispatchedAudioErrors.push(ev.detail));

  const mockNav = {
    userAgent:
      setup.userAgent ??
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    maxTouchPoints: setup.maxTouchPoints ?? 5,
    audioSession: setup.audioSession,
    mediaSession: setup.mediaSession,
    mediaDevices: setup.mediaDevices,
  };

  globalThis.window = mockWindow;
  globalThis.document = documentTarget;
  Object.defineProperty(globalThis, 'navigator', {
    value: mockNav,
    configurable: true,
    writable: true,
  });
  globalThis.Audio = MockAudio;
  if (setup.mountAudio) globalThis.Node = MockNode;
  if (setup.MediaMetadata) globalThis.MediaMetadata = setup.MediaMetadata;
  globalThis.SpeechSynthesisUtterance = MockUtterance;
  if (setup.MediaRecorder !== undefined) {
    globalThis.MediaRecorder = setup.MediaRecorder;
  }
  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.fetch =
    setup.fetch ??
    (async () => ({
      ok: false,
      headers: { get: () => '' },
      json: async () => null,
    }));

  if (setup.objectUrl) {
    globalThis.URL = class extends originals.URL {
      static createObjectURL(blob) {
        const url = `blob:mock-${createdBlobUrls.length + 1}`;
        createdBlobUrls.push({ url, blob });
        return url;
      }
      static revokeObjectURL(url) {
        revokedBlobUrls.push(url);
      }
    };
  }

  __resetAudioStateForTests();

  const ctx = {
    window: mockWindow,
    document: documentTarget,
    navigator: mockNav,
    audioInstances,
    audioContexts,
    speechCalls,
    speechCancelCalls,
    dispatchedAudioErrors,
    createdBlobUrls,
    revokedBlobUrls,
    synth: synthTarget,
  };

  const restore = () => {
    __resetAudioStateForTests();
    globalThis.window = originals.window;
    globalThis.document = originals.document;
    Object.defineProperty(globalThis, 'navigator', {
      value: originals.navigator,
      configurable: true,
      writable: true,
    });
    globalThis.Audio = originals.Audio;
    globalThis.Node = originals.Node;
    globalThis.MediaMetadata = originals.MediaMetadata;
    globalThis.SpeechSynthesisUtterance = originals.SpeechSynthesisUtterance;
    globalThis.MediaRecorder = originals.MediaRecorder;
    globalThis.CustomEvent = originals.CustomEvent;
    globalThis.URL = originals.URL;
    globalThis.fetch = originals.fetch;
    globalThis.Blob = originals.Blob;
    globalThis.performance = originals.performance;
  };

  try {
    const out = fn(ctx);
    if (out && typeof out.then === 'function') {
      return out.finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

function createFakeStream() {
  const listeners = new Map();
  const track = {
    stopped: false,
    stop() {
      this.stopped = true;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type) {
      for (const fn of Array.from(listeners.get(type) ?? [])) fn();
    },
  };
  return {
    track,
    getTracks: () => [track],
  };
}

// ---------------------------------------------------------------- Audio Session API

test('Audio Session API: supported, absent, and throwing setter', () => {
  // Supported
  const session = { type: 'auto' };
  withMockBrowser({ audioSession: session }, () => {
    assert.equal(configurePlaybackAudioSession('playback'), true);
    assert.equal(session.type, 'playback');
    assert.equal(configurePlaybackAudioSession('play-and-record'), true);
    assert.equal(session.type, 'play-and-record');
  });

  // Absent
  withMockBrowser({ audioSession: undefined }, () => {
    assert.equal(configurePlaybackAudioSession('playback'), false);
    assert.equal(configurePlaybackAudioSession('play-and-record'), false);
  });

  // Throwing setter
  const throwingSession = {};
  Object.defineProperty(throwingSession, 'type', {
    get: () => 'auto',
    set() {
      throw new Error('readonly');
    },
  });
  withMockBrowser({ audioSession: throwingSession }, () => {
    assert.equal(configurePlaybackAudioSession('playback'), false);
  });
});

test('Shadowing recorder owns audioSession across pending/active capture and releases exactly once', async () => {
  const session = { type: 'playback' };
  let resolveGUM;
  const stream = createFakeStream();
  let lastRecorder = null;

  class FakeMediaRecorder {
    static isTypeSupported(mime) {
      return mime === 'audio/mp4';
    }
    constructor() {
      this.state = 'inactive';
      this.mimeType = 'audio/mp4';
      this.ondataavailable = null;
      this.onstop = null;
      this.onerror = null;
      lastRecorder = this;
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      if (this.onstop) this.onstop();
    }
  }

  await withMockBrowser(
    {
      audioSession: session,
      objectUrl: true,
      MediaRecorder: FakeMediaRecorder,
      mediaDevices: {
        getUserMedia: () =>
          new Promise((resolve) => {
            resolveGUM = resolve;
          }),
      },
    },
    async ({ window, document }) => {
      initMobileAudioLifecycle();
      const dispatchForegroundEvents = () => {
        document.dispatchEvent({ type: 'visibilitychange' });
        window.dispatchEvent({ type: 'focus' });
        window.dispatchEvent({ type: 'pageshow' });
      };
      const rec = createShadowingRecorder();
      const startPromise = rec.start();
      // Pending getUserMedia already holds ownership in 'play-and-record'.
      assert.equal(session.type, 'play-and-record');
      assert.equal(configurePlaybackAudioSession('playback'), false);
      dispatchForegroundEvents();
      assert.equal(session.type, 'play-and-record');

      resolveGUM(stream);
      await startPromise;
      assert.equal(session.type, 'play-and-record');
      assert.equal(configurePlaybackAudioSession('playback'), false);
      dispatchForegroundEvents();
      assert.equal(session.type, 'play-and-record');

      // Normal stop restores 'playback'.
      const result = await rec.stop();
      assert.ok(result && result.mimeType === 'audio/mp4');
      assert.equal(session.type, 'playback');
      assert.equal(stream.track.stopped, true);
      assert.ok(lastRecorder);
    }
  );
});

test('Shadowing recorder restores playback on denial, ctor failure, track ended, background, and stale generation', async () => {
  // 1. getUserMedia denial
  let session = { type: 'playback' };
  class DummyMR {
    static isTypeSupported() {
      return false;
    }
    start() {}
    stop() {}
  }
  await withMockBrowser(
    {
      audioSession: session,
      MediaRecorder: DummyMR,
      mediaDevices: { getUserMedia: async () => { throw new Error('Permission denied'); } },
    },
    async () => {
      const rec = createShadowingRecorder();
      await assert.rejects(() => rec.start(), /Permission denied/);
      assert.equal(session.type, 'playback');
    }
  );

  // 2. MediaRecorder constructor failure
  session = { type: 'playback' };
  const stream2 = createFakeStream();
  class ThrowingMR {
    static isTypeSupported() {
      return false;
    }
    constructor() {
      throw new Error('Unsupported codec');
    }
  }
  await withMockBrowser(
    {
      audioSession: session,
      MediaRecorder: ThrowingMR,
      mediaDevices: { getUserMedia: async () => stream2 },
    },
    async () => {
      const rec = createShadowingRecorder();
      await assert.rejects(() => rec.start(), /Unsupported codec/);
      assert.equal(session.type, 'playback');
      assert.equal(stream2.track.stopped, true);
    }
  );

  // 3. Track ended & backgrounding
  session = { type: 'playback' };
  const stream3 = createFakeStream();
  const interrupts = [];
  class ActiveMR {
    static isTypeSupported() {
      return false;
    }
    constructor() {
      this.state = 'inactive';
      this.mimeType = 'audio/mp4';
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
    }
  }
  await withMockBrowser(
    {
      audioSession: session,
      MediaRecorder: ActiveMR,
      mediaDevices: { getUserMedia: async () => stream3 },
    },
    async (ctx) => {
      const rec = createShadowingRecorder((reason) => interrupts.push(reason));
      await rec.start();
      assert.equal(session.type, 'play-and-record');
      stream3.track.emit('ended');
      assert.equal(session.type, 'playback');
      assert.equal(interrupts.length, 1);

      const stream4 = createFakeStream();
      ctx.navigator.mediaDevices = { getUserMedia: async () => stream4 };
      await rec.start();
      assert.equal(session.type, 'play-and-record');
      ctx.document.visibilityState = 'hidden';
      ctx.document.dispatchEvent({ type: 'visibilitychange' });
      assert.equal(session.type, 'playback');
      assert.equal(interrupts.length, 2);
    }
  );

  // 4. Stale generation acquisition releases tracks & does not hijack second recorder
  session = { type: 'playback' };
  const staleStream = createFakeStream();
  const freshStream = createFakeStream();
  let callIdx = 0;
  let resolveStale;
  await withMockBrowser(
    {
      audioSession: session,
      MediaRecorder: ActiveMR,
      mediaDevices: {
        getUserMedia: () => {
          callIdx += 1;
          if (callIdx === 1) {
            return new Promise((r) => {
              resolveStale = r;
            });
          }
          return Promise.resolve(freshStream);
        },
      },
    },
    async () => {
      const rec1 = createShadowingRecorder();
      const rec2 = createShadowingRecorder();
      const p1 = rec1.start();
      assert.equal(session.type, 'play-and-record');
      rec1.cancel();
      assert.equal(session.type, 'playback');

      await rec2.start();
      assert.equal(session.type, 'play-and-record');

      // Stale gUM resolves now — must stop stale track AND leave rec2's session intact!
      resolveStale(staleStream);
      await p1;
      assert.equal(staleStream.track.stopped, true);
      assert.equal(session.type, 'play-and-record');

      rec2.cancel();
      assert.equal(session.type, 'playback');
    }
  );
});

test('Shadowing recorder cancel() settles a pending stop() promise with null', async () => {
  const stream = createFakeStream();
  class AsyncStopMR {
    static isTypeSupported() {
      return false;
    }
    constructor() {
      this.state = 'inactive';
      this.mimeType = 'audio/mp4';
      this.onstop = null;
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      // Intentionally do NOT invoke onstop synchronously; simulate stalled stop.
      this.state = 'inactive';
    }
  }
  await withMockBrowser(
    {
      audioSession: { type: 'playback' },
      MediaRecorder: AsyncStopMR,
      mediaDevices: { getUserMedia: async () => stream },
    },
    async () => {
      const rec = createShadowingRecorder();
      await rec.start();
      const stopPromise = rec.stop();
      rec.cancel();
      const res = await stopPromise;
      assert.equal(res, null);
    }
  );
});

// ---------------------------------------------------------------- Silent WAV & Unlock

test('createSilentWavDataUri returns valid cached 0.5s mono 16-bit 8kHz zero-PCM WAV', () => {
  const uri1 = createSilentWavDataUri();
  const uri2 = createSilentWavDataUri();
  assert.equal(uri1, uri2);
  assert.ok(uri1.startsWith('data:audio/wav;base64,'));
  const bytes = Buffer.from(uri1.slice('data:audio/wav;base64,'.length), 'base64');
  assert.equal(bytes.length, 44 + 8000);
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.readUInt32LE(4), 36 + 8000);
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  assert.equal(bytes.toString('ascii', 12, 16), 'fmt ');
  assert.equal(bytes.readUInt32LE(16), 16); // PCM
  assert.equal(bytes.readUInt16LE(20), 1); // AudioFormat = 1
  assert.equal(bytes.readUInt16LE(22), 1); // Mono
  assert.equal(bytes.readUInt32LE(24), 8000); // Sample rate
  assert.equal(bytes.readUInt16LE(32), 2); // Block align
  assert.equal(bytes.readUInt16LE(34), 16); // Bits per sample
  assert.equal(bytes.toString('ascii', 36, 40), 'data');
  assert.equal(bytes.readUInt32LE(40), 8000); // Subchunk2Size
  for (let i = 44; i < bytes.length; i += 1) {
    assert.equal(bytes[i], 0, `PCM byte ${i} must be zero`);
  }
});

test('preparePlaybackAudioElement unmutes, sets playsinline, and configures playback session', () => {
  const session = { type: 'auto' };
  withMockBrowser({ audioSession: session }, () => {
    const el = new globalThis.Audio();
    el.muted = true;
    el.volume = 0.2;
    preparePlaybackAudioElement(el);
    assert.equal(el.muted, false);
    assert.equal(el.volume, 1);
    assert.equal(el.getAttribute('playsinline'), 'true');
    assert.equal(el.getAttribute('webkit-playsinline'), 'true');
    assert.equal(session.type, 'playback');
  });
});

test('unlockMobileAudio reuses AudioContext, retries after rejected unlock, and isolates keepalive element', async () => {
  let attempt = 0;
  await withMockBrowser(
    {
      onAudioCtxResume: (audioCtx) => {
        attempt += 1;
        if (attempt === 1) return Promise.reject(new Error('NotAllowedError'));
        audioCtx.state = 'running';
        return Promise.resolve();
      },
      onAudioPlay: () => {
        if (attempt === 1) return Promise.reject(new Error('NotAllowedError'));
        return Promise.resolve();
      },
    },
    async (ctx) => {
      initMobileAudioLifecycle();
      assert.equal(ctx.window.listenerCount('pointerdown') > 0, true);

      // First gesture fails -> listeners stay attached, unlock retries cleanly.
      ctx.window.dispatchEvent({ type: 'pointerdown', timeStamp: 100 });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(ctx.audioContexts.length, 1);
      assert.equal(ctx.window.listenerCount('pointerdown') > 0, true);

      // Second gesture succeeds on the SAME AudioContext and removes listeners.
      ctx.window.dispatchEvent({ type: 'touchend', timeStamp: 500 });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(ctx.audioContexts.length, 1, 'must reuse single AudioContext');
      assert.equal(ctx.audioContexts[0].resumeCalls, 2);
      assert.equal(ctx.window.listenerCount('pointerdown'), 0);

      // Keepalive element is unmuted & loaded with silent WAV.
      assert.equal(ctx.audioInstances.length, 1);
      const keepalive = ctx.audioInstances[0];
      assert.equal(keepalive.muted, false);
      assert.equal(keepalive.volume, 1);
      assert.equal(keepalive.src, createSilentWavDataUri());
    }
  );
});

// ---------------------------------------------------------------- Web Speech Keepalive & onAutoplayBlocked

test('Web Speech keepalive starts on Apple WebKit, respects token ownership, and stops on end/background', async () => {
  await withMockBrowser(
    {
      disableAudioContext: true,
      // Fail iOS HTMLAudio media candidates fast so this test reaches the Web Speech fallback.
      onAudioPlay: (el) =>
        String(el.src).startsWith('data:')
          ? Promise.resolve()
          : Promise.reject(new Error('media unavailable')),
      onSpeak: () => {},
    },
    async (ctx) => {
      // Pre-unlock so unlock silent pulse doesn't race with our assertions.
      unlockMobileAudio();
      await new Promise((r) => setTimeout(r, 5));

      const p1 = playMandarinAudio({ text: '你好', voice: 'female' });
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(ctx.speechCalls.length, 1);
      const utt1 = ctx.speechCalls[0];
      assert.equal(utt1.volume, 1);
      const keepalive = ctx.audioInstances[0];
      assert.equal(keepalive.loop, true);
      assert.equal(keepalive.paused, false);

      // Start speech 2, replacing speech 1.
      const p2 = playMandarinAudio({ text: '超市', voice: 'female' });
      await new Promise((r) => setTimeout(r, 70));
      assert.equal(ctx.speechCalls.length, 2);
      const utt2 = ctx.speechCalls[1];
      assert.equal(keepalive.loop, true);
      assert.equal(keepalive.paused, false);

      // Late cleanup from utt1 MUST NOT stop utt2's keepalive.
      utt1.onend?.();
      assert.equal(keepalive.loop, true);
      assert.equal(keepalive.paused, false);

      // Natural end of utt2 stops keepalive.
      utt2.onend?.();
      await Promise.all([p1, p2]);
      assert.equal(keepalive.loop, false);
      assert.equal(keepalive.paused, true);
      assert.equal(keepalive.currentTime, 0);

      // Backgrounding stops an independently playing keepalive even when !hasActiveSpeech().
      keepalive.loop = true;
      keepalive.paused = false;
      ctx.document.visibilityState = 'hidden';
      ctx.document.dispatchEvent({ type: 'visibilitychange' });
      assert.equal(keepalive.loop, false);
      assert.equal(keepalive.paused, true);
    }
  );
});

test('Web Speech keepalive does NOT activate on desktop Chrome', async () => {
  await withMockBrowser(
    {
      disableAudioContext: true,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
      onAudioPlay: () => Promise.resolve(),
      onSpeak: (utt) => setTimeout(() => utt.onend?.(), 5),
    },
    async (ctx) => {
      unlockMobileAudio();
      await new Promise((r) => setTimeout(r, 5));
      const keepalive = ctx.audioInstances[0];
      const playCallsBefore = keepalive?.playCalls ?? 0;

      await playMandarinAudio({ text: '你好', voice: 'female' });
      assert.equal(ctx.speechCalls.length, 1);
      assert.equal(keepalive?.playCalls ?? 0, playCallsBefore);
      assert.equal(keepalive?.loop ?? false, false);
    }
  );
});

test('onAutoplayBlocked fires on not-allowed even with silentOnAutoplayBlock without emitting AUDIO_ERROR_EVENT', async () => {
  const blockedCodes = [];
  const errors = [];
  await withMockBrowser(
    {
      disableAudioContext: true,
      onAudioPlay: (el) => {
        if (String(el.src).startsWith('data:')) return Promise.resolve();
        return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
      },
      onSpeak: () => {
        throw new Error('iOS media path must not fall through to speechSynthesis after NotAllowedError');
      },
    },
    async (ctx) => {
      await playMandarinAudio({
        text: '超市',
        voice: 'female',
        silentOnAutoplayBlock: true,
        onAutoplayBlocked: (code) => blockedCodes.push(code),
        onError: (code, msg) => errors.push({ code, msg }),
      });
      assert.deepEqual(blockedCodes, ['not-allowed']);
      assert.equal(errors.length, 0);
      assert.equal(ctx.dispatchedAudioErrors.length, 0);
      assert.equal(ctx.speechCalls.length, 0);
    }
  );
});

test('stopAllAudio stops keepalive immediately on cancel', async () => {
  await withMockBrowser(
    {
      disableAudioContext: true,
      // Fail iOS media candidates so speechSynthesis (and its keepalive) starts.
      onAudioPlay: (el) =>
        String(el.src).startsWith('data:')
          ? Promise.resolve()
          : Promise.reject(new Error('media unavailable')),
      onSpeak: () => {},
    },
    async (ctx) => {
      unlockMobileAudio();
      await new Promise((r) => setTimeout(r, 5));
      const p = playMandarinAudio({ text: '写字', voice: 'female' });
      await new Promise((r) => setTimeout(r, 15));
      const keepalive = ctx.audioInstances[0];
      assert.equal(keepalive.loop, true);
      stopAllAudio();
      await p;
      assert.equal(keepalive.loop, false);
      assert.equal(keepalive.paused, true);
    }
  );
});

// ---------------------------------------------------------------- Bundled polyphone eligibility

test('canUseBundledCharacterClip allows unambiguous lesson Hanzi and rejects unverified polyphones', () => {
  assert.equal(canUseBundledCharacterClip('超', { lessonCharacter: true }), true);
  assert.equal(canUseBundledCharacterClip('超', { lessonCharacter: true, expectedPinyin: 'chāo' }), true);
  assert.equal(canUseBundledCharacterClip('超', { lessonCharacter: false }), false);
  assert.equal(canUseBundledCharacterClip('超市', { lessonCharacter: true }), false);
  assert.equal(canUseBundledCharacterClip('A', { lessonCharacter: true }), false);

  // Unverified polyphones rejected even with expectedPinyin until audited.
  assert.equal(canUseBundledCharacterClip('行', { lessonCharacter: true }), false);
  assert.equal(canUseBundledCharacterClip('行', { lessonCharacter: true, expectedPinyin: 'háng' }), false);
  assert.equal(canUseBundledCharacterClip('行', { lessonCharacter: true, expectedPinyin: 'xíng' }), false);

  // Every BOOK5_POLYPHONES character is guarded.
  for (const poly of BOOK5_POLYPHONES) {
    assert.ok(BUNDLED_POLYPHONE_CHARS.has(poly.char), `Missing polyphone guard for ${poly.char}`);
    assert.equal(
      canUseBundledCharacterClip(poly.char, { lessonCharacter: true }),
      false,
      `Unverified polyphone ${poly.char} must not use single bundled clip`
    );
  }
});

// ---------------------------------------------------------------- recallAutoplay controller

test('createRecallAutoplayController is StrictMode-safe and deduplicates per occurrence key', () => {
  const timers = [];
  const plays = [];
  const ctrl = createRecallAutoplayController({
    scheduleTimeout: (fn) => {
      const id = timers.length + 1;
      timers.push({ id, fn, cancelled: false });
      return id;
    },
    cancelTimeout: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cancelled = true;
    },
  });

  // StrictMode mount 1 -> cleanup -> mount 2
  const first = ctrl.schedule({
    key: 'card-1::occ-1',
    isEligible: () => true,
    play: () => plays.push('card-1::occ-1'),
  });
  first.cancel();
  assert.equal(ctrl.getLastAttemptedKey(), null, 'cancelled mount must NOT consume key');

  ctrl.schedule({
    key: 'card-1::occ-1',
    isEligible: () => true,
    play: () => plays.push('card-1::occ-1'),
  });
  for (const t of timers) if (!t.cancelled) t.fn();
  assert.deepEqual(plays, ['card-1::occ-1']);

  // Duplicate schedule (e.g. layout resize) does not replay.
  ctrl.schedule({
    key: 'card-1::occ-1',
    isEligible: () => true,
    play: () => plays.push('duplicate'),
  });
  for (const t of timers) if (!t.cancelled) t.fn();
  assert.equal(plays.length, 1);

  // Requeue / new occurrence replays once.
  ctrl.schedule({
    key: 'card-1::occ-2',
    isEligible: () => true,
    play: () => plays.push('card-1::occ-2'),
  });
  for (const t of timers) if (!t.cancelled) t.fn();
  assert.deepEqual(plays, ['card-1::occ-1', 'card-1::occ-2']);
});

test('createRecallAutoplayController arms single retry only on not-allowed, never timeout, and respects cancelPending', () => {
  const timers = [];
  const flush = () => {
    for (const t of timers) {
      if (!t.cancelled && !t.ran) {
        t.ran = true;
        t.fn();
      }
    }
  };
  const armedHistory = [];
  const ctrl = createRecallAutoplayController({
    scheduleTimeout: (fn) => {
      const id = timers.length + 1;
      timers.push({ id, fn, cancelled: false, ran: false });
      return id;
    },
    cancelTimeout: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cancelled = true;
    },
    onRetryArmedChange: (armed) => armedHistory.push(armed),
  });

  // not-allowed arms single retry.
  let eligible = true;
  let attempts = 0;
  ctrl.schedule({
    key: 'k1',
    isEligible: () => eligible,
    play: (onBlocked) => {
      attempts += 1;
      if (attempts === 1) onBlocked('not-allowed');
      else onBlocked('not-allowed');
    },
  });
  flush();
  assert.equal(ctrl.isRetryArmed(), true);
  assert.equal(ctrl.triggerGestureRetry(), true);
  assert.equal(attempts, 2);
  assert.equal(ctrl.isRetryArmed(), false, 'single retry must not re-arm');
  assert.equal(ctrl.triggerGestureRetry(), false);

  // timeout does NOT arm retry.
  ctrl.schedule({
    key: 'k2',
    isEligible: () => true,
    play: (onBlocked) => onBlocked('timeout'),
  });
  flush();
  assert.equal(ctrl.isRetryArmed(), false);

  // Manual replay / exit disarms retry.
  ctrl.schedule({
    key: 'k3',
    isEligible: () => true,
    play: (onBlocked) => onBlocked('not-allowed'),
  });
  flush();
  assert.equal(ctrl.isRetryArmed(), true);
  ctrl.cancelPending();
  assert.equal(ctrl.isRetryArmed(), false);

  // Eligibility re-check blocks retry if user revealed / entered exam before gesture.
  ctrl.schedule({
    key: 'k4',
    isEligible: () => eligible,
    play: (onBlocked) => onBlocked('not-allowed'),
  });
  flush();
  assert.equal(ctrl.isRetryArmed(), true);
  eligible = false;
  let retried = false;
  assert.equal(ctrl.triggerGestureRetry(), false);
  assert.equal(retried, false);
  assert.ok(armedHistory.includes(true) && armedHistory.at(-1) === false);
});

// ---------------------------------------------------------------- All 5 Stroke Recall surfaces

test('Surface eligibility helpers cover ReviewPage, HanziLabPage, LessonStudio, and QuizPage', () => {
  // ReviewPage
  assert.equal(
    isReviewStrokeRecallActive({
      hasCard: true,
      hasLexeme: true,
      revealed: false,
      hasHanzi: true,
      activeTrack: 'writing',
      skillStage: 'recognize',
      produceMode: 'pinyin',
    }),
    true
  );
  assert.equal(
    isReviewStrokeRecallActive({
      hasCard: true,
      hasLexeme: true,
      revealed: false,
      hasHanzi: true,
      activeTrack: 'recognition',
      skillStage: 'produce',
      produceMode: 'stroke',
    }),
    true
  );
  assert.equal(
    isReviewStrokeRecallActive({
      hasCard: true,
      hasLexeme: true,
      revealed: false,
      hasHanzi: true,
      activeTrack: 'recognition',
      skillStage: 'produce',
      produceMode: 'pinyin',
    }),
    false
  );
  assert.equal(
    isReviewStrokeRecallActive({
      hasCard: true,
      hasLexeme: true,
      revealed: true,
      hasHanzi: true,
      activeTrack: 'writing',
    }),
    false
  );

  // HanziLabPage
  assert.equal(shouldAutoplayHanziLabRecall('recall', 'manual'), true);
  assert.equal(shouldAutoplayHanziLabRecall('recall', 'advance'), true);
  assert.equal(shouldAutoplayHanziLabRecall('recall', 'recalibrate'), false);
  assert.equal(shouldAutoplayHanziLabRecall('trace', 'manual'), false);
  assert.equal(shouldAutoplayHanziLabRecall('ghost', 'advance'), false);

  // LessonStudio
  assert.equal(isLessonStudioRecallActive(1, 'recall', true), true);
  assert.equal(isLessonStudioRecallActive(1, 'guided', true), false);
  assert.equal(isLessonStudioRecallActive(0, 'recall', true), false);
  assert.equal(isLessonStudioRecallActive(1, 'recall', false), false);

  // QuizPage — F-05 Exam Mode invariant strictly enforced
  assert.equal(
    isQuizStrokeRecallEligible({
      screen: 'quiz',
      sessionMode: 'study',
      examMode: false,
      question: { kind: 'stroke', audioText: '超市' },
      pinyinMode: 'type',
      isChecked: false,
      allowAudio: true,
    }),
    true
  );
  assert.equal(
    isQuizStrokeRecallEligible({
      screen: 'quiz',
      sessionMode: 'study',
      examMode: false,
      question: { kind: 'pinyin-to-hanzi', audioText: '超市' },
      pinyinMode: 'write',
      isChecked: false,
      allowAudio: true,
    }),
    true
  );
  assert.equal(
    isQuizStrokeRecallEligible({
      screen: 'quiz',
      sessionMode: 'study',
      examMode: false,
      question: { kind: 'pinyin-to-hanzi', audioText: '超市' },
      pinyinMode: 'type',
      isChecked: false,
      allowAudio: true,
    }),
    false
  );
  assert.equal(
    isQuizStrokeRecallEligible({
      screen: 'quiz',
      sessionMode: 'exam',
      examMode: true,
      question: { kind: 'stroke', audioText: '超市' },
      pinyinMode: 'write',
      isChecked: false,
      allowAudio: true,
    }),
    false
  );
  assert.equal(
    isQuizStrokeRecallEligible({
      screen: 'quiz',
      sessionMode: 'study',
      examMode: false,
      question: { kind: 'stroke', audioText: '超市' },
      pinyinMode: 'write',
      isChecked: true,
      allowAudio: true,
    }),
    false
  );
  assert.equal(
    isQuizStrokeRecallEligible({
      screen: 'quiz',
      sessionMode: 'study',
      examMode: false,
      question: { kind: 'stroke', audioText: '超市' },
      pinyinMode: 'write',
      isChecked: false,
      allowAudio: false,
    }),
    false
  );
});

test('All 5 recall surfaces wire useRecallAutoplay cleanly without contaminating Listening mode or StrokeQuizCanvas', () => {
  const main = read('src/main.tsx');
  assert.ok(main.includes('initMobileAudioLifecycle()'));

  const review = read('src/pages/ReviewPage.tsx');
  assert.ok(review.includes('isReviewStrokeRecallActive'));
  assert.ok(review.includes('useRecallAutoplay'));
  assert.ok(!read('src/components/StrokeQuizCanvas.tsx').includes('useRecallAutoplay'));

  const hanziLab = read('src/pages/HanziLabPage.tsx');
  assert.ok(hanziLab.includes('shouldAutoplayHanziLabRecall'));
  assert.ok(hanziLab.includes("'recalibrate'"));
  assert.ok(hanziLab.includes("'advance'"));

  const studio = read('src/components/LessonStudio.tsx');
  assert.ok(studio.includes('isLessonStudioRecallActive'));
  assert.ok(studio.includes('canUseBundledCharacterClip'));
  assert.ok(studio.includes('aria-label="Play character pronunciation"'));
  assert.ok(studio.includes('min-h-[44px]'));
  // Recall autoplay and playCharacterPrompt must never call play() / listen(true).
  const recallBlock = studio.slice(studio.indexOf('useRecallAutoplay'), studio.indexOf('function play('));
  assert.ok(!recallBlock.includes('listen(true)'));

  const quiz = read('src/pages/QuizPage.tsx');
  assert.ok(quiz.includes('isQuizStrokeRecallEligible'));
  assert.ok(quiz.includes('useRecallAutoplay'));
  assert.ok(quiz.includes('if (automatic && examMode) return;'));

  const guided = read('src/components/GuidedHanziSession.tsx');
  assert.ok(guided.includes('useRecallAutoplay'));
  assert.ok(guided.includes('onStepComplete={cancelGuidedAutoplay}'));

  const popover = read('src/components/study/WordDefinitionPopover.tsx');
  assert.ok(popover.includes('canUseBundledCharacterClip'));
  assert.ok(!popover.includes('lessonCharacter: /^\\p{Script=Han}$/u.test'));
});

// ---------------------------------------------------------------- Astra 6.3 final review regressions

test('P1.1: isEligibleRecallRetryEvent respects mouse pointerdown, touch/pen pointerup, touchend, replay controls, and ignored keys', () => {
  const replayTarget = { closest: (sel) => (sel === '[data-recall-replay="true"]' ? {} : null) };
  const normalTarget = { closest: () => null };

  // Touch and pen pointerdown MUST NOT consume the single retry prematurely.
  assert.equal(isEligibleRecallRetryEvent({ type: 'pointerdown', isTrusted: true, pointerType: 'touch', target: normalTarget }), false);
  assert.equal(isEligibleRecallRetryEvent({ type: 'pointerdown', isTrusted: true, pointerType: 'pen', target: normalTarget }), false);
  // Mouse pointerdown IS activating.
  assert.equal(isEligibleRecallRetryEvent({ type: 'pointerdown', isTrusted: true, pointerType: 'mouse', target: normalTarget }), true);
  // Touch and pen pointerup ARE activating; mouse pointerup is not.
  assert.equal(isEligibleRecallRetryEvent({ type: 'pointerup', isTrusted: true, pointerType: 'touch', target: normalTarget }), true);
  assert.equal(isEligibleRecallRetryEvent({ type: 'pointerup', isTrusted: true, pointerType: 'pen', target: normalTarget }), true);
  assert.equal(isEligibleRecallRetryEvent({ type: 'pointerup', isTrusted: true, pointerType: 'mouse', target: normalTarget }), false);
  // touchend fallback IS activating.
  assert.equal(isEligibleRecallRetryEvent({ type: 'touchend', isTrusted: true, target: normalTarget }), true);
  // Untrusted events and manual replay controls never consume retry.
  assert.equal(isEligibleRecallRetryEvent({ type: 'pointerdown', isTrusted: false, pointerType: 'mouse', target: normalTarget }), false);
  assert.equal(isEligibleRecallRetryEvent({ type: 'pointerup', isTrusted: true, pointerType: 'touch', target: replayTarget }), false);
  // Keyboard: ignore modifiers, repeat, and explicit manual replay shortcuts.
  assert.equal(isEligibleRecallRetryEvent({ type: 'keydown', isTrusted: true, key: 'Shift', target: normalTarget }), false);
  assert.equal(isEligibleRecallRetryEvent({ type: 'keydown', isTrusted: true, key: 'a', repeat: true, target: normalTarget }), false);
  assert.equal(isEligibleRecallRetryEvent({ type: 'keydown', isTrusted: true, key: 'a', ctrlKey: true, target: normalTarget }), false);
  assert.equal(isEligibleRecallRetryEvent({ type: 'keydown', isTrusted: true, key: 'R', target: normalTarget }, { ignoreKeys: ['r'] }), false);
  assert.equal(isEligibleRecallRetryEvent({ type: 'keydown', isTrusted: true, key: 'r', target: normalTarget }, { ignoreKeys: ['r'] }), false);
  assert.equal(isEligibleRecallRetryEvent({ type: 'keydown', isTrusted: true, key: ' ', target: normalTarget }, { ignoreKeys: ['r'] }), true);

  const hookSrc = read('src/lib/useRecallAutoplay.ts');
  assert.ok(hookSrc.includes("'pointerup'"));
  assert.ok(hookSrc.includes("'touchend'"));
  assert.ok(hookSrc.includes('isEligibleRecallRetryEvent'));
});

test('P1.2: subsequent unlockMobileAudio does not clobber an active Apple WebKit speech keepalive loop', async () => {
  __resetAudioStateForTests();
  const prevWindow = globalThis.window;
  const prevNav = globalThis.navigator;
  const prevDoc = globalThis.document;
  const prevAudio = globalThis.Audio;

  const createdAudio = [];
  let rejectNextUnlock = true;
  class MockAudio {
    constructor() {
      this.src = '';
      this.loop = false;
      this.muted = false;
      this.volume = 1;
      this.paused = true;
      this.ended = false;
      this.currentTime = 0;
      this.preload = '';
      this.attrs = {};
      createdAudio.push(this);
    }
    setAttribute(k, v) {
      this.attrs[k] = v;
    }
    play() {
      if (rejectNextUnlock && !this.loop && String(this.src).startsWith('data:')) {
        rejectNextUnlock = false;
        return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
      }
      // Fail iOS HTMLAudio media sources so playback reaches the Web Speech keepalive path.
      if (!this.loop && !String(this.src).startsWith('data:')) {
        return Promise.reject(new Error('media unavailable'));
      }
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
  }

  let activeUtt = null;
  const synth = {
    paused: false,
    speaking: false,
    pending: false,
    getVoices: () => [{ name: 'Ting-Ting', lang: 'zh-CN', localService: true }],
    resume: () => {},
    cancel: () => {},
    speak: (utt) => {
      activeUtt = utt;
      synth.speaking = true;
      utt.onstart?.({});
    },
    addEventListener: () => {},
  };

  try {
    globalThis.window = {
      ...createEventTarget(),
      speechSynthesis: synth,
      AudioContext: undefined,
    };
    globalThis.document = { ...createEventTarget(), visibilityState: 'visible' };
    globalThis.navigator = {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    };
    globalThis.Audio = MockAudio;
    globalThis.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
        this.lang = '';
        this.rate = 1;
        this.pitch = 1;
        this.volume = 1;
        this.voice = null;
      }
    };

    // 1. First unlock fails (rejected play).
    unlockMobileAudio();
    await new Promise((r) => setTimeout(r, 10));

    // 2. Speech starts and activates the silent keepalive with loop = true.
    const playPromise = playMandarinAudio({ text: '你好', voice: 'female' });
    await new Promise((r) => setTimeout(r, 15));
    const keepalive = createdAudio.find((el) => el.src.startsWith('data:audio/wav;base64,'));
    assert.ok(keepalive, 'keepalive element must exist');
    assert.equal(keepalive.loop, true);
    assert.equal(keepalive.paused, false);

    // 3. Another gesture invokes unlockMobileAudio while keepalive is active.
    const currentTimeBefore = keepalive.currentTime;
    unlockMobileAudio();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(keepalive.loop, true, 'unlockMobileAudio must NOT set loop=false on active keepalive');
    assert.equal(keepalive.paused, false, 'unlockMobileAudio must NOT pause active keepalive');
    assert.equal(keepalive.currentTime, currentTimeBefore);

    // Finish speech cleanly.
    synth.speaking = false;
    activeUtt?.onend?.({});
    await playPromise;
    assert.equal(keepalive.loop, false);
    assert.equal(keepalive.paused, true);
  } finally {
    __resetAudioStateForTests();
    globalThis.window = prevWindow;
    globalThis.navigator = prevNav;
    globalThis.document = prevDoc;
    globalThis.Audio = prevAudio;
    delete globalThis.SpeechSynthesisUtterance;
  }
});

test('P1.3: backgrounding or cancelling while getUserMedia is pending stops late tracks, releases ownership, and resolves start() to false', async () => {
  __resetAudioStateForTests();
  const prevWindow = globalThis.window;
  const prevNav = globalThis.navigator;
  const prevDoc = globalThis.document;
  const prevMR = globalThis.MediaRecorder;

  const sessionWrites = [];
  const docTarget = { ...createEventTarget(), visibilityState: 'visible' };
  const winTarget = createEventTarget();
  let resolveMic;
  let mrStarted = false;
  let trackStopped = false;
  const interrupts = [];

  try {
    globalThis.document = docTarget;
    globalThis.window = winTarget;
    globalThis.navigator = {
      audioSession: {
        _type: 'playback',
        get type() {
          return this._type;
        },
        set type(v) {
          this._type = v;
          sessionWrites.push(v);
        },
      },
      mediaDevices: {
        getUserMedia: () =>
          new Promise((resolve) => {
            resolveMic = resolve;
          }),
      },
    };
    globalThis.MediaRecorder = class {
      constructor() {
        this.state = 'inactive';
        this.mimeType = 'audio/mp4';
      }
      static isTypeSupported() {
        return true;
      }
      start() {
        mrStarted = true;
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
      }
    };

    const rec = createShadowingRecorder((reason) => interrupts.push(reason));
    const startPromise = rec.start();
    assert.equal(sessionWrites.at(-1), 'play-and-record');

    // Background before permission resolves.
    docTarget.visibilityState = 'hidden';
    docTarget.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(interrupts.length, 1);
    assert.equal(sessionWrites.at(-1), 'playback');

    // Late permission grant must stop tracks, never start MediaRecorder, and return false.
    resolveMic({
      getTracks: () => [
        {
          stop: () => {
            trackStopped = true;
          },
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      ],
    });
    const started = await startPromise;
    assert.equal(started, false);
    assert.equal(trackStopped, true);
    assert.equal(mrStarted, false);
    assert.equal(sessionWrites.at(-1), 'playback');

    // Explicit cancel during pending getUserMedia also resolves start() to false.
    docTarget.visibilityState = 'visible';
    let resolveMic2;
    let track2Stopped = false;
    globalThis.navigator.mediaDevices.getUserMedia = () =>
      new Promise((resolve) => {
        resolveMic2 = resolve;
      });
    const startPromise2 = rec.start();
    rec.cancel();
    resolveMic2({
      getTracks: () => [
        {
          stop: () => {
            track2Stopped = true;
          },
          addEventListener: () => {},
          removeEventListener: () => {},
        },
      ],
    });
    assert.equal(await startPromise2, false);
    assert.equal(track2Stopped, true);
    assert.equal(mrStarted, false);
    assert.equal(sessionWrites.at(-1), 'playback');
  } finally {
    __resetAudioStateForTests();
    globalThis.window = prevWindow;
    globalThis.navigator = prevNav;
    globalThis.document = prevDoc;
    globalThis.MediaRecorder = prevMR;
  }
});

test('P1.4: ALL multi-reading curriculum characters (including 地 and 教) are protected in BUNDLED_POLYPHONE_CHARS', () => {
  const readingsByChar = new Map();
  const addReading = (ch, pinyin) => {
    if (!/^\p{Script=Han}$/u.test(ch) || !pinyin) return;
    const parts = pinyin
      .split('/')
      .map((p) => p.trim().toLowerCase().replace(/\s+/g, ''))
      .filter(Boolean);
    if (!readingsByChar.has(ch)) readingsByChar.set(ch, new Set());
    for (const part of parts) readingsByChar.get(ch).add(part);
  };

  for (const lesson of ALL_LESSONS) {
    for (const h of [...lesson.hanzi, ...lesson.readingHanzi]) addReading(h.char, h.pinyin);
  }
  for (const p of PREREQS_CATALOG) addReading(p.char, p.pinyin);
  for (const poly of BOOK5_POLYPHONES) {
    for (const r of poly.readings) addReading(poly.char, r.pinyin);
  }
  for (const lex of LEXEME_MAP.values()) {
    if (/^\p{Script=Han}$/u.test(lex.word)) addReading(lex.word, lex.pinyin);
  }

  const unprotected = [];
  for (const [ch, set] of readingsByChar.entries()) {
    if (set.size > 1 && !BUNDLED_POLYPHONE_CHARS.has(ch)) {
      unprotected.push({ ch, readings: [...set] });
    }
  }
  assert.deepEqual(unprotected, []);
  assert.equal(canUseBundledCharacterClip('地', { lessonCharacter: true }), false);
  assert.equal(canUseBundledCharacterClip('教', { lessonCharacter: true }), false);
});

test('P2.1, P2.2, P2.3: manual replay markers, HanziLab trigger cleanup, SpeakingWorkshop startSeq guard, and distinct LessonStudio pressed hover', () => {
  const quiz = read('src/pages/QuizPage.tsx');
  assert.ok(
    (quiz.match(/data-recall-replay="true"/g) || []).length >= 2,
    'QuizPage must mark both Listen and Retry audio controls with data-recall-replay="true"'
  );

  const hanziLab = read('src/pages/HanziLabPage.tsx');
  assert.ok(
    (hanziLab.match(/data-recall-replay="true"/g) || []).length >= 2,
    'HanziLabPage must mark both Hear buttons with data-recall-replay="true"'
  );
  assert.ok(
    hanziLab.includes("drillStage === 'recall' &&\n    quizActive &&"),
    'HanziLabPage recall autoplay must require quizActive'
  );
  assert.ok(
    (hanziLab.match(/setRecallAutoplayTrigger\(null\)/g) || []).length >= 4,
    'HanziLabPage must clear obsolete recallAutoplayTrigger on exit, animate, completion, and Clear'
  );

  const review = read('src/pages/ReviewPage.tsx');
  assert.ok(review.includes("ignoreRetryKeys: ['r']"));

  const speaking = read('src/components/SpeakingWorkshop.tsx');
  assert.ok(speaking.includes('startSeqRef') && speaking.includes('const started = await recorder.start()'));

  const reader = read('src/pages/ReaderPage.tsx');
  assert.ok(reader.includes('const started = await rec.start()'));

  const studioCss = read('src/components/LessonStudio.css');
  assert.ok(studioCss.includes('background: var(--surface-raised);'));
  assert.ok(studioCss.includes('border-color: var(--accent-hover);'));
});

test('Phase 4b regressions: Reader same-sentence restart race (recordSeqRef), HanziLab stageAdvanceTimerRef exit cleanup, and preview replay markers', async () => {
  __resetAudioStateForTests();
  const prevWindow = globalThis.window;
  const prevNav = globalThis.navigator;
  const prevDoc = globalThis.document;
  const prevMR = globalThis.MediaRecorder;

  const sessionWrites = [];
  const docTarget = { ...createEventTarget(), visibilityState: 'visible' };
  const winTarget = createEventTarget();
  const micQueue = [];
  let mrStartCount = 0;

  try {
    globalThis.document = docTarget;
    globalThis.window = winTarget;
    globalThis.navigator = {
      audioSession: {
        _type: 'playback',
        get type() {
          return this._type;
        },
        set type(v) {
          this._type = v;
          sessionWrites.push(v);
        },
      },
      mediaDevices: {
        getUserMedia: () =>
          new Promise((resolve, reject) => {
            micQueue.push({ resolve, reject });
          }),
      },
    };
    globalThis.MediaRecorder = class {
      constructor() {
        this.state = 'inactive';
        this.mimeType = 'audio/mp4';
      }
      static isTypeSupported() {
        return true;
      }
      start() {
        mrStartCount += 1;
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
      }
    };

    // Simulate ReaderPage's sequence-guarded handleToggleRecord around createShadowingRecorder.
    let recordSeq = 0;
    let recordingForId = null;
    let lastNotice = null;
    const rec = createShadowingRecorder((reason) => {
      recordSeq += 1;
      recordingForId = null;
      lastNotice = reason;
    });

    const startSentence = async (sentenceId) => {
      const myRecordSeq = recordSeq + 1;
      recordSeq = myRecordSeq;
      try {
        recordingForId = sentenceId;
        const started = await rec.start();
        if (!started || recordSeq !== myRecordSeq) {
          if (recordSeq === myRecordSeq) {
            recordingForId = recordingForId === sentenceId ? null : recordingForId;
          }
          return false;
        }
        return true;
      } catch (err) {
        if (recordSeq !== myRecordSeq) return false;
        recordingForId = recordingForId === sentenceId ? null : recordingForId;
        lastNotice = err instanceof Error ? err.message : 'Microphone permission denied.';
        return false;
      }
    };

    // 1. Stale permission resolve after pagehide + same-sentence restart.
    const attempt1 = startSentence('s1');
    winTarget.dispatchEvent({ type: 'pagehide' });
    assert.equal(recordingForId, null);
    assert.equal(sessionWrites.at(-1), 'playback');

    const attempt2 = startSentence('s1');
    assert.equal(recordingForId, 's1');
    assert.equal(sessionWrites.at(-1), 'play-and-record');

    let staleTrackStopped = false;
    micQueue[0].resolve({
      getTracks: () => [
        { stop: () => { staleTrackStopped = true; }, addEventListener: () => {}, removeEventListener: () => {} },
      ],
    });
    assert.equal(await attempt1, false);
    assert.equal(staleTrackStopped, true);
    assert.equal(recordingForId, 's1', 'stale attempt 1 must NOT clear replacement recordingForId');

    micQueue[1].resolve({
      getTracks: () => [
        { stop: () => {}, addEventListener: () => {}, removeEventListener: () => {} },
      ],
    });
    assert.equal(await attempt2, true);
    assert.equal(mrStartCount, 1);
    assert.equal(recordingForId, 's1');
    assert.equal(sessionWrites.at(-1), 'play-and-record');

    // 2. Stale permission reject after cancel + same-sentence restart.
    recordSeq += 1;
    rec.cancel();
    recordingForId = null;
    lastNotice = null;
    const attempt3 = startSentence('s1');
    recordSeq += 1;
    rec.cancel();
    recordingForId = null;
    const attempt4 = startSentence('s1');
    micQueue[2].reject(new Error('Permission denied'));
    assert.equal(await attempt3, false);
    assert.equal(recordingForId, 's1', 'stale rejection must NOT clear attempt 4 recordingForId');
    assert.equal(lastNotice, null, 'stale rejection must NOT surface an error notice over attempt 4');
    micQueue[3].resolve({
      getTracks: () => [
        { stop: () => {}, addEventListener: () => {}, removeEventListener: () => {} },
      ],
    });
    assert.equal(await attempt4, true);
    assert.equal(mrStartCount, 2);
    assert.equal(recordingForId, 's1');

    // Structural verification of ReaderPage and HanziLabPage fixes.
    const reader = read('src/pages/ReaderPage.tsx');
    assert.ok(reader.includes('const recordSeqRef = useRef(0);'));
    assert.ok((reader.match(/recordSeqRef\.current \+= 1;/g) || []).length >= 3);
    assert.ok(reader.includes('const myStopSeq = recordSeqRef.current + 1;'));
    assert.ok(reader.includes('const myRecordSeq = recordSeqRef.current + 1;'));
    assert.ok(reader.includes('if (recordSeqRef.current !== myRecordSeq) return;'));

    const hanziLab = read('src/pages/HanziLabPage.tsx');
    const exitBlock = hanziLab.slice(
      hanziLab.indexOf("if (labView !== 'stroke') {"),
      hanziLab.indexOf('writerHostRef.current?.dispose();')
    );
    assert.ok(
      exitBlock.includes('window.clearTimeout(stageAdvanceTimerRef.current);'),
      'HanziLabPage must clear pending Ghost->Recall advancement timer on workspace exit'
    );
    assert.ok(
      (hanziLab.match(/data-recall-replay="true"/g) || []).length >= 5,
      'HanziLabPage must mark both Hear buttons and all 3 Words preview pronunciation controls'
    );
  } finally {
    __resetAudioStateForTests();
    globalThis.window = prevWindow;
    globalThis.navigator = prevNav;
    globalThis.document = prevDoc;
    globalThis.MediaRecorder = prevMR;
  }
});

// ---------------------------------------------------------------- iOS silent-mode HTMLAudio TTS playback

test('iOS TTS helpers: chunk long text at punctuation, encode URLs, and skip unspeakable chunks', async () => {
  const chunks = splitTextForTts('你好，世界。', 3);
  assert.deepEqual(
    chunks.map((c) => c.text),
    ['你好，', '世界。']
  );
  assert.deepEqual(
    chunks.map((c) => [c.startChar, c.endChar]),
    [
      [0, 3],
      [3, 6],
    ]
  );

  const long = '我喜欢学习中文，'.repeat(30);
  const longChunks = splitTextForTts(long);
  assert.ok(longChunks.length >= 2);
  for (const chunk of longChunks) {
    assert.ok(chunk.text.length <= IOS_TTS_MAX_CHARS);
    assert.ok(chunk.startChar >= 0 && chunk.endChar <= long.length);
    assert.equal(long.slice(chunk.startChar, chunk.endChar).trim(), chunk.text);
  }
  assert.equal(longChunks.map((c) => c.text).join(''), long);
  assert.deepEqual(splitTextForTts('，。！  '), []);

  const url = buildTtsAudioUrl('你好，世界。', 'male');
  assert.ok(url.startsWith(`${TTS_API_PATH}?`));
  const parsed = new URL(url, 'https://example.test');
  assert.equal(parsed.pathname, '/api/tts');
  assert.equal(parsed.searchParams.get('text'), '你好，世界。');
  assert.equal(parsed.searchParams.get('voice'), 'male');
  assert.equal(parsed.searchParams.get('v'), TTS_CACHE_VERSION);

  const chars = buildIosCharacterCandidates('你文，A文𠀀');
  assert.deepEqual(
    chars.map((c) => c.src),
    ['/mandarin/20320.mp3', '/mandarin/25991.mp3', '/mandarin/25991.mp3', '/mandarin/131072.mp3']
  );
  assert.deepEqual(
    chars.map((c) => [c.startChar, c.endChar]),
    [
      [0, 1],
      [1, 2],
      [4, 5],
      [5, 7],
    ]
  );

  // Unverified polyphones are skipped rather than risk playing the wrong reading.
  assert.deepEqual(
    buildIosCharacterCandidates('你好，银行').map((c) => c.src),
    ['/mandarin/20320.mp3', '/mandarin/38134.mp3']
  );
  assert.deepEqual(buildIosCharacterCandidates('好', { expectedPinyin: 'hǎo' }), []);
  assert.deepEqual(buildIosCharacterCandidates('好'), []);
  assert.equal(buildIosCharacterCandidates('文', { expectedPinyin: 'wén' }).length, 1);
  assert.equal(TTS_CACHE_VERSION, TTS_API_VERSION);

  await withMockBrowser({}, (ctx) => {
    const online = buildIosTtsCandidates('你好', 'female');
    assert.equal(online.length, 1);
    assert.equal(online[0].kind, 'tts');
    assert.deepEqual([online[0].startChar, online[0].endChar], [0, 2]);
    ctx.navigator.onLine = false;
    assert.deepEqual(buildIosTtsCandidates('你好', 'female'), []);
  });
});

test('iOS silent-mode playback uses HTMLAudio TTS MP3 and never speechSynthesis', async () => {
  const progress = [];
  const errors = [];
  const playedSrcs = [];
  let starts = 0;
  await withMockBrowser(
    {
      disableAudioContext: true,
      onAudioPlay: (el) => {
        const src = String(el.src);
        if (src.startsWith('data:')) return Promise.resolve();
        playedSrcs.push(src);
        if (!src.startsWith('/api/tts?')) return Promise.reject(new Error('unexpected source'));
        setTimeout(() => {
          el.currentTime = 0.5;
          el.onplaying?.();
          el.currentTime = 1;
          el.ended = true;
          el.onended?.();
        }, 5);
        return Promise.resolve();
      },
      onSpeak: () => {
        throw new Error('iOS media playback must not call speechSynthesis');
      },
    },
    async (ctx) => {
      await playMandarinAudio({
        text: '你好，世界。',
        voice: 'female',
        rate: 0.9,
        onStart: () => {
          starts += 1;
        },
        onProgress: (info) => progress.push(info),
        onError: (code, message) => errors.push({ code, message }),
      });
      assert.deepEqual(errors, []);
      assert.equal(starts, 1);
      assert.equal(ctx.speechCalls.length, 0);
      assert.equal(playedSrcs.length, 1);
      const ttsUrl = new URL(playedSrcs[0], 'https://example.test');
      assert.equal(ttsUrl.pathname, '/api/tts');
      assert.equal(ttsUrl.searchParams.get('text'), '你好，世界。');
      assert.equal(ttsUrl.searchParams.get('voice'), 'female');

      const shared = ctx.audioInstances.find((el) => String(el.src).startsWith('/api/tts?'));
      assert.ok(shared, 'shared HTMLAudioElement should carry the TTS clip');
      assert.equal(shared.muted, false);
      assert.equal(shared.volume, 1);
      assert.equal(shared.playbackRate, 0.9);
      assert.equal(shared.getAttribute('playsinline'), 'true');
      assert.equal(shared.getAttribute('webkit-playsinline'), 'true');
      assert.ok(progress.some((p) => p.charIndex === 0 && p.timingSource === 'estimate'));
      assert.ok(progress.some((p) => p.charIndex === 6 && p.fraction === 1));
    }
  );
});

test('iOS silent-mode fallback plays bundled character clips sequentially when /api/tts fails', async () => {
  const played = [];
  const progress = [];
  let starts = 0;
  await withMockBrowser(
    {
      disableAudioContext: true,
      onAudioPlay: (el) => {
        const src = String(el.src);
        if (src.startsWith('data:')) return Promise.resolve();
        played.push(src);
        if (src.startsWith('/api/tts?')) {
          setTimeout(() => el.onerror?.(), 0);
          return Promise.resolve();
        }
        if (src === '/mandarin/26379.mp3' || src === '/mandarin/21451.mp3') {
          setTimeout(() => {
            el.currentTime = 1;
            el.onplaying?.();
            setTimeout(() => {
              el.ended = true;
              el.onended?.();
            }, 0);
          }, 0);
          return Promise.resolve();
        }
        setTimeout(() => el.onerror?.(), 0);
        return Promise.resolve();
      },
      onSpeak: () => {
        throw new Error('character clips played, speechSynthesis must not run');
      },
    },
    async (ctx) => {
      await playMandarinAudio({
        text: '朋友',
        voice: 'female',
        onStart: () => {
          starts += 1;
        },
        onProgress: (info) => progress.push(info),
      });
      assert.equal(played[0].startsWith('/api/tts?'), true);
      assert.equal(played[1], '/mandarin/26379.mp3');
      assert.equal(played[2], '/mandarin/21451.mp3');
      assert.equal(starts, 1);
      assert.equal(ctx.speechCalls.length, 0);
      assert.ok(progress.some((p) => p.charIndex === 2 && p.fraction === 1));
    }
  );
});

test('iOS speechSynthesis is a last resort after /api/tts and character clips both fail', async () => {
  const played = [];
  await withMockBrowser(
    {
      disableAudioContext: true,
      onAudioPlay: (el) => {
        const src = String(el.src);
        if (src.startsWith('data:')) return Promise.resolve();
        played.push(src);
        return Promise.reject(new Error('media unavailable'));
      },
      onSpeak: (utt) => setTimeout(() => utt.onend?.(), 5),
    },
    async (ctx) => {
      await playMandarinAudio({ text: '朋友', voice: 'female' });
      assert.equal(played.length, 3);
      assert.equal(played[0].startsWith('/api/tts?'), true);
      assert.equal(played[1], '/mandarin/26379.mp3');
      assert.equal(played[2], '/mandarin/21451.mp3');
      assert.equal(ctx.speechCalls.length, 1);
    }
  );
});

test('iOS multi-chunk TTS ignores pause events queued while switching sources', async () => {
  const text = '我喜欢学习中文，'.repeat(30);
  const played = [];
  const errors = [];
  let starts = 0;
  await withMockBrowser(
    {
      disableAudioContext: true,
      onAudioPlay: (el) => {
        const src = String(el.src);
        if (src.startsWith('data:')) return Promise.resolve();
        played.push(src);
        const index = played.length;
        if (!src.startsWith('/api/tts?')) {
          setTimeout(() => el.onerror?.(), 0);
          return Promise.resolve();
        }
        if (index === 2) {
          // Browsers queue a pause event when src changes; it may fire before
          // the new clip starts and must not be treated as a system pause.
          setTimeout(() => el.onpause?.(), 0);
        }
        setTimeout(
          () => {
            el.currentTime = 1;
            el.onplaying?.();
            setTimeout(() => {
              el.ended = true;
              el.onended?.();
              if (index === 1) {
                // Queued pause from the previous clip after src was replaced.
                setTimeout(() => el.onpause?.(), 0);
              }
            }, 0);
          },
          index === 1 ? 0 : 5
        );
        return Promise.resolve();
      },
      onSpeak: () => {
        throw new Error('multi-chunk TTS should finish without speechSynthesis');
      },
    },
    async (ctx) => {
      await playMandarinAudio({
        text,
        voice: 'female',
        onStart: () => {
          starts += 1;
        },
        onError: (code, message) => errors.push({ code, message }),
      });
      assert.deepEqual(errors, []);
      assert.equal(starts, 1);
      assert.ok(played.length >= 2, 'long text should produce multiple TTS chunks');
      for (const src of played) assert.ok(src.startsWith('/api/tts?'));
      assert.equal(ctx.speechCalls.length, 0);
    }
  );
});

test('iOS TTS playback reports interrupted when the app moves to the background', async () => {
  const errors = [];
  await withMockBrowser(
    {
      disableAudioContext: true,
      onAudioPlay: (el) => {
        if (String(el.src).startsWith('data:')) return Promise.resolve();
        setTimeout(() => el.onplaying?.(), 0);
        return Promise.resolve();
      },
      onSpeak: () => {
        throw new Error('background interruption must not fall back to speechSynthesis');
      },
    },
    async (ctx) => {
      const p = playMandarinAudio({
        text: '朋友',
        voice: 'female',
        onError: (code, message) => errors.push({ code, message }),
      });
      await new Promise((r) => setTimeout(r, 15));
      const shared = ctx.audioInstances.find((el) => String(el.src).startsWith('/api/tts?'));
      assert.ok(shared);
      ctx.document.visibilityState = 'hidden';
      ctx.document.dispatchEvent({ type: 'visibilitychange' });
      await p;
      assert.equal(errors.length, 1);
      assert.equal(errors[0].code, 'interrupted');
      assert.equal(shared.paused, true);
      assert.equal(ctx.speechCalls.length, 0);
      assert.equal(ctx.dispatchedAudioErrors.length, 0);
    }
  );
});

test('stopAllAudio cancels an in-flight iOS TTS playback without falling back', async () => {
  await withMockBrowser(
    {
      disableAudioContext: true,
      onAudioPlay: (el) => {
        if (String(el.src).startsWith('data:')) return Promise.resolve();
        setTimeout(() => el.onplaying?.(), 30);
        return Promise.resolve();
      },
      onSpeak: () => {
        throw new Error('cancelled playback must not fall back to speechSynthesis');
      },
    },
    async (ctx) => {
      const p = playMandarinAudio({ text: '你好', voice: 'female' });
      await new Promise((r) => setTimeout(r, 5));
      stopAllAudio();
      await p;
      const shared = ctx.audioInstances.find((el) => String(el.src).startsWith('/api/tts?'));
      assert.ok(shared);
      assert.equal(shared.paused, true);
      assert.equal(shared.currentTime, 0);
      assert.equal(ctx.speechCalls.length, 0);
    }
  );
});

function mockTtsFetch(handler) {
  return (url, init) => String(url).startsWith('/api/tts?')
    ? handler(url, init)
    : Promise.resolve(new Response(null, { status: 404 }));
}

function mockTtsResponse(cacheable) {
  return new Response(new Uint8Array(256), {
    headers: { 'Content-Type': 'audio/mpeg', 'X-TTS-Cacheable': cacheable },
  });
}

function finishMockMediaPlayback(el, beforePlaying) {
  queueMicrotask(() => {
    beforePlaying?.();
    el.onplaying?.();
    el.currentTime = 1;
    el.ended = true;
    el.paused = true;
    el.onended?.();
  });
  return Promise.resolve();
}

test('iOS primes the shared element during the tap, fetches TTS once, and replays the cached blob', async () => {
  const firstResponse = Promise.withResolvers();
  const calls = [];
  const primes = [];
  const played = [];
  const rates = [];
  let inTap = false;
  await withMockBrowser(
    {
      disableAudioContext: true,
      mountAudio: true,
      objectUrl: true,
      fetch: mockTtsFetch((url, init) => {
        calls.push({ url, init, primeCount: primes.length, looping: primes.at(-1)?.el.loop });
        return firstResponse.promise;
      }),
      onAudioPlay: (el) => {
        if (el.src.startsWith('data:')) {
          primes.push({ el, inTap });
          return Promise.resolve();
        }
        assert.equal(el.loadedSources.at(-1), el.src, 'load runs before playing a swapped source');
        played.push({ el, src: el.src, rate: el.playbackRate, looping: el.loop });
        return finishMockMediaPlayback(el, () => {
          el.playbackRate = 1;
          el.preservesPitch = false;
        });
      },
    },
    async (ctx) => {
      const options = {
        text: '你好，很高兴认识你。',
        rate: 0.75,
        onStart: () => {
          const { el } = played.at(-1);
          rates.push([el.playbackRate, el.preservesPitch]);
        },
      };
      inTap = true;
      const first = playMandarinAudio(options);
      inTap = false;
      const [, shared] = ctx.audioInstances;
      assert.equal(ctx.audioInstances.length, 2);
      assert.deepEqual(primes.map((prime) => prime.inTap), [true, true]);
      assert.equal(primes[1].el, shared);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].primeCount, 2);
      assert.equal(calls[0].looping, true);
      await Promise.resolve();
      assert.equal(shared.loop, true, 'silent audio keeps looping while the TTS response is pending');
      assert.equal(shared.paused, false);
      assert.equal(shared.getAttribute('aria-hidden'), 'true');
      assert.equal(shared.style.cssText, 'position:fixed;width:0;height:0;opacity:0;pointer-events:none;');
      assert.deepEqual([...ctx.document.body.children], [shared]);
      assert.equal(calls[0].init.method, 'GET');
      assert.equal(new Headers(calls[0].init.headers).has('range'), false);
      assert.equal(calls[0].url, buildTtsAudioUrl(options.text, 'female'));
      firstResponse.resolve(mockTtsResponse('1'));
      await first;

      const [{ url, blob }] = ctx.createdBlobUrls;
      assert.equal(blob.size, 256);
      assert.equal(blob.type, 'audio/mpeg');
      assert.deepEqual(played, [{ el: shared, src: url, rate: 0.75, looping: false }]);
      const replay = playMandarinAudio(options);
      assert.equal(played.length, 2, 'cached media starts synchronously');
      await replay;
      assert.equal(played[1].src, url);
      assert.equal(calls.length, 1);
      assert.equal(primes.length, 2);
      assert.equal(ctx.createdBlobUrls.length, 1);
      assert.deepEqual(ctx.revokedBlobUrls, []);
      assert.deepEqual(rates, [[0.75, true], [0.75, true]]);
      assert.equal(ctx.speechCalls.length, 0);
      assert.deepEqual(shared.loadedSources, [url, url]);
      __resetAudioStateForTests();
      assert.equal(shared.isConnected, false);
      assert.equal(ctx.document.body.children.size, 0);
    }
  );
});

test('iOS reasserts the playback session in the tap and on each foreground event', async () => {
  let type = 'playback';
  const writes = [];
  const audioSession = {
    get type() { return type; },
    set type(value) {
      writes.push(value);
      type = value;
    },
  };
  const primeWrites = [];
  await withMockBrowser(
    {
      audioSession,
      disableAudioContext: true,
      fetch: mockTtsFetch(() => Promise.resolve(mockTtsResponse('1'))),
      onAudioPlay(el) {
        if (el.src.startsWith('data:audio/wav')) {
          if (el.loop) primeWrites.push(...writes.slice(-2));
          return Promise.resolve();
        }
        return finishMockMediaPlayback(el);
      },
    },
    async ({ window, document }) => {
      initMobileAudioLifecycle();
      assert.deepEqual(writes, ['playback']);
      for (const [target, event] of [
        [document, 'visibilitychange'],
        [window, 'focus'],
        [window, 'pageshow'],
      ]) {
        writes.length = 0;
        target.dispatchEvent({ type: event });
        assert.deepEqual(writes, ['auto', 'playback'], event);
      }
      writes.length = 0;
      document.visibilityState = 'hidden';
      document.dispatchEvent({ type: 'visibilitychange' });
      assert.deepEqual(writes, []);
      document.visibilityState = 'visible';
      const playback = playMandarinAudio({ text: '朋友' });
      assert.deepEqual(primeWrites, ['auto', 'playback']);
      writes.length = 0;
      window.dispatchEvent({ type: 'focus' });
      assert.deepEqual(writes, ['playback'], 'the foreground callback does not cycle an active session');
      await playback;
      __resetAudioStateForTests();
      assert.equal(document.listenerCount('visibilitychange'), 0);
      assert.equal(window.listenerCount('focus'), 0);
      assert.equal(window.listenerCount('pageshow'), 0);
    }
  );
});

test('iOS retries a failed TTS blob once as an MP3 data URL, including cached playback', async () => {
  const dataUrl = `data:audio/mpeg;base64,${Buffer.alloc(256).toString('base64')}`;
  for (const failure of [
    'error event and stale rejection',
    'play rejection',
    'autoplay blocked',
    'fallback failure',
    'oversized blob',
  ]) {
    const sources = [];
    const autoplayBlocks = [];
    let fetches = 0;
    await withMockBrowser(
      {
        disableAudioContext: true,
        objectUrl: true,
        fetch: mockTtsFetch(() => {
          fetches += 1;
          if (failure === 'oversized blob') {
            return Promise.resolve(new Response(new Uint8Array(512 * 1024 + 1), {
              headers: { 'Content-Type': 'audio/mpeg' },
            }));
          }
          return Promise.resolve(mockTtsResponse('1'));
        }),
        onAudioPlay(el) {
          if (el.src.startsWith('data:audio/wav')) return Promise.resolve();
          sources.push(el.src);
          if (el.src.startsWith('blob:')) {
            if (failure === 'autoplay blocked') {
              return Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
            }
            if (failure !== 'play rejection') el.onerror?.();
            return Promise.reject(new DOMException('Cannot decode the blob', 'NotSupportedError'));
          }
          if (el.src === dataUrl && failure === 'fallback failure') {
            return Promise.reject(new DOMException('Cannot decode the data URL', 'NotSupportedError'));
          }
          return finishMockMediaPlayback(el);
        },
      },
      async ({ speechCalls }) => {
        const options = {
          text: '朋友',
          onAutoplayBlocked: (code) => autoplayBlocks.push(code),
        };
        await playMandarinAudio(options);
        if (failure === 'autoplay blocked') {
          assert.deepEqual(sources, ['blob:mock-1']);
        } else if (failure === 'fallback failure') {
          assert.deepEqual(sources, ['blob:mock-1', dataUrl, '/mandarin/26379.mp3', '/mandarin/21451.mp3']);
        } else if (failure === 'oversized blob') {
          assert.deepEqual(sources, ['blob:mock-1', '/mandarin/26379.mp3', '/mandarin/21451.mp3']);
        } else {
          assert.deepEqual(sources, ['blob:mock-1', dataUrl]);
          await playMandarinAudio(options);
          assert.deepEqual(sources, ['blob:mock-1', dataUrl, 'blob:mock-1', dataUrl]);
        }
        assert.equal(fetches, 1);
        assert.deepEqual(autoplayBlocks, failure === 'autoplay blocked' ? ['not-allowed'] : []);
        assert.deepEqual(speechCalls, []);
      }
    );
  }
});

test('iOS media session tracks starts, ends and system pause or stop actions', async () => {
  const handlers = new Map();
  const mediaSession = {
    setActionHandler(action, handler) { handlers.set(action, handler); },
  };
  class MockMediaMetadata {
    constructor({ title }) { this.title = title; }
  }

  await withMockBrowser(
    {
      disableAudioContext: true,
      mediaSession,
      MediaMetadata: MockMediaMetadata,
      fetch: mockTtsFetch(() => Promise.resolve(mockTtsResponse('1'))),
    },
    async ({ audioInstances }) => {
      const options = { text: '你', lessonCharacter: true };
      for (const action of ['ended', 'pause', 'stop']) {
        const pending = playMandarinAudio(options);
        const [, el] = audioInstances;
        assert.equal(mediaSession.playbackState, 'none');
        el.onplaying();
        assert.equal(mediaSession.playbackState, 'playing');
        assert.equal(mediaSession.metadata.title, options.text);
        if (action === 'ended') {
          el.ended = true;
          el.paused = true;
          el.onended();
        } else {
          handlers.get(action)();
          assert.equal(el.paused, true);
        }
        await pending;
        assert.equal(mediaSession.playbackState, 'none');
        assert.equal(mediaSession.metadata, null);
        assert.equal(handlers.get('pause'), null);
        assert.equal(handlers.get('stop'), null);
      }
      assert.deepEqual(audioInstances[1].loadedSources, Array(3).fill('/mandarin/20320.mp3'));
    }
  );
});

test('iOS TTS plays when MediaSession is absent or throws', async () => {
  const unsupported = () => { throw new Error('unsupported'); };
  const throwingSession = Object.defineProperties(
    { setActionHandler: unsupported },
    { playbackState: { set: unsupported }, metadata: { set: unsupported } }
  );
  for (const mediaSession of [undefined, throwingSession]) {
    await withMockBrowser(
      {
        disableAudioContext: true,
        mediaSession,
        MediaMetadata: class {},
        fetch: mockTtsFetch(() => Promise.resolve(mockTtsResponse('1'))),
        onAudioPlay(el) {
          return el.src.startsWith('data:audio/wav') ? Promise.resolve() : finishMockMediaPlayback(el);
        },
      },
      async () => {
        let starts = 0;
        await playMandarinAudio({ text: '朋友', onStart: () => { starts += 1; } });
        assert.equal(starts, 1);
      }
    );
  }
});

test('iOS TTS blob cache refreshes hits, revokes the least recently used URL, and clears on reset', async () => {
  let fetches = 0;
  await withMockBrowser(
    {
      disableAudioContext: true,
      objectUrl: true,
      fetch: mockTtsFetch(() => {
        fetches += 1;
        return Promise.resolve(mockTtsResponse('1'));
      }),
      onAudioPlay: (el) => el.src.startsWith('data:')
        ? Promise.resolve()
        : finishMockMediaPlayback(el),
    },
    async (ctx) => {
      const play = (index) => playMandarinAudio({ text: `你好 ${index}` });
      for (let index = 0; index < 120; index += 1) await play(index);
      assert.equal(fetches, 120);
      const [first, second] = ctx.createdBlobUrls;
      await play(0);
      assert.equal(fetches, 120);
      await play(120);
      assert.deepEqual(ctx.revokedBlobUrls, [second.url]);
      await play(0);
      assert.equal(fetches, 121);
      assert.equal(ctx.audioInstances[1].src, first.url);
      __resetAudioStateForTests();
      assert.equal(ctx.revokedBlobUrls.length, 121);
      assert.equal(new Set(ctx.revokedBlobUrls).size, 121);
    }
  );
});

test('iOS revokes uncacheable TTS blobs when each playback ends and refetches on replay', async () => {
  let fetches = 0;
  const played = [];
  await withMockBrowser(
    {
      disableAudioContext: true,
      objectUrl: true,
      fetch: mockTtsFetch(() => {
        fetches += 1;
        return Promise.resolve(mockTtsResponse('0'));
      }),
      onAudioPlay: (el) => {
        if (el.src.startsWith('data:')) return Promise.resolve();
        played.push(el.src);
        return finishMockMediaPlayback(el);
      },
    },
    async (ctx) => {
      const options = { text: '漂亮', expectedPinyin: 'piàoliang' };
      await playMandarinAudio(options);
      assert.deepEqual(ctx.revokedBlobUrls, played);
      await playMandarinAudio(options);
      assert.equal(fetches, 2);
      assert.deepEqual(ctx.revokedBlobUrls, ctx.createdBlobUrls.map(({ url }) => url));
      assert.deepEqual(ctx.revokedBlobUrls, played);
      assert.equal(new Set(played).size, 2);
      assert.equal(ctx.speechCalls.length, 0);
    }
  );
});

test('iOS reports a blocked shared-element prime and aborts TTS without calling speechSynthesis', async () => {
  const blocked = [];
  let plays = 0;
  let signal;
  await withMockBrowser(
    {
      disableAudioContext: true,
      objectUrl: true,
      fetch: mockTtsFetch((_url, init) => {
        signal = init.signal;
        return Promise.resolve(mockTtsResponse('1'));
      }),
      onAudioPlay: () => {
        plays += 1;
        return plays === 1
          ? Promise.resolve()
          : Promise.reject(new DOMException('User activation required', 'NotAllowedError'));
      },
    },
    async (ctx) => {
      await playMandarinAudio({
        text: '你好',
        silentOnAutoplayBlock: true,
        onAutoplayBlocked: (code) => blocked.push(code),
      });
      assert.deepEqual(blocked, ['not-allowed']);
      assert.equal(signal.aborted, true);
      assert.equal(plays, 2);
      assert.equal(ctx.audioInstances[1].loop, false);
      assert.equal(ctx.audioInstances[1].paused, true);
      assert.deepEqual(ctx.createdBlobUrls, []);
      assert.deepEqual(ctx.speechCalls, []);
      assert.deepEqual(ctx.dispatchedAudioErrors, []);
    }
  );
});

test('iOS falls back to bundled clips on an HTTP 502 or invalid TTS body without retrying the remote media URL', async () => {
  const responses = [
    new Response(null, { status: 502 }),
    new Response(new Uint8Array(256), { headers: { 'Content-Type': 'text/html' } }),
    new Response(new Uint8Array(128), { headers: { 'Content-Type': 'audio/mpeg' } }),
  ];
  for (const response of responses) {
    let fetches = 0;
    const played = [];
    await withMockBrowser(
      {
        disableAudioContext: true,
        objectUrl: true,
        fetch: mockTtsFetch(() => {
          fetches += 1;
          return Promise.resolve(response);
        }),
        onAudioPlay: (el) => {
          if (el.src.startsWith('data:')) return Promise.resolve();
          played.push(el.src);
          return finishMockMediaPlayback(el);
        },
      },
      async (ctx) => {
        await playMandarinAudio({ text: '朋友' });
        assert.equal(fetches, 1);
        assert.deepEqual(played, ['/mandarin/26379.mp3', '/mandarin/21451.mp3']);
        assert.deepEqual(ctx.createdBlobUrls, []);
        assert.deepEqual(ctx.speechCalls, []);
      }
    );
  }
});

test('iOS stopAllAudio aborts the fetch and ignores a late prime or response', async () => {
  const prime = Promise.withResolvers();
  const response = Promise.withResolvers();
  let plays = 0;
  let signal;
  await withMockBrowser(
    {
      disableAudioContext: true,
      objectUrl: true,
      fetch: mockTtsFetch((_url, init) => {
        signal = init.signal;
        return response.promise;
      }),
      onAudioPlay: () => ++plays === 2 ? prime.promise : Promise.resolve(),
    },
    async (ctx) => {
      const pending = playMandarinAudio({ text: '朋友' });
      const [, el] = ctx.audioInstances;
      assert.equal(el.loop, true);
      stopAllAudio();
      await pending;
      assert.equal(signal.aborted, true);
      assert.equal(el.paused, true);
      assert.equal(el.loop, false);
      prime.resolve();
      response.resolve(mockTtsResponse('1'));
      await Promise.resolve();
      assert.deepEqual(ctx.createdBlobUrls, []);
      assert.deepEqual(ctx.speechCalls, []);
    }
  );
});

test('iOS backgrounding aborts the fetch and requires a fresh shared-element prime on return', async () => {
  const fetchResponse = Promise.withResolvers();
  const fetchSignals = [];
  const primedElements = [];
  const errors = [];
  await withMockBrowser(
    {
      disableAudioContext: true,
      objectUrl: true,
      fetch: mockTtsFetch((_url, init) => {
        fetchSignals.push(init.signal);
        return fetchSignals.length === 1
          ? fetchResponse.promise
          : Promise.resolve(mockTtsResponse('1'));
      }),
      onAudioPlay: (el) => {
        if (el.src.startsWith('data:')) {
          primedElements.push(el);
          return Promise.resolve();
        }
        return finishMockMediaPlayback(el);
      },
    },
    async (ctx) => {
      const pending = playMandarinAudio({
        text: '朋友',
        onError: (code) => errors.push(code),
      });
      const [, shared] = ctx.audioInstances;
      await Promise.resolve();
      ctx.document.visibilityState = 'hidden';
      ctx.document.dispatchEvent({ type: 'visibilitychange' });
      await pending;
      assert.equal(fetchSignals[0].aborted, true);
      assert.equal(shared.paused, true);
      assert.deepEqual(errors, ['interrupted']);
      assert.deepEqual(ctx.createdBlobUrls, []);
      fetchResponse.resolve(mockTtsResponse('1'));

      ctx.document.visibilityState = 'visible';
      const replay = playMandarinAudio({ text: '朋友' });
      assert.equal(primedElements.filter((el) => el === shared).length, 2);
      await replay;
      assert.equal(ctx.createdBlobUrls.length, 1);
      assert.deepEqual(ctx.speechCalls, []);
    }
  );
});

test('male single-character playback prefers neural TTS and keeps the bundled clip as a fallback', async () => {
  const requests = [];
  const played = [];
  const rates = [];
  await withMockBrowser(
    {
      disableAudioContext: true,
      objectUrl: true,
      fetch: mockTtsFetch((url) => {
        requests.push(url);
        return Promise.resolve(requests.length === 1
          ? mockTtsResponse('0')
          : new Response(null, { status: 502 }));
      }),
      onAudioPlay: (el) => {
        if (el.src.startsWith('data:')) return Promise.resolve();
        played.push(el.src);
        return finishMockMediaPlayback(el, () => {
          el.playbackRate = 1;
          el.preservesPitch = false;
        });
      },
    },
    async (ctx) => {
      const options = { text: '超', lessonCharacter: true, voice: 'male', rate: 0.75 };
      await playMandarinAudio(options);
      assert.deepEqual(requests, [buildTtsAudioUrl('超', 'male')]);
      assert.deepEqual(played, [ctx.createdBlobUrls[0].url]);
      await playMandarinAudio(options);
      assert.equal(requests.length, 2);
      assert.equal(played[1], '/mandarin/36229.mp3');
      ctx.navigator.onLine = false;
      await playMandarinAudio(options);
      assert.equal(requests.length, 2);
      assert.equal(played[2], '/mandarin/36229.mp3');
      await playMandarinAudio({
        ...options,
        voice: 'female',
        onStart: () => {
          const [, el] = ctx.audioInstances;
          rates.push([el.playbackRate, el.preservesPitch]);
        },
      });
      assert.equal(played[3], '/mandarin/36229.mp3');
      assert.deepEqual(rates, [[0.75, true]]);
      assert.deepEqual(ctx.speechCalls, []);
    }
  );
});

test('/api/tts validates text, voice, method, and escapes SSML in plain text', async () => {
  assert.equal(IOS_TTS_MAX_CHARS, TTS_MAX_TEXT_LENGTH);
  const ok = parseTtsQuery(
    new URLSearchParams({ text: '  你好\n世界  ', voice: 'male', v: TTS_API_VERSION })
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.text, '你好 世界');
  assert.equal(ok.voiceName, TTS_VOICES.male);
  assert.equal(
    parseTtsQuery(new URLSearchParams({ text: '', voice: 'female', v: TTS_API_VERSION })).error,
    'missing_text'
  );
  assert.equal(
    parseTtsQuery(
      new URLSearchParams({
        text: 'a'.repeat(TTS_MAX_TEXT_LENGTH + 1),
        voice: 'female',
        v: TTS_API_VERSION,
      })
    ).error,
    'text_too_long'
  );
  assert.equal(
    parseTtsQuery(new URLSearchParams({ text: '，。！', voice: 'female', v: TTS_API_VERSION })).error,
    'unsupported_text'
  );
  assert.equal(
    parseTtsQuery(new URLSearchParams({ text: '你好', voice: 'evil', v: TTS_API_VERSION })).error,
    'invalid_voice'
  );
  assert.equal(
    parseTtsQuery(new URLSearchParams({ text: '你好', voice: 'female' })).error,
    'invalid_version'
  );
  assert.equal(
    parseTtsQuery(new URLSearchParams({ text: '你好', voice: 'female', v: '1' })).error,
    'invalid_version'
  );
  assert.equal(
    parseTtsQuery(new URLSearchParams({ text: '你好', voice: 'female', v: TTS_API_VERSION, extra: '1' }))
      .error,
    'invalid_params'
  );
  assert.equal(
    parseTtsQuery(new URLSearchParams('text=a&text=b&voice=female&v=1')).error,
    'invalid_params'
  );
  assert.equal(
    escapeSsmlText('<voice name="x">&</voice>'),
    '&lt;voice name=&quot;x&quot;&gt;&amp;&lt;/voice&gt;'
  );

  const call = async (method, url) => {
    const res = {
      statusCode: 0,
      headers: {},
      body: '',
      setHeader(k, v) {
        this.headers[k] = v;
      },
      end(body) {
        this.body = String(body ?? '');
      },
    };
    await ttsHandler({ method, url }, res);
    return res;
  };
  const post = await call('POST', '/api/tts?text=hi&voice=female');
  assert.equal(post.statusCode, 405);
  assert.equal(post.headers.Allow, 'GET, HEAD');
  const bad = await call('GET', `/api/tts?text=%E4%BD%A0%E5%A5%BD&voice=evil&v=${TTS_API_VERSION}`);
  assert.equal(bad.statusCode, 400);
  assert.equal(JSON.parse(bad.body).error, 'invalid_voice');
  assert.equal(bad.headers['Cache-Control'], 'no-store');
  const tooLong = await call(
    'GET',
    `/api/tts?text=${'a'.repeat(TTS_MAX_TEXT_LENGTH + 1)}&voice=female&v=${TTS_API_VERSION}`
  );
  assert.equal(tooLong.statusCode, 400);
  assert.equal(JSON.parse(tooLong.body).error, 'text_too_long');
  const junk = await call(
    'GET',
    `/api/tts?text=%E4%BD%A0%E5%A5%BD&voice=female&v=${TTS_API_VERSION}&cachebust=1`
  );
  assert.equal(junk.statusCode, 400);
  assert.equal(JSON.parse(junk.body).error, 'invalid_params');
  assert.equal(junk.headers['Cache-Control'], 'no-store');
  const stale = await call('GET', '/api/tts?text=%E4%BD%A0%E5%A5%BD&voice=female&v=old');
  assert.equal(stale.statusCode, 400);
  assert.equal(JSON.parse(stale.body).error, 'invalid_version');
});

test('parseByteRange handles single byte ranges and ignores unsupported syntax', () => {
  assert.deepEqual(parseByteRange('bytes=0-1', 256), { kind: 'partial', start: 0, end: 1 });
  assert.deepEqual(parseByteRange('bytes=10-', 256), { kind: 'partial', start: 10, end: 255 });
  assert.deepEqual(parseByteRange('bytes=-16', 256), { kind: 'partial', start: 240, end: 255 });
  assert.deepEqual(parseByteRange('Bytes=250-1000', 256), { kind: 'partial', start: 250, end: 255 });
  assert.deepEqual(parseByteRange('bytes=-300', 256), { kind: 'partial', start: 0, end: 255 });
  for (const header of [undefined, '', 'items=0-1', 'bytes=-', 'bytes=a-1', 'bytes=0-1,10-20']) {
    assert.deepEqual(parseByteRange(header, 256), { kind: 'full' }, String(header));
  }
  for (const header of ['bytes=256-', 'bytes=7-5', 'bytes=-0']) {
    assert.deepEqual(parseByteRange(header, 256), { kind: 'unsatisfiable' }, header);
  }
  assert.deepEqual(parseByteRange('bytes=0-1', 0), { kind: 'unsatisfiable' });
  assert.deepEqual(parseByteRange('bytes=-1', -1), { kind: 'unsatisfiable' });
});

test('/api/tts serves exact byte ranges and HEAD headers for Edge neural audio', async (t) => {
  const source = `
    import { Readable } from 'node:stream';
    export const OUTPUT_FORMAT = { AUDIO_24KHZ_48KBITRATE_MONO_MP3: 'mp3' };
    export class MsEdgeTTS {
      async setMetadata() {}
      toStream() {
        return { audioStream: Readable.from([Buffer.from(Array.from({ length: 256 }, (_, i) => i))]) };
      }
      close() {}
    }
  `;
  const moduleUrl = `data:text/javascript,${encodeURIComponent(source)}`;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      return specifier === 'msedge-tts'
        ? { url: moduleUrl, shortCircuit: true }
        : nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const azureKey = process.env.AZURE_SPEECH_KEY;
  delete process.env.AZURE_SPEECH_KEY;
  t.after(() => {
    if (azureKey !== undefined) process.env.AZURE_SPEECH_KEY = azureKey;
  });

  const audio = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  const call = async (method, headers, expectedPinyin) => {
    const qs = new URLSearchParams({ text: '漂亮', voice: 'female', v: TTS_API_VERSION });
    if (expectedPinyin) qs.set('pinyin', expectedPinyin);
    const res = {
      headers: {},
      setHeader(key, value) {
        this.headers[key] = value;
      },
      end(body) {
        this.body = body;
      },
    };
    await ttsHandler({ method, url: `/api/tts?${qs}`, headers }, res);
    assert.equal(res.headers['Accept-Ranges'], 'bytes');
    return res;
  };

  for (const [header, start, end, expectedPinyin] of [
    ['bytes=0-1', 0, 1],
    ['bytes=0-1', 0, 1, 'piàoliang'],
    ['bytes=10-', 10, 255],
    ['bytes=-16', 240, 255],
  ]) {
    const res = await call('GET', { range: header }, expectedPinyin);
    assert.equal(res.statusCode, 206);
    assert.equal(res.headers['Content-Type'], 'audio/mpeg');
    assert.equal(res.headers['Content-Range'], `bytes ${start}-${end}/256`);
    assert.equal(res.headers['Content-Length'], String(end - start + 1));
    assert.equal(res.headers['X-TTS-Cacheable'], expectedPinyin ? '0' : '1');
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.deepEqual(res.body, audio.subarray(start, end + 1));
  }

  const unsatisfiable = await call('GET', { Range: 'bytes=256-' });
  assert.equal(unsatisfiable.statusCode, 416);
  assert.equal(unsatisfiable.headers['Content-Range'], 'bytes */256');
  assert.equal(unsatisfiable.headers['Cache-Control'], 'no-store');
  assert.equal(unsatisfiable.body, undefined);

  const full = await call('GET');
  assert.equal(full.statusCode, 200);
  assert.equal(full.headers['Content-Type'], 'audio/mpeg');
  assert.equal(full.headers['Content-Length'], '256');
  assert.equal(full.headers['Content-Range'], undefined);
  assert.equal(full.headers['Cache-Control'], 'public, max-age=31536000, s-maxage=31536000, immutable');
  assert.deepEqual(full.body, audio);
  const head = await call('HEAD');
  assert.equal(head.statusCode, 200);
  assert.deepEqual(head.headers, full.headers);
  assert.equal(head.body, undefined);

  const headRange = await call('HEAD', { Range: 'bytes=0-1' });
  assert.equal(headRange.statusCode, 206);
  assert.equal(headRange.headers['Content-Range'], 'bytes 0-1/256');
  assert.equal(headRange.headers['Content-Length'], '2');
  assert.equal(headRange.body, undefined);
});

test('iOS TTS routing: Vercel serves mandarin/api directly and PWA caches /api/tts clips', () => {
  const vercel = JSON.parse(read('vercel.json'));
  const rewriteSource = vercel.rewrites[0].source;
  assert.ok(rewriteSource.includes('mandarin/'), 'SPA rewrite must not swallow /mandarin/*.mp3');
  assert.ok(rewriteSource.includes('api/'), 'SPA rewrite must not swallow /api/tts');
  assert.ok(
    vercel.headers.some((h) => h.source === '/mandarin/(.*)'),
    'bundled mandarin clips should be immutable-cached'
  );
  const vite = read('vite.config.ts');
  assert.ok(vite.includes('/\\/api\\/tts\\?/'), 'PWA should runtime-cache /api/tts MP3s');
  assert.ok(vite.includes('tts-audio-cache-v3'));
  assert.ok(vite.includes('/^\\/mandarin\\//'), 'navigate fallback should exclude mandarin clips');
});

test('PWA update banner checks registration on foreground resume at most once per minute', async () => {
  const { build } = await import('vite');
  const [{ output: [{ code }] }] = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('../src/components/PwaUpdateBanner.tsx', import.meta.url)),
        formats: ['cjs'],
      },
      rolldownOptions: {
        external: ['react', 'react/jsx-runtime', 'lucide-react', 'virtual:pwa-register/react'],
      },
    },
  });
  const window = createEventTarget();
  const document = Object.assign(createEventTarget(), { visibilityState: 'visible' });
  const exports = {};
  let now = 0;
  let onRegisteredSW;
  let cleanup;
  let updates = 0;
  runInNewContext(code, {
    exports,
    module: { exports },
    window,
    document,
    Date: { now: () => now },
    require(id) {
      if (id === 'react') {
        return {
          useRef: (current) => ({ current }),
          useEffect: (effect) => { cleanup = effect(); },
        };
      }
      if (id === 'virtual:pwa-register/react') {
        return {
          useRegisterSW(options) {
            onRegisteredSW = options.onRegisteredSW;
            return { needRefresh: [false, () => {}] };
          },
        };
      }
      assert.ok(['lucide-react', 'react/jsx-runtime'].includes(id), id);
      return {};
    },
  });
  assert.equal(exports.PwaUpdateBanner({}), null);
  window.dispatchEvent({ type: 'focus' });
  assert.equal(updates, 0);
  onRegisteredSW('/sw.js', {
    update() {
      updates += 1;
      return Promise.reject(new Error('offline'));
    },
  });

  document.visibilityState = 'hidden';
  document.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(updates, 0);
  document.visibilityState = 'visible';
  document.dispatchEvent({ type: 'visibilitychange' });
  window.dispatchEvent({ type: 'focus' });
  assert.equal(updates, 1);

  now = 59_999;
  window.dispatchEvent({ type: 'focus' });
  assert.equal(updates, 1);
  now = 60_000;
  window.dispatchEvent({ type: 'focus' });
  document.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(updates, 2);

  cleanup();
  assert.equal(window.listenerCount('focus'), 0);
  assert.equal(document.listenerCount('visibilitychange'), 0);
  now = 120_000;
  window.dispatchEvent({ type: 'focus' });
  assert.equal(updates, 2);
});

test('Astra #2: Workbox caches only explicitly verified TTS responses', async (t) => {
  const vite = read('vite.config.ts');
  const rule = /cacheName: 'tts-audio-cache-v3'[\s\S]*?cacheableResponse: (\{[^\n]+\})/.exec(vite);
  assert.ok(rule, 'use the actual TTS runtime cache rule');
  const config = runInNewContext('(' + rule[1] + ')');
  const restoreGlobals = ['self', 'location'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  Object.defineProperty(globalThis, 'self', { configurable: true, value: { __WB_DISABLE_DEV_LOGS: true } });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL('https://example.test') });
  t.after(() => {
    for (const [key, descriptor] of restoreGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const { CacheableResponse } = await import('workbox-cacheable-response/CacheableResponse.js');
  const policy = new CacheableResponse(config);
  assert.equal(policy.isResponseCacheable(new Response(null, {
    status: 200, headers: { 'Cache-Control': 'no-store', 'X-TTS-Cacheable': '0' },
  })), false);
  assert.equal(policy.isResponseCacheable(new Response(null, { status: 200 })), false);
  assert.equal(policy.isResponseCacheable(new Response(null, {
    status: 200, headers: { 'X-TTS-Cacheable': '1' },
  })), true);
});
