/**
 * Supabase Auth 适配层
 * 账号 → 邮箱：<account>@petpal.app（Auth 只认邮箱，账号后缀固定）
 * 未配置 .env 时所有函数返回 { ok:false, disabled:true }，由调用方回落到本地登录。
 */
import { REMOTE_ENABLED, accountToEmail, supabase } from "../lib/supabase";
import { currentUid } from "../lib/sync";

export type AuthUser = {
  account: string;
  nickname: string;
  avatar: string;
};

type AuthResult = { ok: boolean; error?: string; user?: AuthUser; disabled?: boolean };

type UsersTable = {
  select: (s: string) => {
    eq: (c: string, v: string) => {
      maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
    };
  };
  upsert: (
    r: Record<string, unknown>,
    o?: { onConflict?: string }
  ) => Promise<{ error: { message: string } | null }>;
};

function usersTable(): UsersTable | null {
  return supabase ? ((supabase as unknown as { from: (t: string) => UsersTable }).from("users")) : null;
}

/** 把 Supabase 的英文报错翻成页面上能看懂的话 */
function zh(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("already registered") || m.includes("already exists")) return "该账号已被注册，请直接登录";
  if (m.includes("invalid login credentials")) return "账号或密码不正确，请重试";
  if (m.includes("password") && m.includes("6")) return "密码至少 6 位";
  if (m.includes("email") && m.includes("invalid")) return "账号格式不合法（Auth 会拼成邮箱）";
  if (m.includes("rate limit")) return "操作太频繁，请稍后再试";
  if (m.includes("fetch") || m.includes("network")) return "连不上后端，请检查网络或 Supabase 配置";
  return message;
}

export async function remoteSignUp(input: {
  account: string;
  password: string;
  nickname: string;
  avatar?: string;
}): Promise<AuthResult> {
  if (!supabase || !REMOTE_ENABLED) return { ok: false, disabled: true };
  const email = accountToEmail(input.account);
  const { data, error } = await supabase.auth.signUp({
    email,
    password: input.password,
    options: { data: { account: input.account, nickname: input.nickname } },
  });
  if (error) return { ok: false, error: zh(error.message) };
  const uid = data.user?.id;
  if (uid) {
    const t = usersTable();
    const { error: upErr } = (await t?.upsert(
      {
        id: uid,
        account: input.account,
        nickname: input.nickname,
        avatar_url: input.avatar ?? null,
        role: "user",
      },
      { onConflict: "id" }
    )) ?? { error: null };
    if (upErr) console.warn("[auth] users upsert:", upErr.message);
  }
  return {
    ok: true,
    user: { account: input.account, nickname: input.nickname, avatar: input.avatar ?? "" },
  };
}

export async function remoteSignIn(account: string, password: string): Promise<AuthResult> {
  if (!supabase || !REMOTE_ENABLED) return { ok: false, disabled: true };
  const { data, error } = await supabase.auth.signInWithPassword({
    email: accountToEmail(account),
    password,
  });
  if (error) return { ok: false, error: zh(error.message) };

  const uid = data.user?.id;
  let nickname = String(data.user?.user_metadata?.nickname ?? account);
  let avatar = String(data.user?.user_metadata?.avatar ?? "");
  const t = usersTable();
  if (t && uid) {
    const { data: row } = await t.select("*").eq("id", uid).maybeSingle();
    if (row) {
      nickname = String(row.nickname ?? nickname);
      avatar = String(row.avatar_url ?? avatar);
    }
  }
  return { ok: true, user: { account, nickname, avatar } };
}

export async function remoteSignOut(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

/** 把本地资料推到 users 表（登录后首次接云、改昵称/头像时调用） */
export async function remoteUpsertProfile(u: {
  account: string;
  nickname: string;
  avatar?: string;
  phone?: string;
  gender?: string;
  birthday?: string;
  city?: string;
  bio?: string;
}): Promise<void> {
  const uid = await currentUid(true);
  const t = usersTable();
  if (!uid || !t) return;
  const { error } = await t.upsert(
    {
      id: uid,
      account: u.account,
      nickname: u.nickname,
      avatar_url: u.avatar ?? null,
      phone: u.phone || null,
      gender: u.gender || null,
      birthday: u.birthday || null,
      city: u.city || null,
      bio: u.bio || null,
    },
    { onConflict: "id" }
  );
  if (error) console.warn("[auth] profile upsert:", error.message);
}

/** 当前是否有云端登录态（用于判断要不要走远端） */
export async function hasRemoteSession(): Promise<boolean> {
  return Boolean(await currentUid());
}
