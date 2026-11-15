/**
 * 本地 ↔ Supabase 同步层（旁路设计）
 *
 * 原则：
 * 1) 没配 .env（VITE_SUPABASE_URL / ANON_KEY）或用户没登录时，所有函数静默 no-op，
 *    前端仍然只读写 localStorage，演示流程完全不受影响。
 * 2) 所有上云调用都是 fire-and-forget，失败只 warn，不抛错、不阻塞 UI。
 * 3) 本地 id 是任意字符串，云端主键是 uuid，用 client_key 列保存本地 id 做对账。
 */
import { REMOTE_ENABLED, supabase } from "./supabase";

export const syncReady = () => REMOTE_ENABLED && !!supabase;

let uidCache: string | null = null;

export async function currentUid(force = false): Promise<string | null> {
  if (!supabase) return null;
  if (uidCache && !force) return uidCache;
  const { data } = await supabase.auth.getUser();
  uidCache = data.user?.id ?? null;
  return uidCache;
}

export function clearUidCache(): void {
  uidCache = null;
}

/* ---------------- 本地读写 ---------------- */

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return (v ?? fallback) as T;
  } catch {
    return fallback;
  }
}

export function writeLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 忽略配额/隐私模式错误 */
  }
}

/* ---------------- 远端基础读写 ---------------- */

export async function pushRows(
  table: string,
  rows: Record<string, unknown>[],
  onConflict?: string
): Promise<void> {
  if (!syncReady() || rows.length === 0) return;
  try {
    const client = supabase as unknown as {
      from: (t: string) => {
        upsert: (
          r: Record<string, unknown>[],
          o?: { onConflict?: string }
        ) => Promise<{ error: { message: string } | null }>;
      };
    };
    const { error } = await client
      .from(table)
      .upsert(rows, onConflict ? { onConflict } : undefined);
    if (error) console.warn(`[sync] upsert ${table}:`, error.message);
  } catch (err) {
    console.warn(`[sync] upsert ${table} failed`, err);
  }
}

export async function fetchRows<T = Record<string, unknown>>(
  table: string,
  select = "*"
): Promise<T[]> {
  if (!syncReady()) return [];
  try {
    const client = supabase as unknown as {
      from: (t: string) => {
        select: (s: string) => Promise<{ data: unknown; error: { message: string } | null }>;
      };
    };
    const { data, error } = await client.from(table).select(select);
    if (error) {
      console.warn(`[sync] select ${table}:`, error.message);
      return [];
    }
    return Array.isArray(data) ? (data as T[]) : [];
  } catch (err) {
    console.warn(`[sync] select ${table} failed`, err);
    return [];
  }
}

/** dataURL → Supabase Storage 公网地址；非 dataURL 原样返回（http、静态资源、空值） */
export async function uploadImage(dataUrl: string | undefined, folder: string): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith("data:")) return dataUrl ?? "";
  if (!syncReady()) return dataUrl;
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const ext = (blob.type.split("/")[1] || "png").split("+")[0];
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const storage = (supabase as unknown as {
      storage: {
        from: (b: string) => {
          upload: (
            p: string,
            f: Blob,
            o?: { contentType?: string; upsert?: boolean }
          ) => Promise<{ error: { message: string } | null }>;
          getPublicUrl: (p: string) => { data: { publicUrl: string } };
        };
      };
    }).storage.from("petpal");
    const { error } = await storage.upload(path, blob, { contentType: blob.type, upsert: true });
    if (error) {
      console.warn("[sync] upload failed:", error.message);
      return dataUrl;
    }
    return storage.getPublicUrl(path).data.publicUrl;
  } catch (err) {
    console.warn("[sync] upload failed", err);
    return dataUrl;
  }
}

/* ---------------- 实体映射 ---------------- */

type Row = Record<string, unknown>;

const localKey = (base: string, account: string) => (account ? `${base}:${account}` : base);

function arr<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

/** 帖子稳定 key：作者昵称 + 首行正文（与前端 getPostId 一致） */
function postKey(p: Row): string {
  const lines = arr<string>(p.lines);
  return `${String(p.name ?? "")}::${lines.join("|")}`;
}

