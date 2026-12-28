/**
 * Pure backup schema migration helpers (no browser dependencies) so they can
 * be unit-tested in Node and used by the Dexie import/export layer.
 */

export const CURRENT_BACKUP_SCHEMA_VERSION = 2;

export interface MigratedBackup {
  schemaVersion: 2;
  exportedAt: string;
  studyRecords: unknown[];
  prereqStatus: unknown[];
  reviewLogs: unknown[];
  zaojuEntries: unknown[];
  quizAttempts: unknown[];
  itemFlags: unknown[];
  settings?: Record<string, unknown>;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Validates and migrates a backup payload.
 * - schemaVersion 1 (original backup format, no quizAttempts) is accepted.
 * - schemaVersion 2 adds itemFlags and per-question quiz results.
 */
export const DEVICE_LOCAL_SETTING_KEYS = [
  'aiApiKey',
  'aiEndpoint',
  'syncPassword',
  'syncEndpoint',
  'syncUsername',
] as const;

/** Removes device-local secrets and credential-bearing endpoints before a backup is written or synced. */
export function sanitizeSettingsForBackup(
  settings: Record<string, unknown>
): Record<string, unknown> {
  const sanitized = { ...settings };
  for (const key of DEVICE_LOCAL_SETTING_KEYS) {
    sanitized[key] = '';
  }
  return sanitized;
}

/**
 * Applies imported settings but keeps the current browser's device-local secrets
 * and credential-bearing endpoints. Incoming values for those keys are ignored.
 */
export function mergeImportedSettings(
  current: Record<string, unknown> | undefined,
  incoming: Record<string, unknown> | undefined
): Record<string, unknown> {
  const cur = current ?? {};
  const inc = incoming ?? {};
  const merged: Record<string, unknown> = { ...inc };
  for (const key of DEVICE_LOCAL_SETTING_KEYS) {
    merged[key] = typeof cur[key] === 'string' ? cur[key] : '';
  }
  return merged;
}

export {
  parseAndValidateBackupJson,
  sanitizeNumericSettings,
  validateBackupPayload,
  type BackupSummary,
  type ValidatedBackup,
} from './backupValidation.ts';

export function migrateBackupPayload(raw: unknown): MigratedBackup {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid backup file: expected a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  const version = obj.schemaVersion;
  if (version !== 1 && version !== 2) {
    throw new Error('Invalid backup file: expected schemaVersion 1 or 2.');
  }
  if (!Array.isArray(obj.studyRecords)) {
    throw new Error('Invalid backup file: missing studyRecords array.');
  }
  const settings =
    obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)
      ? (obj.settings as Record<string, unknown>)
      : undefined;

  return {
    schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
    exportedAt:
      typeof obj.exportedAt === 'string' && obj.exportedAt
        ? obj.exportedAt
        : new Date().toISOString(),
    studyRecords: asArray(obj.studyRecords),
    prereqStatus: asArray(obj.prereqStatus),
    reviewLogs: asArray(obj.reviewLogs),
    zaojuEntries: asArray(obj.zaojuEntries),
    quizAttempts: asArray(obj.quizAttempts),
    itemFlags: asArray(obj.itemFlags),
    settings,
  };
}
