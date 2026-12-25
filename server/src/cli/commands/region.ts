/**
 * region 命令组 —— 行政区划下钻。
 *
 * 全部走 lib/dataStore.js 的真实导出函数，本文件只做参数校验与输出格式化。
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Region } from 'travel-map-shared';
import {
  getRootRegion,
  isValidAdcode,
  loadBoundary,
  loadChildren,
  loadProvinces,
  loadTownProfile,
  loadTowns,
  loadVillagesByTown,
} from '../../lib/dataStore.js';
import { CliUsageError } from '../args.js';
import { buildAncestorChain, type ChainNode } from '../glue/ancestor-chain.js';
import { bboxOfCoords, buildVoronoiCells } from '../../lib/geo.js';
import { fmtCoord, table, warning } from '../output.js';
import type { CommandContext } from '../types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..', '..', '..');

/** 校验 adcode 参数，失败时抛出用法错误 */
export function requireAdcode(adcode: string | undefined, name = 'adcode'): string {
  if (!adcode) throw new CliUsageError(`缺少参数 <${name}>`, `用法: tm region <子命令> <${name}>`);
  if (!isValidAdcode(adcode)) {
    throw new CliUsageError(
      `adcode 非法: "${adcode}"（须为 2-12 位纯数字）`,
      '层级：省2位(330000) 市4位(330100) 区县6位(330106) 乡镇8位(33010601) 村10位',
    );
  }
  return adcode;
}

/** tm region root */
export function regionRoot(ctx: CommandContext): void {
  const root = getRootRegion();
  ctx.emit(root, () =>
    table(
      ['adcode', '名称', '层级', '中心坐标'],
      [[root.adcode, root.name, root.level, fmtCoord(root.center)]],
    ),
  );
}

/** tm region provinces */
export function regionProvinces(ctx: CommandContext): void {
  const items = loadProvinces();
  ctx.emit({ items, total: items.length }, () => {
    if (items.length === 0) return '无省级数据（data/regions/provinces.json 缺失或为空）';
    const rows = items.map((p) => [
      p.adcode,
      p.name,
      p.childCount ?? '-',
      fmtCoord(p.center),
    ]);
    return [`共 ${items.length} 个省级区划`, '', table(['adcode', '名称', '下级数', '中心坐标'], rows, ['left', 'left', 'right', 'left'])].join(
      '\n',
    );
  });
}

/** tm region children <adcode> */
export function regionChildren(ctx: CommandContext, args: string[]): void {
  const adcode = requireAdcode(args[0]);
  // 区县以下无边界文件，改用乡镇点位（与 routes/region.ts:69-88 同逻辑）
  const towns = loadTowns(adcode);
  if (towns.length > 0) {
    const items = towns.map((t) => ({
      adcode: t.adcode,
      name: t.name,
      level: 'town',
      parentAdcode: adcode,
      center: t.center,
      radiusMeters: t.radiusMeters,
    }));
    ctx.emit({ items, pointOnly: true, note: '该层级无边界数据，返回乡镇点位（pointOnly=true）' }, () => {
      const rows = items.map((t) => [t.adcode, t.name, t.radiusMeters ?? '-', fmtCoord(t.center)]);
      return [
        `${adcode} 的下级乡镇点位：${items.length} 个`,
        '⚠ 该层级无行政边界数据，仅有点位（pointOnly=true）',
        '',
        table(['adcode', '名称', '半径(m)', '中心坐标'], rows, ['left', 'left', 'right', 'left']),
      ].join('\n');
    });
    return;
  }

  const children = loadChildren(adcode);
  ctx.emit({ items: children, pointOnly: false }, () => {
    if (children.length === 0) return `${adcode} 无下级数据`;
    const rows = children.map((c: Region) => [c.adcode, c.name, c.level, c.childCount ?? '-', fmtCoord(c.center)]);
    return [
      `${adcode} 的下级行政区：${children.length} 个`,
      '',
      table(['adcode', '名称', '层级', '下级数', '中心坐标'], rows, ['left', 'left', 'left', 'right', 'left']),
    ].join('\n');
  });
}

