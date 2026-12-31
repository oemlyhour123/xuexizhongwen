import {
  createClient,
  type Session,
  type SupabaseClient,
  type UserIdentity,
} from '@supabase/supabase-js';
import {
  applyMergedSyncSnapshot,
  getSyncSnapshot,
  type AppSettings,
  type CloudAccountSnapshotInput,
  type ItemFlagRecord,
  type PrereqStatusRecord,
  type ZaojuEntry,
} from './db.ts';
import {
  formatFriendlyAuthError,
  normalizeAccountProfile,
  parseAuthCallbackLocation,
  saveAuthReturnPath,
  stripAuthCallbackParams,
  type AccountProfile,
  type AuthCallbackStatus,
} from './accountProfile.ts';
import {
  sanitizeNumericSettings,
  sanitizeSettingsForBackup,
} from './backupFormat.ts';
import { isValidHanziDrillProgress } from './backupValidation.ts';
import type { ReviewLogEntry, StudyRecord } from './fsrs.ts';
import type { QuizAttemptRecord } from './quizEngine.ts';
import { mergeSyncSnapshots, type SyncSnapshot } from './syncMerge.ts';

function stripLocalId<T extends { id?: number }>(row: T): Omit<T, 'id'> {
  const copy = { ...row };
  delete copy.id;
  return copy;
}

const PAGE_SIZE = 1000;
const UPSERT_CHUNK_SIZE = 500;

const VALID_SKILL_STAGES = new Set(['recognize', 'listen-tone', 'cloze', 'produce']);
const VALID_PREREQ_STATUSES = new Set(['unknown', 'known', 'needs-review']);
const VALID_STRANDS = new Set(['input', 'language', 'output', 'fluency']);

let cachedClient: SupabaseClient | null = null;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidDateLike(value: unknown): boolean {
  if (value instanceof Date) return Number.isFinite(value.getTime());
  if (typeof value === 'string' && value.trim().length > 0) {
    return Number.isFinite(Date.parse(value));
  }
  return false;
}

function validateFsrsCard(card: unknown, label: string): void {
  if (!isPlainObject(card)) {
    throw new Error(`Invalid cloud data: ${label} must be an object.`);
  }
  if (!isValidDateLike(card.due)) {
    throw new Error(`Invalid cloud data: ${label}.due must be a valid date.`);
  }
  if (!isFiniteNumber(card.stability) || card.stability < 0) {
    throw new Error(`Invalid cloud data: ${label}.stability must be a non-negative number.`);
  }
  if (!isFiniteNumber(card.difficulty) || card.difficulty < 0) {
    throw new Error(`Invalid cloud data: ${label}.difficulty must be a non-negative number.`);
  }
  if (!isFiniteNumber(card.reps) || card.reps < 0) {
    throw new Error(`Invalid cloud data: ${label}.reps must be a non-negative number.`);
  }
  if (!isFiniteNumber(card.lapses) || card.lapses < 0) {
    throw new Error(`Invalid cloud data: ${label}.lapses must be a non-negative number.`);
  }
  if (!isFiniteNumber(card.state) || ![0, 1, 2, 3].includes(card.state)) {
    throw new Error(`Invalid cloud data: ${label}.state must be 0, 1, 2, or 3.`);
  }
  if (card.last_review !== undefined && card.last_review !== null && !isValidDateLike(card.last_review)) {
    throw new Error(`Invalid cloud data: ${label}.last_review must be a valid date when present.`);
  }
}

export interface RemoteSyncTablesInput {
  studyRows: unknown[];
  prereqRows: unknown[];
  reviewLogRows: unknown[];
  zaojuRows: unknown[];
  quizRows: unknown[];
  flagRows: unknown[];
  settingsRow?: { payload?: unknown; updated_at?: unknown } | null;
}

