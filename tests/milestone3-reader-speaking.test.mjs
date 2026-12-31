import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ALL_LESSONS } from '../src/data/curriculum.ts';
import { getBookPreferenceOwnerScope } from '../src/lib/activeBook.ts';
import { LESSON7_POEMS } from '../src/data/poetryParaphrases.ts';
import {
  areAllFragmentsListened, buildPartWordCheck, buildReaderParts, canMarkWholeLessonRead,
  loadLastReaderPart, loadReaderFragmentProgress, loadReaderPassageMode,
  saveLastReaderPart, saveReaderFragmentProgress, saveReaderPassageMode,
} from '../src/lib/readerParts.ts';
import {
  createReaderMediaContext, isAsrResultAttachable, isReaderMediaRunCurrent, switchReaderMediaScope,
} from '../src/lib/readerMediaSession.ts';
import { createSpeechRecognizer } from '../src/lib/pronunciation.ts';
import { buildAppPath, parseAppRoute } from '../src/lib/router.ts';
import { evaluateSpokenAttempt, getSpokenTargetCharacters } from '../src/lib/speakingEvaluator.ts';
import { getLessonStudyContext } from '../src/lib/studyContext.ts';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const registers = { main: 'mainText', dialogue: 'dialogue', reading: 'readingText', adult: 'adultDialogue' };
const text = (sentence) => sentence.tokens.map((token) => token.text).join('');

test('all twelve Book 5 lessons retain exact sentence, token and character coverage in all four registers', () => {
  assert.equal(ALL_LESSONS.length, 12);
  let splitClips = 0;
  let authoredClips = 0;
  for (const lesson of ALL_LESSONS) {
    for (const [register, field] of Object.entries(registers)) {
      const parts = buildReaderParts(lesson, register);
      const items = parts.flatMap((part) => part.items);
      assert.deepEqual(items.flatMap(({ tokens }) => tokens), lesson[field].flatMap(({ tokens }) => tokens));
      assert.deepEqual([...new Set(items.map(({ sentenceId }) => sentenceId))], lesson[field].map(({ id }) => id));
      assert.equal(new Set(items.map(({ fragmentId }) => fragmentId)).size, items.length);
      for (const sentence of lesson[field]) {
        const fragments = items.filter(({ sentenceId }) => sentenceId === sentence.id);
        let tokenEnd = 0;
        let charEnd = 0;
        for (const item of fragments) {
          assert.equal(item.tokenStart, tokenEnd);
          assert.equal(item.charStart, charEnd);
          assert.equal(item.speaker, sentence.speaker);
          assert.deepEqual(item.tokens, sentence.tokens.slice(item.tokenStart, item.tokenEnd));
          assert.equal(text(sentence).slice(item.charStart, item.charEnd), text(item));
          tokenEnd = item.tokenEnd;
          charEnd = item.charEnd;
          if (item.isFragment) {
            assert.ok(text(sentence).length > 55);
            assert.equal(item.audioKey, undefined);
            if (sentence.audioKey) splitClips++;
            if (!item.isFinalFragment) assert.match(item.tokens.at(-1).text, /[。！？；，、：”’」』》）】]/u);
          } else {
            assert.equal(item.audioKey, sentence.audioKey);
            if (sentence.audioKey) authoredClips++;
          }
        }
        assert.equal(tokenEnd, sentence.tokens.length);
        assert.equal(charEnd, text(sentence).length);
      }
      if (register === 'dialogue' || register === 'adult') {
        assert.ok(parts.every(({ items: turns }) => turns.length >= 2 && turns.length <= 4));
      }
      for (const part of parts) {
        const check = buildPartWordCheck(part, lesson);
        if (!check) continue;
        assert.ok(check.options.includes(check.answer));
        assert.equal(new Set(check.options).size, check.options.length);
        assert.ok(part.items.some(({ tokens }) => tokens.some(({ text }) => text === check.prompt)));
      }
    }
  }
  assert.ok(splitClips > 0);
  assert.ok(authoredClips > 0);
});

