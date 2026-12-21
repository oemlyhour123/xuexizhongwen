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

export async function syncWithSupabase(userId: string): Promise<SyncResult> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const local = await getSyncSnapshot();

  const [srRes, preRes, logRes, zRes, qaRes, flagRes, setRes] = await Promise.all([
    client.from('study_records').select('payload').eq('user_id', userId),
    client.from('prereq_status').select('char, status, updated_at').eq('user_id', userId),
    client.from('review_logs').select('client_id, payload').eq('user_id', userId),
    client.from('zaoju_entries').select('client_id, payload').eq('user_id', userId),
    client.from('quiz_attempts').select('client_id, payload').eq('user_id', userId),
    client.from('item_flags').select('client_id, payload').eq('user_id', userId),
    client.from('user_settings').select('payload, updated_at').eq('user_id', userId).maybeSingle(),
  ]);

  const firstError =
    srRes.error ??
    preRes.error ??
    logRes.error ??
    zRes.error ??
    qaRes.error ??
    flagRes.error ??
    setRes.error;
  if (firstError) {
    throw new Error(`Supabase pull failed: ${firstError.message}`);
  }

  const remote: Partial<SyncSnapshot> = {
    studyRecords: (srRes.data ?? []).map((r) => r.payload),
    prereqStatus: (preRes.data ?? []).map((r) => ({
      char: r.char as string,
      status: r.status,
      updatedAt: r.updated_at as string,
    })),
    reviewLogs: (logRes.data ?? []).map((r) => ({
      ...(r.payload as Record<string, unknown>),
      clientId: r.client_id as string,
    })) as SyncSnapshot['reviewLogs'],
    zaojuEntries: (zRes.data ?? []).map((r) => ({
      ...(r.payload as Record<string, unknown>),
      clientId: r.client_id as string,
    })) as SyncSnapshot['zaojuEntries'],
    quizAttempts: (qaRes.data ?? []).map((r) => ({
      ...(r.payload as Record<string, unknown>),
      clientId: r.client_id as string,
    })) as SyncSnapshot['quizAttempts'],
    itemFlags: (flagRes.data ?? []).map((r) => ({
      ...(r.payload as Record<string, unknown>),
      clientId: r.client_id as string,
    })) as SyncSnapshot['itemFlags'],
    settings: setRes.data?.payload as AppSettings | undefined,
    settingsUpdatedAt: setRes.data?.updated_at as string | undefined,
  };

  const merged = mergeSyncSnapshots(local, remote);
  await applyMergedSyncSnapshot(merged);

  const studyRows = merged.studyRecords.map((rec) => ({
    user_id: userId,
    lexeme_id: rec.lexemeId,
    payload: rec,
    updated_at: rec.updatedAt ?? rec.lastReviewedAt ?? new Date().toISOString(),
  }));

  const prereqRows = merged.prereqStatus.map((p) => ({
    user_id: userId,
    char: p.char,
    status: p.status,
    updated_at: p.updatedAt,
  }));

  const reviewLogRows = merged.reviewLogs.map((l) => {
    const cid = l.clientId || `${l.timestamp}|${l.lexemeId}|${l.strand}|${l.rating}`;
    return {
      user_id: userId,
      client_id: cid,
      payload: { ...stripLocalId(l), clientId: cid },
      created_at: l.timestamp,
    };
  });

  const zaojuRows = merged.zaojuEntries.map((z) => {
    const cid = z.clientId || `${z.createdAt}|${z.lessonId}|${z.targetWord}`;
    return {
      user_id: userId,
      client_id: cid,
      payload: { ...stripLocalId(z), clientId: cid },
      created_at: z.createdAt,
    };
  });

  const quizRows = merged.quizAttempts.map((q) => {
    const cid = q.clientId || `${q.takenAt}|${q.quizId}|${q.scorePct}|${q.variant ?? 0}`;
    return {
      user_id: userId,
      client_id: cid,
      payload: { ...stripLocalId(q), clientId: cid },
      created_at: q.takenAt,
    };
  });

  const flagRows = merged.itemFlags.map((f) => {
    const cid = f.clientId || `${f.createdAt}|${f.quizId}|${f.questionId}`;
    return {
      user_id: userId,
      client_id: cid,
      payload: { ...stripLocalId(f), clientId: cid },
      created_at: f.createdAt,
    };
  });

  const safeSettings = sanitizeSettingsForBackup(
    merged.settings as unknown as Record<string, unknown>
  );

  const pushOps: Array<PromiseLike<{ error: { message: string } | null }>> = [
    client.from('user_settings').upsert(
      {
        user_id: userId,
        payload: safeSettings,
        updated_at: merged.settingsUpdatedAt,
      },
      { onConflict: 'user_id' }
    ),
  ];

  if (studyRows.length > 0) {
    pushOps.push(client.from('study_records').upsert(studyRows, { onConflict: 'user_id,lexeme_id' }));
  }
  if (prereqRows.length > 0) {
    pushOps.push(client.from('prereq_status').upsert(prereqRows, { onConflict: 'user_id,char' }));
  }
  if (reviewLogRows.length > 0) {
    pushOps.push(client.from('review_logs').upsert(reviewLogRows, { onConflict: 'user_id,client_id', ignoreDuplicates: true }));
  }
  if (zaojuRows.length > 0) {
    pushOps.push(client.from('zaoju_entries').upsert(zaojuRows, { onConflict: 'user_id,client_id', ignoreDuplicates: false }));
  }
  if (quizRows.length > 0) {
    pushOps.push(client.from('quiz_attempts').upsert(quizRows, { onConflict: 'user_id,client_id', ignoreDuplicates: true }));
  }
  if (flagRows.length > 0) {
    pushOps.push(client.from('item_flags').upsert(flagRows, { onConflict: 'user_id,client_id', ignoreDuplicates: true }));
  }

  const pushResults = await Promise.all(pushOps);
  for (const res of pushResults) {
    if (res.error) throw new Error(`Supabase push failed: ${res.error.message}`);
  }

  return {
    syncedAt: new Date().toISOString(),
    studyRecords: merged.studyRecords.length,
    reviewLogs: merged.reviewLogs.length,
    quizAttempts: merged.quizAttempts.length,
  };
}
