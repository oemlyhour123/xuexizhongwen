import Dexie, { type Table } from 'dexie';
import {
  ALL_LESSONS,
  PREREQS_CATALOG,
  BOOK5_UNITS,
  getHanziLexemeId,
  LEXEME_MAP,
  resolveCharacterLexemeId,
  resolveLexemeId,
} from '../data/curriculum.ts';
import {
  aggregateQuizOutcomes,
  createInitialRecord,
  formatIntervalShort,
  gradeRecord,
  gradeWritingRecord,
  getTrackRevisionFingerprint,
  type TrackRevisionFingerprint,
  promoteCardToKnownPreservingSchedule,
  reviveFsrsCard,
  Rating,
  type Grade,
  type LearningStrand,
  type QuizOutcome,
  type ReviewLogEntry,
  type ReviewTrack,
  type StudyRecord,
} from './fsrs.ts';
import { gradeStrokePerformance } from './strokeGrading.ts';
import {
  HANZI_DRILL_STAGES,
  deriveHanziDrillProgress,
  makeHanziStageLogKey,
  preserveLegacyHanziPromotion,
  promoteCompletedHanziDrill,
  shouldPromoteHanziDrill,
  type HanziDrillStage,
} from './hanziGuidedPractice.ts';
import {
  CURRENT_BACKUP_SCHEMA_VERSION,
  mergeImportedSettings,
  sanitizeSettingsForBackup,
} from './backupFormat.ts';
import {
  parseAndValidateBackupJson,
  sanitizeNumericSettings,
  type BackupSummary,
} from './backupValidation.ts';
import type { PinyinMode } from './pinyinTools.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';
import {
  mergeStudyRecords,
  mergeSyncSnapshots,
  reconcileHanziDrillFromLogs,
  reconcileIncrementalRowsByClientId,
  type SyncSnapshot,
} from './syncMerge.ts';
import { isSeedOnlyStudyRecords } from './activeBook.ts';
import { getVocabularyPracticeKey } from './studyActivity.ts';
import type { LintIssue } from './zaojuLinter.ts';

export type PrereqKnowledgeStatus = 'unknown' | 'known' | 'needs-review';

export interface PrereqStatusRecord {
  char: string;
  status: PrereqKnowledgeStatus;
  updatedAt: string;
}

export interface ZaojuEntry {
  id?: number;
  clientId?: string;
  lexemeId?: string;
  lessonId: string;
  targetWord: string;
  input: string;
  previousInput?: string;
  lintIssues: LintIssue[];
  aiFeedback?: {
    corrected: string;
    explanation: string;
  };
  pinnedToFsrs?: boolean;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string;
}

export interface LastStudyLocation {
  tab: 'reader' | 'hanzi' | 'workshop' | 'quiz' | 'review' | 'practice';
  lessonId?: string;
  char?: string;
  updatedAt: string;
}

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  pinyinMode: PinyinMode;
  toneColors: boolean;
  /** Whether tone colors tint only Pinyin ruby (calm prose) or both Hanzi and Pinyin. */
  toneColorScope?: 'pinyin-only' | 'hanzi';
  /** Reader layout mode: continuous textbook spread vs sentence-by-sentence study cards. */
  readerView?: 'book' | 'study';
  scriptMode: 'simplified' | 'traditional';
  readerFontSize: 'sm' | 'md' | 'lg';
  /** Show dual-coding word visual cues on review card fronts/backs. */
  reviewShowVisuals: boolean;
  /** Default stroke practice on review: off, collapsed scratchpad, or full recall mode. */
  reviewStrokeDefault: 'off' | 'scratchpad' | 'recall';
  newPerDay: number;
  maxReviewsPerDay: number;
  desiredRetention: number;
  voiceGender: 'female' | 'male';
  aiEndpoint?: string;
  aiApiKey?: string;
  aiModel?: string;
  /** Apply quiz question outcomes to linked FSRS cards (opt-out). */
  fsrsQuizBridge: boolean;
  /** Persist shadowing recordings in IndexedDB (opt-out for privacy). */
  saveShadowingClips: boolean;
  /** Optional user-owned WebDAV backup endpoint. */
  syncEndpoint?: string;
  syncUsername?: string;
  syncPassword?: string;
  /** Last meaningful study location for Dashboard resume card. */
  lastStudyLocation?: LastStudyLocation;
}

export interface ShadowingClipRecord {
  id?: number;
  lessonId: string;
  sentenceId: string;
  audioKey?: string;
  blob: Blob;
  mimeType: string;
  transcript?: string;
  score?: number;
  createdAt: string;
}

export interface ItemFlagRecord {
  id?: number;
  clientId?: string;
  quizId: string;
  questionId: string;
  quizTitle: string;
  prompt: string;
  variantIndex?: number;
  promptSnapshot?: string;
  createdAt: string;
}

export function makeClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  pinyinMode: 'textbook',
  toneColors: true,
  toneColorScope: 'pinyin-only',
  readerView: 'book',
  scriptMode: 'simplified',
  readerFontSize: 'md',
  reviewShowVisuals: true,
  reviewStrokeDefault: 'scratchpad',
  newPerDay: 12,
  maxReviewsPerDay: 60,
  desiredRetention: 0.88,
  voiceGender: 'female',
  aiEndpoint: '',
  aiApiKey: '',
  aiModel: 'gpt-4o-mini',
  fsrsQuizBridge: true,
  saveShadowingClips: true,
  syncEndpoint: '',
  syncUsername: '',
  syncPassword: '',
};

interface SettingRow {
  key: string;
  value: unknown;
}

class ZhongwenDatabase extends Dexie {
  studyRecords!: Table<StudyRecord, string>;
  prereqStatus!: Table<PrereqStatusRecord, string>;
  reviewLogs!: Table<ReviewLogEntry, number>;
  zaojuEntries!: Table<ZaojuEntry, number>;
  quizAttempts!: Table<QuizAttemptRecord, number>;
  shadowingClips!: Table<ShadowingClipRecord, number>;
  itemFlags!: Table<ItemFlagRecord, number>;
  settings!: Table<SettingRow, string>;

  constructor() {
    super('zhongwen5-studio-db');
    this.version(1).stores({
      studyRecords: 'lexemeId, skillStage, lastReviewedAt',
      prereqStatus: 'char, status, updatedAt',
      reviewLogs: '++id, lexemeId, strand, timestamp',
      zaojuEntries: '++id, lessonId, targetWord, createdAt',
      settings: 'key',
    });
    this.version(2).stores({
      studyRecords: 'lexemeId, skillStage, lastReviewedAt',
      prereqStatus: 'char, status, updatedAt',
      reviewLogs: '++id, lexemeId, strand, timestamp',
      zaojuEntries: '++id, lessonId, targetWord, createdAt',
      quizAttempts: '++id, quizId, takenAt',
      settings: 'key',
    });
    this.version(3).stores({
      studyRecords: 'lexemeId, skillStage, lastReviewedAt',
      prereqStatus: 'char, status, updatedAt',
      reviewLogs: '++id, lexemeId, strand, timestamp',
      zaojuEntries: '++id, lessonId, targetWord, createdAt',
      quizAttempts: '++id, quizId, takenAt',
      shadowingClips: '++id, lessonId, sentenceId, createdAt',
      itemFlags: '++id, quizId, questionId, createdAt',
      settings: 'key',
    });
    this.version(4)
      .stores({
        studyRecords: 'lexemeId, skillStage, lastReviewedAt, updatedAt',
        prereqStatus: 'char, status, updatedAt',
        reviewLogs: '++id, clientId, lexemeId, strand, timestamp',
        zaojuEntries: '++id, clientId, lessonId, targetWord, createdAt',
        quizAttempts: '++id, clientId, quizId, takenAt',
        shadowingClips: '++id, lessonId, sentenceId, createdAt',
        itemFlags: '++id, clientId, quizId, questionId, createdAt',
        settings: 'key',
      })
      .upgrade(async (tx) => {
        const nowIso = new Date().toISOString();
        await tx
          .table('studyRecords')
          .toCollection()
          .modify((rec: StudyRecord) => {
            if (!rec.updatedAt) {
              rec.updatedAt = rec.lastReviewedAt ?? nowIso;
            }
          });
        await tx
          .table('reviewLogs')
          .toCollection()
          .modify((row: ReviewLogEntry) => {
            if (!row.clientId) row.clientId = makeClientId();
          });
        await tx
          .table('zaojuEntries')
          .toCollection()
          .modify((row: ZaojuEntry) => {
            if (!row.clientId) row.clientId = makeClientId();
          });
        await tx
          .table('quizAttempts')
          .toCollection()
          .modify((row: QuizAttemptRecord) => {
            if (!row.clientId) row.clientId = makeClientId();
          });
        await tx
          .table('itemFlags')
          .toCollection()
          .modify((row: ItemFlagRecord) => {
            if (!row.clientId) row.clientId = makeClientId();
          });
      });
  }
}

