import { ShapeUtils, Vector2 } from 'three';

type Point = [number, number];
export interface TerrainTriangulation { points: Point[]; indices: number[] }

const MAX_POINTS = 100_000;
const MAX_ROUNDS = 12;

/**
 * Triangulate the exact polygon (first ring exterior, remaining rings holes), then
 * refine shared edges conformingly. XY only: elevations always come from the DEM.
 * Refinement stops before a whole pass would exceed the bounded geometry budget.
 */
export function triangulateTerrain(rings: Point[][], targetStep: number): TerrainTriangulation {
  if (!Number.isFinite(targetStep) || targetStep <= 0) throw new Error('targetStep must be positive');
  const clean = (ring: Point[]) => {
    const out: Point[] = [];
    for (const point of ring) {
      if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
      const previous = out[out.length - 1];
      if (!previous || previous[0] !== point[0] || previous[1] !== point[1]) out.push([point[0], point[1]]);
    }
    if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
    return out.length >= 3 && new Set(out.map((p) => `${p[0]},${p[1]}`)).size >= 3 ? out : [];
  };
  const outer = clean(rings[0] ?? []);
  if (!outer.length) return { points: [], indices: [] };
  const holes = rings.slice(1).map(clean).filter((ring) => ring.length > 0);
  const points = [outer, ...holes].flat();
  let indices = ShapeUtils.triangulateShape(
    outer.map((p) => new Vector2(...p)), holes.map((ring) => ring.map((p) => new Vector2(...p))),
  ).flat();
  // Numeric keys avoid a large string/tuple allocation for every scanned face.
  // All refined indices stay below MAX_POINTS, so this encoding is collision-free.
  const keyOf = (a: number, b: number) => a < b ? a * MAX_POINTS + b : b * MAX_POINTS + a;
  const limitSq = targetStep * targetStep * (1 + 1e-10);

  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (points.length >= MAX_POINTS) break;
    const marked = new Map<number, number>();
    const mark = (u: number, v: number) => {
      const p = points[u], q = points[v];
      if ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 > limitSq) marked.set(keyOf(u, v), -1);
    };
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      mark(a, b); mark(b, c); mark(c, a);
    }
    if (!marked.size || points.length + marked.size > MAX_POINTS) break;
    for (const key of marked.keys()) {
      const u = Math.floor(key / MAX_POINTS), v = key % MAX_POINTS;
      marked.set(key, points.length);
      points.push([(points[u][0] + points[v][0]) / 2, (points[u][1] + points[v][1]) / 2]);
    }
    const next: number[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const ab = marked.get(keyOf(a, b)), bc = marked.get(keyOf(b, c)), ca = marked.get(keyOf(c, a));
      const mask = Number(ab !== undefined) | (Number(bc !== undefined) << 1) | (Number(ca !== undefined) << 2);
      // Preserve winding and use the same midpoint index from both adjacent faces.
      switch (mask) {
        case 0: next.push(a, b, c); break;
        case 1: next.push(a, ab!, c, ab!, b, c); break;
        case 2: next.push(b, bc!, a, bc!, c, a); break;
        case 4: next.push(c, ca!, b, ca!, a, b); break;
        case 3: next.push(b, bc!, ab!, a, ab!, c, ab!, bc!, c); break;
        case 5: next.push(a, ab!, ca!, b, c, ab!, c, ca!, ab!); break;
        case 6: next.push(c, ca!, bc!, a, b, ca!, b, bc!, ca!); break;
        case 7: next.push(a, ab!, ca!, ab!, b, bc!, ca!, bc!, c, ab!, bc!, ca!); break;
      }
    }
    indices = next;
  }
  return { points, indices };
}