/* ---- 宠物 ---- */
export async function pushPets(account: string): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const pets = arr<Row>(readLocal(localKey("petpal-pets", account), []));
  const rows = pets
    .filter((p) => p && p.name)
    .map((p) => ({
      owner_id: uid,
      client_key: String(p.id ?? p.name),
      name: String(p.name),
      avatar_url: (p.avatar as string) || null,
      species: String(p.species ?? ""),
      pet_type: (p.type as string) ?? null,
      gender: (p.gender as string) ?? null,
      age_text: (p.age as string) ?? null,
      birthday: (p.birthday as string) || null,
      status: (p.status as string) ?? null,
      status_sub: (p.statusSub as string) ?? null,
      profile: (p.profile as string) ?? null,
      note: (p.note as string) ?? null,
      metrics: arr<Row>(p.metrics),
    }));
  await pushRows("pets", rows, "owner_id,client_key");
}

export async function pullPets(account: string): Promise<boolean> {
  const uid = await currentUid();
  if (!uid) return false;
  const rows = await fetchRows<Row>("pets");
  if (rows.length === 0) return false;
  const pets = rows
    .filter((r) => r.owner_id === uid)
    .map((r) => ({
      id: String(r.client_key ?? r.id),
      name: r.name ?? "",
      avatar: r.avatar_url ?? "",
      species: r.species ?? "",
      type: r.pet_type ?? undefined,
      gender: r.gender ?? undefined,
      age: r.age_text ?? "",
      birthday: r.birthday ?? undefined,
      status: r.status ?? "",
      statusSub: r.status_sub ?? "",
      profile: r.profile ?? "",
      metrics: arr<Row>(r.metrics),
      note: r.note ?? "",
    }));
  writeLocal(localKey("petpal-pets", account), pets);
  return true;
}

/* ---- 帖子（全局共享池） ---- */
export async function pushPosts(account: string, myName: string): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const posts = arr<Row>(readLocal("petpal-community-posts", []));
  const rows = posts
    .filter((p) => p && arr<string>(p.lines).length > 0)
    .map((p) => ({
      client_key: String(p.id ?? postKey(p)),
      author_account: String(p.account ?? account),
      author_id: String(p.account ?? account) === account ? uid : null,
      author_name: String(p.authorName ?? p.name ?? myName),
      author_avatar: (p.avatar as string) || null,
      title: arr<string>(p.lines)[0] ?? "",
      lines: arr<string>(p.lines),
      images: arr<string>(p.images),
      stats: arr<number>(p.stats).length === 3 ? p.stats : [0, 0, 0],
      action: (p.action as string) ?? null,
      video_url: (p.video as string) ?? null,
      pet_name: (p.pet as string) ?? null,
      topic: (p.topic as string) ?? null,
      loc: (p.loc as string) ?? null,
      video_draft: Boolean(p.videoDraft),
      created_at: Number(p.createdAt ?? Date.now()),
    }));
  await pushRows("posts", rows, "client_key");
}

export async function pullPosts(): Promise<boolean> {
  const rows = await fetchRows<Row>("posts");
  if (rows.length === 0) return false;
  const posts = rows
    .sort((a, b) => Number(a.created_at ?? 0) - Number(b.created_at ?? 0))
    .map((r) => ({
      id: String(r.client_key ?? r.id),
      avatar: r.author_avatar ?? "",
      name: r.author_name ?? "",
      followed: false,
      action: r.action ?? undefined,
      lines: arr<string>(r.lines),
      images: arr<string>(r.images),
      video: r.video_url ?? undefined,
      stats: arr<number>(r.stats).length === 3 ? r.stats : [0, 0, 0],
      pet: r.pet_name ?? undefined,
      topic: r.topic ?? undefined,
      loc: r.loc ?? undefined,
      videoDraft: Boolean(r.video_draft),
      account: r.author_account ?? undefined,
      authorName: r.author_name ?? undefined,
      createdAt: Number(r.created_at ?? 0),
    }));
  writeLocal("petpal-community-posts", posts);
  return true;
}

/* ---- 商品（全局池） ---- */
export async function pushProducts(): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const list = arr<Row>(readLocal("petpal-shop-products", []));
  const rows = list
    .filter((p) => p && p.name)
    .map((p) => ({
      owner_id: uid,
      client_key: String(p.id),
      owner_account: (p.owner as string) ?? null,
      owner_name: (p.ownerName as string) ?? null,
      shop_name: (p.shopName as string) ?? null,
      name: String(p.name),
      price: Number(p.price ?? 0),
      stock: Number(p.stock ?? 0),
      category: (p.category as string) ?? null,
      desc_text: (p.desc as string) ?? null,
      image_url: (p.image as string) ?? null,
      status: (p.status as string) ?? "on",
      created_at: Number(p.createdAt ?? Date.now()),
    }));
  await pushRows("shop_products", rows, "owner_id,client_key");
}

