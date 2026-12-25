import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  parseAndValidateBackupJson,
  sanitizeNumericSettings,
  validateBackupPayload,
} from '../src/lib/backupValidation.ts';
import { createInitialRecord, createKnownFsrsCard, State } from '../src/lib/fsrs.ts';
import { createSyncCoordinator } from '../src/lib/syncCoordinator.ts';
import {
  mergePrereqStatus,
  mergeStudyRecords,
  reconcileIncrementalRowsByClientId,
} from '../src/lib/syncMerge.ts';

function makeValidBackup() {
  const now = new Date('2026-12-25T10:00:00.000Z');
  return {
    schemaVersion: 2,
    exportedAt: now.toISOString(),
    studyRecords: [createInitialRecord('w-chaoshi', now)],
    prereqStatus: [{ char: '我', status: 'known', updatedAt: now.toISOString() }],
    reviewLogs: [
      {
        clientId: 'log-1',
        lexemeId: 'w-chaoshi',
        rating: 3,
        strand: 'language',
        durationSec: 12,
        timestamp: now.toISOString(),
      },
    ],
    zaojuEntries: [
      {
        clientId: 'z-1',
        lessonId: 'lesson-1',
        targetWord: '超市',
        input: '我去超市买水果。',
        lintIssues: [],
        createdAt: now.toISOString(),
      },
    ],
    quizAttempts: [
      {
        clientId: 'q-1',
        quizId: 'lesson-1',
        scorePct: 90,
        takenAt: now.toISOString(),
      },
    ],
    itemFlags: [
      {
        clientId: 'f-1',
        quizId: 'lesson-1',
        questionId: 'q1',
        quizTitle: 'Lesson 1 Quiz',
        prompt: 'Choose the right meaning',
        createdAt: now.toISOString(),
      },
    ],
    settings: {
      theme: 'dark',
      newPerDay: 15,
      maxReviewsPerDay: 80,
      desiredRetention: 0.9,
    },
  };
}

test('N1: backupValidation rejects truncated/malformed payloads before any DB write', () => {
  // Exact destructive edge case from audit: must be rejected!
  assert.throws(
    () => validateBackupPayload({ schemaVersion: 2, studyRecords: [] }),
    /missing required sections/i
  );
  assert.throws(
    () => parseAndValidateBackupJson('{ "schemaVersion": 2, "studyRecords": [] }'),
    /missing required sections/i
  );

  // Invalid JSON & unsupported schema version
  assert.throws(() => parseAndValidateBackupJson('{bad json'), /not valid JSON/i);
  assert.throws(() => validateBackupPayload(null), /expected a JSON object/i);
  assert.throws(() => validateBackupPayload([]), /expected a JSON object/i);
  assert.throws(() => validateBackupPayload({ schemaVersion: 99 }), /schemaVersion 1 or 2/i);

  // Invalid FSRS card shape inside studyRecords
  const badFsrs = makeValidBackup();
  badFsrs.studyRecords = [{ lexemeId: 'w-chaoshi', skillStage: 'recognize', fsrsCard: { due: 'nope' } }];
  assert.throws(() => validateBackupPayload(badFsrs), /fsrsCard/i);

  // Invalid skillStage
  const badStage = makeValidBackup();
  badStage.studyRecords[0].skillStage = 'invalid-stage';
  assert.throws(() => validateBackupPayload(badStage), /skillStage/i);

  // Invalid prereqStatus
  const badPrereq = makeValidBackup();
  badPrereq.prereqStatus = [{ char: '我', status: 'bogus', updatedAt: '2026-12-25T10:00:00.000Z' }];
  assert.throws(() => validateBackupPayload(badPrereq), /prereqStatus\[0\]\.status/i);

  // Invalid reviewLog strand
  const badLog = makeValidBackup();
  badLog.reviewLogs[0].strand = 'unknown-strand';
  assert.throws(() => validateBackupPayload(badLog), /reviewLogs\[0\]\.strand/i);

  // Valid full backup passes and returns accurate summary
  const valid = validateBackupPayload(makeValidBackup());
  assert.equal(valid.summary.schemaVersion, 2);
  assert.equal(valid.summary.studyRecords, 1);
  assert.equal(valid.summary.prereqStatus, 1);
  assert.equal(valid.summary.reviewLogs, 1);
  assert.equal(valid.summary.zaojuEntries, 1);
  assert.equal(valid.summary.quizAttempts, 1);
  assert.equal(valid.summary.itemFlags, 1);
  assert.equal(valid.summary.hasSettings, true);
});

