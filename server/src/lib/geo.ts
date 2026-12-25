/**
 * 乡镇示意范围几何 —— 从中心点生成大致轮廓。
 *
 * ## 为什么需要它
 *
 * `data/regions/towns/{adcode}.json` 的 41940 条记录只有
 * `{adcode, name, center, radiusMeters}`，**没有边界几何**。
 * DataV 不提供乡镇级行政边界，因此下钻到乡镇层级时只能画圆圈。
 *
 * 圆圈的问题：半径 3km 的圆相互重叠，既看不清单个乡镇的形状与相邻关系，
 * 也无法表达"这几个乡镇合起来大致覆盖整个区县"。
 *
 * ## 方案：Voronoi 分区（最近邻划分）
 *
 * 把区县内所有乡镇中心点做 Voronoi 图，每个乡镇的"示意范围" =
 * 离它最近的那片区域。相比画圆圈的好处：
 *
 * 1. **无缝拼接**：相邻乡镇共享边界线，视觉上是一片连续的区域划分，
 *    而不是一个套一个的圆
 * 2. **形状有辨识度**：Voronoi 胞是凸多边形，形状随点位分布自然变化，
 *    能看出乡镇的疏密与走向
 * 3. **覆盖完整**：所有胞恰好铺满区县范围，不留空洞也不重叠
 * 4. **离线可算**：不依赖任何外部 API，结果确定可复现
 *
 * ## 为什么不接 OSM 真实边界
 *
 * 试过 Overpass API（`overpass-api.de`），本机返回 406 不可用；
 * 且 41940 个乡镇的边界获取本身是重活，覆盖度也无法保证。
 * 真实边界仍是更好的长期方案，但当前用几何推算是可行且诚实的选择。
 *
 * ## ⚠️ 语义声明（重要）
 *
 * 生成的是**示意范围**，不是真实行政边界。
 * 前端与文档均须明示这一点，不得让用户误认为是实际管辖范围。
 */

const EARTH_R = 6371000; // 米

/** 球面直线距离（米） */
export function haversineM(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.sqrt(h));
}

/** 坐标点（[lng, lat]） */
export type Pt = [number, number];

/** 乡镇示意范围的一个胞（多边形，闭合环） */
export interface TownCell {
  adcode: string;
  name: string;
  /** 闭合环（首尾点相同），GeoJSON Polygon 的 coordinates[0] 形态 */
  ring: Pt[];
  /** 中心点 */
  center: Pt;
  /** 胞面积（km²），用于过滤过小的碎块 */
  areaKm2: number;
}

// ============ 几何基础 ============

