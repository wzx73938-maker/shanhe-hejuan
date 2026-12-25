/** Geographic helpers shared by terrain meshes and their source elevation grids. */
export type LngLat = [number, number];
/** A polygon's first ring is its exterior; following rings are holes. */
export type TerrainPolygon = LngLat[][];
export type GeographicBounds = [number, number, number, number];

export interface DemGrid {
  n: number;
  min: number;
  max: number;
  height: (number | null)[];
  bbox: GeographicBounds;
  source?: string;
}

const finitePosition = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length >= 2
  && typeof value[0] === 'number' && Number.isFinite(value[0])
  && typeof value[1] === 'number' && Number.isFinite(value[1]);

function readRing(value: unknown): LngLat[] {
  if (!Array.isArray(value)) return [];
  const ring: LngLat[] = [];
  for (const point of value) {
    if (finitePosition(point)) ring.push([point[0], point[1]]);
  }
  return new Set(ring.map(([lng, lat]) => `${lng},${lat}`)).size >= 3 ? ring : [];
}

/** Accept raw rings, Polygon/MultiPolygon coordinates, or GeoJSON geometry/feature objects. */
export function polygonsOf(value: unknown): TerrainPolygon[] {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const object = value as { coordinates?: unknown; geometry?: unknown };
    if (object.geometry !== undefined) return polygonsOf(object.geometry);
    if (object.coordinates !== undefined) return polygonsOf(object.coordinates);
    return [];
  }
  if (!Array.isArray(value) || !value.length) return [];
  if (value.some(finitePosition)) {
    const ring = readRing(value);
    return ring.length ? [[ring]] : [];
  }
  // Polygon coordinates contain rings one level down; retain their hole relationship.
  if (value.some((ring) => Array.isArray(ring) && ring.some(finitePosition))) {
    const exterior = readRing(value[0]);
    if (!exterior.length) return [];
    const holes = value.slice(1).map(readRing).filter((ring) => ring.length > 0);
    return [[exterior, ...holes]];
  }
  return value.flatMap(polygonsOf);
}

/** Web Mercator scene coordinates, identical to the existing national map projection. */
export function project(lng: number, lat: number): LngLat {
  const r = (lat * Math.PI) / 180;
  const x = (lng + 180) / 360;
  const y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
  return [(x - 0.789) * 10, (0.44 - y) * 10];
}

/** Inverse projection: mesh positions must be converted back to geographic DEM coordinates. */
export function unproject(x: number, y: number): LngLat {
  const mx = x / 10 + 0.789;
  const my = 0.44 - y / 10;
  return [mx * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180 / Math.PI];
}

/** Full geographic extent, including detached islands; null denotes empty geometry. */
export function geographicBounds(polygons: TerrainPolygon[]): GeographicBounds | null {
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [lng, lat] of ring) {
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
        minLng = Math.min(minLng, lng); minLat = Math.min(minLat, lat);
        maxLng = Math.max(maxLng, lng); maxLat = Math.max(maxLat, lat);
      }
    }
  }
  return Number.isFinite(minLng) ? [minLng, minLat, maxLng, maxLat] : null;
}

/**
 * Bilinear sampling of the original uniform lon/lat cell-center grid.
 * Missing corners are excluded and the remaining weights are renormalized.
 * Outside coverage, or where no contributing elevation is available, returns null.
 */
export function sampleDem(dem: DemGrid, lng: number, lat: number): number | null {
  const { n, bbox, height } = dem;
  if (!Number.isInteger(n) || n < 1 || !Array.isArray(height) || height.length < n * n
    || !Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite)
    || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  const [minLng, minLat, maxLng, maxLat] = bbox;
  if (maxLng <= minLng || maxLat <= minLat
    || lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) return null;
  const gx = Math.max(0, Math.min(n - 1, ((lng - minLng) / (maxLng - minLng)) * n - 0.5));
  const gy = Math.max(0, Math.min(n - 1, ((maxLat - lat) / (maxLat - minLat)) * n - 0.5));
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const x1 = Math.min(n - 1, x0 + 1), y1 = Math.min(n - 1, y0 + 1);
  const tx = gx - x0, ty = gy - y0;
  const corners: [number, number][] = [
    [height[y0 * n + x0] as number, (1 - tx) * (1 - ty)],
    [height[y0 * n + x1] as number, tx * (1 - ty)],
    [height[y1 * n + x0] as number, (1 - tx) * ty],
    [height[y1 * n + x1] as number, tx * ty],
  ];
  let sum = 0, totalWeight = 0;
  for (const [elevation, weight] of corners) {
    if (typeof elevation !== 'number' || !Number.isFinite(elevation) || weight <= 0) continue;
    sum += elevation * weight;
    totalWeight += weight;
  }
  return totalWeight > 0 ? sum / totalWeight : null;
}

function ringContains(point: LngLat, ring: LngLat[]): boolean {
  if (ring.length < 3) return false;
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    const dx = xj - xi, dy = yj - yi;
    const epsilon = 1e-10 * (Math.abs(dx) + Math.abs(dy) + 1);
    if (Math.abs((x - xi) * dy - (y - yi) * dx) <= epsilon
      && x >= Math.min(xi, xj) - epsilon && x <= Math.max(xi, xj) + epsilon
      && y >= Math.min(yi, yj) - epsilon && y <= Math.max(yi, yj) + epsilon) return true;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Exterior boundary is included, while holes and their boundaries are excluded. */
export function polygonContains(point: LngLat, polygon: TerrainPolygon): boolean {
  return polygon.length > 0 && ringContains(point, polygon[0])
    && !polygon.slice(1).some((hole) => ringContains(point, hole));
}

/** Net projected area, useful for selecting a mainland polygon without counting vertices. */
export function polygonArea(polygon: TerrainPolygon): number {
  const ringArea = (ring: LngLat[]) => {
    let sum = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = project(...ring[i]);
      const [xj, yj] = project(...ring[j]);
      sum += xj * yi - xi * yj;
    }
    return Math.abs(sum) / 2;
  };
  if (!polygon.length) return 0;
  return Math.max(0, ringArea(polygon[0]) - polygon.slice(1).reduce((sum, hole) => sum + ringArea(hole), 0));
}
