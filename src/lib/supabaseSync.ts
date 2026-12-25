import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import {
  applyMergedSyncSnapshot,
  getSyncSnapshot,
  type AppSettings,
} from './db.ts';
import { mergeSyncSnapshots, type SyncSnapshot } from './syncMerge.ts';
import { sanitizeSettingsForBackup } from './backupFormat.ts';

function stripLocalId<T extends { id?: number }>(row: T): Omit<T, 'id'> {
  const copy = { ...row };
  delete copy.id;
  return copy;
}

const PAGE_SIZE = 1000;
const UPSERT_CHUNK_SIZE = 500;

let cachedClient: SupabaseClient | null = null;

function readSupabaseEnv(): { url: string; anonKey: string } {
  const url = (import.meta.env?.VITE_SUPABASE_URL ?? '').trim();
  const anonKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY ?? '').trim();
  return { url, anonKey };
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

export async function signInWithMagicLink(email: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase environment variables are not configured.');
  const trimmed = email.trim();
  if (!trimmed || !trimmed.includes('@')) {
    throw new Error('Enter a valid email address.');
  }
  const { error } = await client.auth.signInWithOtp({
    email: trimmed,
    options: {
      emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  });
  if (error) throw error;
}

export async function signInWithGoogle(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase environment variables are not configured.');
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  });
  if (error) throw error;
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}

export interface SyncResult {
  syncedAt: string;
  studyRecords: number;
  reviewLogs: number;
  quizAttempts: number;
}

/**
 * Deterministic paginated fetch so tables with >1,000 rows (e.g. review logs)
 * never suffer silent PostgREST truncation.
 */
async function fetchAllPaginated<T>(
  client: SupabaseClient,
  table: string,
  columns: string,
  userId: string,
  orderCol: string,
  tieBreakerCol?: string
): Promise<T[]> {
  const all: T[] = [];
  let offset = 0;

  while (true) {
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
    const page = (data ?? []) as T[];
    all.push(...page);
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return all;
}

async function upsertInChunks(
  client: SupabaseClient,
  table: string,
  rows: Record<string, unknown>[],
  options: { onConflict: string; ignoreDuplicates?: boolean }
): Promise<void> {
  for (let i = 0; i < rows.length; i += UPSERT_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + UPSERT_CHUNK_SIZE);
    const { error } = await client.from(table).upsert(chunk, options);
    if (error) {
      throw new Error(`Supabase push failed (${table}): ${error.message}`);
    }
  }
}

export async function syncWithSupabase(
  userId: string,
  opts?: { isCurrentSession?: () => boolean }
): Promise<SyncResult> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const checkSession = () => {
    if (opts?.isCurrentSession && !opts.isCurrentSession()) {
      throw new Error('Sync cancelled because the session changed.');
    }
  };

  checkSession();

  const [srRows, preRows, logRows, zRows, qaRows, flagRows, setRes] = await Promise.all([
    fetchAllPaginated<{ payload: SyncSnapshot['studyRecords'][number] }>(
      client,
      'study_records',
      'payload',
      userId,
      'lexeme_id'
    ),
    fetchAllPaginated<{ char: string; status: SyncSnapshot['prereqStatus'][number]['status']; updated_at: string }>(
      client,
      'prereq_status',
      'char, status, updated_at',
      userId,
      'char'
    ),
    fetchAllPaginated<{ client_id: string; payload: Record<string, unknown> }>(
      client,
      'review_logs',
      'client_id, payload',
      userId,
      'created_at',
      'client_id'
    ),
    fetchAllPaginated<{ client_id: string; payload: Record<string, unknown> }>(
      client,
      'zaoju_entries',
      'client_id, payload',
      userId,
      'created_at',
      'client_id'
    ),
    fetchAllPaginated<{ client_id: string; payload: Record<string, unknown> }>(
      client,
      'quiz_attempts',
      'client_id, payload',
      userId,
      'created_at',
      'client_id'
    ),
    fetchAllPaginated<{ client_id: string; payload: Record<string, unknown> }>(
      client,
      'item_flags',
      'client_id, payload',
      userId,
      'created_at',
      'client_id'
    ),
    client.from('user_settings').select('payload, updated_at').eq('user_id', userId).maybeSingle(),
  ]);

  if (setRes.error) {
    throw new Error(`Supabase pull failed (user_settings): ${setRes.error.message}`);
  }

  checkSession();

  const remote: Partial<SyncSnapshot> = {
    studyRecords: srRows.map((r) => r.payload),
    prereqStatus: preRows.map((r) => ({
      char: r.char,
      status: r.status,
      updatedAt: r.updated_at,
    })),
    reviewLogs: logRows.map((r) => ({
      ...r.payload,
      clientId: r.client_id,
    })) as SyncSnapshot['reviewLogs'],
    zaojuEntries: zRows.map((r) => ({
      ...r.payload,
      clientId: r.client_id,
    })) as SyncSnapshot['zaojuEntries'],
    quizAttempts: qaRows.map((r) => ({
      ...r.payload,
      clientId: r.client_id,
    })) as SyncSnapshot['quizAttempts'],
    itemFlags: flagRows.map((r) => ({
      ...r.payload,
      clientId: r.client_id,
    })) as SyncSnapshot['itemFlags'],
    settings: setRes.data?.payload as AppSettings | undefined,
    settingsUpdatedAt: setRes.data?.updated_at as string | undefined,
  };

  // Merge remote with live local snapshot inside a single transaction (preserving IDs & concurrent edits)
  const preMergeLocal = await getSyncSnapshot();
  const initialMerged = mergeSyncSnapshots(preMergeLocal, remote);
  const applied = await applyMergedSyncSnapshot(initialMerged, {
    isCurrentSession: opts?.isCurrentSession,
  });
  if (!applied) {
    throw new Error('Sync cancelled because the session changed.');
  }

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
      ? upsertInChunks(client, 'study_records', studyRows, { onConflict: 'user_id,lexeme_id' })
      : Promise.resolve(),
    prereqRows.length > 0
      ? upsertInChunks(client, 'prereq_status', prereqRows, { onConflict: 'user_id,char' })
      : Promise.resolve(),
    reviewLogRows.length > 0
      ? upsertInChunks(client, 'review_logs', reviewLogRows, {
          onConflict: 'user_id,client_id',
          ignoreDuplicates: true,
        })
      : Promise.resolve(),
    zaojuRows.length > 0
      ? upsertInChunks(client, 'zaoju_entries', zaojuRows, {
          onConflict: 'user_id,client_id',
          ignoreDuplicates: false,
        })
      : Promise.resolve(),
    quizRows.length > 0
      ? upsertInChunks(client, 'quiz_attempts', quizRows, {
          onConflict: 'user_id,client_id',
          ignoreDuplicates: true,
        })
      : Promise.resolve(),
    flagRowsOut.length > 0
      ? upsertInChunks(client, 'item_flags', flagRowsOut, {
          onConflict: 'user_id,client_id',
          ignoreDuplicates: true,
        })
      : Promise.resolve(),
  ]);

  return {
    syncedAt: new Date().toISOString(),
    studyRecords: applied.studyRecords.length,
    reviewLogs: applied.reviewLogs.length,
    quizAttempts: applied.quizAttempts.length,
  };
}
