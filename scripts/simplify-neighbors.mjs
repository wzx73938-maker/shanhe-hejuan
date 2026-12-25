/**
 * 世界轮廓简化 —— Douglas-Peucker 算法压缩世界图层坐标点。
 * 容差 0.01°（≈1km）：国家视图（zoom 3-4）下视觉无差异，点数/体积大幅下降。
 * 幂等可重跑；仅处理 data/regions/neighbors.json（世界衬托层，不碰中国边界数据）。
 * 运行：node scripts/simplify-neighbors.mjs [容差，默认0.01]
 */
import { readFileSync, writeFileSync, statSync } from 'node:fs';

const FILE = new URL('../data/regions/neighbors.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const TOL = Number(process.argv[2] ?? 0.01);

/** 垂距 */
function perpDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  const cl = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + cl * dx), p[1] - (a[1] + cl * dy));
}

/** 步长抽稀：相邻点距离小于 minStep 的丢弃（保留首尾） */
function decimate(points, minStep) {
  if (points.length <= 4) return points;
  const out = [points[0]];
  let last = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    if (Math.hypot(points[i][0] - last[0], points[i][1] - last[1]) >= minStep) {
      out.push(points[i]);
      last = points[i];
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** Douglas-Peucker 递归简化 */
function simplify(points, tol) {
  if (points.length <= 4) return points; // 保留首尾（环闭合）
  let maxD = 0;
  let idx = 0;
  const a = points[0];
  const b = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDist(points[i], a, b);
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= tol) return [points[0], points[points.length - 1]];
  const left = simplify(points.slice(0, idx + 1), tol);
  const right = simplify(points.slice(idx), tol);
  return [...left.slice(0, -1), ...right];
}

/** 组合：先抽稀再 DP */
function simplifyRing(ring, tol) {
  return simplify(decimate(ring, tol * 2), tol);
}

const count = (c) => (Array.isArray(c) && typeof c[0] === 'number' ? 1 : c.reduce((s, x) => s + count(x), 0));
const mapRings = (c, fn) => {
  if (Array.isArray(c) && typeof c[0] === 'number') return fn(c); // 单点
  if (Array.isArray(c[0]) && typeof c[0][0] === 'number') return c.map(fn); // Polygon：环数组
  return c.map((poly) => poly.map(fn)); // MultiPolygon
};

const countries = JSON.parse(readFileSync(FILE, 'utf-8'));
const before = countries.reduce((s, f) => s + count(f.coordinates), 0);
const t0 = Date.now();
const out = countries.map((f) => ({
  name: f.name,
  coordinates: mapRings(f.coordinates, (ring) => simplifyRing(ring, TOL)),
}));
const after = out.reduce((s, f) => s + count(f.coordinates), 0);
writeFileSync(FILE, JSON.stringify(out));
console.log(`简化完成：${before.toLocaleString()} → ${after.toLocaleString()} 点（-${(100 - (after / before) * 100).toFixed(0)}%），文件 ${(statSync(FILE).size / 1024).toFixed(0)}KB，耗时 ${Date.now() - t0}ms`);
