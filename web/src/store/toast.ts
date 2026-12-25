import { useSyncExternalStore } from 'react';

/**
 * 全局轻提示（toast）。
 *
 * 为什么自己写而不是引入 UI 库：本项目只有 3 个依赖且强调离线可用，
 * 一个 toast 撑不起一个新包的体积与供应链成本。
 *
 * 关键设计：
 * - `key` 稳定 id：同一条提示重复触发时只更新时间戳，不新增节点，
 *   避免连点按钮刷屏。
 * - 自动消失：`duration` 到期后移除，组件卸载即自动清理定时器。
 * - `role="status"` + `aria-live="polite"`：屏幕阅读器能读到，
 *   不会打断当前朗读（对比 `alert` 会强抢）。
 */

export type ToastKind = 'info' | 'ok' | 'err';

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

type Listener = () => void;

let toasts: Toast[] = [];
let seq = 0;
const listeners = new Set<Listener>();

function emit(): void {
  for (const l of listeners) l();
}

const timers = new Map<number, ReturnType<typeof setTimeout>>();

function push(text: string, kind: ToastKind, duration: number): number {
  // 同文案同类型：复用已有节点并重置倒计时，避免连点刷屏
  const existing = toasts.find((t) => t.text === text && t.kind === kind);
  const id = existing ? existing.id : ++seq;
  if (!existing) {
    toasts = [...toasts, { id, text, kind }];
    // 最多同时 3 条，超出丢最早的（用户无需回看历史提示）
    if (toasts.length > 3) {
      const dropped = toasts[0];
      toasts = toasts.slice(1);
      const t = timers.get(dropped.id);
      if (t) {
        clearTimeout(t);
        timers.delete(dropped.id);
      }
    }
  }
  emit();

  const prev = timers.get(id);
  if (prev) clearTimeout(prev);
  timers.set(id, setTimeout(() => dismiss(id), duration));
  return id;
}

export function dismiss(id: number): void {
  const t = timers.get(id);
  if (t) {
    clearTimeout(t);
    timers.delete(id);
  }
  toasts = toasts.filter((x) => x.id !== id);
  emit();
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => toasts,
  );
}

export const toast = {
  info: (text: string, duration = 2600) => push(text, 'info', duration),
  ok: (text: string, duration = 2200) => push(text, 'ok', duration),
  err: (text: string, duration = 4200) => push(text, 'err', duration),
};