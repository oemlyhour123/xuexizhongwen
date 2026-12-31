import type { PrereqStatusRecord, ZaojuEntry, AppSettings, ItemFlagRecord } from './db.ts';
import { mergeImportedSettings, sanitizeSettingsForBackup } from './backupFormat.ts';
import type { HanziDrillProgress, ReviewLogEntry, StudyRecord } from './fsrs.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';
import {
  deriveHanziDrillProgress,
  parseHanziStageLogKey,
  preserveLegacyHanziPromotion,
  promoteCompletedHanziDrill,
  shouldPromoteHanziDrill,
} from './hanziGuidedPractice.ts';

const HANZI_DRILL_ISO_FIELDS = ['traceAt', 'ghostAt', 'recallAt', 'masteredAt', 'knownPromotedAt'] as const;

function validIsoTimestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  return Number.isFinite(Date.parse(value)) ? value : undefined;
}

/**
 * Per-stage earliest-timestamp merge: drill progress is monotonic, so a stage
 * completed on ANY device stays completed everywhere and repeated syncs agree.
 */
export function mergeHanziDrillProgress(
  local: HanziDrillProgress | undefined,
  remote: HanziDrillProgress | undefined
): HanziDrillProgress | undefined {
  if (!local && !remote) return undefined;
  const merged: HanziDrillProgress = {};
  for (const field of HANZI_DRILL_ISO_FIELDS) {
    const a = validIsoTimestamp(local?.[field]);
    const b = validIsoTimestamp(remote?.[field]);
    let earliest: string | undefined;
    if (a && b) earliest = Date.parse(b) < Date.parse(a) ? b : a;
    else earliest = a ?? b;
    if (earliest) merged[field] = earliest;
  }
  if (!merged.masteredAt && merged.traceAt && merged.ghostAt && merged.recallAt) {
    merged.masteredAt = new Date(
      Math.max(Date.parse(merged.traceAt), Date.parse(merged.ghostAt), Date.parse(merged.recallAt))
    ).toISOString();
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function compareIsoDesc(a?: string, b?: string): number {
  const ta = a ? Date.parse(a) : 0;
  const tb = b ? Date.parse(b) : 0;
  const va = Number.isFinite(ta) ? ta : 0;
  const vb = Number.isFinite(tb) ? tb : 0;
  return va - vb;
}

/**
 * Independent dual-track Last-Write-Wins merge for FSRS StudyRecords keyed by lexemeId.
 * Recognition (`fsrsCard`, `skillStage`, `lapses`, `lastReviewedAt`) and writing
 * (`writingFsrsCard`, `writingLapses`, `lastWrittenAt`) merge independently using
 * each track's timestamp so flashcard reviews on one device and stroke practice on
 * another never overwrite each other.
 */
export function mergeStudyRecords(
  local: readonly StudyRecord[],
  remote: readonly StudyRecord[]
): StudyRecord[] {
  const byId = new Map<string, StudyRecord>();
  for (const r of local) {
    byId.set(r.lexemeId, preserveLegacyHanziPromotion(r));
  }
  for (const remoteRecord of remote) {
    const incoming = preserveLegacyHanziPromotion(remoteRecord);
    const existing = byId.get(incoming.lexemeId);
    if (!existing) {
      byId.set(incoming.lexemeId, incoming);
      continue;
    }

    // --- Recognition track winner ---
    const existingHasRec = Boolean(existing.lastReviewedAt);
    const incomingHasRec = Boolean(incoming.lastReviewedAt);
    let recWinner: StudyRecord = existing;
    if (incomingHasRec && !existingHasRec) {
      recWinner = incoming;
    } else if (incomingHasRec === existingHasRec) {
      const localRecTs = existing.lastReviewedAt ?? existing.updatedAt;
      const remoteRecTs = incoming.lastReviewedAt ?? incoming.updatedAt;
      const recCmp = compareIsoDesc(remoteRecTs, localRecTs);
      if (recCmp > 0) {
        recWinner = incoming;
      } else if (recCmp === 0) {
        const localReps = existing.fsrsCard?.reps ?? 0;
        const remoteReps = incoming.fsrsCard?.reps ?? 0;
        if (remoteReps > localReps) {
          recWinner = incoming;
        }
      }
    }

    // --- Writing track winner ---
    const existingHasWrite = Boolean(existing.writingFsrsCard || existing.lastWrittenAt);
    const incomingHasWrite = Boolean(incoming.writingFsrsCard || incoming.lastWrittenAt);
    let writeWinner: StudyRecord | undefined;
    if (incomingHasWrite && !existingHasWrite) {
      writeWinner = incoming;
    } else if (existingHasWrite && !incomingHasWrite) {
      writeWinner = existing;
    } else if (existingHasWrite && incomingHasWrite) {
      const localWriteTs = existing.lastWrittenAt ?? existing.updatedAt;
      const remoteWriteTs = incoming.lastWrittenAt ?? incoming.updatedAt;
      const writeCmp = compareIsoDesc(remoteWriteTs, localWriteTs);
      if (writeCmp > 0) {
        writeWinner = incoming;
      } else if (writeCmp === 0) {
        const localWReps = existing.writingFsrsCard?.reps ?? 0;
        const remoteWReps = incoming.writingFsrsCard?.reps ?? 0;
        writeWinner = remoteWReps > localWReps ? incoming : existing;
      } else {
        writeWinner = existing;
      }
    }

    const latestUpdatedAt =
      compareIsoDesc(incoming.updatedAt, existing.updatedAt) > 0
        ? incoming.updatedAt
        : existing.updatedAt;
    const mergedUpdatedAt = [latestUpdatedAt, recWinner.lastReviewedAt, writeWinner?.lastWrittenAt]
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => compareIsoDesc(b, a))[0];

    const latestRequestedAt =
      compareIsoDesc(incoming.requestedReviewAt, existing.requestedReviewAt) > 0
        ? incoming.requestedReviewAt
        : existing.requestedReviewAt;

    const mergedDrill = mergeHanziDrillProgress(existing.hanziDrill, incoming.hanziDrill);
    const drillTimestamps = mergedDrill
      ? HANZI_DRILL_ISO_FIELDS.map((f) => mergedDrill[f]).filter((v): v is string => Boolean(v))
      : [];
    const latestOverallUpdate = [mergedUpdatedAt, ...drillTimestamps]
      .filter((v): v is string => Boolean(v))
      .sort((a, b) => compareIsoDesc(b, a))[0];

    const merged: StudyRecord = {
      lexemeId: existing.lexemeId,
      fsrsCard: recWinner.fsrsCard,
      skillStage: recWinner.skillStage,
      lapses: recWinner.lapses,
      tapCount: Math.max(existing.tapCount ?? 0, incoming.tapCount ?? 0),
      ...(recWinner.lastReviewedAt ? { lastReviewedAt: recWinner.lastReviewedAt } : {}),
      ...(latestRequestedAt ? { requestedReviewAt: latestRequestedAt } : {}),
      ...(recWinner.lastErrorType ? { lastErrorType: recWinner.lastErrorType } : {}),
      ...(writeWinner?.writingFsrsCard ? { writingFsrsCard: writeWinner.writingFsrsCard } : {}),
      ...(writeWinner?.writingLapses !== undefined
        ? { writingLapses: writeWinner.writingLapses }
        : {}),
      ...(writeWinner?.lastWrittenAt ? { lastWrittenAt: writeWinner.lastWrittenAt } : {}),
      ...(mergedDrill ? { hanziDrill: mergedDrill } : {}),
      ...(latestOverallUpdate ? { updatedAt: latestOverallUpdate } : {}),
      ...(existing.quarantined && incoming.quarantined ? { quarantined: true } : {}),
    };

    byId.set(incoming.lexemeId, merged);
  }
  return Array.from(byId.values());
}

/**
 * Reconciles durable stage evidence and records the first Known promotion after a merge/import.
 * Normalize legacy promotion stamps on input records before combining stages.
 */
export function reconcileHanziDrillFromLogs(
  records: readonly StudyRecord[],
  reviewLogs: readonly ReviewLogEntry[],
  now = new Date()
): StudyRecord[] {
  const stageLogs = new Map<string, ReviewLogEntry[]>();
  for (const log of reviewLogs) {
    const stage = parseHanziStageLogKey(log.lexemeId);
    if (!stage) continue;
    const logs = stageLogs.get(stage.lexemeId);
    if (logs) logs.push(log);
    else stageLogs.set(stage.lexemeId, [log]);
  }
  return records.map((record) => {
    const derived = deriveHanziDrillProgress(record.lexemeId, stageLogs.get(record.lexemeId), record);
    if (shouldPromoteHanziDrill(derived)) return promoteCompletedHanziDrill(record, derived, now);
    const current = record.hanziDrill;
    const same =
      HANZI_DRILL_ISO_FIELDS.every((field) => derived[field] === current?.[field]);
    if (same) return record;
    if (Object.keys(derived).length === 0) {
      if (!current) return record;
      const { hanziDrill: _removed, ...rest } = record;
      return rest;
    }
    return { ...record, hanziDrill: derived };
  });
}

/**
 * Last-Write-Wins merge for Books 1–4 prerequisite mastery status keyed by Hanzi character.
 */
export function mergePrereqStatus(
  local: readonly PrereqStatusRecord[],
  remote: readonly PrereqStatusRecord[]
): PrereqStatusRecord[] {
  const byChar = new Map<string, PrereqStatusRecord>();
  for (const row of local) byChar.set(row.char, row);
  for (const incoming of remote) {
    const existing = byChar.get(incoming.char);
    if (!existing || compareIsoDesc(incoming.updatedAt, existing.updatedAt) > 0) {
      byChar.set(incoming.char, incoming);
    }
  }
  return Array.from(byChar.values());
}

function countDefinedFields(obj: object): number {
  let count = 0;
  for (const val of Object.values(obj)) {
    if (val !== undefined && val !== null) count += 1;
  }
  return count;
}

/**
 * Last-Write-Wins merge for editable 造句 entries keyed by clientId
 * (fallback `${createdAt}|${lessonId}|${targetWord}`).
 * Tie-break prefers tombstoned entries (`deletedAt`) or entries with more populated fields.
 */
export function mergeZaojuEntries(
  local: readonly ZaojuEntry[],
  remote: readonly ZaojuEntry[]
): ZaojuEntry[] {
  const byKey = new Map<string, ZaojuEntry>();
  const keyOf = (z: ZaojuEntry) =>
    z.clientId && z.clientId.trim()
      ? z.clientId
      : `${z.createdAt}|${z.lessonId}|${z.targetWord}`;

  for (const item of local) {
    byKey.set(keyOf(item), item);
  }
  for (const incoming of remote) {
    const key = keyOf(incoming);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, incoming);
      continue;
    }
    const existingTs = existing.updatedAt ?? existing.createdAt;
    const incomingTs = incoming.updatedAt ?? incoming.createdAt;
    const cmp = compareIsoDesc(incomingTs, existingTs);
    if (cmp > 0) {
      byKey.set(key, incoming);
    } else if (cmp === 0) {
      if (Boolean(incoming.deletedAt) && !existing.deletedAt) {
        byKey.set(key, incoming);
      } else if (
        Boolean(incoming.deletedAt) === Boolean(existing.deletedAt) &&
        countDefinedFields(incoming) > countDefinedFields(existing)
      ) {
        byKey.set(key, incoming);
      }
    }
  }
  return Array.from(byKey.values());
}

