import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

export type WishTenseType =
  | 'will'
  | 'going_to'
  | 'present_continuous'
  | 'future_continuous'
  | 'future_perfect'
  | 'hope_wish';

export interface PublicWishRow {
  id: string;
  author_name: string;
  tense_type: WishTenseType;
  text: string;
  translation_id: string | null;
  grammar_note_id: string | null;
  cheers_count: number;
  created_at: string;
  is_mine: boolean;
  has_cheered: boolean;
}

export interface SupabaseResult<T> {
  data: T | null;
  error: {
    message: string;
    code?: string;
    details?: string;
    hint?: string;
  } | null;
}

export interface SupabaseConnectionCheck {
  ok: boolean;
  message: string;
  code?: string;
  details?: string;
  hint?: string;
  isConfigError?: boolean;
  rowCount?: number;
}

const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawAnonKeyEnv = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();
const rawPublishableKeyEnv = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

function isPlaceholderValue(value: string): boolean {
  if (!value) return true;
  return /^(YOUR_|ISI_|MY_|<|REPLACE_)/i.test(value) || value.includes('YOUR_PROJECT_ID');
}

function isServiceRoleJwt(key: string): boolean {
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded)) as { role?: string };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

function isForbiddenSecretKey(key: string): boolean {
  return /^sb_secret_/i.test(key) || /service_role/i.test(key) || isServiceRoleJwt(key);
}

const resolvedKeyInfo = (() => {
  if (isForbiddenSecretKey(rawAnonKeyEnv)) {
    return { key: rawAnonKeyEnv, keyName: 'VITE_SUPABASE_ANON_KEY' as const };
  }
  if (isForbiddenSecretKey(rawPublishableKeyEnv)) {
    return { key: rawPublishableKeyEnv, keyName: 'VITE_SUPABASE_PUBLISHABLE_KEY' as const };
  }
  if (!isPlaceholderValue(rawPublishableKeyEnv)) {
    return { key: rawPublishableKeyEnv, keyName: 'VITE_SUPABASE_PUBLISHABLE_KEY' as const };
  }
  if (!isPlaceholderValue(rawAnonKeyEnv)) {
    return { key: rawAnonKeyEnv, keyName: 'VITE_SUPABASE_ANON_KEY' as const };
  }
  return { key: '', keyName: 'VITE_SUPABASE_ANON_KEY' as const };
})();

const rawPublicKey = resolvedKeyInfo.key;

function validateSupabaseEnv(url: string, publicKey: string, keyName: string): string | null {
  const missing: string[] = [];
  if (isPlaceholderValue(url)) missing.push('VITE_SUPABASE_URL');
  if (isPlaceholderValue(publicKey) && !isForbiddenSecretKey(publicKey)) {
    missing.push('VITE_SUPABASE_ANON_KEY atau VITE_SUPABASE_PUBLISHABLE_KEY');
  }

  if (missing.length > 0) {
    return `Variabel environment belum diatur: ${missing.join(', ')}. Tambahkan Project URL dan Publishable/Anon Key Supabase Anda di file .env atau Environment Variables hosting (lihat .env.example).`;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    return 'Format VITE_SUPABASE_URL tidak valid. Pastikan menggunakan URL lengkap seperti https://<project-ref>.supabase.co.';
  }

  const isLocalHttp =
    parsedUrl.protocol === 'http:' &&
    (parsedUrl.hostname === 'localhost' || parsedUrl.hostname === '127.0.0.1');
  if (parsedUrl.protocol !== 'https:' && !isLocalHttp) {
    return 'VITE_SUPABASE_URL harus menggunakan HTTPS (kecuali localhost untuk pengembangan).';
  }

  if (isForbiddenSecretKey(publicKey)) {
    return `Konfigurasi tidak aman: ${keyName} tidak boleh berisi service_role atau sb_secret_ key. Gunakan publishable/anon key khusus browser.`;
  }

  return null;
}

export const supabaseConfigError: string | null = validateSupabaseEnv(
  rawUrl,
  rawPublicKey,
  resolvedKeyInfo.keyName
);
export const isSupabaseEnvConfigured: boolean = supabaseConfigError === null;
export const supabasePublicConfig: { url: string; publishableKey: string } | null =
  isSupabaseEnvConfigured ? { url: rawUrl, publishableKey: rawPublicKey } : null;

let clientInstance: SupabaseClient | null = null;