export const SCHEMA_VERSIONS = [1, 2, 3, 4] as const;

export const db = new ZhongwenDatabase();

// Serialize settings writes so concurrent updates never clobber each other
let settingsWriteChain: Promise<AppSettings> = Promise.resolve({ ...DEFAULT_SETTINGS });

// Pre-restore recovery snapshot stored in memory + best-effort localStorage
const PRE_RESTORE_SNAPSHOT_KEY = 'zhongwen5-pre-restore-snapshot-v1';
let memoryPreRestoreSnapshot: string | null = null;

export function clearPreRestoreSnapshot(): void {
  memoryPreRestoreSnapshot = null;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PRE_RESTORE_SNAPSHOT_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

export function hasPreRestoreSnapshot(): boolean {
  if (memoryPreRestoreSnapshot) return true;
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(PRE_RESTORE_SNAPSHOT_KEY));
  } catch {
    return false;
  }
}

async function capturePreRestoreSnapshot(): Promise<void> {
  const json = await exportBackupJson();
  memoryPreRestoreSnapshot = json;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PRE_RESTORE_SNAPSHOT_KEY, json);
    } catch {
      // Ignore quota errors; in-memory snapshot still remains recoverable
    }
  }
}

export async function restorePreRestoreSnapshot(): Promise<{ restoredRecords: number }> {
  let raw = memoryPreRestoreSnapshot;
  if (!raw && typeof window !== 'undefined') {
    try {
      raw = window.localStorage.getItem(PRE_RESTORE_SNAPSHOT_KEY);
    } catch {
      raw = null;
    }
  }
  if (!raw) {
    throw new Error('No pre-restore snapshot is available.');
  }
  return importBackupJson(raw, { skipPreRestoreSnapshot: true });
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage) return false;
  try {
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {
    // ignore storage permission failures in restricted contexts
  }
  return false;
}

export async function loadSettingsUpdatedAt(): Promise<string> {
  const row = await db.settings.get('settingsUpdatedAt');
  return typeof row?.value === 'string' && row.value ? row.value : new Date(0).toISOString();
}

export async function loadSettings(): Promise<AppSettings> {
  const row = await db.settings.get('app');
  if (!row || typeof row.value !== 'object' || row.value === null) {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    ...DEFAULT_SETTINGS,
    ...sanitizeNumericSettings(row.value as Record<string, unknown>),
  } as AppSettings;
}

export async function saveSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const sanitized = sanitizeNumericSettings(partial as Record<string, unknown>) as Partial<AppSettings>;
  const run = async (): Promise<AppSettings> => {
    const current = await loadSettings();
    const next: AppSettings = { ...current, ...sanitized };
    const nowIso = new Date().toISOString();
    await db.transaction('rw', db.settings, async () => {
      await db.settings.bulkPut([
        { key: 'app', value: next },
        { key: 'settingsUpdatedAt', value: nowIso },
      ]);
    });
    return next;
  };
  const nextPromise = settingsWriteChain.then(run, run);
  settingsWriteChain = nextPromise;
  return nextPromise;
}

/** Account-owner metadata for explicit guest-data adoption & safe account switching. */
export async function getLocalAccountOwner(): Promise<string | null> {
  const row = await db.settings.get('accountOwnerUserId');
  return typeof row?.value === 'string' && row.value.trim() ? row.value.trim() : null;
}

export async function setLocalAccountOwner(userId: string | null): Promise<void> {
  const normalized = userId && userId.trim() ? userId.trim() : null;
  const prevOwner = await getLocalAccountOwner();
  if (!normalized) {
    await db.settings.delete('accountOwnerUserId');
  } else {
    await db.settings.put({ key: 'accountOwnerUserId', value: normalized });
  }
  if (prevOwner !== null && prevOwner !== normalized) {
    clearPreRestoreSnapshot();
  }
}

export interface LocalLearnerSummary {
  studyRecords: number;
  reviewedRecords: number;
  nonSeedStudyRecords: number;
  prereqStatus: number;
  reviewLogs: number;
  zaojuEntries: number;
  totalZaojuEntries: number;
  quizAttempts: number;
  itemFlags: number;
  hasTransferableData: boolean;
}

export async function getLocalLearnerSummary(): Promise<LocalLearnerSummary> {
  const [studyRecords, prereqStatus, reviewLogs, allZaojuEntries, quizAttempts, itemFlags] =
    await Promise.all([
      db.studyRecords.toArray(),
      db.prereqStatus.count(),
      db.reviewLogs.count(),
      db.zaojuEntries.toArray(),
      db.quizAttempts.count(),
      db.itemFlags.count(),
    ]);
  const reviewedRecords = studyRecords.filter(
    (r) => (r.fsrsCard?.reps ?? 0) > 0 || (r.writingFsrsCard?.reps ?? 0) > 0
  ).length;
  const nonSeedStudyRecords =
    studyRecords.length > 0 && isSeedOnlyStudyRecords(studyRecords, [])
      ? 0
      : studyRecords.length;
  const totalZaojuEntries = allZaojuEntries.length;
  const zaojuEntries = allZaojuEntries.filter((e) => !e.deletedAt).length;
  const hasTransferableData =
    nonSeedStudyRecords > 0 ||
    reviewedRecords > 0 ||
    prereqStatus > 0 ||
    reviewLogs > 0 ||
    totalZaojuEntries > 0 ||
    quizAttempts > 0 ||
    itemFlags > 0;

  return {
    studyRecords: studyRecords.length,
    reviewedRecords,
    nonSeedStudyRecords,
    prereqStatus,
    reviewLogs,
    zaojuEntries,
    totalZaojuEntries,
    quizAttempts,
    itemFlags,
    hasTransferableData,
  };
}

const LEARNER_DATA_REVISION_KEY = 'learnerDataRevision';

export async function getLearnerDataRevision(): Promise<string> {
  const row = await db.settings.get(LEARNER_DATA_REVISION_KEY);
  return typeof row?.value === 'string' ? row.value : 'initial';
}

export async function resetLocalLearnerDataForAccountSwitch(): Promise<void> {
  await db.transaction(
    'rw',
    [
      db.studyRecords,
      db.prereqStatus,
      db.reviewLogs,
      db.zaojuEntries,
      db.quizAttempts,
      db.itemFlags,
      db.settings,
    ],
    async () => {
      await db.studyRecords.clear();
      await db.prereqStatus.clear();
      await db.reviewLogs.clear();
      await db.zaojuEntries.clear();
      await db.quizAttempts.clear();
      await db.itemFlags.clear();
      await db.settings.put({ key: LEARNER_DATA_REVISION_KEY, value: makeClientId() });
    }
  );
  clearPreRestoreSnapshot();
}

