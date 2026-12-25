/**
 * 祖先链 —— 薄复刻 routes/region.ts 的闭包逻辑。
 *
 * 对应原实现：buildAncestorChain (region.ts:158-217)、
 *             findTownNode (region.ts:220-232)、
 *             isDescendant (region.ts:239-242)
 *
 * 数据读取全部委托 lib/dataStore.js 的真实导出函数，此处只重新拼装查找逻辑。
 * 特别注意：原实现 region.ts:182-191 的「3.5 叶子级'市'分支」是真实踩坑的产物
 * —— 直辖市辖区/省直辖县级市在 DataV 数据中无下级 children 文件，乡镇点位直接
 * 挂在市下。漏掉这个分支会导致深链只能定位到市/区一级。此处完整保留。
 */

import type { Region } from 'travel-map-shared';
import { loadChildren, loadProvinces, loadTownProfile, loadTowns, loadVillages } from '../../lib/dataStore.js';

export interface ChainNode {
  adcode: string;
  name: string;
  level: string;
  parentAdcode: string;
  center: [number, number];
  radiusMeters?: number;
}

/** 后代判断：去掉尾部零后前缀匹配（region.ts:239-242） */
export function isDescendant(ancestorAdcode: string, adcode: string): boolean {
  const prefix = ancestorAdcode.replace(/0+$/, '');
  return adcode.length > prefix.length && adcode.startsWith(prefix);
}

/** 在某归属单位下查找乡镇链节点（region.ts:220-232） */
function findTownNode(ownerAdcode: string, targetAdcode: string): ChainNode | null {
  const towns = loadTowns(ownerAdcode);
  const inTown = towns.find((t) => t.adcode === targetAdcode || isDescendant(t.adcode, targetAdcode));
  if (!inTown) return null;
  return {
    adcode: inTown.adcode,
    name: inTown.name,
    level: 'town',
    parentAdcode: ownerAdcode,
    center: inTown.center,
    radiusMeters: inTown.radiusMeters,
  };
}

/** 构建从国家到指定 adcode 的祖先链（不含国家本身，与原实现一致） */
export function buildAncestorChain(adcode: string): ChainNode[] {
  const provinces = loadProvinces();

  // 1. adcode 本身就是省
  const asProvince = provinces.find((p) => p.adcode === adcode);
  if (asProvince) return [toChainNode(asProvince)];

  // 2. 逐省找所属市
  for (const province of provinces) {
    const cities = loadChildren(province.adcode);
    const inCity = cities.find((c) => c.adcode === adcode || isDescendant(c.adcode, adcode));
    if (!inCity) continue;

    const path: ChainNode[] = [toChainNode(province), toChainNode(inCity)];
    if (inCity.adcode === adcode) return path;

    // 3. 区县
    const districts = loadChildren(inCity.adcode);
    const inDistrict = districts.find((d) => d.adcode === adcode || isDescendant(d.adcode, adcode));

    // 3.5 叶子级"市"：无下级 children 文件时，乡镇直接挂在市下
    if (!inDistrict) {
      const townNode = findTownNode(inCity.adcode, adcode);
      if (townNode) {
        path.push(townNode);
        return path;
      }
      return path;
    }

    path.push(toChainNode(inDistrict));
    if (inDistrict.adcode === adcode) return path;

    // 4. 乡镇
    const townNode = findTownNode(inDistrict.adcode, adcode);
    if (!townNode) return path;
    path.push(townNode);
    if (townNode.adcode === adcode) return path;

    // 5. 村
    const villages = loadVillages();
    const inVillage = villages.find((v) => v.adcode === adcode);
    if (inVillage) {
      path.push({
        adcode: inVillage.adcode,
        name: inVillage.name,
        level: 'village',
        parentAdcode: inVillage.parentTownAdcode,
        center: inVillage.center,
      });
    }
    return path;
  }
  return [];
}

function toChainNode(r: Region): ChainNode {
  return {
    adcode: r.adcode,
    name: r.name,
    level: r.level,
    parentAdcode: r.parentAdcode,
    center: r.center,
  };
}

/**
 * 解析任意 adcode 到"名称 + 层级"，供搜索结果与深链使用。
 * 先查乡镇档案（8 位编码，覆盖 41940 条），未命中再走五级祖先链反推。
 */
export function resolveName(adcode: string): { name: string; level: string } | null {
  const profile = loadTownProfile(adcode);
  if (profile) return { name: profile.name, level: 'town' };
  const chain = buildAncestorChain(adcode);
  const last = chain[chain.length - 1];
  if (last && last.adcode === adcode) return { name: last.name, level: last.level };
  return null;
}