test('Lesson 6 honors story and illustration boundaries, and Lesson 7 retains original poem lines', () => {
  const fables = buildReaderParts(ALL_LESSONS[5], 'main');
  const hare = fables.filter(({ title }) => title === '守株待兔');
  const sword = fables.filter(({ title }) => title === '刻舟求剑');
  assert.ok(hare.length > 1);
  assert.ok(sword.length > 0);
  assert.deepEqual(fables, [...hare, ...sword]);
  const sentenceIds = (parts) => [...new Set(parts.flatMap(({ items }) => items.map(({ sentenceId }) => sentenceId)))];
  assert.deepEqual(sentenceIds(hare), ['l6-m1', 'l6-m2', 'l6-m3']);
  assert.deepEqual(sentenceIds(sword), ['l6-m4', 'l6-m5']);
  assert.ok(hare.every(({ illustrationIds }) => illustrationIds.join() === 'lesson-6-main'));
  assert.ok(sword.every(({ illustrationIds }) => illustrationIds.join() === 'lesson-6-main-2'));
  assert.notEqual(hare[0].objective, hare.at(-1).objective);

  const lesson = ALL_LESSONS[6];
  for (const register of ['main', 'reading']) {
    const parts = buildReaderParts(lesson, register);
    const authored = LESSON7_POEMS.filter((poem) => poem.register === register);
    assert.deepEqual(parts.map(({ poemId }) => poemId), authored.map(({ id }) => id));
    for (const [index, part] of parts.entries()) {
      assert.deepEqual(part.items.map(({ sentenceId }) => sentenceId), authored[index].sentenceIds);
      for (const line of part.items) {
        const original = lesson[registers[register]].find(({ id }) => id === line.sentenceId);
        assert.equal(line.tokens, original.tokens);
        assert.equal(line.isFragment, false);
      }
    }
  }
});

test('a split sentence receives listening coverage only after every fragment has finished', () => {
  const items = buildReaderParts(ALL_LESSONS[5], 'main').flatMap(({ items }) => items);
  const fragments = items.filter(({ sentenceId }) => sentenceId === 'l6-m1');
  const bySentence = new Map([['l6-m1', fragments]]);
  assert.ok(fragments.length > 1);
  const listened = new Set(['l6-m2']);
  for (const fragment of fragments.slice(0, -1)) {
    listened.add(fragment.fragmentId);
    assert.equal(areAllFragmentsListened('l6-m1', bySentence, listened), false);
  }
  listened.add(fragments.at(-1).fragmentId);
  assert.equal(areAllFragmentsListened('l6-m1', bySentence, listened), true);
  assert.equal(areAllFragmentsListened('l6-m2', bySentence, listened), false);
});

test('part and passage mode preferences remain independent with invalid or blocked storage', (t) => {
  const values = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  assert.equal(loadReaderPassageMode(), 'parts');
  saveReaderPassageMode('full');
  saveLastReaderPart('lesson-6', 'main', 'part-a');
  saveLastReaderPart('lesson-6', 'reading', 'part-b');
  assert.equal(loadReaderPassageMode(), 'full');
  assert.equal(loadLastReaderPart('lesson-6', 'main'), 'part-a');
  assert.equal(loadLastReaderPart('lesson-6', 'reading'), 'part-b');
  assert.equal(loadLastReaderPart('lesson-7', 'main'), null);
  saveReaderFragmentProgress('guest', 'lesson-6', 'main', { listened: new Set(['l6-m1~0-9']), credited: new Set() });
  assert.deepEqual(loadReaderFragmentProgress('guest', 'lesson-6', 'main', [], []).listened, new Set(['l6-m1~0-9']));
  assert.deepEqual(loadReaderFragmentProgress('guest', 'lesson-6', 'reading', [], []).listened, new Set());
  values.set('zhongwen5.reader.part.lesson-6.main', '{bad JSON');
  assert.equal(loadLastReaderPart('lesson-6', 'main'), null);
  storage.getItem = storage.setItem = () => { throw new Error('blocked'); };
  assert.equal(loadReaderPassageMode(), 'parts');
  assert.doesNotThrow(() => saveLastReaderPart('lesson-6', 'main', 'part-c'));
});

