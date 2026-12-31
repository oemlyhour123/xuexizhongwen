import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getBook1To4Lesson, getLessonBridgeStats } from '../src/data/zhongwenBridge.ts';
import {
  clearBookPreference,
  getBookPreferenceOwnerScope,
  readBookPreference,
  resolveBootBookContext,
  updateActiveBookPreference,
} from '../src/lib/activeBook.ts';
import { computePlacementRecommendation } from '../src/lib/placementRecommendation.ts';
import { enrollBookUnitWith } from '../src/lib/reviewSummary.ts';
import { buildAppPath, parseAppRoute, resolveCanonicalRoute } from '../src/lib/router.ts';
import { getDestinationTitle, MORE_MOBILE_TABS, PRIMARY_MOBILE_TABS, STUDIO_NAV_ITEMS } from '../src/components/shell/navConfig.ts';
import { getCanonicalLessonId, getLessonStudyContext } from '../src/lib/studyContext.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(rootDir, rel), 'utf8');

test('Practice links follow the active book on desktop, mobile, and explicit entry', () => {
  const practice = STUDIO_NAV_ITEMS.find((item) => item.id === 'practice');
  assert.equal(practice.group, 'primary');
  assert.equal(getDestinationTitle(practice.id), 'Practice');
  assert.ok(MORE_MOBILE_TABS.includes(practice.id));
  assert.ok(PRIMARY_MOBILE_TABS.length + 1 <= 5);
  assert.match(read('src/components/shell/MoreSheet.tsx'), /buildAppPath\(\{ tab: 'practice', bookId: activeBookId \}\)/);

  for (const bookId of ['b1', 'b2', 'b3', 'b4', 'b5']) {
    const path = buildAppPath({ tab: practice.id, bookId });
    assert.equal(path, '/' + bookId + '/practice');
    const route = parseAppRoute(path);
    assert.deepEqual(route, { tab: 'practice', bookId });
    assert.deepEqual(resolveCanonicalRoute(path).route, route);
    assert.deepEqual(resolveBootBookContext({
      pathname: path, ownerScope: 'test', preference: null,
      records: [], logs: [], quizAttempts: [], zaojuEntries: [], prereqs: [],
    }), { kind: 'route', bookId, source: 'url' });
  }
});

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function makePlacementResult(pcts) {
  const total = 7;
  const books = [1, 2, 3, 4].map((book, idx) => {
    const pct = pcts[idx];
    const correct = Math.round((pct / 100) * total);
    const actualPct = Math.round((correct / total) * 100);
    return {
      book,
      correct,
      total,
      pct: actualPct,
      recommendedKnown: actualPct >= 80,
    };
  });
  const totalCorrect = books.reduce((sum, b) => sum + b.correct, 0);
  const totalItems = books.reduce((sum, b) => sum + b.total, 0);
  return {
    books,
    totalCorrect,
    totalItems,
    recommendedKnownBooks: books.filter((b) => b.recommendedKnown).map((b) => b.book),
    missedChars: [],
  };
}

