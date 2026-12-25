import { withSharecode } from '../utils/sharecode';
import { createRegionRequestCache } from './regionRequestCache';
import type {
  ApiListResponse,
  Attraction,
  AttractionFilter,
  AttractionMarker,
  DistanceResult,
  NearbyAttraction,
  ProvinceInfo,
  Region,
  RouteMode,
  RouteRecommendation,
  RouteResult,
  RouteTheme,
  TownProfile,
  Village,
} from 'travel-map-shared';

/**
 * 前端 API 客户端 —— 所有请求走后端（密钥不落前端）。
 */
const BASE = '/api';
const regionRequests = createRegionRequestCache();

/**
 * 请求超时兜底。原生 fetch 在网络中断、后端未起、连接被中间层挂住时
 * 可能长时间不返回，界面就会永远停在 loading（用户以为"卡死了"）。
 * 20 秒是"明显异常"与"确实很慢"之间的分界，正常请求远低于此。
 */
const REQUEST_TIMEOUT_MS = 20_000;

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const timer = new AbortController();
  const t = setTimeout(() => timer.abort(), REQUEST_TIMEOUT_MS);
  const external = init.signal ?? undefined;
  const anyFn = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  // 有外部 signal（组件卸载/切换目标时主动取消）时合成一个，两条取消路径都生效
  const signal = external && typeof anyFn === 'function' ? anyFn([external, timer.signal]) : (external ?? timer.signal);
  try {
    return await fetch(url, { ...init, signal });
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'AbortError' || name === 'TimeoutError') {
      // 调用方自己取消的不该报"超时"
      if (external?.aborted) throw e;
      throw new Error('请求超时，请检查网络后重试');
    }
    throw e;
  } finally {
    clearTimeout(t);
  }
}

function get<T>(path: string, cacheRegion = false): Promise<T> {
  // Include the final share-code URL: data from one shared session must not
  // satisfy another session's request. Mutable/live endpoints opt out below.
  const url = withSharecode(`${BASE}${path}`);
  const load = async (): Promise<T> => {
    const res = await fetchWithTimeout(url);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error((body as { message?: string }).message || `请求失败: ${res.status}`);
    }
    return (await res.json()) as T;
  };
  return cacheRegion ? regionRequests.get(url, load) : load();
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetchWithTimeout(withSharecode(`${BASE}${path}`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { message?: string }).message || `请求失败: ${res.status}`);
  }
  return (await res.json()) as T;
}

