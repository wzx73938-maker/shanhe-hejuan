/**
 * 边界精细化 + 全国区县下钻打通
 *
 * 1. 重抓 34 个省级边界（低简化容差 → 轮廓更平滑）
 * 2. 遍历各省 children 中的城市：
 *    - 重抓市级边界（低容差）
 *    - 抓取 city_full → 区县 children（此前只有约 30 市有，其余市下钻即终止）
 *    - 抓取每个区县的边界（低容差）
 * 3. 直辖市（110000/120000/310000/500000）的 children 本身是区县：只抓边界（DataV 无区县 _full）
 *
 * 容差（度）：省/市 0.003，区县 0.002（原脚本为 0.008~0.01，锯齿明显）。
 * 用法：node scripts/refetch-smooth-boundaries.mjs [--only-missing]
 */
import { writeFileSync, mkdirSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const CHILDREN_DIR = join(ROOT, 'data', 'regions', 'children');
const BOUNDARY_DIR = join(ROOT, 'data', 'regions', 'boundaries');
const PROVINCES_FILE = join(ROOT, 'data', 'regions', 'provinces.json');
const DATAV = 'https://geo.datav.aliyun.com/areas_v3/bound';

const ONLY_MISSING = process.argv.includes('--only-missing');
const PROV_FILTER = process.argv.slice(2).filter((a) => /^\d{6}$/.test(a));
const TOL_PROV = 0.003;
const TOL_CITY = 0.003;
const TOL_DIST = 0.002;
const MUNICIPALITIES = new Set(['110000', '120000', '310000', '500000']);

mkdirSync(CHILDREN_DIR, { recursive: true });
mkdirSync(BOUNDARY_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, retries = 4) {
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) {
        if (res.status === 404) return null;
        throw new Error(`HTTP ${res.status}`);
      }
      return await res.json();
    } catch (e) {
      if (i === retries) return null;
      await sleep(1000 * (i + 1));
    }
  }
  return null;
}

function simplifyRing(ring, tol) {
  if (ring.length <= 3) return ring;
  const out = [ring[0]];
  for (let i = 1; i < ring.length - 1; i++) {
    const prev = out[out.length - 1];
    const cur = ring[i];
    if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) > tol) out.push(cur);
  }
  out.push(ring[ring.length - 1]);
  return out;
}

function simplifyGeometry(geometry, tol) {
  if (!geometry) return geometry;
  if (geometry.type === 'Polygon') return { ...geometry, coordinates: geometry.coordinates.map((r) => simplifyRing(r, tol)) };
  if (geometry.type === 'MultiPolygon') return { ...geometry, coordinates: geometry.coordinates.map((p) => p.map((r) => simplifyRing(r, tol))) };
  return geometry;
}

/** 抓取某 adcode 自身边界并写盘；返回是否成功 */
async function saveBoundary(adcode, tol) {
  if (ONLY_MISSING && existsSync(join(BOUNDARY_DIR, `${adcode}.json`))) return 'skip';
  const self = await fetchJson(`${DATAV}/${adcode}.json`);
  const geom = self?.features?.[0]?.geometry;
  if (!geom) return 'fail';
  writeFileSync(join(BOUNDARY_DIR, `${adcode}.json`), JSON.stringify(simplifyGeometry(geom, tol)));
  return 'ok';
}

const allProvinces = JSON.parse(readFileSync(PROVINCES_FILE, 'utf-8'));
const provinces = PROV_FILTER.length > 0 ? allProvinces.filter((p) => PROV_FILTER.includes(p.adcode)) : allProvinces;
let stats = { provBound: 0, cityBound: 0, distBound: 0, childrenNew: 0, fail: 0 };

for (const prov of provinces) {
  const provCode = prov.adcode;
  // 省界
  if ((await saveBoundary(provCode, TOL_PROV)) === 'ok') stats.provBound++;

  // 该省的城市列表（已有 children 文件；无则从 _full 抓）
  let cities = null;
  const childFile = join(CHILDREN_DIR, `${provCode}.json`);
  if (existsSync(childFile)) {
    cities = JSON.parse(readFileSync(childFile, 'utf-8'));
  } else {
    const fc = await fetchJson(`${DATAV}/${provCode}_full.json`);
    if (fc?.features?.length) {
      cities = fc.features.map((f) => {
        const p = f.properties ?? {};
        const c = (p.center ?? [0, 0]).map(Number);
        return { adcode: String(p.adcode), name: p.name, level: 'city', parentAdcode: provCode, center: [c[0], c[1]], childCount: p.childrenNum ?? undefined };
      });
      writeFileSync(childFile, JSON.stringify(cities));
      stats.childrenNew++;
    }
  }
  if (!cities) {
    console.warn(`✗ ${prov.name}: 无城市列表`);
    continue;
  }

  for (const city of cities) {
    if (!/^\d+$/.test(city.adcode)) continue; // 南海诸岛等特殊编码跳过
    // 市界
    const bres = await saveBoundary(city.adcode, TOL_CITY);
    if (bres === 'ok') stats.cityBound++;
    else if (bres === 'fail') stats.fail++;
    await sleep(40);

    // 直辖市的"市"实为区县 → 无 _full，跳过 children 抓取
    if (MUNICIPALITIES.has(provCode)) continue;

    // 区县 children（已有则跳过抓取，但仍补边界）
    let districts = null;
    const cityChildFile = join(CHILDREN_DIR, `${city.adcode}.json`);
    if (existsSync(cityChildFile)) {
      districts = JSON.parse(readFileSync(cityChildFile, 'utf-8'));
    } else {
      const fc = await fetchJson(`${DATAV}/${city.adcode}_full.json`);
      if (fc?.features?.length) {
        districts = fc.features.map((f) => {
          const p = f.properties ?? {};
          const c = (p.center ?? [0, 0]).map(Number);
          return { adcode: String(p.adcode), name: p.name, level: 'district', parentAdcode: city.adcode, center: [c[0], c[1]], childCount: p.childrenNum ?? undefined };
        });
        writeFileSync(cityChildFile, JSON.stringify(districts));
        stats.childrenNew++;
      }
      await sleep(40);
    }
    if (!districts) continue;

    for (const d of districts) {
      if (!/^\d+$/.test(d.adcode)) continue;
      const r = await saveBoundary(d.adcode, TOL_DIST);
      if (r === 'ok') stats.distBound++;
      else if (r === 'fail') stats.fail++;
      await sleep(30);
    }
  }
  console.log(`✓ ${prov.name} (${stats.provBound}省界/${stats.cityBound}市界/${stats.distBound}区县界/${stats.childrenNew}新children)`);
}

console.log('完成：', JSON.stringify(stats));
