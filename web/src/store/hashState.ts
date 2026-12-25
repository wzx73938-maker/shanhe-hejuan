/**
 * URL hash 编解码 —— 让「筛选 / 测距 / 路线模式」可分享、可后退。
 *
 * ## 为什么要它
 *
 * 之前只有 `#/region/{adcode}` 一个形态，下钻结果能分享，但用户的筛选意图
 * （"我要看自然 + 历史、只看 5A"）完全留在内存里，刷新即丢。
 * 这对一个工具型产品是硬伤：用户复现不了自己看到的视图。
 *
 * ## 形态
 *
 *   #/region/{adcode}?tags=nature,history&types=5A,4A&mode=driving&measure=driving
 *
 * 无筛选时退化为旧的纯 `#/region/{adcode}`，保持既有深链与分享链接继续可用。
 *
 * ## 设计约束
 *
 * - **纯函数、无 store 依赖**：编码器只读传入的 state，解析器只返回字面量，
 *   App 决定是否 dispatch。这样单元测试不需要挂载 React。
 * - **解析必须宽容**：非法 tag / type / mode 一律丢弃而不是整条链接失效，
 *   用户粘贴了一个手改坏的链接时应该看到全国视图，而不是白屏。
 * - 所有字段过 `encodeURIComponent`，防止 `#` / `&` 出现在中文名里截断。
 */

import type { AttractionTag, AttractionType, RouteMode } from 'travel-map-shared';
import { TAG_ORDER, TYPE_ORDER } from '../components/FilterPanel';

export interface HashFilters {
  tags: AttractionTag[];
  types: AttractionType[];
  /** 测距交通方式（null = 未开启测距） */
  measure: RouteMode | null;
  /** 路线推荐交通方式 */
  routeMode: RouteMode;
}

const TAG_SET = new Set<string>(TAG_ORDER);
const TYPE_SET = new Set<string>(TYPE_ORDER);
const MODE_SET = new Set<string>(['driving', 'bicycling', 'railway']);

export const EMPTY_FILTERS: HashFilters = {
  tags: [],
  types: [],
  measure: null,
  routeMode: 'driving',
};

/** 只保留白名单内的 tag，保持 TAG_ORDER 的稳定顺序（避免 hash 因点击顺序抖动） */
function normalizeTags(list: string[]): AttractionTag[] {
  const hit = list.filter((t) => TAG_SET.has(t));
  return TAG_ORDER.filter((t) => hit.includes(t));
}

function normalizeTypes(list: string[]): AttractionType[] {
  const hit = list.filter((t) => TYPE_SET.has(t));
  return TYPE_ORDER.filter((t) => hit.includes(t));
}

/** 解析 `#/region/1234?...`，返回 null 表示「不是区域深链」 */
export function parseHash(raw: string): { adcode: string; filters: HashFilters } | null {
  const hash = raw.startsWith('#') ? raw.slice(1) : raw;
  const qIdx = hash.indexOf('?');
  const path = qIdx >= 0 ? hash.slice(0, qIdx) : hash;
  const search = qIdx >= 0 ? hash.slice(qIdx + 1) : '';
  const m = path.match(/^\/region\/(\d{4,12})$/);
  if (!m) return null;

  const params = new URLSearchParams(search);
  const split = (key: string): string[] =>
    (params.get(key) ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const measureRaw = params.get('measure');
  return {
    adcode: m[1],
    filters: {
      tags: normalizeTags(split('tags')),
      types: normalizeTypes(split('types')),
      measure: measureRaw && MODE_SET.has(measureRaw) ? (measureRaw as RouteMode) : null,
      routeMode: (params.get('mode') && MODE_SET.has(params.get('mode')!)) as RouteMode
        ? (params.get('mode') as RouteMode)
        : 'driving',
    },
  };
}

/**
 * 生成 region 深链。
 *
 * @param adcode 当前下钻末节点；传 null 表示回到全国（输出空 hash）
 */
export function buildRegionHash(adcode: string | null, filters: HashFilters): string {
  if (!adcode) return '';
  const params = new URLSearchParams();
  if (filters.tags.length > 0) params.set('tags', filters.tags.join(','));
  if (filters.types.length > 0) params.set('types', filters.types.join(','));
  if (filters.measure) params.set('measure', filters.measure);
  if (filters.routeMode !== 'driving') params.set('mode', filters.routeMode);
  const qs = params.toString();
  return `#/region/${adcode}${qs ? `?${qs}` : ''}`;
}

/** 旧形态的纯深链比较（SearchBox 用它判断"是否已在目标区域"） */
export function isSameRegionHash(raw: string, adcode: string): boolean {
  const parsed = parseHash(raw);
  return parsed !== null && parsed.adcode === adcode;
}