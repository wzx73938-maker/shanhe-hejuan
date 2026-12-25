/**
 * 景点筛选 —— 薄复刻 routes/attraction.ts 的闭包逻辑。
 *
 * 对应原实现：filterAttractions (attraction.ts:21-35)、
 *             overviewSample (attraction.ts:42-60)
 *
 * ⚠️ 复刻时必须保持的两个非对称语义（Agent 易踩坑）：
 * 1. types 是 **OR**（任一匹配即命中），tags 是 **AND**（须全部匹配）
 * 2. 区域筛选用 `regionPath.includes()`，不是 adcode 前缀匹配
 *
 * ⚠️ 全国视图抽样：`regionAdcode=100000` 且无 types/tags 筛选时，每省只取
 * 前 4 个（按等级排序）。这是为避免地图 marker 密布的视觉优化。CLI 默认
 * 复刻该行为（与 HTTP 端点一致），但可用 `noSample` 关闭以获取完整列表。
 * 此行为会在输出中显式标注，避免 Agent 误以为数据缺失。
 */

import type { Attraction, AttractionFilter, AttractionMarker } from 'travel-map-shared';
import { loadAttractions } from '../../lib/dataStore.js';

const ALL_REGION: AttractionFilter = {};

/** 对应 attraction.ts:21-35 */
export function filterAttractions(all: Attraction[], f: AttractionFilter): Attraction[] {
  return all.filter((a) => {
    if (f.regionAdcode && f.regionAdcode !== '100000') {
      // 100000（全国）匹配所有；其他 adcode 需在 regionPath 中（天然含所有子级）
      if (!a.regionPath.includes(f.regionAdcode)) return false;
    }
    if (f.types && f.types.length > 0) {
      if (!f.types.includes(a.type)) return false; // OR 语义
    }
    if (f.tags && f.tags.length > 0) {
      if (!f.tags.every((t) => a.tags.includes(t))) return false; // AND 语义
    }
    return true;
  });
}

/** 对应 attraction.ts:42-60 */
export function overviewSample(all: Attraction[], perProvince = 4): Attraction[] {
  const typeRank: Record<string, number> = {
    '5A': 0,
    '4A': 1,
    '3A': 2,
    '2A': 3,
    ancient_village: 4,
    residence: 5,
    urban_residence: 6,
    hotel: 7,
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

/** 判断是否触发全国视图抽样（attraction.ts:87-90） */
export function isNationalOverview(f: AttractionFilter): boolean {
  return (
    (f.regionAdcode ?? '100000') === '100000' &&
    (!f.types || f.types.length === 0) &&
    (!f.tags || f.tags.length === 0)
  );
}

/** 裁剪为 marker 形态（与 attraction.ts:92-99 字段一致） */
export function toMarker(a: Attraction): AttractionMarker {
  return {
    id: a.id,
    name: a.name,
    type: a.type,
    tags: a.tags,
    location: a.location,
    regionAdcode: a.regionAdcode,
    hasDetail: a.hasDetail,
  };
}

export interface AttractionQuery {
  filter: AttractionFilter;
  /** 关闭全国视图抽样，返回完整匹配结果 */
  noSample?: boolean;
  /** 限制返回条数（0 或 undefined = 不限） */
  limit?: number;
}

export interface AttractionQueryResult {
  items: AttractionMarker[];
  /** 匹配总数（抽样前） */
  total: number;
  /** 抽样后实际返回数 */
  returned: number;
  regionAdcode: string | null;
  /** 是否应用了全国视图抽样 */
  sampled: boolean;
  /** 抽样说明，供 Agent 理解数据为何被裁剪 */
  sampleNote: string | null;
  /** 筛选语义提示 */
  filterNote: string;
}

/** 执行景点查询 */
export function queryAttractions(q: AttractionQuery): AttractionQueryResult {
  const matched = filterAttractions(loadAttractions(), q.filter);
  const useSample = !q.noSample && isNationalOverview(q.filter);
  const items = useSample ? overviewSample(matched) : matched;

  const limited = q.limit && q.limit > 0 ? items.slice(0, q.limit) : items;
  const markers = limited.map(toMarker);

  return {
    items: markers,
    total: matched.length,
    returned: markers.length,
    regionAdcode: q.filter.regionAdcode ?? null,
    sampled: useSample,
    sampleNote: useSample
      ? `全国视图代表性抽样：每省按等级取前 4 个（共 ${markers.length} 条，完整匹配 ${matched.length} 条）。加 --no-sample 或传 --types/--tags 可取完整列表。`
      : null,
    filterNote: '筛选语义：types 为「任一匹配」(OR)，tags 为「全部匹配」(AND)；区域按 regionPath 归属链匹配（含所有子级）。',
  };
}

/** 统计全部景点的类型与标签分布，供 info capabilities 使用 */
export function attractionStats(): {
  total: number;
  byType: Record<string, number>;
  byTag: Record<string, number>;
  withDetail: number;
} {
  const all = loadAttractions();
  const byType: Record<string, number> = {};
  const byTag: Record<string, number> = {};
  let withDetail = 0;
  for (const a of all) {
    byType[a.type] = (byType[a.type] ?? 0) + 1;
    for (const t of a.tags) byTag[t] = (byTag[t] ?? 0) + 1;
    if (a.hasDetail) withDetail += 1;
  }
  return { total: all.length, byType, byTag, withDetail };
}

/** 全部合法的景点类型（取自 shared/types.ts 的 AttractionType） */
export const ATTRACTION_TYPES = ['5A', '4A', '3A', '2A', 'hotel', 'residence', 'ancient_village', 'urban_residence'] as const;

/** 全部合法的景点标签 */
export const ATTRACTION_TAGS = [
  'modern',
  'ancient',
  'humanity',
  'history',
  'nature',
  'non_nature',
  'intangible',
  'tangible',
] as const;