test('Integration 1: clean first-time launch has zero Book 5 auto-seeding and no preselected volume', () => {
  // 1a. db.ts ensureSeeded() migrates orphans only and never auto-enrolls Book 5 lesson-1.
  const dbSrc = read('src/lib/db.ts');
  const ensureIdx = dbSrc.indexOf('export async function ensureSeeded');
  assert.ok(ensureIdx !== -1, 'src/lib/db.ts must export ensureSeeded()');
  const nextFnIdx = dbSrc.indexOf('\n/**\n * Resolves a lexeme canonically', ensureIdx);
  const scopedEnsure =
    nextFnIdx !== -1 ? dbSrc.slice(ensureIdx, nextFnIdx) : dbSrc.slice(ensureIdx, ensureIdx + 400);

  assert.ok(
    scopedEnsure.includes('migrateOrphanLexemeRecords()'),
    'ensureSeeded() must run migrateOrphanLexemeRecords()'
  );
  assert.ok(
    !scopedEnsure.includes('enrollLessonIntoFsrs'),
    'ensureSeeded() must NOT call enrollLessonIntoFsrs (no unconditional Book 5 auto-seed)'
  );
  assert.ok(
    !scopedEnsure.includes("'lesson-1'"),
    'ensureSeeded() must NOT reference lesson-1'
  );

  // 1b. resolveBootBookContext on clean state at "/" returns chooser with no preselection.
  const storage = createMemoryStorage();
  const ownerScope = getBookPreferenceOwnerScope(null);
  clearBookPreference(ownerScope, storage);

  const boot = resolveBootBookContext({
    pathname: '/',
    search: '',
    ownerScope,
    storage,
    records: [],
    logs: [],
    quizAttempts: [],
    zaojuEntries: [],
    prereqs: [],
  });
  assert.deepEqual(boot, { kind: 'chooser', reason: 'clean' });
  assert.equal(boot.suggestedBook, undefined);

  // 1c. BookSelectionPage uses BookSeriesShelf with ctaMode="volume" and never preselects Book 5 on clean launch.
  const chooserSrc = read('src/pages/BookSelectionPage.tsx');
  assert.ok(chooserSrc.includes('<BookSeriesShelf'), 'BookSelectionPage must render BookSeriesShelf');
  assert.ok(
    chooserSrc.includes('ctaMode="volume"'),
    'BookSelectionPage must configure BookSeriesShelf with ctaMode="volume"'
  );
  assert.ok(
    chooserSrc.includes("reason === 'switch' && currentBookId"),
    'BookSelectionPage must only set selectedBook when switching volumes, never on clean launch'
  );
  assert.ok(
    !chooserSrc.includes('selectedBook={5}'),
    'BookSelectionPage must NOT hardcode Book 5 as selected'
  );
});

test('Integration 2: cross-book navigation preserves independent per-book resume state and never falls back to Book 5', () => {
  const storage = createMemoryStorage();
  const ownerScope = getBookPreferenceOwnerScope('user-nav-test');
  clearBookPreference(ownerScope, storage);

  // Switch b1 (L4) -> b3 (L9) -> b5 (L12) -> back to b1
  updateActiveBookPreference(ownerScope, 'b1', 4, storage);
  assert.equal(readBookPreference(ownerScope, storage)?.activeBook, 'b1');
  assert.deepEqual(readBookPreference(ownerScope, storage)?.lastLessonByBook, { b1: 4 });

  updateActiveBookPreference(ownerScope, 'b3', 9, storage);
  assert.equal(readBookPreference(ownerScope, storage)?.activeBook, 'b3');
  assert.deepEqual(readBookPreference(ownerScope, storage)?.lastLessonByBook, { b1: 4, b3: 9 });

  updateActiveBookPreference(ownerScope, 'b5', 12, storage);
  assert.equal(readBookPreference(ownerScope, storage)?.activeBook, 'b5');
  assert.deepEqual(readBookPreference(ownerScope, storage)?.lastLessonByBook, {
    b1: 4,
    b3: 9,
    b5: 12,
  });

  // Switch back to b1 without overwriting its saved lesson 4
  const backToB1 = updateActiveBookPreference(ownerScope, 'b1', undefined, storage);
  assert.equal(backToB1?.activeBook, 'b1');
  assert.equal(backToB1?.lastLessonByBook.b1, 4);
  assert.equal(backToB1?.lastLessonByBook.b3, 9);
  assert.equal(backToB1?.lastLessonByBook.b5, 12);

  // Boot resolution resumes b1 at lesson 4 from preference
  const resumed = resolveBootBookContext({
    pathname: '/',
    search: '',
    ownerScope,
    storage,
  });
  assert.deepEqual(resumed, {
    kind: 'route',
    bookId: 'b1',
    lessonNumber: 4,
    source: 'preference',
  });

  // /b5 is an explicit Book 5 dashboard route distinct from entry root "/"
  const rootRes = resolveCanonicalRoute('/');
  const b5Res = resolveCanonicalRoute('/b5');
  assert.equal(rootRes.isEntryRoot, true);
  assert.equal(rootRes.explicitBook, false);
  assert.equal(rootRes.canonicalPath, '/');
  assert.equal(b5Res.isEntryRoot, false);
  assert.equal(b5Res.explicitBook, true);
  assert.equal(b5Res.canonicalPath, '/b5');
  assert.equal(b5Res.route.bookId, 'b5');
  assert.equal(b5Res.route.tab, 'dashboard');
  assert.notEqual(b5Res.canonicalPath, rootRes.canonicalPath);

  // Book 2 deep links keep bookId === 'b2' and round-trip cleanly via buildAppPath
  const b2Cases = [
    { path: '/b2/lesson/5', tab: 'reader', lessonId: 'lesson-5', mode: undefined },
    { path: '/b2/lesson/5?mode=listen', tab: 'reader', lessonId: 'lesson-5', mode: 'listen' },
    { path: '/b2/hanzi?lesson=5', tab: 'hanzi', lessonId: 'lesson-5', mode: undefined },
    { path: '/b2/diagnostic?lesson=5', tab: 'diagnostic', lessonId: 'lesson-5', mode: undefined },
  ];
  for (const tc of b2Cases) {
    const [pathname, search = ''] = tc.path.split('?');
    const resolved = resolveCanonicalRoute(pathname, search ? `?${search}` : '');
    assert.equal(resolved.invalidRoute, false, `${tc.path} must be valid`);
    assert.equal(resolved.explicitBook, true, `${tc.path} must mark explicitBook`);
    assert.equal(resolved.route.bookId, 'b2', `${tc.path} must never fall back to b5`);
    assert.equal(resolved.route.tab, tc.tab, `${tc.path} tab mismatch`);
    assert.equal(resolved.route.lessonId, tc.lessonId, `${tc.path} lessonId mismatch`);
    if (tc.mode) {
      assert.equal(resolved.route.lessonMode, tc.mode, `${tc.path} lessonMode mismatch`);
    }
    assert.equal(
      buildAppPath(resolved.route),
      tc.path,
      `${tc.path} must round-trip cleanly through buildAppPath`
    );
  }
});