test('N1: sanitizeNumericSettings clamps bounds and drops NaN/Infinity', () => {
  const clean = sanitizeNumericSettings({
    newPerDay: 999,
    maxReviewsPerDay: 2,
    desiredRetention: 0.5,
  });
  assert.equal(clean.newPerDay, 50);
  assert.equal(clean.maxReviewsPerDay, 10);
  assert.equal(clean.desiredRetention, 0.75);

  const bad = sanitizeNumericSettings({
    newPerDay: Number.NaN,
    maxReviewsPerDay: Number.POSITIVE_INFINITY,
    desiredRetention: 0.91,
  });
  assert.equal('newPerDay' in bad, false);
  assert.equal('maxReviewsPerDay' in bad, false);
  assert.equal(bad.desiredRetention, 0.91);
});

test('N1: reconcileIncrementalRowsByClientId preserves existing local numeric IDs', () => {
  const existingLocal = [
    { id: 101, clientId: 'cid-a', value: 'old-a' },
    { id: 202, clientId: 'cid-b', value: 'local-b' },
    { id: 303, clientId: 'cid-orphan', value: 'removed' },
  ];
  const merged = [
    { clientId: 'cid-a', value: 'updated-a' },
    { clientId: 'cid-b', value: 'local-b' },
    { clientId: 'cid-c', value: 'new-remote-c' },
  ];

  const plan = reconcileIncrementalRowsByClientId(existingLocal, merged, (r) => r.value);
  assert.deepEqual(plan.toDeleteIds, [303]);

  const byCid = new Map(plan.toPut.map((r) => [r.clientId, r]));
  assert.equal(byCid.get('cid-a')?.id, 101);
  assert.equal(byCid.get('cid-a')?.value, 'updated-a');
  assert.equal(byCid.get('cid-b')?.id, 202);
  assert.equal(byCid.get('cid-c')?.id, undefined);
});

test('N1: syncMerge preserves independent tracks and undone prereq timestamps beat older remote rows', () => {
  const t1 = new Date('2026-12-25T10:00:00.000Z');
  const t2 = new Date('2026-12-25T11:00:00.000Z');

  // Dual-track merge preserves both recognition and writing updates independently
  const localRec = {
    ...createInitialRecord('c-超', t1),
    fsrsCard: createKnownFsrsCard(t2),
    lastReviewedAt: t2.toISOString(),
    updatedAt: t2.toISOString(),
  };
  const remoteRec = {
    ...createInitialRecord('c-超', t1),
    writingFsrsCard: createKnownFsrsCard(t2),
    lastWrittenAt: t2.toISOString(),
    updatedAt: t2.toISOString(),
  };

  const [mergedRec] = mergeStudyRecords([localRec], [remoteRec]);
  assert.equal(mergedRec.fsrsCard.state, State.Review);
  assert.equal(mergedRec.writingFsrsCard?.state, State.Review);
  assert.equal(mergedRec.lastReviewedAt, t2.toISOString());
  assert.equal(mergedRec.lastWrittenAt, t2.toISOString());

  // Undone prereq writes fresh updatedAt with status:'unknown' so older remote 'known' cannot resurrect it
  const localAfterUndo = [{ char: '我', status: 'unknown', updatedAt: t2.toISOString() }];
  const remoteStale = [{ char: '我', status: 'known', updatedAt: t1.toISOString() }];
  const mergedPrereq = mergePrereqStatus(localAfterUndo, remoteStale);
  assert.equal(mergedPrereq[0].status, 'unknown');
  assert.equal(mergedPrereq[0].updatedAt, t2.toISOString());
});