/**
 * Deduplicating union for append-only logs, quiz attempts, and item flags.
 * Uses stable `clientId` first, falling back to `fallbackKey(row)` for legacy entries.
 */
export function mergeAppendOnly<T extends { clientId?: string }>(
  local: readonly T[],
  remote: readonly T[],
  fallbackKey: (item: T) => string
): T[] {
  const seen = new Map<string, T>();
  for (const item of [...local, ...remote]) {
    const key = item.clientId && item.clientId.trim() ? item.clientId : fallbackKey(item);
    if (!seen.has(key)) {
      seen.set(key, item);
    }
  }
  return Array.from(seen.values());
}

/**
 * Merges synced user preferences using LWW timestamp while ALWAYS preserving local-only secrets
 * (`aiApiKey` and `syncPassword`) and stripping secrets from outgoing objects.
 */
export function mergeSyncedSettings(
  local: AppSettings,
  remote: Partial<AppSettings> | null | undefined,
  localUpdatedAt?: string,
  remoteUpdatedAt?: string
): { merged: AppSettings; updatedAt: string } {
  if (!remote) {
    return {
      merged: local,
      updatedAt: localUpdatedAt || new Date().toISOString(),
    };
  }
  const cmp = compareIsoDesc(remoteUpdatedAt, localUpdatedAt);
  if (cmp > 0) {
    const merged = mergeImportedSettings(
      local as unknown as Record<string, unknown>,
      sanitizeSettingsForBackup(remote as unknown as Record<string, unknown>)
    ) as unknown as AppSettings;
    return {
      merged: { ...local, ...merged, aiApiKey: local.aiApiKey, syncPassword: local.syncPassword },
      updatedAt: remoteUpdatedAt || new Date().toISOString(),
    };
  }
  return {
    merged: local,
    updatedAt: localUpdatedAt || new Date().toISOString(),
  };
}

