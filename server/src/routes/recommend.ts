import { Router } from 'express';
import type { AttractionFilter, AttractionType } from 'travel-map-shared';
import { loadAttractions } from '../lib/dataStore.js';
import {
  THEME_DESCRIPTIONS,
  THEME_TAGS,
  recommend,
  type RecommendResult,
} from '../lib/recommend.js';
import { createIpRateLimiter } from '../lib/security.js';

/**
 * 路线推荐 API
 * - GET /api/recommend/themes                        → 可用兴趣主题
 * - GET /api/recommend/plan?themes=&start=&hours=&…   → 生成分日行程
 *
 * 算法为纯本地计算（Knapsack 贪心 + 最近邻 + 2-opt），不消耗高德配额。
 */
export const recommendRouter = Router();

// 纯计算，但每次要遍历 778 条景点并做 O(n²) 的 2-opt，限制并发以免拖慢服务
recommendRouter.use(createIpRateLimiter({ windowMs: 10_000, max: 20 }));

/** GET /api/recommend/themes */
recommendRouter.get('/themes', (_req, res) => {
  const items = Object.keys(THEME_TAGS).map((name) => ({
    name,
    description: THEME_DESCRIPTIONS[name] ?? '',
    tags: THEME_TAGS[name],
  }));
  res.json({ items, total: items.length });
});

/**
 * GET /api/recommend/plan
 *
 * 查询参数：
 * - themes     兴趣主题，逗号分隔（可选）
 * - types      景点类型，逗号分隔（可选）
 * - region     限定区域 adcode（可选，默认全国）
 * - lng,lat    出发坐标（可选，作为路线固定起点）
 * - hours      每天可用小时数（默认 8，范围 1~16）
 * - days       期望天数（默认 2，用于推导 maxStops；范围 1~7）
 * - mode       driving|bicycling|railway|walking（默认 driving）
 * - maxStops   最多推荐景点数（可选，覆盖 days 的推导）
 */
recommendRouter.get('/plan', (req, res) => {
  const q = req.query as Record<string, string | undefined>;

  const themes = (q.themes ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const badTheme = themes.filter((t) => !(t in THEME_TAGS));
  if (badTheme.length > 0) {
    res.status(400).json({
      error: 'invalid_themes',
      message: `未知兴趣主题: ${badTheme.join(', ')}；可用主题见 GET /api/recommend/themes`,
    });
    return;
  }

  const types = (q.types ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean) as AttractionType[];

  const hours = clampNum(q.hours, 8, 1, 16);
  const days = clampNum(q.days, 2, 1, 7);
  const mode = (q.mode ?? 'driving') as 'driving';
  if (!['driving', 'bicycling', 'railway', 'walking'].includes(mode)) {
    res.status(400).json({ error: 'invalid_mode', message: 'mode 须为 driving|bicycling|railway|walking' });
    return;
  }

  // 出发坐标：两者都给才生效
  let start: [number, number] | undefined;
  if (q.lng !== undefined && q.lat !== undefined) {
    const lng = Number(q.lng);
    const lat = Number(q.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng < -180 || lng > 180 || lat < -90 || lat > 90) {
      res.status(400).json({ error: 'invalid_coord', message: 'lng/lat 需为合法经纬度' });
      return;
    }
    start = [lng, lat];
  }

  // 候选池：按区域过滤后再交给算法。region 走归属链语义（与景点筛选一致）。
  const filter: AttractionFilter = {};
  if (q.region && q.region !== '100000') filter.regionAdcode = q.region;
  if (types.length > 0) filter.types = types;

  const pool = loadAttractions().filter((a) => {
    if (filter.regionAdcode && !a.regionPath.includes(filter.regionAdcode)) return false;
    if (filter.types && filter.types.length > 0 && !filter.types.includes(a.type)) return false;
    return true;
  });

  if (pool.length === 0) {
    res.status(404).json({
      error: 'no_candidates',
      message: '该范围内没有符合条件的景点，请放宽 region / types / themes',
    });
    return;
  }

  // 跨区域可行性检查 —— 这不是"优化"能解决的问题，而是语义问题。
  //
  // 全国范围的候选散落在上千公里之外。若用户没指定目的地就要求 3 天行程，
  // 无论怎么排序都会得到"交通 1000 分 / 游览 1350 分"这种赶路占比近 8 成的
  // 结果——算法没错，硬凑出来的行程本身没有意义。
  //
  // 这里明确告知而不是硬生成：让用户先选目的地，是更诚实的做法。
  if (!filter.regionAdcode) {
    const cities = new Set(pool.map((a) => a.regionPath[1]).filter(Boolean));
    // 候选横跨的城市数远超可接受的赶路范围
    if (cities.size > Math.max(3, days * 2)) {
      res.status(400).json({
        error: 'scope_too_broad',
        message:
          `候选景点横跨 ${cities.size} 个城市，无法在 ${days} 天内合理串成一条路线。` +
          '请先在地图上下钻选定目的地（省/市/区县），再生成推荐路线。',
        hint: { candidateCities: cities.size, requestedDays: days },
      });
      return;
    }
  }

  // 每天装 3 个景点作为默认密度，据此推导 maxStops
  const derivedMaxStops = clampNum(q.maxStops, days * 3, 2, 20);

  const result: RecommendResult = recommend(pool, {
    themes,
    types,
    start,
    hoursPerDay: hours,
    days,
    mode,
    maxStops: derivedMaxStops,
    poolLimit: Math.max(derivedMaxStops, 12),
  });

  // ⚠️ 注意：不能写 `{ ...result, days }` —— result.days 是分日行程数组，
  // 顶层再放一个 days（天数）会把它覆盖成数字，前端拿不到行程。
  // 请求参数统一放进 params，避免与 result 字段撞名。
  res.json({
    ...result,
    region: filter.regionAdcode ?? null,
    params: { hours, days, mode, themes, region: filter.regionAdcode ?? null },
  });
});

function clampNum(v: string | undefined, dflt: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}