/**
 * Validates pulled remote rows from all 7 Supabase sync tables at runtime and
 * produces a clean, typed snapshot safe for replaceLocalAccountSnapshotFromCloud
 * or mergeSyncSnapshots. Throws a descriptive Error if required structures are corrupt.
 */
export function validateRemoteSyncSnapshot(
  raw: RemoteSyncTablesInput
): CloudAccountSnapshotInput {
  const studyRecords: StudyRecord[] = raw.studyRows.map((entry, i) => {
    if (!isPlainObject(entry) || !isPlainObject(entry.payload)) {
      throw new Error(`Invalid cloud data: study_records[${i}].payload must be an object.`);
    }
    const rec = entry.payload;
    if (!isNonEmptyString(rec.lexemeId)) {
      throw new Error(`Invalid cloud data: study_records[${i}].lexemeId must be a non-empty string.`);
    }
    validateFsrsCard(rec.fsrsCard, `study_records[${i}].fsrsCard`);
    if (rec.writingFsrsCard !== undefined && rec.writingFsrsCard !== null) {
      validateFsrsCard(rec.writingFsrsCard, `study_records[${i}].writingFsrsCard`);
    }
    // The JSON payload carries both drill completion and the independent Known promotion stamp.
    if (rec.hanziDrill !== undefined && !isValidHanziDrillProgress(rec.hanziDrill)) {
      throw new Error(`Invalid cloud data: study_records[${i}].hanziDrill is invalid.`);
    }
    if (typeof rec.skillStage !== 'string' || !VALID_SKILL_STAGES.has(rec.skillStage)) {
      throw new Error(`Invalid cloud data: study_records[${i}].skillStage is invalid.`);
    }
    if (rec.lapses !== undefined && (!isFiniteNumber(rec.lapses) || rec.lapses < 0)) {
      throw new Error(`Invalid cloud data: study_records[${i}].lapses must be a non-negative number.`);
    }
    if (rec.tapCount !== undefined && (!isFiniteNumber(rec.tapCount) || rec.tapCount < 0)) {
      throw new Error(`Invalid cloud data: study_records[${i}].tapCount must be a non-negative number.`);
    }
    return {
      ...rec,
      lexemeId: rec.lexemeId.trim(),
    } as unknown as StudyRecord;
  });

  const prereqStatus: PrereqStatusRecord[] = raw.prereqRows.map((entry, i) => {
    if (!isPlainObject(entry)) {
      throw new Error(`Invalid cloud data: prereq_status[${i}] must be an object.`);
    }
    if (!isNonEmptyString(entry.char)) {
      throw new Error(`Invalid cloud data: prereq_status[${i}].char must be a non-empty string.`);
    }
    if (typeof entry.status !== 'string' || !VALID_PREREQ_STATUSES.has(entry.status)) {
      throw new Error(`Invalid cloud data: prereq_status[${i}].status is invalid.`);
    }
    if (!isValidDateLike(entry.updated_at)) {
      throw new Error(`Invalid cloud data: prereq_status[${i}].updated_at must be a valid timestamp.`);
    }
    return {
      char: entry.char.trim(),
      status: entry.status as PrereqStatusRecord['status'],
      updatedAt: String(entry.updated_at),
    };
  });

  const reviewLogs: ReviewLogEntry[] = raw.reviewLogRows.map((entry, i) => {
    if (!isPlainObject(entry) || !isPlainObject(entry.payload)) {
      throw new Error(`Invalid cloud data: review_logs[${i}].payload must be an object.`);
    }
    if (!isNonEmptyString(entry.client_id)) {
      throw new Error(`Invalid cloud data: review_logs[${i}].client_id must be a non-empty string.`);
    }
    const row = entry.payload;
    if (!isNonEmptyString(row.lexemeId)) {
      throw new Error(`Invalid cloud data: review_logs[${i}].lexemeId must be a non-empty string.`);
    }
    if (!isFiniteNumber(row.rating)) {
      throw new Error(`Invalid cloud data: review_logs[${i}].rating must be a number.`);
    }
    if (typeof row.strand !== 'string' || !VALID_STRANDS.has(row.strand)) {
      throw new Error(`Invalid cloud data: review_logs[${i}].strand is invalid.`);
    }
    if (!isFiniteNumber(row.durationSec) || row.durationSec < 0) {
      throw new Error(`Invalid cloud data: review_logs[${i}].durationSec must be a non-negative number.`);
    }
    if (!isValidDateLike(row.timestamp)) {
      throw new Error(`Invalid cloud data: review_logs[${i}].timestamp must be a valid timestamp.`);
    }
    return {
      ...row,
      clientId: entry.client_id.trim(),
      lexemeId: row.lexemeId.trim(),
    } as unknown as ReviewLogEntry;
  });

  const zaojuEntries: ZaojuEntry[] = raw.zaojuRows.map((entry, i) => {
    if (!isPlainObject(entry) || !isPlainObject(entry.payload)) {
      throw new Error(`Invalid cloud data: zaoju_entries[${i}].payload must be an object.`);
    }
    if (!isNonEmptyString(entry.client_id)) {
      throw new Error(`Invalid cloud data: zaoju_entries[${i}].client_id must be a non-empty string.`);
    }
    const row = entry.payload;
    if (!isNonEmptyString(row.lessonId)) {
      throw new Error(`Invalid cloud data: zaoju_entries[${i}].lessonId must be a non-empty string.`);
    }
    if (typeof row.targetWord !== 'string') {
      throw new Error(`Invalid cloud data: zaoju_entries[${i}].targetWord must be a string.`);
    }
    if (typeof row.input !== 'string') {
      throw new Error(`Invalid cloud data: zaoju_entries[${i}].input must be a string.`);
    }
    if (!isValidDateLike(row.createdAt)) {
      throw new Error(`Invalid cloud data: zaoju_entries[${i}].createdAt must be a valid timestamp.`);
    }
    return {
      ...row,
      clientId: entry.client_id.trim(),
      lessonId: row.lessonId.trim(),
      lintIssues: Array.isArray(row.lintIssues) ? row.lintIssues : [],
    } as unknown as ZaojuEntry;
  });

  const quizAttempts: QuizAttemptRecord[] = raw.quizRows.map((entry, i) => {
    if (!isPlainObject(entry) || !isPlainObject(entry.payload)) {
      throw new Error(`Invalid cloud data: quiz_attempts[${i}].payload must be an object.`);
    }
    if (!isNonEmptyString(entry.client_id)) {
      throw new Error(`Invalid cloud data: quiz_attempts[${i}].client_id must be a non-empty string.`);
    }
    const row = entry.payload;
    if (!isNonEmptyString(row.quizId)) {
      throw new Error(`Invalid cloud data: quiz_attempts[${i}].quizId must be a non-empty string.`);
    }
    if (!isFiniteNumber(row.scorePct)) {
      throw new Error(`Invalid cloud data: quiz_attempts[${i}].scorePct must be a number.`);
    }
    if (!isValidDateLike(row.takenAt)) {
      throw new Error(`Invalid cloud data: quiz_attempts[${i}].takenAt must be a valid timestamp.`);
    }
    return {
      ...row,
      clientId: entry.client_id.trim(),
      quizId: row.quizId.trim(),
    } as unknown as QuizAttemptRecord;
  });

  const itemFlags: ItemFlagRecord[] = raw.flagRows.map((entry, i) => {
    if (!isPlainObject(entry) || !isPlainObject(entry.payload)) {
      throw new Error(`Invalid cloud data: item_flags[${i}].payload must be an object.`);
    }
    if (!isNonEmptyString(entry.client_id)) {
      throw new Error(`Invalid cloud data: item_flags[${i}].client_id must be a non-empty string.`);
    }
    const row = entry.payload;
    if (!isNonEmptyString(row.quizId)) {
      throw new Error(`Invalid cloud data: item_flags[${i}].quizId must be a non-empty string.`);
    }
    if (!isNonEmptyString(row.questionId)) {
      throw new Error(`Invalid cloud data: item_flags[${i}].questionId must be a non-empty string.`);
    }
    if (typeof row.prompt !== 'string') {
      throw new Error(`Invalid cloud data: item_flags[${i}].prompt must be a string.`);
    }
    if (!isValidDateLike(row.createdAt)) {
      throw new Error(`Invalid cloud data: item_flags[${i}].createdAt must be a valid timestamp.`);
    }
    return {
      ...row,
      clientId: entry.client_id.trim(),
      quizId: row.quizId.trim(),
      questionId: row.questionId.trim(),
    } as unknown as ItemFlagRecord;
  });

  let settings: Partial<AppSettings> | undefined;
  let settingsUpdatedAt: string | undefined;

  if (raw.settingsRow && raw.settingsRow.payload !== undefined && raw.settingsRow.payload !== null) {
    if (!isPlainObject(raw.settingsRow.payload)) {
      throw new Error('Invalid cloud data: user_settings.payload must be an object.');
    }
    settings = sanitizeNumericSettings(
      sanitizeSettingsForBackup(raw.settingsRow.payload)
    ) as Partial<AppSettings>;
    if (isValidDateLike(raw.settingsRow.updated_at)) {
      settingsUpdatedAt = String(raw.settingsRow.updated_at);
    }
  }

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

function readSupabaseEnv(): { url: string; anonKey: string } {
  const url = (import.meta.env?.VITE_SUPABASE_URL ?? '').trim();
  const anonKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY ?? '').trim();
  return { url, anonKey };
}

