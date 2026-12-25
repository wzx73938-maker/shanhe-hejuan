/**
 * 行政区划数据采集脚本 —— 从阿里 DataV.GeoAtlas 获取边界数据并本地化。
 * 用法：node scripts/fetch-geo.mjs
 *
 * 数据源：
 *   {adcode}.json        → 该区划自身（边界 + 元信息）
 *   {adcode}_full.json   → 该区划的下一级子区划列表
 *
 * 输出：
 *   data/regions/provinces.json            → Region[]（全国 34 省级）
 *   data/regions/children/{adcode}.json    → Region[]（某级子级，含 center/childCount）
 *   data/regions/boundaries/{adcode}.json  → { type, coordinates }（该区边界）
 *
 * 层级：country(100000) → province → city → district（区县）
 * 乡镇/村级边界 DataV 不提供，见 data/README。
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DATA_DIR = join(ROOT, 'data', 'regions');
const CHILDREN_DIR = join(DATA_DIR, 'children');
const BOUNDARY_DIR = join(DATA_DIR, 'boundaries');

const DATAV = 'https://geo.datav.aliyun.com/areas_v3/bound';
const ZHEJIANG_ADCODE = '330000';
const ZHEJIANG_CITIES = [
  '330100', '330200', '330300', '330400', '330500', '330600',
  '330700', '330800', '330900', '331000', '331100',
];

const CHILD_LEVEL = { country: 'province', province: 'city', city: 'district', district: 'town' };

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}

/** 抽稀：距离阈值简化 */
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
  if (geometry.type === 'Polygon') {
    return { ...geometry, coordinates: geometry.coordinates.map((ring) => simplifyRing(ring, tol)) };
  }
  if (geometry.type === 'MultiPolygon') {
    return {
      ...geometry,
      coordinates: geometry.coordinates.map((poly) => poly.map((ring) => simplifyRing(ring, tol))),
    };
  }
  return geometry;
}

function write(dir, file, data) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), JSON.stringify(data));
  console.log(`  ✓ ${file} (${JSON.stringify(data).length} bytes)`);
}

/** 获取某区划自身元信息 + 边界 */
async function getSelf(adcode, level, parentAdcode) {
  const url = `${DATAV}/${adcode}.json`;
  const d = await fetchJson(url);
  const f = d.features?.[0];
  if (!f) throw new Error(`无数据: ${adcode}`);
  const p = f.properties ?? {};
  const geom = simplifyGeometry(f.geometry, tolFor(level));
  const center = (p.center ?? [0, 0]).map(Number);
  const region = {
    adcode: String(p.adcode ?? adcode),
    name: p.name,
    level,
    parentAdcode,
    center: [center[0], center[1]],
    childCount: p.childrenNum ?? undefined,
  };
  return { region, geometry: geom };
}

/** 各层级边界抽稀阈值（级别越高越精细） */
function tolFor(level) {
  return { country: 0.02, province: 0.012, city: 0.006, district: 0.0035 }[level] ?? 0.004;
}

/** 获取子级列表 */
async function getChildren(adcode, childLevel) {
  const url = `${DATAV}/${adcode}_full.json`;
  const fc = await fetchJson(url);
  return (fc.features ?? []).map((f) => {
    const p = f.properties ?? {};
    const c = (p.center ?? [0, 0]).map(Number);
    return {
      adcode: String(p.adcode),
      name: p.name,
      level: childLevel,
      parentAdcode: String(adcode),
      center: [c[0], c[1]],
      childCount: p.childrenNum ?? undefined,
    };
  });
}

async function main() {
  mkdirSync(DATA_DIR, { recursive: true });

  // === 1. 全国省级 ===
  console.log('=== 1. 全国省级 ===');
  const provinces = await getChildren('100000', 'province');
  write(DATA_DIR, 'provinces.json', provinces);

  // === 2. 每个省的自身边界（全国视图绘制用） ===
  console.log('\n=== 2. 全国各省边界 ===');
  for (const p of provinces) {
    try {
      const { geometry } = await getSelf(p.adcode, 'province', '100000');
      write(BOUNDARY_DIR, `${p.adcode}.json`, geometry);
      console.log(`     ${p.name} ✓`);
      await new Promise((r) => setTimeout(r, 80));
    } catch (e) {
      console.warn(`  ✗ ${p.name}: ${e.message}`);
    }
  }

  // === 3. 浙江省自身 ===
  console.log('\n=== 3. 浙江省 ===');
  const zj = await getSelf(ZHEJIANG_ADCODE, 'province', '100000');
  write(BOUNDARY_DIR, `${ZHEJIANG_ADCODE}.json`, zj.geometry);

  // === 4. 浙江各市 → 区县 ===
  console.log('\n=== 4. 浙江各市 → 区县 ===');
  const cityList = [];
  for (const city of ZHEJIANG_CITIES) {
    try {
      const { region, geometry } = await getSelf(city, 'city', ZHEJIANG_ADCODE);
      cityList.push(region);
      write(BOUNDARY_DIR, `${city}.json`, geometry);
      // 该市子级（区县）
      const districts = await getChildren(city, 'district');
      write(CHILDREN_DIR, `${city}.json`, districts);
      console.log(`     ${city} ${region.name} → ${districts.length} 区县`);
      await new Promise((r) => setTimeout(r, 120));
    } catch (e) {
      console.warn(`  ✗ ${city}: ${e.message}`);
    }
  }
  write(CHILDREN_DIR, `${ZHEJIANG_ADCODE}.json`, cityList);

  console.log('\n完成。数据已本地化到 data/regions/');
}

main().catch((e) => {
  console.error('采集失败:', e);
  process.exit(1);
});