export interface SyncSnapshot {
  studyRecords: StudyRecord[];
  prereqStatus: PrereqStatusRecord[];
  reviewLogs: ReviewLogEntry[];
  zaojuEntries: ZaojuEntry[];
  quizAttempts: QuizAttemptRecord[];
  itemFlags: ItemFlagRecord[];
  settings: AppSettings;
  settingsUpdatedAt: string;
}

export function mergeSyncSnapshots(local: SyncSnapshot, remote: Partial<SyncSnapshot>): SyncSnapshot {
  const studyRecords = mergeStudyRecords(local.studyRecords, remote.studyRecords ?? []);
  const prereqStatus = mergePrereqStatus(local.prereqStatus, remote.prereqStatus ?? []);
  const reviewLogs = mergeAppendOnly(
    local.reviewLogs,
    remote.reviewLogs ?? [],
    (r) => `${r.timestamp}|${r.lexemeId}|${r.strand}|${r.rating}`
  );
  const reconciledStudyRecords = reconcileHanziDrillFromLogs(studyRecords, reviewLogs);
  const zaojuEntries = mergeZaojuEntries(local.zaojuEntries, remote.zaojuEntries ?? []);
  const quizAttempts = mergeAppendOnly(
    local.quizAttempts,
    remote.quizAttempts ?? [],
    (q) => `${q.takenAt}|${q.quizId}|${q.scorePct}|${q.variant ?? 0}`
  );
  const itemFlags = mergeAppendOnly(
    local.itemFlags,
    remote.itemFlags ?? [],
    (f) => `${f.createdAt}|${f.quizId}|${f.questionId}`
  );
  const { merged: settings, updatedAt: settingsUpdatedAt } = mergeSyncedSettings(
    local.settings,
    remote.settings,
    local.settingsUpdatedAt,
    remote.settingsUpdatedAt
  );

  return {
    studyRecords: reconciledStudyRecords,
    prereqStatus,
    reviewLogs,
    zaojuEntries,
    quizAttempts,
    itemFlags,
    settings,
    settingsUpdatedAt,
  };
}

