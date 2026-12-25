/**
 * route 命令组 —— 路线规划与测距。
 *
 * 全部经 cli/backend.ts 调用真实后端（高德 API 或 mock 离线算法），
 * 并遵守与服务端一致的 2 req/s 限流。
 *
 * 坐标系说明：输入坐标为 GCJ-02（与前端 Leaflet/高德一致），
 * 不要传 WGS-84 —— 本项目已完成火星坐标系偏移处理。
 */

import type { RouteMode, RouteResult } from 'travel-map-shared';
import { CliUsageError, optString } from '../args.js';
import { isMockMode } from '../../config.js';
import { parseCoordStr, parseMode, planDistance, planRoute } from '../backend.js';
import { fmtCoord, fmtDistance, fmtDuration, table, warning } from '../output.js';
import type { CommandContext } from '../types.js';

const MODE_LABEL: Record<RouteMode, string> = {
  driving: '自驾',
  bicycling: '骑行',
  railway: '高铁/公交',
};

/** tm route plan <origin> <destination> */
export async function routePlan(
  ctx: CommandContext,
  args: string[],
  opts: Record<string, string | boolean>,
): Promise<void> {
  const o = args[0];
  const d = args[1];
  if (!o || !d) {
    throw new CliUsageError(
      '缺少坐标参数',
      '用法: tm route plan <起点lng,lat> <终点lng,lat> [--mode driving|bicycling|railway] [--city1 adcode] [--city2 adcode]',
    );
  }
  const mode = parseMode(optString(opts, 'mode'));
  const origin = parseCoordStr(o, '起点');
  const destination = parseCoordStr(d, '终点');
  const city1 = optString(opts, 'city1');
  const city2 = optString(opts, 'city2');

  const { result, hasCityFallback } = await planRoute(mode, origin, destination, city1, city2);

  ctx.emit({ ...result, hasCityFallback, modeLabel: MODE_LABEL[mode] }, () => {
    const lines = [
      `${MODE_LABEL[mode]}路线：${result.origin[0].toFixed(4)},${result.origin[1].toFixed(4)} → ${result.destination[0].toFixed(4)},${result.destination[1].toFixed(4)}`,
      '',
      table(
        ['距离', '预计耗时', '数据来源'],
        [[fmtDistance(result.distance), fmtDuration(result.duration), result.isMock ? 'mock 近似' : '高德 API']],
        ['right', 'right', 'left'],
      ),
    ];
    if (result.transit) lines.push('', `换乘提示：${result.transit}`);
    if (result.polyline) {
      const pts = result.polyline.split(';');
      lines.push('', `轨迹点数：${pts.length}`);
    }
    if (result.isMock) {
      lines.push(
        '',
        '⚠ mock 模式：距离为球面直线距离 × 系数得到，非真实路网距离。',
        '  设置 .env 中的 AMAP_WEB_KEY 可获得真实路网数据。',
      );
    }
    if (hasCityFallback && mode === 'railway') {
      lines.push(
        '',
        '⚠ 未提供 --city1/--city2：已退化为经度四舍五入近似（对齐服务端兜底逻辑）。',
        '  铁路/公交建议传入真实城市 adcode 以获得准确换乘方案。',
      );
    }
    return lines.join('\n');
  });
}

/** tm route distance <origin> <destination> */
export async function routeDistance(ctx: CommandContext, args: string[]): Promise<void> {
  const o = args[0];
  const d = args[1];
  if (!o || !d) {
    throw new CliUsageError(
      '缺少坐标参数',
      '用法: tm route distance <点1lng,lat> <点2lng,lat> [更多点...]',
    );
  }
  const origin = parseCoordStr(o, '起点');
  const destination = parseCoordStr(d, '终点');
  const result = await planDistance(origin, destination);

  ctx.emit(result, () =>
    [
      `驾车距离：${fmtDistance(result.distance)}，预计 ${fmtDuration(result.duration)}`,
      `数据来源：${result.isMock ? 'mock 近似' : '高德 API'}`,
      ...(result.isMock ? ['', '⚠ mock 模式为球面近似值'] : []),
    ].join('\n'),
  );
}

