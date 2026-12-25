/**
 * 全量乡镇/街道信息档案生成
 *
 * 为 data/regions/towns/{区县}.json 中每个乡镇/街道生成 TownProfile：
 * - 所属省/市/区县（由 children 链推导）
 * - 相对区县中心的方位（八方位）与直线距离
 * - 邻近景点（≤12km，按距离升序，最多 5 个，含类型）
 * - 是否有村级点位（hasVillages）
 *
 * 全部由本地真实数据推导，不编造事实。
 * 输出：data/regions/town-profiles.json  { [townAdcode]: TownProfile }
 * 运行：node scripts/build-town-profiles.mjs
 */
import { writeFileSync, mkdirSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const CHILDREN_DIR = join(ROOT, 'data', 'regions', 'children');
const TOWNS_DIR = join(ROOT, 'data', 'regions', 'towns');
const OUT = join(ROOT, 'data', 'regions', 'town-profiles.json');
const ATTRACTIONS_FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const VILLAGES_FILE = join(ROOT, 'data', 'regions', 'villages.json');

function haversineKm(a, b) {
  const R = 6371;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLng = ((b[0] - a[0]) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[1] * Math.PI) / 180) * Math.cos((b[1] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** 方位角 → 八方位 */
function bearingOf(dLng, dLat) {
  if (Math.abs(dLng) < 1e-9 && Math.abs(dLat) < 1e-9) return '城区中心';
  const deg = (Math.atan2(dLat, dLng) * 180) / Math.PI; // 0=东, 90=北
  const dirs = ['正东', '东北', '正北', '西北', '正西', '西南', '正南', '东南'];
  const idx = Math.round(((deg + 360) % 360) / 45) % 8;
  return dirs[idx];
}

// ---- 1. 读省/市/区县链 ----
const provinces = JSON.parse(readFileSync(join(ROOT, 'data', 'regions', 'provinces.json'), 'utf-8'));
const provName = {};
for (const p of provinces) provName[p.adcode] = p.name;

/** districtAdcode → { cityName, provinceName, cityAdcode, center } */
const districtMeta = {};
const provChildren = {}; // provAdcode → children
for (const f of readdirSync(CHILDREN_DIR).filter((x) => x.endsWith('.json'))) {
  const parent = f.replace('.json', '');
  const items = JSON.parse(readFileSync(join(CHILDREN_DIR, f), 'utf-8'));
  provChildren[parent] = items;
  for (const it of items) {
    if (!/^\d+$/.test(it.adcode)) continue;
    if (it.level === 'city') {
      // 直辖市：children 即区县（level=city，无下级 children 时为叶子区县）
      const isLeaf = !existsSync(join(CHILDREN_DIR, `${it.adcode}.json`));
      if (provName[parent] && isLeaf) {
        districtMeta[it.adcode] = {
          cityName: provName[parent],
          provinceName: provName[parent],
          cityAdcode: parent,
          center: it.center,
        };
      }
    }
  }
}
// 普通省：省→市→区县
for (const f of readdirSync(CHILDREN_DIR).filter((x) => x.endsWith('.json'))) {
  const parent = f.replace('.json', '');
  const pName = provName[parent];
  if (!pName) continue; // 非省级文件
  for (const city of provChildren[parent] ?? []) {
    if (city.level !== 'city') continue;
    const cityChildren = provChildren[city.adcode] ?? [];
    for (const d of cityChildren) {
      if (d.level !== 'district' || !/^\d+$/.test(d.adcode)) continue;
      districtMeta[d.adcode] = {
        cityName: city.name,
        provinceName: pName,
        cityAdcode: city.adcode,
        center: d.center,
      };
    }
  }
}
console.log(`区县元数据：${Object.keys(districtMeta).length}`);

// ---- 2. 景点 ----
const attractions = JSON.parse(readFileSync(ATTRACTIONS_FILE, 'utf-8'));
const attrs = attractions
  .filter((a) => Array.isArray(a.location))
  .map((a) => ({ id: a.id, name: a.name, type: a.type, location: a.location }));

// ---- 3. 村（hasVillages） ----
const villages = existsSync(VILLAGES_FILE) ? JSON.parse(readFileSync(VILLAGES_FILE, 'utf-8')) : [];
const townHasVillage = new Set(villages.map((v) => v.parentTownAdcode));

// ---- 4. 逐乡镇生成档案 ----
const profiles = {};
let townCount = 0;
for (const f of readdirSync(TOWNS_DIR).filter((x) => x.endsWith('.json'))) {
  const distAdcode = f.replace('.json', '');
  const meta = districtMeta[distAdcode];
  const towns = JSON.parse(readFileSync(join(TOWNS_DIR, f), 'utf-8'));
  for (const t of towns) {
    townCount++;
    const dCenter = meta?.center;
    let bearing = '—';
    let distKm = 0;
    if (dCenter) {
      distKm = haversineKm(t.center, dCenter);
      bearing = bearingOf(t.center[0] - dCenter[0], t.center[1] - dCenter[1]);
    }
    // 邻近景点：粗筛（经度差<1° 且纬度差<1°）后精确计算
    const near = [];
    for (const a of attrs) {
      if (Math.abs(a.location[0] - t.center[0]) > 1.5 || Math.abs(a.location[1] - t.center[1]) > 1.5) continue;
      const d = haversineKm(t.center, a.location);
      if (d <= 12) near.push({ id: a.id, name: a.name, type: a.type, distanceKm: Number(d.toFixed(1)) });
    }
    near.sort((x, y) => x.distanceKm - y.distanceKm);
    profiles[t.adcode] = {
      adcode: t.adcode,
      name: t.name,
      provinceName: meta?.provinceName ?? '',
      cityName: meta?.cityName ?? '',
      districtAdcode: distAdcode,
      districtName: meta ? '' : '', // 由前端用区县名填充（读 children 名称）
      center: t.center,
      radiusMeters: t.radiusMeters,
      bearing,
      distanceToDistrictKm: Number(distKm.toFixed(1)),
      nearbyAttractions: near.slice(0, 5),
      hasVillages: townHasVillage.has(t.adcode),
    };
  }
}

// 补 districtName（从 children 中找区县名）
const districtName = {};
for (const f of readdirSync(CHILDREN_DIR).filter((x) => x.endsWith('.json'))) {
  for (const it of JSON.parse(readFileSync(join(CHILDREN_DIR, f), 'utf-8'))) {
    if (it.level === 'district' || /^\d{6}$/.test(it.adcode)) districtName[it.adcode] = it.name;
  }
}
for (const p of Object.values(profiles)) {
  p.districtName = districtName[p.districtAdcode] ?? '';
}

writeFileSync(OUT, JSON.stringify(profiles));
console.log(`完成：${townCount} 个乡镇/街道档案 → ${OUT}（${(JSON.stringify(profiles).length / 1048576).toFixed(1)}MB）`);
