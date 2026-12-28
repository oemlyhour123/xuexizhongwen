import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearBookPreference,
  getBookPreferenceOwnerScope,
  getBookPreferenceStorageKey,
  hasMeaningfulLearnerActivity,
  isSeedOnlyStudyRecords,
  readBookPreference,
  resolveBootBookContext,
  updateActiveBookPreference,
  writeBookPreference,
} from '../src/lib/activeBook.ts';
import { createInitialRecord } from '../src/lib/fsrs.ts';
import { getLessonStudyContext } from '../src/lib/studyContext.ts';

const NOW = new Date(2026, 5, 15, 10, 0, 0);
const ISO = NOW.toISOString();

let scopeCounter = 0;
function uniqueScope(label) {
  scopeCounter += 1;
  return `user:test-${label}-${process.pid}-${scopeCounter}`;
}

function createMemoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test('activeBook: owner scope keys isolate guest and signed-in users across account switches', () => {
  assert.equal(getBookPreferenceOwnerScope(' abc '), 'user:abc');
  assert.equal(getBookPreferenceOwnerScope('abc'), 'user:abc');
  assert.equal(getBookPreferenceOwnerScope(), 'guest');
  assert.equal(getBookPreferenceOwnerScope(null), 'guest');
  assert.equal(getBookPreferenceOwnerScope(''), 'guest');
  assert.equal(getBookPreferenceOwnerScope('   '), 'guest');
  assert.equal(getBookPreferenceStorageKey('guest'), 'zhongwen_studio_book_pref_v1:guest');
  assert.equal(getBookPreferenceStorageKey('user:abc'), 'zhongwen_studio_book_pref_v1:user:abc');

  const storage = createMemoryStorage();
  const userA = uniqueScope('owner-a');
  const userB = uniqueScope('owner-b');

  assert.equal(
    writeBookPreference('guest', { version: 1, activeBook: 'b5', lastLessonByBook: { b5: 2 } }, storage),
    true
  );
  assert.equal(
    writeBookPreference(userA, { version: 1, activeBook: 'b3', lastLessonByBook: { b3: 4 } }, storage),
    true
  );

  assert.deepEqual(readBookPreference('guest', storage), {
    version: 1,
    activeBook: 'b5',
    lastLessonByBook: { b5: 2 },
  });
  assert.deepEqual(readBookPreference(userA, storage), {
    version: 1,
    activeBook: 'b3',
    lastLessonByBook: { b3: 4 },
  });
  assert.equal(readBookPreference(userB, storage), null);

  // Switching to another account never inherits the previous account's book.
  writeBookPreference(userB, { version: 1, activeBook: 'b1', lastLessonByBook: { b1: 9 } }, storage);
  assert.equal(readBookPreference(userB, storage).activeBook, 'b1');
  assert.equal(readBookPreference(userA, storage).activeBook, 'b3');
  assert.equal(readBookPreference('guest', storage).activeBook, 'b5');

  clearBookPreference('guest', storage);
  clearBookPreference(userA, storage);
  clearBookPreference(userB, storage);
  assert.equal(readBookPreference('guest', storage), null);
  assert.equal(readBookPreference(userA, storage), null);
  assert.equal(readBookPreference(userB, storage), null);
});