function resolveAuthCallbackUrl(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return `${window.location.origin}/auth/callback`;
}

function persistReturnPath(returnPath?: string, ownerScope?: string): void {
  if (typeof window === 'undefined') return;
  const candidate =
    typeof returnPath === 'string' && returnPath.trim()
      ? returnPath
      : `${window.location.pathname}${window.location.search}`;
  saveAuthReturnPath(candidate, ownerScope);
}

export function isSupabaseConfigured(): boolean {
  const { url, anonKey } = readSupabaseEnv();
  return Boolean(url && anonKey);
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    const { url, anonKey } = readSupabaseEnv();
    cachedClient = createClient(url, anonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

export async function getSupabaseSession(): Promise<Session | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session ?? null;
}

export function onSupabaseAuthChange(callback: (session: Session | null) => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};
  const {
    data: { subscription },
  } = client.auth.onAuthStateChange((_event, session) => {
    callback(session ?? null);
  });
  return () => subscription.unsubscribe();
}

export async function getSupabaseAccountProfile(): Promise<AccountProfile | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session?.user) return null;
  const user = sessionData.session.user;

  if (typeof client.auth.getUserIdentities !== 'function') {
    return normalizeAccountProfile({ ...user, identities: undefined });
  }

  try {
    const { data, error } = await client.auth.getUserIdentities();
    if (error || !Array.isArray(data?.identities)) {
      return normalizeAccountProfile({ ...user, identities: undefined });
    }
    return normalizeAccountProfile(user, data.identities);
  } catch {
    return normalizeAccountProfile({ ...user, identities: undefined });
  }
}