test('Integration 3: legacy quiz aliases normalize cleanly and invalid routes route safely to chooser', () => {
  // /b5/quiz?book=2 -> b2 legacy alias
  const legacyBookQuery = resolveCanonicalRoute('/b5/quiz', '?book=2');
  assert.equal(legacyBookQuery.invalidRoute, false);
  assert.equal(legacyBookQuery.wasLegacyAlias, true);
  assert.equal(legacyBookQuery.route.tab, 'quiz');
  assert.equal(legacyBookQuery.route.bookId, 'b2');
  assert.equal(legacyBookQuery.route.quizBook, 2);
  assert.equal(legacyBookQuery.canonicalPath, '/b2/quiz');

  // /b5/quiz/b2-lesson-5 -> b2 legacy alias
  const legacyQuizId = resolveCanonicalRoute('/b5/quiz/b2-lesson-5');
  assert.equal(legacyQuizId.invalidRoute, false);
  assert.equal(legacyQuizId.wasLegacyAlias, true);
  assert.equal(legacyQuizId.route.tab, 'quiz');
  assert.equal(legacyQuizId.route.bookId, 'b2');
  assert.equal(legacyQuizId.route.quizId, 'b2-lesson-5');
  assert.equal(legacyQuizId.canonicalPath, '/b2/quiz/b2-lesson-5');

  // /diagnostic?lesson=9 preserves historical Book 5 lesson-9 meaning
  const diagB5 = resolveCanonicalRoute('/diagnostic', '?lesson=9');
  assert.equal(diagB5.invalidRoute, false);
  assert.equal(diagB5.explicitBook, true);
  assert.equal(diagB5.route.tab, 'diagnostic');
  assert.equal(diagB5.route.bookId, 'b5');
  assert.equal(diagB5.route.lessonId, 'lesson-9');
  assert.equal(diagB5.canonicalPath, '/diagnostic?lesson=9');

  // Invalid book prefixes and malformed lesson segments reject safely to chooser
  const invalidPaths = [
    ['/b0', ''],
    ['/b6', ''],
    ['/b99/lesson/1', ''],
    ['/b2/lesson/0', ''],
    ['/b2/lesson/13', ''],
    ['/b2/lesson/abc', ''],
    ['/b2/hanzi', '?lesson=99'],
    ['/b2/diagnostic', '?lesson=foo'],
    ['/diagnostic', '?lesson=0'],
  ];
  for (const [pathname, search] of invalidPaths) {
    const res = resolveCanonicalRoute(pathname, search);
    assert.equal(res.invalidRoute, true, `${pathname}${search} must be flagged invalidRoute`);
    assert.equal(res.explicitBook, false, `${pathname}${search} must not claim explicitBook`);
    assert.equal(res.route.tab, 'books', `${pathname}${search} must route to books chooser`);
    assert.equal(res.route.invalidBookRequested, true);
    assert.equal(res.canonicalPath, '/books');
  }
});

