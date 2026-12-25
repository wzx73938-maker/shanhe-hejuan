/**
 * 地形起伏数据构建 —— Natural Earth 50m 山脉(Range/mtn)+高原(Plateau) 多边形。
 * 输出 data/geo/terrain.json（世界衬托层上的"高地晕染"，扁平协调风格）。
 * 运行：node scripts/build-terrain.mjs
 */
import { writeFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = join(__dirname, '..', 'data', 'geo');
mkdirSync(OUT, { recursive: true });

function perpDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function decimate(pts, minStep) {
  if (pts.length <= 4) return pts;
  const out = [pts[0]];
  let last = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    if (Math.hypot(pts[i][0] - last[0], pts[i][1] - last[1]) >= minStep) { out.push(pts[i]); last = pts[i]; }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
function dp(pts, tol) {
  if (pts.length <= 4) return pts;
  let maxD = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= tol) return [pts[0], pts[pts.length - 1]];
  const l = dp(pts.slice(0, idx + 1), tol), r = dp(pts.slice(idx), tol);
  return [...l.slice(0, -1), ...r];
}
const count = (c) => (Array.isArray(c) && typeof c[0] === 'number' ? 1 : c.reduce((s, x) => s + count(x), 0));
function mapCoords(c, fn) {
  if (Array.isArray(c) && typeof c[0] === 'number') return fn(c);
  if (Array.isArray(c[0]) && typeof c[0][0] === 'number') return c.map(fn);
  return c.map((poly) => poly.map(fn));
}

console.log('下载 50m 地理区域…');
const r = await fetch(
  'https://cdn.jsdelivr.net/gh/martynafford/natural-earth-geojson@master/50m/physical/ne_50m_geography_regions_polys.json',
  { signal: AbortSignal.timeout(120000) },
);
const j = await r.json();

const terrain = [];
for (const f of j.features) {
  const p = f.properties ?? {};
  const cla = p.featurecla ?? '';
  if (cla !== 'Range/mtn' && cla !== 'Plateau') continue;
  if (!f.geometry?.coordinates) continue;
  const coords = mapCoords(f.geometry.coordinates, (ring) => dp(decimate(ring, 0.2), 0.1));
  if (count(coords) < 8) continue;
  terrain.push({ name: p.name ?? '', kind: cla === 'Plateau' ? 'plateau' : 'range', coordinates: coords });
}
writeFileSync(join(OUT, 'terrain.json'), JSON.stringify(terrain));
console.log(`地形要素 ${terrain.length} 个（山脉 ${terrain.filter((t) => t.kind === 'range').length} / 高原 ${terrain.filter((t) => t.kind === 'plateau').length}），文件 ${(statSync(join(OUT, 'terrain.json')).size / 1024).toFixed(0)}KB`);
