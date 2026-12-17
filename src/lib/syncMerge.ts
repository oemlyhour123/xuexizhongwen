import type { PrereqStatusRecord, ZaojuEntry, AppSettings, ItemFlagRecord } from './db.ts';
import { mergeImportedSettings, sanitizeSettingsForBackup } from './backupFormat.ts';
import type { ReviewLogEntry, StudyRecord } from './fsrs.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';

function compareIsoDesc(a?: string, b?: string): number {
  const ta = a ? Date.parse(a) : 0;
  const tb = b ? Date.parse(b) : 0;
  const va = Number.isFinite(ta) ? ta : 0;
  const vb = Number.isFinite(tb) ? tb : 0;
  return va - vb;
}

/**
 * Last-Write-Wins merge for FSRS StudyRecords keyed by lexemeId.
 * Tie-breaks on higher FSRS reps, then higher tapCount, then incoming.
 */
export function mergeStudyRecords(
  local: readonly StudyRecord[],
  remote: readonly StudyRecord[]
): StudyRecord[] {
  const byId = new Map<string, StudyRecord>();
  for (const r of local) {
    byId.set(r.lexemeId, r);
  }
  for (const incoming of remote) {
    const existing = byId.get(incoming.lexemeId);
    if (!existing) {
      byId.set(incoming.lexemeId, incoming);
      continue;
    }
    const localTs = existing.updatedAt ?? existing.lastReviewedAt;
    const remoteTs = incoming.updatedAt ?? incoming.lastReviewedAt;
    const cmp = compareIsoDesc(remoteTs, localTs);
    if (cmp > 0) {
      byId.set(incoming.lexemeId, incoming);
    } else if (cmp === 0) {
      const localReps = existing.fsrsCard?.reps ?? 0;
      const remoteReps = incoming.fsrsCard?.reps ?? 0;
      if (remoteReps > localReps) {
        byId.set(incoming.lexemeId, incoming);
      } else if (remoteReps === localReps && (incoming.tapCount ?? 0) > (existing.tapCount ?? 0)) {
        byId.set(incoming.lexemeId, incoming);
      }
    }
  }
  return Array.from(byId.values());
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

/**
 * Deduplicating union for append-only logs, quiz attempts, zaoju entries, and item flags.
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
  const zaojuEntries = mergeAppendOnly(
    local.zaojuEntries,
    remote.zaojuEntries ?? [],
    (z) => `${z.createdAt}|${z.lessonId}|${z.input}`
  );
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
    studyRecords,
    prereqStatus,
    reviewLogs,
    zaojuEntries,
    quizAttempts,
    itemFlags,
    settings,
    settingsUpdatedAt,
  };
}