test('Integration 4: placement recommendation hands off cleanly and keeps Start suggested Book distinct from Apply & Undo', () => {
  // (a) Book 1 < 80% -> suggests Book 1 even if later books score higher
  const recB1 = computePlacementRecommendation(makePlacementResult([57, 86, 100, 100]));
  assert.equal(recB1.suggestedBook, 1);
  assert.equal(recB1.suggestedBookId, 'b1');
  assert.equal(recB1.firstGapBook, 1);

  // (b) Books 1-2 >= 80%, Book 3 < 80% -> suggests Book 3
  const recB3 = computePlacementRecommendation(makePlacementResult([86, 100, 57, 86]));
  assert.equal(recB3.suggestedBook, 3);
  assert.equal(recB3.suggestedBookId, 'b3');
  assert.deepEqual(recB3.clearedBooks, [1, 2, 4]);
  assert.equal(recB3.firstGapBook, 3);

  // (c) All Books 1-4 >= 80% -> suggests Book 5
  const recB5 = computePlacementRecommendation(makePlacementResult([86, 86, 100, 86]));
  assert.equal(recB5.suggestedBook, 5);
  assert.equal(recB5.suggestedBookId, 'b5');
  assert.deepEqual(recB5.clearedBooks, [1, 2, 3, 4]);
  assert.equal(recB5.firstGapBook, null);

  // Verify DiagnosticPage keeps Start suggested Book distinct from Apply Placement Profile and preserves Undo
  const diagSrc = read('src/pages/DiagnosticPage.tsx');
  assert.ok(
    diagSrc.includes('data-start-suggested-book={placementRecommendation.suggestedBookId}') &&
      diagSrc.includes('Start suggested Book {placementRecommendation.suggestedBook}') &&
      diagSrc.includes('onSelectBook(placementRecommendation.suggestedBookId, 1)'),
    'DiagnosticPage must expose a dedicated Start suggested Book CTA'
  );
  assert.ok(
    diagSrc.includes('data-apply-placement') &&
      diagSrc.includes('Apply Placement Profile') &&
      diagSrc.includes('onClick={() => void handleApplyPlacement()}'),
    'DiagnosticPage must keep Apply Placement Profile as a separate explicit action'
  );
  assert.ok(
    diagSrc.includes('undoBulkPrereqUpdates') &&
      diagSrc.includes('Undo last update') &&
      diagSrc.includes('data-undo-bulk'),
    'DiagnosticPage must preserve Undo last update after bulk placement apply'
  );
});

test('Integration 5: Foundation unit enrollment invokes exact canonical IDs and is idempotent', async () => {
  const calls = [];
  const enrolledStore = new Set();
  const mockEnroll = async (lessonId) => {
    calls.push(lessonId);
    if (enrolledStore.has(lessonId)) return 0;
    enrolledStore.add(lessonId);
    return 1;
  };

  const firstAdded = await enrollBookUnitWith('b2', 2, mockEnroll);
  assert.deepEqual(calls, ['b2-lesson-4', 'b2-lesson-5', 'b2-lesson-6']);
  assert.equal(firstAdded, 3);
  for (const id of calls) {
    assert.ok(!id.includes(':'), `canonical ID must never use colon prefix: ${id}`);
    assert.ok(!/^lesson-\d+$/.test(id), `Foundation ID must never be bare Book 5 ID: ${id}`);
  }

  // Second invocation adds 0 duplicates
  const secondCallsStart = calls.length;
  const secondAdded = await enrollBookUnitWith('b2', 2, mockEnroll);
  assert.deepEqual(calls.slice(secondCallsStart), ['b2-lesson-4', 'b2-lesson-5', 'b2-lesson-6']);
  assert.equal(secondAdded, 0);
  assert.equal(enrolledStore.size, 3);
});

