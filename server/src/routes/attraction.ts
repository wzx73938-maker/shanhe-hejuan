import { Router } from 'express';
import type { Attraction, AttractionFilter } from 'travel-map-shared';
import { loadAttractionMarkers, loadAttractions, loadChildren, loadProvinces } from '../lib/dataStore.js';
import { cache } from '../lib/cache.js';
import { haversineM } from '../lib/geo.js';

/**
 * 景点 API
 * - GET /api/attractions?regionAdcode=&types=&tags=  → 筛选后的景点标注列表
 * - GET /api/attractions/nearby?lng=&lat=&radiusKm=  → 距某点最近的景点
 * - GET /api/attractions/:id  → 景点详情
 *
 * 筛选语义：
 * - regionAdcode：返回归属该行政区域（含其子级）内的景点
 * - types：景点类型多选（逗号分隔）
 * - tags：筛选标签多选（逗号分隔）
 * 筛选状态由前端在各级下钻时保持并回传。
 */
export const attractionRouter = Router();

const ALL_REGION: AttractionFilter = {};

function filterAttractions(all: Attraction[], f: AttractionFilter): Attraction[] {
  return all.filter((a) => {
    if (f.regionAdcode && f.regionAdcode !== '100000') {
      // 100000（全国）匹配所有景点；其他 adcode 需在 regionPath 中
      if (!a.regionPath.includes(f.regionAdcode)) return false;
    }
    if (f.types && f.types.length > 0) {
      if (!f.types.includes(a.type)) return false;
    }
    if (f.tags && f.tags.length > 0) {
      if (!f.tags.every((t) => a.tags.includes(t))) return false;
    }
    return true;
  });
}

/**
 * 全国视图代表性抽样 —— 每省按等级排序取前 4 个，避免数百个 marker
 * 在全国视图密布导致视觉杂乱。仅在"全国视图（regionAdcode=100000）且
 * 无类型/标签筛选"时启用；下钻到省/市后仍返回全部，保证内容完整。
 */
function overviewSample(all: Attraction[], perProvince = 4): Attraction[] {
  const typeRank: Record<string, number> = {
    '5A': 0, '4A': 1, '3A': 2, '2A': 3,
    ancient_village: 4, residence: 5, urban_residence: 6, hotel: 7,
  };
  const byProv = new Map<string, Attraction[]>();
  for (const a of all) {
    const prov = a.regionPath[0] ?? a.regionAdcode;
    const list = byProv.get(prov) ?? [];
    list.push(a);
    byProv.set(prov, list);
  }
  const out: Attraction[] = [];
  for (const list of byProv.values()) {
    list.sort((x, y) => (typeRank[x.type] ?? 9) - (typeRank[y.type] ?? 9));
    out.push(...list.slice(0, perProvince));
  }
  return out;
}

function parseFilter(q: Record<string, unknown>): AttractionFilter {
  const f: AttractionFilter = { ...ALL_REGION };
  const r = q.regionAdcode;
  if (typeof r === 'string' && r) f.regionAdcode = r;
  const t = q.types;
  if (typeof t === 'string' && t) {
    f.types = t.split(',').filter(Boolean) as Attraction['type'][];
  }
  const tags = q.tags;
  if (typeof tags === 'string' && tags) {
    f.tags = tags.split(',').filter(Boolean) as Attraction['tags'];
  }
  return f;
}

