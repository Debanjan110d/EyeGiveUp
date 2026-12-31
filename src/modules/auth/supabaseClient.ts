import { createClient, type Session, type SupabaseClient, type User } from '@supabase/supabase-js';

export interface ProfileRow {
  id: string;
  email: string;
  display_name: string;
  role: 'user' | 'admin';
  created_at: string;
  last_seen_at: string;
}

export interface ReadingSyncRow {
  user_id: string;
  document_fingerprint: string;
  title: string;
  page_index: number;
  page_count: number;
  progress_ratio: number;
  updated_at: string;
}

export interface AdminAuditLogRow {
  id: number;
  admin_id: string | null;
  action: string;
  target: string;
  created_at: string;
}

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const supabaseKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ?? '';

export const isAuthConfigured = Boolean(supabaseUrl && supabaseKey);

let client: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isAuthConfigured) return null;
  if (!client) {
    client = createClient(supabaseUrl, supabaseKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        storageKey: 'eyegiveup-auth-session',
      },
    });
  }
  return client;
}

export type { Session, User };

export async function fetchMyProfile(userId: string): Promise<ProfileRow | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb
    .from('profiles')
    .select('id, email, display_name, role, created_at, last_seen_at')
    .eq('id', userId)
    .maybeSingle();
  if (error || !data) return null;
  return data as ProfileRow;
}

export async function touchLastSeen(userId: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', userId);
}

export async function syncDocumentProgressToCloud(
  userId: string,
  payload: {
    documentFingerprint: string;
    title: string;
    pageIndex: number;
    pageCount: number;
    progressRatio: number;
  },
): Promise<{ ok: boolean; error?: string }> {
  const sb = getSupabaseClient();
  if (!sb) return { ok: false, error: 'Auth backend not configured.' };
  const { error } = await sb.from('reading_sync').upsert(
    {
      user_id: userId,
      document_fingerprint: payload.documentFingerprint,
      title: payload.title.slice(0, 200),
      page_index: Math.max(0, payload.pageIndex),
      page_count: Math.max(1, payload.pageCount),
      progress_ratio: Math.max(0, Math.min(1, payload.progressRatio)),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,document_fingerprint' },
  );
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function fetchCloudReadingSync(userId: string): Promise<ReadingSyncRow[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data, error } = await sb
    .from('reading_sync')
    .select('user_id, document_fingerprint, title, page_index, page_count, progress_ratio, updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });
  if (error || !data) return [];
  return data as ReadingSyncRow[];
}
