import { Router } from 'express';
import type { ProvinceInfo } from 'travel-map-shared';
import { PROVINCE_INFO } from '../lib/provinceInfo.js';
import { loadProvinces } from '../lib/dataStore.js';

/**
 * 省级特色信息 API
 * - GET /api/provinces/:adcode → 省份特色分支信息
 */
export const provinceRouter = Router();

provinceRouter.get('/:adcode', (req, res) => {
  const { adcode } = req.params;
  const info = PROVINCE_INFO[adcode];
  if (info) {
    res.json(info);
    return;
  }
  // 未采集的省份：用基础信息兜底（名称 + 省份自身简介），分支留待补充
  const p = loadProvinces().find((x) => x.adcode === adcode);
  if (!p) {
    res.status(404).json({ error: 'not_found', message: `未知省份: ${adcode}` });
    return;
  }
  const fallback: ProvinceInfo = {
    adcode,
    name: p.name,
    overview: `${p.name}，中国省级行政区（${adcode}），更多特色信息整理中。`,
    branches: {
      attractions: '信息整理中',
      food: '信息整理中',
      customs: '信息整理中',
      scenery: '信息整理中',
      universities: '信息整理中',
      economy: '信息整理中',
      humanity: '信息整理中',
    },
  };
  res.json(fallback);
});
