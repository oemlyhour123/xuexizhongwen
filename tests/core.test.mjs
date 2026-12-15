import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOOK5_LOOK_ALIKES,
  BOOK5_MEASURE_WORD_REFERENCE,
  BOOK5_POLYPHONES,
  BOOK5_REVIEWS,
} from '../src/data/book5Reviews.ts';
import {
  ALL_LESSONS,
  BOOK5_UNITS,
  getHanziInLesson,
  HANZI_BY_CHAR,
  LEXEME_MAP,
} from '../src/data/curriculum.ts';
import {
  buildDailyQueue,
  computeFourStrands,
  createInitialRecord,
  gradeRecord,
  Rating,
  reviveFsrsCard,
  State,
} from '../src/lib/fsrs.ts';
import {
  matchToneNumberedPinyin,
  numberedToMarkedPinyin,
  shouldShowPinyin,
} from '../src/lib/pinyinTools.ts';
import { lintZaojuSentence } from '../src/lib/zaojuLinter.ts';

test('zaojuLinter catches real slide errors', () => {
  const s1 = lintZaojuSentence('这个衣服紧的，我热机了');
  assert.ok(s1.some((i) => i.ruleId === 'measure-word-mismatch' && i.span === '这个衣服'));
  assert.ok(s1.some((i) => i.ruleId === 'ime-homophone' && i.span === '热机了'));

  const s2 = lintZaojuSentence('这个圆珠笔极了容易');
  assert.ok(s2.some((i) => i.ruleId === 'measure-word-mismatch' && i.span === '这个圆珠笔'));
  assert.ok(s2.some((i) => i.ruleId === 'jile-word-order'));

  const s3 = lintZaojuSentence('弟弟多去Chip Mong超市买零食');
  assert.ok(s3.some((i) => i.ruleId === 'frequency-duo-vs-changchang' && i.span === '多去'));

  const s4 = lintZaojuSentence('这个商店的设计费了我不少钱');
  assert.ok(s4.some((i) => i.ruleId === 'measure-word-mismatch' && i.span === '这个商店'));
  assert.ok(s4.some((i) => i.ruleId === 'spend-money-hua'));
});

test('zaojuLinter catches Book 5 Review traps & accepts clean Chinese', () => {
  assert.ok(lintZaojuSentence('越来越很繁华。').some((i) => i.ruleId === 'yuelaiyue-redundancy'));
  assert.ok(lintZaojuSentence('我今天很饱吃了。').some((i) => i.ruleId === 'de-complement-order'));
  assert.ok(lintZaojuSentence('常常我练习说中文。').some((i) => i.ruleId === 'adverb-before-subject'));
  assert.ok(lintZaojuSentence('这顿饭花了才二十多美元。').some((i) => i.ruleId === 'cai-placement'));
  assert.ok(lintZaojuSentence('今天是15日6月1998年。').some((i) => i.ruleId === 'date-order'));

  const clean = lintZaojuSentence('这顿饭才花了二十多美元。', '美元');
  assert.equal(clean.length, 0);
});

test('ts-fsrs wrapper grades, revives ISO dates, buries siblings, and smooths backlogs', () => {
  const t0 = new Date('2026-12-01T08:00:00.000Z');
  const rec = createInitialRecord('w-chaoshi', t0);
  assert.equal(rec.fsrsCard.state, State.New);

  // Grade Good twice across simulated days to promote skillStage
  const g1 = gradeRecord(rec, Rating.Easy, t0, 0.88);
  assert.equal(g1.updated.skillStage, 'listen-tone');
  assert.ok(g1.updated.fsrsCard.stability > 0);

  // Simulate JSON round-trip where Dates become ISO strings
  const serialized = JSON.parse(JSON.stringify(g1.updated));
  const revivedCard = reviveFsrsCard(serialized.fsrsCard);
  assert.ok(revivedCard.due instanceof Date);

  // Sibling burying: a card reviewed today must not reappear in today's queue
  const queueSameDay = buildDailyQueue([g1.updated], { newPerDay: 12, maxReviewsPerDay: 60, desiredRetention: 0.88 }, t0);
  assert.equal(queueSameDay.queue.length, 0);
  assert.equal(queueSameDay.reviewedTodayCount, 1);

  // Daily cap & backlog smoother: 10 overdue reviews + 5 new cards with maxReviewsPerDay=4
  const pastDue = new Date('2026-12-01T00:00:00.000Z');
  const now = new Date('2026-12-15T09:00:00.000Z');
  const overdueRecords = Array.from({ length: 10 }, (_, idx) => {
    const r = createInitialRecord(`due-${idx}`, pastDue);
    r.fsrsCard.state = State.Review;
    r.fsrsCard.due = pastDue;
    r.fsrsCard.stability = idx + 1;
    r.fsrsCard.reps = 2;
    return r;
  });
  const newRecords = Array.from({ length: 5 }, (_, idx) => createInitialRecord(`new-${idx}`, now));

  const capped = buildDailyQueue(
    [...overdueRecords, ...newRecords],
    { newPerDay: 3, maxReviewsPerDay: 4, desiredRetention: 0.88 },
    now
  );
  assert.equal(capped.queue.length, 4);
  assert.equal(capped.totalDueRaw, 10);
  assert.equal(capped.backlogOverflow, 6);
  // Backlog pauses new cards
  assert.ok(capped.queue.every((item) => item.lexemeId.startsWith('due-')));

  // Four strands tracker
  const strands = computeFourStrands(
    [
      { lexemeId: 'a', rating: 3, strand: 'input', durationSec: 60, timestamp: now.toISOString() },
      { lexemeId: 'b', rating: 3, strand: 'output', durationSec: 60, timestamp: now.toISOString() },
    ],
    now
  );
  assert.equal(strands.input.pct, 50);
  assert.equal(strands.output.pct, 50);
});

