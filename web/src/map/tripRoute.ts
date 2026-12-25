import type { RouteResult, TripPlanItem } from 'travel-map-shared';

export type TripRouteMode = 'driving' | 'bicycling';
export type TripRouteStop = Pick<TripPlanItem, 'id' | 'name' | 'location' | 'regionAdcode'>;
export interface TripRouteLeg {
  fromIndex: number;
  toIndex: number;
  coordinates: [number, number][];
  distance: number;
  duration: number;
  isMock: boolean;
  approximate: boolean;
}
export interface TripRoutePlan {
  signature: string;
  mode: TripRouteMode;
  stops: TripRouteStop[];
  legs: TripRouteLeg[];
  distance: number;
  duration: number;
  isMock: boolean;
  approximate: boolean;
  bounds: [[number, number], [number, number]];
}
export interface TripRouteState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  plan: TripRoutePlan | null;
  error: string | null;
  progress: { completed: number; total: number };
  signature: string | null;
  focusSeq: number;
}
export const MAX_TRIP_ROUTE_STOPS = 20;

/** Only changes to stops/order/coordinates invalidate road geometry. Notes and visits do not. */
export function tripRouteSignature(stops: readonly TripRouteStop[]): string {
  return JSON.stringify(stops.map(s => [s.id, s.name, s.location, s.regionAdcode]));
}

function isPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 &&
    Number.isFinite(value[0]) && Number.isFinite(value[1]) &&
    value[0] >= -180 && value[0] <= 180 && value[1] >= -90 && value[1] <= 90;
}

/** Reject an invalid entire polyline instead of silently joining over a broken coordinate. */
export function parseTripPolyline(polyline?: string): [number, number][] | null {
  if (!polyline || typeof polyline !== 'string') return null;
  const points: [number, number][] = [];
  for (const part of polyline.split(';')) {
    const pair = part.split(',');
    if (pair.length !== 2 || pair.some(s => !s.trim())) return null;
    const point = pair.map(Number);
    if (!isPoint(point)) return null;
    points.push(point);
  }
  return points.length >= 2 ? points : null;
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('路线生成已取消', 'AbortError');
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  assertNotAborted(signal);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      reject(new DOMException('路线生成已取消', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

export type TripRouteRequest = (
  origin: [number, number], destination: [number, number], mode: TripRouteMode,
  city1?: string, city2?: string, signal?: AbortSignal,
) => Promise<RouteResult>;

/** Calculate each consecutive leg; never close the route or silently omit a selected stop. */
export async function buildTripRoute(
  items: readonly TripRouteStop[], mode: TripRouteMode, requestRoute: TripRouteRequest,
  options: { signal?: AbortSignal; onProgress?: (completed: number, total: number) => void; delayMs?: number } = {},
): Promise<TripRoutePlan> {
  if (items.length < 2) throw new Error('请先加入至少 2 个景点，再生成地图路线');
  if (items.length > MAX_TRIP_ROUTE_STOPS) throw new Error(`一次最多连接 ${MAX_TRIP_ROUTE_STOPS} 个景点，请先精简行程`);
  if (mode !== 'driving' && mode !== 'bicycling') throw new Error('请选择自驾或骑行');
  const stops: TripRouteStop[] = items.map((s, i) => {
    if (!isPoint(s.location)) throw new Error(`第 ${i + 1} 站「${s.name}」坐标无效，请移除后重新加入`);
    return { id: s.id, name: s.name, location: [...s.location], regionAdcode: s.regionAdcode };
  });
  const { signal } = options;
  assertNotAborted(signal);
  const legs: TripRouteLeg[] = [];
  const total = stops.length - 1;
  options.onProgress?.(0, total);
  for (let i = 0; i < total; i++) {
    // The existing server route endpoint permits 2 requests/second.
    if (i > 0) await pause(options.delayMs ?? 550, signal);
    assertNotAborted(signal);
    const from = stops[i], to = stops[i + 1];
    let result: RouteResult;
    try {
      result = await requestRoute(from.location, to.location, mode,
        from.regionAdcode?.slice(0, 4) || undefined, to.regionAdcode?.slice(0, 4) || undefined, signal);
    } catch (error) {
      assertNotAborted(signal);
      throw new Error(`第 ${i + 1} 段「${from.name} → ${to.name}」生成失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
    assertNotAborted(signal);
    if (!result || typeof result.isMock !== 'boolean' || !Number.isFinite(result.distance) || result.distance < 0 ||
      !Number.isFinite(result.duration) || result.duration < 0) {
      throw new Error(`第 ${i + 1} 段返回的距离或耗时无效，请稍后重试`);
    }
    // MOCK（无高德 Key）时 polyline 为空、画不出真实道路，只能连两端点成直线。
    // 因此 UI（TripRouteControls / MeasurePanel）必须标注「直线示意，非真实导航」，
    // 不能让评委误以为这是可导航的真实路径。此处的直线兜底行为本次不改。
    const path = result.isMock ? null : parseTripPolyline(result.polyline);
    legs.push({ fromIndex: i, toIndex: i + 1, distance: result.distance, duration: result.duration,
      isMock: result.isMock, approximate: result.isMock || path === null,
      coordinates: path ?? [[...from.location], [...to.location]] });
    options.onProgress?.(i + 1, total);
  }
  assertNotAborted(signal);
  const points = [...stops.map(s => s.location), ...legs.flatMap(l => l.coordinates)];
  const bounds: TripRoutePlan['bounds'] = [[Infinity, Infinity], [-Infinity, -Infinity]];
  for (const [lng, lat] of points) {
    bounds[0][0] = Math.min(bounds[0][0], lng); bounds[0][1] = Math.min(bounds[0][1], lat);
    bounds[1][0] = Math.max(bounds[1][0], lng); bounds[1][1] = Math.max(bounds[1][1], lat);
  }
  return { signature: tripRouteSignature(stops), mode, stops, legs, bounds,
    distance: legs.reduce((sum, leg) => sum + leg.distance, 0),
    duration: legs.reduce((sum, leg) => sum + leg.duration, 0),
    isMock: legs.some(leg => leg.isMock), approximate: legs.some(leg => leg.approximate) };
}
