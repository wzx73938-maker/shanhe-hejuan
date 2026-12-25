import type { AttractionTag, AttractionType } from 'travel-map-shared';

/** 景点类型 → 颜色/标签/图标 映射 */
export const TYPE_META: Record<
  AttractionType,
  { label: string; color: string; icon: string }
> = {
  '5A': { label: '5A级景区', color: '#e6a23c', icon: '5A' },
  '4A': { label: '4A级景区', color: '#f6c344', icon: '4A' },
  '3A': { label: '3A级景区', color: '#95d475', icon: '3A' },
  '2A': { label: '2A级景区', color: '#79bbff', icon: '2A' },
  hotel: { label: '经济型酒店', color: '#b37feb', icon: '🏨' },
  residence: { label: '名人故居', color: '#f56c6c', icon: '🏡' },
  ancient_village: { label: '古村落', color: '#67c23a', icon: '⛩️' },
  urban_residence: { label: '现代化都市居所', color: '#409eff', icon: '🏙️' },
};

/** 筛选标签 → 中文 */
export const TAG_LABELS: Record<AttractionTag, string> = {
  modern: '现代化',
  ancient: '古代',
  humanity: '人文',
  history: '历史',
  nature: '自然',
  non_nature: '非自然',
  intangible: '非物质',
  tangible: '物质',
};

/** 区域级别 → 中文 */
export const LEVEL_LABELS: Record<string, string> = {
  country: '全国',
  province: '省份',
  city: '市',
  district: '区/县',
  town: '乡镇',
  village: '村',
};

/** 交通方式 → 中文 */
export const ROUTE_MODE_LABELS: Record<string, string> = {
  driving: '自驾',
  bicycling: '自行车',
  railway: '高铁',
};

/** 各类型对应的标签语义（用于"类型"标签快速映射到"筛选"标签） */
export const TYPE_DEFAULT_TAGS: Record<AttractionType, AttractionTag[]> = {
  '5A': ['nature', 'history'],
  '4A': ['nature', 'history'],
  '3A': ['nature', 'humanity'],
  '2A': ['humanity'],
  hotel: ['modern', 'non_nature'],
  residence: ['history', 'humanity'],
  ancient_village: ['ancient', 'history', 'tangible'],
  urban_residence: ['modern', 'non_nature'],
};

/**
 * 点状行政区域（乡镇/村）范围圈样式。
 *
 * 背景：区县及以下层级无行政边界数据（DataV 不提供），只能用中心点 + 半径画圆
 * 表达管辖范围。此前样式硬编码在两个引擎里且存在三个问题：
 * 1. 颜色 #e6a23c 与 TYPE_META['5A'].color 完全相同 → 用户误以为圆圈是景点范围
 * 2. fillOpacity 0.05 过低，密集区县（如 88 个乡镇）叠加后形成大面积黄雾
 * 3. 未指定 renderer，Leaflet 会懒加载独立 SVG 渲染器（z-index 200），
 *    而省界画在共享 Canvas 渲染器上（z-index 100）→ 两者不在同一渲染管线，
 *    圆圈边缘因 SVG 抗锯齿而显得"模糊"
 */
export const POINT_AREA_STYLE = {
  /** 蓝色系与景点橙黄系明确区分，表示"行政区范围"而非"景点" */
  color: '#2f7fd1',
  fillColor: '#2f7fd1',
  weight: 1.8,
  opacity: 0.75,
  /** 略高于此前的 0.05：单圈仍清晰，密集时也不会糊成一片 */
  fillOpacity: 0.1,
  /** 虚线段更长，避免小尺度下被抗锯齿糊成实线 */
  dashArray: '6 5',
  /** 中心点标记的配色（与范围圈同色系） */
  markerColor: '#2f7fd1',
} as const;

/** 单一区县内最多绘制的范围圈数量（超出则只保留中心点，避免重叠糊成一片） */
export const MAX_POINT_AREAS_PER_DISTRICT = 30;

/**
 * 行政区边界（省/市/区县）多边形样式。
 * 从引擎硬编码中抽到这里，与 TOWN_AREA_STYLE 配对维护。
 */
export const REGION_AREA_STYLE = {
  color: '#8fb3d9',
  weight: 1.2,
  opacity: 0.65,
  fillColor: '#7ba7d9',
  fillOpacity: 0.05,
} as const;

/**
 * 乡镇示意范围（Voronoi 分区）多边形样式。
 *
 * ⚠️ 这是**示意范围**，非真实行政边界 —— DataV 不提供乡镇级边界，
 * 由中心点按最近邻划分生成。视觉上刻意比省/市/区县边界更淡、更细，
 * 让用户能分辨"这是推算的示意，不是实测边界"。
 *
 * 相比原先的圆圈：相邻乡镇共享边界线，视觉上是一片连续的区域划分，
 * 而不是一个套一个的圆。
 */
export const TOWN_AREA_STYLE = {
  color: '#5b8fc9',
  weight: 1,
  opacity: 0.7,
  fillColor: '#7ba7d9',
  /** 淡填充：能看出区块但不至于盖住底图上的景点 */
  fillOpacity: 0.1,
  /** 地名标签字号（比区县小一级） */
  labelScale: 0.82,
} as const;

/**
 * 外部平台注册表 —— 详情页「去看看」入口。
 *
 * 设计原则（重要）：
 * 一个链接要么是**可直接打开的权威页面**，要么是**明确标注的搜索入口**，
 * 绝不能是「看起来能跳、实际跳到无效页」的假链接。
 *
 * ⚠️ 下面每个 URL 都在 2026-10-04 用 curl 实测过 HTTP 状态码，
 *    不是照抄网上抄来的「看起来对」的路径。实测记录见每项注释。
 *    平台改版后这些路径可能失效，届时应重新探测而非猜测。
 *
 * 平台分三类：
 * - `search`：有稳定公开搜索 URL（实测 200），能直达站内搜索结果
 * - `home`：只能跳首页（搜索页不可用/反爬拦截），UI 上标为「去网站搜」
 */