function reviveImportedStudyRecord(record: StudyRecord): StudyRecord {
  return preserveLegacyHanziPromotion({
    ...record,
    fsrsCard: reviveFsrsCard(record.fsrsCard),
    ...(record.writingFsrsCard ? { writingFsrsCard: reviveFsrsCard(record.writingFsrsCard) } : {}),
  });
}

export interface CloudAccountSnapshotInput {
  studyRecords: StudyRecord[];
  prereqStatus: PrereqStatusRecord[];
  reviewLogs: ReviewLogEntry[];
  zaojuEntries: ZaojuEntry[];
  quizAttempts: QuizAttemptRecord[];
  itemFlags: ItemFlagRecord[];
  settings?: Partial<AppSettings>;
  settingsUpdatedAt?: string | null;
}

/**
 * Atomically replaces all 6 learner tables, merges settings while preserving device-local
 * secrets/endpoints, updates settingsUpdatedAt from remote (never leaking the previous
 * owner's timestamp), sets accountOwnerUserId, and clears preRestoreSnapshot.
 * Throws before mutating/committing if opts.isCurrentSession() returns false.
 */
export async function replaceLocalAccountSnapshotFromCloud(
  userId: string,
  remoteSnapshot: CloudAccountSnapshotInput,
  opts?: { isCurrentSession?: () => boolean }
): Promise<SyncSnapshot> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) {
    throw new Error('Cannot replace local account snapshot without a valid user ID.');
  }
  const assertCurrent = () => {
    if (opts?.isCurrentSession && !opts.isCurrentSession()) {
      throw new Error('Account replace cancelled because the session changed.');
    }
  };

  assertCurrent();

  const revivedRecords = reconcileHanziDrillFromLogs(
    remoteSnapshot.studyRecords.map(reviveImportedStudyRecord),
    remoteSnapshot.reviewLogs
  );

  const preparedLogs: ReviewLogEntry[] = remoteSnapshot.reviewLogs.map((row) => {
    const copy: ReviewLogEntry = {
      ...row,
      clientId: row.clientId && row.clientId.trim() ? row.clientId.trim() : makeClientId(),
    };
    delete copy.id;
    return copy;
  });

  const preparedZaoju: ZaojuEntry[] = remoteSnapshot.zaojuEntries.map((row) => {
    const copy: ZaojuEntry = {
      ...row,
      clientId: row.clientId && row.clientId.trim() ? row.clientId.trim() : makeClientId(),
    };
    delete copy.id;
    return copy;
  });

  const preparedQuiz: QuizAttemptRecord[] = remoteSnapshot.quizAttempts.map((row) => {
    const copy: QuizAttemptRecord = {
      ...row,
      clientId: row.clientId && row.clientId.trim() ? row.clientId.trim() : makeClientId(),
    };
    delete copy.id;
    return copy;
  });

  const preparedFlags: ItemFlagRecord[] = remoteSnapshot.itemFlags.map((row) => {
    const copy: ItemFlagRecord = {
      ...row,
      clientId: row.clientId && row.clientId.trim() ? row.clientId.trim() : makeClientId(),
    };
    delete copy.id;
    return copy;
  });

  const nextSettingsUpdatedAt =
    typeof remoteSnapshot.settingsUpdatedAt === 'string' &&
    remoteSnapshot.settingsUpdatedAt.trim() &&
    Number.isFinite(Date.parse(remoteSnapshot.settingsUpdatedAt))
      ? remoteSnapshot.settingsUpdatedAt
      : new Date(0).toISOString();

  let committedSettings: AppSettings = { ...DEFAULT_SETTINGS };

  await db.transaction(
    'rw',
    [
      db.studyRecords,
      db.prereqStatus,
      db.reviewLogs,
      db.zaojuEntries,
      db.quizAttempts,
      db.itemFlags,
      db.settings,
    ],
    async () => {
      assertCurrent();

      const appRow = await db.settings.get('app');
      assertCurrent();

      const currentSettings: AppSettings =
        appRow && typeof appRow.value === 'object' && appRow.value !== null
          ? ({ ...DEFAULT_SETTINGS, ...(appRow.value as Partial<AppSettings>) } as AppSettings)
          : { ...DEFAULT_SETTINGS };

      const incomingSettings = remoteSnapshot.settings
        ? sanitizeNumericSettings(
            sanitizeSettingsForBackup(
              remoteSnapshot.settings as unknown as Record<string, unknown>
            )
          )
        : undefined;

      const mergedSettings = mergeImportedSettings(
        currentSettings as unknown as Record<string, unknown>,
        incomingSettings
      );
      committedSettings = {
        ...DEFAULT_SETTINGS,
        ...sanitizeNumericSettings(mergedSettings),
      } as AppSettings;

      await db.studyRecords.clear();
      await db.prereqStatus.clear();
      await db.reviewLogs.clear();
      await db.zaojuEntries.clear();
      await db.quizAttempts.clear();
      await db.itemFlags.clear();

      if (revivedRecords.length > 0) await db.studyRecords.bulkPut(revivedRecords);
      if (remoteSnapshot.prereqStatus.length > 0) {
        await db.prereqStatus.bulkPut(remoteSnapshot.prereqStatus);
      }
      if (preparedLogs.length > 0) await db.reviewLogs.bulkPut(preparedLogs);
      if (preparedZaoju.length > 0) await db.zaojuEntries.bulkPut(preparedZaoju);
      if (preparedQuiz.length > 0) await db.quizAttempts.bulkPut(preparedQuiz);
      if (preparedFlags.length > 0) await db.itemFlags.bulkPut(preparedFlags);

      await db.settings.bulkPut([
        { key: 'app', value: committedSettings },
        { key: 'settingsUpdatedAt', value: nextSettingsUpdatedAt },
        { key: 'accountOwnerUserId', value: normalizedUserId },
        { key: LEARNER_DATA_REVISION_KEY, value: makeClientId() },
      ]);
    }
  );

  clearPreRestoreSnapshot();

  return {
    studyRecords: revivedRecords,
    prereqStatus: remoteSnapshot.prereqStatus,
    reviewLogs: preparedLogs,
    zaojuEntries: preparedZaoju,
    quizAttempts: preparedQuiz,
    itemFlags: preparedFlags,
    settings: committedSettings,
    settingsUpdatedAt: nextSettingsUpdatedAt,
  };
}

/**
 * One-time transactional migration that merges legacy alias studyRecords (e.g. `c-X` -> `p-X`)
 * preserving the most recent valid `fsrsCard` and `writingFsrsCard` independently, and
 * flags/quarantines truly unresolvable records without deleting user data.
 */
export async function migrateOrphanLexemeRecords(): Promise<{
  mergedAliases: number;
  quarantinedIds: string[];
}> {
  const alreadyDone = await db.settings.get('orphanMigrationV1Done');
  const allRecords = await db.studyRecords.toArray();
  const hasUnresolved = allRecords.some(
    (r) => !LEXEME_MAP.has(r.lexemeId) && !r.quarantined
  );
  if (alreadyDone?.value === true && !hasUnresolved) {
    const quarantinedIds = allRecords.filter((r) => r.quarantined).map((r) => r.lexemeId);
    return { mergedAliases: 0, quarantinedIds };
  }

  let mergedAliases = 0;
  const quarantinedIds: string[] = [];

  await db.transaction('rw', [db.studyRecords, db.settings], async () => {
    const records = await db.studyRecords.toArray();
    for (const rec of records) {
      if (LEXEME_MAP.has(rec.lexemeId)) {
        if (rec.quarantined) {
          await db.studyRecords.update(rec.lexemeId, { quarantined: false });
        }
        continue;
      }

      const canonical = resolveLexemeId(rec.lexemeId, rec.lexemeId);
      if (canonical && canonical !== rec.lexemeId && LEXEME_MAP.has(canonical)) {
        const existingCanonical = await db.studyRecords.get(canonical);
        const remapped: StudyRecord = { ...rec, lexemeId: canonical, quarantined: false };
        if (existingCanonical) {
          // Combining aliases can complete a drill for the first time, just like device sync.
          const merged = mergeStudyRecords([existingCanonical], [remapped]);
          const [reconciled] = reconcileHanziDrillFromLogs(merged, []);
          await db.studyRecords.put(reconciled);
        } else {
          await db.studyRecords.put(remapped);
        }
        await db.studyRecords.delete(rec.lexemeId);
        mergedAliases += 1;
      } else {
        quarantinedIds.push(rec.lexemeId);
        if (!rec.quarantined) {
          await db.studyRecords.update(rec.lexemeId, {
            quarantined: true,
            updatedAt: new Date().toISOString(),
          });
        }
      }
    }
    await db.settings.put({ key: 'orphanMigrationV1Done', value: true });
  });

  return { mergedAliases, quarantinedIds };
}

