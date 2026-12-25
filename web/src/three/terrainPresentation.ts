import { geographicBounds, polygonContains, polygonsOf, sampleDem, type DemGrid } from './terrainData';

/** Choose presentation exaggeration from this area's relief, never its parent's extrema. */
export function recommendedRelief(dem: DemGrid | undefined, boundary?: unknown): number {
  if (!dem) return 8;
  const polygons = polygonsOf(boundary);
  const bbox = polygons.length ? geographicBounds(polygons) : dem.bbox;
  if (!bbox || !bbox.every(Number.isFinite)) return 8;
  const [west, south, east, north] = bbox;
  const heights: number[] = [];
  for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) {
    const lng = west + (east - west) * (x + 0.5) / 25;
    const lat = south + (north - south) * (y + 0.5) / 25;
    if (polygons.length && !polygons.some((polygon) => polygonContains([lng, lat], polygon))) continue;
    const value = sampleDem(dem, lng, lat);
    if (value !== null && value > -1000 && value < 9000) heights.push(value);
  }
  if (heights.length < 6) return 8;
  heights.sort((a, b) => a - b);
  const span = heights[Math.floor((heights.length - 1) * 0.95)] - heights[Math.floor((heights.length - 1) * 0.05)];
  return span >= 2200 ? 4 : span >= 700 ? 6 : 8;
}

export type ScenePoint = [number, number, number];

/** Fit a z-up perspective camera, accounting for tilt, depth and portrait screens. */
export function fitPerspectiveDistance(
  points: ScenePoint[], target: ScenePoint, direction: ScenePoint,
  aspect: number, fovDegrees: number, padding = 1.16,
): number {
  let [dx, dy, dz] = direction;
  const length = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(length) || length < 1e-10) { dx = 0; dy = -0.65; dz = 0.76; }
  else { dx /= length; dy /= length; dz /= length; }
  const horizontal = Math.hypot(dx, dy);
  const right: ScenePoint = horizontal > 1e-10 ? [-dy / horizontal, dx / horizontal, 0] : [1, 0, 0];
  const up: ScenePoint = [dy * right[2] - dz * right[1], dz * right[0] - dx * right[2], dx * right[1] - dy * right[0]];
  const tanY = Math.tan(Math.max(5, Math.min(150, fovDegrees || 42)) * Math.PI / 360);
  const tanX = tanY * Math.max(0.1, Number.isFinite(aspect) ? aspect : 1);
  const margin = Math.max(1, Number.isFinite(padding) ? padding : 1.16);
  let distance = 0.002;
  for (const point of points) {
    if (!point.every(Number.isFinite)) continue;
    const x = point[0] - target[0], y = point[1] - target[1], z = point[2] - target[2];
    const along = x * dx + y * dy + z * dz;
    const across = Math.abs(x * right[0] + y * right[1] + z * right[2]);
    const vertical = Math.abs(x * up[0] + y * up[1] + z * up[2]);
    distance = Math.max(distance, along + margin * Math.max(across / tanX, vertical / tanY), along + 0.002);
  }
  return distance;
}