test('switching parts invalidates live media while preserving historical saved-take matching', () => {
  const start = switchReaderMediaScope(createReaderMediaContext('lesson-6'), { partId: 'main-a' }).context;
  const capture = { lessonId: start.lessonId, sentenceId: 'l6-m1', takeId: start.takeId };
  const moved = switchReaderMediaScope(start, { partId: 'main-b' });
  const returned = switchReaderMediaScope(moved.context, { partId: 'main-a' }).context;
  assert.equal(moved.changed, true);
  assert.equal(moved.context.status, 'idle');
  assert.equal(moved.context.sentenceId, null);
  assert.equal(isReaderMediaRunCurrent(moved.context, start), false);
  assert.equal(isReaderMediaRunCurrent(returned, start), false);
  assert.equal(isReaderMediaRunCurrent(start, start), true);
  assert.equal(isAsrResultAttachable(moved.context, capture, start.takeId), true);
  assert.equal(isAsrResultAttachable(moved.context, capture, moved.context.takeId), false);
  assert.equal(isAsrResultAttachable(createReaderMediaContext('lesson-7'), capture, start.takeId), false);
  const reader = read('src/pages/ReaderPage.tsx');
  assert.match(reader, /switchReaderMediaScope[\s\S]*partId: inParts[\s\S]*interruptAllMedia\(\)[\s\S]*setSelectedToken\(null\)[\s\S]*setActiveSentenceId\(visibleItems/);
  assert.match(reader, /const interruptReaderMedia[\s\S]*stopPlayback\(\)[\s\S]*recognizerRef\.current\?\.abort\(\)[\s\S]*recorderRef\.current\?\.cancel\(\)/);
  assert.match(reader, /for \(const s of visibleItems\)/);
  assert.match(reader, /isReaderMediaRunCurrent\(mediaCtxRef\.current, capturedScope\)/);
});

test('Next part completes only that part and the final part exposes explicit lesson completion', () => {
  const view = read('src/components/study/ReaderPartView.tsx');
  const reader = read('src/pages/ReaderPage.tsx');
  assert.match(view, /nextPart \? \([\s\S]*onNextPart\(nextPart\.id\)[\s\S]*Next part[\s\S]*\) : canMarkRead \? \([\s\S]*onClick=\{onMarkLessonRead\}/);
  assert.match(reader, /onNextPart=\{\(nextId\) => \{\s*completePart\(activePart\.id\);\s*selectPart\(nextId\);\s*\}\}/);
  assert.match(reader, /if \(markingRead \|\| isLessonRead \|\| !canMarkRead \|\| !visibleItems\.length\) return;[\s\S]*logStudyActivity\(/);
  assert.match(reader, /read-complete-\$\{canonicalLessonId\}/);
});

test('short spoken prompts require an exact Hanzi or pinyin match, including repeated indices', () => {
  for (const prompt of ['我', '妈妈', '我喜欢', '公园很美']) {
    assert.equal(evaluateSpokenAttempt(prompt, prompt + '！').verdict, 'pass');
    assert.equal(evaluateSpokenAttempt(prompt, prompt.slice(1)).verdict, 'retry');
    assert.equal(evaluateSpokenAttempt(prompt, prompt + '啊').verdict, 'retry');
    assert.equal(evaluateSpokenAttempt(prompt, prompt + 'hello').verdict, 'retry');
  }
  assert.deepEqual(evaluateSpokenAttempt('妈妈', '妈').matchedIndices, [0]);
  assert.deepEqual(evaluateSpokenAttempt('妈妈', '妈').missingChars, ['妈']);
  assert.deepEqual(evaluateSpokenAttempt('我妈妈', '妈妈').matchedIndices, [1, 2]);
  const latin = evaluateSpokenAttempt('你好吗？', 'ni3 hao3 ma5', 'nǐ hǎo ma？');
  assert.equal(latin.verdict, 'pass');
  assert.equal(latin.usedPinyin, true);
  assert.equal(latin.score, 100);
  assert.equal(evaluateSpokenAttempt('女儿', 'nu: er', 'nǚ ér').verdict, 'pass');
  assert.equal(evaluateSpokenAttempt('你好吗', 'ni hao ma extra', 'nǐ hǎo ma').verdict, 'retry');
});

test('long prompts require ordered coverage and precision; script and numerals normalize in both directions', () => {
  const target = '我今天早上去了公园';
  const good = evaluateSpokenAttempt(target, '今天早上去公园');
  assert.equal(good.verdict, 'pass');
  assert.ok(good.coverage >= 0.75);
  assert.ok(good.f1 >= 0.72);
  assert.equal(evaluateSpokenAttempt(target, '去了公园').verdict, 'retry');
  const padded = evaluateSpokenAttempt(target, target + '啊'.repeat(40));
  assert.equal(padded.coverage, 1);
  assert.ok(padded.f1 < 0.72);
  assert.equal(padded.verdict, 'retry');
  for (const [a, b] of [
    ['妈妈去买文具', '媽媽去買文具'], ['這裡', '这里'], ['头发', '頭髮'],
    ['八点五十分', '8點50分'], ['十', '10'], ['两个人', '2個人'], ['零', '０'], ['九', '9'],
  ]) {
    assert.equal(evaluateSpokenAttempt(a, b).verdict, 'pass', a + ' / ' + b);
    assert.equal(evaluateSpokenAttempt(b, a).verdict, 'pass', b + ' / ' + a);
  }
  assert.deepEqual(getSpokenTargetCharacters('8点50分').map(({ indices }) => indices), [[0], [1], [2, 3], [2, 3], [4]]);
  assert.equal(evaluateSpokenAttempt('两全', '二全').verdict, 'retry');
});

test('the browser recognizer can stop to capture a result or abort and discard late results', async (t) => {
  let instance;
  class BrowserSpeechRecognition {
    constructor() { instance = this; }
    start() {}
    stop() { this.onresult?.({ results: [[{ transcript: '你好', confidence: 1 }]] }); }
    abort() { this.aborted = true; }
  }
  const previous = globalThis.window;
  globalThis.window = { SpeechRecognition: BrowserSpeechRecognition };
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const recognizer = createSpeechRecognizer();
  const result = recognizer.listenOnce();
  recognizer.stop();
  assert.equal((await result).transcript, '你好');
  const interrupted = recognizer.listenOnce();
  recognizer.abort();
  assert.equal(instance.aborted, true);
  instance.onresult({ results: [[{ transcript: '迟到', confidence: 1 }]] });
  await assert.rejects(interrupted, /cancelled/);
});

test('only passed speaking checks log guided evidence and the new cards use warm UI tokens', () => {
  const card = read('src/components/study/SpeakingPractice.tsx');
  const workshop = read('src/components/SpeakingWorkshop.tsx');
  assert.equal((card.match(/await logStudyActivity\(/g) ?? []).length, 1);
  assert.match(card, /if \(evaluation\.verdict !== 'pass' \|\| !lessonId \|\| !logPass[\s\S]*await logStudyActivity\(/);
  assert.match(card, /guided-speak-\$\{canonicalLessonId\}/);
  const finish = card.slice(card.indexOf('const finish ='), card.indexOf('const isListening ='));
  assert.doesNotMatch(finish, /logStudyActivity|completePass|evaluateSpokenAttempt/);
  assert.ok(card.includes('Record & compare with model'));
  assert.ok(card.includes('Listen & continue'));
  assert.ok(card.includes('Skip / Can’t speak right now'));
  assert.match(workshop, /speak-\$\{lesson\.id\}-\$\{idx\}/);
  for (const path of ['ReaderPartView.tsx', 'SpeakingPractice.tsx']) {
    assert.doesNotMatch(read('src/components/study/' + path),
      /#ffffff|rgb\(23 36 51|animate-pulse|transition-all|scale\(0\)|line-clamp-2|text-\[(?:[89]|10)px\]/i);
  }
});

test('the Foundation route modes round-trip and speaking prompts follow the Book 1 primer boundary', () => {
  for (const mode of ['read', 'listen', 'speak', 'words']) {
    const route = parseAppRoute('/b2/lesson/5', '?mode=' + mode);
    assert.equal(route.lessonMode, mode);
    assert.equal(buildAppPath(route), '/b2/lesson/5?mode=' + mode);
  }
  let primers = 0;
  let sentences = 0;
  for (const book of ['b1', 'b2', 'b3', 'b4']) {
    for (let lesson = 1; lesson <= 12; lesson++) {
      if (getLessonStudyContext(book, lesson).keySentence) sentences++;
      else {
        assert.ok(book === 'b1' && lesson <= 6);
        primers++;
      }
    }
  }
  assert.equal(primers, 6);
  assert.equal(sentences, 42);
});

test('Astra #6: fragment progress is owner-scoped and persisted learner logs decide credit', (t) => {
  const values = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const sentenceId = 'l6-m1';
  const fragments = buildReaderParts(ALL_LESSONS[5], 'main').flatMap(({ items }) => items)
    .filter((item) => item.sentenceId === sentenceId);
  assert.ok(fragments.length > 1);
  const bySentence = new Map([[sentenceId, fragments]]);
  const ownerA = getBookPreferenceOwnerScope('owner-a');
  const ownerB = getBookPreferenceOwnerScope('owner-b');
  const a = { listened: new Set(fragments.map(({ fragmentId }) => fragmentId)), credited: new Set([sentenceId]) };
  saveReaderFragmentProgress(ownerA, 'lesson-6', 'main', a);
  const creditedLogs = [{ lexemeId: 'listen-' + sentenceId }];
  const load = (scope, logs) => loadReaderFragmentProgress(scope, 'lesson-6', 'main', logs, bySentence.keys());
  assert.deepEqual(load(ownerA, creditedLogs), a);
  assert.equal(load(ownerA, []).credited.size, 0, 'a stale local credit cannot replace persisted evidence');

  const b = load(ownerB, []);
  assert.equal(b.listened.size, 0);
  assert.equal(b.credited.size, 0);
  assert.equal(areAllFragmentsListened(sentenceId, bySentence, b.listened), false);
  for (const { fragmentId } of fragments) b.listened.add(fragmentId);
  assert.equal(areAllFragmentsListened(sentenceId, bySentence, b.listened), true);
  saveReaderFragmentProgress(ownerB, 'lesson-6', 'main', b);
  assert.deepEqual(load(ownerB, [{ lexemeId: 'read-' + sentenceId }]).credited, new Set([sentenceId]));
  assert.equal(load(ownerA + '.after-db-reset', []).listened.size, 0);
  const reader = read('src/pages/ReaderPage.tsx');
  assert.match(reader, /getLearnerDataRevision\(\) !== learnerData\.revision/);
  assert.match(reader, /reviewLogs\.where\('lexemeId'\)\.anyOf\(getReaderListeningLogKeys\(sentenceId\)\)/);
});

test('Astra #8: all Book 5 prose fragments fit in 55 characters, including grouped quotes and clause splits', () => {
  const affected = new Set(['l8-m4', 'l9-r3', 'l9-m2']);
  for (const lesson of ALL_LESSONS) {
    for (const register of ['main', 'reading']) {
      for (const part of buildReaderParts(lesson, register)) {
        if (part.poemId) continue;
        for (const item of part.items) {
          assert.ok(item.charEnd - item.charStart <= 55, item.sentenceId);
          if (item.isFragment) affected.delete(item.sentenceId);
        }
      }
    }
  }
  assert.deepEqual([...affected], []);
});

test('Astra #9: Mark Lesson Read is limited to the final main-text part or full main text', () => {
  for (const lesson of ALL_LESSONS) {
    for (const register of ['main', 'reading', 'dialogue', 'adult']) {
      const count = buildReaderParts(lesson, register).length;
      for (let index = 0; index < count; index++) {
        assert.equal(canMarkWholeLessonRead(register, index, count, 'parts'),
          register === 'main' && index === count - 1, lesson.id + ' ' + register);
      }
      assert.equal(canMarkWholeLessonRead(register, -1, count, 'full'), register === 'main' && count > 0);
      if (register === 'adult' || (register === 'dialogue' && lesson.number >= 10)) {
        assert.equal(count, 1);
        assert.equal(canMarkWholeLessonRead(register, 0, 1, 'parts'), false);
      }
    }
  }
  assert.equal(canMarkWholeLessonRead('main', -1, 0, 'full'), false);
  assert.match(read('src/components/study/ReaderPartView.tsx'), /Section complete/);
  assert.match(read('src/pages/ReaderPage.tsx'), /: canMarkRead \? \([\s\S]*?Mark Lesson Read/);
});

test('FreeDiscussion guards activeClip before reading createdAt', () => {
  const workshop = read('src/components/SpeakingWorkshop.tsx');
  assert.match(
    workshop,
    /const storageNote = !activeClip\s*\?\s*''\s*:\s*isTemporaryClip[\s\S]*?new Date\(activeClip\.createdAt\)\.toLocaleDateString\(\)/
  );
});