export interface AuthCallbackResolution {
  session: Session | null;
  profile: AccountProfile | null;
  error: string | null;
  status: AuthCallbackStatus;
  cleanUrl: string | null;
}

/**
 * Inspects the active session and current callback URL after Supabase's built-in
 * detectSessionInUrl handler runs (single PKCE code-exchange owner; never calls
 * exchangeCodeForSession manually).
 */
export async function getAuthCallbackErrorOrSession(): Promise<AuthCallbackResolution> {
  const hasWindow = typeof window !== 'undefined';
  const parsed = hasWindow
    ? parseAuthCallbackLocation(
        window.location.pathname,
        window.location.search,
        window.location.hash
      )
    : {
        status: 'none' as AuthCallbackStatus,
        isCallbackPath: false,
        hasCode: false,
        hasAccessTokenFragment: false,
        errorCode: null,
        errorDescription: null,
      };
  const cleanUrl = hasWindow
    ? stripAuthCallbackParams({
        pathname: window.location.pathname,
        search: window.location.search,
        hash: window.location.hash,
      })
    : null;

  const client = getSupabaseClient();
  if (!client) {
    return {
      session: null,
      profile: null,
      error:
        parsed.status === 'error'
          ? formatFriendlyAuthError(
              {
                code: parsed.errorCode,
                error_description: parsed.errorDescription,
              },
              'sign-in'
            )
          : null,
      status: parsed.status,
      cleanUrl,
    };
  }

  if (parsed.status === 'error') {
    const { data } = await client.auth.getSession();
    const session = data.session ?? null;
    const profile = session ? await getSupabaseAccountProfile() : null;
    return {
      session,
      profile,
      error: formatFriendlyAuthError(
        {
          code: parsed.errorCode,
          error_description: parsed.errorDescription,
        },
        'sign-in'
      ),
      status: parsed.status,
      cleanUrl,
    };
  }

  // Await initialize() explicitly because getSession() swallows initializePromise.error
  // in @supabase/auth-js v2.120.1. initialize() is idempotent and never double-exchanges PKCE.
  const initResult =
    typeof client.auth.initialize === 'function'
      ? await client.auth.initialize()
      : { error: null };
  if (initResult?.error) {
    const { data: existingData } = await client.auth.getSession();
    const existingSession = existingData.session ?? null;
    const existingProfile = existingSession ? await getSupabaseAccountProfile() : null;
    return {
      session: existingSession,
      profile: existingProfile,
      error: formatFriendlyAuthError(initResult.error, 'sign-in'),
      status: parsed.status,
      cleanUrl,
    };
  }

  const { data, error } = await client.auth.getSession();
  if (error) {
    return {
      session: null,
      profile: null,
      error: formatFriendlyAuthError(error, 'sign-in'),
      status: parsed.status,
      cleanUrl,
    };
  }

  const session = data.session ?? null;
  if (session) {
    const profile = await getSupabaseAccountProfile();
    return {
      session,
      profile,
      error: null,
      status: parsed.status,
      cleanUrl,
    };
  }

  if (parsed.status === 'pkce-code') {
    return {
      session: null,
      profile: null,
      error: formatFriendlyAuthError('code_verifier', 'sign-in'),
      status: parsed.status,
      cleanUrl,
    };
  }

  if (parsed.status === 'legacy-implicit') {
    return {
      session: null,
      profile: null,
      error: formatFriendlyAuthError('pkce', 'sign-in'),
      status: parsed.status,
      cleanUrl,
    };
  }

  return {
    session: null,
    profile: null,
    error: null,
    status: parsed.status,
    cleanUrl,
  };
}

