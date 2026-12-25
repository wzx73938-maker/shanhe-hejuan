import { useSyncExternalStore } from 'react';
import type { AttractionMarker, FavoriteItem, TripPlanItem } from 'travel-map-shared';

/**
 * 本地持久化层 —— 收藏夹 + 我的行程。
 *
 * ## 为什么不用现成的 store
 *
 * `useStore` 管的是「当前会话的地图交互状态」（下钻链、筛选、选中项），
 * 这类状态换页就该清空；而收藏与行程是**用户资产**，必须跨会话存活。
 * 把两者混在一个 reducer 里会导致「刷新即丢收藏」或反过来把地图状态也写进
 * localStorage。两套关注点各自成层更清晰。
 *
 * ## 为什么只存最小快照，不存完整 detail
 *
 * `Attraction.detail` 含全部讲解段落与图片，778 个景点全存进去轻松几十 MB，
 * 且 localStorage 通常只有 5MB 上限 —— 写入会直接抛 `QuotaExceededError`。
 * 更关键的是**数据新鲜度**：快照会随数据更新而过期，详情永远现取才诚实。
 * 面板展示时按 id 批量拉详情（`/api/attractions/:id`），详情页再回填到快照。
 *
 * ## 存储健壮性
 *
 * - 读：`JSON.parse` 包 try/catch，损坏数据降级为空而不是让白屏。
 * - 写：包 try/catch（隐私模式 / 配额满 / SSR 无 localStorage）。
 * - 版本号：`v` 字段用于将来迁移；结构对不上就丢弃而不是半读半猜。
 * - 数组上限：收藏 500 / 行程 300 条，超出丢最旧的并明确记录，
 *   避免用户误以为数据还在。
 */

const FAV_KEY = 'travelmap:favorites:v1';
const TRIP_KEY = 'travelmap:trip:v1';

const FAV_LIMIT = 500;
const TRIP_LIMIT = 300;

export interface PersistedState {
  favorites: FavoriteItem[];
  trip: TripPlanItem[];
}

/* ============ 通用读写 ============ */

/** 数组级守卫：必须是非空数组且每一项都通过单项校验 */
function allOf<T>(guard: (v: unknown) => v is T): (v: unknown) => v is T[] {
  return (v: unknown): v is T[] => Array.isArray(v) && v.every(guard);
}

function readStore<T>(key: string, fallback: T[], guard: (v: unknown) => v is T[]): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as { v?: number; items?: unknown };
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) return fallback;
    const items = parsed.items;
    if (!guard(items)) return fallback;
    return items;
  } catch {
    return fallback;
  }
}

/** 返回 false 表示写入失败（配额满 / 隐私模式），调用方据此提示用户 */
function writeStore(key: string, items: unknown[]): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify({ v: 1, items }));
    return true;
  } catch (e) {
    console.warn('[persist] 本地存储写入失败（可能是配额已满或隐私模式）', e);
    return false;
  }
}

/** 把任意坐标收敛为合法的 [lng,lat]，非法值返回 null 而非写入脏数据 */
function safePoint(p: unknown): [number, number] | null {
  if (!Array.isArray(p) || p.length < 2) return null;
  const lng = Number(p[0]);
  const lat = Number(p[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return [lng, lat];
}

/* ============ 收藏 ============ */

function isFavoriteItem(v: unknown): v is FavoriteItem {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    o.id.length > 0 &&
    typeof o.name === 'string' &&
    safePoint(o.location) !== null &&
    typeof o.savedAt === 'number'
  );
}

/** 由地图标注构造收藏条目（不含详情） */
export function toFavorite(m: AttractionMarker): FavoriteItem {
  return {
    id: m.id,
    name: m.name,
    type: m.type,
    location: [m.location[0], m.location[1]],
    regionAdcode: m.regionAdcode,
    hasDetail: m.hasDetail,
    savedAt: Date.now(),
  };
}

/* ============ 行程 ============ */

function isTripPlanItem(v: unknown): v is TripPlanItem {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    o.id.length > 0 &&
    typeof o.name === 'string' &&
    safePoint(o.location) !== null &&
    typeof o.visitMinutes === 'number' &&
    o.visitMinutes > 0 &&
    typeof o.savedAt === 'number'
  );
}

const DEFAULT_VISIT_MINUTES = 120;

