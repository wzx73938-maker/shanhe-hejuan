/**
 * 水系数据构建 —— Natural Earth 10m 河流/湖泊 → 中国及周边裁剪 → 简化压缩。
 * 输出：data/geo/rivers.json、data/geo/lakes.json（引擎水系层用，跨层级常驻）。
 * 运行：node scripts/build-water.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT = join(ROOT, 'data', 'geo');
mkdirSync(OUT, { recursive: true });

const BASE = 'https://cdn.jsdelivr.net/gh/martynafford/natural-earth-geojson@master/10m/physical/';
/** 裁剪范围：中国及周边（中亚/南亚/东南亚/东北亚） */
const BBOX = { minLng: 55, maxLng: 150, minLat: 3, maxLat: 62 };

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
const simplifyLine = (pts, tol) => dp(decimate(pts, tol * 2), tol);
const count = (c) => (Array.isArray(c) && typeof c[0] === 'number' ? 1 : c.reduce((s, x) => s + count(x), 0));
function mapCoords(c, fn) {
  if (Array.isArray(c) && typeof c[0] === 'number') return fn(c);
  if (Array.isArray(c[0]) && typeof c[0][0] === 'number') return c.map(fn);
  return c.map((poly) => poly.map(fn));
}
/** 任一坐标落在 bbox 内即保留 */
function inBBox(coords) {
  const walk = (x) =>
    Array.isArray(x) && typeof x[0] === 'number'
      ? x[0] >= BBOX.minLng && x[0] <= BBOX.maxLng && x[1] >= BBOX.minLat && x[1] <= BBOX.maxLat
      : x.some(walk);
  return walk(coords);
}

async function fetchJson(name) {
  const r = await fetch(BASE + name, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json();
}

// ---- 河流 ----
console.log('下载 10m 河流…');
const riversRaw = await fetchJson('ne_10m_rivers_lake_centerlines.json');
const rivers = [];
for (const f of riversRaw.features) {
  const p = f.properties ?? {};
  if (!f.geometry?.coordinates) continue;
  if (!inBBox(f.geometry.coordinates)) continue;
  const coords = mapCoords(f.geometry.coordinates, (line) => simplifyLine(line, 0.02));
  if (count(coords) < 4) continue;
  rivers.push({ name: p.name ?? '', nameZh: p.name_zh ?? '', coordinates: coords });
}
writeFileSync(join(OUT, 'rivers.json'), JSON.stringify(rivers));

// ---- 湖泊 ----
console.log('下载 10m 湖泊…');
const lakesRaw = await fetchJson('ne_10m_lakes.json');
const lakes = [];
for (const f of lakesRaw.features) {
  const p = f.properties ?? {};
  if (!f.geometry?.coordinates) continue;
  if (!inBBox(f.geometry.coordinates)) continue;
  const coords = mapCoords(f.geometry.coordinates, (ring) => dp(decimate(ring, 0.02), 0.01));
  if (count(coords) < 8) continue; // 过滤微小水体
  lakes.push({ name: p.name ?? '', nameZh: p.name_zh ?? '', coordinates: coords });
}
writeFileSync(join(OUT, 'lakes.json'), JSON.stringify(lakes));

const { statSync } = await import('node:fs');
console.log(`河流 ${rivers.length} 条（${(statSync(join(OUT, 'rivers.json')).size / 1024).toFixed(0)}KB），湖泊 ${lakes.length} 个（${(statSync(join(OUT, 'lakes.json')).size / 1024).toFixed(0)}KB）`);