export async function signInWithMagicLink(email: string, returnPath?: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase environment variables are not configured.');
  const trimmed = email.trim();
  if (!trimmed || !trimmed.includes('@')) {
    throw new Error('Enter a valid email address.');
  }
  persistReturnPath(returnPath, 'guest');
  const { error } = await client.auth.signInWithOtp({
    email: trimmed,
    options: {
      emailRedirectTo: resolveAuthCallbackUrl(),
    },
  });
  if (error) throw new Error(formatFriendlyAuthError(error, 'magic-link'));
}

export async function signInWithGoogle(returnPath?: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase environment variables are not configured.');
  persistReturnPath(returnPath, 'guest');
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: resolveAuthCallbackUrl(),
    },
  });
  if (error) throw new Error(formatFriendlyAuthError(error, 'sign-in'));
}

export async function linkGoogleAccount(returnPath?: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase environment variables are not configured.');
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session?.user) {
    throw new Error('Sign in before linking a Google account.');
  }
  persistReturnPath(returnPath, sessionData.session.user.id);
  const { error } = await client.auth.linkIdentity({
    provider: 'google',
    options: {
      redirectTo: resolveAuthCallbackUrl(),
    },
  });
  if (error) throw new Error(formatFriendlyAuthError(error, 'link'));
}