export async function ensureSeeded(): Promise<{
  mergedAliases: number;
  quarantinedIds: string[];
}> {
  const migration = await migrateOrphanLexemeRecords();
  return migration;
}

/**
 * Resolves a lexeme canonically and enrolls it into FSRS only if missing.
 * Never overwrites an existing mature card; when `opts.requestReview` is set on an
 * existing card, records `requestedReviewAt` and increments `tapCount` without touching
 * `fsrsCard` or `writingFsrsCard`.
 */
export async function enrollLexemeIfMissing(
  lexemeId: string,
  opts?: { requestReview?: boolean }
): Promise<{ enrolled: boolean; lexemeId: string | null }> {
  const canonical = resolveLexemeId(lexemeId, lexemeId);
  if (!canonical || !LEXEME_MAP.has(canonical)) {
    return { enrolled: false, lexemeId: null };
  }

  return db.transaction('rw', db.studyRecords, async () => {
    const existing = await db.studyRecords.get(canonical);
    const now = new Date();
    const nowIso = now.toISOString();

    if (!existing) {
      const created = createInitialRecord(canonical, now, 'recognize');
      if (opts?.requestReview) {
        created.requestedReviewAt = nowIso;
        created.tapCount = 1;
      }
      await db.studyRecords.put(created);
      return { enrolled: true, lexemeId: canonical };
    }

    if (opts?.requestReview) {
      await db.studyRecords.update(canonical, {
        requestedReviewAt: nowIso,
        tapCount: (existing.tapCount ?? 0) + 1,
        updatedAt: nowIso,
      });
    }
    return { enrolled: false, lexemeId: canonical };
  });
}

/**
 * Marks a lexeme as already known by creating or upgrading its recognition card to a
 * valid graduated `State.Review` (numeric 2) FSRS card, preserving `writingFsrsCard` intact.
 */
export async function markLexemeKnown(
  lexemeId: string
): Promise<{ ok: boolean; lexemeId: string | null }> {
  const canonical = resolveLexemeId(lexemeId, lexemeId);
  if (!canonical || !LEXEME_MAP.has(canonical)) {
    return { ok: false, lexemeId: null };
  }

  return db.transaction('rw', db.studyRecords, async () => {
    const now = new Date();
    const existing = await db.studyRecords.get(canonical);
    const updated = promoteCardToKnownPreservingSchedule(existing, now);
    updated.lexemeId = canonical;
    await db.studyRecords.put(updated);
    return { ok: true, lexemeId: canonical };
  });
}

export async function enrollLessonIntoFsrs(lessonId: string): Promise<number> {
  const foundation = /^b([1-4])-lesson-([1-9]|1[0-2])$/.exec(lessonId);
  const lesson = ALL_LESSONS.find((l) => l.id === lessonId);
  const candidates = foundation
    ? PREREQS_CATALOG
        .filter((item) => item.book === Number(foundation[1]) && item.lesson === Number(foundation[2]))
        .map((item) => resolveCharacterLexemeId(item.char))
    : lesson
      ? [...lesson.hanzi.map(getHanziLexemeId), ...lesson.vocab.map((v) => v.id)]
      : [];
  const ids = [...new Set(candidates)].filter(
    (id): id is string => !!id && LEXEME_MAP.has(id)
  );
  if (!ids.length) return 0;

  return db.transaction('rw', db.studyRecords, async () => {
    const existing = await db.studyRecords.bulkGet(ids);
    const now = new Date();
    const toInsert: StudyRecord[] = [];

    ids.forEach((id, idx) => {
      if (!existing[idx]) {
        toInsert.push(createInitialRecord(id, now, 'recognize'));
      }
    });

    if (toInsert.length > 0) {
      await db.studyRecords.bulkPut(toInsert);
    }
    return toInsert.length;
  });
}

export async function enrollUnitIntoFsrs(unitNumber: number): Promise<number> {
  const unit = BOOK5_UNITS.find((u) => u.number === unitNumber);
  if (!unit) return 0;
  let total = 0;
  for (const lesson of unit.lessons) {
    total += await enrollLessonIntoFsrs(lesson.id);
  }
  return total;
}

export async function logStudyActivity(
  lexemeId: string,
  strand: LearningStrand,
  durationSec: number,
  rating = 3
): Promise<void> {
  await db.reviewLogs.add({
    clientId: makeClientId(),
    lexemeId,
    strand,
    rating,
    durationSec: Math.max(1, Math.round(durationSec)),
    timestamp: new Date().toISOString(),
  });
}

export async function recordVocabularyPractice(canonicalLessonId: string): Promise<void> {
  await logStudyActivity(getVocabularyPracticeKey(canonicalLessonId), 'language', 60);
}

export async function saveQuizAttempt(attempt: QuizAttemptRecord): Promise<number> {
  return db.quizAttempts.add({
    ...attempt,
    clientId: attempt.clientId ?? makeClientId(),
  });
}

/** Writes Good/Again ratings from quiz question outcomes to linked canonical FSRS cards. */
export async function applyQuizOutcomesToFsrs(
  outcomes: readonly QuizOutcome[],
  desiredRetention = 0.88
): Promise<{ updated: number; correct: number; missed: number }> {
  const canonicalOutcomes: QuizOutcome[] = [];
  for (const o of outcomes) {
    if (!o.lexemeId) continue;
    const resolved = resolveLexemeId(o.lexemeId, o.lexemeId);
    if (!resolved || !LEXEME_MAP.has(resolved)) continue;
    canonicalOutcomes.push({ lexemeId: resolved, correct: o.correct });
  }

  const plan = aggregateQuizOutcomes(canonicalOutcomes);
  const now = new Date();
  let updated = 0;
  let correct = 0;
  let missed = 0;

  await db.transaction('rw', db.studyRecords, async () => {
    for (const { lexemeId, rating } of plan) {
      const existing = await db.studyRecords.get(lexemeId);
      const record = existing ?? createInitialRecord(lexemeId, now, 'recognize');
      const { updated: next } = gradeRecord(record, rating, now, desiredRetention);
      await db.studyRecords.put(next);
      updated += 1;
      if (rating === Rating.Good) correct += 1;
      else missed += 1;
    }
  });

  return { updated, correct, missed };
}

/**
 * Records a completed stroke-writing attempt into the independent writing FSRS track.
 * Never mutates recognition-track `fsrsCard`, `lapses`, `lastReviewedAt`, or `skillStage`.
 */
export { getTrackRevisionFingerprint, type TrackRevisionFingerprint } from './fsrs.ts';

export interface CommitReviewGradeInput {
  lexemeId: string;
  track: ReviewTrack;
  grade: Grade;
  /** Fingerprint captured when the card was rendered; must still match on commit. */
  expectedFingerprint: TrackRevisionFingerprint;
  now?: Date;
  desiredRetention?: number;
  durationSec?: number;
  strand?: LearningStrand;
  /** Optional recognition error classification saved on the record. */
  errorType?: StudyRecord['lastErrorType'];
  clientId?: string;
}