test('N1: syncCoordinator enforces single-flight, guards post-sign-out writes, and re-schedules dirty mutations', async () => {
  let syncCalls = 0;
  let releaseFirstSync;
  let onSyncedCalls = 0;

  const coord = createSyncCoordinator({
    debounceMs: 20,
    isOnline: () => true,
    performSync: async (_userId, isCurrentSession) => {
      syncCalls += 1;
      if (syncCalls === 1) {
        await new Promise((resolve) => {
          releaseFirstSync = resolve;
        });
      }
      assert.equal(typeof isCurrentSession, 'function');
      return { syncedAt: new Date().toISOString() };
    },
    onSynced: () => {
      onSyncedCalls += 1;
    },
  });

  // 1) Start first sync, mark dirty mid-flight, verify single-flight + follow-up re-sync
  coord.setSession('user-1');
  const p1 = coord.syncNow();
  const p2 = coord.syncNow();
  assert.equal(syncCalls, 1, 'Concurrent syncNow calls must share single-flight promise');
  assert.equal(coord.getState().status, 'syncing');

  // Local mutation arrives during in-flight sync
  coord.markDirty(false);
  releaseFirstSync();
  await Promise.all([p1, p2]);

  assert.equal(coord.getState().status, 'pending', 'Dirty mutation during sync must remain pending');
  assert.ok(coord.getState().dirtyCount >= 1);

  // Wait for auto-scheduled follow-up sync
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(syncCalls, 2, 'Coordinator must re-run sync for mid-flight local mutation');
  assert.equal(coord.getState().status, 'synced');
  assert.equal(coord.getState().dirtyCount, 0);

  // 2) Post-sign-out stale sync must NOT apply onSynced or change status away from 'local'
  let releaseStaleSync;
  let staleCheckResult = true;
  const coord2 = createSyncCoordinator({
    debounceMs: 20,
    isOnline: () => true,
    performSync: async (_userId, isCurrentSession) => {
      await new Promise((resolve) => {
        releaseStaleSync = resolve;
      });
      staleCheckResult = isCurrentSession();
      return { syncedAt: new Date().toISOString() };
    },
    onSynced: () => {
      throw new Error('Stale post-sign-out sync must NEVER call onSynced');
    },
  });

  coord2.setSession('user-2');
  const stalePromise = coord2.syncNow();
  // User signs out while sync is in flight
  coord2.setSession(null);
  assert.equal(coord2.getState().status, 'local');
  releaseStaleSync();
  const staleOutcome = await stalePromise;
  assert.equal(staleCheckResult, false, 'isCurrentSession() must return false after sign-out');
  assert.equal(staleOutcome, null);
  assert.equal(coord2.getState().status, 'local');

  // 3) Offline handling
  let onlineFlag = false;
  const coord3 = createSyncCoordinator({
    debounceMs: 20,
    isOnline: () => onlineFlag,
    performSync: async () => ({ syncedAt: new Date().toISOString() }),
  });
  coord3.setSession('user-3');
  assert.equal(coord3.getState().status, 'offline');
  onlineFlag = true;
  coord3.handleOnlineChange(true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(coord3.getState().status, 'synced');

  coord.dispose();
  coord2.dispose();
  coord3.dispose();
  assert.ok(onSyncedCalls >= 2);
});

test('N1: safe incremental sync SQL migration defines LWW triggers and pagination indexes', () => {
  const sql = readFileSync(
    new URL('../supabase/migrations/002_safe_incremental_sync.sql', import.meta.url),
    'utf8'
  );
  assert.ok(sql.includes('preserve_newer_updated_at'), 'Migration must define LWW guard function');
  assert.ok(sql.includes('trg_study_records_lww'), 'Migration must guard study_records updates');
  assert.ok(sql.includes('trg_prereq_status_lww'), 'Migration must guard prereq_status updates');
  assert.ok(sql.includes('trg_zaoju_entries_lww'), 'Migration must guard zaoju_entries updates');
  assert.ok(sql.includes('trg_user_settings_lww'), 'Migration must guard user_settings updates');
  assert.ok(sql.includes('idx_review_logs_user_created'), 'Migration must index review_logs for pagination');
});