export interface PlatformLink {
  /** 平台标识 */
  id: 'xhs' | 'douyin' | 'mafengwo' | 'ctrip' | 'qunar' | 'baidu' | 'wikipedia' | 'amap';
  /** 显示名 */
  label: string;
  /** 图标（emoji，避免额外依赖） */
  icon: string;
  /** CSS 主色，用于 hover 与左侧色条 */
  color: string;
  /** search=站内搜索页可达；home=仅首页可达 */
  kind: 'search' | 'home';
  /** 由景点名构造目标 URL */
  buildUrl: (name: string) => string;
}

/**
 * 构造搜索 URL 的通用工具。
 * 用 URLSearchParams 编码，避免中文与特殊字符导致 URL 失效 ——
 * 这是「链接跳不过去」的常见技术原因。
 */
function searchUrl(base: string, param: string, q: string): string {
  return `${base}?${param}=${encodeURIComponent(q)}`;
}

export const PLATFORMS: Record<PlatformLink['id'], PlatformLink> = {
  // —— 实测 200：站内搜索页可直接打开 ——
  amap: {
    id: 'amap',
    label: '高德地图',
    icon: '🧭',
    color: '#027aff',
    kind: 'search',
    // 实测 302→200（amap_migrate_retry=1 后落到搜索结果）
    buildUrl: (n) => `https://www.amap.com/search?query=${encodeURIComponent(n)}`,
  },
  baidu: {
    id: 'baidu',
    label: '百度百科',
    icon: '📖',
    color: '#2932e1',
    kind: 'search',
    // 实测 200。百度百科词条名与景点名常不一致（搜索"瑶琳仙境"未必有条目），
    // 故走 /search?word= 而非 /item/，保证一定能打开并看到结果。
    buildUrl: (n) => searchUrl('https://baike.baidu.com/search', 'word', n),
  },
  wikipedia: {
    id: 'wikipedia',
    label: '维基百科',
    icon: '📚',
    color: '#636466',
    kind: 'search',
    // 实测 200
    buildUrl: (n) => searchUrl('https://zh.wikipedia.org/w/index.php', 'search', n),
  },
  xhs: {
    id: 'xhs',
    label: '小红书',
    icon: '📕',
    color: '#ff2442',
    kind: 'search',
    // 实测 301→200（带 type=51 时直接 200）
    buildUrl: (n) =>
      `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(n)}&type=51`,
  },
  douyin: {
    id: 'douyin',
    label: '抖音',
    icon: '🎵',
    color: '#161823',
    kind: 'search',
    // 实测 200
    buildUrl: (n) => searchUrl('https://www.douyin.com/search', 'keyword', n),
  },
  qunar: {
    id: 'qunar',
    label: '去哪儿',
    icon: '🐤',
    color: '#00afc7',
    kind: 'search',
    // 实测 200。注意路径形态是 /search/all/{关键词}（非 ?q=，那个返回 404）
    buildUrl: (n) => `https://travel.qunar.com/search/all/${encodeURIComponent(n)}`,
  },

  // —— 实测仅首页可达：搜索页404 或被反爬拦截（202）——
  ctrip: {
    id: 'ctrip',
    label: '携程',
    icon: '✈️',
    color: '#2577e3',
    kind: 'home',
    // 实测 you.ctrip.com/searchsite/all?query=... 返回 404（PC 与 m 端均是），
    // 官网首页 200。跳首页并在 UI 标注「去网站搜」，比跳 404 更有用。
    buildUrl: () => 'https://you.ctrip.com/',
  },
  mafengwo: {
    id: 'mafengwo',
    label: '马蜂窝',
    icon: '🐝',
    color: '#ff6600',
    kind: 'home',
    // 实测 /search?q= 与 /search/dianping/q- 均 404；首页返回 202（反爬校验，
    // 浏览器打开正常）。故跳首页。
    buildUrl: () => 'https://www.mafengwo.cn/',
  },
};

/** 详情页展示的平台顺序（先权威、后UGC） */
export const PLATFORM_ORDER: PlatformLink['id'][] = [
  'amap',
  'baidu',
  'wikipedia',
  'ctrip',
  'mafengwo',
  'xhs',
  'douyin',
  'qunar',
];

/** 来源类型 → 中文标签（用于「参考来源」区块） */
export const REFERENCE_KIND_LABELS: Record<string, string> = {
  official: '官网',
  gov: '政府',
  wiki: '百科',
  video: '视频',
  media: '媒体',
};

/**
 * 链接健康度：把 URL 归类，用于 UI 上如实告知用户点击后会发生什么。
 * - `search`：站内搜索页，一定能打开
 * - `item`：具体条目页，最理想
 * - `insecure`：明文 http，部分站点会被浏览器拦截
 */
export function urlKind(u: string): 'item' | 'search' | 'insecure' | 'unknown' {
  if (u.startsWith('http://')) return 'insecure';
  if (/\/(item|article|entries?)\//.test(u) || /[?&]id=\d+/.test(u)) return 'item';
  if (/[?&](word|search|query|keyword|q)=/.test(u)) return 'search';
  return 'unknown';
}

/**
 * 展示用的 URL 文本：去掉协议头与 `www.`，超长截断。
 * 详情页曾直接渲染完整 URL（含中文百分号编码串），可读性极差。
 */
export function prettyUrl(u: string, max = 42): string {
  let s = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
  if (s.length > max) s = `${s.slice(0, max - 1)}…`;
  return s;
}