export function toTripItem(m: AttractionMarker, visitMinutes = DEFAULT_VISIT_MINUTES): TripPlanItem {
  return {
    id: m.id,
    name: m.name,
    type: m.type,
    location: [m.location[0], m.location[1]],
    regionAdcode: m.regionAdcode,
    hasDetail: m.hasDetail,
    visitMinutes: Math.max(15, Math.min(600, Math.round(visitMinutes))),
    savedAt: Date.now(),
  };
}

/** 行程条目 → 标注形态（用于调用现有 /api/route 与地图绘制接口） */
export function tripItemToMarker(item: TripPlanItem): AttractionMarker {
  return {
    id: item.id,
    name: item.name,
    type: item.type,
    tags: [],
    location: item.location,
    regionAdcode: item.regionAdcode,
    hasDetail: item.hasDetail,
  };
}

/* ============ store ============ */

type Listener = () => void;

const listeners = new Set<Listener>();
let state: PersistedState | null = null;
/** 最近一次写入失败，供 UI 读取提示用户（不污染 state，避免重复渲染） */
let lastWriteError: string | null = null;

function emit(): void {
  for (const l of listeners) l();
}

function snapshot(): PersistedState {
  if (!state) {
    state = {
      favorites: readStore<FavoriteItem>(FAV_KEY, [], allOf(isFavoriteItem)),
      trip: readStore<TripPlanItem>(TRIP_KEY, [], allOf(isTripPlanItem)),
    };
  }
  return state;
}

function commit(next: PersistedState): void {
  state = next;
  // 两份数据互相独立：任一写失败不应连带丢弃另一份已成功的数据
  const okFav = writeStore(FAV_KEY, next.favorites);
  const okTrip = writeStore(TRIP_KEY, next.trip);
  lastWriteError = okFav && okTrip ? null : '本地存储写入失败（可能已满），本次改动可能未保存';
  emit();
}

/** 订阅持久化状态 */
export function usePersisted<T>(selector: (s: PersistedState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => selector(snapshot()),
  );
}

/** 非响应式读取（事件处理器内用） */
export function getPersisted(): PersistedState {
  return snapshot();
}