/** 多个点两两测距（矩阵），用于评估景点密集度 */
export async function routeMatrix(ctx: CommandContext, args: string[]): Promise<void> {
  const coords = args.map((s, i) => parseCoordStr(s, `第 ${i + 1} 个点`));
  if (coords.length < 2) {
    throw new CliUsageError(
      '至少需要 2 个点',
      '用法: tm route matrix <点1> <点2> [点3...]',
    );
  }

  const rows: { from: number; to: number; distance: number; duration: number }[] = [];
  for (let i = 0; i < coords.length; i += 1) {
    for (let j = i + 1; j < coords.length; j += 1) {
      const r = await planDistance(coords[i], coords[j]);
      rows.push({ from: i, to: j, distance: r.distance, duration: r.duration });
    }
  }
  const total = rows.reduce((s, r) => s + r.distance, 0);

  ctx.emit({ points: coords, legs: rows, totalDistance: total, isMock: isMockMode() }, () =>
    [
      `${coords.length} 个点，共 ${rows.length} 段两两距离：`,
      '',
      table(
        ['段', '距离', '耗时'],
        rows.map((r) => [`${r.from} → ${r.to}`, fmtDistance(r.distance), fmtDuration(r.duration)]),
        ['left', 'right', 'right'],
      ),
      '',
      `合计：${fmtDistance(total)}`,
      ...(isMockMode() ? ['', '⚠ mock 模式为球面近似值'] : []),
    ].join('\n'),
  );
}

/** tm route itinerary <点1> <点2> ... —— 多点路线与顺序建议 */
export async function routeItinerary(
  ctx: CommandContext,
  args: string[],
  opts: Record<string, string | boolean>,
): Promise<void> {
  if (args.length < 2) {
    throw new CliUsageError(
      '至少需要 2 个坐标点',
      '用法: tm route itinerary <点1lng,lat> <点2lng,lat> [点3...] [--mode driving|bicycling|railway] [--optimize]',
    );
  }
  const coords = args.map((s, i) => parseCoordStr(s, `第 ${i + 1} 个点`));
  const mode = parseMode(optString(opts, 'mode'));
  const optimize = opts['optimize'] === true || opts['optimize'] === 'true';

  // 顺序优化：最近邻启发式（基于球面距离，不消耗 API 配额）
  let order = coords.map((_, i) => i);
  let heuristicKm = 0;
  if (optimize && coords.length > 2) {
    const remaining = new Set(coords.map((_, i) => i));
    const chain = [0];
    remaining.delete(0);
    while (remaining.size > 0) {
      const cur = chain[chain.length - 1];
      let best = -1;
      let bestD = Infinity;
      for (const cand of remaining) {
        const d = haversineKm(coords[cur], coords[cand]);
        if (d < bestD) {
          bestD = d;
          best = cand;
        }
      }
      chain.push(best);
      remaining.delete(best);
    }
    order = chain;
    for (let i = 0; i + 1 < order.length; i += 1) {
      heuristicKm += haversineKm(coords[order[i]], coords[order[i + 1]]);
    }
  }

  const points = order.map((i) => coords[i]);
  const legs: RouteResult[] = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const r = await planRoute(mode, points[i], points[i + 1]);
    legs.push(r.result);
  }
  const totalDistance = legs.reduce((s, l) => s + l.distance, 0);
  const totalDuration = legs.reduce((s, l) => s + l.duration, 0);

  const data = {
    mode,
    modeLabel: MODE_LABEL[mode],
    optimized: optimize,
    order,
    points,
    legs,
    totalDistance,
    totalDuration,
    heuristicKm: optimize ? Math.round(heuristicKm * 1000) : null,
    isMock: isMockMode(),
  };

  ctx.emit(data, () => {
    const lines: string[] = [];
    lines.push(`${MODE_LABEL[mode]}行程：${points.length} 个点，${legs.length} 段`);
    if (optimize) {
      lines.push(`已按最近邻启发式重排顺序（原始索引 → 访问顺序：${order.join(' → ')}）`);
      lines.push(`直线启发式总长：${fmtDistance(Math.round(heuristicKm * 1000))}`);
    }
    lines.push('');
    lines.push(
      table(
        ['段', '起点', '终点', '距离', '耗时'],
        legs.map((l, i) => [
          `${i + 1}`,
          fmtCoord(l.origin),
          fmtCoord(l.destination),
          fmtDistance(l.distance),
          fmtDuration(l.duration),
        ]),
        ['right', 'left', 'left', 'right', 'right'],
      ),
    );
    lines.push('', `合计：${fmtDistance(totalDistance)}，${fmtDuration(totalDuration)}`);
    if (isMockMode()) {
      lines.push('', '⚠ mock 模式：距离为球面近似 × 系数，非真实路网。');
    }
    return lines.join('\n');
  });
}

/** 球面距离（公里）—— 复用 lib/mock.ts 的 haversine 以保持与离线算法一致 */
function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return (2 * R * Math.asin(Math.sqrt(h))) / 1000;
}