test('activeBook: normalization clamps lesson numbers and invalid writes are rejected', () => {
  const scope = uniqueScope('norm');
  const storage = createMemoryStorage();
  const raw = {
    version: 1,
    activeBook: 'b2',
    lastLessonByBook: {
      b1: 0,
      b2: 99,
      b3: 5.7,
      b4: -4,
      b5: 5.5,
      b9: 6,
      nope: 4,
      badstr: '4',
      badnan: Number.NaN,
    },
  };

  assert.equal(writeBookPreference(scope, raw, storage), true);
  const key = getBookPreferenceStorageKey(scope);
  const expected = {
    version: 1,
    activeBook: 'b2',
    lastLessonByBook: { b1: 1, b2: 12, b3: 5, b4: 1, b5: 5 },
  };
  assert.deepEqual(JSON.parse(storage.map.get(key)), expected);
  assert.deepEqual(readBookPreference(scope, storage), expected);
  clearBookPreference(scope, storage);

  for (const invalid of [
    { version: 2, activeBook: 'b2', lastLessonByBook: {} },
    { version: 1, activeBook: 'b9', lastLessonByBook: {} },
    { version: 1, activeBook: 2, lastLessonByBook: {} },
    null,
    [],
    'b2',
  ]) {
    const invalidScope = uniqueScope('invalid');
    const invalidStorage = createMemoryStorage();
    assert.equal(
      writeBookPreference(invalidScope, invalid, invalidStorage),
      false,
      `invalid preference ${JSON.stringify(invalid)} must be rejected`
    );
    assert.equal(invalidStorage.map.size, 0);
    assert.equal(readBookPreference(invalidScope, null), null);
  }

  // Non-object lastLessonByBook is treated as an empty map, not a failure.
  const looseScope = uniqueScope('loose');
  const looseStorage = createMemoryStorage();
  assert.equal(
    writeBookPreference(looseScope, { version: 1, activeBook: 'b4', lastLessonByBook: 'bogus' }, looseStorage),
    true
  );
  assert.deepEqual(readBookPreference(looseScope, looseStorage), {
    version: 1,
    activeBook: 'b4',
    lastLessonByBook: {},
  });
  clearBookPreference(looseScope, looseStorage);
});

test('activeBook: memory fallback and read/write survive blocked storage and invalid JSON', () => {
  const throwingStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
    removeItem() {
      throw new Error('blocked');
    },
  };

  const memScope = uniqueScope('mem');
  assert.equal(
    writeBookPreference(memScope, { version: 1, activeBook: 'b4', lastLessonByBook: { b4: 6 } }, null),
    false
  );
  const fromMem = readBookPreference(memScope, null);
  assert.deepEqual(fromMem, { version: 1, activeBook: 'b4', lastLessonByBook: { b4: 6 } });

  // Returned preferences are clones: mutating them must not corrupt the fallback cache.
  fromMem.activeBook = 'b1';
  fromMem.lastLessonByBook.b4 = 1;
  assert.deepEqual(readBookPreference(memScope, null), {
    version: 1,
    activeBook: 'b4',
    lastLessonByBook: { b4: 6 },
  });

  assert.deepEqual(readBookPreference(memScope, throwingStorage), {
    version: 1,
    activeBook: 'b4',
    lastLessonByBook: { b4: 6 },
  });
  assert.equal(
    writeBookPreference(memScope, { version: 1, activeBook: 'b1', lastLessonByBook: { b1: 2 } }, throwingStorage),
    false
  );
  assert.equal(readBookPreference(memScope, throwingStorage).activeBook, 'b1');

  clearBookPreference(memScope, throwingStorage);
  assert.equal(readBookPreference(memScope, throwingStorage), null);
  assert.equal(readBookPreference(memScope, null), null);

  const badJsonScope = uniqueScope('json');
  assert.equal(readBookPreference(badJsonScope, { getItem: () => '{not-json' }), null);
  writeBookPreference(
    badJsonScope,
    { version: 1, activeBook: 'b3', lastLessonByBook: { b3: 2 } },
    createMemoryStorage()
  );
  assert.equal(readBookPreference(badJsonScope, { getItem: () => '{not-json' }).activeBook, 'b3');
  clearBookPreference(badJsonScope, null);

  const storedScope = uniqueScope('stored-invalid');
  const rawStorage = createMemoryStorage();
  const storedKey = getBookPreferenceStorageKey(storedScope);
  for (const rawValue of [
    JSON.stringify({ version: 2, activeBook: 'b2', lastLessonByBook: {} }),
    JSON.stringify({ version: 1, activeBook: 'b6', lastLessonByBook: {} }),
    JSON.stringify('not-an-object'),
    'null',
    '{not-json',
  ]) {
    rawStorage.setItem(storedKey, rawValue);
    assert.equal(
      readBookPreference(storedScope, rawStorage),
      null,
      `raw value ${rawValue} must not produce a preference`
    );
  }
  rawStorage.setItem(storedKey, JSON.stringify({ version: 1, activeBook: 'b2' }));
  assert.deepEqual(readBookPreference(storedScope, rawStorage), {
    version: 1,
    activeBook: 'b2',
    lastLessonByBook: {},
  });
});