/** 数值参数收敛到 [min,max]，非法/缺省用 fallback */
function clampNum(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

attractionRouter.get('/', (req, res) => {
  const filter = parseFilter(req.query as Record<string, unknown>);
  const key = `attr:${JSON.stringify(filter)}`;
  const cached = cache.attractions.get(key);
  if (cached) {
    res.json(cached);
    return;
  }
  const matched = filterAttractions(loadAttractions(), filter);
  // 全国视图（regionAdcode=100000）且无类型/标签筛选 → 代表性抽样，避免杂乱
  const isNationalOverview =
    (filter.regionAdcode ?? '100000') === '100000' &&
    (!filter.types || filter.types.length === 0) &&
    (!filter.tags || filter.tags.length === 0);
  const items = (isNationalOverview ? overviewSample(matched) : matched).map((a) => ({
    id: a.id,
    name: a.name,
    type: a.type,
    tags: a.tags,
    location: a.location,
    regionAdcode: a.regionAdcode,
    hasDetail: a.hasDetail,
  }));
  const body = { items, total: items.length, regionAdcode: filter.regionAdcode ?? null };
  cache.attractions.set(key, body);
  res.json(body);
});

attractionRouter.get('/markers', (_req, res) => {
  const items = loadAttractionMarkers();
  res.json({ items, total: items.length });
});

/**
 * 附近景点 —— 按球面直线距离返回最近的 N 个景点。
 *
 * ## 为什么用全量线性扫描而不是空间索引
 *
 * 全部景点 778 条，一次 O(n) 扫描 + 部分排序在 1ms 量级，
 * 建 R-tree / 四叉树反而引入索引同步与冷启动负担，不划算。
 * 数据量涨到十万级再换索引，届时本文件只需替换 `rankNearby` 内部实现。
 *
 * ## 距离语义
 *
 * `distanceMeters` 是**球面直线距离（haversine）**，不是路径距离 ——
 * 真实驾车/步行路径要调高德，会消耗配额且在 MOCK 模式下不可用。
 * 因此响应里显式带 `distanceKind: 'straight'`，前端必须如实展示，
 * 不能让用户误以为这是开车要走的距离。
 *
 * ⚠️ 本路由必须注册在 `/:id` 之前，否则会被 `/:id` 当成景点 id 吞掉。
 */
attractionRouter.get('/nearby', (req, res) => {
  const q = req.query as Record<string, unknown>;
  const lng = Number(q.lng);
  const lat = Number(q.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    res.status(400).json({ error: 'invalid_coord', message: '缺少或非法的 lng/lat 参数' });
    return;
  }
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
    res.status(400).json({ error: 'invalid_coord', message: '坐标超出经纬度范围' });
    return;
  }

  const radiusKm = clampNum(q.radiusKm, 50, 0.5, 500);
  const limit = Math.round(clampNum(q.limit, 8, 1, 50));
  const excludeId = typeof q.exclude === 'string' && q.exclude ? q.exclude : null;

  const filter = parseFilter(q);
  delete filter.regionAdcode;
  // 复用既有筛选语义（types 任一命中 / tags 全部满足），nearby 场景可选传
  const pool = filterAttractions(loadAttractions(), filter).filter((a) => a.id !== excludeId);

  const origin: [number, number] = [lng, lat];
  const radiusM = radiusKm * 1000;
  const items = pool
    .map((a) => ({ a, d: haversineM(origin, a.location) }))
    .filter((x) => x.d <= radiusM)
    .sort((x, y) => x.d - y.d)
    .slice(0, limit)
    .map(({ a, d }) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      tags: a.tags,
      location: a.location,
      regionAdcode: a.regionAdcode,
      hasDetail: a.hasDetail,
      distanceMeters: Math.round(d),
    }));

  res.json({
    items,
    total: items.length,
    center: origin,
    radiusKm,
    distanceKind: 'straight',
    /** 命中池被半径截断时提示，避免用户以为"附近只有这些" */
    truncated: items.length === limit,
  });
});

/**
 * 编辑精选（发现页内容源）
 * - 三组：必去地标（5A）/ 自然奇观（nature）/ 古韵人文（history|ancient）
 * - 每组按"有图优先 + 等级"排序取 12，附城市名与首图，供首页「发现」侧栏图文卡片使用。
 */
