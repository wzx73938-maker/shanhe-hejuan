import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Attraction, AttractionMarker, Region, Town, TownProfile, Village } from 'travel-map-shared';
import { PROJECT_ROOT } from './paths.js';
import { isScenicAttraction } from './scenicFilter.js';

/**
 * 本地数据仓库 —— 从 data/ 目录加载行政区与景点数据。
 * 数据为本地化文件（见 data/README），避免依赖高德实时搜索（搜索配额低）。
 */

/** 校验 adcode：仅允许 2-12 位纯数字（行政区划代码），防止路径遍历 */
export function isValidAdcode(adcode: string): boolean {
  return /^\d{2,12}$/.test(adcode);
}

function loadJson<T>(relPath: string): T | null {
  const abs = join(PROJECT_ROOT, 'data', relPath);
  if (!existsSync(abs)) return null;
  try {
    return JSON.parse(readFileSync(abs, 'utf-8')) as T;
  } catch (e) {
    console.error(`[dataStore] 解析失败: ${relPath}`, e);
    return null;
  }
}

/** 全国根节点 */
export function getRootRegion(): Region {
  return {
    adcode: '100000',
    name: '中国',
    level: 'country',
    parentAdcode: '',
    center: [104.2, 35.9],
  };
}

/** 省级列表 */
export function loadProvinces(): Region[] {
  return loadJson<Region[]>('regions/provinces.json') ?? [];
}

/** 某 adcode 的子级行政区 */
export function loadChildren(adcode: string): Region[] {
  if (!isValidAdcode(adcode)) return [];
  return loadJson<Region[]>(`regions/children/${adcode}.json`) ?? [];
}

/** 某 adcode 的边界 GeoJSON */
export function loadBoundary(adcode: string): object | null {
  if (!isValidAdcode(adcode)) return null;
  return loadJson<object>(`regions/boundaries/${adcode}.json`);
}

/** 某区县的乡镇点位 */
export function loadTowns(districtAdcode: string): Town[] {
  if (!isValidAdcode(districtAdcode)) return [];
  return loadJson<Town[]>(`regions/towns/${districtAdcode}.json`) ?? [];
}

/** 村级点位 */
export function loadVillages(): Village[] {
  return loadJson<Village[]>('regions/villages.json') ?? [];
}

/** 某乡镇的村级点位 */
export function loadVillagesByTown(townAdcode: string): Village[] {
  return loadVillages().filter((v) => v.parentTownAdcode === townAdcode);
}

// town-profiles.json 约 11MB，进程内惰性缓存，避免每次请求重复解析
let townProfilesCache: Record<string, TownProfile> | null = null;
function loadTownProfiles(): Record<string, TownProfile> {
  if (!townProfilesCache) {
    townProfilesCache = loadJson<Record<string, TownProfile>>('regions/town-profiles.json') ?? {};
  }
  return townProfilesCache;
}

/** 某乡镇/街道的信息档案 */
export function loadTownProfile(adcode: string): TownProfile | null {
  if (!isValidAdcode(adcode)) return null;
  return loadTownProfiles()[adcode] ?? null;
}

/**
 * 全部景点（详实版）—— **展示链路唯一的非景区类型软过滤点**。
 *
 * 见 `lib/scenicFilter.ts`：原 JSON 文件与 813 计数完全不动，这里只在返回前
 * 剔除 32 条 `urban_residence` / `hotel` 条目，使地图标记、列表、`/featured`
 * 推荐、`/recommend/plan` 推荐、`/nearby`、母题筛选、`/:id` 详情一致地不出现
 * 非景区内容。撤销方式：将 `NON_SCENIC_TYPES` 置为空数组即可，勿改本函数。
 *
 * 性能：attractions.json 3.6MB，解析一次约 7ms。本函数在地图标记、列表、搜索、
 * 推荐等每条链路上都会被调用（一次页面交互可能几十次），必须进程内缓存，
 * 否则每次请求都重读重解析，是首屏与下钻卡顿的主要来源之一。
 * 返回值**只读共享**：调用方若要排序/增删，请先 `.filter()`/`[...]` 出副本。
 */
let attractionsCache: Attraction[] | null = null;

export function loadAttractions(): Attraction[] {
  if (attractionsCache) return attractionsCache;
  const all = loadJson<Attraction[]>('attractions/attractions.json') ?? [];
  const filtered = all.filter(isScenicAttraction);
  attractionsCache = filtered;
  return filtered;
}

/** 景点轻量标注（地图 marker 用）—— 复用 loadAttractions，自动继承软过滤 */
export function loadAttractionMarkers(): AttractionMarker[] {
  const all = loadAttractions();
  return all.map((a) => ({
    id: a.id,
    name: a.name,
    type: a.type,
    tags: a.tags,
    location: a.location,
    regionAdcode: a.regionAdcode,
    hasDetail: a.hasDetail,
  }));
}
