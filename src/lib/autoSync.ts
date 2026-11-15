/**
 * 自动同步：本地每次写入后，防抖把对应实体推到 Supabase。
 *
 * 为什么用监听而不是在每个 store 里手写一行：PetPal 有 10+ 个数据层模块，
 * 逐个插入容易漏；这里统一拦 localStorage.setItem，按 key 归类，零侵入。
 * 未配置 .env 时 startAutoSync() 直接返回，浏览器里连补丁都不打。
 */
import { REMOTE_ENABLED } from "./supabase";
import { currentAccount } from "../utils/accountScoped";
import { getCurrentUser } from "../utils/userStore";
import * as remote from "./sync";

const DEBOUNCE = 400;
const timers = new Map<string, number>();

function later(kind: string, fn: () => Promise<unknown>): void {
  const prev = timers.get(kind);
  if (prev) window.clearTimeout(prev);
  timers.set(
    kind,
    window.setTimeout(() => {
      timers.delete(kind);
      void fn();
    }, DEBOUNCE)
  );
}

function route(key: string): void {
  const account = currentAccount();
  const nickname = getCurrentUser()?.nickname ?? "";

  if (key.startsWith("petpal-pets")) later("pets", () => remote.pushPets(account));
  else if (key === "petpal-community-posts") later("posts", () => remote.pushPosts(account, nickname));
  else if (key === "petpal-shop-products") later("products", () => remote.pushProducts());
  else if (key.startsWith("petpal-roles")) later("roles", () => remote.pushRoles(account));
  else if (key.startsWith("petpal-addresses")) later("addresses", () => remote.pushAddresses(account));
  else if (key.startsWith("petpal-mall-cart")) later("cart", () => remote.pushCart(account));
  else if (key.startsWith("petpal-orders")) later("orders", () => remote.pushOrders(account));
  else if (key.startsWith("petpal-family-members")) later("family", () => remote.pushFamily(account));
  else if (key.startsWith("petpal-chats")) later("chats", () => remote.pushChats(account));
  else if (key === "petpal-rescue-requests") later("rescue", () => remote.pushRescue());
  else if (key.startsWith("petpal-health-records")) later("health", () => remote.pushHealthRecords(account));
}

let started = false;

export function startAutoSync(): void {
  if (started || !REMOTE_ENABLED) return;
  started = true;
  const original = Storage.prototype.setItem;
  Storage.prototype.setItem = function patchedSetItem(this: Storage, k: string, v: string) {
    original.call(this, k, v);
    try {
      route(k);
    } catch (err) {
      console.warn("[sync] route failed", err);
    }
  };
  // 控制台手动全量迁移：window.petpalPushAll()
  (window as unknown as { petpalPushAll?: () => Promise<unknown> }).petpalPushAll = () =>
    remote.pushAll(currentAccount(), getCurrentUser()?.nickname ?? "");
}

/** 登录后拉一次远端数据回本地（远端为空时不动本地，避免清掉演示数据） */
export async function hydrateFromRemote(): Promise<void> {
  if (!REMOTE_ENABLED) return;
  const account = currentAccount();
  const changed: boolean[] = [];
  changed.push(await remote.pullPets(account));
  changed.push(await remote.pullPosts());
  changed.push(await remote.pullProducts());
  if (changed.some(Boolean)) window.dispatchEvent(new Event("petpal-remote-hydrated"));
}