test('adaptive Pinyin visibility and tone-numbered Pinyin matcher', () => {
  assert.equal(numberedToMarkedPinyin('chao1shi4'), 'chāoshì');
  assert.equal(numberedToMarkedPinyin('lv4'), 'lǜ');
  assert.equal(matchToneNumberedPinyin('chao1', 'chāo', 1).matches, true);
  assert.equal(matchToneNumberedPinyin('chao', 'chāo', 1).matches, false);
  assert.equal(matchToneNumberedPinyin('chao2', 'chāo', 1).matches, false);

  const state = {
    prereqKnownChars: new Set(['我', '去']),
    prereqNeedsReviewChars: new Set(['买']),
    masteredLexemeIds: new Set(['w-chaoshi']),
  };

  const b14Known = { text: '我去', source: 'book1-4' };
  const b14Flagged = { text: '买', source: 'book1-4' };
  const b14Unknown = { text: '文具', source: 'book1-4' };
  const b5Mastered = { text: '超市', source: 'book5-new', lexemeId: 'w-chaoshi' };
  const b5New = { text: '漂亮', source: 'book5-new', lexemeId: 'w-piaoliang' };

  assert.equal(shouldShowPinyin('adaptive', b14Known, state), false);
  assert.equal(shouldShowPinyin('adaptive', b14Flagged, state), true);
  assert.equal(shouldShowPinyin('adaptive', b14Unknown, state), true);
  assert.equal(shouldShowPinyin('adaptive', b5Mastered, state), false);
  assert.equal(shouldShowPinyin('adaptive', b5New, state), true);

  assert.equal(shouldShowPinyin('new-only', b14Unknown, state), false);
  assert.equal(shouldShowPinyin('new-only', b5Mastered, state), true);
  assert.equal(shouldShowPinyin('full', b14Known, state), true);
  assert.equal(shouldShowPinyin('off', b5New, state), false);
});

test('zaojuLinter catches Units 2–4 & Total Review traps & accepts clean Mandarin', () => {
  assert.ok(
    lintZaojuSentence('那时他因为父亲不同意，但是他的决心一直没有改变。').some(
      (i) => i.ruleId === 'yinwei-danshi'
    )
  );
  assert.ok(
    lintZaojuSentence('二十分钟多后，我们就到了家。').some(
      (i) => i.ruleId === 'approximate-duo-order'
    )
  );
  assert.ok(
    lintZaojuSentence('怎么能天天让您给我讲数学题吗？').some(
      (i) => i.ruleId === 'zenme-ma-conflict'
    )
  );
  assert.ok(
    lintZaojuSentence('这么大的象有几重呢？').some((i) => i.ruleId === 'ji-vs-duo-weight')
  );
  assert.ok(
    lintZaojuSentence('架子上挂着一棵葡萄。').some((i) => i.ruleId === 'tree-ke-vs-seed-ke')
  );
  assert.ok(
    lintZaojuSentence('她跳舞了一次又一次。').some((i) => i.ruleId === 'separable-vo-placement')
  );
  assert.ok(
    lintZaojuSentence('我的剑是掉下去的从这儿。').some((i) => i.ruleId === 'shide-location-order')
  );
  assert.ok(
    lintZaojuSentence('你弄我的喝水脏了。').some((i) => i.ruleId === 'ba-before-result')
  );
  assert.ok(
    lintZaojuSentence('这个大象花了一百快钱，大像年记大了，还去了华桥街。').filter(
      (i) => i.ruleId === 'ime-homophone' || i.ruleId === 'measure-word-mismatch'
    ).length >= 4
  );

  assert.equal(
    lintZaojuSentence('他们花了二十多分钟才称出那头大象有多重。', '大象').length,
    0
  );
  assert.equal(
    lintZaojuSentence('虽然父亲不同意，但是李时珍一直没有放弃。', '一直').length,
    0
  );
});

test('Book 5 curriculum integrity across all 12 lessons, 4 units & polyphone precedence', () => {
  assert.equal(ALL_LESSONS.length, 12);
  assert.equal(BOOK5_UNITS.length, 4);

  // Main 生字 must always win over reading-only occurrences on collision
  assert.equal(HANZI_BY_CHAR.get('每')?.lessonId, 'lesson-6');
  assert.equal(HANZI_BY_CHAR.get('因')?.lessonId, 'lesson-12');
  assert.equal(HANZI_BY_CHAR.get('越')?.lessonId, 'lesson-8');
  assert.equal(HANZI_BY_CHAR.get('重')?.lessonId, 'lesson-10');

  // Dual lexemes for 行 in L1 vs L4
  assert.ok(LEXEME_MAP.has('c-行'));
  assert.ok(LEXEME_MAP.has('c-行-xing'));
  assert.equal(getHanziInLesson('lesson-1', '行')?.pinyin, 'háng');
  assert.equal(getHanziInLesson('lesson-4', '行')?.pinyin, 'xíng');
});

test('Book 5 reviews, polyphones, look-alikes & measure word reference coverage', () => {
  assert.equal(BOOK5_REVIEWS.length, 5);
  assert.deepEqual(
    BOOK5_REVIEWS.map((r) => r.id),
    ['review-1', 'review-2', 'review-3', 'review-4', 'final-review']
  );
  assert.equal(BOOK5_POLYPHONES.length, 24);
  assert.equal(BOOK5_LOOK_ALIKES.length, 30);
  assert.equal(BOOK5_MEASURE_WORD_REFERENCE.length, 26);
});
