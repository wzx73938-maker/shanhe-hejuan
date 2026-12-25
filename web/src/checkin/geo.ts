/** Nearby checks against the project's GCJ-02 landmark reference points. */
export const CHECKIN_RADIUS_METERS = 1_000;

const MAX_ACCURACY_METERS = 150;
const MAX_FIX_AGE_MS = 60_000;
const MAX_FUTURE_SKEW_MS = 5_000;
// Leave room for the approximation in the project's local conversion formula.
const CONVERSION_MARGIN_METERS = 30;
const EARTH_RADIUS_METERS = 6_371_008.8;

export interface PositionFix {
  longitude: number;
  latitude: number;
  accuracy: number;
  timestamp: number;
}

export interface ProximityResult {
  status: 'nearby' | 'far' | 'uncertain' | 'poor-accuracy' | 'stale' | 'invalid';
  distanceMeters?: number;
  accuracyMeters?: number;
  radiusMeters: number;
  message: string;
}

function isPoint(point: unknown): point is [number, number] {
  return Array.isArray(point) && point.length === 2
    && typeof point[0] === 'number' && Number.isFinite(point[0]) && Math.abs(point[0]) <= 180
    && typeof point[1] === 'number' && Number.isFinite(point[1]) && Math.abs(point[1]) <= 90;
}

function assertPoint(point: unknown): asserts point is [number, number] {
  if (!isPoint(point)) throw new RangeError('坐标必须是有效的 [经度, 纬度] 数值。');
}

const PI = Math.PI;
const A = 6_378_245.0;
const EE = 0.00669342162296594323;

function outOfChina(lng: number, lat: number): boolean {
  // Same bounding-box convention used by scripts/build-towns-osm.mjs.
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320.0 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

/** Convert browser WGS-84 coordinates using the project's existing local formula. */
export function wgs84ToGcj02(point: [number, number]): [number, number] {
  assertPoint(point);
  const [lng, lat] = point;
  if (outOfChina(lng, lat)) return [lng, lat];
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return [lng + dLng, lat + dLat];
}

/** Great-circle distance in metres; both points must use the same coordinate system. */
export function distanceMeters(a: [number, number], b: [number, number]): number {
  assertPoint(a);
  assertPoint(b);
  const radians = PI / 180;
  const dLat = (b[1] - a[1]) * radians;
  const dLng = (b[0] - a[0]) * radians;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(a[1] * radians) * Math.cos(b[1] * radians) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

/**
 * Checks proximity to a reference point, not proof of admission to a scenic area.
 * Neither requests a location nor retains the user's coordinates.
 */
export function evaluateProximity(
  landmark: [number, number],
  fix: PositionFix,
  now = Date.now(),
): ProximityResult {
  const radiusMeters = CHECKIN_RADIUS_METERS;
  if (!isPoint(landmark) || !fix || typeof fix !== 'object'
    || !isPoint([fix.longitude, fix.latitude])
    || typeof fix.accuracy !== 'number' || !Number.isFinite(fix.accuracy) || fix.accuracy < 0
    || typeof fix.timestamp !== 'number' || !Number.isFinite(fix.timestamp) || fix.timestamp <= 0
    || typeof now !== 'number' || !Number.isFinite(now) || now <= 0
    || Math.abs(fix.timestamp) > 8.64e15 || Math.abs(now) > 8.64e15) {
    return { status: 'invalid', radiusMeters, message: '本次定位数据无效，请重新获取位置，或使用手动记录。' };
  }
  if (now - fix.timestamp > MAX_FIX_AGE_MS || fix.timestamp - now > MAX_FUTURE_SKEW_MS) {
    return { status: 'stale', radiusMeters, message: '本次定位时间已失效，请重新获取当前位置。' };
  }
  const accuracyMeters = fix.accuracy;
  if (accuracyMeters > MAX_ACCURACY_METERS) {
    return {
      status: 'poor-accuracy', accuracyMeters, radiusMeters,
      message: '本次定位误差较大，暂无法可靠判断是否在附近。请重试，或使用手动记录。',
    };
  }
  const distance = distanceMeters(landmark, wgs84ToGcj02([fix.longitude, fix.latitude]));
  const result = { distanceMeters: distance, accuracyMeters, radiusMeters };
  const uncertainty = accuracyMeters + CONVERSION_MARGIN_METERS;
  if (distance + uncertainty <= radiusMeters) {
    return { ...result, status: 'nearby', message: '当前位置符合收录地标参考点附近 1 公里的打卡条件。' };
  }
  if (distance - uncertainty > radiusMeters) {
    return { ...result, status: 'far', message: '当前位置距离收录地标参考点较远，可到达附近后重试，或使用手动记录。' };
  }
  return {
    ...result, status: 'uncertain',
    message: '当前位置接近打卡范围边缘，定位误差可能影响判断。请到更近处重试，或使用手动记录。',
  };
}
