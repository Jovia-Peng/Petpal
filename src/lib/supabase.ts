import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = String(import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

/**
 * 是否已接上云端后端。
 * 没配 .env 时整站仍然走本地 localStorage（演示不会崩），配了才切到 Supabase。
 */
export const REMOTE_ENABLED = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = REMOTE_ENABLED
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: "petpal-supabase-auth",
      },
    })
  : null;

/** 登录账号 ↔ Supabase Auth 邮箱映射（Auth 只认邮箱，账号后缀固定） */
export const ACCOUNT_EMAIL_SUFFIX = "@petpal.app";
export const accountToEmail = (account: string) =>
  `${account.trim().toLowerCase()}${ACCOUNT_EMAIL_SUFFIX}`;
export const emailToAccount = (email?: string | null) =>
  (email ?? "").replace(ACCOUNT_EMAIL_SUFFIX, "");