export async function unlinkGoogleAccount(): Promise<AccountProfile> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase environment variables are not configured.');
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session?.user) {
    throw new Error('Sign in before managing linked sign-in methods.');
  }
  const user = sessionData.session.user;

  if (typeof client.auth.getUserIdentities !== 'function') {
    throw new Error('Could not verify your linked sign-in methods right now. Please try again.');
  }

  const { data: identitiesData, error: identitiesError } = await client.auth.getUserIdentities();
  if (identitiesError || !Array.isArray(identitiesData?.identities)) {
    throw new Error('Could not verify your linked sign-in methods right now. Please try again.');
  }

  const identities: UserIdentity[] = identitiesData.identities;
  const profile = normalizeAccountProfile(user, identities);

  if (!profile.identitiesKnown || !profile.canUnlinkGoogle || !profile.googleIdentityId) {
    if (!profile.hasGoogle) {
      throw new Error('No Google account is linked to this profile.');
    }
    throw new Error(
      'Add another sign-in method before disconnecting Google so you cannot lock yourself out.'
    );
  }

  const googleIdentity = identities.find(
    (item) =>
      item.provider?.toLowerCase() === 'google' &&
      (item.id === profile.googleIdentityId || item.identity_id === profile.googleIdentityId)
  );
  if (!googleIdentity) {
    throw new Error('Could not locate your Google sign-in method to disconnect.');
  }

  const { error: unlinkError } = await client.auth.unlinkIdentity(googleIdentity);
  if (unlinkError) {
    throw new Error(formatFriendlyAuthError(unlinkError, 'unlink'));
  }

  try {
    const { data: refreshedData, error: refreshedError } = await client.auth.getUserIdentities();
    if (!refreshedError && Array.isArray(refreshedData?.identities)) {
      return normalizeAccountProfile(user, refreshedData.identities);
    }
  } catch {
    // Fall through to conservative profile without known identities
  }
  return normalizeAccountProfile({ ...user, identities: undefined });
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw new Error(formatFriendlyAuthError(error, 'sign-out'));
}

export interface SyncResult {
  syncedAt: string;
  studyRecords: number;
  reviewLogs: number;
  quizAttempts: number;
}

/**
 * Deterministic paginated fetch stepping by actual returned page length until 0 rows,
 * so tables never suffer silent PostgREST truncation when max_rows < PAGE_SIZE.
 */
async function fetchAllPaginated<T>(
  client: SupabaseClient,
  table: string,
  columns: string,
  userId: string,
  orderCol: string,
  tieBreakerCol?: string,
  checkSession?: () => void
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;

  while (true) {
    checkSession?.();
    let query = client
      .from(table)
      .select(columns)
      .eq('user_id', userId)
      .order(orderCol, { ascending: true });
    if (tieBreakerCol && tieBreakerCol !== orderCol) {
      query = query.order(tieBreakerCol, { ascending: true });
    }
    const { data, error } = await query.range(offset, offset + PAGE_SIZE - 1);
    if (error) {
      throw new Error(`Supabase pull failed (${table}): ${error.message}`);
    }
    checkSession?.();
    const page = Array.isArray(data) ? (data as T[]) : [];
    if (page.length === 0) break;
    all.push(...page);
    offset += page.length;
  }

  return all;
}