test('Integration 6: Dashboard and Foundations share identical Book 5 readiness character sets across all 12 lessons', () => {
  const diagSrc = read('src/pages/DiagnosticPage.tsx');
  assert.ok(
    diagSrc.includes('getLessonBridgeStats(lesson.id, EMPTY_PREREQ_MAP).uniqueB14Chars'),
    'DiagnosticPage must derive Book 5 lesson readiness sets from getLessonBridgeStats().uniqueB14Chars'
  );

  for (let lessonNum = 1; lessonNum <= 12; lessonNum += 1) {
    const lessonId = `lesson-${lessonNum}`;
    const ctx = getLessonStudyContext('b5', lessonNum);
    const bridgeChars = getLessonBridgeStats(lessonId, new Map()).uniqueB14Chars;
    assert.deepEqual(
      ctx.preparationChars,
      bridgeChars,
      `Book 5 ${lessonId} preparationChars must match getLessonBridgeStats().uniqueB14Chars identically`
    );
  }

  // Sanity check that Foundation lessons keep distinct authored metadata
  const b1L1 = getBook1To4Lesson(1, 1);
  assert.ok(b1L1?.title, 'Book 1 Lesson 1 metadata must be present');
});

test('Integration 7: shell navigation propagates activeBookId without hardcoded b5 hrefs and guards remain intact', () => {
  const shellFiles = [
    'src/components/shell/StudioSidebar.tsx',
    'src/components/shell/MobileTabBar.tsx',
    'src/components/shell/MoreSheet.tsx',
  ];
  for (const rel of shellFiles) {
    const src = read(rel);
    assert.ok(
      !/bookId\s*:\s*['"]b5['"]/.test(src),
      `${rel} must NOT hardcode bookId: 'b5'`
    );
    assert.ok(
      src.includes('buildAppPath({') && src.includes('bookId: activeBookId'),
      `${rel} must build navigation hrefs using activeBookId`
    );
  }
  for (const rel of [
    'src/components/shell/StudioSidebar.tsx',
    'src/components/shell/MobileTabBar.tsx',
  ]) {
    const src = read(rel);
    assert.ok(
      src.includes('activeLessonId') && src.includes('lessonId: activeLessonId'),
      `${rel} must preserve activeLessonId on Reader/Hanzi navigation hrefs for Ctrl/Cmd-click`
    );
  }

  // App.tsx account-adoption ConfirmAction guard & BookPreferenceV1 write guard
  const appSrc = read('src/App.tsx');
  const adoptIdx = appSrc.indexOf('Merge guest study progress into your account?');
  assert.ok(adoptIdx !== -1, 'App.tsx must render account-adoption ConfirmAction dialog');
  const adoptBlock = appSrc.slice(Math.max(0, adoptIdx - 250), adoptIdx + 1200);
  assert.ok(
    adoptBlock.includes('dismissible={false}'),
    'App.tsx account-adoption guard must keep dismissible={false}'
  );

  assert.ok(
    appSrc.includes('if (accountAdoptOpenRef.current) return;\n    updateActiveBookPreference') ||
      appSrc.includes('if (accountAdoptOpenRef.current) return;\r\n    updateActiveBookPreference'),
    'App.tsx must guard updateActiveBookPreference writes while accountAdoptPrompt is open'
  );
  assert.ok(
    appSrc.includes('if (!ready || !authChecked || bootResolvedRef.current || accountAdoptPrompt) return;'),
    'App.tsx boot resolution must defer while accountAdoptPrompt is open'
  );

  // LessonStudio.tsx passes activeBookId & currentLessonId to InteractiveSentence
  const lsSrc = read('src/components/LessonStudio.tsx');
  const isIdx = lsSrc.indexOf('<InteractiveSentence');
  assert.ok(isIdx !== -1, 'LessonStudio.tsx must render InteractiveSentence');
  const isBlock = lsSrc.slice(isIdx, lsSrc.indexOf('/>', isIdx));
  assert.ok(
    isBlock.includes('activeBookId={bookId}') && isBlock.includes('currentLessonId={lessonId}'),
    'LessonStudio.tsx must forward activeBookId and currentLessonId to InteractiveSentence for Foundation cross-book Hanzi Lab labeling'
  );
});

test('Integration 8: all 60 canonical lessons serialize and round-trip exact lesson numbers across routes', () => {
  for (const bookId of ['b1', 'b2', 'b3', 'b4', 'b5']) {
    for (let n = 1; n <= 12; n += 1) {
      const lessonId = getCanonicalLessonId(bookId, n);

      const readerPath = buildAppPath({ tab: 'reader', bookId, lessonId });
      assert.equal(readerPath, `/${bookId}/lesson/${n}`, `${lessonId} reader path mismatch`);
      const readerResolved = resolveCanonicalRoute(readerPath);
      assert.equal(readerResolved.invalidRoute, false);
      assert.equal(readerResolved.route.bookId, bookId);
      assert.equal(readerResolved.route.lessonId, `lesson-${n}`);

      const listenPath = buildAppPath({ tab: 'reader', bookId, lessonId, lessonMode: 'listen' });
      assert.equal(listenPath, `/${bookId}/lesson/${n}?mode=listen`, `${lessonId} listen path mismatch`);
      const listenResolved = resolveCanonicalRoute(`/${bookId}/lesson/${n}`, '?mode=listen');
      assert.equal(listenResolved.invalidRoute, false);
      assert.equal(listenResolved.route.bookId, bookId);
      assert.equal(listenResolved.route.lessonId, `lesson-${n}`);
      assert.equal(listenResolved.route.lessonMode, 'listen');

      const hanziPath = buildAppPath({ tab: 'hanzi', bookId, lessonId });
      assert.equal(hanziPath, `/${bookId}/hanzi?lesson=${n}`, `${lessonId} hanzi path mismatch`);
      const hanziResolved = resolveCanonicalRoute(`/${bookId}/hanzi`, `?lesson=${n}`);
      assert.equal(hanziResolved.invalidRoute, false);
      assert.equal(hanziResolved.route.bookId, bookId);
      assert.equal(hanziResolved.route.lessonId, `lesson-${n}`);

      const expectedDiag = bookId === 'b5' ? `/diagnostic?lesson=${n}` : `/${bookId}/diagnostic?lesson=${n}`;
      const diagPath = buildAppPath({ tab: 'diagnostic', bookId, lessonId });
      assert.equal(diagPath, expectedDiag, `${lessonId} diagnostic path mismatch`);
      const [diagPathname, diagSearch] = expectedDiag.split('?');
      const diagResolved = resolveCanonicalRoute(diagPathname, `?${diagSearch}`);
      assert.equal(diagResolved.invalidRoute, false);
      assert.equal(diagResolved.route.bookId, bookId);
      assert.equal(diagResolved.route.lessonId, `lesson-${n}`);

      const workshopPath = buildAppPath({ tab: 'workshop', bookId, lessonId, workshopTab: 'zaoju' });
      assert.equal(workshopPath, `/${bookId}/workshop/zaoju?lesson=${n}`, `${lessonId} workshop path mismatch`);
      const workshopResolved = resolveCanonicalRoute(`/${bookId}/workshop/zaoju`, `?lesson=${n}`);
      assert.equal(workshopResolved.invalidRoute, false);
      assert.equal(workshopResolved.route.bookId, bookId);
      assert.equal(workshopResolved.route.lessonId, `lesson-${n}`);
    }
  }
});

test('Integration 9: App.tsx satisfies hook ordering, owner-transition URL sync, and cross-book assessment routing', () => {
  const appSrc = read('src/App.tsx');

  // P1 #2: zero React hooks after `if (startupError)` early return
  const startupErrIdx = appSrc.indexOf('if (startupError)');
  assert.ok(startupErrIdx !== -1, 'App.tsx must guard startupError');
  const afterStartupErr = appSrc.slice(startupErrIdx);
  assert.ok(
    !/\buse(?:State|Effect|Memo|Callback|Ref|Id)\s*\(/.test(afterStartupErr),
    'App.tsx must NOT invoke React hooks after the startupError early return'
  );

  // P1 #1: settledOwnerScope effect syncs URL on every owner transition including !pref
  const ownerEffectStart = appSrc.indexOf('const settledOwnerScope = accountAdoptPrompt');
  assert.ok(ownerEffectStart !== -1, 'App.tsx must isolate preferences via settledOwnerScope effect');
  const ownerEffectEnd = appSrc.indexOf('// Sync browser Back/Forward history navigation', ownerEffectStart);
  const ownerEffectBlock = appSrc.slice(ownerEffectStart, ownerEffectEnd);
  assert.ok(
    ownerEffectBlock.includes("pushRouteUrl({ tab: 'dashboard', bookId: pref.activeBook }, true)") &&
      ownerEffectBlock.includes("pushRouteUrl({ tab: 'books', bookId: DEFAULT_BOOK_ID }, true)"),
    'settledOwnerScope effect must replace URL atomically for both persisted prefs and clean owners'
  );
  assert.ok(
    !ownerEffectBlock.includes("if (prevScope !== 'guest' || pref)"),
    'settledOwnerScope effect must reset context even on guest -> clean user transitions'
  );

  // P1 #3: Assessment volume switch syncs activeBookId; Reader/Review links target their canonical book
  const quizBookStart = appSrc.indexOf('const handleQuizBookChange = useCallback');
  const quizBookBlock = appSrc.slice(quizBookStart, appSrc.indexOf('const handleOpenReader = useCallback', quizBookStart));
  assert.ok(
    quizBookBlock.includes('setActiveBookId(nextBookId)') &&
      quizBookBlock.includes("pushRouteUrl({ tab: 'quiz', bookId: nextBookId })"),
    'handleQuizBookChange must update activeBookId and canonical quiz URL'
  );
  const openReaderStart = appSrc.indexOf('const handleOpenReader = useCallback');
  const openReaderBlock = appSrc.slice(openReaderStart, appSrc.indexOf('const handleOpenReview = useCallback', openReaderStart));
  assert.ok(
    openReaderBlock.includes('parseCanonicalLessonId(lId, DEFAULT_BOOK_ID)') &&
      openReaderBlock.includes('bookId: parsed.bookId'),
    'handleOpenReader must route to the lesson canonical bookId'
  );

  // Bonus caveat: onPopState persists book preference for non-global explicit routes
  const popStart = appSrc.indexOf('const onPopState = () => {');
  const popBlock = appSrc.slice(popStart, appSrc.indexOf('window.addEventListener(\'popstate\'', popStart));
  assert.ok(
    popBlock.includes('persistBookPref(nextBook, restoredLessonNum)'),
    'onPopState must sync persisted active-book preference on browser Back/Forward'
  );

  // Protected handlers remain present
  for (const name of [
    'handleStartFreshFromCloud',
    'handleConfirmMergeLocalToAccount',
    'handleCloudSignOut',
  ]) {
    assert.ok(appSrc.includes(`const ${name} = useCallback`), `${name} must remain intact`);
  }
});

test('Integration 10: Dexie retry reopen, post-adoption boot isolation, legacy alias persistence, and Back to /', () => {
  const appSrc = read('src/App.tsx');

  // P1 #1: initStudio resets failed Dexie open state before reopening and closes on catch
  const initStart = appSrc.indexOf('const initStudio = useCallback');
  const initBlock = appSrc.slice(initStart, appSrc.indexOf('const activateCloudSession = useCallback', initStart));
  assert.ok(
    initBlock.includes('if (!db.isOpen())') &&
      initBlock.includes('db.close();') &&
      initBlock.includes('await db.open();'),
    'initStudio must reset closed/failed Dexie state and call db.open() on retry'
  );
  assert.ok(
    /catch\s*\([^)]*\)\s*\{\s*db\.close\(\);/.test(initBlock),
    'initStudio catch block must call db.close() so Retry can open IndexedDB again'
  );

  // P1 #2: post-adoption boot skips persisting pre-adoption URL into new owner scope
  assert.ok(
    appSrc.includes('const hadAccountAdoptPromptRef = useRef(false);') &&
      appSrc.includes('if (accountAdoptPrompt) hadAccountAdoptPromptRef.current = true;') &&
      appSrc.includes('if (hadAccountAdoptPromptRef.current)'),
    'App.tsx must track pending adoption across boot resolution so pre-adoption URLs never overwrite the new owner preference'
  );

  // P2 part B: legacy quiz alias boot persists canonical book immediately
  assert.ok(
    appSrc.includes('(initialResolution.explicitBook || initialResolution.wasLegacyAlias) &&'),
    'Boot resolution must persist legacy alias canonical book immediately'
  );

  // P1 #3 & P2 part A: onPopState handles '/' entry root without flipping to b5 and restores per-book lessons
  const popStart = appSrc.indexOf('const onPopState = () => {');
  const popBlock = appSrc.slice(popStart, appSrc.indexOf("window.addEventListener('popstate'", popStart));
  assert.ok(
    popBlock.includes('if (resolved.isEntryRoot)') &&
      popBlock.includes('setActiveBookId(pref.activeBook)'),
    'onPopState must resolve entry root / from owner preference instead of forcing Book 5'
  );
  assert.ok(
    !popBlock.includes("else if (parsed.tab === 'dashboard' || isGlobal)") &&
      popBlock.includes('getCanonicalLessonId(nextBook, pref?.lastLessonByBook[nextBook] ?? 1)'),
    'onPopState must unconditionally restore per-book lastLessonByBook when a popped route omits lessonId'
  );
});
