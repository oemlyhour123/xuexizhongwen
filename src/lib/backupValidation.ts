/**
 * Strict backup payload validator (pure, Node-testable, runs BEFORE any DB write transaction).
 * Rejects truncated, malformed, or schema-invalid backup files without touching local data.
 */

import { CURRENT_BACKUP_SCHEMA_VERSION, type MigratedBackup } from './backupFormat.ts';

export interface BackupSummary {
  schemaVersion: number;
  exportedAt: string;
  studyRecords: number;
  prereqStatus: number;
  reviewLogs: number;
  zaojuEntries: number;
  quizAttempts: number;
  itemFlags: number;
  hasSettings: boolean;
  warnings: string[];
}

export interface ValidatedBackup {
  payload: MigratedBackup;
  summary: BackupSummary;
}

const VALID_SKILL_STAGES = new Set(['recognize', 'listen-tone', 'cloze', 'produce']);
const VALID_PREREQ_STATUSES = new Set(['unknown', 'known', 'needs-review']);
const VALID_STRANDS = new Set(['input', 'language', 'output', 'fluency']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidDateLike(value: unknown): boolean {
  if (value instanceof Date) return Number.isFinite(value.getTime());
  if (typeof value === 'string' && value.trim().length > 0) {
    return Number.isFinite(Date.parse(value));
  }
  return false;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateFsrsCard(card: unknown, label: string): void {
  if (!isPlainObject(card)) {
    throw new Error(`Invalid backup: ${label} must be an object.`);
  }
  if (!isValidDateLike(card.due)) {
    throw new Error(`Invalid backup: ${label}.due must be a valid date.`);
  }
  if (!isFiniteNumber(card.stability) || card.stability < 0) {
    throw new Error(`Invalid backup: ${label}.stability must be a non-negative number.`);
  }
  if (!isFiniteNumber(card.difficulty) || card.difficulty < 0) {
    throw new Error(`Invalid backup: ${label}.difficulty must be a non-negative number.`);
  }
  if (!isFiniteNumber(card.reps) || card.reps < 0) {
    throw new Error(`Invalid backup: ${label}.reps must be a non-negative number.`);
  }
  if (!isFiniteNumber(card.lapses) || card.lapses < 0) {
    throw new Error(`Invalid backup: ${label}.lapses must be a non-negative number.`);
  }
  if (!isFiniteNumber(card.state) || ![0, 1, 2, 3].includes(card.state)) {
    throw new Error(`Invalid backup: ${label}.state must be 0, 1, 2, or 3.`);
  }
  if (card.last_review !== undefined && card.last_review !== null && !isValidDateLike(card.last_review)) {
    throw new Error(`Invalid backup: ${label}.last_review must be a valid date when present.`);
  }
}

const HANZI_DRILL_FIELDS = ['traceAt', 'ghostAt', 'recallAt', 'masteredAt', 'knownPromotedAt'] as const;

/** Optional per-record Hanzi Lab drill stamps; every present field must be a valid timestamp. */
export function isValidHanziDrillProgress(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (!isPlainObject(value)) return false;
  for (const field of HANZI_DRILL_FIELDS) {
    const stamp = value[field];
    if (stamp !== undefined && stamp !== null && !isValidDateLike(stamp)) return false;
  }
  return true;
}

export function sanitizeNumericSettings<T extends Record<string, unknown>>(partial: T): T {
  const copy: Record<string, unknown> = { ...partial };
  if ('newPerDay' in copy) {
    const n = Number(copy.newPerDay);
    if (Number.isFinite(n)) {
      copy.newPerDay = Math.min(50, Math.max(1, Math.round(n)));
    } else {
      delete copy.newPerDay;
    }
  }
  if ('maxReviewsPerDay' in copy) {
    const n = Number(copy.maxReviewsPerDay);
    if (Number.isFinite(n)) {
      copy.maxReviewsPerDay = Math.min(250, Math.max(10, Math.round(n)));
    } else {
      delete copy.maxReviewsPerDay;
    }
  }
  if ('desiredRetention' in copy) {
    const n = Number(copy.desiredRetention);
    if (Number.isFinite(n)) {
      copy.desiredRetention = Math.round(Math.min(0.95, Math.max(0.75, n)) * 100) / 100;
    } else {
      delete copy.desiredRetention;
    }
  }
  return copy as T;
}

/**
 * Strictly validates a backup payload before any write transaction is opened.
 * Requires schemaVersion 1 or 2, required core tables (`studyRecords`, `prereqStatus`,
 * `reviewLogs`, `zaojuEntries`, and `settings`), and valid row shapes & FSRS fields.
 */
export function validateBackupPayload(raw: unknown): ValidatedBackup {
  if (!isPlainObject(raw)) {
    throw new Error('Invalid backup file: expected a JSON object.');
  }
  const version = raw.schemaVersion;
  if (version !== 1 && version !== 2) {
    throw new Error('Invalid backup file: expected schemaVersion 1 or 2.');
  }

  const missingTables: string[] = [];
  if (!Array.isArray(raw.studyRecords)) missingTables.push('studyRecords');
  if (!Array.isArray(raw.prereqStatus)) missingTables.push('prereqStatus');
  if (!Array.isArray(raw.reviewLogs)) missingTables.push('reviewLogs');
  if (!Array.isArray(raw.zaojuEntries)) missingTables.push('zaojuEntries');
  if (!isPlainObject(raw.settings)) missingTables.push('settings');

  if (missingTables.length > 0) {
    throw new Error(
      `Invalid backup file: missing required section${missingTables.length > 1 ? 's' : ''}: ${missingTables.join(', ')}.`
    );
  }

  if (raw.quizAttempts !== undefined && !Array.isArray(raw.quizAttempts)) {
    throw new Error('Invalid backup file: quizAttempts must be an array.');
  }
  if (raw.itemFlags !== undefined && !Array.isArray(raw.itemFlags)) {
    throw new Error('Invalid backup file: itemFlags must be an array.');
  }
  if (raw.exportedAt !== undefined && !isValidDateLike(raw.exportedAt)) {
    throw new Error('Invalid backup file: exportedAt must be a valid ISO timestamp.');
  }

  const studyRecords = raw.studyRecords as unknown[];
  const prereqStatus = raw.prereqStatus as unknown[];
  const reviewLogs = raw.reviewLogs as unknown[];
  const zaojuEntries = raw.zaojuEntries as unknown[];
  const quizAttempts = (raw.quizAttempts as unknown[] | undefined) ?? [];
  const itemFlags = (raw.itemFlags as unknown[] | undefined) ?? [];
  const settings = sanitizeNumericSettings(raw.settings as Record<string, unknown>);
  const warnings: string[] = [];

  const seenLexemeIds = new Set<string>();
  for (let i = 0; i < studyRecords.length; i++) {
    const rec = studyRecords[i];
    if (!isPlainObject(rec)) {
      throw new Error(`Invalid backup: studyRecords[${i}] must be an object.`);
    }
    if (typeof rec.lexemeId !== 'string' || !rec.lexemeId.trim()) {
      throw new Error(`Invalid backup: studyRecords[${i}].lexemeId must be a non-empty string.`);
    }
    if (seenLexemeIds.has(rec.lexemeId)) {
      warnings.push(`Duplicate studyRecord for ${rec.lexemeId} will use latest entry.`);
    }
    seenLexemeIds.add(rec.lexemeId);
    validateFsrsCard(rec.fsrsCard, `studyRecords[${i}].fsrsCard`);
    if (rec.writingFsrsCard !== undefined && rec.writingFsrsCard !== null) {
      validateFsrsCard(rec.writingFsrsCard, `studyRecords[${i}].writingFsrsCard`);
    }
    if (rec.hanziDrill !== undefined && !isValidHanziDrillProgress(rec.hanziDrill)) {
      throw new Error(`Invalid backup: studyRecords[${i}].hanziDrill is invalid.`);
    }
    if (typeof rec.skillStage !== 'string' || !VALID_SKILL_STAGES.has(rec.skillStage)) {
      throw new Error(`Invalid backup: studyRecords[${i}].skillStage is invalid.`);
    }
    if (rec.lapses !== undefined && (!isFiniteNumber(rec.lapses) || rec.lapses < 0)) {
      throw new Error(`Invalid backup: studyRecords[${i}].lapses must be a non-negative number.`);
    }
    if (rec.tapCount !== undefined && (!isFiniteNumber(rec.tapCount) || rec.tapCount < 0)) {
      throw new Error(`Invalid backup: studyRecords[${i}].tapCount must be a non-negative number.`);
    }
  }

  for (let i = 0; i < prereqStatus.length; i++) {
    const row = prereqStatus[i];
    if (!isPlainObject(row)) {
      throw new Error(`Invalid backup: prereqStatus[${i}] must be an object.`);
    }
    if (typeof row.char !== 'string' || row.char.trim().length === 0) {
      throw new Error(`Invalid backup: prereqStatus[${i}].char must be a non-empty string.`);
    }
    if (typeof row.status !== 'string' || !VALID_PREREQ_STATUSES.has(row.status)) {
      throw new Error(`Invalid backup: prereqStatus[${i}].status is invalid.`);
    }
    if (!isValidDateLike(row.updatedAt)) {
      throw new Error(`Invalid backup: prereqStatus[${i}].updatedAt must be a valid timestamp.`);
    }
  }

  for (let i = 0; i < reviewLogs.length; i++) {
    const row = reviewLogs[i];
    if (!isPlainObject(row)) {
      throw new Error(`Invalid backup: reviewLogs[${i}] must be an object.`);
    }
    if (typeof row.lexemeId !== 'string' || !row.lexemeId.trim()) {
      throw new Error(`Invalid backup: reviewLogs[${i}].lexemeId must be a non-empty string.`);
    }
    if (!isFiniteNumber(row.rating)) {
      throw new Error(`Invalid backup: reviewLogs[${i}].rating must be a number.`);
    }
    if (typeof row.strand !== 'string' || !VALID_STRANDS.has(row.strand)) {
      throw new Error(`Invalid backup: reviewLogs[${i}].strand is invalid.`);
    }
    if (!isFiniteNumber(row.durationSec) || row.durationSec < 0) {
      throw new Error(`Invalid backup: reviewLogs[${i}].durationSec must be a non-negative number.`);
    }
    if (!isValidDateLike(row.timestamp)) {
      throw new Error(`Invalid backup: reviewLogs[${i}].timestamp must be a valid timestamp.`);
    }
  }

  for (let i = 0; i < zaojuEntries.length; i++) {
    const row = zaojuEntries[i];
    if (!isPlainObject(row)) {
      throw new Error(`Invalid backup: zaojuEntries[${i}] must be an object.`);
    }
    if (typeof row.lessonId !== 'string' || !row.lessonId.trim()) {
      throw new Error(`Invalid backup: zaojuEntries[${i}].lessonId must be a non-empty string.`);
    }
    if (typeof row.targetWord !== 'string') {
      throw new Error(`Invalid backup: zaojuEntries[${i}].targetWord must be a string.`);
    }
    if (typeof row.input !== 'string') {
      throw new Error(`Invalid backup: zaojuEntries[${i}].input must be a string.`);
    }
    if (!isValidDateLike(row.createdAt)) {
      throw new Error(`Invalid backup: zaojuEntries[${i}].createdAt must be a valid timestamp.`);
    }
  }

  for (let i = 0; i < quizAttempts.length; i++) {
    const row = quizAttempts[i];
    if (!isPlainObject(row)) {
      throw new Error(`Invalid backup: quizAttempts[${i}] must be an object.`);
    }
    if (typeof row.quizId !== 'string' || !row.quizId.trim()) {
      throw new Error(`Invalid backup: quizAttempts[${i}].quizId must be a non-empty string.`);
    }
    if (!isFiniteNumber(row.scorePct)) {
      throw new Error(`Invalid backup: quizAttempts[${i}].scorePct must be a number.`);
    }
    if (!isValidDateLike(row.takenAt)) {
      throw new Error(`Invalid backup: quizAttempts[${i}].takenAt must be a valid timestamp.`);
    }
  }

  for (let i = 0; i < itemFlags.length; i++) {
    const row = itemFlags[i];
    if (!isPlainObject(row)) {
      throw new Error(`Invalid backup: itemFlags[${i}] must be an object.`);
    }
    if (typeof row.quizId !== 'string' || !row.quizId.trim()) {
      throw new Error(`Invalid backup: itemFlags[${i}].quizId must be a non-empty string.`);
    }
    if (typeof row.questionId !== 'string' || !row.questionId.trim()) {
      throw new Error(`Invalid backup: itemFlags[${i}].questionId must be a non-empty string.`);
    }
    if (typeof row.prompt !== 'string') {
      throw new Error(`Invalid backup: itemFlags[${i}].prompt must be a string.`);
    }
    if (!isValidDateLike(row.createdAt)) {
      throw new Error(`Invalid backup: itemFlags[${i}].createdAt must be a valid timestamp.`);
    }
  }

  const exportedAt =
    typeof raw.exportedAt === 'string' && raw.exportedAt.trim()
      ? raw.exportedAt
      : new Date().toISOString();

  const payload: MigratedBackup = {
    schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
    exportedAt,
    studyRecords,
    prereqStatus,
    reviewLogs,
    zaojuEntries,
    quizAttempts,
    itemFlags,
    settings,
  };

  return {
    payload,
    summary: {
      schemaVersion: version,
      exportedAt,
      studyRecords: studyRecords.length,
      prereqStatus: prereqStatus.length,
      reviewLogs: reviewLogs.length,
      zaojuEntries: zaojuEntries.length,
      quizAttempts: quizAttempts.length,
      itemFlags: itemFlags.length,
      hasSettings: true,
      warnings,
    },
  };
}

export function parseAndValidateBackupJson(rawText: string): ValidatedBackup {
  let rawPayload: unknown;
  try {
    rawPayload = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid backup file: not valid JSON.');
  }
  return validateBackupPayload(rawPayload);
}