attractionRouter.get('/featured', (req, res) => {
  const regionAdcode =
    typeof req.query.regionAdcode === 'string' && /^\d{6,12}$/.test(req.query.regionAdcode)
      ? req.query.regionAdcode
      : '';
  const key = `attraction:featured:${regionAdcode || 'all'}`;
  type FeaturedItem = {
    id: string;
    name: string;
    type: string;
    tags: string[];
    city: string;
    image: string | null;
    playMinutes: number;
    location: [number, number];
  };
  type FeaturedGroup = { key: string; title: string; subtitle: string; items: FeaturedItem[] };
  const cached = cache.regions.get(key) as { groups: FeaturedGroup[] } | undefined;
  if (cached) {
    res.json(cached);
    return;
  }

  if (!cityNames) {
    cityNames = new Map();
    for (const p of loadProvinces()) {
      cityNames.set(p.adcode, p.name);
      for (const c of loadChildren(p.adcode)) cityNames.set(c.adcode, c.name);
    }
  }
  const cityOf = (a: Attraction): string => {
    for (let i = a.regionPath.length - 1; i >= 0; i--) {
      const name = cityNames!.get(a.regionPath[i]);
      if (name) return name;
    }
    return '';
  };
  const score = (a: Attraction): number =>
    (a.detail?.images?.length ? 1000 : 0) + (a.type === '5A' ? 100 : a.type === '4A' ? 50 : 0);
  const toItem = (a: Attraction): FeaturedItem => ({
    id: a.id,
    name: a.name,
    type: a.type,
    tags: a.tags,
    city: cityOf(a),
    image: a.detail?.images?.[0]?.url ?? null,
    playMinutes: a.detail?.playDurationMinutes ?? 0,
    location: a.location,
  });
  /** 跨组去重：同一景点只出现在一个分组里，让三组覆盖更多目的地 */
  const used = new Set<string>();
  const pick = (pred: (a: Attraction) => boolean, limit = 12): FeaturedItem[] => {
    const pool = loadAttractions()
      .filter((a) => (a.detail?.sections?.length ?? 0) > 0 && !used.has(a.id) && pred(a))
      .sort((x, y) => score(y) - score(x));
    // 按省分散（每轮每省最多取 1 个，轮转填满），避免同省景点扎堆
    const byProvince = new Map<string, Attraction[]>();
    for (const a of pool) {
      const p = a.regionPath[0] ?? '';
      const list = byProvince.get(p) ?? [];
      list.push(a);
      byProvince.set(p, list);
    }
    const queues = [...byProvince.entries()].sort((a, b) => score(b[1][0]) - score(a[1][0])).map((e) => e[1]);
    const out: Attraction[] = [];
    let round = 0;
    while (out.length < limit && queues.some((q) => q.length > round)) {
      for (const q of queues) {
        if (q[round]) out.push(q[round]);
        if (out.length >= limit) break;
      }
      round++;
    }
    const picked = out.slice(0, limit);
    picked.forEach((a) => used.add(a.id));
    return picked.map(toItem);
  };

  // 进入省/市/区县后：只给"本区域值得去"，内容随区域切换，避免任何层级都看全国榜单
  if (regionAdcode && regionAdcode !== '100000') {
    const local = loadAttractions().filter(
      (a) =>
        a.regionPath.includes(regionAdcode) &&
        (a.detail?.sections?.length ?? 0) > 0,
    );
    const localPicked = local
      .sort((x, y) => score(y) - score(x))
      .slice(0, 12)
      .map(toItem);
    const body = {
      groups: [
        {
          key: 'local',
          title: '本区域值得去',
          subtitle: `当前区域收录 ${local.length} 个景点，按等级与配图优先排列`,
          items: localPicked,
        },
      ] satisfies FeaturedGroup[],
    };
    cache.regions.set(key, body);
    res.json(body);
    return;
  }

  const body = {
    groups: [
      {
        key: 'landmark',
        title: '必去地标',
        subtitle: '国家 5A 级景区，第一次来中国值得直飞的目的地',
        items: pick((a) => a.type === '5A'),
      },
      {
        key: 'nature',
        title: '自然奇观',
        subtitle: '山川湖海与地貌奇景，按季节挑一处放空',
        items: pick((a) => a.type !== 'hotel' && a.tags.includes('nature')),
      },
      {
        key: 'heritage',
        title: '古韵人文',
        subtitle: '古城、古镇与寺庙，把历史走成一条路线',
        items: pick(
          (a) => a.type !== 'hotel' && (a.tags.includes('history') || a.tags.includes('ancient')),
        ),
      },
    ] satisfies FeaturedGroup[],
  };
  cache.regions.set(key, body);
  res.json(body);
});

/** 城市名映射缓存（adcode → 名称），首次请求时构建 */
let cityNames: Map<string, string> | null = null;

attractionRouter.get('/:id', (req, res) => {
  const all = loadAttractions();
  const a = all.find((x) => x.id === req.params.id);
  if (!a) {
    res.status(404).json({ error: 'not_found', message: `无此景点: ${req.params.id}` });
    return;
  }
  res.json(a);
});
