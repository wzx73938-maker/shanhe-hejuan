/**
 * 「融·合 · 同源山河」专题静态配置（构建时常量，零运行时数据依赖）。
 *
 * ## 文案原则（赛事原创性要求）
 * 本文件与相关组件**不生成任何图文内容、不叙写任何史实**。
 * 所有展示文字只有两类：
 *   1. 运行时从 `/api/attractions/:id` 现取的 `detail.summary`、
 *      `detail.sections[id=sec-history].paragraphs[0]`、`detail.images[0]`、
 *      `detail.references` 与 `/api/provinces/:adcode` 的 `overview`；
 *   2. 不涉及史实的功能性说明（筛选口径、数据口径、适配设备）。
 *
 * ## 统计口径（由 `node scripts/build-union-constants.mjs` 实算并校验）
 * - `provinceCount`：直接取 `data/regions/provinces.json` 数组长度 = 34，
 *   其中含 710000 台湾省 / 810000 香港特别行政区 / 820000 澳门特别行政区。
 * - `hmtAttractionCount`：遍历 `data/attractions/attractions.json`，
 *   以 `regionPath[0]` 归属 {710000, 810000, 820000} 的条目计数 = 60。
 *   分项实算为 台湾 22 / 香港 20 / 澳门 18。
 *   ⚠️ 口头交接里曾写成「香港 18 / 澳门 20」，与真实数据相反，此处以实算为准。
 * - 这些是**构建时常量**，不在运行时读取 JSON；主数据文件未被改动，
 *   `attractions.json` 仍为 813 条，展示链路另有可撤销的软过滤（见服务端）。
 */
import type { Attraction, AttractionTag } from 'travel-map-shared';

export const UNION_STATS = {
  /** provinces.json 数组长度（含港澳台 3 个省级行政区） */
  provinceCount: 34,
  /** 其中港澳台省级行政区数量 */
  hmtProvinceCount: 3,
  /** attractions.json 中归属港澳台的条目数 */
  hmtAttractionCount: 60,
  /** 分项实算：台湾省 / 香港特别行政区 / 澳门特别行政区 */
  taiwanCount: 22,
  hongkongCount: 20,
  macauCount: 18,
} as const;

/** 专题入口的预置标签：选覆盖最广的「人文」，保证点击后地图确有结果 */
export const UNION_DEFAULT_TAG: AttractionTag = 'humanity';

export interface UnionTheme {
  id: string;
  label: string;
  /** 每个母题只传 1 个 tag：服务端 tags 是 AND 语义，多传会求交集导致结果腰斩 */
  tag: AttractionTag;
  /** 功能性说明，不涉及史实 */
  hint: string;
}

export const UNION_THEMES: readonly UnionTheme[] = [
  { id: 'mazu', label: '妈祖信俗', tag: 'intangible', hint: '按「非物质」标签浏览已收录景点' },
  { id: 'hakka', label: '客家迁徙', tag: 'humanity', hint: '按「人文」标签浏览已收录景点' },
  { id: 'sunyatsen', label: '孙中山与近代记忆', tag: 'history', hint: '按「历史」标签浏览已收录景点' },
];

export interface UnionCompareSide {
  /** 'mainland' | 'hmt'，仅用于 DOM 标记，不参与任何文案推断 */
  key: 'mainland' | 'hmt';
  sideLabel: string;
  /** 景点 ID，已逐一核对在 data/attractions/attractions.json 中真实存在 */
  attractionId: string;
  /** 省级 adcode，用于取省份介绍 */
  provinceAdcode: string;
  provinceName: string;
}

export interface UnionComparePair {
  id: string;
  /** 主题名，非史实论断 */
  title: string;
  mainland: UnionCompareSide;
  hmt: UnionCompareSide;
}

/**
 * 3 组「两岸暨港澳」并列对照（不做 34 省全量对照）。
 * 两侧 ID 均已核对存在且具备 summary / sec-history / images / references 字段；
 * 组件仍按「字段可能缺失」编写，缺字段一律降级为占位文案。
 */
export const UNION_COMPARE_PAIRS: readonly UnionComparePair[] = [
  {
    id: 'mazu',
    title: '妈祖信俗 · 两地已收录景点',
    mainland: {
      key: 'mainland', sideLabel: '内地', attractionId: 'nat-350000-119',
      provinceAdcode: '350000', provinceName: '福建省',
    },
    hmt: {
      key: 'hmt', sideLabel: '港澳台', attractionId: 'nat-820000-331',
      provinceAdcode: '820000', provinceName: '澳门特别行政区',
    },
  },
  {
    id: 'hakka',
    title: '客家迁徙 · 两地已收录景点',
    mainland: {
      key: 'mainland', sideLabel: '内地', attractionId: 'sz-wangyezhou',
      provinceAdcode: '440000', provinceName: '广东省',
    },
    hmt: {
      key: 'hmt', sideLabel: '港澳台', attractionId: 'nat-710000-156',
      provinceAdcode: '710000', provinceName: '台湾省',
    },
  },
  {
    id: 'sunyatsen',
    title: '孙中山与近代记忆 · 两地已收录景点',
    mainland: {
      key: 'mainland', sideLabel: '内地', attractionId: 'nat-440000-182',
      provinceAdcode: '440000', provinceName: '广东省',
    },
    hmt: {
      key: 'hmt', sideLabel: '港澳台', attractionId: 'nat-810000-327',
      provinceAdcode: '810000', provinceName: '香港特别行政区',
    },
  },
];

export interface CompareView {
  name: string;
  summary: string;
  history: string;
  imageUrl: string | null;
  imageAlt: string;
  referenceTitle: string | null;
  referenceUrl: string | null;
}

/**
 * 从景点详情提取对照卡字段。
 *
 * 纯函数、无 React 依赖；对**任意**输入（null / 空对象 / 字段类型异常）都返回
 * 完整的占位视图，绝不抛错。这是「字段缺失时优雅降级」的唯一实现点。
 */
export function pickCompareFields(a: Attraction | null | undefined): CompareView {
  const detail = a?.detail;
  const sections = Array.isArray(detail?.sections) ? detail?.sections ?? [] : [];
  const historySection = sections.find((sec) => sec?.id === 'sec-history');
  const paragraphs = Array.isArray(historySection?.paragraphs) ? historySection?.paragraphs ?? [] : [];
  const images = Array.isArray(detail?.images) ? detail?.images ?? [] : [];
  const references = Array.isArray(detail?.references) ? detail?.references ?? [] : [];
  const firstImage = images[0];
  const firstRef = references[0];
  return {
    name: typeof a?.name === 'string' && a.name.length > 0 ? a.name : '未收录景点',
    summary: typeof detail?.summary === 'string' && detail.summary.length > 0 ? detail.summary : '暂无简介',
    history: typeof paragraphs[0] === 'string' && paragraphs[0].length > 0 ? paragraphs[0] : '暂无历史讲解',
    imageUrl: typeof firstImage?.url === 'string' && firstImage.url.length > 0 ? firstImage.url : null,
    imageAlt: typeof firstImage?.alt === 'string' ? firstImage.alt : '',
    referenceTitle: typeof firstRef?.title === 'string' && firstRef.title.length > 0 ? firstRef.title : null,
    referenceUrl: typeof firstRef?.url === 'string' && firstRef.url.length > 0 ? firstRef.url : null,
  };
}