export interface CommitReviewGradeResult {
  ok: boolean;
  updated?: StudyRecord;
  conflict?: boolean;
  currentFingerprint?: TrackRevisionFingerprint;
}

/**
 * Atomically grades one FSRS track and appends its review log in a single Dexie
 * transaction. Rejects (without writing anything) when the target track changed since
 * the card was rendered, so stale/duplicate grades can never overwrite newer state.
 */
export async function commitReviewGrade(
  input: CommitReviewGradeInput
): Promise<CommitReviewGradeResult> {
  const canonical = resolveLexemeId(input.lexemeId, input.lexemeId) ?? input.lexemeId;
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const desiredRetention = input.desiredRetention ?? 0.88;

  return db.transaction('rw', [db.studyRecords, db.reviewLogs], async () => {
    const existing = await db.studyRecords.get(canonical);
    const currentFingerprint = getTrackRevisionFingerprint(existing, input.track);
    if (!existing || currentFingerprint !== input.expectedFingerprint) {
      return {
        ok: false,
        conflict: true,
        currentFingerprint,
      };
    }

    const { updated } =
      input.track === 'writing'
        ? gradeWritingRecord(existing, input.grade, now, desiredRetention)
        : gradeRecord(existing, input.grade, now, desiredRetention);

    if (input.track === 'recognition' && input.errorType !== undefined) {
      updated.lastErrorType = input.errorType;
    }

    await db.studyRecords.put(updated);
    await db.reviewLogs.add({
      clientId: input.clientId ?? makeClientId(),
      lexemeId: canonical,
      strand: input.strand ?? 'language',
      rating: input.grade,
      durationSec: Math.max(1, Math.round(input.durationSec ?? 2)),
      timestamp: nowIso,
    });

    return { ok: true, updated };
  });
}

export async function recordStrokePracticeResult(
  lexemeId: string,
  mistakes: number,
  charCount: number,
  hintsUsed: number,
  desiredRetention = 0.88
): Promise<{ updated: StudyRecord; rating: Grade; nextInterval: string }> {
  const canonical = resolveLexemeId(lexemeId, lexemeId) ?? lexemeId;
  const now = new Date();
  const suggested = gradeStrokePerformance(mistakes, charCount, hintsUsed).suggestedRating;
  const ratingMap: Record<1 | 2 | 3 | 4, Grade> = {
    1: Rating.Again,
    2: Rating.Hard,
    3: Rating.Good,
    4: Rating.Easy,
  };
  const rating = ratingMap[suggested];

  return db.transaction('rw', [db.studyRecords, db.reviewLogs], async () => {
    const existing = await db.studyRecords.get(canonical);
    const record = existing ?? createInitialRecord(canonical, now, 'recognize');
    const { updated } = gradeWritingRecord(record, rating, now, desiredRetention);
    await db.studyRecords.put(updated);
    await db.reviewLogs.add({
      clientId: makeClientId(),
      lexemeId: canonical,
      strand: 'language',
      rating,
      durationSec: 12,
      timestamp: now.toISOString(),
    });
    return {
      updated,
      rating,
      nextInterval: formatIntervalShort(updated.writingFsrsCard!.due, now),
    };
  });
}

export interface RecordHanziDrillStageInput {
  lexemeId: string;
  stage: HanziDrillStage;
  /** Optional caller attempt id: makes stage + recall log writes idempotent on retries. */
  attemptId?: string;
  /** Recall-only stroke outcome used to grade the writing FSRS track. */
  strokeResult?: { mistakes: number; charCount?: number; hintsUsed?: number };
  desiredRetention?: number;
  now?: Date;
}

export interface RecordHanziDrillStageResult {
  updatedRecord?: StudyRecord;
  drillProgress: ReturnType<typeof deriveHanziDrillProgress>;
  promotedToKnown: boolean;
  nextInterval: string;
}

function ratingFromStrokeResult(
  strokeResult: RecordHanziDrillStageInput['strokeResult']
): Grade | undefined {
  if (!strokeResult) return undefined;
  const suggested = gradeStrokePerformance(
    strokeResult.mistakes,
    strokeResult.charCount ?? 1,
    strokeResult.hintsUsed ?? 0
  ).suggestedRating;
  const map: Record<1 | 2 | 3 | 4, Grade> = {
    1: Rating.Again,
    2: Rating.Hard,
    3: Rating.Good,
    4: Rating.Easy,
  };
  return map[suggested];
}

/**
 * Persists one durable Hanzi Lab drill stage (Trace -> Ghost -> Recall = Known 写会).
 *
 * - Trace / Ghost append a stage marker log and only update an ALREADY enrolled record;
 *   they never create a StudyRecord.
 * - Recall grades the writing FSRS track and appends a normal writing log.
 * - Completing all three stages records `hanziDrill.masteredAt` and promotes recognition
 *   to Known exactly once, preserving any longer existing schedule.
 * - All writes happen in one transaction over studyRecords + reviewLogs + prereqStatus.
 */
export async function recordHanziDrillStage(
  input: RecordHanziDrillStageInput
): Promise<RecordHanziDrillStageResult> {
  const canonical = resolveLexemeId(input.lexemeId, input.lexemeId) ?? input.lexemeId;
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const desiredRetention = input.desiredRetention ?? 0.88;

  return db.transaction('rw', [db.studyRecords, db.reviewLogs, db.prereqStatus], async () => {
    const existing = await db.studyRecords.get(canonical);
    const prior = existing && preserveLegacyHanziPromotion(existing);
    const stageClientId = input.attemptId
      ? `hanzi-stage:${canonical}:${input.stage}:${input.attemptId}`
      : makeClientId();
    const duplicateStage = input.attemptId
      ? await db.reviewLogs.filter((log) => log.clientId === stageClientId).first()
      : undefined;

    if (!duplicateStage) {
      await db.reviewLogs.add({
        clientId: stageClientId,
        lexemeId: makeHanziStageLogKey(canonical, input.stage),
        strand: 'language',
        rating: 0,
        durationSec: 5,
        timestamp: nowIso,
      });
    }

    let working: StudyRecord | undefined = prior;
    if (input.stage === 'recall') {
      const writingClientId = input.attemptId
        ? `hanzi-recall:${canonical}:${input.attemptId}`
        : makeClientId();
      const duplicateWriting = input.attemptId
        ? await db.reviewLogs.filter((log) => log.clientId === writingClientId).first()
        : undefined;
      if (!duplicateWriting) {
        const base = working ?? createInitialRecord(canonical, now, 'recognize');
        const rating = ratingFromStrokeResult(input.strokeResult) ?? Rating.Good;
        const { updated } = gradeWritingRecord(base, rating, now, desiredRetention);
        working = updated;
        await db.studyRecords.put(updated);
        await db.reviewLogs.add({
          clientId: writingClientId,
          lexemeId: canonical,
          strand: 'language',
          rating,
          durationSec: 12,
          timestamp: nowIso,
        });
      }
    }

    const stageKeys = HANZI_DRILL_STAGES.map((stage) => makeHanziStageLogKey(canonical, stage));
    const stageLogs = await db.reviewLogs.where('lexemeId').anyOf(stageKeys).toArray();
    const drillProgress = deriveHanziDrillProgress(canonical, stageLogs, working);

    let updatedRecord: StudyRecord | undefined = working;
    let promotedToKnown = false;
    const mayWriteRecord = input.stage === 'recall' || Boolean(working);
    if (mayWriteRecord) {
      let next: StudyRecord = working ?? createInitialRecord(canonical, now, 'recognize');
      next = {
        ...next,
        hanziDrill: drillProgress,
        updatedAt: nowIso,
      };
      if (shouldPromoteHanziDrill(drillProgress)) {
        next = promoteCompletedHanziDrill(next, drillProgress, now);
        promotedToKnown = true;
      }
      await db.studyRecords.put(next);
      updatedRecord = next;

      if (promotedToKnown && drillProgress.masteredAt) {
        const char = canonical.startsWith('c-') || canonical.startsWith('p-')
          ? canonical.slice(2)
          : canonical;
        const isPrereq =
          char.length === 1 && PREREQS_CATALOG.some((item) => item.char === char);
        if (isPrereq) {
          const currentStatus = await db.prereqStatus.get(char);
          if (currentStatus?.status !== 'needs-review') {
            await db.prereqStatus.put({ char, status: 'known', updatedAt: nowIso });
          }
        }
      }
      const writingDue = updatedRecord.writingFsrsCard
        ? reviveFsrsCard(updatedRecord.writingFsrsCard).due
        : null;
      return {
        updatedRecord,
        drillProgress: next.hanziDrill ?? drillProgress,
        promotedToKnown,
        nextInterval: writingDue ? formatIntervalShort(writingDue, now) : '—',
      };
    }

    const writingCard = prior?.writingFsrsCard;
    return {
      updatedRecord,
      drillProgress,
      promotedToKnown: false,
      nextInterval: writingCard ? formatIntervalShort(reviveFsrsCard(writingCard).due, now) : '—',
    };
  });
}