export async function pullProducts(): Promise<boolean> {
  const rows = await fetchRows<Row>("shop_products");
  if (rows.length === 0) return false;
  const list = rows.map((r) => ({
    id: String(r.client_key ?? r.id),
    owner: r.owner_account ?? "",
    ownerName: r.owner_name ?? "",
    shopName: r.shop_name ?? "",
    name: r.name ?? "",
    price: Number(r.price ?? 0),
    stock: Number(r.stock ?? 0),
    category: r.category ?? "",
    desc: r.desc_text ?? "",
    image: r.image_url ?? undefined,
    status: r.status === "off" ? "off" : "on",
    createdAt: Number(r.created_at ?? 0),
  }));
  writeLocal("petpal-shop-products", list);
  return true;
}

/* ---- 商家认证 / 救助站认证 ---- */
export async function pushRoles(account: string): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const roles = readLocal<Row>(localKey("petpal-roles", account), {});
  const merchant = roles?.merchant as Row | undefined;
  const rescue = roles?.rescue as Row | undefined;

  if (merchant?.shopName) {
    await pushRows(
      "shops",
      [
        {
          owner_id: uid,
          owner_account: account,
          shop_name: String(merchant.shopName),
          category: String(merchant.category ?? ""),
          contact: (merchant.contact as string) ?? null,
          phone: (merchant.phone as string) ?? null,
          address: (merchant.address as string) ?? null,
          license_no: (merchant.licenseNo as string) ?? null,
          intro: (merchant.intro as string) ?? null,
          logo_url: (merchant.logo as string) ?? null,
          status: String(merchant.status ?? "pending"),
          submitted_at: Number(merchant.submittedAt ?? 0),
          verified_at: merchant.verifiedAt ? Number(merchant.verifiedAt) : null,
        },
      ],
      "owner_id"
    );
  }

  if (rescue?.orgName) {
    await pushRows(
      "rescue_stations",
      [
        {
          owner_id: uid,
          owner_account: account,
          org_name: String(rescue.orgName),
          org_type: (rescue.orgType as string) ?? null,
          contact: (rescue.contact as string) ?? null,
          phone: (rescue.phone as string) ?? null,
          address: (rescue.address as string) ?? null,
          license_no: (rescue.licenseNo as string) ?? null,
          intro: (rescue.intro as string) ?? null,
          capacity: rescue.capacity ? Number(rescue.capacity) : null,
          status: String(rescue.status ?? "pending"),
          submitted_at: Number(rescue.submittedAt ?? 0),
          verified_at: rescue.verifiedAt ? Number(rescue.verifiedAt) : null,
        },
      ],
      "owner_id"
    );
  }
}

/* ---- 地址 / 购物车 / 订单 ---- */
export async function pushAddresses(account: string): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const list = arr<Row>(readLocal(localKey("petpal-addresses", account), []));
  await pushRows(
    "addresses",
    list.map((a) => ({
      owner_id: uid,
      client_key: String(a.id),
      tag: (a.tag as string) ?? null,
      name: String(a.name ?? ""),
      phone: String(a.phone ?? ""),
      province: (a.province as string) ?? null,
      city: (a.city as string) ?? null,
      district: (a.district as string) ?? null,
      detail: (a.detail as string) ?? null,
      is_default: Boolean(a.isDefault),
    })),
    "owner_id,client_key"
  );
}

export async function pushCart(account: string): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const list = arr<Row>(readLocal(localKey("petpal-mall-cart", account), []));
  await pushRows(
    "cart_items",
    list.map((c) => ({
      owner_id: uid,
      product_key: String(c.id),
      title: String(c.title ?? ""),
      price: Number(c.price ?? 0),
      img_url: (c.img as string) ?? null,
      qty: Number(c.qty ?? 1),
    })),
    "owner_id,product_key"
  );
}

export async function pushOrders(account: string): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const list = arr<Row>(readLocal(localKey("petpal-orders", account), []));
  const rows = list.map((o) => {
    const addr = (o.address ?? {}) as Row;
    return {
      owner_id: uid,
      client_key: String(o.id),
      shop_name: (o.shop as string) ?? null,
      status: String(o.status ?? "待支付"),
      total: Number(o.total ?? 0),
      items: arr<Row>(o.items),
      addr_name: (addr.name as string) ?? null,
      addr_phone: (addr.phone as string) ?? null,
      addr_region: (addr.region as string) ?? null,
      addr_detail: (addr.detail as string) ?? null,
      created_at: Number(o.createdAt ?? Date.now()),
    };
  });
  await pushRows("orders", rows, "owner_id,client_key");
}

