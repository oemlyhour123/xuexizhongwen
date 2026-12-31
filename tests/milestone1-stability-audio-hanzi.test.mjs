import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Rating, State } from 'ts-fsrs';
import {
  createInitialRecord,
  createKnownFsrsCard,
  gradeRecord,
  gradeWritingRecord,
  promoteCardToKnownPreservingSchedule,
} from '../src/lib/fsrs.ts';
import {
  commitReviewGrade,
  db,
  DEFAULT_SETTINGS,
  getTrackRevisionFingerprint,
  migrateOrphanLexemeRecords,
  recordHanziDrillStage,
} from '../src/lib/db.ts';
import {
  advanceReviewSession,
  createReviewSession,
  getCurrentSessionItem,
  getLocalDayKey,
  getReviewSessionLifecycle,
  makeSessionItemKey,
  syncSessionWithTime,
} from '../src/lib/reviewSession.ts';
import { buildClozeChoices, sanitizePromptGloss } from '../src/lib/focusReview.ts';
import { validateRemoteSyncSnapshot } from '../src/lib/supabaseSync.ts';
import { LEXEME_MAP } from '../src/data/curriculum.ts';
import {
  computeHanziMastery,
  deriveHanziDrillProgress,
  isHanziStageLog,
  isRecognitionMastered,
  isWritingMastered,
  makeHanziStageLogKey,
  parseHanziStageLogKey,
} from '../src/lib/hanziGuidedPractice.ts';
import {
  mergeHanziDrillProgress,
  mergeStudyRecords,
  mergeSyncSnapshots,
  reconcileHanziDrillFromLogs,
} from '../src/lib/syncMerge.ts';
import { isValidHanziDrillProgress } from '../src/lib/backupValidation.ts';
import { computeStudyDataSummary } from '../src/lib/studyDataSummary.ts';
import {
  __resetAudioStateForTests,
  AUDIO_ERROR_EVENT,
  BUNDLED_POLYPHONE_CHARS,
  buildIosCharacterCandidates,
  buildTtsAudioUrl,
  canUseBundledCharacterClip,
  pickZhVoiceFromList,
  playMandarinAudio,
  TTS_API_PATH,
  TTS_CACHE_VERSION,
} from '../src/lib/audio.ts';
import ttsHandler, {
  parseTtsQuery,
  sanitizeTtsPinyin,
  synthesizeSpeechWithMeta,
  toAzureSapiPinyin,
  TTS_API_VERSION,
  TTS_MAX_PINYIN_LENGTH,
  TTS_SYNTHESIS_TIMEOUT_MS,
  TTS_VOICES,
} from '../api/tts.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('P0.5: review canvas keys scope attempts to a card occurrence, exercise mode, and canvas role', () => {
  const review = read('src/pages/ReviewPage.tsx');
  assert.match(review, /key=\{`\$\{currentEntry\.item\.key\}::\$\{cardOccurrence\}`\} className="focus-practice-stage/);
  const canvases = [...review.matchAll(/<StrokeQuizCanvas\b([\s\S]*?)\/>/g)];
  assert.ok(canvases.length > 1);
  const roles = canvases.map(([, props]) => {
    assert.match(props, /\bword=\{lexeme\.word\}/);
    const role = props.match(/key=\{`\$\{currentEntry\.item\.key\}::\$\{cardOccurrence\}::\$\{exerciseMode\}::([\w-]+)`\}/);
    assert.ok(role, 'Every canvas needs a card, occurrence, exercise mode, and role key');
    return role[1];
  });
  assert.equal(new Set(roles).size, roles.length);

  const canvas = read('src/components/StrokeQuizCanvas.tsx');
  assert.match(canvas, /identityKey = `\$\{props\.word\}::\$\{props\.mode \?\? 'recall'\}::\$\{\s*props\.examMode/);
  assert.match(canvas, /<StrokeQuizCanvasInner key=\{identityKey\}/);
  assert.match(canvas, /attemptsRef = useRef<CharacterAttempt\[\]>\(createCharacterAttempts\(chars\)\)/);
  for (const field of ['charIndex', 'strokeNum', 'totalMistakes', 'hintsUsed']) {
    assert.match(canvas, new RegExp(`\\[${field}, \\w+\\] = useState\\(0\\)`));
  }
  assert.match(canvas, /completedRef = useRef\(false\)/);
  assert.match(canvas, /previousHintRef = useRef\(externalHintSignal\)/);
  assert.match(canvas, /runIdRef\.current \+= 1;\s*hostRef\.current\?\.dispose\(\)/);
  assert.match(canvas, /if \(hostRef\.current !== host\) return;\s*if \(runId === runIdRef\.current\)/);
  assert.match(canvas, /runIdRef\.current \+= 1;\s*recalibrateQuizRef\.current = null;\s*hostRef\.current\?\.cancel\(\)/);
  assert.match(canvas, /if \(timer !== null\) window\.clearTimeout\(timer\);\s*observer\.disconnect\(\)/);
  assert.match(canvas, /onComplete: \(\) => \{\s*if \(runId !== runIdRef\.current \|\| completedRef\.current\) return/);
});

/* -------------------------------------------------------------------------- */
/* Mock Edge TTS so Azure->Edge fallback can be exercised without networking.  */
/* -------------------------------------------------------------------------- */

const edgeMock = { calls: [], fail: false, audioBytes: 256 };
globalThis.__edgeTtsMock = edgeMock;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'msedge-tts') {
      return { url: 'zhongwen5-test:msedge-tts', shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'zhongwen5-test:msedge-tts') {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          import { EventEmitter } from 'node:events';
          export const OUTPUT_FORMAT = Object.freeze({
            AUDIO_24KHZ_48KBITRATE_MONO_MP3: 'audio-24khz-48kbitrate-mono-mp3',
          });
          export class MsEdgeTTS {
            constructor(opts) { this.opts = opts; }
            setMetadata(voiceName, format) {
              globalThis.__edgeTtsMock.calls.push({ voiceName, format, opts: this.opts });
              return Promise.resolve();
            }
            toStream(text) {
              globalThis.__edgeTtsMock.calls.push({ text, opts: this.opts });
              const audioStream = new EventEmitter();
              const metadataStream = new EventEmitter();
              setImmediate(() => {
                if (globalThis.__edgeTtsMock.fail) {
                  audioStream.emit('error', new Error('edge_mock_failure'));
                  return;
                }
                audioStream.emit(
                  'data',
                  Buffer.alloc(globalThis.__edgeTtsMock.audioBytes ?? 256, 7)
                );
                audioStream.emit('end');
              });
              return { audioStream, metadataStream };
            }
            close() {}
          }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

function resetEdgeMock() {
  edgeMock.calls = [];
  edgeMock.fail = false;
  edgeMock.audioBytes = 256;
}

function makeAzureResponse(bytes = 256) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => null },
    arrayBuffer: async () => Buffer.alloc(bytes, 3),
  };
}

function makeAzureFailure() {
  return {
    ok: false,
    status: 503,
    headers: { get: () => null },
    arrayBuffer: async () => Buffer.alloc(0),
  };
}

async function withAzureEnv(env, fn) {
  const prevKey = process.env.AZURE_SPEECH_KEY;
  const prevRegion = process.env.AZURE_SPEECH_REGION;
  if (env.key === undefined) delete process.env.AZURE_SPEECH_KEY;
  else process.env.AZURE_SPEECH_KEY = env.key;
  if (env.region === undefined) delete process.env.AZURE_SPEECH_REGION;
  else process.env.AZURE_SPEECH_REGION = env.region;
  try {
    return await fn();
  } finally {
    if (prevKey === undefined) delete process.env.AZURE_SPEECH_KEY;
    else process.env.AZURE_SPEECH_KEY = prevKey;
    if (prevRegion === undefined) delete process.env.AZURE_SPEECH_REGION;
    else process.env.AZURE_SPEECH_REGION = prevRegion;
  }
}

async function withMockFetch(fetchImpl, fn) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return fetchImpl(url, init);
  };
  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = original;
  }
}

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(chunk) {
      this.body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk ?? '');
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 1A — Session stability, pinning, and stale-record handling                  */
/* -------------------------------------------------------------------------- */

test('1A: a due requeue never preempts the pinned card on screen', () => {
  const now = new Date(2026, 5, 1, 12, 0, 0);
  const record = (id) => createInitialRecord(id, now, 'recognize');
  const recordMap = new Map([
    ['a', record('a')],
    ['b', record('b')],
    ['c', record('c')],
  ]);
  const item = (id, track = 'recognition') => ({
    key: makeSessionItemKey(id, track),
    lexemeId: id,
    track,
  });
  const pinned = item('a');
  const session = {
    mode: 'unified',
    dayKey: getLocalDayKey(now),
    items: [pinned, item('b')],
    completedKeys: [],
    requeued: [{ item: item('c'), dueAt: now.getTime() - 1000 }],
    initialTotal: 3,
    nextDueAt: now.getTime() - 1000,
  };

  const synced = syncSessionWithTime(session, recordMap, now, undefined, pinned.key);
  assert.deepEqual(
    synced.items.map((entry) => entry.lexemeId),
    ['a', 'c', 'b'],
    'pinned card stays first while the due requeue is promoted behind it'
  );
  assert.equal(
    getCurrentSessionItem(session, recordMap, now, undefined, pinned.key)?.item.key,
    pinned.key
  );

  // Even if the pinned card itself is in requeued and due, it is not promoted/duplicated.
  const withPinnedRequeue = {
    ...session,
    requeued: [
      { item: pinned, dueAt: now.getTime() - 1000 },
      { item: item('c'), dueAt: now.getTime() - 1000 },
    ],
  };
  const synced2 = syncSessionWithTime(withPinnedRequeue, recordMap, now, undefined, pinned.key);
  assert.equal(synced2.items[0].key, pinned.key);
  assert.equal(synced2.items.filter((entry) => entry.key === pinned.key).length, 1);
  assert.ok(
    synced2.requeued.some((entry) => entry.item.key === pinned.key),
    'the pinned card keeps its waiting entry instead of being promoted ahead of itself'
  );
});

test('1A: stale records never resurrect an empty session; finished stays finished until next batch', () => {
  const now = new Date(2026, 5, 1, 12, 0, 0);
  const record = (id) => createInitialRecord(id, now, 'recognize');
  const recordMap = new Map([
    ['a', record('a')],
    ['b', record('b')],
  ]);
  const item = (id) => ({
    key: makeSessionItemKey(id, 'recognition'),
    lexemeId: id,
    track: 'recognition',
  });
  const staleSession = {
    mode: 'unified',
    dayKey: getLocalDayKey(now),
    items: [item('a'), item('b')],
    completedKeys: [],
    requeued: [],
    initialTotal: 2,
    nextDueAt: null,
  };

  const emptyMap = new Map();
  const synced = syncSessionWithTime(staleSession, emptyMap, now);
  assert.equal(synced.items.length, 0, 'stale planned items must be dropped, not resurrected');
  assert.equal(synced.requeued.length, 0);
  assert.equal(getCurrentSessionItem(staleSession, emptyMap, now), null);
  assert.equal(
    getReviewSessionLifecycle(staleSession, emptyMap, now),
    'finished',
    'a session whose records vanished is finished, never initial-empty'
  );

  const initialEmpty = { ...staleSession, items: [], initialTotal: 0 };
  assert.equal(getReviewSessionLifecycle(initialEmpty, emptyMap, now), 'initial-empty');

  const completed = {
    ...staleSession,
    items: [],
    completedKeys: [item('a').key, item('b').key],
  };
  assert.equal(getReviewSessionLifecycle(completed, recordMap, now), 'finished');

  const waiting = {
    ...staleSession,
    items: [],
    requeued: [{ item: item('a'), dueAt: now.getTime() + 60_000 }],
  };
  assert.equal(getReviewSessionLifecycle(waiting, recordMap, now), 'waiting');

  const fresh = createReviewSession(
    [record('a')],
    { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 },
    'recognize',
    now
  );
  assert.ok(fresh.initialTotal > 0, 'only an explicit new batch rebuilds a finished session');

  const reviewSrc = read('src/pages/ReviewPage.tsx');
  assert.match(
    reviewSrc,
    /if \(lifecycle === 'initial-empty' && synced\.items\.length === 0/,
    'auto-rebuild is gated on initial-empty only'
  );
  assert.match(reviewSrc, /\{sessionLifecycle === 'finished' && \(/);
  assert.match(reviewSrc, /Start next batch/);
  assert.match(reviewSrc, /onClick=\{\(\) => rebuildSession\(sessionMode, new Date\(\)\)\}/);
  assert.match(reviewSrc, /pinnedKeyRef\.current = currentEntry\?\.item\.key \?\? null/);
});

/* -------------------------------------------------------------------------- */
/* 1A — Track fingerprints, track isolation, atomic grading contract           */
/* -------------------------------------------------------------------------- */

test('1A: track fingerprints isolate recognition from writing and change only on their own track', () => {
  const now = new Date('2026-01-01T00:00:00.000Z');
  const base = createInitialRecord('c-行', now, 'recognize');
  assert.equal(getTrackRevisionFingerprint(undefined, 'recognition'), 'recognition|missing');
  assert.equal(getTrackRevisionFingerprint(null, 'writing'), 'writing|missing');

  const recognitionGraded = gradeRecord(base, Rating.Good, now, 0.88).updated;
  const bothTracks = gradeWritingRecord(
    recognitionGraded,
    Rating.Good,
    new Date(now.getTime() + 1000),
    0.88
  ).updated;
  const recFp = getTrackRevisionFingerprint(bothTracks, 'recognition');
  const writeFp = getTrackRevisionFingerprint(bothTracks, 'writing');

  // A writing review must not invalidate a rendered recognition card.
  const writingChanged = gradeWritingRecord(
    bothTracks,
    Rating.Again,
    new Date(now.getTime() + 2000),
    0.88
  ).updated;
  assert.equal(getTrackRevisionFingerprint(writingChanged, 'recognition'), recFp);
  assert.notEqual(getTrackRevisionFingerprint(writingChanged, 'writing'), writeFp);

  // A recognition review must not invalidate a rendered writing card.
  const writingAfter = getTrackRevisionFingerprint(writingChanged, 'writing');
  const recognitionChanged = gradeRecord(
    writingChanged,
    Rating.Easy,
    new Date(now.getTime() + 3000),
    0.88
  ).updated;
  assert.equal(getTrackRevisionFingerprint(recognitionChanged, 'writing'), writingAfter);
  assert.notEqual(
    getTrackRevisionFingerprint(recognitionChanged, 'recognition'),
    getTrackRevisionFingerprint(writingChanged, 'recognition')
  );

  // Fingerprints are stable across equivalent serialized Date/string card shapes.
  const serialized = {
    ...bothTracks,
    fsrsCard: {
      ...bothTracks.fsrsCard,
      due: bothTracks.fsrsCard.due.toISOString(),
      last_review: bothTracks.fsrsCard.last_review?.toISOString(),
    },
  };
  assert.equal(getTrackRevisionFingerprint(serialized, 'recognition'), recFp);

  const dbSrc = read('src/lib/db.ts');
  const commitStart = dbSrc.indexOf('export async function commitReviewGrade');
  const commitEnd = dbSrc.indexOf('export async function recordStrokePracticeResult');
  const commitSrc = dbSrc.slice(commitStart, commitEnd);
  assert.match(commitSrc, /db\.transaction\('rw', \[db\.studyRecords, db\.reviewLogs\]/);
  assert.match(commitSrc, /currentFingerprint !== input\.expectedFingerprint/);
  assert.match(commitSrc, /ok: false,\s*conflict: true/);
  const conflictIdx = commitSrc.indexOf('currentFingerprint !== input.expectedFingerprint');
  const putIdx = commitSrc.indexOf('db.studyRecords.put(updated)');
  assert.ok(conflictIdx !== -1 && putIdx !== -1 && conflictIdx < putIdx, 'conflict returns before any write');
  assert.match(commitSrc, /input\.track === 'writing'\s*\?\s*gradeWritingRecord/);
  assert.match(commitSrc, /db\.reviewLogs\.add\(/);

  const reviewSrc = read('src/pages/ReviewPage.tsx');
  assert.match(reviewSrc, /const expectedFingerprint = currentEntry\?\.item\.expectedFingerprint/);
  assert.match(reviewSrc, /commitReviewGrade\(\{[\s\S]*?expectedFingerprint,/);
  assert.match(reviewSrc, /const currentCardIdentity[\s\S]*?currentEntry\.item\.expectedFingerprint/);
  assert.match(reviewSrc, /useLayoutEffect\(\(\) => \{\s*setRevealed\(false\);[\s\S]*?currentCardIdentity/);
  assert.match(reviewSrc, /const result = await commitReviewGrade\(/);
  assert.match(reviewSrc, /sessionGenerationRef\.current \+= 1/);
  assert.match(reviewSrc, /gradingRef\.current = false;\s*setIsGrading\(false\);/);
});

/* -------------------------------------------------------------------------- */
/* 1B — Cloze choices for every lexeme                                         */
/* -------------------------------------------------------------------------- */

test('1B: buildClozeChoices covers all 1007 lexemes with 418 sentence-cloze and 589 meaning-pick', () => {
  const all = [...LEXEME_MAP.values()];
  assert.equal(all.length, 1007);
  const counts = { 'sentence-cloze': 0, 'meaning-pick': 0, 'reveal-only': 0 };
  let invalid = 0;
  const hanziOnly = /^\p{Script=Han}+$/u;
  const meaning = (entry) => sanitizePromptGloss(entry.gloss, entry, 'recall')
    .normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  for (const lexeme of all) {
    const choice = buildClozeChoices(lexeme);
    counts[choice.mode] += 1;
    assert.equal(choice.correctLexemeId, lexeme.lexemeId, `${lexeme.word}: correct id`);
    assert.equal(choice.answerWord, lexeme.word.normalize('NFC'), `${lexeme.word}: answer word`);
    assert.equal(choice.answerPinyin, lexeme.pinyin, `${lexeme.word}: answer pinyin`);
    assert.equal(choice.answerGloss, lexeme.gloss, `${lexeme.word}: answer gloss`);
    assert.ok(choice.prompt.length > 0, `${lexeme.word}: prompt must not be empty`);

    if (choice.mode === 'reveal-only') {
      assert.equal(choice.options.length, 0);
      invalid += 1;
      continue;
    }
    assert.equal(choice.options.length, 4, `${lexeme.word}: must have four options`);
    assert.equal(
      new Set(choice.options.map((option) => option.word)).size,
      4,
      `${lexeme.word}: options must be distinct`
    );
    assert.equal(
      choice.options.filter((option) => option.isCorrect).length,
      1,
      `${lexeme.word}: exactly one correct option`
    );
    const correct = choice.options.find((option) => option.lexemeId === choice.correctLexemeId);
    assert.ok(correct && correct.isCorrect, `${lexeme.word}: correct option present`);
    for (const option of choice.options) {
      if (option.isCorrect) {
        // The correct option is always the canonical answer word, even for
        // patterns like 一……就…… whose written form includes punctuation.
        assert.equal(option.word, choice.answerWord);
      } else {
        assert.ok(hanziOnly.test(option.word), `${lexeme.word}: non-Hanzi distractor ${option.word}`);
      }
      assert.ok(option.pinyin.length > 0);
      assert.ok(option.gloss.length > 0);
    }

    if (choice.mode === 'sentence-cloze') {
      assert.equal(choice.isSentenceCloze, true);
      assert.ok(choice.prompt.includes('____'), `${lexeme.word}: masked prompt has blank`);
      assert.ok(choice.sentence && choice.sentence.includes(lexeme.word), `${lexeme.word}: full sentence`);
      assert.ok(/\p{Script=Han}/u.test(choice.prompt), `${lexeme.word}: visible Hanzi context`);
    } else {
      assert.equal(choice.mode, 'meaning-pick');
      assert.equal(choice.isSentenceCloze, false);
      assert.equal(choice.sentence, undefined);
      assert.ok(choice.prompt.startsWith(sanitizePromptGloss(lexeme.gloss, lexeme, 'recall')));
      for (const option of choice.options.filter(({ isCorrect }) => !isCorrect)) {
        assert.notEqual(meaning(LEXEME_MAP.get(option.lexemeId)), meaning(lexeme), lexeme.word);
      }
      assert.ok(!hanziOnly.test(choice.prompt), `${lexeme.word}: meaning prompt must not leak a Hanzi answer`);
    }
  }

  assert.deepEqual(counts, { 'sentence-cloze': 418, 'meaning-pick': 589, 'reveal-only': 0 });
  assert.equal(invalid, 0);
  for (const [word, maskedCompound] of [['经', '已____'], ['已', '____经'], ['葡', '____萄'], ['萄', '葡____']]) {
    const entry = all.find((lexeme) => lexeme.word === word && buildClozeChoices(lexeme).mode === 'meaning-pick');
    assert.ok(entry, word);
    assert.ok(buildClozeChoices(entry).prompt.includes(maskedCompound), word);
  }
});

test('1B: unsuitable examples fall back to meaning-pick and 漂亮 stays sentence-cloze', () => {
  const byWord = (word) => [...LEXEME_MAP.values()].find((entry) => entry.word === word);
  for (const word of ['先生', '吃惊', '一……就……', '哈']) {
    const lexeme = byWord(word);
    assert.ok(lexeme, `missing lexeme ${word}`);
    const choice = buildClozeChoices(lexeme);
    assert.equal(choice.mode, 'meaning-pick', `${word} should use meaning-pick`);
    assert.equal(choice.isSentenceCloze, false);
    assert.equal(choice.options.length, 4);
    assert.equal(choice.prompt, sanitizePromptGloss(lexeme.gloss, lexeme, 'recall'));
    assert.ok(!choice.options.some((option) => option.word === word && option.lexemeId !== lexeme.lexemeId));
  }

  const pretty = byWord('漂亮');
  assert.ok(pretty);
  const prettyChoice = buildClozeChoices(pretty);
  assert.equal(prettyChoice.mode, 'sentence-cloze');
  assert.equal(prettyChoice.isSentenceCloze, true);
  assert.ok(prettyChoice.prompt.includes('____'));
  assert.ok(!prettyChoice.prompt.includes('漂亮'));

  // Tiny pools degrade to reveal-only instead of showing fewer than four choices.
  const tinyPool = buildClozeChoices(pretty, [pretty]);
  assert.equal(tinyPool.mode, 'reveal-only');
  assert.equal(tinyPool.options.length, 0);
  assert.equal(tinyPool.answerWord, pretty.word);
});

test('1B: the unrevealed 漂亮 cloze renders all four choices without the translation, readings or glosses', async () => {
  const { runnerImport } = await import('vite');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { module: { ReviewPage } } = await runnerImport('./src/pages/ReviewPage.tsx', {
    oxc: { jsx: { runtime: 'automatic' } },
  });
  const entry = LEXEME_MAP.get('w-piaoliang');
  const html = renderToStaticMarkup(createElement(ReviewPage, {
    records: [createInitialRecord(entry.lexemeId, new Date(Date.now() - 1000), 'cloze')],
    queueInfo: { reviewedTodayCount: 0 },
    settings: DEFAULT_SETTINGS,
  }));
  assert.ok(html.includes('我想买一个这么____的书包。'));
  assert.ok(!html.includes(entry.exampleEnglish));
  assert.doesNotMatch(html, /pretty|beautiful/i);
  for (const { word, pinyin, gloss } of buildClozeChoices(entry).options) {
    assert.ok(html.includes(word), word);
    assert.ok(!html.includes(pinyin), pinyin);
    assert.ok(!html.includes(gloss), gloss);
  }
});

test('1B: cloze Check is assessed while Show answer/Space is an unassessed reveal', () => {
  const reviewSrc = read('src/pages/ReviewPage.tsx');
  assert.match(reviewSrc, /const handleClozeCheck = \(\) => \{\s*if \(!selectedClozeChoice \|\| revealed\) return;\s*setClozeChecked\(true\);\s*revealAnswer\(true, true\);/);
  assert.match(
    reviewSrc,
    /const handleClozeShowAnswer = \(\) => \{\s*setSelectedClozeChoice\(null\);\s*setClozeChecked\(false\);\s*revealAnswer\(true, true\);/
  );
  assert.match(
    reviewSrc,
    /const checked = isPronunciation \? pronunciationChoice !== null : isTone\s*\?\s*selectedToneChoice !== null : isCloze\s*\?\s*clozeChecked\s*: produceCheck !== null && produceCheck\.status !== 'pinyin-unconverted'/
  );
  assert.match(reviewSrc, /if \(isCloze\) \{\s*setSelectedClozeChoice\(null\);\s*setClozeChecked\(false\);\s*\}\s*revealAnswer\(true, true\);/);
  assert.match(reviewSrc, /isCloze && !revealed && clozeChoiceSet && \/\^\[1-4\]\$\/\.test\(e\.key\)/);
  assert.match(reviewSrc, /if \(\(!isPronunciation && !isCloze\) \|\| revealed\) playManualReviewAudio\(\);/);
  assert.match(reviewSrc, /!isClozePreReveal &&/);
  assert.match(reviewSrc, /onClick=\{handleClozeCheck\}>Check<\/Button>/);
  assert.match(reviewSrc, /onClick=\{handleClozeShowAnswer\}>Show answer<\/Button>/);
  assert.match(reviewSrc, /mode === 'reveal-only' \|\| options\.length === 0/);
  assert.match(reviewSrc, /const isWrongChoice = revealed && clozeChecked && selected && !isAnswer;/);
});

/* -------------------------------------------------------------------------- */
/* 1C — Audio quarantine, voices, pinyin validation, Azure fallback            */
/* -------------------------------------------------------------------------- */

test('1C: all five quarantined MP3 polyphone groups are rejected for bundled clips', () => {
  const groups = [
    ['漂', '飘'],
    ['亮', '辆', '量'],
    ['什', '十', '实', '拾', '时', '石'],
    ['几', '机', '鸡'],
    ['息', '西'],
  ];
  for (const group of groups) {
    for (const ch of group) {
      assert.ok(BUNDLED_POLYPHONE_CHARS.has(ch), `${ch} must be quarantined`);
      assert.equal(canUseBundledCharacterClip(ch, { lessonCharacter: true }), false, ch);
      assert.equal(
        canUseBundledCharacterClip(ch, { lessonCharacter: true, expectedPinyin: 'piāo' }),
        false,
        `${ch} stays quarantined until its clip is reading-verified`
      );
    }
  }
  assert.deepEqual(buildIosCharacterCandidates('漂亮', { requireCompleteCoverage: false }), []);
  assert.deepEqual(buildIosCharacterCandidates('漂亮', { requireCompleteCoverage: true }), []);
  assert.equal(buildIosCharacterCandidates('超漂', { requireCompleteCoverage: true }).length, 0);
  assert.equal(buildIosCharacterCandidates('超漂', { requireCompleteCoverage: false }).length, 1);
});

test('1C: pickZhVoiceFromList prefers mainland zh-CN over a local zh-HK voice', () => {
  const voices = [
    { name: 'Sin-ji', lang: 'zh-HK', localService: true },
    { name: 'Mei-Jia', lang: 'zh-TW', localService: true },
    { name: 'Ting-Ting', lang: 'zh-CN', localService: false },
  ];
  assert.equal(pickZhVoiceFromList(voices, 'female')?.name, 'Ting-Ting');
  assert.equal(pickZhVoiceFromList(voices, 'male')?.name, 'Ting-Ting');

  // Within mainland Mandarin, local voices are preferred over remote ones.
  const mixedMainland = [
    { name: 'Xiaoxiao Online', lang: 'zh-CN', localService: false },
    { name: 'Yunxi Local', lang: 'zh-CN', localService: true },
  ];
  assert.equal(pickZhVoiceFromList(mixedMainland, 'female')?.name, 'Yunxi Local');
  assert.equal(pickZhVoiceFromList([{ name: 'English', lang: 'en-US', localService: true }], 'female'), null);
});

test('1C: /api/tts v2 validates pinyin and the client URL builder omits invalid hints', () => {
  assert.equal(TTS_API_VERSION, '2');
  assert.equal(TTS_CACHE_VERSION, '2');
  assert.equal(sanitizeTtsPinyin('  piàoliang  '), 'piàoliang');
  assert.equal(sanitizeTtsPinyin('piao4liang5'), 'piao4liang5');
  assert.equal(sanitizeTtsPinyin('nǚ ér'), 'nǚ ér');
  assert.equal(sanitizeTtsPinyin(''), null);
  assert.equal(sanitizeTtsPinyin(null), null);
  assert.equal(sanitizeTtsPinyin('1234'), null);
  assert.equal(sanitizeTtsPinyin('piào<script>'), null);
  assert.equal(sanitizeTtsPinyin('piào;drop'), null);
  assert.equal(sanitizeTtsPinyin('a'.repeat(TTS_MAX_PINYIN_LENGTH + 1)), null);

  const ok = parseTtsQuery(
    new URLSearchParams({
      text: '漂亮',
      voice: 'female',
      v: TTS_API_VERSION,
      pinyin: 'piàoliang',
    })
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.pinyin, 'piàoliang');
  assert.equal(ok.voiceName, TTS_VOICES.female);
  assert.equal(ok.expectedHanCount, 2);

  const numbered = parseTtsQuery(
    new URLSearchParams({ text: '漂亮', voice: 'male', v: TTS_API_VERSION, pinyin: 'piao4liang5' })
  );
  assert.equal(numbered.ok, true);
  assert.equal(numbered.pinyin, 'piao4liang5');
  assert.equal(numbered.voiceName, TTS_VOICES.male);

  const noPinyin = parseTtsQuery(
    new URLSearchParams({ text: '漂亮', voice: 'female', v: TTS_API_VERSION })
  );
  assert.equal(noPinyin.ok, true);
  assert.equal(noPinyin.pinyin, null);

  for (const bad of [
    { text: '漂亮', voice: 'female', v: TTS_API_VERSION, pinyin: 'piào<script>' },
    { text: '漂亮', voice: 'female', v: TTS_API_VERSION, pinyin: 'nǐ' },
    { text: '漂亮', voice: 'female', v: TTS_API_VERSION, pinyin: '1234' },
    { text: '漂亮', voice: 'female', v: TTS_API_VERSION, pinyin: 'a'.repeat(TTS_MAX_PINYIN_LENGTH + 1) },
    { text: 'hello', voice: 'female', v: TTS_API_VERSION, pinyin: 'nǐ hǎo' },
  ]) {
    const parsed = parseTtsQuery(new URLSearchParams(bad));
    assert.equal(parsed.ok, false, JSON.stringify(bad));
    assert.equal(parsed.status, 400);
    assert.equal(parsed.error, 'invalid_pinyin', JSON.stringify(bad));
  }

  const stale = parseTtsQuery(new URLSearchParams({ text: '漂亮', voice: 'female', v: '1' }));
  assert.equal(stale.ok, false);
  assert.equal(stale.error, 'invalid_version');

  const url = new URL(buildTtsAudioUrl('漂亮', 'female', 'piàoliang'), 'https://example.test');
  assert.equal(url.pathname, TTS_API_PATH);
  assert.equal(url.searchParams.get('v'), TTS_CACHE_VERSION);
  assert.equal(url.searchParams.get('pinyin'), 'piàoliang');
  const omitted = new URL(
    buildTtsAudioUrl('漂亮', 'female', 'piào<script>'),
    'https://example.test'
  );
  assert.equal(omitted.searchParams.has('pinyin'), false);
});

test('1C: Azure SAPI pinyin formatting handles toned, numbered, ü, and multi-syllable input', () => {
  assert.equal(toAzureSapiPinyin('piàoliang', 2), 'piao 4 liang 5');
  assert.equal(toAzureSapiPinyin('piao4liang5', 2), 'piao 4 liang 5');
  assert.equal(toAzureSapiPinyin('piao4 liang5', 2), 'piao 4 liang 5');
  assert.equal(toAzureSapiPinyin('nǚ ér', 2), 'nv 3 er 2');
  assert.equal(toAzureSapiPinyin('nǐ hǎo shì jiè', 4), 'ni 3 hao 3 shi 4 jie 4');
  assert.equal(toAzureSapiPinyin('piàoliang', 3), '');
  assert.equal(toAzureSapiPinyin('zzz', 1), '');
  assert.equal(toAzureSapiPinyin('', 1), '');
  assert.equal(toAzureSapiPinyin('piào<script>', 2), '');
});

test('1C: Azure synthesis applies the SAPI phoneme and reports provider metadata', async () => {
  resetEdgeMock();
  await withAzureEnv({ key: 'test-key', region: 'eastus' }, () =>
    withMockFetch(
      async () => makeAzureResponse(256),
      async (calls) => {
        const result = await synthesizeSpeechWithMeta('漂亮', TTS_VOICES.female, {
          pinyin: 'piàoliang',
          expectedHanCount: 2,
        });
        assert.equal(result.provider, 'azure');
        assert.equal(result.phonemeApplied, true);
        assert.equal(result.audio.length, 256);
        assert.equal(calls.length, 1);
        assert.match(calls[0].url, /eastus\.tts\.speech\.microsoft\.com/);
        assert.equal(calls[0].init.headers['Ocp-Apim-Subscription-Key'], 'test-key');
        assert.ok(
          calls[0].init.body.includes(
            '<phoneme alphabet="sapi" ph="piao 4 liang 5">漂亮</phoneme>'
          ),
          'SSML must wrap the Hanzi in an Azure SAPI phoneme'
        );
        assert.equal(edgeMock.calls.length, 0, 'Edge must not be called when Azure succeeds');
      }
    )
  );
});

test('1C: Azure failure falls back to Edge within the shared deadline', async () => {
  resetEdgeMock();
  await withAzureEnv({ key: 'test-key', region: 'eastus' }, () =>
    withMockFetch(
      async () => makeAzureFailure(),
      async (calls) => {
        const result = await synthesizeSpeechWithMeta('漂亮', TTS_VOICES.female, {
          pinyin: 'piàoliang',
          expectedHanCount: 2,
        });
        assert.equal(calls.length, 1, 'Azure was attempted first');
        assert.equal(result.provider, 'edge');
        assert.equal(result.phonemeApplied, false);
        assert.equal(result.audio.length, 256);
        assert.ok(
          edgeMock.calls.some((call) => call.text === '漂亮'),
          'Edge synthesized the escaped text after Azure failed'
        );
        for (const call of edgeMock.calls) {
          if (call.opts) {
            assert.ok(
              call.opts.connectionTimeoutMs <= TTS_SYNTHESIS_TIMEOUT_MS,
              'Edge stays inside the shared synthesis deadline'
            );
            assert.ok(
              call.opts.synthesisTimeoutMs <= TTS_SYNTHESIS_TIMEOUT_MS,
              'Edge synthesis stays inside the shared deadline'
            );
          }
        }
      }
    )
  );

  // Azure HTTP errors are also swallowed and fall back to Edge.
  resetEdgeMock();
  await withAzureEnv({ key: 'test-key', region: 'eastus' }, () =>
    withMockFetch(
      async () => {
        throw new Error('network down');
      },
      async () => {
        const result = await synthesizeSpeechWithMeta('你好', TTS_VOICES.male, {});
        assert.equal(result.provider, 'edge');
        assert.equal(result.phonemeApplied, false);
        assert.ok(edgeMock.calls.some((call) => call.text === '你好'));
      }
    )
  );
});

test('1C: handler marks unverified Edge fallback no-store and verified output immutable', async () => {
  resetEdgeMock();
  await withAzureEnv({ key: 'test-key', region: 'eastus' }, () =>
    withMockFetch(
      async () => makeAzureFailure(),
      async (calls) => {
        const res = makeRes();
        const qs = new URLSearchParams({
          text: '漂亮',
          voice: 'female',
          v: TTS_API_VERSION,
          pinyin: 'piàoliang',
        });
        await ttsHandler({ method: 'GET', url: `/api/tts?${qs.toString()}` }, res);
        assert.equal(calls.length, 1);
        assert.equal(res.statusCode, 200);
        assert.equal(res.headers['content-type'], 'audio/mpeg');
        assert.equal(res.headers['content-length'], '256');
        assert.equal(res.headers['x-tts-cacheable'], '0');
        assert.equal(
          res.headers['cache-control'],
          'no-store',
          'a pinyin hint that fell back to Edge was not phoneme-enforced and must not be cached'
        );
        assert.equal(res.body.length, 256);
        assert.ok(edgeMock.calls.some((call) => call.text === '漂亮'));
      }
    )
  );

  // Verified Azure phoneme output is immutable.
  resetEdgeMock();
  await withAzureEnv({ key: 'test-key', region: 'eastus' }, () =>
    withMockFetch(
      async () => makeAzureResponse(256),
      async () => {
        const res = makeRes();
        const qs = new URLSearchParams({
          text: '漂亮',
          voice: 'female',
          v: TTS_API_VERSION,
          pinyin: 'piàoliang',
        });
        await ttsHandler({ method: 'GET', url: `/api/tts?${qs.toString()}` }, res);
        assert.equal(res.statusCode, 200);
        assert.match(res.headers['cache-control'], /immutable/);
        assert.equal(res.headers['x-tts-cacheable'], '1');
        assert.equal(edgeMock.calls.length, 0);
      }
    )
  );

  // No pinyin hint + Edge output is safe to cache because no specific reading was promised.
  resetEdgeMock();
  await withAzureEnv({ key: undefined, region: undefined }, () =>
    withMockFetch(
      async () => makeAzureFailure(),
      async (calls) => {
        const res = makeRes();
        const qs = new URLSearchParams({ text: '漂亮', voice: 'female', v: TTS_API_VERSION });
        await ttsHandler({ method: 'GET', url: `/api/tts?${qs.toString()}` }, res);
        assert.equal(calls.length, 0, 'no Azure key means no Azure call');
        assert.equal(res.statusCode, 200);
        assert.match(res.headers['cache-control'], /immutable/);
        assert.equal(res.headers['x-tts-cacheable'], '1');
        assert.ok(edgeMock.calls.some((call) => call.text === '漂亮'));
      }
    )
  );

  // Invalid pinyin is rejected before synthesis with no-store.
  resetEdgeMock();
  await withAzureEnv({ key: 'test-key', region: 'eastus' }, () =>
    withMockFetch(
      async () => makeAzureResponse(256),
      async (calls) => {
        const res = makeRes();
        const qs = new URLSearchParams({
          text: '漂亮',
          voice: 'female',
          v: TTS_API_VERSION,
          pinyin: 'piào<script>',
        });
        await ttsHandler({ method: 'GET', url: `/api/tts?${qs.toString()}` }, res);
        assert.equal(res.statusCode, 400);
        assert.equal(res.headers['cache-control'], 'no-store');
        assert.equal(JSON.parse(res.body.toString('utf8')).error, 'invalid_pinyin');
        assert.equal(calls.length, 0);
        assert.equal(edgeMock.calls.length, 0);
      }
    )
  );
});

/* -------------------------------------------------------------------------- */
/* 1C — strictCompleteWord rejects partial word playback                       */
/* -------------------------------------------------------------------------- */

function createAudioEventTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) {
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
  };
}

async function withAudioBrowser(setup, fn) {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const originalAudio = globalThis.Audio;
  const originalUtterance = globalThis.SpeechSynthesisUtterance;
  const originalCustomEvent = globalThis.CustomEvent;
  const originalFetch = globalThis.fetch;

  const windowTarget = createAudioEventTarget();
  const documentTarget = createAudioEventTarget();
  documentTarget.visibilityState = 'visible';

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
      this.onplaying = null;
      this.ontimeupdate = null;
      this.onended = null;
      this.onerror = null;
      this.onpause = null;
    }
    setAttribute(k, v) {
      this.attrs[k] = v;
    }
    getAttribute(k) {
      return this.attrs[k];
    }
    play() {
      this.paused = false;
      return setup.onAudioPlay ? setup.onAudioPlay(this) : Promise.resolve();
    }
    pause() {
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
      this.state = 'running';
      this.destination = {};
    }
    resume() {
      this.state = 'running';
      return Promise.resolve();
    }
    createBuffer() {
      return {};
    }
    createBufferSource() {
      return { buffer: null, connect() {}, start() {} };
    }
    close() {
      return Promise.resolve();
    }
  }

  const synthTarget = createAudioEventTarget();
  synthTarget.speaking = false;
  synthTarget.pending = false;
  synthTarget.paused = false;
  synthTarget.getVoices = () => setup.voices ?? [{ name: 'Ting-Ting', lang: 'zh-CN', localService: true }];
  synthTarget.resume = () => {
    synthTarget.paused = false;
  };
  synthTarget.cancel = () => {
    synthTarget.speaking = false;
    synthTarget.pending = false;
  };
  synthTarget.speak = (utt) => {
    speechCalls.push(utt);
    synthTarget.speaking = true;
    setup.onSpeak?.(utt, synthTarget);
  };
  const speechCalls = [];

  const mockWindow = Object.assign(windowTarget, {
    AudioContext: MockAudioContext,
    speechSynthesis: synthTarget,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });
  mockWindow.addEventListener(AUDIO_ERROR_EVENT, () => {});

  const mockNav = {
    userAgent:
      setup.userAgent ??
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
    maxTouchPoints: setup.maxTouchPoints ?? 0,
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
  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.fetch = async () => ({
    ok: false,
    headers: { get: () => '' },
    json: async () => null,
  });
  __resetAudioStateForTests();

  const restore = () => {
    __resetAudioStateForTests();
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete globalThis.navigator;
    globalThis.Audio = originalAudio;
    globalThis.SpeechSynthesisUtterance = originalUtterance;
    globalThis.CustomEvent = originalCustomEvent;
    globalThis.fetch = originalFetch;
  };

  try {
    return await fn({ speechCalls });
  } finally {
    restore();
  }
}

async function runCharacterSequence({ text, failIndex, strictCompleteWord, preferNeural }) {
  const played = [];
  return withAudioBrowser(
    {
      onAudioPlay: (el) => {
        const src = String(el.src);
        if (src.startsWith('/api/tts?')) {
          return Promise.reject(new Error('tts unavailable'));
        }
        if (src.startsWith('/mandarin/')) {
          const index = played.length;
          played.push(src);
          return new Promise((resolve) => {
            setTimeout(() => {
              if (index === failIndex) {
                el.onerror?.();
              } else {
                el.onplaying?.();
                el.onended?.();
              }
              resolve();
            }, 0);
          });
        }
        return Promise.resolve();
      },
      onSpeak: (utt) => {
        setTimeout(() => {
          utt.onstart?.();
          utt.onend?.();
        }, 0);
      },
    },
    async (ctx) => {
      await playMandarinAudio({
        text,
        voice: 'female',
        preferNeural,
        strictCompleteWord,
      });
      return {
        played: played.slice(),
        spokenTexts: ctx.speechCalls.map((utt) => utt.text),
      };
    }
  );
}

test('1C: strictCompleteWord rejects missing first/middle/last syllable partial playback', async () => {
  const text = '图书馆';
  for (const failIndex of [0, 1, 2]) {
    const result = await runCharacterSequence({
      text,
      failIndex,
      strictCompleteWord: true,
      preferNeural: true,
    });
    assert.equal(
      result.played.length,
      failIndex + 1,
      `strict mode stops at the failed clip (failIndex=${failIndex})`
    );
    assert.deepEqual(
      result.spokenTexts,
      [text],
      `strict mode falls back to full-word speech instead of accepting partial playback (failIndex=${failIndex})`
    );
  }

  // Contrast: without strictCompleteWord, a missing middle clip is skipped and the
  // remaining clips are accepted as a partial "played" result.
  const partial = await runCharacterSequence({
    text,
    failIndex: 1,
    strictCompleteWord: false,
    preferNeural: true,
  });
  assert.equal(partial.played.length, 3, 'non-strict mode skips the failed middle clip');
  assert.deepEqual(partial.spokenTexts, [], 'non-strict mode never reaches Web Speech after playing');

  // A quarantined polyphone word has no complete character-clip coverage, so strict
  // mode never plays a partial bundled sequence.
  const quarantined = await runCharacterSequence({
    text: '漂亮',
    failIndex: -1,
    strictCompleteWord: true,
    preferNeural: true,
  });
  assert.equal(quarantined.played.length, 0);
  assert.deepEqual(quarantined.spokenTexts, ['漂亮']);
});

/* -------------------------------------------------------------------------- */
/* 1D — Trace -> Ghost -> Recall -> Known durable Hanzi drill                  */
/* -------------------------------------------------------------------------- */

test('1D: stage log keys round-trip and isolate c-行 from c-行-xing', () => {
  assert.ok(LEXEME_MAP.has('c-行'));
  assert.ok(LEXEME_MAP.has('c-行-xing'));

  for (const stage of ['trace', 'ghost', 'recall']) {
    const key = makeHanziStageLogKey('c-行', stage);
    assert.equal(key, `hanzi-stage::${stage}::c-行`);
    assert.deepEqual(parseHanziStageLogKey(key), { lexemeId: 'c-行', stage });
    assert.equal(isHanziStageLog(key), true);
    assert.equal(isHanziStageLog({ lexemeId: key }), true);
  }
  assert.equal(parseHanziStageLogKey('c-行'), null);
  assert.equal(parseHanziStageLogKey('hanzi-stage::bogus::c-行'), null);
  assert.equal(parseHanziStageLogKey('hanzi-stage::trace::'), null);
  assert.equal(isHanziStageLog({ lexemeId: 'c-行' }), false);

  const traceHang = { lexemeId: makeHanziStageLogKey('c-行', 'trace'), timestamp: '2026-02-01T10:00:00.000Z' };
  const ghostHang = { lexemeId: makeHanziStageLogKey('c-行', 'ghost'), timestamp: '2026-02-01T10:01:00.000Z' };
  const recallHang = { lexemeId: makeHanziStageLogKey('c-行', 'recall'), timestamp: '2026-02-01T10:02:00.000Z' };
  const xingLogs = [
    { lexemeId: makeHanziStageLogKey('c-行-xing', 'trace'), timestamp: '2026-02-01T11:00:00.000Z' },
    { lexemeId: makeHanziStageLogKey('c-行-xing', 'ghost'), timestamp: '2026-02-01T11:01:00.000Z' },
    { lexemeId: makeHanziStageLogKey('c-行-xing', 'recall'), timestamp: '2026-02-01T11:02:00.000Z' },
  ];

  assert.deepEqual(deriveHanziDrillProgress('c-行', xingLogs), {});
  assert.deepEqual(deriveHanziDrillProgress('c-行-xing', [traceHang, ghostHang, recallHang]), {});
  assert.deepEqual(deriveHanziDrillProgress('c-行', [traceHang, ghostHang]), {
    traceAt: traceHang.timestamp,
    ghostAt: ghostHang.timestamp,
  });
  const xingProgress = deriveHanziDrillProgress('c-行-xing', xingLogs);
  assert.equal(xingProgress.traceAt, xingLogs[0].timestamp);
  assert.equal(xingProgress.recallAt, xingLogs[2].timestamp);
  assert.equal(xingProgress.masteredAt, xingLogs[2].timestamp);

  // Bare character IDs normalize to the canonical c- lexeme.
  const normalized = deriveHanziDrillProgress('行', [traceHang, ghostHang, recallHang]);
  assert.equal(normalized.traceAt, traceHang.timestamp);
  assert.equal(normalized.masteredAt, recallHang.timestamp);
});

test('1D: Trace/Ghost write only stage markers and never create premature StudyRecords', () => {
  const dbSrc = read('src/lib/db.ts');
  const fnStart = dbSrc.indexOf('export async function recordHanziDrillStage');
  const recallBranch = dbSrc.indexOf("if (input.stage === 'recall')", fnStart);
  const end = dbSrc.indexOf('export async function saveShadowingClip', fnStart);
  assert.ok(fnStart !== -1 && recallBranch > fnStart && end > recallBranch);
  const fnSrc = dbSrc.slice(fnStart, end);
  const preRecall = fnSrc.slice(0, recallBranch - fnStart);

  assert.ok(!/studyRecords\.put/.test(preRecall), 'Trace/Ghost must not write StudyRecords before recall');
  assert.match(preRecall, /db\.reviewLogs\.add\(\{/);
  assert.match(preRecall, /lexemeId: makeHanziStageLogKey\(canonical, input\.stage\)/);
  assert.match(preRecall, /rating: 0/);
  assert.match(fnSrc, /const mayWriteRecord = input\.stage === 'recall' \|\| Boolean\(working\);/);
  assert.match(fnSrc, /if \(mayWriteRecord\) \{/);
  assert.match(fnSrc, /db\.transaction\('rw', \[db\.studyRecords, db\.reviewLogs, db\.prereqStatus\]/);
  assert.match(fnSrc, /hanzi-stage:\$\{canonical\}:\$\{input\.stage\}:\$\{input\.attemptId\}/);
  assert.match(fnSrc, /if \(duplicateStage\)|if \(!duplicateStage\)/);
});

test('1D: completing Trace -> Ghost -> Recall derives durable mastery', () => {
  const traceAt = '2026-02-01T10:00:00.000Z';
  const ghostAt = '2026-02-01T10:01:00.000Z';
  const recallAt = '2026-02-01T10:02:00.000Z';
  const logs = [
    { lexemeId: makeHanziStageLogKey('c-行', 'trace'), timestamp: traceAt },
    { lexemeId: makeHanziStageLogKey('c-行', 'trace'), timestamp: '2026-02-03T10:00:00.000Z' },
    { lexemeId: makeHanziStageLogKey('c-行', 'ghost'), timestamp: ghostAt },
    { lexemeId: makeHanziStageLogKey('c-行', 'recall'), timestamp: recallAt },
  ];
  const progress = deriveHanziDrillProgress('c-行', logs);
  assert.equal(progress.traceAt, traceAt, 'earliest stage stamp wins across replays');
  assert.equal(progress.ghostAt, ghostAt);
  assert.equal(progress.recallAt, recallAt);
  assert.equal(progress.masteredAt, recallAt);

  const record = { ...createInitialRecord('c-行', new Date(recallAt)), hanziDrill: progress };
  const mastery = computeHanziMastery(record, undefined, progress);
  assert.equal(mastery.tier, 'mastered');
  assert.equal(mastery.progress, 1);

  const traceOnly = deriveHanziDrillProgress('c-行', [logs[0]]);
  assert.equal(traceOnly.masteredAt, undefined);
  assert.equal(
    computeHanziMastery({ ...createInitialRecord('c-行', new Date(traceAt)), hanziDrill: traceOnly }, undefined, traceOnly).tier,
    'learning'
  );
});

test('1D: Known promotion preserves a longer existing schedule and writing card', () => {
  const now = new Date('2026-02-01T10:00:00.000Z');
  const existing = createInitialRecord('c-行', now, 'recognize');
  const futureDue = new Date(now.getTime() + 60 * 86400000);
  const longCard = {
    ...existing.fsrsCard,
    state: State.Review,
    stability: 60,
    difficulty: 4,
    due: futureDue,
    reps: 5,
    lapses: 1,
    last_review: now,
  };
  const writingCard = gradeWritingRecord(existing, Rating.Good, now, 0.88).updated.writingFsrsCard;
  const record = {
    ...existing,
    fsrsCard: longCard,
    writingFsrsCard: writingCard,
    lastWrittenAt: now.toISOString(),
    skillStage: 'produce',
    lapses: 1,
  };
  const promoted = promoteCardToKnownPreservingSchedule(
    record,
    new Date(now.getTime() + 5000)
  );
  assert.equal(promoted.fsrsCard.state, State.Review);
  assert.equal(promoted.fsrsCard.stability, 60);
  assert.equal(promoted.fsrsCard.due.getTime(), futureDue.getTime());
  assert.equal(promoted.fsrsCard.reps, 5);
  assert.equal(promoted.fsrsCard.lapses, 1);
  assert.equal(promoted.skillStage, 'produce');
  assert.equal(promoted.writingFsrsCard, writingCard, 'writing FSRS card must stay untouched');
  assert.equal(promoted.lapses, 1);

  // New/learning cards get the standard 14-day graduated Known card.
  const fresh = promoteCardToKnownPreservingSchedule(
    createInitialRecord('c-新', now, 'recognize'),
    now
  );
  assert.equal(fresh.fsrsCard.state, State.Review);
  assert.equal(fresh.fsrsCard.stability, 14);
  assert.equal(fresh.fsrsCard.scheduled_days, 14);
  assert.equal(fresh.fsrsCard.due.getTime(), now.getTime() + 14 * 86400000);

  const created = promoteCardToKnownPreservingSchedule(undefined, now);
  assert.equal(created.fsrsCard.state, State.Review);
  assert.equal(created.fsrsCard.stability, 14);

  const dbSrc = read('src/lib/db.ts');
  const markStart = dbSrc.indexOf('export async function markLexemeKnown');
  const markEnd = dbSrc.indexOf('export async function enrollLessonIntoFsrs', markStart);
  assert.match(
    dbSrc.slice(markStart, markEnd),
    /promoteCardToKnownPreservingSchedule\(existing, now\)/
  );

});

test('1D: multi-device sync merges drill stamps monotonically and reconciles logs', () => {
  const mergedDrill = mergeHanziDrillProgress(
    { traceAt: '2026-02-01T10:00:00.000Z', ghostAt: '2026-02-01T10:05:00.000Z' },
    { ghostAt: '2026-02-01T10:01:00.000Z', recallAt: '2026-02-01T10:02:00.000Z' }
  );
  assert.equal(mergedDrill.traceAt, '2026-02-01T10:00:00.000Z');
  assert.equal(mergedDrill.ghostAt, '2026-02-01T10:01:00.000Z', 'earliest stamp wins');
  assert.equal(mergedDrill.recallAt, '2026-02-01T10:02:00.000Z');
  assert.equal(mergedDrill.masteredAt, '2026-02-01T10:02:00.000Z');
  assert.equal(mergeHanziDrillProgress(undefined, undefined), undefined);

  const now = new Date('2026-02-01T09:00:00.000Z');
  const deviceA = {
    ...createInitialRecord('c-行', now, 'recognize'),
    hanziDrill: {
      traceAt: '2026-02-01T10:00:00.000Z',
      ghostAt: '2026-02-01T10:01:00.000Z',
    },
  };
  const deviceB = {
    ...createInitialRecord('c-行', now, 'recognize'),
    hanziDrill: {
      ghostAt: '2026-02-01T10:00:30.000Z',
      recallAt: '2026-02-01T10:02:00.000Z',
    },
  };
  const [mergedRecord] = mergeStudyRecords([deviceA], [deviceB]);
  assert.deepEqual(mergedRecord.hanziDrill, {
    traceAt: '2026-02-01T10:00:00.000Z',
    ghostAt: '2026-02-01T10:00:30.000Z',
    recallAt: '2026-02-01T10:02:00.000Z',
    masteredAt: '2026-02-01T10:02:00.000Z',
  });

  // Recognition and writing tracks keep independent winners while drill progress merges.
  const t1 = new Date('2026-02-01T10:00:00.000Z');
  const t2 = new Date('2026-02-02T10:00:00.000Z');
  const localRec = gradeRecord(createInitialRecord('c-行', t1, 'recognize'), Rating.Good, t1, 0.88).updated;
  const localWrite = gradeWritingRecord(localRec, Rating.Good, t1, 0.88).updated;
  const remoteRec = gradeRecord(createInitialRecord('c-行', t2, 'recognize'), Rating.Easy, t2, 0.88).updated;
  const local = { ...localWrite, hanziDrill: { traceAt: '2026-02-01T10:00:00.000Z' } };
  const remote = { ...remoteRec, hanziDrill: { ghostAt: '2026-02-01T10:01:00.000Z', recallAt: '2026-02-01T10:02:00.000Z' } };
  const [both] = mergeStudyRecords([local], [remote]);
  assert.equal(both.lastReviewedAt, t2.toISOString(), 'newer recognition wins');
  assert.equal(both.writingFsrsCard, localWrite.writingFsrsCard, 'local writing track preserved');
  assert.equal(both.lastWrittenAt, t1.toISOString());
  assert.equal(both.hanziDrill.traceAt, '2026-02-01T10:00:00.000Z');
  assert.equal(both.hanziDrill.masteredAt, '2026-02-01T10:02:00.000Z');

  // Later recognition practice on a partial record does not imply a legacy promotion.
  const mergedAt = new Date('2026-02-03T10:00:00.000Z');
  const [newlyPromoted] = reconcileHanziDrillFromLogs([both], [], mergedAt);
  assert.equal(newlyPromoted.hanziDrill.knownPromotedAt, mergedAt.toISOString());
  assert.equal(newlyPromoted.fsrsCard.stability, 14);

  // Snapshot merge reconciles record.hanziDrill from append-only logs on another device.
  const localSnapshot = {
    studyRecords: [deviceA],
    prereqStatus: [],
    reviewLogs: [
      { lexemeId: makeHanziStageLogKey('c-行', 'trace'), timestamp: '2026-02-01T10:00:00.000Z', rating: 0, strand: 'language', durationSec: 5 },
      { lexemeId: makeHanziStageLogKey('c-行', 'ghost'), timestamp: '2026-02-01T10:01:00.000Z', rating: 0, strand: 'language', durationSec: 5 },
    ],
    zaojuEntries: [],
    quizAttempts: [],
    itemFlags: [],
    settings: {},
    settingsUpdatedAt: '',
  };
  const snapshot = mergeSyncSnapshots(localSnapshot, {
    studyRecords: [deviceB],
    reviewLogs: [
      { lexemeId: makeHanziStageLogKey('c-行', 'recall'), timestamp: '2026-02-01T10:02:00.000Z', rating: 0, strand: 'language', durationSec: 5 },
    ],
  });
  assert.equal(snapshot.reviewLogs.length, 3);
  assert.equal(snapshot.studyRecords.length, 1);
  assert.equal(snapshot.studyRecords[0].hanziDrill.masteredAt, '2026-02-01T10:02:00.000Z');
  assert.equal(
    snapshot.studyRecords[0].fsrsCard.state,
    State.Review,
    'partial evidence from two devices promotes recognition on merge'
  );
  assert.ok(snapshot.studyRecords[0].hanziDrill.knownPromotedAt);
  const lapsed = gradeRecord(snapshot.studyRecords[0], Rating.Again,
    new Date(Date.parse(snapshot.studyRecords[0].hanziDrill.knownPromotedAt) + 14 * 86400000)).updated;
  const mergedAgain = mergeSyncSnapshots({ ...snapshot, studyRecords: [lapsed] }, snapshot);
  assert.equal(mergedAgain.studyRecords[0].fsrsCard.stability, lapsed.fsrsCard.stability);
  assert.equal(mergedAgain.studyRecords[0].hanziDrill.knownPromotedAt, snapshot.studyRecords[0].hanziDrill.knownPromotedAt);
});

test('1D: merging an imported alias completes a partial drill before the next sync', async (t) => {
  const now = new Date('2026-03-01T10:00:00Z');
  const canonical = gradeRecord(createInitialRecord('p-你', now, 'recognize'), Rating.Good, now, 0.88).updated;
  const { records } = stubReviewTransaction(t, [
    { ...canonical, hanziDrill: { traceAt: '2026-02-01T10:00:00Z', ghostAt: '2026-02-01T10:01:00Z' } },
    { ...createInitialRecord('c-你', now, 'recognize'), hanziDrill: { recallAt: '2026-02-01T10:02:00Z' } },
  ]);
  t.mock.method(db.settings, 'get', async () => undefined);
  t.mock.method(db.settings, 'put', async () => {});
  t.mock.method(db.studyRecords, 'toArray', async () => [...records.values()]);
  t.mock.method(db.studyRecords, 'delete', async (id) => records.delete(id));

  assert.equal((await migrateOrphanLexemeRecords()).mergedAliases, 1);
  assert.deepEqual([...records.keys()], ['p-你']);
  const promoted = records.get('p-你');
  assert.equal(promoted.fsrsCard.stability, 14);
  assert.ok(promoted.hanziDrill.knownPromotedAt);
  const [synced] = reconcileHanziDrillFromLogs(mergeStudyRecords([promoted], [canonical]), []);
  assert.equal(synced.hanziDrill.knownPromotedAt, promoted.hanziDrill.knownPromotedAt);
  assert.equal(synced.fsrsCard.due.getTime(), promoted.fsrsCard.due.getTime());
});

test('1D: a lapsed card is never re-promoted from stage logs or replay', () => {
  const now = new Date('2026-03-01T10:00:00.000Z');
  const lapsedCard = {
    ...createKnownFsrsCard(now),
    state: State.Relearning,
    stability: 0.2,
    due: now,
    reps: 3,
    lapses: 2,
  };
  const lapsedRecord = {
    ...createInitialRecord('c-行', now, 'recognize'),
    fsrsCard: lapsedCard,
    lastReviewedAt: now.toISOString(),
    lapses: 2,
    hanziDrill: {
      traceAt: '2026-02-01T10:00:00.000Z',
      ghostAt: '2026-02-01T10:01:00.000Z',
      recallAt: '2026-02-01T10:02:00.000Z',
      masteredAt: '2026-02-01T10:02:00.000Z',
    },
  };
  const logs = [
    { lexemeId: makeHanziStageLogKey('c-行', 'trace'), timestamp: '2026-02-01T10:00:00.000Z' },
    { lexemeId: makeHanziStageLogKey('c-行', 'ghost'), timestamp: '2026-02-01T10:01:00.000Z' },
    { lexemeId: makeHanziStageLogKey('c-行', 'recall'), timestamp: '2026-02-01T10:02:00.000Z' },
  ];
  const [reconciled] = reconcileHanziDrillFromLogs(mergeStudyRecords([lapsedRecord], []), logs);
  assert.equal(reconciled.fsrsCard, lapsedCard, 'recognition card must stay lapsed');
  assert.equal(reconciled.fsrsCard.state, State.Relearning);
  assert.equal(reconciled.fsrsCard.stability, 0.2);
  assert.equal(reconciled.lapses, 2);
  assert.equal(reconciled.hanziDrill.masteredAt, '2026-02-01T10:02:00.000Z');

  assert.equal(reconciled.hanziDrill.knownPromotedAt, lapsedRecord.hanziDrill.masteredAt);

  const bare = createInitialRecord('c-行', now, 'recognize');
  const [rehydrated] = reconcileHanziDrillFromLogs([bare], logs, now);
  assert.equal(rehydrated.fsrsCard.state, State.Review);
  assert.equal(rehydrated.hanziDrill.knownPromotedAt, now.toISOString());
  assert.equal(rehydrated.hanziDrill.masteredAt, '2026-02-01T10:02:00.000Z');
});

test('1D: durable mastery counts in summaries and drill metadata validates on backup/sync import', () => {
  assert.equal(isValidHanziDrillProgress(undefined), true);
  assert.equal(isValidHanziDrillProgress(null), true);
  assert.equal(isValidHanziDrillProgress({}), true);
  assert.equal(
    isValidHanziDrillProgress({
      traceAt: '2026-02-01T10:00:00.000Z',
      ghostAt: '2026-02-01T10:01:00.000Z',
      recallAt: '2026-02-01T10:02:00.000Z',
      masteredAt: '2026-02-01T10:02:00.000Z',
    }),
    true
  );
  assert.equal(isValidHanziDrillProgress('bad'), false);
  assert.equal(isValidHanziDrillProgress([]), false);
  assert.equal(isValidHanziDrillProgress({ traceAt: 'not-a-date' }), false);
  assert.equal(isValidHanziDrillProgress({ recallAt: 123 }), false);

  const backupSrc = read('src/lib/backupValidation.ts');
  assert.match(backupSrc, /if \(rec\.hanziDrill !== undefined && !isValidHanziDrillProgress\(rec\.hanziDrill\)\)/);
  const supabaseSrc = read('src/lib/supabaseSync.ts');
  assert.match(supabaseSrc, /if \(rec\.hanziDrill !== undefined && !isValidHanziDrillProgress\(rec\.hanziDrill\)\)/);

  const now = new Date('2026-02-01T10:00:00.000Z');
  const durable = {
    ...createInitialRecord('c-行', now, 'recognize'),
    hanziDrill: {
      traceAt: '2026-02-01T10:00:00.000Z',
      ghostAt: '2026-02-01T10:01:00.000Z',
      recallAt: '2026-02-01T10:02:00.000Z',
      masteredAt: '2026-02-01T10:02:00.000Z',
    },
  };
  const summary = computeStudyDataSummary({
    hasChosenBook: false,
    records: [durable],
    prereqs: [],
    quizAttempts: [],
    zaojuEntries: [],
    logs: [
      { lexemeId: makeHanziStageLogKey('c-行', 'trace'), timestamp: '2026-02-01T10:00:00.000Z', rating: 0, strand: 'language', durationSec: 5 },
      { lexemeId: makeHanziStageLogKey('c-行', 'ghost'), timestamp: '2026-02-01T10:01:00.000Z', rating: 0, strand: 'language', durationSec: 5 },
      { lexemeId: makeHanziStageLogKey('c-行', 'recall'), timestamp: '2026-02-01T10:02:00.000Z', rating: 0, strand: 'language', durationSec: 5 },
    ],
  });
  assert.equal(summary.recognitionMasteredCount, 0);
  assert.equal(summary.writingMasteredCount, 1);
  assert.equal(summary.activityLogCount, 3, 'raw activity log count stays unchanged');
});

function stubReviewTransaction(t, initialRecords = []) {
  const records = new Map(initialRecords.map((record) => [record.lexemeId, record]));
  const logs = [];
  t.mock.method(db, 'transaction', async (_mode, ...tablesAndWork) => tablesAndWork.at(-1)());
  t.mock.method(db.studyRecords, 'get', async (id) => records.get(id));
  t.mock.method(db.studyRecords, 'put', async (record) => records.set(record.lexemeId, record));
  t.mock.method(db.reviewLogs, 'add', async (log) => logs.push(log));
  t.mock.method(db.reviewLogs, 'filter', (predicate) => ({ first: async () => logs.find(predicate) }));
  t.mock.method(db.reviewLogs, 'where', (key) => ({
    anyOf: (values) => ({ toArray: async () => logs.filter((log) => values.includes(log[key])) }),
  }));
  t.mock.method(db.prereqStatus, 'get', async () => undefined);
  t.mock.method(db.prereqStatus, 'put', async () => {});
  return { records, logs };
}

test('Astra #1: refreshed 漂亮 cloze drops the stale recognition occurrence and rejects its second grade', async (t) => {
  const now = new Date('2026-04-01T06:00:00Z');
  const id = 'w-piaoliang';
  const initial = createInitialRecord(id, now, 'cloze');
  const { records, logs } = stubReviewTransaction(t, [initial]);
  const cfg = { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 };
  const session = createReviewSession([initial], cfg, 'recognize', now);
  const { item } = getCurrentSessionItem(session, records, now);
  assert.equal(item.lexemeId, id);
  assert.equal(buildClozeChoices(LEXEME_MAP.get(id)).mode, 'sentence-cloze');

  const writingUpdate = gradeWritingRecord(initial, Rating.Good, now, 0.88).updated;
  records.set(id, writingUpdate);
  assert.equal(getCurrentSessionItem(session, records, now).item, item);
  const easy = {
    lexemeId: id, track: 'recognition', grade: Rating.Easy,
    expectedFingerprint: item.expectedFingerprint, now, desiredRetention: 0.88, durationSec: 5,
  };
  assert.equal((await commitReviewGrade(easy)).ok, true);
  const refreshed = syncSessionWithTime(session, records, now, undefined, item.key);
  assert.deepEqual(refreshed.items, []);
  assert.equal(getCurrentSessionItem(refreshed, records, now), null);
  assert.equal((await commitReviewGrade(easy)).conflict, true);
  assert.equal(records.get(id).fsrsCard.reps, 1);
  assert.equal(logs.length, 1);

  const due = new Date('2026-04-20T06:00:00Z');
  const againSession = createReviewSession([records.get(id)], cfg, 'recognize', due);
  const againItem = againSession.items[0];
  const lapsed = (await commitReviewGrade({
    ...easy, now: due, grade: Rating.Again, expectedFingerprint: againItem.expectedFingerprint,
  })).updated;
  const requeued = advanceReviewSession(againSession, againItem, lapsed, Rating.Again, due);
  assert.notEqual(requeued.requeued[0].item.expectedFingerprint, againItem.expectedFingerprint);
  const retryTime = new Date(requeued.nextDueAt);
  assert.equal(getCurrentSessionItem(requeued, records, retryTime).item, requeued.requeued[0].item);
  await commitReviewGrade({ ...easy, now: retryTime, expectedFingerprint: requeued.requeued[0].item.expectedFingerprint });
  assert.deepEqual(syncSessionWithTime(requeued, records, retryTime).requeued, []);
  assert.equal(getCurrentSessionItem(requeued, records, retryTime), null);
});

test('Astra #4 and #10: Recall, Trace, Ghost promotes once; a later lapse only removes recognition mastery', async (t) => {
  const id = 'c-行-xing';
  const { records, logs } = stubReviewTransaction(t);
  const recallTime = new Date('2026-04-01T06:00:00Z');
  const tracedAt = new Date('2026-04-01T06:01:00Z');
  const ghostedAt = new Date('2026-04-01T06:02:00Z');
  const recordStage = (stage, now) => recordHanziDrillStage({ lexemeId: id, stage, now, attemptId: now.toISOString() });

  assert.equal((await recordStage('recall', recallTime)).promotedToKnown, false);
  assert.equal((await recordStage('trace', tracedAt)).promotedToKnown, false);
  const { updatedRecord, drillProgress, promotedToKnown } = await recordStage('ghost', ghostedAt);
  assert.equal(promotedToKnown, true);
  assert.equal(drillProgress.masteredAt, ghostedAt.toISOString());
  assert.equal(drillProgress.knownPromotedAt, ghostedAt.toISOString());
  assert.equal(updatedRecord.fsrsCard.state, State.Review);
  assert.ok(isRecognitionMastered(updatedRecord));
  assert.ok(isWritingMastered(updatedRecord));

  const lapseAt = new Date(+ghostedAt + 14 * 86400000);
  const lapsed = (await commitReviewGrade({
    lexemeId: id, track: 'recognition', grade: Rating.Again, now: lapseAt,
    expectedFingerprint: getTrackRevisionFingerprint(updatedRecord, 'recognition'),
    desiredRetention: 0.88, durationSec: 5,
  })).updated;
  assert.ok(lapsed.fsrsCard.stability < 2);
  const retry = await recordStage('recall', new Date(+lapseAt + 60000));
  assert.equal(retry.promotedToKnown, false);
  assert.equal(retry.drillProgress.knownPromotedAt, drillProgress.knownPromotedAt);
  assert.equal(retry.updatedRecord.fsrsCard, lapsed.fsrsCard);
  assert.equal(reconcileHanziDrillFromLogs([retry.updatedRecord], logs)[0], retry.updatedRecord);
  assert.equal(isRecognitionMastered(records.get(id)), false);
  assert.equal(isWritingMastered(records.get(id), logs), true);

  const summary = computeStudyDataSummary({
    hasChosenBook: false, records: [records.get(id)], logs, prereqs: [], quizAttempts: [], zaojuEntries: [],
  });
  assert.equal(summary.recognitionMasteredCount, 0);
  assert.equal(summary.writingMasteredCount, 1);
  assert.match(read('src/pages/Dashboard.tsx'), /isRecognitionMastered\(r\)/);
  assert.match(read('src/pages/ReaderPage.tsx'), /isSelectedMastered = isRecognitionMastered\(selectedRecord\)/);

  const remote = validateRemoteSyncSnapshot({
    studyRows: [{ payload: JSON.parse(JSON.stringify(retry.updatedRecord)) }],
    prereqRows: [], reviewLogRows: [], zaojuRows: [], quizRows: [], flagRows: [],
  });
  assert.equal(remote.studyRecords[0].hanziDrill.knownPromotedAt, ghostedAt.toISOString());
  assert.equal(isValidHanziDrillProgress({ knownPromotedAt: 'invalid' }), false);
});