test('activeBook: updateActiveBookPreference preserves per-book lessons and rejects invalid books', () => {
  const scope = uniqueScope('update');
  const storage = createMemoryStorage();

  const first = updateActiveBookPreference(scope, 'b2', 5, storage);
  assert.deepEqual(first, { version: 1, activeBook: 'b2', lastLessonByBook: { b2: 5 } });

  const second = updateActiveBookPreference(scope, 'b3', 7, storage);
  assert.deepEqual(second, { version: 1, activeBook: 'b3', lastLessonByBook: { b2: 5, b3: 7 } });

  const third = updateActiveBookPreference(scope, 'b3', undefined, storage);
  assert.deepEqual(third, { version: 1, activeBook: 'b3', lastLessonByBook: { b2: 5, b3: 7 } });

  const fourth = updateActiveBookPreference(scope, 'b1', 99.8, storage);
  assert.deepEqual(fourth, {
    version: 1,
    activeBook: 'b1',
    lastLessonByBook: { b2: 5, b3: 7, b1: 12 },
  });

  // Earlier return values are snapshots, not references into the cache.
  assert.equal(first.activeBook, 'b2');
  assert.equal(second.activeBook, 'b3');

  assert.equal(updateActiveBookPreference(scope, 'b9', 1, storage), null);
  assert.deepEqual(readBookPreference(scope, storage), fourth);

  clearBookPreference(scope, storage);
  assert.equal(readBookPreference(scope, storage), null);
});

