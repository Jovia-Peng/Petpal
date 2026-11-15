// 统一「返回」行为：优先回到用户实际来过的上一页，没有站内历史时才用兜底路由。
//
// 之前的写法是 navigate(from || "/mine")：只要从地址栏直接进入、或来源页没写 state.from，
// 就会被固定跳到兜底页，用户从哪进来的感知就断了。
// 这里改成基于 React Router 维护的 history.state.idx 判断是否真的存在上一页：
//   idx > 0 → 有站内历史，navigate(-1) 退回真正的上一页（含 back/forward 语义）
//   idx == 0 → 首条记录（深链/新标签页打开），退回兜底页避免原地转圈
import type { NavigateFunction } from "react-router";

export function canGoBack(): boolean {
  try {
    const state = window.history.state as { idx?: number } | null;
    return typeof state?.idx === "number" && state.idx > 0;
  } catch {
    return false;
  }
}

export function goBackSmart(navigate: NavigateFunction, fallback: string): void {
  if (canGoBack()) {
    navigate(-1);
    return;
  }
  // replace：避免把兜底页压进历史，再次点返回不会回到当前页
    navigate(fallback, { replace: true });
}