if (supabasePublicConfig) {
  try {
    clientInstance = createClient(supabasePublicConfig.url, supabasePublicConfig.publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  } catch (err) {
    console.error('[Supabase] Connection failed:', err instanceof Error ? err.message : String(err));
  }
}

export const supabase: SupabaseClient | null = clientInstance;

export function formatSupabaseError(err: unknown): {
  message: string;
  code?: string;
  details?: string;
  hint?: string;
} {
  if (!err) return { message: 'Terjadi kesalahan Supabase yang tidak diketahui.' };
  if (typeof err === 'string') return { message: err };

  if (typeof err === 'object') {
    const e = err as {
      message?: unknown;
      code?: unknown;
      details?: unknown;
      hint?: unknown;
      status?: unknown;
    };
    const baseMessage =
      typeof e.message === 'string' && e.message.trim()
        ? e.message.trim()
        : err instanceof Error
          ? err.message
          : 'Permintaan ke Supabase gagal.';
    const code = typeof e.code === 'string' ? e.code : typeof e.status === 'number' ? String(e.status) : undefined;
    const details = typeof e.details === 'string' && e.details.trim() ? e.details.trim() : undefined;
    const hint = typeof e.hint === 'string' && e.hint.trim() ? e.hint.trim() : undefined;

    const parts = [baseMessage];
    if (code) parts.push(`[code: ${code}]`);
    if (hint) parts.push(`Hint: ${hint}`);
    if (details) parts.push(`Details: ${details}`);

    return {
      message: parts.join(' | '),
      code,
      details,
      hint,
    };
  }

  return { message: String(err) };
}

function getUnavailableError<T>(): SupabaseResult<T> {
  return {
    data: null,
    error: {
      message: supabaseConfigError ?? 'Supabase client belum siap diinisialisasi.',
      code: 'ENV_NOT_CONFIGURED',
    },
  };
}

/**
 * Menguji koneksi ke server Supabase saat aplikasi dimuat menggunakan RPC
 * baca publik `list_public_wishes` (tanpa mengakses tabel langsung agar selaras dengan RLS).
 */
export async function testSupabaseConnection(): Promise<SupabaseConnectionCheck> {
  if (!supabase) {
    const message = supabaseConfigError ?? 'Supabase client tidak tersedia karena konfigurasi tidak valid.';
    console.error(`[Supabase] Connection failed: ${message}`);
    return {
      ok: false,
      message,
      code: 'ENV_NOT_CONFIGURED',
      isConfigError: true,
    };
  }

  try {
    const { data, error } = await supabase.rpc('list_public_wishes', {
      p_limit: 1,
      p_tense_type: null,
      p_random: false,
    });

    if (error) {
      const formatted = formatSupabaseError(error);
      console.error(`[Supabase] Connection failed: ${formatted.message}`);
      return {
        ok: false,
        message: formatted.message,
        code: formatted.code,
        details: formatted.details,
        hint: formatted.hint,
      };
    }

    const rowCount = Array.isArray(data) ? data.length : data ? 1 : 0;
    console.log('[Supabase] Connected successfully');
    return {
      ok: true,
      message: 'Connected successfully',
      rowCount,
    };
  } catch (err) {
    const formatted = formatSupabaseError(err);
    console.error(`[Supabase] Connection failed: ${formatted.message}`);
    return {
      ok: false,
      message: formatted.message,
      code: formatted.code,
      details: formatted.details,
      hint: formatted.hint,
    };
  }
}

/**
 * Memastikan sesi Anonymous Auth aktif sebelum operasi tulis (create/cheer/report/delete).
 */
export async function ensureAnonymousSession(): Promise<SupabaseResult<Session>> {
  if (!supabase) return getUnavailableError();

  try {
    const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
    if (sessionErr) {
      const formatted = formatSupabaseError(sessionErr);
      console.error(`[Supabase] getSession failed: ${formatted.message}`);
      return { data: null, error: formatted };
    }

    if (sessionData.session) {
      return { data: sessionData.session, error: null };
    }

    const { data: anonData, error: anonErr } = await supabase.auth.signInAnonymously();
    if (anonErr || !anonData.session) {
      const formatted = formatSupabaseError(anonErr ?? new Error('Sesi anonim tidak dikembalikan oleh server.'));
      console.error(`[Supabase] signInAnonymously failed: ${formatted.message}`);
      return { data: null, error: formatted };
    }

    return { data: anonData.session, error: null };
  } catch (err) {
    const formatted = formatSupabaseError(err);
    console.error(`[Supabase] ensureAnonymousSession failed: ${formatted.message}`);
    return { data: null, error: formatted };
  }
}

export async function listPublicWishes(options?: {
  limit?: number;
  tenseType?: WishTenseType | null;
  random?: boolean;
}): Promise<SupabaseResult<PublicWishRow[]>> {
  if (!supabase) return getUnavailableError();

  try {
    const { data, error } = await supabase.rpc('list_public_wishes', {
      p_limit: options?.limit ?? 50,
      p_tense_type: options?.tenseType ?? null,
      p_random: options?.random ?? false,
    });

    if (error) {
      const formatted = formatSupabaseError(error);
      console.error(`[Supabase] list_public_wishes failed: ${formatted.message}`);
      return { data: null, error: formatted };
    }

    const rows = Array.isArray(data) ? data : data ? [data] : [];
    return { data: rows as PublicWishRow[], error: null };
  } catch (err) {
    const formatted = formatSupabaseError(err);
    console.error(`[Supabase] list_public_wishes failed: ${formatted.message}`);
    return { data: null, error: formatted };
  }
}

export async function createWish(input: {
  tenseType: WishTenseType;
  text: string;
  authorName?: string;
  translationId?: string | null;
  grammarNoteId?: string | null;
}): Promise<SupabaseResult<PublicWishRow>> {
  if (!supabase) return getUnavailableError();

  const authRes = await ensureAnonymousSession();
  if (authRes.error) return { data: null, error: authRes.error };

  try {
    const { data, error } = await supabase.rpc('create_wish', {
      p_tense_type: input.tenseType,
      p_text: input.text,
      p_author_name: input.authorName ?? 'Anonim',
      p_translation_id: input.translationId ?? null,
      p_grammar_note_id: input.grammarNoteId ?? null,
    });

    if (error) {
      const formatted = formatSupabaseError(error);
      console.error(`[Supabase] create_wish failed: ${formatted.message}`);
      return { data: null, error: formatted };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      return {
        data: null,
        error: { message: 'Server tidak mengembalikan data harapan baru.' },
      };
    }

    return { data: row as PublicWishRow, error: null };
  } catch (err) {
    const formatted = formatSupabaseError(err);
    console.error(`[Supabase] create_wish failed: ${formatted.message}`);
    return { data: null, error: formatted };
  }
}

export async function cheerWish(
  wishId: string
): Promise<SupabaseResult<{ wish_id: string; cheers_count: number; already_cheered: boolean }>> {
  if (!supabase) return getUnavailableError();

  const authRes = await ensureAnonymousSession();
  if (authRes.error) return { data: null, error: authRes.error };

  try {
    const { data, error } = await supabase.rpc('cheer_wish', {
      p_wish_id: wishId,
    });

    if (error) {
      const formatted = formatSupabaseError(error);
      console.error(`[Supabase] cheer_wish failed: ${formatted.message}`);
      return { data: null, error: formatted };
    }

    const row = Array.isArray(data) ? data[0] : data;
    return {
      data: (row ?? null) as { wish_id: string; cheers_count: number; already_cheered: boolean } | null,
      error: null,
    };
  } catch (err) {
    const formatted = formatSupabaseError(err);
    console.error(`[Supabase] cheer_wish failed: ${formatted.message}`);
    return { data: null, error: formatted };
  }
}

export async function reportWish(
  wishId: string,
  reason = 'Konten tidak pantas'
): Promise<SupabaseResult<{ reported: boolean; already_reported: boolean }>> {
  if (!supabase) return getUnavailableError();

  const authRes = await ensureAnonymousSession();
  if (authRes.error) return { data: null, error: authRes.error };

  try {
    const { data, error } = await supabase.rpc('report_wish', {
      p_wish_id: wishId,
      p_reason: reason,
    });

    if (error) {
      const formatted = formatSupabaseError(error);
      console.error(`[Supabase] report_wish failed: ${formatted.message}`);
      return { data: null, error: formatted };
    }

    const row = Array.isArray(data) ? data[0] : data;
    return {
      data: (row ?? null) as { reported: boolean; already_reported: boolean } | null,
      error: null,
    };
  } catch (err) {
    const formatted = formatSupabaseError(err);
    console.error(`[Supabase] report_wish failed: ${formatted.message}`);
    return { data: null, error: formatted };
  }
}

export async function deleteOwnWish(wishId: string): Promise<SupabaseResult<boolean>> {
  if (!supabase) return getUnavailableError();

  const authRes = await ensureAnonymousSession();
  if (authRes.error) return { data: null, error: authRes.error };

  try {
    const { data, error } = await supabase.rpc('delete_own_wish', {
      p_wish_id: wishId,
    });

    if (error) {
      const formatted = formatSupabaseError(error);
      console.error(`[Supabase] delete_own_wish failed: ${formatted.message}`);
      return { data: null, error: formatted };
    }

    return { data: Boolean(data), error: null };
  } catch (err) {
    const formatted = formatSupabaseError(err);
    console.error(`[Supabase] delete_own_wish failed: ${formatted.message}`);
    return { data: null, error: formatted };
  }
}
