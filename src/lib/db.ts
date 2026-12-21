import Dexie, { type Table } from 'dexie';
import { ALL_LESSONS, BOOK5_UNITS, getHanziLexemeId, resolveLexemeId } from '../data/curriculum.ts';
import {
  aggregateQuizOutcomes,
  createInitialRecord,
  formatIntervalShort,
  gradeRecord,
  gradeWritingRecord,
  reviveFsrsCard,
  Rating,
  type Grade,
  type LearningStrand,
  type QuizOutcome,
  type ReviewLogEntry,
  type StudyRecord,
} from './fsrs.ts';
import { gradeStrokePerformance } from './strokeGrading.ts';
import {
  CURRENT_BACKUP_SCHEMA_VERSION,
  mergeImportedSettings,
  migrateBackupPayload,
  sanitizeSettingsForBackup,
} from './backupFormat.ts';
import type { PinyinMode } from './pinyinTools.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';
import type { SyncSnapshot } from './syncMerge.ts';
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
  return { ...DEFAULT_SETTINGS, ...(row.value as Partial<AppSettings>) };
}

export async function saveSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const current = await loadSettings();
  const next = { ...current, ...partial };
  const nowIso = new Date().toISOString();
  await db.settings.bulkPut([
    { key: 'app', value: next },
    { key: 'settingsUpdatedAt', value: nowIso },
  ]);
  return next;
}

export async function ensureSeeded(): Promise<void> {
  const count = await db.studyRecords.count();
  if (count === 0) {
    await enrollLessonIntoFsrs('lesson-1');
  }
}

