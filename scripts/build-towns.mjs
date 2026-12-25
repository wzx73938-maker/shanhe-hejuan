/**
 * 乡镇级数据生成 —— 浙江试点乡镇（中心点 + 示意半径）。
 *
 * 已核实：区县以下无免费边界矢量（DataV 404 / hxkj 不稳定 / 高德官方只到区县）。
 * 故乡镇级采用与村级一致的"中心点 + 范围圆"呈现，保证 5 级下钻链路完整。
 *
 * 乡镇坐标为公开地理参考的近似中心（GCJ-02），供演示与后续景点挂载。
 * 输出：data/regions/towns/{districtAdcode}.json → Array<{adcode,name,parentDistrictAdcode,center,radiusMeters}>
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const TOWNS_DIR = join(ROOT, 'data', 'regions', 'towns');
mkdirSync(TOWNS_DIR, { recursive: true });

/** 浙江试点区县 → 乡镇列表（真实乡镇名，中心为公开地理参考近似） */
const townsByDistrict = {
  // 杭州市·西湖区
  '330106': [
    { name: '北山街道', center: [120.1439, 30.2627], radius: 2500 },
    { name: '灵隐街道', center: [120.1224, 30.2513], radius: 3000 },
    { name: '西湖街道', center: [120.1536, 30.2067], radius: 5000 },
    { name: '转塘街道', center: [120.0982, 30.1641], radius: 5000 },
  ],
  // 杭州市·桐庐县
  '330122': [
    { name: '分水镇', center: [119.4822, 29.9211], radius: 3500 },
    { name: '瑶琳镇', center: [119.6540, 29.8101], radius: 4000 },
    { name: '凤川街道', center: [119.7020, 29.8140], radius: 3000 },
  ],
  // 嘉兴市·桐乡市
  '330483': [
    { name: '乌镇镇', center: [120.4903, 30.7450], radius: 6000 },
    { name: '濮院镇', center: [120.4458, 30.6558], radius: 4500 },
    { name: '崇福镇', center: [120.3663, 30.5655], radius: 4500 },
  ],
  // 绍兴市·越城区
  '330602': [
    { name: '塔山街道', center: [120.5794, 29.9955], radius: 2500 },
    { name: '府山街道', center: [120.5886, 29.9927], radius: 2500 },
    { name: '灵芝街道', center: [120.5710, 30.0089], radius: 2500 },
  ],
  // 温州市·永嘉县
  '330324': [
    { name: '岩头镇', center: [120.7435, 28.4302], radius: 4500 },
    { name: '枫林镇', center: [120.6961, 28.3805], radius: 4000 },
    { name: '瓯北街道', center: [120.6481, 28.0386], radius: 5000 },
  ],
  // 台州市·天台县
  '331023': [
    { name: '赤城街道', center: [121.0260, 29.1600], radius: 4000 },
    { name: '白鹤镇', center: [120.9881, 29.2200], radius: 4500 },
    { name: '石梁镇', center: [121.0385, 29.2289], radius: 4000 },
  ],
  // 湖州市·南浔区
  '330503': [
    { name: '南浔镇', center: [120.4236, 30.8750], radius: 4000 },
    { name: '练市镇', center: [120.3893, 30.7133], radius: 4000 },
  ],
  // 丽水市·缙云县
  '331122': [
    { name: '仙都街道', center: [120.0980, 28.6660], radius: 4000 },
    { name: '五云街道', center: [120.0880, 28.6500], radius: 3000 },
  ],
  // 宁波市·奉化区
  '330283': [
    { name: '溪口镇', center: [121.2790, 29.6900], radius: 5000 },
    { name: '锦屏街道', center: [121.4102, 29.6561], radius: 3500 },
  ],
  // 金华市·兰溪市
  '330781': [
    { name: '诸葛镇', center: [119.4400, 29.2250], radius: 3500 },
    { name: '兰江街道', center: [119.4633, 29.2260], radius: 4000 },
  ],
  // 丽水市·云和县
  '331125': [
    { name: '崇头镇', center: [119.5737, 28.1234], radius: 6000 },
    { name: '浮云街道', center: [119.5680, 28.1180], radius: 2500 },
  ],
  // 杭州市·富阳区
  '330111': [
    { name: '龙门镇', center: [119.9600, 29.9213], radius: 3500 },
    { name: '富春街道', center: [119.9520, 30.0480], radius: 5000 },
  ],
  // 衢州市·开化县
  '330824': [
    { name: '齐溪镇', center: [118.3023, 29.2683], radius: 4000 },
    { name: '华埠镇', center: [118.3544, 29.0570], radius: 5000 },
  ],
  // 杭州市·余杭区（良渚）
  '330110': [
    { name: '良渚街道', center: [120.0315, 30.4010], radius: 5000 },
    { name: '瓶窑镇', center: [119.9730, 30.4161], radius: 4500 },
  ],
};

/** 乡镇 adcode = 区县 adcode(6位) + 区县内序号(2位)，确定性生成 */
const allTowns = Object.entries(townsByDistrict).flatMap(([districtAdcode, towns]) =>
  towns.map((t, i) => ({
    adcode: `${districtAdcode}${String(i + 1).padStart(2, '0')}`,
    name: t.name,
    parentDistrictAdcode: districtAdcode,
    center: t.center,
    radiusMeters: t.radius,
  })),
);

// 按区县分组写入
const byDistrict = new Map();
for (const t of allTowns) {
  const list = byDistrict.get(t.parentDistrictAdcode) ?? [];
  list.push(t);
  byDistrict.set(t.parentDistrictAdcode, list);
}
for (const [district, list] of byDistrict) {
  writeFileSync(join(TOWNS_DIR, `${district}.json`), JSON.stringify(list, null, 2));
}
console.log(`✓ data/regions/towns/ (${allTowns.length} 个乡镇，覆盖 ${byDistrict.size} 个区县)`);