test('activeBook: seed detection distinguishes untouched Book 5 L1 seed rows from real activity', () => {
  const b5l1 = getLessonStudyContext('b5', 1);
  const seedRecords = b5l1.enrollableLexemeIds.map((id) => createInitialRecord(id, NOW));
  const sampleLog = {
    lexemeId: 'read-complete-lesson-1',
    rating: 3,
    strand: 'input',
    durationSec: 5,
    timestamp: ISO,
  };

  assert.equal(isSeedOnlyStudyRecords([], []), false);
  assert.equal(isSeedOnlyStudyRecords(seedRecords, []), true);
  assert.equal(isSeedOnlyStudyRecords(seedRecords, [sampleLog]), false);
  assert.equal(hasMeaningfulLearnerActivity({ records: seedRecords, logs: [] }), false);
  assert.equal(hasMeaningfulLearnerActivity({ records: [], logs: [] }), false);
  assert.equal(hasMeaningfulLearnerActivity({}), false);

  const base = seedRecords[0];
  const meaningfulMutations = [
    { label: 'recognition reps', patch: { fsrsCard: { ...base.fsrsCard, reps: 1 } } },
    { label: 'lapses', patch: { lapses: 1 } },
    { label: 'tapCount', patch: { tapCount: 1 } },
    { label: 'lastReviewedAt', patch: { lastReviewedAt: ISO } },
    { label: 'lastWrittenAt', patch: { lastWrittenAt: ISO } },
    { label: 'requestedReviewAt', patch: { requestedReviewAt: ISO } },
    {
      label: 'writingFsrsCard',
      patch: { writingFsrsCard: { ...base.fsrsCard } },
    },
  ];
  for (const { label, patch } of meaningfulMutations) {
    const record = { ...base, ...patch };
    assert.equal(isSeedOnlyStudyRecords([record], []), false, `${label}: no longer seed-only`);
    assert.equal(
      hasMeaningfulLearnerActivity({ records: [record], logs: [] }),
      true,
      `${label}: counts as meaningful activity`
    );
  }

  // A zero-rep record outside Book 5 L1 is not a seed row, but still has no meaningful activity.
  const b5l12 = getLessonStudyContext('b5', 12);
  const outsideId = b5l12.enrollableLexemeIds.find((id) => !b5l1.enrollableLexemeIds.includes(id));
  assert.ok(outsideId, 'Book 5 L12 must contain a lexeme outside Book 5 L1');
  const outsideSeed = createInitialRecord(outsideId, NOW);
  assert.equal(isSeedOnlyStudyRecords([outsideSeed], []), false);
  assert.equal(hasMeaningfulLearnerActivity({ records: [outsideSeed], logs: [] }), false);

  assert.equal(hasMeaningfulLearnerActivity({ logs: [sampleLog] }), true);
  assert.equal(hasMeaningfulLearnerActivity({ quizAttempts: [{ quizId: 'b1-lesson-1' }] }), true);
  assert.equal(
    hasMeaningfulLearnerActivity({
      zaojuEntries: [{ lessonId: 'lesson-1', input: '   ', createdAt: ISO }],
    }),
    false
  );
  assert.equal(
    hasMeaningfulLearnerActivity({
      zaojuEntries: [{ lessonId: 'lesson-1', input: '我去超市。', createdAt: ISO, deletedAt: ISO }],
    }),
    false
  );
  assert.equal(
    hasMeaningfulLearnerActivity({
      zaojuEntries: [{ lessonId: 'lesson-1', input: '我去超市。', createdAt: ISO }],
    }),
    true
  );
  assert.equal(
    hasMeaningfulLearnerActivity({ prereqs: [{ char: '超', status: 'unknown', updatedAt: ISO }] }),
    false
  );
  assert.equal(
    hasMeaningfulLearnerActivity({ prereqs: [{ char: '超', status: 'known', updatedAt: ISO }] }),
    true
  );
});

test('activeBook boot priority 1: explicit book URL beats preference and activity', () => {
  const scope = uniqueScope('boot-url');
  const preference = { version: 1, activeBook: 'b4', lastLessonByBook: { b4: 7 } };
  const activity = {
    quizAttempts: [{ quizId: 'b1-lesson-1', takenAt: ISO }],
    logs: [{ lexemeId: 'read-complete-b2-lesson-1', rating: 3, strand: 'input', durationSec: 5, timestamp: ISO }],
  };

  assert.deepEqual(
    resolveBootBookContext({ pathname: '/b3/lesson/4', search: '', ownerScope: scope, preference, ...activity }),
    { kind: 'route', bookId: 'b3', lessonNumber: 4, source: 'url' }
  );
  assert.deepEqual(
    resolveBootBookContext({ pathname: '/b5/lesson/9', search: '', ownerScope: scope, preference, ...activity }),
    { kind: 'route', bookId: 'b5', lessonNumber: 9, source: 'url' }
  );
});

test('activeBook boot priority 2: legacy quiz URLs with an identifiable book beat preference', () => {
  const scope = uniqueScope('boot-legacy-quiz');
  const preference = { version: 1, activeBook: 'b4', lastLessonByBook: { b4: 7 } };
  const activity = { quizAttempts: [{ quizId: 'b1-lesson-1', takenAt: ISO }] };

  assert.deepEqual(
    resolveBootBookContext({
      pathname: '/b5/quiz',
      search: '?book=2',
      ownerScope: scope,
      preference,
      ...activity,
    }),
    { kind: 'route', bookId: 'b2', source: 'legacy-quiz' }
  );
  assert.deepEqual(
    resolveBootBookContext({
      pathname: '/b5/quiz/b2-lesson-5',
      search: '',
      ownerScope: scope,
      preference,
      ...activity,
    }),
    { kind: 'route', bookId: 'b2', lessonNumber: 5, source: 'legacy-quiz' }
  );
});

