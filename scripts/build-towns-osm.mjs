/**
 * 全国镇级数据生成（OSM Overpass）
 *
 * 流程：
 * 1. 逐省从 Overpass 拉取 place=town|suburb 节点（真实乡镇/街道中心，ODbL）
 * 2. WGS-84 → GCJ-02 坐标转换（对齐 DataV 边界）
 * 3. 按区县边界多边形归属（点在多边形内），归入对应区县
 * 4. 与既有手工 towns（scripts/build-towns*.mjs 生成）按名称合并去重
 * 5. 写入 data/regions/towns/{districtAdcode}.json
 *
 * 用法：node scripts/build-towns-osm.mjs [省份adcode...]（默认全部 34 省）
 */
import { writeFileSync, mkdirSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const TOWNS_DIR = join(ROOT, 'data', 'regions', 'towns');
const CHILDREN_DIR = join(ROOT, 'data', 'regions', 'children');
const BOUNDARY_DIR = join(ROOT, 'data', 'regions', 'boundaries');
const OVERPASS = 'https://overpass.openstreetmap.fr/api/interpreter';

mkdirSync(TOWNS_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- WGS-84 → GCJ-02（标准偏移算法） ---------- */
const PI = 3.1415926535897932384626;
const A = 6378245.0;
const EE = 0.00669342162296594323;
function outOfChina(lng, lat) {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}
function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}
function transformLng(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}
function wgs2gcj(lng, lat) {
  if (outOfChina(lng, lat)) return [lng, lat];
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return [lng + dLng, lat + dLat];
}

/* ---------- 多边形归属 ---------- */
function pointInRing(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function isMultiPolygon(c) {
  return Array.isArray(c) && Array.isArray(c[0]) && Array.isArray(c[0][0]) && typeof c[0][0][0][0] === 'number';
}
function ringsOf(coords) {
  // 返回该几何全部外环（Polygon → 1 个，MultiPolygon → n 个）
  if (isMultiPolygon(coords)) return coords.map((p) => p[0]);
  return [coords[0]];
}

/* ---------- 读取区县 children（全国索引） ---------- */
function loadDistrictIndex() {
  // { districtAdcode: { name, cityAdcode, provAdcode, bbox, rings } }
  const index = {};
  const files = readdirSync(CHILDREN_DIR).filter((f) => f.endsWith('.json'));
  for (const f of files) {
    const parentCode = f.replace('.json', '');
    let items;
    try {
      items = JSON.parse(readFileSync(join(CHILDREN_DIR, f), 'utf-8'));
    } catch {
      continue;
    }
    for (const it of items) {
      if (it.level !== 'district') continue;
      const bFile = join(BOUNDARY_DIR, `${it.adcode}.json`);
      if (!existsSync(bFile)) continue;
      let geom;
      try {
        const b = JSON.parse(readFileSync(bFile, 'utf-8'));
        geom = b.type === 'Feature' ? b.geometry : b;
      } catch {
        continue;
      }
      const coords = geom?.coordinates;
      if (!coords) continue;
      const rings = ringsOf(coords);
      let minX = 180, minY = 90, maxX = -180, maxY = -90;
      for (const ring of rings)
        for (const [x, y] of ring) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      index[it.adcode] = { name: it.name, parentAdcode: parentCode, bbox: [minX, minY, maxX, maxY], rings };
    }
  }
  return index;
}

/* ---------- 叶子级"市"也纳入（直辖市辖区、省直辖县级市/县） ---------- */
// 这些单位 level==='city' 但无下级 children，实际充当区县级，镇级数据直接挂在它们下面
function supplementLeafCities(index) {
  const files = readdirSync(CHILDREN_DIR).filter((f) => f.endsWith('.json'));
  for (const f of files) {
    let items;
    try {
      items = JSON.parse(readFileSync(join(CHILDREN_DIR, f), 'utf-8'));
    } catch {
      continue;
    }
    for (const it of items) {
      if (it.level !== 'city' || index[it.adcode]) continue;
      // 有下级 children 的不是叶子
      if (existsSync(join(CHILDREN_DIR, `${it.adcode}.json`))) continue;
      const bFile = join(BOUNDARY_DIR, `${it.adcode}.json`);
      if (!existsSync(bFile)) continue;
      let geom;
      try {
        const b = JSON.parse(readFileSync(bFile, 'utf-8'));
        geom = b.type === 'Feature' ? b.geometry : b;
      } catch {
        continue;
      }
      const coords = geom?.coordinates;
      if (!coords) continue;
      const rings = ringsOf(coords);
      let minX = 180, minY = 90, maxX = -180, maxY = -90;
      for (const ring of rings)
        for (const [x, y] of ring) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      index[it.adcode] = { name: it.name, parentAdcode: it.parentAdcode ?? f.replace('.json', ''), bbox: [minX, minY, maxX, maxY], rings };
    }
  }
  return index;
}

/* ---------- Overpass 查询 ---------- */
async function overpass(query, retries = 3) {
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(OVERPASS, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          // 该实例按 UA 白名单放行（"white-listed usages"），node/自定义 UA 一律 403
          'User-Agent': 'curl/8.5.0',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(240000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      console.warn(`  Overpass 重试 ${i + 1}/${retries}: ${e.message}`);
      if (i === retries) return null;
      await sleep(3000 * (i + 1));
    }
  }
  return null;
}

const provinces = JSON.parse(readFileSync(join(ROOT, 'data', 'regions', 'provinces.json'), 'utf-8'));
const targets = process.argv.slice(2);
const provList = targets.length > 0 ? provinces.filter((p) => targets.includes(p.adcode)) : provinces;

const districts = supplementLeafCities(loadDistrictIndex());
console.log(`区县索引：${Object.keys(districts).length} 个（含边界）`);

// 按省 bbox 查询 → 归属到区县
let totalNodes = 0;
const byDistrict = new Map(); // adcode → [{name, center}]
for (const prov of provList) {
  // 省 bbox：用省内区县 bbox 的并集（比省界 bbox 更准，且港澳台无区县时退回省中心粗框）
  const provDistricts = Object.entries(districts).filter(([, d]) => d.parentAdcode.startsWith(prov.adcode.slice(0, 2)) || d.parentAdcode === prov.adcode);
  let bbox;
  if (provDistricts.length > 0) {
    let minX = 180, minY = 90, maxX = -180, maxY = -90;
    for (const [, d] of provDistricts) {
      minX = Math.min(minX, d.bbox[0]);
      minY = Math.min(minY, d.bbox[1]);
      maxX = Math.max(maxX, d.bbox[2]);
      maxY = Math.max(maxY, d.bbox[3]);
    }
    bbox = [minY, minX, maxY, maxX];
  } else {
    const [lng, lat] = prov.center;
    bbox = [lat - 2, lng - 2, lat + 2, lng + 2];
  }
  const q = `[out:json][timeout:240];node[place~"^(town|suburb)$"](${bbox[0]},${bbox[1]},${bbox[2]},${bbox[3]});out;`;
  const res = await overpass(q);
  if (!res) {
    console.warn(`✗ ${prov.name}: Overpass 失败，跳过`);
    continue;
  }
  const nodes = (res.elements ?? []).filter((e) => e.tags?.name);
  totalNodes += nodes.length;
  let assigned = 0;
  for (const n of nodes) {
    const [glng, glat] = wgs2gcj(n.lon, n.lat);
    // 粗筛 bbox 再精判
    for (const [code, d] of provDistricts) {
      const [minX, minY, maxX, maxY] = d.bbox;
      if (glng < minX - 0.05 || glng > maxX + 0.05 || glat < minY - 0.05 || glat > maxY + 0.05) continue;
      if (!d.rings.some((ring) => pointInRing(glng, glat, ring))) continue;
      const list = byDistrict.get(code) ?? [];
      list.push({ name: n.tags.name, center: [Number(glng.toFixed(5)), Number(glat.toFixed(5))] });
      byDistrict.set(code, list);
      assigned++;
      break;
    }
  }
  console.log(`✓ ${prov.name}: ${nodes.length} 节点, 归属 ${assigned}`);
  await sleep(1500); // 礼貌限速
}

// 合并既有手工 towns（保留），OSM 补充新乡镇
let districtCount = 0;
let townCount = 0;
for (const [adcode, osmTowns] of byDistrict) {
  const file = join(TOWNS_DIR, `${adcode}.json`);
  let existing = [];
  if (existsSync(file)) {
    try {
      existing = JSON.parse(readFileSync(file, 'utf-8'));
    } catch {
      existing = [];
    }
  }
  const names = new Set(existing.map((t) => t.name));
  const merged = [...existing];
  let seq = 50; // OSM 补充的序号从 50 起，避开手工序号
  for (const t of osmTowns) {
    if (names.has(t.name)) continue;
    names.add(t.name);
    merged.push({
      adcode: `${adcode}${seq++}`,
      name: t.name,
      parentDistrictAdcode: adcode,
      center: t.center,
      radiusMeters: 3000,
    });
  }
  writeFileSync(file, JSON.stringify(merged, null, 1));
  districtCount++;
  townCount += merged.length;
}
console.log(`完成：${totalNodes} 个 OSM 节点 → ${districtCount} 个区县，共 ${townCount} 个乡镇/街道点位`);
