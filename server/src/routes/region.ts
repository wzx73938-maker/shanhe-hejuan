import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import {
  getRootRegion,
  loadBoundary,
  loadChildren,
  loadProvinces,
  loadTownProfile,
  loadTowns,
  loadVillages,
  loadVillagesByTown,
} from '../lib/dataStore.js';
import { cache } from '../lib/cache.js';
import { PROJECT_ROOT } from '../lib/paths.js';
import { validateAdcodeParam } from '../lib/security.js';
import { bboxOfCoords, buildVoronoiCells } from '../lib/geo.js';

/**
 * 行政区划 API
 * - GET /api/regions/root            → 根节点（中国）
 * - GET /api/regions/provinces       → 省级列表
 * - GET /api/regions/:adcode/children → 子级列表
 * - GET /api/regions/:adcode/boundary → 边界 GeoJSON
 * - GET /api/regions/villages/:townAdcode → 村级点位
 * - GET /api/towns/:adcode           → 乡镇/街道信息档案（含邻近景点）
 */
export const regionRouter = Router();

// adcode 是文件路径的组成部分：必须为纯数字，阻断路径穿越/注入（router.param 在参数解析后执行，真正生效）
regionRouter.param('adcode', validateAdcodeParam);
regionRouter.param('townAdcode', validateAdcodeParam);

regionRouter.get('/root', (_req, res) => {
  res.json(getRootRegion());
});

regionRouter.get('/provinces', (_req, res) => {
  res.json({ items: loadProvinces() });
});

/** 邻国轮廓（国家视图衬托底图，非交互） */
regionRouter.get('/neighbors', (_req, res) => {
  const key = 'region:neighbors';
  const cached = cache.regions.get(key);
  if (cached) {
    res.json(cached);
    return;
  }
  try {
    const file = join(PROJECT_ROOT, 'data', 'regions', 'neighbors.json');
    const items = JSON.parse(readFileSync(file, 'utf-8')) as unknown[];
    const body = { items };
    cache.regions.set(key, body);
    res.json(body);
  } catch (e) {
    console.error('[neighbors] 读取失败:', (e as Error).message);
    res.status(404).json({ error: 'not_found', message: '邻国数据缺失' });
  }
});

regionRouter.get('/:adcode/children', (req, res) => {
  const { adcode } = req.params;
  const key = `region:children:${adcode}`;
  const cached = cache.regions.get(key);
  if (cached) {
    res.json(cached);
    return;
  }
  // 区县级以下：无边界文件，改从乡镇/村级点位数据返回（中心点 + 范围圆）
  const towns = loadTowns(adcode);
  if (towns.length > 0) {
    const items = towns.map((t) => ({
      adcode: t.adcode,
      name: t.name,
      level: 'town',
      parentAdcode: adcode,
      center: t.center,
      radiusMeters: t.radiusMeters,
    }));
    const body = { items, pointOnly: true };
    cache.regions.set(key, body);
    res.json(body);
    return;
  }
  const items = loadChildren(adcode);
  const body = { items, pointOnly: false };
  cache.regions.set(key, body);
  res.json(body);
});

regionRouter.get('/:adcode/boundary', (req, res) => {
  const { adcode } = req.params;
  const key = `region:boundary:${adcode}`;
  const cached = cache.regions.get(key);
  if (cached) {
    res.json(cached);
    return;
  }
  const boundary = loadBoundary(adcode);
  if (!boundary) {
    res.status(404).json({ error: 'not_found', message: `无边界数据: ${adcode}` });
    return;
  }
  const body = { boundary };
  cache.regions.set(key, body);
  res.json(body);
});

regionRouter.get('/villages/:townAdcode', (req, res) => {
  const { townAdcode } = req.params;
  const items = loadVillagesByTown(townAdcode);
  res.json({ items });
});

/**
 * 乡镇示意范围（Voronoi 分区）
 * - GET /api/regions/:adcode/town-areas
 *
 * ⚠️ 返回的是**示意范围**，不是真实行政边界 —— DataV 不提供乡镇级边界。
 * 由乡镇中心点做 Voronoi 最近邻划分生成，离线可算、结果确定。
 */