export const api = {
  getRootRegion: () => get<Region>('/regions/root', true),
  getProvinces: () => get<ApiListResponse<Region>>('/regions/provinces', true),
  getNeighbors: () =>
    get<{ items: { name: string; coordinates: unknown }[] }>('/regions/neighbors', true),
  /**
   * 取子级行政区。
   * `pointOnly` 表示返回的是「中心点 + 半径」而非行政边界 —— 区县及以下层级
   * （乡镇/村）DataV 不提供边界，服务端据此标记。前端必须读这个字段来决定
   * 渲染分支，不要用 `items[0].level === 'town'` 之类的启发式猜测：
   * 那样会把「渲染分支」耦合到「数据首元素的 level 字段」上，
   * 且当某区县恰好没有乡镇时��误走到面状分支去请求不存在的边界。
   */
  getChildren: (adcode: string) =>
    get<ApiListResponse<Region> & { pointOnly: boolean }>(`/regions/${adcode}/children`, true),
  getBoundary: (adcode: string) =>
    get<{ boundary: object }>(`/regions/${adcode}/boundary`, true),
  getVillages: (townAdcode: string) =>
    get<ApiListResponse<Village>>(`/regions/villages/${townAdcode}`, true),
  getAncestors: (adcode: string) =>
    get<{ chain: Region[] }>(`/regions/${adcode}/ancestors`, true),
  getTownProfile: (adcode: string) =>
    get<TownProfile>(`/regions/towns/${adcode}`),

  /**
   * 取某区县下所有乡镇的**示意范围**（Voronoi 分区）。
   *
   * ⚠️ `approximate: true` 表示这不是真实行政边界 —— DataV 不提供乡镇级边界，
   * 由中心点按最近邻划分生成。前端须据此向用户明示。
   */
  getTownAreas: (districtAdcode: string) =>
    get<{
      items: {
        adcode: string;
        name: string;
        /** 闭合环 */
        ring: [number, number][];
        center: [number, number];
        areaKm2: number;
      }[];
      total: number;
      districtAdcode: string;
      approximate: boolean;
      note: string;
    }>(`/regions/${districtAdcode}/town-areas`, true),

  getProvinceInfo: (adcode: string) => get<ProvinceInfo>(`/provinces/${adcode}`),

  getAttractions: (filter: AttractionFilter) => {
    const params = new URLSearchParams();
    if (filter.regionAdcode) params.set('regionAdcode', filter.regionAdcode);
    if (filter.types?.length) params.set('types', filter.types.join(','));
    if (filter.tags?.length) params.set('tags', filter.tags.join(','));
    const qs = params.toString();
    return get<ApiListResponse<AttractionMarker>>(`/attractions${qs ? `?${qs}` : ''}`);
  },
  getAttraction: (id: string) => get<Attraction>(`/attractions/${id}`),
  /** 编辑精选（发现侧栏三组图文卡片） */
  getFeatured: (regionAdcode?: string) =>
    get<{
      groups: {
        key: string;
        title: string;
        subtitle: string;
        items: {
          id: string;
          name: string;
          type: string;
          tags: string[];
          city: string;
          image: string | null;
          playMinutes: number;
          location: [number, number];
        }[];
      }[];
    }>(`/attractions/featured${regionAdcode ? `?regionAdcode=${regionAdcode}` : ''}`),

  /**
   * 附近景点（直线距离升序）。
   *
   * 服务端用 haversine 全量线性扫描 —— 数据集只有数百条，引入空间索引
   * 只会增加维护成本却换不到可观测的收益。
   *
   * ⚠️ `distanceKind` 恒为 `'straight'`：这不是路径距离，别当导航用。
   */
  getNearby: (center: [number, number], opts?: { radiusKm?: number; limit?: number; exclude?: string }) => {
    const [lng, lat] = center;
    const q = new URLSearchParams({ lng: String(lng), lat: String(lat) });
    if (opts?.radiusKm !== undefined) q.set('radiusKm', String(opts.radiusKm));
    if (opts?.limit !== undefined) q.set('limit', String(opts.limit));
    if (opts?.exclude) q.set('exclude', opts.exclude);
    return get<{
      items: NearbyAttraction[];
      total: number;
      center: [number, number];
      radiusKm: number;
      distanceKind: 'straight';
      truncated: boolean;
    }>(`/attractions/nearby?${q.toString()}`);
  },

  /* ============ 路线推荐 ============ */

  /** 可用兴趣主题 */
  getRouteThemes: () => get<{ items: RouteTheme[]; total: number }>('/recommend/themes'),

  /**
   * 生成分日行程。
   * 纯本地计算（Knapsack + 2-opt），不消耗高德配额，因此无需限流。
   */
  recommendRoute: (params: {
    themes?: string[];
    types?: string[];
    region?: string;
    start?: [number, number];
    hoursPerDay?: number;
    days?: number;
    mode?: string;
    maxStops?: number;
  }) => {
    const q = new URLSearchParams();
    if (params.themes?.length) q.set('themes', params.themes.join(','));
    if (params.types?.length) q.set('types', params.types.join(','));
    if (params.region) q.set('region', params.region);
    if (params.start) {
      q.set('lng', String(params.start[0]));
      q.set('lat', String(params.start[1]));
    }
    if (params.hoursPerDay !== undefined) q.set('hours', String(params.hoursPerDay));
    if (params.days !== undefined) q.set('days', String(params.days));
    if (params.mode) q.set('mode', params.mode);
    if (params.maxStops !== undefined) q.set('maxStops', String(params.maxStops));
    const qs = q.toString();
    return get<RouteRecommendation>(`/recommend/plan${qs ? `?${qs}` : ''}`);
  },

  /** 全局搜索（行政区/乡镇/景点），返回定位候选 */
  search: (q: string) =>
    get<{
      items: {
        kind: 'province' | 'city' | 'district' | 'town' | 'attraction';
        name: string;
        target: string;
        center: [number, number];
        type?: string;
        parent?: string;
      }[];
      total: number;
    }>(`/search?q=${encodeURIComponent(q)}&limit=12`),

  route: (origin: [number, number], destination: [number, number], mode: RouteMode, city1?: string, city2?: string, signal?: AbortSignal) =>
    post<RouteResult>('/route', { origin, destination, mode, city1, city2 }, signal),
  distance: (origin: [number, number], destination: [number, number]) =>
    post<DistanceResult>('/distance', { origin, destination }),

  health: () =>
    get<{ ok: boolean; mock: boolean; amapJsAvailable: boolean; amapJsKey: string | null }>('/health'),
};
