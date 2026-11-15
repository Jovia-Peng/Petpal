// 商品数据层：商城商品的唯一数据源（增删改查都走这里）
//
// 存储：localStorage 全局池 petpal-shop-products（与 roleStore 共用同一个 key，
//       已接 supabase 时由 autoSync 自动推到 shop_products 表）。
// 组成：
//   - 官方种子商品（MALL_ITEMS，首次访问自动入库，owner = "official"）
//   - 商家发布商品（owner = 商家账号）
// 任何页面要展示商品都从 listProducts / getProduct 取，不再直接读 MALL_ITEMS。
import { MALL_ITEMS } from "./serviceData";
import type { ShopProduct } from "./roleStore";
import { SHOP_UPDATE_EVENT } from "./roleStore";

const KEY = "petpal-shop-products";
export const OFFICIAL_OWNER = "official";
export const OFFICIAL_SHOP_NAME = "PetPal 官方优选";

/** 商品展示视图（页面只依赖这一层，与存储结构解耦） */
export type ProductView = {
  id: string;
  title: string;
  img: string;
  /** 展示价：¥11.50 */
  priceText: string;
  /** 数值价：11.5 */
  priceNum: number;
  /** 卖点 / 描述 */
  desc: string;
  stock: number;
  category: string;
  shopName: string;
  owner: string;
  source: "official" | "merchant";
  status: "on" | "off";
};

/** 编辑商品时可改的字段 */
export type ProductPatch = {
  name?: string;
  price?: number;
  stock?: number;
  category?: string;
  desc?: string;
  image?: string;
  status?: "on" | "off";
};

function read(): ShopProduct[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? (arr as ShopProduct[]) : [];
  } catch {
    return [];
  }
}

function write(list: ShopProduct[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new Event(SHOP_UPDATE_EVENT));
  } catch {
    /* ignore */
  }
}

function guessCategory(title: string): string {
  if (/爬虫|饲养盒|鹦鹉|蜘蛛|蝎子|异宠/.test(title)) return "异宠专营";
  if (/粮|罐头|零食|冻干|主食/.test(title)) return "宠物食品";
  return "宠物用品";
}

function parsePrice(text: string): number {
  return parseFloat(String(text).replace(/[^\d.]/g, "")) || 0;
}

/** 官方种子商品（MALL_ITEMS → 可入库的商品行） */
function seedRows(): ShopProduct[] {
  return MALL_ITEMS.map((m, i) => ({
    id: "OFFICIAL-" + String(i + 1).padStart(2, "0"),
    owner: OFFICIAL_OWNER,
    ownerName: OFFICIAL_SHOP_NAME,
    shopName: OFFICIAL_SHOP_NAME,
    name: m.title,
    price: parsePrice(m.price),
    stock: 999,
    category: guessCategory(m.title),
    desc: m.sales,
    image: m.img,
    status: "on" as const,
    createdAt: 1700000000000 + i,
  }));
}

/**
 * 首次访问把官方商品写进池里；商家商品原样保留。
 * 幂等：已经有官方商品就不重复插入。
 */
export function ensureOfficialSeed(): ShopProduct[] {
  const list = read();
  if (list.some((p) => p.owner === OFFICIAL_OWNER)) return list;
  const merged = [...seedRows(), ...list];
  write(merged);
  return merged;
}

function toView(p: ShopProduct): ProductView {
  return {
    id: p.id,
    title: p.name,
    img: p.image || "",
    priceText: "¥" + Number(p.price || 0).toFixed(2),
    priceNum: Number(p.price || 0),
    desc: p.desc || "",
    stock: p.stock,
    category: p.category || "",
    shopName: p.shopName || "",
    owner: p.owner,
    source: p.owner === OFFICIAL_OWNER ? "official" : "merchant",
    status: p.status === "off" ? "off" : "on",
  };
}

/** 商品列表（默认含官方 + 商家在售；可按 owner / 关键词 / 状态筛） */
export function listProducts(opts?: {
  owner?: string;
  keyword?: string;
  /** true 时包含已下架商品（后台管理用） */
  allStatus?: boolean;
}): ProductView[] {
  let list = ensureOfficialSeed();
  if (opts?.owner) list = list.filter((p) => p.owner === opts.owner);
  if (!opts?.allStatus) list = list.filter((p) => p.status !== "off");
  const kw = (opts?.keyword || "").trim();
  if (kw) {
    const low = kw.toLowerCase();
    list = list.filter(
      (p) =>
        p.name.toLowerCase().includes(low) ||
        (p.category || "").toLowerCase().includes(low) ||
        (p.desc || "").toLowerCase().includes(low)
    );
  }
  return list.map(toView);
}

/** 按 id 或商品名取单件（详情页用） */
export function getProduct(key: string): ProductView | null {
  if (!key) return null;
  const list = ensureOfficialSeed();
  const p = list.find((x) => x.id === key) || list.find((x) => x.name === key);
  if (!p || p.status === "off") return null;
  return toView(p);
}

/** 新增商品（商家后台发布走 roleStore.addProduct；这里给其它入口用） */
export function createProduct(data: {
  owner: string;
  ownerName: string;
  shopName: string;
  name: string;
  price: number;
  stock: number;
  category: string;
  desc: string;
  image?: string;
}): ProductView {
  const list = ensureOfficialSeed();
  const row: ShopProduct = {
    id: "SKU" + Date.now(),
    owner: data.owner,
    ownerName: data.ownerName,
    shopName: data.shopName,
    name: data.name,
    price: data.price,
    stock: data.stock,
    category: data.category,
    desc: data.desc,
    image: data.image,
    status: "on",
    createdAt: Date.now(),
  };
  write([row, ...list]);
  return toView(row);
}

/** 修改商品（名称 / 价格 / 库存 / 类目 / 描述 / 图片 / 上下架） */
export function updateProduct(id: string, patch: ProductPatch): ProductView | null {
  const list = ensureOfficialSeed();
  const idx = list.findIndex((p) => p.id === id);
  if (idx < 0) return null;
  const next: ShopProduct = { ...list[idx] };
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.price !== undefined) next.price = patch.price;
  if (patch.stock !== undefined) next.stock = patch.stock;
  if (patch.category !== undefined) next.category = patch.category;
  if (patch.desc !== undefined) next.desc = patch.desc;
  if (patch.image !== undefined) next.image = patch.image;
  if (patch.status !== undefined) next.status = patch.status;
  list[idx] = next;
  write(list);
  return toView(next);
}

/** 删除商品 */
export function deleteProduct(id: string): void {
  const list = ensureOfficialSeed();
  write(list.filter((p) => p.id !== id));
}

/** 上下架切换 */
export function toggleProductStatus(id: string): "on" | "off" | null {
  const list = ensureOfficialSeed();
  const p = list.find((x) => x.id === id);
  if (!p) return null;
  const nextStatus: "on" | "off" = p.status === "on" ? "off" : "on";
  p.status = nextStatus;
  write(list);
  return nextStatus;
}

/** 商品总数（含上下架），供后台统计 */
export function countByOwner(owner: string): { total: number; on: number } {
  const list = ensureOfficialSeed().filter((p) => p.owner === owner);
  return { total: list.length, on: list.filter((p) => p.status === "on").length };
}