test('activeBook boot priority 3: persisted preference resolves active book and last lesson before activity', () => {
  const scope = uniqueScope('boot-pref');
  const preference = { version: 1, activeBook: 'b4', lastLessonByBook: { b4: 7 } };

  assert.deepEqual(
    resolveBootBookContext({ pathname: '/', search: '', ownerScope: scope, preference }),
    { kind: 'route', bookId: 'b4', lessonNumber: 7, source: 'preference' }
  );
  assert.deepEqual(
    resolveBootBookContext({
      pathname: '/',
      search: '',
      ownerScope: scope,
      preference: { version: 1, activeBook: 'b3', lastLessonByBook: {} },
    }),
    { kind: 'route', bookId: 'b3', lessonNumber: 1, source: 'preference' }
  );
  assert.deepEqual(
    resolveBootBookContext({
      pathname: '/',
      search: '',
      ownerScope: scope,
      preference,
      quizAttempts: [{ quizId: 'b1-lesson-2', takenAt: ISO }],
      logs: [{ lexemeId: 'read-complete-b3-lesson-1', rating: 3, strand: 'input', durationSec: 5, timestamp: ISO }],
    }),
    { kind: 'route', bookId: 'b4', lessonNumber: 7, source: 'preference' }
  );

  const storage = createMemoryStorage();
  const storageScope = uniqueScope('boot-pref-storage');
  writeBookPreference(storageScope, { version: 1, activeBook: 'b2', lastLessonByBook: { b2: 9 } }, storage);
  assert.deepEqual(
    resolveBootBookContext({ pathname: '/', search: '', ownerScope: storageScope, storage }),
    { kind: 'route', bookId: 'b2', lessonNumber: 9, source: 'preference' }
  );
  clearBookPreference(storageScope, storage);

  // Invalid persisted preferences fall through to activity attribution.
  assert.deepEqual(
    resolveBootBookContext({
      pathname: '/',
      search: '',
      ownerScope: scope,
      preference: { version: 2, activeBook: 'b2', lastLessonByBook: { b2: 3 } },
      storage: null,
      quizAttempts: [{ quizId: 'b3-lesson-2', takenAt: ISO }],
    }),
    { kind: 'route', bookId: 'b3', lessonNumber: 2, source: 'inferred' }
  );
});