/* ---- 家庭成员 / 会话 / 救助 ---- */
export async function pushFamily(account: string): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const list = arr<Row>(readLocal(localKey("petpal-family-members", account), []));
  await pushRows(
    "family_members",
    list
      .filter((m) => m && m.name)
      .map((m) => ({
        user_id: uid,
        name: String(m.name),
        avatar_url: (m.avatar as string) ?? null,
        role_text: (m.role as string) ?? null,
        tag: (m.tag as string) ?? null,
        pets: arr<Row>(m.pets),
        added_at: Number(m.addedAt ?? Date.now()),
      })),
    "user_id,name"
  );
}

export async function pushChats(account: string): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const list = arr<Row>(readLocal(localKey("petpal-chats", account), []));
  await pushRows(
    "chats",
    list
      .filter((c) => c && c.name)
      .map((c) => ({
        owner_id: uid,
        peer_name: String(c.name),
        peer_avatar: (c.avatar as string) ?? null,
        last_msg: (c.lastMsg as string) ?? null,
        last_time: (c.time as string) ?? null,
        unread: Number(c.unread ?? 0),
        pinned: Boolean(c.pinned),
        is_group: Boolean(c.isGroup),
      })),
    "owner_id,peer_name"
  );
}

export async function pushRescue(): Promise<void> {
  const list = arr<Row>(readLocal("petpal-rescue-requests", []));
  const uid = await currentUid();
  await pushRows(
    "rescue_requests",
    list
      .filter((r) => r && r.kind !== "adoption")
      .map((r) => ({
        client_key: String(r.id),
        publisher_id: uid,
        stype: String(r.species ?? ""),
        location: String(r.location ?? ""),
        desc_text: String(r.desc ?? ""),
        photo_url: (r.photo as string) ?? null,
        contact: (r.contact as string) ?? null,
        status: String(r.status ?? "待处理"),
        created_at: Number(r.createdAt ?? Date.now()),
      })),
    "client_key"
  );
}

/* ---- 健康记录（按宠物分文件，需先知道宠物 id） ---- */
export async function pushHealthRecords(account: string): Promise<void> {
  const uid = await currentUid();
  if (!uid) return;
  const pets = arr<Row>(readLocal(localKey("petpal-pets", account), []));
  const rows: Row[] = [];
  pets.forEach((p) => {
    const petId = String(p.id ?? "");
    if (!petId) return;
    const records = arr<Row>(readLocal(`petpal-health-records-${petId}`, []));
    records.forEach((r) => {
      rows.push({
        owner_id: uid,
        client_key: String(r.id),
        rec_type: String(r.type ?? "care"),
        title: String(r.title ?? ""),
        sub: (r.sub as string) ?? null,
        value: (r.value as string) ?? null,
        ts: Number(r.ts ?? Date.now()),
        pet_client_key: petId,
      });
    });
  });
  await pushRows("health_records", rows, "owner_id,client_key");
}

/* ---------------- 一次性全量迁移 ---------------- */

export type PushSummary = { table: string; ok: boolean };

export async function pushAll(account: string, nickname: string): Promise<PushSummary[]> {
  if (!syncReady()) return [];
  const uid = await currentUid();
  if (!uid) return [];
  const tasks: [string, () => Promise<void>][] = [
    ["pets", () => pushPets(account)],
    ["posts", () => pushPosts(account, nickname)],
    ["shop_products", () => pushProducts()],
    ["shops/rescue_stations", () => pushRoles(account)],
    ["addresses", () => pushAddresses(account)],
    ["cart_items", () => pushCart(account)],
    ["orders", () => pushOrders(account)],
    ["family_members", () => pushFamily(account)],
    ["chats", () => pushChats(account)],
    ["rescue_requests", () => pushRescue()],
    ["health_records", () => pushHealthRecords(account)],
  ];
  const results: PushSummary[] = [];
  for (const [table, run] of tasks) {
    try {
      await run();
      results.push({ table, ok: true });
    } catch {
      results.push({ table, ok: false });
    }
  }
  return results;
}