/** tm region boundary <adcode> */
export function regionBoundary(ctx: CommandContext, args: string[]): void {
  const adcode = requireAdcode(args[0]);
  const boundary = loadBoundary(adcode);
  if (!boundary) {
    ctx.emit({ boundary: null, adcode, available: false }, () => {
      warning(`无边界数据: ${adcode}`);
      return `无边界数据: ${adcode}\n提示：边界文件位于 data/regions/boundaries/${adcode}.json`;
    });
    return;
  }
  // 统计几何规模，便于 Agent 判断是否需要简化后再渲染
  const geo = boundary as { type?: string; coordinates?: unknown };
  let ringCount = 0;
  let pointCount = 0;
  const countPoints = (n: unknown): void => {
    if (typeof n === 'number') {
      pointCount += 1;
      return;
    }
    if (Array.isArray(n)) for (const x of n) countPoints(x);
  };
  if (geo.coordinates) {
    countPoints(geo.coordinates);
    // 环数：MultiPolygon 为 coordinates[].length，Polygon 为 1
    if (Array.isArray(geo.coordinates)) {
      ringCount =
        geo.type === 'MultiPolygon'
          ? geo.coordinates.length
          : geo.type === 'Polygon'
            ? 1
            : 0;
    }
  }
  const meta = { adcode, type: geo.type ?? 'unknown', ringCount, pointCount };
  ctx.emit({ boundary, ...meta }, () =>
    [
      `${adcode} 边界：${meta.type}`,
      keyValueBlock([
        ['环数', meta.ringCount],
        ['顶点数', meta.pointCount],
      ]),
      '',
      '（完整 GeoJSON 请用 --json 获取）',
    ].join('\n'),
  );
}

function keyValueBlock(pairs: [string, string | number][]): string {
  const w = Math.max(...pairs.map(([k]) => k.length));
  return pairs.map(([k, v]) => `  ${k.padEnd(w)}  ${v}`).join('\n');
}

/** tm region towns <districtAdcode> */
export function regionTowns(ctx: CommandContext, args: string[]): void {
  const adcode = requireAdcode(args[0], 'districtAdcode');
  const items = loadTowns(adcode);
  ctx.emit({ items, total: items.length, districtAdcode: adcode }, () => {
    if (items.length === 0) return `${adcode} 无乡镇点位数据`;
    const rows = items.map((t) => [t.adcode, t.name, t.radiusMeters ?? '-', fmtCoord(t.center)]);
    return [`${adcode} 的乡镇点位：${items.length} 个`, '', table(['adcode', '名称', '半径(m)', '中心坐标'], rows, ['left', 'left', 'right', 'left'])].join(
      '\n',
    );
  });
}

/** tm region profile <adcode> */
export function regionProfile(ctx: CommandContext, args: string[]): void {
  const adcode = requireAdcode(args[0]);
  const profile = loadTownProfile(adcode);
  if (!profile) {
    ctx.emit({ profile: null, adcode, available: false }, () => {
      warning(`无此乡镇档案: ${adcode}`);
      return `无此乡镇档案: ${adcode}\n提示：乡镇档案覆盖 41940 条，键为 8 位乡镇 adcode`;
    });
    return;
  }
  ctx.emit(profile, () => {
    const lines = [
      keyValueBlock([
        ['名称', profile.name],
        ['adcode', profile.adcode],
        ['省 / 市', `${profile.provinceName} / ${profile.cityName}`],
        ['区县', `${profile.districtName}（${profile.districtAdcode}）`],
        ['中心坐标', fmtCoord(profile.center)],
        ['半径', `${profile.radiusMeters} m`],
        ['方位', profile.bearing],
        ['距区县', `${profile.distanceToDistrictKm} km`],
        ['含村级', profile.hasVillages ? '是' : '否'],
      ]),
    ];
    if (profile.nearbyAttractions.length > 0) {
      lines.push('', `附近景点（${profile.nearbyAttractions.length} 个）：`);
      lines.push(
        table(
          ['名称', '类型', '距离'],
          profile.nearbyAttractions.map((a) => [a.name, a.type, `${a.distanceKm} km`]),
          ['left', 'left', 'right'],
        ),
      );
    }
    return lines.join('\n');
  });
}

/** tm region ancestors <adcode> */
export function regionAncestors(ctx: CommandContext, args: string[]): void {
  const adcode = requireAdcode(args[0]);
  const chain = buildAncestorChain(adcode);
  if (chain.length === 0) {
    ctx.emit({ chain: [], adcode, found: false }, () => {
      warning(`未知 adcode: ${adcode}`);
      return `未知 adcode: ${adcode}\n提示：用 tm search <名称> 先定位 adcode`;
    });
    return;
  }
  // 原实现不含国家节点（由前端补根），此处显式补上并标注
  const root: ChainNode = {
    adcode: '100000',
    name: '中国',
    level: 'country',
    parentAdcode: '',
    center: [104.2, 35.9],
  };
  const withRoot: ChainNode[] = [root, ...chain];
  ctx.emit({ adcode, chain: withRoot, found: true, note: 'chain 已包含中国根节点；服务端接口不含根节点' }, () =>
    [
      `${adcode} 的祖先链：`,
      '',
      table(
        ['层级', 'adcode', '名称', '中心坐标'],
        withRoot.map((n) => [n.level, n.adcode, n.name, fmtCoord(n.center)]),
      ),
    ].join('\n'),
  );
}