export async function enrollLessonIntoFsrs(lessonId: string): Promise<number> {
  const lesson = ALL_LESSONS.find((l) => l.id === lessonId);
  if (!lesson) return 0;

  const ids = Array.from(
    new Set([
      ...lesson.hanzi.map((h) => getHanziLexemeId(h)),
      ...lesson.vocab.map((v) => v.id),
    ])
  );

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

export async function saveQuizAttempt(attempt: QuizAttemptRecord): Promise<number> {
  return db.quizAttempts.add({
    ...attempt,
    clientId: attempt.clientId ?? makeClientId(),
  });
}

/** Writes Good/Again ratings from quiz question outcomes to linked FSRS cards. */
export async function applyQuizOutcomesToFsrs(
  outcomes: readonly QuizOutcome[],
  desiredRetention = 0.88
): Promise<{ updated: number; correct: number; missed: number }> {
  const plan = aggregateQuizOutcomes(outcomes);
  const now = new Date();
  let updated = 0;
  let correct = 0;
  let missed = 0;
  for (const { lexemeId, rating } of plan) {
    const existing = await db.studyRecords.get(lexemeId);
    const record = existing ?? createInitialRecord(lexemeId, now, 'recognize');
    const { updated: next } = gradeRecord(record, rating, now, desiredRetention);
    await db.studyRecords.put(next);
    updated += 1;
    if (rating === Rating.Good) correct += 1;
    else missed += 1;
  }
  return { updated, correct, missed };
}

/**
 * Records a completed stroke-writing attempt into the independent writing FSRS track.
 * Never mutates recognition-track `fsrsCard`, `lapses`, `lastReviewedAt`, or `skillStage`.
 */
export async function recordStrokePracticeResult(
  lexemeId: string,
  mistakes: number,
  charCount: number,
  hintsUsed: number,
  desiredRetention = 0.88
): Promise<{ updated: StudyRecord; rating: Grade; nextInterval: string }> {
  const now = new Date();
  const existing = await db.studyRecords.get(lexemeId);
  const record = existing ?? createInitialRecord(lexemeId, now, 'recognize');
  const suggested = gradeStrokePerformance(mistakes, charCount, hintsUsed).suggestedRating;
  const ratingMap: Record<1 | 2 | 3 | 4, Grade> = {
    1: Rating.Again,
    2: Rating.Hard,
    3: Rating.Good,
    4: Rating.Easy,
  };
  const rating = ratingMap[suggested];
  const { updated } = gradeWritingRecord(record, rating, now, desiredRetention);
  await db.studyRecords.put(updated);
  await logStudyActivity(lexemeId, 'language', 12, rating);
  return {
    updated,
    rating,
    nextInterval: formatIntervalShort(updated.writingFsrsCard!.due, now),
  };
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

export async function toggleZaojuPinToFsrs(id: number, pinned: boolean): Promise<void> {
  await db.transaction('rw', db.zaojuEntries, async () => {
    const entry = await db.zaojuEntries.get(id);
    if (!entry) return;
    const lexemeId = entry.lexemeId ?? resolveLexemeId(entry.targetWord);
    const nowIso = new Date().toISOString();

    if (pinned) {
      const siblings = await db.zaojuEntries
        .filter((e) => {
          if (e.id === id || !e.pinnedToFsrs) return false;
          if (lexemeId && e.lexemeId === lexemeId) return true;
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
    }

    await db.zaojuEntries.update(id, {
      pinnedToFsrs: pinned,
      ...(lexemeId ? { lexemeId } : {}),
      updatedAt: nowIso,
    });
  });
}

export async function trackWordTap(lexemeId: string): Promise<{ tapCount: number; autoAdded: boolean }> {
  const existing = await db.studyRecords.get(lexemeId);
  if (existing) {
    const nextTap = (existing.tapCount ?? 0) + 1;
    await db.studyRecords.update(lexemeId, {
      tapCount: nextTap,
      updatedAt: new Date().toISOString(),
    });
    return { tapCount: nextTap, autoAdded: false };
  }
  // Auto-enroll on tap so adaptive Pinyin & tap-tracking stay unified; start with tapCount=1
  const created = createInitialRecord(lexemeId, new Date(), 'recognize');
  created.tapCount = 1;
  await db.studyRecords.put(created);
  return { tapCount: 1, autoAdded: true };
}

/**
 * Ensures a prereq character flagged as `needs-review` has an FSRS recognition
 * record so it enters the review queue. Does not touch `prereqStatus`.
 */
export async function enrollPrereqReviewRecord(char: string): Promise<void> {
  const candidateId = (await db.studyRecords.get(`c-${char}`)) ? `c-${char}` : `p-${char}`;
  const existing = await db.studyRecords.get(candidateId);
  if (!existing) {
    await db.studyRecords.put(createInitialRecord(candidateId, new Date(), 'recognize'));
  }
}

export async function setPrereqKnowledge(char: string, status: PrereqKnowledgeStatus): Promise<void> {
  const nowIso = new Date().toISOString();
  await db.prereqStatus.put({ char, status, updatedAt: nowIso });

  if (status === 'needs-review') {
    await enrollPrereqReviewRecord(char);
  }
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
    settings: sanitizeSettingsForBackup(settings as unknown as Record<string, unknown>) as unknown as AppSettings,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importBackupJson(rawText: string): Promise<{ restoredRecords: number }> {
  let rawPayload: unknown;
  try {
    rawPayload = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid backup file: not valid JSON.');
  }
  const parsed = migrateBackupPayload(rawPayload);
  const studyRecords = parsed.studyRecords as StudyRecord[];
  const currentSettings = await loadSettings();
  const mergedSettings = parsed.settings
    ? mergeImportedSettings(
        currentSettings as unknown as Record<string, unknown>,
        parsed.settings
      )
    : null;
  const revivedRecords: StudyRecord[] = studyRecords.map((r) => ({
    ...r,
    fsrsCard: reviveFsrsCard(r.fsrsCard),
    ...(r.writingFsrsCard ? { writingFsrsCard: reviveFsrsCard(r.writingFsrsCard) } : {}),
  }));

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
      if (parsed.prereqStatus.length)
        await db.prereqStatus.bulkPut(parsed.prereqStatus as PrereqStatusRecord[]);
      if (parsed.reviewLogs.length) await db.reviewLogs.bulkPut(parsed.reviewLogs as ReviewLogEntry[]);
      if (parsed.zaojuEntries.length)
        await db.zaojuEntries.bulkPut(parsed.zaojuEntries as ZaojuEntry[]);
      if (parsed.quizAttempts.length)
        await db.quizAttempts.bulkPut(parsed.quizAttempts as QuizAttemptRecord[]);
      if (parsed.itemFlags.length)
        await db.itemFlags.bulkPut(parsed.itemFlags as ItemFlagRecord[]);
      if (mergedSettings) await saveSettings(mergedSettings as Partial<AppSettings>);
    }
  );

  return { restoredRecords: revivedRecords.length };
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

export async function applyMergedSyncSnapshot(merged: SyncSnapshot): Promise<void> {
  const revivedRecords: StudyRecord[] = merged.studyRecords.map((r) => ({
    ...r,
    fsrsCard: reviveFsrsCard(r.fsrsCard),
    ...(r.writingFsrsCard ? { writingFsrsCard: reviveFsrsCard(r.writingFsrsCard) } : {}),
  }));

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
      if (merged.prereqStatus.length > 0) await db.prereqStatus.bulkPut(merged.prereqStatus);
      if (merged.reviewLogs.length > 0) {
        await db.reviewLogs.bulkPut(
          merged.reviewLogs.map((l) => {
            const copy = { ...l };
            delete copy.id;
            return copy;
          })
        );
      }
      if (merged.zaojuEntries.length > 0) {
        await db.zaojuEntries.bulkPut(
          merged.zaojuEntries.map((z) => {
            const copy = { ...z };
            delete copy.id;
            return copy;
          })
        );
      }
      if (merged.quizAttempts.length > 0) {
        await db.quizAttempts.bulkPut(
          merged.quizAttempts.map((q) => {
            const copy = { ...q };
            delete copy.id;
            return copy;
          })
        );
      }
      if (merged.itemFlags.length > 0) {
        await db.itemFlags.bulkPut(
          merged.itemFlags.map((f) => {
            const copy = { ...f };
            delete copy.id;
            return copy;
          })
        );
      }
      await db.settings.bulkPut([
        { key: 'app', value: merged.settings },
        { key: 'settingsUpdatedAt', value: merged.settingsUpdatedAt },
      ]);
    }
  );
}
