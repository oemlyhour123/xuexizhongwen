import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ZHONGWEN_BOOK_VOLUMES } from '../src/data/bookCatalog.ts';
import { ALL_LESSONS, getHanziInLesson, getHanziLexemeId } from '../src/data/curriculum.ts';
import { buildTtsAudioUrl } from '../src/lib/audio.ts';
import { splitMarkedSyllables, splitPinyinSyllables } from '../src/lib/pinyinTools.ts';
import { parseTtsQuery } from '../api/tts.mjs';
import { getWordLexicon, normalizeLexiconPinyin } from '../src/data/wordLexicon.ts';
import { BOOK1_TO_4_GLOSSARY } from '../src/data/zhongwenBridge.ts';
import {
  advancePracticeRound,
  buildGuidedPracticeItems,
  checkPracticeAnswer,
  selectPracticeOption,
  startPracticeRound,
} from '../src/lib/guidedVocabularyPractice.ts';
import {
  buildCurriculumWordIndex,
  getFirstCharacterIntroduction,
  getLessonVocabulary,
  getRelatedWordsForChar,
  getUnitVocabulary,
} from '../src/lib/lessonVocabulary.ts';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const placeholder = /Books 1[–-]4 vocabulary\s*\(/i;
const allLessons = ZHONGWEN_BOOK_VOLUMES.flatMap(({ bookId, lessonCount }) =>
  Array.from({ length: lessonCount }, (_, index) => getLessonVocabulary(bookId, index + 1))
);
const allUnits = ZHONGWEN_BOOK_VOLUMES.flatMap(({ bookId, unitTitles }) =>
  unitTitles.map((_, index) => getUnitVocabulary(bookId, index + 1))
);
const locationOrder = ({ bookId, lessonNumber }) => 100 * Number(bookId.slice(1)) + lessonNumber;

test('all Books 1–4 glossary words have verified English definitions', () => {
  const lexicon = getWordLexicon();
  assert.doesNotMatch(read('src/data/exampleWordLexicon.ts'), placeholder);
  for (const entry of lexicon.entries.values()) assert.doesNotMatch(entry.en, placeholder, entry.word);
  for (const { word } of BOOK1_TO_4_GLOSSARY) assert.match(lexicon.lookup(word)?.en ?? '', /[a-z]/i, word);
  assert.match(lexicon.lookup('大门').en, /main gate|front door/i);
  assert.match(lexicon.lookup('后面').en, /behind|at the back/i);
  assert.match(lexicon.lookup('还是').en, /still|or/i);
});

test('all 60 lessons and 20 units classify core and reading characters disjointly', () => {
  assert.equal(allLessons.length, 60);
  assert.equal(allUnits.length, 20);
  let splitAcrossUnit = false;
  let distinguishedFuture = false;
  let distinguishedUnmapped = false;
  for (const scope of [...allLessons, ...allUnits]) {
    const lessons = scope.scope === 'unit' ? scope.lessonNumbers : [scope.lessonNumber];
    const contains = (entry) => entry.bookId === scope.bookId && lessons.includes(entry.lessonNumber);
    const tiles = [...scope.introduced, ...scope.reused, ...scope.supplementary];
    assert.equal(new Set(tiles.map(({ char }) => char)).size, tiles.length);
    for (const tile of scope.introduced) {
      assert.ok(contains(tile));
      assert.deepEqual(tile, getFirstCharacterIntroduction(tile.char));
    }
    for (const tile of scope.reused) {
      const introduction = getFirstCharacterIntroduction(tile.char);
      assert.ok(locationOrder(introduction) < locationOrder({ bookId: scope.bookId, lessonNumber: lessons[0] }));
      if (tile.lexemeId === introduction.lexemeId) assert.deepEqual(tile, introduction);
      else {
        assert.ok(contains(tile));
        assert.equal(tile.lexemeId, getHanziLexemeId(getHanziInLesson('lesson-' + tile.lessonNumber, tile.char)));
      }
      assert.ok(scope.newWords.some(({ word }) => word.includes(tile.char)));
    }
    for (const tile of scope.supplementary) {
      assert.ok(contains(tile));
      assert.ok(ALL_LESSONS[tile.lessonNumber - 1].readingHanzi.some(({ char }) => char === tile.char));
    }
    for (const tile of scope.futureConstituents) {
      distinguishedFuture = true;
      assert.ok(locationOrder(tile) > locationOrder({ bookId: scope.bookId, lessonNumber: lessons.at(-1) }));
    }
    for (const char of scope.unmappedConstituents) {
      distinguishedUnmapped = true;
      assert.equal(getFirstCharacterIntroduction(char), undefined);
    }
    if (scope.scope === 'unit') {
      const lessonScopes = lessons.map((number) => getLessonVocabulary(scope.bookId, number));
      const introductions = new Set(lessonScopes.flatMap((lesson) => lesson.introduced.map(({ char }) => char)));
      assert.deepEqual(new Set(scope.introduced.map(({ char }) => char)), introductions);
      for (const { char } of lessonScopes.flatMap((lesson) => lesson.reused)) {
        if (!introductions.has(char)) continue;
        splitAcrossUnit = true;
        assert.ok(!scope.reused.some((tile) => tile.char === char));
      }
    }
  }
  assert.ok(splitAcrossUnit && distinguishedFuture && distinguishedUnmapped);
});

test('curriculum index preserves every verified occurrence and indexes actual Hanzi membership', () => {
  const index = buildCurriculumWordIndex();
  assert.equal(buildCurriculumWordIndex(), index);
  assert.ok(Object.isFrozen(index));
  assert.ok(Object.isFrozen(index.getLesson('b5', 1).occurrences));
  assert.equal(allLessons.flatMap(({ occurrences }) => occurrences).filter(({ source }) => source === 'glossary').length,
    BOOK1_TO_4_GLOSSARY.length);

  for (const lesson of ALL_LESSONS) {
    const { occurrences } = getLessonVocabulary('b5', lesson.number);
    assert.equal(occurrences.filter(({ source }) => source === 'vocab').length, lesson.vocab.length);
    assert.equal(occurrences.filter(({ source }) => source === 'reading-vocab').length, lesson.readingVocab.length);
    const verifiedCompounds = [...lesson.hanzi, ...lesson.readingHanzi].flatMap(({ char, compounds }) =>
      compounds.filter(({ word }) => word.includes(char))
    );
    assert.equal(occurrences.filter(({ source }) => source === 'compound').length, verifiedCompounds.length);
  }

  for (const { occurrences } of allLessons) {
    for (const occurrence of occurrences) {
      assert.ok(index.getWordOccurrences(occurrence.word).includes(occurrence));
      assert.match(occurrence.en, /[a-z]/i, occurrence.word);
      if (occurrence.compoundOf) assert.ok(occurrence.word.includes(occurrence.compoundOf));
    }
  }
  assert.ok(!getRelatedWordsForChar('刷', 'b5', 12).some(({ word }) => word === '挡风玻璃'));
  assert.ok(getRelatedWordsForChar('挡', 'b5', 12).some(({ word, compoundOf }) => word === '挡风玻璃' && compoundOf === '挡'));
  assert.ok(getRelatedWordsForChar('窗', 'b5', 12).every(({ word }) => word.includes('窗')));
});

test('related words unlock at their earliest verified occurrence, relative to the selected lesson', () => {
  const getGate = (book, lesson) => getRelatedWordsForChar('大', book, lesson).find(({ word }) => word === '大门');
  const before = getGate('b1', 9);
  const at = getGate('b1', 10);
  const after = getGate('b5', 1);
  assert.deepEqual(before.unlocksAt, { bookId: 'b1', lessonNumber: 10, unitNumber: 4 });
  assert.equal(before.locked, true);
  assert.equal(at.locked, false);
  assert.equal(after.locked, false);
  assert.equal(getGate('b1', 9).locked, true);
  assert.equal(before.occurrences, after.occurrences);

  const bookFive = getLessonVocabulary('b5', 1).newWords.find(({ source }) => source === 'vocab');
  const findWord = (book, lesson) =>
    getRelatedWordsForChar(Array.from(bookFive.word)[0], book, lesson).find(({ word }) => word === bookFive.word);
  assert.equal(findWord('b4', 12).locked, true);
  assert.deepEqual(findWord('b5', 1).unlocksAt, { bookId: 'b5', lessonNumber: 1, unitNumber: 1 });
  assert.equal(findWord('b5', 1).locked, false);
});

test('all curricula yield usable short rounds, including the seven character-only lessons', () => {
  for (const scope of [...allLessons, ...allUnits]) {
    for (const seed of [0, 1, 4]) {
      const items = buildGuidedPracticeItems(scope, seed);
      assert.ok(items.length >= 5 && items.length <= 8);
      assert.equal(new Set(items.map(({ id }) => id)).size, items.length);
      for (const { options, answer, kind, target, prompt } of items) {
        assert.ok(options.length === 3 || options.length === 4);
        assert.equal(new Set(options).size, options.length);
        assert.ok(options.includes(answer));
        assert.ok(target.pinyin && target.en);
        if (kind === 'cloze') {
          assert.ok(prompt.includes('＿＿'));
          assert.ok(!prompt.includes(answer));
        }
      }
    }
  }
  const foundation = [
    ...Array.from({ length: 6 }, (_, index) => ['b1', index + 1]),
    ['b4', 7],
  ];
  for (const [bookId, lesson] of foundation) {
    const scope = getLessonVocabulary(bookId, lesson);
    assert.equal(scope.occurrences.length, 0);
    assert.ok(scope.introduced.length >= 5);
    assert.equal(scope.reused.length + scope.supplementary.length, 0);
    for (const { target } of buildGuidedPracticeItems(scope)) {
      assert.ok(scope.introduced.some(({ char }) => char === target.word));
      assert.ok(target.lexemeId);
    }
  }
});

test('practice answers can change before check, and misses or skips requeue at most twice', () => {
  const items = buildGuidedPracticeItems(getLessonVocabulary('b1', 1));
  let round = startPracticeRound(items);
  const first = round.queue[0].item;
  const incorrect = first.options.find((option) => option !== first.answer);
  assert.equal(checkPracticeAnswer(round), round);
  round = selectPracticeOption(round, incorrect);
  round = selectPracticeOption(round, first.answer);
  round = checkPracticeAnswer(round);
  assert.equal(round.firstPassCorrect, 1);
  assert.equal(selectPracticeOption(round, incorrect), round);
  round = advancePracticeRound(round);

  const pending = items.slice(1).map(({ id }) => id);
  const order = [];
  while (round.phase !== 'complete' && order.length <= 3 * pending.length) {
    order.push(round.queue[0].item.id);
    round = advancePracticeRound(checkPracticeAnswer(round, true));
  }
  assert.deepEqual(order, [...pending, ...pending, ...pending]);
  assert.equal(round.phase, 'complete');
  assert.equal(round.firstPassCorrect, 1);
  assert.equal(round.itemCount, items.length);
});

test('vocabulary browsing and choice practice stay separate from grading and use the warm UI tokens', () => {
  for (const filename of ['LessonVocabularyGrid', 'CharacterDetailSheet', 'ChoiceExercise', 'GuidedPracticeModal']) {
    const source = read(`src/components/study/${filename}.tsx`);
    assert.doesNotMatch(source, /#ffffff|rgb\(23\s+36\s+51|animate-pulse|transition-all|scale\(0\)|line-clamp-2|text-\[(?:8|9|10)px\]/i, filename);
    assert.doesNotMatch(source, /\b(?:saveQuizAttempt|applyQuizOutcomesToFsrs|commitReviewGrade|gradeRecord|enrollLessonIntoFsrs|recordStrokePracticeResult)\b/, filename);
  }
  const builder = read('src/lib/guidedVocabularyPractice.ts');
  assert.doesNotMatch(builder, /\b(?:saveQuizAttempt|applyQuizOutcomesToFsrs|commitReviewGrade|gradeRecord)\b/);
  const modal = read('src/components/study/GuidedPracticeModal.tsx');
  assert.match(modal, /isShortcutBlocked\(event, \{ allowWhenDialogOpen: true \}\)/);
  assert.match(modal, /if \(!open \|\| phase === 'complete'\) return/);
  assert.match(read('src/pages/HanziLabPage.tsx'), /label: 'Word List'[\s\S]*<LessonVocabularyGrid/);
  assert.match(read('src/components/LessonStudio.tsx'), /label: 'Words & Hanzi'[\s\S]*<LessonVocabularyGrid/);
  assert.match(read('src/App.tsx'), /handleVocabularyWriting[\s\S]*getCanonicalLessonId\(bookId, lessonNumber\)/);
});

test('Astra #3: Book 5 Lesson 4 and Unit 2 use the xíng tile and its writing identity', () => {
  assert.equal(getFirstCharacterIntroduction('行').lexemeId, 'c-行');
  assert.equal(getFirstCharacterIntroduction('行').pinyin, 'háng');
  assert.equal(getFirstCharacterIntroduction('行').lessonNumber, 1);
  for (const scope of [getLessonVocabulary('b5', 4), getUnitVocabulary('b5', 2)]) {
    const tile = scope.reused.find(({ char }) => char === '行');
    assert.ok(tile);
    assert.equal(tile.lexemeId, 'c-行-xing');
    assert.equal(tile.pinyin, 'xíng');
    assert.equal(tile.lessonNumber, 4);
    assert.match(tile.en, /to walk; okay/);
    assert.ok(!scope.introduced.some(({ char }) => char === '行'));
    const writingItem = getHanziInLesson('lesson-' + tile.lessonNumber, tile.char);
    assert.equal(getHanziLexemeId(writingItem), tile.lexemeId);
  }
});

test('Astra #12: vocabulary pinyin splits vowel-initial syllables and remains valid for TTS', () => {
  assert.deepEqual(splitPinyinSyllables("cí'ài"), ['cí', 'ài']);
  assert.deepEqual(splitPinyinSyllables("hēi'àn"), ['hēi', 'àn']);
  assert.deepEqual(splitPinyinSyllables('yòuèyòukě'), ['yòu', 'è', 'yòu', 'kě']);
  assert.deepEqual(splitMarkedSyllables('  cíài  ', 4), ['cíài']);
  assert.equal(normalizeLexiconPinyin('cíài', '四字词语'), 'cíài');
  for (const [word, expected] of [['慈爱', 'cí ài'], ['黑暗', 'hēi àn'], ['又饿又渴', 'yòu è yòu kě']]) {
    assert.equal(getWordLexicon().lookup(word).pinyin, expected, word);
    const url = new URL(buildTtsAudioUrl(word, 'female', expected), 'https://example.test');
    const parsed = parseTtsQuery(url.searchParams);
    assert.equal(parsed.ok, true, word);
    assert.equal(parsed.pinyin, expected, word);
  }
});