regionRouter.get('/:adcode/town-areas', (req, res) => {
  const { adcode } = req.params;
  const towns = loadTowns(adcode);
  if (towns.length === 0) {
    res.status(404).json({
      error: 'not_found',
      message: `无此区县的乡镇点位: ${adcode}`,
    });
    return;
  }

  // 用本区县真实边界的外接矩形作为裁剪框，
  // 这样生成的示意范围会贴合区县形状，而不是一个随意外扩的方框。
  let bbox: [number, number, number, number] | undefined;
  try {
    const boundary = loadBoundary(adcode) as { type?: string; coordinates?: unknown } | null;
    if (boundary?.coordinates) {
      bbox = bboxOfCoords(boundary.coordinates) ?? undefined;
    }
  } catch {
    // 无边界数据时退回 Voronoi 自带的放大外接框
  }

  const cells = buildVoronoiCells(
    towns.map((t) => ({ adcode: t.adcode, name: t.name, center: t.center as [number, number] })),
    bbox ? { bbox } : {},
  );

  const body = {
    items: cells.map((c) => ({
      adcode: c.adcode,
      name: c.name,
      ring: c.ring,
      center: c.center,
      areaKm2: Math.round(c.areaKm2 * 100) / 100,
    })),
    total: cells.length,
    districtAdcode: adcode,
    /** 显式声明语义，前端必须据此提示用户 */
    approximate: true,
    note: '示意范围，由乡镇中心点按最近邻（Voronoi）划分生成，非真实行政边界',
  };
  cache.regions.set(`townareas:${adcode}`, body);
  res.json(body);
});

/** 乡镇/街道信息档案（点击乡镇点位时展示） */
regionRouter.get('/towns/:adcode', (req, res) => {
  const { adcode } = req.params;
  const profile = loadTownProfile(adcode);
  if (!profile) {
    res.status(404).json({ error: 'not_found', message: `无此乡镇档案: ${adcode}` });
    return;
  }
  res.json(profile);
});

/** 某乡镇的村级点位（下钻到村） */
regionRouter.get('/:adcode/villages', (req, res) => {
  const { adcode } = req.params;
  const items = loadVillagesByTown(adcode);
  res.json({ items });
});

/**
 * 返回从国家到指定 adcode 的祖先链（用于 URL 深链恢复）。
 * 逐级向上查找：区县→市→省→国家。
 */
regionRouter.get('/:adcode/ancestors', (req, res) => {
  const { adcode } = req.params;
  const chain = buildAncestorChain(adcode);
  if (chain.length === 0) {
    res.status(404).json({ error: 'not_found', message: `未知 adcode: ${adcode}` });
    return;
  }
  res.json({ chain });
});

/** 祖先链节点（不含国家本身，由前端补根节点）：省→市→区县→乡镇→村 */
type ChainNode = {
  adcode: string;
  name: string;
  level: string;
  parentAdcode: string;
  center: [number, number];
  radiusMeters?: number;
};

/** 构建祖先链（不含国家本身，由前端补根节点）：省→市→区县→乡镇→村 */
function buildAncestorChain(adcode: string) {
  const provinces = loadProvinces();

  // 1. adcode 本身就是省
  const asProvince = provinces.find((p) => p.adcode === adcode);
  if (asProvince) return [asProvince];

  // 2. 逐省找所属市
  for (const province of provinces) {
    const cities = loadChildren(province.adcode);
    const inCity = cities.find(
      (c) => c.adcode === adcode || isDescendant(c.adcode, adcode),
    );
    if (!inCity) continue;

    const path: ChainNode[] = [province, inCity];
    if (inCity.adcode === adcode) return path;

    // 3. 区县
    const districts = loadChildren(inCity.adcode);
    const inDistrict = districts.find(
      (d) => d.adcode === adcode || isDescendant(d.adcode, adcode),
    );

    // 3.5 叶子级"市"（省直辖县级市/直辖市辖区在 DataV 无下级 children）：
    // 乡镇点位直接挂在市下，深链需继续查乡镇，否则只能定位到市/区一级
    if (!inDistrict) {
      const townNode = findTownNode(inCity.adcode, adcode);
      if (townNode) {
        path.push(townNode);
        return path;
      }
      return path;
    }

    path.push(inDistrict);
    if (inDistrict.adcode === adcode) return path;

    // 4. 乡镇（试点点状数据）
    const townNode = findTownNode(inDistrict.adcode, adcode);
    if (!townNode) return path;
    path.push(townNode);
    if (townNode.adcode === adcode) return path;

    // 5. 村（试点点状数据）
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

/** 在某归属单位（区县或叶子级"市"）下查找乡镇链节点 */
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

/**
 * 后代判断（行政区划编码有效前缀规则）：
 * 省=2位(330000) 市=4位(330100) 区县=6位(330106) 乡镇=8位(33010601) 村=10位
 * 上级编码的"有效前缀" = 去掉尾部零；子级以有效前缀开头且更长。
 */
function isDescendant(ancestorAdcode: string, adcode: string): boolean {
  const prefix = ancestorAdcode.replace(/0+$/, '');
  return adcode.length > prefix.length && adcode.startsWith(prefix);
}