test('activeBook boot priorities 4/5: activity attribution infers a single book and suggests on ambiguity', () => {
  const base = {
    pathname: '/',
    search: '',
    ownerScope: uniqueScope('boot-activity'),
    preference: null,
    storage: null,
  };

  assert.deepEqual(
    resolveBootBookContext({ ...base, quizAttempts: [{ quizId: 'b3-lesson-2', takenAt: ISO }] }),
    { kind: 'route', bookId: 'b3', lessonNumber: 2, source: 'inferred' }
  );
  assert.deepEqual(
    resolveBootBookContext({
      ...base,
      logs: [
        {
          lexemeId: 'read-complete-b4-lesson-1',
          rating: 3,
          strand: 'input',
          durationSec: 5,
          timestamp: ISO,
        },
      ],
    }),
    { kind: 'route', bookId: 'b4', lessonNumber: 1, source: 'inferred' }
  );
  assert.deepEqual(
    resolveBootBookContext({
      ...base,
      zaojuEntries: [{ lessonId: 'lesson-4', input: '我在家看书。', createdAt: ISO }],
    }),
    { kind: 'route', bookId: 'b5', lessonNumber: 4, source: 'inferred' }
  );

  // Shared-character records cannot be attributed to a volume without guessing.
  const b5l1 = getLessonStudyContext('b5', 1);
  const seed = createInitialRecord(b5l1.enrollableLexemeIds[0], NOW);
  const sharedOnly = resolveBootBookContext({
    ...base,
    records: [{ ...seed, fsrsCard: { ...seed.fsrsCard, reps: 1 } }],
  });
  assert.deepEqual(sharedOnly, { kind: 'chooser', reason: 'ambiguous' });
  assert.equal(Object.prototype.hasOwnProperty.call(sharedOnly, 'suggestedBook'), false);

  // Multi-book activity is ambiguous; the most recently touched volume is suggested.
  assert.deepEqual(
    resolveBootBookContext({
      ...base,
      quizAttempts: [
        { quizId: 'b2-lesson-1', takenAt: '2026-01-01T00:00:00.000Z' },
        { quizId: 'b4-lesson-3', takenAt: '2026-02-01T00:00:00.000Z' },
      ],
    }),
    { kind: 'chooser', suggestedBook: 'b4', reason: 'ambiguous' }
  );
  assert.deepEqual(
    resolveBootBookContext({
      ...base,
      quizAttempts: [
        { quizId: 'b2-lesson-1', takenAt: '2026-02-01T00:00:00.000Z' },
        { quizId: 'b4-lesson-3', takenAt: '2026-01-01T00:00:00.000Z' },
      ],
    }),
    { kind: 'chooser', suggestedBook: 'b2', reason: 'ambiguous' }
  );
  // Timestamp ties fall back to the volume with more attributable records.
  const tieScope = uniqueScope('boot-tie');
  assert.deepEqual(
    resolveBootBookContext({
      ...base,
      ownerScope: tieScope,
      quizAttempts: [
        { quizId: 'b2-lesson-1', takenAt: '2026-02-01T00:00:00.000Z' },
        { quizId: 'b3-lesson-1', takenAt: '2026-02-01T00:00:00.000Z' },
        { quizId: 'b3-lesson-2', takenAt: '2026-02-01T00:00:00.000Z' },
      ],
    }),
    { kind: 'chooser', suggestedBook: 'b3', reason: 'ambiguous' }
  );
  assert.deepEqual(
    resolveBootBookContext({
      ...base,
      logs: [
        {
          lexemeId: 'read-complete-b4-lesson-1',
          rating: 3,
          strand: 'input',
          durationSec: 5,
          timestamp: '2026-01-01T00:00:00.000Z',
        },
      ],
      quizAttempts: [{ quizId: 'b2-lesson-1', takenAt: '2026-02-01T00:00:00.000Z' }],
    }),
    { kind: 'chooser', suggestedBook: 'b2', reason: 'ambiguous' }
  );
});

test('activeBook boot priority 6: a clean profile (or seed-only data) yields a chooser without suggestion', () => {
  const cleanScope = uniqueScope('boot-clean');
  const base = { pathname: '/', search: '', ownerScope: cleanScope, preference: null, storage: null };

  const clean = resolveBootBookContext(base);
  assert.deepEqual(clean, { kind: 'chooser', reason: 'clean' });
  assert.equal(Object.prototype.hasOwnProperty.call(clean, 'suggestedBook'), false);

  const b5l1 = getLessonStudyContext('b5', 1);
  const seedRecords = b5l1.enrollableLexemeIds.map((id) => createInitialRecord(id, NOW));
  assert.deepEqual(resolveBootBookContext({ ...base, records: seedRecords }), {
    kind: 'chooser',
    reason: 'clean',
  });

  assert.deepEqual(
    resolveBootBookContext({
      ...base,
      zaojuEntries: [
        { lessonId: 'lesson-1', input: '我去超市。', createdAt: ISO, deletedAt: ISO },
        { lessonId: 'lesson-1', input: '   ', createdAt: ISO },
      ],
    }),
    { kind: 'chooser', reason: 'clean' }
  );
});