/**
 * Reconciles merged rows against existing local auto-increment rows by stable `clientId`
 * (or fallback key) so incremental IndexedDB sync preserves existing numeric local IDs
 * instead of clearing tables and regenerating primary keys.
 */
export function reconcileIncrementalRowsByClientId<
  T extends { id?: number; clientId?: string },
>(
  existingLocal: readonly T[],
  mergedRows: readonly T[],
  fallbackKey: (row: T) => string
): { toPut: T[]; toDeleteIds: number[] } {
  const keyOf = (row: T) =>
    row.clientId && row.clientId.trim() ? row.clientId.trim() : fallbackKey(row);

  const localIdByKey = new Map<string, number>();
  for (const row of existingLocal) {
    if (typeof row.id === 'number') {
      const k = keyOf(row);
      if (!localIdByKey.has(k)) {
        localIdByKey.set(k, row.id);
      }
    }
  }

  const matchedLocalIds = new Set<number>();
  const toPut: T[] = [];

  for (const row of mergedRows) {
    const k = keyOf(row);
    const existingId = localIdByKey.get(k);
    const copy: T = { ...row };
    if (existingId !== undefined) {
      copy.id = existingId;
      matchedLocalIds.add(existingId);
    } else {
      delete copy.id;
    }
    toPut.push(copy);
  }

  const toDeleteIds: number[] = [];
  for (const row of existingLocal) {
    if (typeof row.id === 'number' && !matchedLocalIds.has(row.id)) {
      toDeleteIds.push(row.id);
    }
  }

  return { toPut, toDeleteIds };
}