async function upsertInChunks(
  client: SupabaseClient,
  table: string,
  rows: Record<string, unknown>[],
  options: { onConflict: string; ignoreDuplicates?: boolean },
  checkSession?: () => void
): Promise<void> {
  for (let i = 0; i < rows.length; i += UPSERT_CHUNK_SIZE) {
    checkSession?.();
    const chunk = rows.slice(i, i + UPSERT_CHUNK_SIZE);
    const { error } = await client.from(table).upsert(chunk, options);
    if (error) {
      throw new Error(`Supabase push failed (${table}): ${error.message}`);
    }
  }
}

/**
 * Pulls and runtime-validates all 7 remote sync tables for the given user without
 * mutating local IndexedDB. Safe to use before atomic account replacement.
 */
export async function pullCloudSnapshotForUser(
  userId: string,
  opts?: { isCurrentSession?: () => boolean }
): Promise<CloudAccountSnapshotInput> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const checkSession = () => {
    if (opts?.isCurrentSession && !opts.isCurrentSession()) {
      throw new Error('Sync cancelled because the session changed.');
    }
  };

  checkSession();

  const [srRows, preRows, logRows, zRows, qaRows, flagRows, setRes] = await Promise.all([
    fetchAllPaginated<unknown>(
      client,
      'study_records',
      'payload',
      userId,
      'lexeme_id',
      undefined,
      checkSession
    ),
    fetchAllPaginated<unknown>(
      client,
      'prereq_status',
      'char, status, updated_at',
      userId,
      'char',
      undefined,
      checkSession
    ),
    fetchAllPaginated<unknown>(
      client,
      'review_logs',
      'client_id, payload',
      userId,
      'created_at',
      'client_id',
      checkSession
    ),
    fetchAllPaginated<unknown>(
      client,
      'zaoju_entries',
      'client_id, payload',
      userId,
      'created_at',
      'client_id',
      checkSession
    ),
    fetchAllPaginated<unknown>(
      client,
      'quiz_attempts',
      'client_id, payload',
      userId,
      'created_at',
      'client_id',
      checkSession
    ),
    fetchAllPaginated<unknown>(
      client,
      'item_flags',
      'client_id, payload',
      userId,
      'created_at',
      'client_id',
      checkSession
    ),
    client.from('user_settings').select('payload, updated_at').eq('user_id', userId).maybeSingle(),
  ]);

  if (setRes.error) {
    throw new Error(`Supabase pull failed (user_settings): ${setRes.error.message}`);
  }

  checkSession();

  return validateRemoteSyncSnapshot({
    studyRows: srRows,
    prereqRows: preRows,
    reviewLogRows: logRows,
    zaojuRows: zRows,
    quizRows: qaRows,
    flagRows,
    settingsRow: setRes.data,
  });
}

