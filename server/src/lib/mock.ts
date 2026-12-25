import type { DistanceResult, RouteMode, RouteResult } from 'travel-map-shared';

/**
 * Mock 数据服务 —— 无高德 Key 时提供可演示的路线/测距结果。
 * 计算结果基于球面距离近似，保证数值合理可演示。
 */

const EARTH_R = 6371000; // 米

/** 球面直线距离 */
export function haversine(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.sqrt(h));
}

/** 模拟不同交通方式的耗时/距离系数（相对直线距离） */
const MODE_COEF: Record<RouteMode, { roadFactor: number; speedMps: number; label: string }> = {
  driving: { roadFactor: 1.35, speedMps: 16.7, label: '自驾' }, // ~60km/h
  bicycling: { roadFactor: 1.25, speedMps: 4.2, label: '骑行' }, // ~15km/h
  railway: { roadFactor: 1.0, speedMps: 66.7, label: '高铁' }, // 直线近似 + ~240km/h
};

/** 生成简单折线轨迹（起点→终点 两点间），用于演示轨迹绘制 */
function mockPolyline(a: [number, number], b: [number, number], points = 5): string {
  const pts: string[] = [];
  for (let i = 0; i <= points; i++) {
    const t = i / points;
    const lng = a[0] + (b[0] - a[0]) * t;
    const lat = a[1] + (b[1] - a[1]) * t;
    pts.push(`${lng.toFixed(6)},${lat.toFixed(6)}`);
  }
  return pts.join(';');
}

export function mockRoute(
  mode: RouteMode,
  origin: [number, number],
  destination: [number, number],
): RouteResult {
  const line = haversine(origin, destination);
  const c = MODE_COEF[mode];
  const distance = Math.round(line * c.roadFactor);
  const duration = Math.round(distance / c.speedMps);
  return {
    mode,
    origin,
    destination,
    distance,
    duration,
    polyline: mockPolyline(origin, destination),
    isMock: true,
  };
}

export function mockDistance(
  origin: [number, number],
  destination: [number, number],
): DistanceResult {
  const line = haversine(origin, destination);
  return {
    distance: Math.round(line * 1.35),
    duration: Math.round((line * 1.35) / 16.7),
    mode: 'driving',
    isMock: true,
  };
}
