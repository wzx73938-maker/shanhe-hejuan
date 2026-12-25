/**
 * 为"有景点的非浙江省份"批量采集市级 children + 边界。
 * 复用 fetch-geo.mjs 的逻辑（DataV.GeoAtlas），补充浙江以外的下钻能力。
 * 用法：node scripts/fetch-more-provinces.mjs
 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DATA_DIR = join(ROOT, 'data', 'regions');
const CHILDREN_DIR = join(DATA_DIR, 'children');
const BOUNDARY_DIR = join(DATA_DIR, 'boundaries');
const DATAV = 'https://geo.datav.aliyun.com/areas_v3/bound';

// 有景点且非浙江的省份（省级 adcode）
const PROVINCES = ['110000','310000','320000','410000','430000','440000','450000','460000','510000','530000','540000','610000','620000','650000'];

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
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

function write(dir, file, data) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, file), JSON.stringify(data));
}

async function main() {
  mkdirSync(DATA_DIR, { recursive: true });
  let okCount = 0, skipCount = 0;

  for (const adcode of PROVINCES) {
    // 子级（市级）
    const childFile = join(CHILDREN_DIR, `${adcode}.json`);
    if (existsSync(childFile)) { skipCount++; continue; } // 已有（浙江跳过逻辑外）

    try {
      const fc = await fetchJson(`${DATAV}/${adcode}_full.json`);
      const children = (fc.features ?? []).map((f) => {
        const p = f.properties ?? {};
        const c = (p.center ?? [0, 0]).map(Number);
        return {
          adcode: String(p.adcode),
          name: p.name,
          level: 'city',
          parentAdcode: String(adcode),
          center: [c[0], c[1]],
          childCount: p.childrenNum ?? undefined,
        };
      });
      write(CHILDREN_DIR, `${adcode}.json`, children);

      // 该省子级的边界（市级），供下钻渲染
      let cityBoundaries = 0;
      for (const c of children) {
        try {
          const self = await fetchJson(`${DATAV}/${c.adcode}.json`);
          const f = self.features?.[0];
          if (f?.geometry) {
            write(BOUNDARY_DIR, `${c.adcode}.json`, simplifyGeometry(f.geometry, 0.006));
            cityBoundaries++;
          }
          await new Promise((r) => setTimeout(r, 50));
        } catch { /* 跳过无边界市 */ }
      }
      console.log(`  ✓ ${adcode}: ${children.length} 市, ${cityBoundaries} 边界`);
      okCount++;
    } catch (e) {
      console.warn(`  ✗ ${adcode}: ${e.message}`);
    }
  }

  console.log(`\n完成：新增 ${okCount} 省，跳过 ${skipCount}（已有）`);
}

main().catch((e) => { console.error('失败:', e); process.exit(1); });
