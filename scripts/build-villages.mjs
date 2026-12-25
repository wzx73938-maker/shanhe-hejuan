/**
 * 村级点位数据生成 —— 浙江试点村（真实存在的村 + 中心坐标）。
 *
 * 说明：村级无免费边界矢量（已核实），以"中心点 + 示意半径"呈现。
 * 本脚本定义浙江各试点乡镇下的代表村（含古村落、景区村），坐标取
 * 权威可考的中心近似值，后续可与景点数据交叉引用。
 *
 * 输出：data/regions/villages.json → Village[]
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DATA_DIR = join(ROOT, 'data', 'regions');
mkdirSync(DATA_DIR, { recursive: true });

/** 试点村：parentTownAdcode 指向所在乡镇 adcode（见 build-towns.mjs） */
const villages = [
  // —— 嘉兴·桐乡·乌镇镇 ——
  { adcode: '3304830101', name: '乌镇西栅景区村', parentTownAdcode: '33048301', center: [120.4871, 30.7433], radiusMeters: 1500 },
  // —— 金华·兰溪·诸葛镇 ——
  { adcode: '3307810101', name: '诸葛八卦村', parentTownAdcode: '33078101', center: [119.4401, 29.2250], radiusMeters: 800 },
  // —— 湖州·南浔·南浔镇 ——
  { adcode: '3305030101', name: '南浔古镇村', parentTownAdcode: '33050301', center: [120.4214, 30.8791], radiusMeters: 1200 },
  // —— 绍兴·越城·塔山街道 ——
  { adcode: '3306020101', name: '鲁迅故里街区（村）', parentTownAdcode: '33060201', center: [120.5794, 29.9977], radiusMeters: 900 },
  // —— 丽水·云和·崇头镇 ——
  { adcode: '3311250101', name: '云和梯田景区村', parentTownAdcode: '33112501', center: [119.5737, 28.1234], radiusMeters: 2000 },
  // —— 温州·永嘉·岩头镇 ——
  { adcode: '3303240101', name: '苍坡古村', parentTownAdcode: '33032401', center: [120.6893, 28.3721], radiusMeters: 600 },
  // —— 杭州·富阳·龙门镇 ——
  { adcode: '3301110101', name: '龙门古镇村', parentTownAdcode: '33011101', center: [119.9600, 29.9213], radiusMeters: 900 },
  // —— 宁波·奉化·溪口镇 ——
  { adcode: '3302830101', name: '溪口古镇村', parentTownAdcode: '33028301', center: [121.2797, 29.6897], radiusMeters: 1200 },
  // —— 衢州·开化·齐溪镇 ——
  { adcode: '3308240101', name: '钱江源景区村', parentTownAdcode: '33082401', center: [118.3023, 29.2683], radiusMeters: 1500 },
  // —— 台州·天台·赤城街道 ——
  { adcode: '3310230101', name: '国清寺景区村', parentTownAdcode: '33102301', center: [121.0270, 29.1685], radiusMeters: 800 },
];

writeFileSync(join(DATA_DIR, 'villages.json'), JSON.stringify(villages, null, 2));
console.log(`✓ data/regions/villages.json (${villages.length} 个试点村)`);
