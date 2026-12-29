import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  __resetAudioStateForTests,
  AUDIO_ERROR_EVENT,
  BUNDLED_POLYPHONE_CHARS,
  canUseBundledCharacterClip,
  configurePlaybackAudioSession,
  createShadowingRecorder,
  createSilentWavDataUri,
  initMobileAudioLifecycle,
  playMandarinAudio,
  preparePlaybackAudioElement,
  stopAllAudio,
  unlockMobileAudio,
} from '../src/lib/audio.ts';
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

  class MockAudio {
    constructor(src = '') {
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
      this.attrs = {};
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
    globalThis.URL = {
      ...originals.URL,
      createObjectURL: () => 'blob:mock-url',
      revokeObjectURL: () => {},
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
    async () => {
      const rec = createShadowingRecorder();
      const startPromise = rec.start();
      // Pending getUserMedia already holds ownership in 'play-and-record'.
      assert.equal(session.type, 'play-and-record');
      assert.equal(configurePlaybackAudioSession('playback'), false);
      assert.equal(session.type, 'play-and-record');

      resolveGUM(stream);
      await startPromise;
      assert.equal(session.type, 'play-and-record');
      assert.equal(configurePlaybackAudioSession('playback'), false);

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
      onAudioPlay: () => Promise.resolve(),
      onSpeak: () => {},
    },
    async (ctx) => {
      // Pre-unlock so unlock silent pulse doesn't race with our assertions.
      unlockMobileAudio();
      await new Promise((r) => setTimeout(r, 5));

      const p1 = playMandarinAudio({ text: '你好', voice: 'female' });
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
      onAudioPlay: () => Promise.resolve(),
      onSpeak: (utt) => {
        setTimeout(() => utt.onerror?.({ error: 'not-allowed' }), 5);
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
    }
  );
});

test('stopAllAudio stops keepalive immediately on cancel', async () => {
  await withMockBrowser(
    {
      disableAudioContext: true,
      onAudioPlay: () => Promise.resolve(),
      onSpeak: () => {},
    },
    async (ctx) => {
      unlockMobileAudio();
      await new Promise((r) => setTimeout(r, 5));
      const p = playMandarinAudio({ text: '写字', voice: 'female' });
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
      if (rejectNextUnlock && !this.loop) {
        rejectNextUnlock = false;
        return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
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
