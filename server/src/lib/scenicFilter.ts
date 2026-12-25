/**
 * 非景区类型「软过滤」规则 —— 2026 华灿奖赛前数据清理（仅作用于展示链路）。
 *
 * ## 背景
 * `data/attractions/attractions.json` 共 813 条，其中 32 条并非景区：
 *   - `urban_residence` 31 条（如「杭州钱江新城CBD」，现代化都市居所）
 *   - `hotel`            1 条（如「如家酒店（杭州西湖店）」，经济型酒店）
 * 它们是采集阶段混入的住宿 / 都市居所条目，出现在地图标记、列表、推荐、
 * 母题结果里会稀释「景区地图」的产品语义。
 *
 * ## 为什么是「软」过滤
 * - **不删主数据**：`attractions.json` 原文件零改动，813 的计数不变；
 *   统计脚本、备份、后续素材补齐流程全部照常工作。
 * - **可一键撤销**：把下面的 `NON_SCENIC_TYPES` 置为空数组 `[]`，
 *   所有链路立即恢复原始 813 条，无需改动任何调用点。
 *
 * ## 过滤点选型（与架构师初判的差异，以真实代码为准）
 * 架构师建议放在 `routes/attraction.ts::filterAttractions`，但真实代码里
 * 该函数只被 `/attractions` 与 `/nearby` 调用，`/markers`、`/featured`、
 * `/recommend/plan`、`/:id` 全部绕过它 —— 无法覆盖「推荐」链路。
 * `lib/dataStore.ts::loadAttractions()` 才是所有 HTTP 路由与 CLI 的共同数据源，
 * 因此以它作**主过滤点**，一处即覆盖地图标记 / 列表 / 推荐 / 母题结果。
 * `routes/search.ts` 直接读 JSON 文件（旁路），必须单独复用本规则，
 * 否则搜索候选里仍会漏出这些条目，且点开详情会撞上 404。
 */
import type { Attraction, AttractionType } from 'travel-map-shared';

/** 需从面向游客的展示链路排除的非景区类型（置空数组即可一键撤销软过滤） */
export const NON_SCENIC_TYPES: readonly AttractionType[] = ['urban_residence', 'hotel'];

/** 单条景点是否应出现在展示链路中 */
export function isScenicAttraction(a: Attraction): boolean {
  return !NON_SCENIC_TYPES.includes(a.type);
}