/** 叉积 (b-a)×(c-a) */
function cross(o: Pt, a: Pt, b: Pt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

/**
 * Andrew's monotone chain 凸包。
 * @param pts 点集
 * @returns 凸包顶点（不重复首点，逆时针或顺时针取决于输入顺序）
 */
export function convexHull(pts: Pt[]): Pt[] {
  if (pts.length < 3) return [...pts];
  // 按 x 再 y 排序（去重）
  const p = [...new Map(pts.map((q) => [`${q[0]},${q[1]}`, q])).values()].sort(
    (a, b) => a[0] - b[0] || a[1] - b[1],
  );
  if (p.length < 3) return p;

  const lower: Pt[] = [];
  for (const pt of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0) {
      lower.pop();
    }
    lower.push(pt);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i -= 1) {
    const pt = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0) {
      upper.pop();
    }
    upper.push(pt);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** 多边形有向面积（度²） */
export function ringArea(ring: Pt[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return a / 2;
}

/** 环的重心（用于标注示意范围的名称） */
export function ringCentroid(ring: Pt[]): Pt {
  let cx = 0;
  let cy = 0;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += f;
    cx += (ring[j][0] + ring[i][0]) * f;
    cy += (ring[j][1] + ring[i][1]) * f;
  }
  if (Math.abs(a) < 1e-12) {
    // 退化多边形（面积≈0）：回退到顶点平均
    return [
      ring.reduce((s, p) => s + p[0], 0) / ring.length,
      ring.reduce((s, p) => s + p[1], 0) / ring.length,
    ];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/** 点是否在环内（射线法，环不必闭合） */
export function pointInRing(pt: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const yi = ring[i][1];
    const yj = ring[j][1];
    if (yi > pt[1] !== yj > pt[1]) {
      const x = ((ring[j][0] - ring[i][0]) * (pt[1] - yi)) / (yj - yi) + ring[i][0];
      if (pt[0] < x) inside = !inside;
    }
  }
  return inside;
}

/** 把环裁剪到矩形范围内（Sutherland–Hodgman，凸裁剪窗） */
export function clipToBBox(subject: Pt[], bbox: [number, number, number, number]): Pt[] {
  const [minX, minY, maxX, maxY] = bbox;
  const planes: { keep: (p: Pt) => boolean; isect: (a: Pt, b: Pt) => Pt }[] = [
    { keep: (p) => p[0] >= minX, isect: (a, b) => [minX, a[1] + ((b[1] - a[1]) * (minX - a[0])) / (b[0] - a[0])] },
    { keep: (p) => p[0] <= maxX, isect: (a, b) => [maxX, a[1] + ((b[1] - a[1]) * (maxX - a[0])) / (b[0] - a[0])] },
    { keep: (p) => p[1] >= minY, isect: (a, b) => [a[0] + ((b[0] - a[0]) * (minY - a[1])) / (b[1] - a[1]), minY] },
    { keep: (p) => p[1] <= maxY, isect: (a, b) => [a[0] + ((b[0] - a[0]) * (maxY - a[1])) / (b[1] - a[1]), maxY] },
  ];

  let out = subject;
  for (const plane of planes) {
    if (out.length === 0) return out;
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i += 1) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      const curIn = plane.keep(cur);
      const prevIn = plane.keep(prev);
      if (curIn) {
        if (!prevIn) out.push(plane.isect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(plane.isect(prev, cur));
      }
    }
  }
  return out;
}

// ============ Voronoi 分区 ============

/**
 * 用半平面裁剪法构建 Voronoi 图。
 *
 * 思路：每个点先取一个足够大的初始框（所有点的外接框放大 margin），
 * 然后依次用「与每个其他点的垂直平分线」裁剪。剩下��就是该点的胞。
 *
 * 复杂度 O(n²·k)，k 为顶点平均数。区县内 n ≤ 88，实测完全可接受。
 * 相比 Delaunay 三角剖分 + 对偶变换，这个实现更短且不需外部依赖。
 *
 * @param sites 点集（每项含 id 与坐标）
 * @param options.bbox 裁剪范围（用于把边界贴合到区县实际范围）
 * @param options.margin 外接框放大比例（米转角度后作为缓冲）
 */
export function buildVoronoiCells(
  sites: { adcode: string; name: string; center: Pt }[],
  options: { bbox?: [number, number, number, number]; marginKm?: number } = {},
): TownCell[] {
  if (sites.length === 0) return [];

  const lats = sites.map((s) => s.center[1]);
  const lngs = sites.map((s) => s.center[0]);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const midLat = (minLat + maxLat) / 2;

  // 初始框：外接框按 marginKm 放大，保证足够大
  const margin = options.marginKm ?? 20;
  const mLat = margin / 110.574;
  const mLng = margin / (111.32 * Math.cos((midLat * Math.PI) / 180));

  // 裁剪范围：优先用传入的 bbox（区县真实边界的外接框），否则用放大后的外接框
  const clipBox: [number, number, number, number] = options.bbox ?? [
    minLng - mLng,
    minLat - mLat,
    maxLng + mLng,
    maxLat + mLat,
  ];

  const cells: TownCell[] = [];

  for (let i = 0; i < sites.length; i += 1) {
    const a = sites[i];
    let poly: Pt[] = [
      [clipBox[0], clipBox[1]],
      [clipBox[2], clipBox[1]],
      [clipBox[2], clipBox[3]],
      [clipBox[0], clipBox[3]],
    ];

    for (let j = 0; j < sites.length && poly.length >= 3; j += 1) {
      if (i === j) continue;
      const b = sites[j];
      // 半平面：保持"离 a 更近"的点
      // 垂直平分线满足 |p-a|² = |p-b|²
      // 展开：-2p·a + |a|² = -2p·b + |b|²
      //   => 2p·(b-a) = |b|² - |a|²
      // 令 n = b - a，c = (|b|²-|a|²)/2，则保留 p 使 p·n <= c
      const nx = b.center[0] - a.center[0];
      const ny = b.center[1] - a.center[1];
      const c = (b.center[0] ** 2 + b.center[1] ** 2 - (a.center[0] ** 2 + a.center[1] ** 2)) / 2;

      // 归一化法线，避免距离不同的站点导致数值问题
      const norm = Math.hypot(nx, ny);
      if (norm < 1e-12) continue; // 重合点，跳过
      const ux = nx / norm;
      const uy = ny / norm;
      const d = c / norm;

      poly = clipHalfPlane(poly, ux, uy, d);
    }

    if (poly.length < 3) continue; // 被完全裁掉（理论上不应发生）

    // 闭合环
    const ring = [...poly, poly[0]];
    const areaDeg2 = Math.abs(ringArea(poly));
    // 度² → km²（在当前纬度近似）
    const areaKm2 = areaDeg2 * 110.574 * (111.32 * Math.cos((a.center[1] * Math.PI) / 180));

    cells.push({
      adcode: a.adcode,
      name: a.name,
      ring,
      center: ringCentroid(poly),
      areaKm2,
    });
  }

  return cells;
}

/** 用半平面 p·n <= d 裁剪多边形 */
function clipHalfPlane(poly: Pt[], nx: number, ny: number, d: number): Pt[] {
  if (poly.length === 0) return poly;
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i += 1) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const curIn = cur[0] * nx + cur[1] * ny <= d;
    const prevIn = prev[0] * nx + prev[1] * ny <= d;

    if (curIn) {
      if (!prevIn) out.push(lineIntersect(prev, cur, nx, ny, d));
      out.push(cur);
    } else if (prevIn) {
      out.push(lineIntersect(prev, cur, nx, ny, d));
    }
  }
  return out;
}

/** 直线段与半平面边界的交点 */
function lineIntersect(a: Pt, b: Pt, nx: number, ny: number, d: number): Pt {
  const da = a[0] * nx + a[1] * ny - d;
  const db = b[0] * nx + b[1] * ny - d;
  const t = da / (da - db);
  if (!Number.isFinite(t)) return a;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** 从 GeoJSON 提取外接矩形 */
export function bboxOfCoords(coords: unknown): [number, number, number, number] | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  const walk = (n: unknown): void => {
    if (typeof n === 'number') return;
    if (!Array.isArray(n)) return;
    if (n.length === 2 && typeof n[0] === 'number' && typeof n[1] === 'number') {
      found = true;
      if (n[0] < minX) minX = n[0];
      if (n[0] > maxX) maxX = n[0];
      if (n[1] < minY) minY = n[1];
      if (n[1] > maxY) maxY = n[1];
      return;
    }
    for (const x of n) walk(x);
  };
  walk(coords);
  return found ? [minX, minY, maxX, maxY] : null;
}