export async function saveShadowingClip(clip: ShadowingClipRecord): Promise<number> {
  return db.shadowingClips.add(clip);
}

export async function getShadowingClipsForLesson(lessonId: string): Promise<ShadowingClipRecord[]> {
  const rows = await db.shadowingClips.where('lessonId').equals(lessonId).toArray();
  return rows.sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return (b.id ?? 0) - (a.id ?? 0);
  });
}

export async function countShadowingClips(): Promise<number> {
  return db.shadowingClips.count();
}

export async function deleteShadowingClip(id: number): Promise<void> {
  await db.shadowingClips.delete(id);
}

export async function clearShadowingClips(): Promise<number> {
  const count = await db.shadowingClips.count();
  await db.shadowingClips.clear();
  return count;
}

export async function updateLatestClipFeedback(
  sentenceId: string,
  transcript: string,
  score: number
): Promise<void> {
  const clips = await db.shadowingClips.where('sentenceId').equals(sentenceId).toArray();
  if (clips.length === 0) return;
  clips.sort((a, b) => (b.id ?? 0) - (a.id ?? 0));
  const latest = clips[0];
  if (latest.id !== undefined) {
    await db.shadowingClips.update(latest.id, { transcript, score });
  }
}

export async function saveItemFlag(flag: ItemFlagRecord): Promise<number> {
  return db.itemFlags.add({
    ...flag,
    clientId: flag.clientId ?? makeClientId(),
  });
}

export async function listItemFlags(): Promise<ItemFlagRecord[]> {
  return db.itemFlags.orderBy('createdAt').reverse().toArray();
}

export async function deleteItemFlag(id: number): Promise<void> {
  await db.itemFlags.delete(id);
}

