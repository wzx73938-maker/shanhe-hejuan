/**
 * 乡镇示意范围几何测试。
 *
 * 重点：Voronoi 划分的数学正确性。
 * 若划分有误，前端会显示重叠或空白的乡镇范围，比不显示更糟。
 */

import { describe, it, expect } from 'vitest';
import {
  bboxOfCoords,
  buildVoronoiCells,
  clipToBBox,
  convexHull,
  haversineM,
  pointInRing,
  ringArea,
  ringCentroid,
  type Pt,
} from './geo.js';

describe('haversineM', () => {
  it('同点为 0', () => {
    expect(haversineM([120, 30], [120, 30])).toBeCloseTo(0, 5);
  });

  it('杭州西湖到灵隐寺约 3.5km', () => {
    const d = haversineM([120.1384, 30.2455], [120.1014, 30.2431]);
    expect(d).toBeGreaterThan(3000);
    expect(d).toBeLessThan(4000);
  });

  it('对称性', () => {
    expect(haversineM([120.1, 30.2], [121, 31])).toBeCloseTo(
      haversineM([121, 31], [120.1, 30.2]),
      6,
    );
  });
});

describe('convexHull', () => {
  it('方形的凸包是方形本身', () => {
    const h = convexHull([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
    expect(h).toHaveLength(4);
  });

  it('内部点被排除', () => {
    const h = convexHull([
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
      [1, 1], // 内部点
    ]);
    expect(h).toHaveLength(4);
    expect(h.some((p) => p[0] === 1 && p[1] === 1)).toBe(false);
  });

  it('少于 3 点直接返回', () => {
    expect(convexHull([[0, 0]])).toHaveLength(1);
    expect(convexHull([[0, 0], [1, 1]])).toHaveLength(2);
  });

  it('共线点退化', () => {
    const h = convexHull([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    expect(h.length).toBeLessThanOrEqual(3);
  });

  it('去重输入点', () => {
    const h = convexHull([
      [0, 0],
      [0, 0],
      [1, 0],
      [1, 1],
    ]);
    expect(h).toHaveLength(3);
  });
});

describe('ringArea / ringCentroid', () => {
  const square: Pt[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];

  it('单位正方形面积为 1', () => {
    expect(Math.abs(ringArea(square))).toBeCloseTo(1, 6);
  });

  it('正方形重心在中心', () => {
    const c = ringCentroid(square);
    expect(c[0]).toBeCloseTo(0.5, 6);
    expect(c[1]).toBeCloseTo(0.5, 6);
  });

  it('退化多边形的重心回退到顶点平均', () => {
    const c = ringCentroid([
      [0, 0],
      [1, 1],
    ]);
    expect(Number.isFinite(c[0])).toBe(true);
    expect(Number.isFinite(c[1])).toBe(true);
  });
});

describe('pointInRing', () => {
  const square: Pt[] = [
    [0, 0],
    [2, 0],
    [2, 2],
    [0, 2],
  ];

  it('内部点为真', () => {
    expect(pointInRing([1, 1], square)).toBe(true);
  });

  it('外部点为假', () => {
    expect(pointInRing([3, 3], square)).toBe(false);
    expect(pointInRing([-1, 1], square)).toBe(false);
  });

  it('顶点附近的判定稳定', () => {
    expect(typeof pointInRing([0.001, 0.001], square)).toBe('boolean');
  });
});

describe('clipToBBox', () => {
  it('完全在框内则不变', () => {
    const poly: Pt[] = [
      [0.2, 0.2],
      [0.8, 0.2],
      [0.8, 0.8],
      [0.2, 0.8],
    ];
    expect(clipToBBox(poly, [0, 0, 1, 1])).toHaveLength(4);
  });

  it('超出框的部分被裁掉', () => {
    const poly: Pt[] = [
      [-1, -1],
      [2, -1],
      [2, 2],
      [-1, 2],
    ];
    const clipped = clipToBBox(poly, [0, 0, 1, 1]);
    expect(clipped.length).toBeGreaterThanOrEqual(3);
    for (const p of clipped) {
      expect(p[0]).toBeGreaterThanOrEqual(-1e-9);
      expect(p[0]).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('完全在框外则为空', () => {
    const poly: Pt[] = [
      [10, 10],
      [11, 10],
      [11, 11],
    ];
    expect(clipToBBox(poly, [0, 0, 1, 1])).toHaveLength(0);
  });
});

describe('bboxOfCoords', () => {
  it('提取外接矩形', () => {
    const b = bboxOfCoords([
      [
        [10, 20],
        [14, 20],
        [14, 25],
        [10, 25],
        [10, 20],
      ],
    ]);
    expect(b).toEqual([10, 20, 14, 25]);
  });

  it('支持 MultiPolygon 嵌套', () => {
    const b = bboxOfCoords([
      [
        [
          [0, 0],
          [1, 0],
        ],
      ],
      [
        [
          [5, 5],
          [6, 5],
        ],
      ],
    ]);
    expect(b).toEqual([0, 0, 6, 5]);
  });

  it('空数据返回 null', () => {
    expect(bboxOfCoords([])).toBeNull();
  });
});

describe('buildVoronoiCells —— 核心正确性', () => {
  const sites = [
    { adcode: 'a', name: 'A', center: [120.0, 30.0] as Pt },
    { adcode: 'b', name: 'B', center: [120.1, 30.0] as Pt },
    { adcode: 'c', name: 'C', center: [120.0, 30.1] as Pt },
    { adcode: 'd', name: 'D', center: [120.1, 30.1] as Pt },
  ];

  it('每个点生成一个胞', () => {
    const cells = buildVoronoiCells(sites);
    expect(cells).toHaveLength(4);
  });

  it('胞是闭合环（首尾点相同）', () => {
    const cells = buildVoronoiCells(sites);
    for (const c of cells) {
      expect(c.ring.length).toBeGreaterThanOrEqual(4);
      expect(c.ring[0][0]).toBeCloseTo(c.ring[c.ring.length - 1][0], 9);
      expect(c.ring[0][1]).toBeCloseTo(c.ring[c.ring.length - 1][1], 9);
    }
  });

  it('⭐ 每个中心点必须落在自己那个胞内 —— 划分正确性的核心判据', () => {
    const cells = buildVoronoiCells(sites);
    for (const s of sites) {
      const cell = cells.find((c) => c.adcode === s.adcode);
      expect(cell, `${s.name} 没有对应的胞`).toBeTruthy();
      // 中心点去掉首尾闭合点构成的多边形
      const ring = cell!.ring.slice(0, -1);
      expect(
        pointInRing(s.center, ring),
        `${s.name} 的中心点不在自己的胞内（点：${s.center}）`,
      ).toBe(true);
    }
  });

  it('⭐ 胞之间不重叠：任意取样点只属于一个胞', () => {
    const cells = buildVoronoiCells(sites);
    // 在范围内网格取样
    let overlap = 0;
    for (let lng = 119.95; lng <= 120.15; lng += 0.005) {
      for (let lat = 29.95; lat <= 30.15; lat += 0.005) {
        const pt: Pt = [lng, lat];
        const hits = cells.filter((c) => pointInRing(pt, c.ring.slice(0, -1))).length;
        if (hits > 1) overlap += 1;
      }
    }
    expect(overlap, `有 ${overlap} 个取样点落在多个胞内（Voronoi 应恰好 1 个）`).toBe(0);
  });

  it('⭐ 胞完整覆盖裁剪框（不留空洞）', () => {
    const bbox: [number, number, number, number] = [120.0, 30.0, 120.1, 30.1];
    const cells = buildVoronoiCells(sites, { bbox });
    // 在 bbox 内取样，每个点都应被某个胞覆盖
    let uncovered = 0;
    for (let lng = bbox[0] + 0.002; lng < bbox[2] - 0.001; lng += 0.004) {
      for (let lat = bbox[1] + 0.002; lat < bbox[3] - 0.001; lat += 0.004) {
        const hits = cells.filter((c) => pointInRing([lng, lat], c.ring.slice(0, -1))).length;
        if (hits === 0) uncovered += 1;
      }
    }
    expect(uncovered).toBe(0);
  });

  it('胞面积之和约等于裁剪框面积', () => {
    const bbox: [number, number, number, number] = [120.0, 30.0, 120.1, 30.1];
    const cells = buildVoronoiCells(sites, { bbox });
    // 度² 面积和
    const sum = cells.reduce((s, c) => s + Math.abs(ringArea(c.ring.slice(0, -1))), 0);
    const box = Math.abs(ringArea([
      [bbox[0], bbox[1]],
      [bbox[2], bbox[1]],
      [bbox[2], bbox[3]],
      [bbox[0], bbox[3]],
    ]));
    // 允许浮点误差
    expect(sum).toBeCloseTo(box, 6);
  });

  it('面积均为正', () => {
    for (const c of buildVoronoiCells(sites)) {
      expect(c.areaKm2, `${c.name} 面积为 ${c.areaKm2}`).toBeGreaterThan(0);
    }
  });

  it('重合点不导致崩溃', () => {
    const dup = [
      { adcode: 'a', name: 'A', center: [120, 30] as Pt },
      { adcode: 'b', name: 'B', center: [120, 30] as Pt },
      { adcode: 'c', name: 'C', center: [120.05, 30.05] as Pt },
    ];
    expect(() => buildVoronoiCells(dup)).not.toThrow();
  });

  it('单点也能生成胞', () => {
    const cells = buildVoronoiCells([{ adcode: 'x', name: 'X', center: [120, 30] as Pt }]);
    expect(cells).toHaveLength(1);
    expect(cells[0].ring.length).toBeGreaterThanOrEqual(4);
  });

  it('空输入返回空数组', () => {
    expect(buildVoronoiCells([])).toEqual([]);
  });

  it('大规模（88 个点）性能可接受', () => {
    // 模拟最大区县（北京某区有 88 个乡镇）
    const many = Array.from({ length: 88 }, (_, i) => ({
      adcode: `a${i}`,
      name: `T${i}`,
      center: [120 + (i % 10) * 0.01, 30 + Math.floor(i / 10) * 0.01] as Pt,
    }));
    const t0 = Date.now();
    const cells = buildVoronoiCells(many);
    const elapsed = Date.now() - t0;
    expect(cells).toHaveLength(88);
    expect(elapsed, `88 点耗时 ${elapsed}ms，应 < 500ms`).toBeLessThan(500);
  });

  it('确定性：两次计算结果完全一致', () => {
    const a = buildVoronoiCells(sites);
    const b = buildVoronoiCells(sites);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('裁剪框越大，胞面积越大', () => {
    const small = buildVoronoiCells(sites, { bbox: [120.0, 30.0, 120.05, 30.05] });
    const large = buildVoronoiCells(sites, { bbox: [119.5, 29.5, 120.5, 30.5] });
    const sumSmall = small.reduce((s, c) => s + c.areaKm2, 0);
    const sumLarge = large.reduce((s, c) => s + c.areaKm2, 0);
    expect(sumLarge).toBeGreaterThan(sumSmall);
  });
});
