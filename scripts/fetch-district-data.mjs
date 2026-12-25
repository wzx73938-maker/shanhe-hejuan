/**
 * 为"有景点的城市"采集区县级 children + 边界（DataV）。
 * 浙江已完整，跳过；其余城市补齐，使市级下钻能看到区县级轮廓。
 * 用法：node scripts/fetch-district-data.mjs <市级adcode...>
 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const CHILDREN_DIR = join(ROOT, 'data', 'regions', 'children');
const BOUNDARY_DIR = join(ROOT, 'data', 'regions', 'boundaries');
const DATAV = 'https://geo.datav.aliyun.com/areas_v3/bound';

const cities = process.argv.slice(2);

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

mkdirSync(CHILDREN_DIR, { recursive: true });
mkdirSync(BOUNDARY_DIR, { recursive: true });

for (const city of cities) {
  try {
    const fc = await fetchJson(`${DATAV}/${city}_full.json`);
    const districts = (fc.features ?? []).map((f) => {
      const p = f.properties ?? {};
      const c = (p.center ?? [0, 0]).map(Number);
      return {
        adcode: String(p.adcode),
        name: p.name,
        level: 'district',
        parentAdcode: city,
        center: [c[0], c[1]],
        childCount: p.childrenNum ?? undefined,
      };
    });
    writeFileSync(join(CHILDREN_DIR, `${city}.json`), JSON.stringify(districts));

    let bound = 0;
    for (const d of districts) {
      try {
        const self = await fetchJson(`${DATAV}/${d.adcode}.json`);
        const geom = self.features?.[0]?.geometry;
        if (geom) {
          writeFileSync(join(BOUNDARY_DIR, `${d.adcode}.json`), JSON.stringify(simplifyGeometry(geom, 0.01)));
          bound++;
        }
      } catch { /* skip */ }
      await new Promise((r) => setTimeout(r, 40));
    }
    console.log(`✓ ${city}: ${districts.length} 区县, ${bound} 边界`);
  } catch (e) {
    console.warn(`✗ ${city}: ${e.message}`);
  }
}