export async function syncWithSupabase(
  userId: string,
  opts?: {
    isCurrentSession?: () => boolean;
    onLocalMerged?: (merged: SyncSnapshot) => Promise<void> | void;
  }
): Promise<SyncResult> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const checkSession = () => {
    if (opts?.isCurrentSession && !opts.isCurrentSession()) {
      throw new Error('Sync cancelled because the session changed.');
    }
  };

  const remote = await pullCloudSnapshotForUser(userId, {
    isCurrentSession: opts?.isCurrentSession,
  });

  checkSession();

  // Merge remote with live local snapshot inside a single transaction (preserving IDs & concurrent edits)
  const preMergeLocal = await getSyncSnapshot();
  const initialMerged = mergeSyncSnapshots(preMergeLocal, remote as Partial<SyncSnapshot>);
  const applied = await applyMergedSyncSnapshot(initialMerged, {
    isCurrentSession: opts?.isCurrentSession,
  });
  if (!applied) {
    throw new Error('Sync cancelled because the session changed.');
  }

  checkSession();

  await opts?.onLocalMerged?.(applied);

  checkSession();

  const studyRows = applied.studyRecords.map((rec) => ({
    user_id: userId,
    lexeme_id: rec.lexemeId,
    payload: rec,
    updated_at: rec.updatedAt ?? rec.lastReviewedAt ?? new Date().toISOString(),
  }));

  const prereqRows = applied.prereqStatus.map((p) => ({
    user_id: userId,
    char: p.char,
    status: p.status,
    updated_at: p.updatedAt,
  }));

  const reviewLogRows = applied.reviewLogs.map((l) => {
    const cid = l.clientId || `${l.timestamp}|${l.lexemeId}|${l.strand}|${l.rating}`;
    return {
      user_id: userId,
      client_id: cid,
      payload: { ...stripLocalId(l), clientId: cid },
      created_at: l.timestamp,
    };
  });

  const zaojuRows = applied.zaojuEntries.map((z) => {
    const cid = z.clientId || `${z.createdAt}|${z.lessonId}|${z.targetWord}`;
    return {
      user_id: userId,
      client_id: cid,
      payload: { ...stripLocalId(z), clientId: cid },
      created_at: z.createdAt,
      updated_at: z.updatedAt ?? z.createdAt,
    };
  });

  const quizRows = applied.quizAttempts.map((q) => {
    const cid = q.clientId || `${q.takenAt}|${q.quizId}|${q.scorePct}|${q.variant ?? 0}`;
    return {
      user_id: userId,
      client_id: cid,
      payload: { ...stripLocalId(q), clientId: cid },
      created_at: q.takenAt,
    };
  });

  const flagRowsOut = applied.itemFlags.map((f) => {
    const cid = f.clientId || `${f.createdAt}|${f.quizId}|${f.questionId}`;
    return {
      user_id: userId,
      client_id: cid,
      payload: { ...stripLocalId(f), clientId: cid },
      created_at: f.createdAt,
    };
  });

  const safeSettings = sanitizeSettingsForBackup(
    applied.settings as unknown as Record<string, unknown>
  );

  checkSession();

  const settingsRes = await client.from('user_settings').upsert(
    {
      user_id: userId,
      payload: safeSettings,
      updated_at: applied.settingsUpdatedAt,
    },
    { onConflict: 'user_id' }
  );
  if (settingsRes.error) {
    throw new Error(`Supabase push failed (user_settings): ${settingsRes.error.message}`);
  }

  await Promise.all([
    studyRows.length > 0
      ? upsertInChunks(
          client,
          'study_records',
          studyRows,
          { onConflict: 'user_id,lexeme_id' },
          checkSession
        )
      : Promise.resolve(),
    prereqRows.length > 0
      ? upsertInChunks(
          client,
          'prereq_status',
          prereqRows,
          { onConflict: 'user_id,char' },
          checkSession
        )
      : Promise.resolve(),
    reviewLogRows.length > 0
      ? upsertInChunks(
          client,
          'review_logs',
          reviewLogRows,
          {
            onConflict: 'user_id,client_id',
            ignoreDuplicates: true,
          },
          checkSession
        )
      : Promise.resolve(),
    zaojuRows.length > 0
      ? upsertInChunks(
          client,
          'zaoju_entries',
          zaojuRows,
          {
            onConflict: 'user_id,client_id',
            ignoreDuplicates: false,
          },
          checkSession
        )
      : Promise.resolve(),
    quizRows.length > 0
      ? upsertInChunks(
          client,
          'quiz_attempts',
          quizRows,
          {
            onConflict: 'user_id,client_id',
            ignoreDuplicates: true,
          },
          checkSession
        )
      : Promise.resolve(),
    flagRowsOut.length > 0
      ? upsertInChunks(
          client,
          'item_flags',
          flagRowsOut,
          {
            onConflict: 'user_id,client_id',
            ignoreDuplicates: true,
          },
          checkSession
        )
      : Promise.resolve(),
  ]);

  return {
    syncedAt: new Date().toISOString(),
    studyRecords: applied.studyRecords.length,
    reviewLogs: applied.reviewLogs.length,
    quizAttempts: applied.quizAttempts.length,
  };
}
