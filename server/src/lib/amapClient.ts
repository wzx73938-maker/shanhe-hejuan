import { config } from '../config.js';
import type { DistanceResult, RouteMode, RouteResult } from 'travel-map-shared';

/**
 * 高德 Web 服务客户端 —— 所有对高德的请求统一经此封装。
 * key 仅来自服务端 config，绝不透出。
 */

interface AmapRouteResponse {
  status: '1' | '0';
  info: string;
  infocode?: string;
  route?: {
    paths?: Array<{
      distance?: unknown;
      duration?: unknown;
      cost?: { duration?: unknown } | null;
      steps?: Array<{ polyline?: string; instruction?: string }>;
      polyline?: string;
    }>;
    transits?: Array<{
      cost: string;
      duration: string;
      walking_distance?: string;
      segments?: unknown[];
    }>;
  };
}

interface AmapDistanceResponse {
  status: '1' | '0';
  info: string;
  results?: Array<{ distance: string; duration: string }>;
}

/** 将 [lng,lat] 转为高德 origin/destination 参数串 */
export function lngLatToAmap(coord: [number, number]): string {
  return `${coord[0]},${coord[1]}`;
}

/** 汇总 polyline：把各 step 的 polyline 拼接为完整轨迹串 */
function mergePolyline(steps?: Array<{ polyline?: string }>): string | undefined {
  if (!steps || steps.length === 0) return undefined;
  const parts = steps
    .map((s) => s.polyline)
    .filter((p): p is string => !!p);
  if (parts.length === 0) return undefined;
  return parts.join(';');
}

/** Reject incomplete provider metrics rather than serializing NaN as JSON null. */
function routeMetric(value: unknown, label: string): number {
  const numeric = typeof value === 'number' ? value
    : typeof value === 'string' && /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())
      ? Number(value.trim()) : NaN;
  if (!Number.isFinite(numeric) || numeric < 0) {
    throw new Error(`${label}缺失或无效（应为有限非负数字）`);
  }
  return numeric;
}

function pathMetrics(path: NonNullable<NonNullable<AmapRouteResponse['route']>['paths']>[number], mode: string) {
  // v5 places duration under cost. Only an absent v5 field falls back to the legacy response.
  const duration = path.cost?.duration !== undefined ? path.cost.duration : path.duration;
  return {
    distance: routeMetric(path.distance, `高德${mode}路径返回的距离`),
    duration: routeMetric(duration, `高德${mode}路径返回的耗时`),
  };
}

async function amapGet(path: string, params: Record<string, string | number>) {
  const url = new URL(`${config.amapHost}${path}`);
  url.searchParams.set('key', config.amapWebKey);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

  const res = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`AMap HTTP ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

/** 驾车路径（含轨迹 polyline） */
export async function driving(origin: [number, number], destination: [number, number]): Promise<RouteResult> {
  const data = (await amapGet('/v5/direction/driving', {
    origin: lngLatToAmap(origin),
    destination: lngLatToAmap(destination),
    show_fields: 'cost,polyline,steps',
    strategy: '0',
  })) as unknown as AmapRouteResponse;

  if (data.status !== '1' || !data.route?.paths?.length) {
    throw new Error(`高德驾车路径失败: ${data.info}`);
  }
  const p = data.route.paths[0];
  const metrics = pathMetrics(p, '驾车');
  return {
    mode: 'driving',
    origin,
    destination,
    ...metrics,
    polyline: p.polyline || mergePolyline(p.steps),
    isMock: false,
  };
}

/** 骑行路径 */
export async function bicycling(origin: [number, number], destination: [number, number]): Promise<RouteResult> {
  const data = (await amapGet('/v5/direction/bicycling', {
    origin: lngLatToAmap(origin),
    destination: lngLatToAmap(destination),
    show_fields: 'cost,polyline,steps',
  })) as unknown as AmapRouteResponse;

  if (data.status !== '1' || !data.route?.paths?.length) {
    throw new Error(`高德骑行路径失败: ${data.info}`);
  }
  const p = data.route.paths[0];
  const metrics = pathMetrics(p, '骑行');
  return {
    mode: 'bicycling',
    origin,
    destination,
    ...metrics,
    polyline: p.polyline || mergePolyline(p.steps),
    isMock: false,
  };
}

/**
 * 铁路/高铁：无独立接口，经公交/换乘接口的 railway 字段获取。
 * city1/city2 使用城市 adcode 前 4 位（城市编码），同城填相同值。
 */
export async function railway(
  origin: [number, number],
  destination: [number, number],
  city1: string,
  city2: string,
): Promise<RouteResult> {
  const data = (await amapGet('/v5/direction/transit/integrated', {
    origin: lngLatToAmap(origin),
    destination: lngLatToAmap(destination),
    city1,
    city2,
    show_fields: 'polyline',
  })) as unknown as AmapRouteResponse;

  if (data.status !== '1' || !data.route?.transits?.length) {
    throw new Error(`高德公交/铁路路径失败: ${data.info}`);
  }
  const t = data.route.transits[0];
  // 铁路接口不返回总里程，distance 用球面直线距离 × 铁路里程系数近似；
  // 若返回 walking_distance 则作为换乘步行距离单独提示。
  const straightKm = haversineKm(origin, destination);
  const distance = Math.round(straightKm * 1000 * 1.18);
  return {
    mode: 'railway',
    origin,
    destination,
    distance,
    duration: Number(t.duration),
    transit: `预计花费 ${t.cost} 元，含换乘${Number(t.walking_distance) > 0 ? `，步行 ${Math.round(Number(t.walking_distance) / 100) / 10} 公里` : ''}`,
    isMock: false,
  };
}

/** 球面距离（公里） */
function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 轻量测距 v3/distance */
export async function measureDistance(
  origin: [number, number],
  destination: [number, number],
): Promise<DistanceResult> {
  const data = (await amapGet('/v3/distance', {
    origins: lngLatToAmap(origin),
    destination: lngLatToAmap(destination),
    type: '1', // 驾车行驶距离
  })) as unknown as AmapDistanceResponse;

  if (data.status !== '1' || !data.results?.length) {
    throw new Error(`高德测距失败: ${data.info}`);
  }
  const r = data.results[0];
  return {
    distance: Number(r.distance),
    duration: Number(r.duration),
    mode: 'driving',
    isMock: false,
  };
}

/** 统一分派：根据 mode 调用对应接口 */
export async function routeByMode(
  mode: RouteMode,
  origin: [number, number],
  destination: [number, number],
  city1: string,
  city2: string,
): Promise<RouteResult> {
  switch (mode) {
    case 'driving':
      return driving(origin, destination);
    case 'bicycling':
      return bicycling(origin, destination);
    case 'railway':
      return railway(origin, destination, city1, city2);
    default:
      throw new Error(`不支持的交通方式: ${mode}`);
  }
}
