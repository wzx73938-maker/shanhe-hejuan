/**
 * 为"其他省份"采集市级下钻数据（children + 边界）。
 * 浙江已有完整数据，这里补北京/上海/江苏/河南/湖南/广东/广西/海南/四川/云南/西藏/陕西/甘肃/新疆 等。
 * 用法：node scripts/fetch-city-data.mjs <省份adcode...>
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const CHILDREN_DIR = join(ROOT, 'data', 'regions', 'children');
const BOUNDARY_DIR = join(ROOT, 'data', 'regions', 'boundaries');
const DATAV = 'https://geo.datav.aliyun.com/areas_v3/bound';

const provinces = process.argv.slice(2);

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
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

for (const adcode of provinces) {
  try {
    // 子级（市级）
    const fc = await fetchJson(`${DATAV}/${adcode}_full.json`);
    const children = (fc.features ?? []).map((f) => {
      const p = f.properties ?? {};
      const c = (p.center ?? [0, 0]).map(Number);
      return {
        adcode: String(p.adcode),
        name: p.name,
        level: 'city',
        parentAdcode: adcode,
        center: [c[0], c[1]],
        childCount: p.childrenNum ?? undefined,
      };
    });
    writeFileSync(join(CHILDREN_DIR, `${adcode}.json`), JSON.stringify(children));

    // 各市边界
    let bound = 0;
    for (const city of children) {
      try {
        const self = await fetchJson(`${DATAV}/${city.adcode}.json`);
        const geom = self.features?.[0]?.geometry;
        if (geom) {
          writeFileSync(join(BOUNDARY_DIR, `${city.adcode}.json`), JSON.stringify(simplifyGeometry(geom, 0.008)));
          bound++;
        }
      } catch { /* skip */ }
      await new Promise((r) => setTimeout(r, 50));
    }
    console.log(`✓ ${adcode}: ${children.length} 市, ${bound} 边界`);
  } catch (e) {
    console.warn(`✗ ${adcode}: ${e.message}`);
  }
}