/** tm region town-areas <districtAdcode> —— 乡镇示意范围（Voronoi 分区） */
export function regionTownAreas(ctx: CommandContext, args: string[]): void {
  const adcode = requireAdcode(args[0], 'districtAdcode');
  const towns = loadTowns(adcode);
  if (towns.length === 0) {
    ctx.emit({ items: [], total: 0, available: false, districtAdcode: adcode }, () =>
      `无此区县的乡镇点位: ${adcode}`,
    );
    return;
  }

  // 用区县真实边界的外接矩形作裁剪框，让示意范围贴合区县形状
  let bbox: [number, number, number, number] | undefined;
  try {
    const b = loadBoundary(adcode) as { coordinates?: unknown } | null;
    if (b?.coordinates) bbox = bboxOfCoords(b.coordinates) ?? undefined;
  } catch {
    // 无边界时退回 Voronoi 自带的外接框
  }

  const cells = buildVoronoiCells(
    towns.map((t) => ({ adcode: t.adcode, name: t.name, center: t.center as [number, number] })),
    bbox ? { bbox } : {},
  );

  const data = {
    items: cells.map((c) => ({
      adcode: c.adcode,
      name: c.name,
      ring: c.ring,
      center: c.center,
      areaKm2: Math.round(c.areaKm2 * 100) / 100,
    })),
    total: cells.length,
    districtAdcode: adcode,
    approximate: true,
    note: '示意范围，由乡镇中心点按最近邻（Voronoi）划分生成，非真实行政边界',
  };

  ctx.emit(data, () => {
    const areas = cells.map((c) => c.areaKm2).sort((a, b) => a - b);
    const total = areas.reduce((s, x) => s + x, 0);
    const lines = [
      `${adcode} 的乡镇示意范围：${cells.length} 个区块（总计 ${total.toFixed(0)} km²）`,
      '⚠ 这是示意范围（按中心点就近划分），非真实行政边界',
      '',
      table(
        ['adcode', '名称', '面积(km²)', '中心坐标'],
        cells
          .slice()
          .sort((a, b) => b.areaKm2 - a.areaKm2)
          .map((c) => [c.adcode, c.name, c.areaKm2.toFixed(1), fmtCoord(c.center)]),
        ['left', 'left', 'right', 'left'],
      ),
    ];
    if (areas.length > 0) {
      lines.push(
        '',
        `面积分布：最小 ${areas[0].toFixed(1)} / 中位 ${areas[Math.floor(areas.length / 2)].toFixed(1)} / 最大 ${areas[areas.length - 1].toFixed(1)} km²`,
      );
    }
    return lines.join('\n');
  });
}

/** tm region villages <townAdcode> */
export function regionVillages(ctx: CommandContext, args: string[]): void {
  const adcode = requireAdcode(args[0], 'townAdcode');
  const items = loadVillagesByTown(adcode);
  ctx.emit({ items, total: items.length, townAdcode: adcode }, () => {
    if (items.length === 0) return `${adcode} 无村级点位数据`;
    const rows = items.map((v) => [v.adcode, v.name, v.radiusMeters ?? '-', fmtCoord(v.center)]);
    return [`${adcode} 的村级点位：${items.length} 个`, '', table(['adcode', '名称', '半径(m)', '中心坐标'], rows, ['left', 'left', 'right', 'left'])].join(
      '\n',
    );
  });
}

/** tm region neighbors —— 邻国数据（app.ts 直接读文件，无 lib 封装） */
export function regionNeighbors(ctx: CommandContext): void {
  const abs = join(PROJECT_ROOT, 'data', 'regions', 'neighbors.json');
  if (!existsSync(abs)) {
    ctx.emit({ items: [], available: false }, () => '无邻国数据（data/regions/neighbors.json 缺失）');
    return;
  }
  let items: unknown[] = [];
  try {
    items = JSON.parse(readFileSync(abs, 'utf-8')) as unknown[];
  } catch (e) {
    ctx.emit({ items: [], available: false, error: String(e) }, () => '邻国数据解析失败');
    return;
  }
  ctx.emit({ items, total: items.length, available: true }, () => {
    if (items.length === 0) return '邻国数据为空';
    // 结构可能多样，尽量提取常见字段
    const rows: (string | number)[][] = items.map((it) => {
      const o = it as Record<string, unknown>;
      const name = String(o.name ?? o.NAME ?? o.nm ?? '-');
      const raw = o.center ?? o.centerLngLat ?? o.centerPoint;
      const center = Array.isArray(raw) && raw.length === 2 ? (raw as [number, number]) : undefined;
      return [name, center ? fmtCoord(center) : '-'];
    });
    return [`邻国数据：${items.length} 条`, '', table(['名称', '中心坐标'], rows)].join('\n');
  });
}