export async function updateZaojuEntry(
  id: number,
  patch: Partial<Omit<ZaojuEntry, 'id'>>
): Promise<void> {
  await db.zaojuEntries.update(id, {
    ...patch,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteZaojuEntry(id: number): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.zaojuEntries.update(id, {
    deletedAt: nowIso,
    updatedAt: nowIso,
    pinnedToFsrs: false,
  });
}

export async function restoreZaojuEntry(id: number): Promise<void> {
  await db.zaojuEntries.update(id, {
    deletedAt: undefined,
    updatedAt: new Date().toISOString(),
  });
}

export async function toggleZaojuPinToFsrs(
  id: number,
  pinned: boolean
): Promise<{ ok: boolean; pinned: boolean; lexemeId?: string; reason?: string }> {
  return db.transaction('rw', [db.zaojuEntries, db.studyRecords], async () => {
    const entry = await db.zaojuEntries.get(id);
    if (!entry) {
      return { ok: false, pinned: false, reason: 'Sentence entry not found.' };
    }
    const resolved = resolveLexemeId(entry.targetWord, entry.lexemeId);
    const now = new Date();
    const nowIso = now.toISOString();

    if (pinned) {
      if (!resolved || !LEXEME_MAP.has(resolved)) {
        return {
          ok: false,
          pinned: false,
          reason: 'No matching FSRS card found for this target.',
        };
      }

      // Ensure an FSRS study record exists without overwriting any existing mature card
      const existingRec = await db.studyRecords.get(resolved);
      if (!existingRec) {
        await db.studyRecords.put(createInitialRecord(resolved, now, 'recognize'));
      }

      const siblings = await db.zaojuEntries
        .filter((e) => {
          if (e.id === id || !e.pinnedToFsrs) return false;
          if (e.lexemeId === resolved) return true;
          return Boolean(entry.targetWord && e.targetWord === entry.targetWord);
        })
        .toArray();
      for (const sib of siblings) {
        if (sib.id !== undefined) {
          await db.zaojuEntries.update(sib.id, {
            pinnedToFsrs: false,
            updatedAt: nowIso,
          });
        }
      }

      await db.zaojuEntries.update(id, {
        pinnedToFsrs: true,
        lexemeId: resolved,
        updatedAt: nowIso,
      });
      return { ok: true, pinned: true, lexemeId: resolved };
    }

    await db.zaojuEntries.update(id, {
      pinnedToFsrs: false,
      ...(resolved ? { lexemeId: resolved } : {}),
      updatedAt: nowIso,
    });
    return { ok: true, pinned: false, ...(resolved ? { lexemeId: resolved } : {}) };
  });
}

export async function trackWordTap(
  lexemeId: string
): Promise<{ tapCount: number; autoAdded: boolean }> {
  const canonical = resolveLexemeId(lexemeId, lexemeId);
  if (!canonical || !LEXEME_MAP.has(canonical)) {
    return { tapCount: 0, autoAdded: false };
  }
  return db.transaction('rw', db.studyRecords, async () => {
    const existing = await db.studyRecords.get(canonical);
    if (existing) {
      const nextTap = (existing.tapCount ?? 0) + 1;
      await db.studyRecords.update(canonical, {
        tapCount: nextTap,
        updatedAt: new Date().toISOString(),
      });
      return { tapCount: nextTap, autoAdded: false };
    }
    const created = createInitialRecord(canonical, new Date(), 'recognize');
    created.tapCount = 1;
    await db.studyRecords.put(created);
    return { tapCount: 1, autoAdded: true };
  });
}

/**
 * Ensures a prereq character flagged as `needs-review` has a canonical FSRS recognition
 * record so it enters the review queue. Does not touch `prereqStatus`.
 */
export async function enrollPrereqReviewRecord(char: string): Promise<string | null> {
  const canonical = resolveCharacterLexemeId(char);
  if (!canonical) return null;
  const res = await enrollLexemeIfMissing(canonical, { requestReview: true });
  return res.enrolled ? canonical : null;
}

export async function setPrereqKnowledge(
  char: string,
  status: PrereqKnowledgeStatus
): Promise<{ createdLexemeId: string | null }> {
  return db.transaction('rw', [db.prereqStatus, db.studyRecords], async () => {
    const now = new Date();
    const nowIso = now.toISOString();
    await db.prereqStatus.put({ char, status, updatedAt: nowIso });

    let createdLexemeId: string | null = null;
    if (status === 'needs-review') {
      const canonical = resolveCharacterLexemeId(char);
      if (canonical && LEXEME_MAP.has(canonical)) {
        const existing = await db.studyRecords.get(canonical);
        if (!existing) {
          const created = createInitialRecord(canonical, now, 'recognize');
          created.requestedReviewAt = nowIso;
          await db.studyRecords.put(created);
          createdLexemeId = canonical;
        } else {
          await db.studyRecords.update(canonical, {
            requestedReviewAt: nowIso,
            updatedAt: nowIso,
          });
        }
      }
    }
    return { createdLexemeId };
  });
}

export interface BulkPrereqTransactionResult {
  affectedChars: string[];
  priorRecords: PrereqStatusRecord[];
  createdLexemeIds: string[];
  /** Timestamp written to every updated prereq row, used to detect later edits on undo. */
  appliedAt: string;
}

// Lets undo detect rows changed after the bulk write even when the caller only
// passes the original `priorRecords` array (keeps the legacy 3-argument API).
const bulkPrereqAppliedAtBySnapshot = new WeakMap<readonly PrereqStatusRecord[], string>();

/**
 * Applies a batch of prerequisite mastery updates and any needed FSRS enrollments in a
 * single IndexedDB transaction, capturing prior rows and newly created FSRS card IDs
 * so Undo is clean and sync-safe.
 */
export async function applyBulkPrereqUpdates(
  entries: ReadonlyArray<{ char: string; status: PrereqKnowledgeStatus }>
): Promise<BulkPrereqTransactionResult> {
  const deduped = new Map<string, PrereqKnowledgeStatus>();
  for (const e of entries) {
    if (e.char) deduped.set(e.char, e.status);
  }
  const affectedChars = Array.from(deduped.keys());
  if (affectedChars.length === 0) {
    return { affectedChars: [], priorRecords: [], createdLexemeIds: [], appliedAt: new Date().toISOString() };
  }

  return db.transaction('rw', [db.prereqStatus, db.studyRecords], async () => {
    const prior = (await db.prereqStatus.bulkGet(affectedChars)).filter(
      (r): r is PrereqStatusRecord => Boolean(r)
    );
    const now = new Date();
    const nowIso = now.toISOString();

    await db.prereqStatus.bulkPut(
      affectedChars.map((char) => ({
        char,
        status: deduped.get(char)!,
        updatedAt: nowIso,
      }))
    );

    const createdLexemeIds: string[] = [];
    for (const [char, status] of deduped.entries()) {
      if (status !== 'needs-review') continue;
      const canonical = resolveCharacterLexemeId(char);
      if (!canonical || !LEXEME_MAP.has(canonical)) continue;
      const existing = await db.studyRecords.get(canonical);
      if (!existing) {
        const created = createInitialRecord(canonical, now, 'recognize');
        created.requestedReviewAt = nowIso;
        await db.studyRecords.put(created);
        createdLexemeIds.push(canonical);
      }
    }

    bulkPrereqAppliedAtBySnapshot.set(prior, nowIso);
    return { affectedChars, priorRecords: prior, createdLexemeIds, appliedAt: nowIso };
  });
}

/**
 * Transactionally undoes a bulk prerequisite update. Writes fresh `updatedAt` timestamps
 * (including `status: 'unknown'` for previously unset rows) so cloud LWW sync cannot
 * resurrect undone changes, and deletes ONLY untouched newly enrolled FSRS cards.
 */
export async function undoBulkPrereqUpdates(
  affectedChars: readonly string[],
  priorRecords: readonly PrereqStatusRecord[],
  createdLexemeIds: readonly string[] = [],
  appliedAt?: string
): Promise<void> {
  const priorMap = new Map(priorRecords.map((r) => [r.char, r]));
  const nowIso = new Date().toISOString();
  const bulkAppliedAt = appliedAt ?? bulkPrereqAppliedAtBySnapshot.get(priorRecords) ?? null;

  await db.transaction('rw', [db.prereqStatus, db.studyRecords], async () => {
    const currentRows = await db.prereqStatus.bulkGet([...affectedChars]);
    const toPut: PrereqStatusRecord[] = [];
    affectedChars.forEach((char, idx) => {
      const current = currentRows[idx];
      // A later write (e.g. Hanzi Lab or a fresh diagnostic answer) wins over undo.
      if (bulkAppliedAt && current && current.updatedAt !== bulkAppliedAt) return;
      const prev = priorMap.get(char);
      toPut.push({
        char,
        status: prev ? prev.status : 'unknown',
        updatedAt: nowIso,
      });
    });
    if (toPut.length > 0) {
      await db.prereqStatus.bulkPut(toPut);
    }

    if (createdLexemeIds.length > 0) {
      const existingCards = await db.studyRecords.bulkGet([...createdLexemeIds]);
      const safeToDelete: string[] = [];
      for (const rec of existingCards) {
        if (!rec) continue;
        const untouched =
          (rec.fsrsCard?.reps ?? 0) === 0 &&
          !rec.lastReviewedAt &&
          !rec.writingFsrsCard &&
          !rec.lastWrittenAt &&
          !rec.hanziDrill;
        if (untouched) {
          safeToDelete.push(rec.lexemeId);
        }
      }
      if (safeToDelete.length > 0) {
        await db.studyRecords.bulkDelete(safeToDelete);
      }
    }
  });
}

export interface BackupPayload {
  schemaVersion: number;
  exportedAt: string;
  studyRecords: StudyRecord[];
  prereqStatus: PrereqStatusRecord[];
  reviewLogs: ReviewLogEntry[];
  zaojuEntries: ZaojuEntry[];
  /** Optional for forward/backward compatibility with older backup files. */
  quizAttempts?: QuizAttemptRecord[];
  /** Item review flags (schema v2+). */
  itemFlags?: ItemFlagRecord[];
  settings: AppSettings;
}

export async function exportBackupJson(): Promise<string> {
  const [studyRecords, prereqStatus, reviewLogs, zaojuEntries, quizAttempts, itemFlags, settings] =
    await Promise.all([
      db.studyRecords.toArray(),
      db.prereqStatus.toArray(),
      db.reviewLogs.toArray(),
      db.zaojuEntries.toArray(),
      db.quizAttempts.toArray(),
      db.itemFlags.toArray(),
      loadSettings(),
    ]);

  const payload: BackupPayload = {
    schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    studyRecords,
    prereqStatus,
    reviewLogs,
    zaojuEntries,
    quizAttempts,
    itemFlags,
    settings: sanitizeSettingsForBackup(
      settings as unknown as Record<string, unknown>
    ) as unknown as AppSettings,
  };
  return JSON.stringify(payload, null, 2);
}

/** Validates a backup JSON string and returns its summary without writing to IndexedDB. */
export function previewBackupImport(rawText: string): BackupSummary {
  return parseAndValidateBackupJson(rawText).summary;
}

export async function importBackupJson(
  rawText: string,
  opts?: { skipPreRestoreSnapshot?: boolean }
): Promise<{ restoredRecords: number; summary: BackupSummary }> {
  // Strict validation runs BEFORE any write transaction or destructive clear!
  const { payload: parsed, summary } = parseAndValidateBackupJson(rawText);

  if (!opts?.skipPreRestoreSnapshot) {
    await capturePreRestoreSnapshot();
  }

  const studyRecords = parsed.studyRecords as StudyRecord[];
  const currentSettings = await loadSettings();
  const mergedSettings = parsed.settings
    ? sanitizeNumericSettings(
        mergeImportedSettings(
          currentSettings as unknown as Record<string, unknown>,
          parsed.settings
        )
      )
    : null;
  const revivedRecords: StudyRecord[] = reconcileHanziDrillFromLogs(
    studyRecords.map(reviveImportedStudyRecord),
    (parsed.reviewLogs ?? []) as ReviewLogEntry[]
  );

  await db.transaction(
    'rw',
    [
      db.studyRecords,
      db.prereqStatus,
      db.reviewLogs,
      db.zaojuEntries,
      db.quizAttempts,
      db.itemFlags,
      db.settings,
    ],
    async () => {
      await db.studyRecords.clear();
      await db.prereqStatus.clear();
      await db.reviewLogs.clear();
      await db.zaojuEntries.clear();
      await db.quizAttempts.clear();
      await db.itemFlags.clear();

      if (revivedRecords.length > 0) await db.studyRecords.bulkPut(revivedRecords);
      if (parsed.prereqStatus.length) {
        await db.prereqStatus.bulkPut(parsed.prereqStatus as PrereqStatusRecord[]);
      }
      if (parsed.reviewLogs.length) {
        await db.reviewLogs.bulkPut(
          (parsed.reviewLogs as ReviewLogEntry[]).map((row) => {
            const copy = { ...row, clientId: row.clientId ?? makeClientId() };
            delete copy.id;
            return copy;
          })
        );
      }
      if (parsed.zaojuEntries.length) {
        await db.zaojuEntries.bulkPut(
          (parsed.zaojuEntries as ZaojuEntry[]).map((row) => {
            const copy = { ...row, clientId: row.clientId ?? makeClientId() };
            delete copy.id;
            return copy;
          })
        );
      }
      if (parsed.quizAttempts.length) {
        await db.quizAttempts.bulkPut(
          (parsed.quizAttempts as QuizAttemptRecord[]).map((row) => {
            const copy = { ...row, clientId: row.clientId ?? makeClientId() };
            delete copy.id;
            return copy;
          })
        );
      }
      if (parsed.itemFlags.length) {
        await db.itemFlags.bulkPut(
          (parsed.itemFlags as ItemFlagRecord[]).map((row) => {
            const copy = { ...row, clientId: row.clientId ?? makeClientId() };
            delete copy.id;
            return copy;
          })
        );
      }
      await db.settings.put({ key: LEARNER_DATA_REVISION_KEY, value: makeClientId() });
      if (mergedSettings) {
        await db.settings.bulkPut([
          { key: 'app', value: { ...DEFAULT_SETTINGS, ...mergedSettings } },
          { key: 'settingsUpdatedAt', value: new Date().toISOString() },
        ]);
      }
    }
  );

  await migrateOrphanLexemeRecords();
  return { restoredRecords: revivedRecords.length, summary };
}

export async function getSyncSnapshot(): Promise<SyncSnapshot> {
  const [
    studyRecords,
    prereqStatus,
    reviewLogs,
    zaojuEntries,
    quizAttempts,
    itemFlags,
    settings,
    settingsUpdatedAt,
  ] = await Promise.all([
    db.studyRecords.toArray(),
    db.prereqStatus.toArray(),
    db.reviewLogs.toArray(),
    db.zaojuEntries.toArray(),
    db.quizAttempts.toArray(),
    db.itemFlags.toArray(),
    loadSettings(),
    loadSettingsUpdatedAt(),
  ]);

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

/**
 * Applies a remote/merged sync snapshot incrementally inside a single transaction:
 * 1) Re-reads live local tables inside the transaction and merges them with `incoming`
 *    so concurrent local mutations made during network I/O are never lost.
 * 2) Preserves existing local numeric primary keys for matching `clientId` rows instead
 *    of blindly clearing tables and regenerating IDs.
 * 3) Aborts without writing if `opts.isCurrentSession()` returns false (e.g. user signed out).
 */
export async function applyMergedSyncSnapshot(
  incoming: SyncSnapshot,
  opts?: { isCurrentSession?: () => boolean }
): Promise<SyncSnapshot | null> {
  if (opts?.isCurrentSession && !opts.isCurrentSession()) {
    return null;
  }

  let finalMerged: SyncSnapshot | null = null;

  await db.transaction(
    'rw',
    [
      db.studyRecords,
      db.prereqStatus,
      db.reviewLogs,
      db.zaojuEntries,
      db.quizAttempts,
      db.itemFlags,
      db.settings,
    ],
    async () => {
      if (opts?.isCurrentSession && !opts.isCurrentSession()) {
        return;
      }

      const [
        liveStudy,
        livePrereq,
        liveLogs,
        liveZaoju,
        liveQuiz,
        liveFlags,
        appRow,
        updatedRow,
      ] = await Promise.all([
        db.studyRecords.toArray(),
        db.prereqStatus.toArray(),
        db.reviewLogs.toArray(),
        db.zaojuEntries.toArray(),
        db.quizAttempts.toArray(),
        db.itemFlags.toArray(),
        db.settings.get('app'),
        db.settings.get('settingsUpdatedAt'),
      ]);

      if (opts?.isCurrentSession && !opts.isCurrentSession()) {
        finalMerged = null;
        return;
      }

      const liveSettings: AppSettings =
        appRow && typeof appRow.value === 'object' && appRow.value !== null
          ? ({ ...DEFAULT_SETTINGS, ...(appRow.value as Partial<AppSettings>) } as AppSettings)
          : { ...DEFAULT_SETTINGS };
      const liveSettingsUpdatedAt =
        typeof updatedRow?.value === 'string' && updatedRow.value
          ? updatedRow.value
          : new Date(0).toISOString();

      const liveSnapshot: SyncSnapshot = {
        studyRecords: liveStudy,
        prereqStatus: livePrereq,
        reviewLogs: liveLogs,
        zaojuEntries: liveZaoju,
        quizAttempts: liveQuiz,
        itemFlags: liveFlags,
        settings: liveSettings,
        settingsUpdatedAt: liveSettingsUpdatedAt,
      };

      const merged = mergeSyncSnapshots(liveSnapshot, incoming);
      finalMerged = merged;

      const revivedRecords: StudyRecord[] = merged.studyRecords.map((r) => ({
        ...r,
        fsrsCard: reviveFsrsCard(r.fsrsCard),
        ...(r.writingFsrsCard ? { writingFsrsCard: reviveFsrsCard(r.writingFsrsCard) } : {}),
      }));

      if (revivedRecords.length > 0) {
        await db.studyRecords.bulkPut(revivedRecords);
      }
      if (merged.prereqStatus.length > 0) {
        await db.prereqStatus.bulkPut(merged.prereqStatus);
      }

      const logPlan = reconcileIncrementalRowsByClientId(
        liveLogs,
        merged.reviewLogs,
        (r) => `${r.timestamp}|${r.lexemeId}|${r.strand}|${r.rating}`
      );
      if (logPlan.toDeleteIds.length > 0) await db.reviewLogs.bulkDelete(logPlan.toDeleteIds);
      if (logPlan.toPut.length > 0) await db.reviewLogs.bulkPut(logPlan.toPut);

      const zaojuPlan = reconcileIncrementalRowsByClientId(
        liveZaoju,
        merged.zaojuEntries,
        (z) => `${z.createdAt}|${z.lessonId}|${z.targetWord}`
      );
      if (zaojuPlan.toDeleteIds.length > 0) await db.zaojuEntries.bulkDelete(zaojuPlan.toDeleteIds);
      if (zaojuPlan.toPut.length > 0) await db.zaojuEntries.bulkPut(zaojuPlan.toPut);

      const quizPlan = reconcileIncrementalRowsByClientId(
        liveQuiz,
        merged.quizAttempts,
        (q) => `${q.takenAt}|${q.quizId}|${q.scorePct}|${q.variant ?? 0}`
      );
      if (quizPlan.toDeleteIds.length > 0) await db.quizAttempts.bulkDelete(quizPlan.toDeleteIds);
      if (quizPlan.toPut.length > 0) await db.quizAttempts.bulkPut(quizPlan.toPut);

      const flagPlan = reconcileIncrementalRowsByClientId(
        liveFlags,
        merged.itemFlags,
        (f) => `${f.createdAt}|${f.quizId}|${f.questionId}`
      );
      if (flagPlan.toDeleteIds.length > 0) await db.itemFlags.bulkDelete(flagPlan.toDeleteIds);
      if (flagPlan.toPut.length > 0) await db.itemFlags.bulkPut(flagPlan.toPut);

      await db.settings.bulkPut([
        { key: 'app', value: merged.settings },
        { key: 'settingsUpdatedAt', value: merged.settingsUpdatedAt },
      ]);
    }
  );

  return finalMerged;
}