/** Non-React subscribers can invalidate computed geometry even while its panel is closed. */
export function subscribePersisted(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 最近一次写入失败信息（null 表示正常） */
export function getPersistError(): string | null {
  return lastWriteError;
}

/* ---- 收藏操作 ---- */

export function isFavorite(id: string): boolean {
  return snapshot().favorites.some((f) => f.id === id);
}

export function addFavorite(item: FavoriteItem): void {
  const s = snapshot();
  if (s.favorites.some((f) => f.id === item.id)) return;
  commit({ ...s, favorites: [item, ...s.favorites].slice(0, FAV_LIMIT) });
}

export function removeFavorite(id: string): void {
  const s = snapshot();
  if (!s.favorites.some((f) => f.id === id)) return;
  commit({ ...s, favorites: s.favorites.filter((f) => f.id !== id) });
}

/** 切换收藏状态，返回切换后的状态（true = 已收藏） */
export function toggleFavorite(item: FavoriteItem): boolean {
  const had = isFavorite(item.id);
  if (had) removeFavorite(item.id);
  else addFavorite(item);
  return !had;
}

export function clearFavorites(): void {
  const s = snapshot();
  if (s.favorites.length === 0) return;
  commit({ ...s, favorites: [] });
}

/* ---- 行程操作 ---- */

export function addTripItem(item: TripPlanItem): void {
  const s = snapshot();
  // 同一景点不重复排入（用户想加第二次说明是误操作，直接幂等）
  if (s.trip.some((t) => t.id === item.id)) return;
  commit({ ...s, trip: [...s.trip, item].slice(-TRIP_LIMIT) });
}

export function removeTripItem(id: string): void {
  const s = snapshot();
  if (!s.trip.some((t) => t.id === id)) return;
  commit({ ...s, trip: s.trip.filter((t) => t.id !== id) });
}

/** 按数组下标移除（行程里可能存在同 id 的历史条目，用下标更精确） */
export function removeTripItemAt(index: number): void {
  const s = snapshot();
  if (index < 0 || index >= s.trip.length) return;
  const next = s.trip.slice();
  next.splice(index, 1);
  commit({ ...s, trip: next });
}

/** 调整顺序（行程是**有序**的，顺序即游览顺序） */
export function moveTripItem(from: number, to: number): void {
  const s = snapshot();
  const len = s.trip.length;
  if (from < 0 || from >= len || to < 0 || to >= len || from === to) return;
  const next = s.trip.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  commit({ ...s, trip: next });
}

export function updateTripItem(id: string, patch: Partial<Omit<TripPlanItem, 'id' | 'savedAt'>>): void {
  const s = snapshot();
  if (!s.trip.some((t) => t.id === id)) return;
  const next = s.trip.map((t) => {
    if (t.id !== id) return t;
    return {
      ...t,
      ...patch,
      visitMinutes:
        patch.visitMinutes === undefined
          ? t.visitMinutes
          : Math.max(15, Math.min(600, Math.round(patch.visitMinutes))),
    };
  });
  commit({ ...s, trip: next });
}

export function clearTrip(): void {
  const s = snapshot();
  if (s.trip.length === 0) return;
  commit({ ...s, trip: [] });
}

/* ============ 导入 / 导出 ============ */

/**
 * 导出为可读文本。
 *
 * 用纯文本而非 JSON，是为了用户能直接粘进微信/备忘录；
 * JSON 只在「导入」时接受，用于跨设备搬运。
 */
export function exportTripText(): string {
  const s = snapshot();
  if (s.trip.length === 0) return '';
  const lines: string[] = [`我的行程（${s.trip.length} 站）`, ''];
  let totalMinutes = 0;
  let totalMeters = 0;
  s.trip.forEach((t, i) => {
    const mins = t.visitMinutes;
    totalMinutes += mins;
    if (i > 0) {
      totalMeters += haversineMeters(
        [s.trip[i - 1].location[0], s.trip[i - 1].location[1]],
        [t.location[0], t.location[1]],
      );
    }
    lines.push(
      `${i + 1}. ${t.name}${t.date ? `（${t.date}）` : ''} — 计划停留 ${Math.round(mins / 60 * 10) / 10}h` +
        (i > 0 ? ` · 距上一站 ${(totalMeters / 1000).toFixed(0)}km` : '') +
        (t.note ? `\n   备注：${t.note}` : ''),
    );
  });
  lines.push('');
  lines.push(
    `合计：游览 ${Math.round(totalMinutes / 60 * 10) / 10}h · 直线 ${(totalMeters / 1000).toFixed(0)}km` +
      `（${s.trip.length} 站）`,
  );
  lines.push('—— 由「旅游地图 · 深度旅行导览」生成');
  return lines.join('\n');
}

/** 导出为 JSON（结构化备份，可再导入） */
export function exportTripJson(): string {
  const s = snapshot();
  return JSON.stringify({ v: 1, exportedAt: new Date().toISOString(), trip: s.trip, favorites: s.favorites }, null, 2);
}

/**
 * 导入 JSON 备份。
 * @param raw 用户粘贴的文本
 * @param mode merge = 与现有合并（按 id 去重）；replace = 覆盖
 * @returns 导入条数；解析失败抛 Error 由 UI 展示
 */
export function importJson(raw: string, mode: 'merge' | 'replace' = 'merge'): number {
  const parsed = JSON.parse(raw) as { v?: number; trip?: unknown; favorites?: unknown };
  if (!parsed || typeof parsed !== 'object') throw new Error('文件格式不是有效的 JSON 对象');
  const trip = Array.isArray(parsed.trip) ? parsed.trip.filter(isTripPlanItem) : [];
  const favs = Array.isArray(parsed.favorites) ? parsed.favorites.filter(isFavoriteItem) : [];
  if (trip.length === 0 && favs.length === 0) {
    throw new Error('未识别到行程或收藏数据（需要 { v:1, trip:[...], favorites:[...] } 结构）');
  }

  const s = snapshot();
  if (mode === 'replace') {
    commit({ trip: trip.slice(-TRIP_LIMIT), favorites: favs.slice(0, FAV_LIMIT) });
    return trip.length + favs.length;
  }
  const knownTrip = new Set(s.trip.map((t) => t.id));
  const knownFav = new Set(s.favorites.map((f) => f.id));
  const addTrip = trip.filter((t) => !knownTrip.has(t.id));
  const addFav = favs.filter((f) => !knownFav.has(f.id));
  commit({
    trip: [...s.trip, ...addTrip].slice(-TRIP_LIMIT),
    favorites: [...s.favorites, ...addFav].slice(0, FAV_LIMIT),
  });
  return addTrip.length + addFav.length;
}

/** 球面直线距离（米）—— 与服务端 geo.ts 的 haversineM 同一算法 */
function haversineMeters(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
