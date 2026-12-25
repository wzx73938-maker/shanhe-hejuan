/**
 * 生成 34 省真实 DEM 高度网格（离线可用）。
 * 数据源：AWS Terrain Tiles / Terrarium PNG（Mapzen 处理，SRTM/GMTED 派生，AWS Open Data，无 Key）。
 * 解码：h = R*256 + G + B/256 - 32768（米）。
 * 对每省边界 bbox 采样 96×96，输出 data/geo/dem/{adcode}.json。
 * 运行：node scripts/build-dem.mjs
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'data', 'geo', 'dem');
mkdirSync(OUT, { recursive: true });

const Z = 8;                 // 每像素约 600m（z=8），可解析到山脊/河谷级别
const N = 160;               // 每省网格（z=8 源数据下约 2.5km 采样间距，细节显著优于 z=7/96）
const TILE_SIZE = 256;
const BASE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const tileCache = new Map();  // 相邻省共享瓦片，避免重复下载

function tileXY(lng, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return [x, y];
}
function globalPixel(lng, lat, z) {
  const n = 2 ** z;
  const gx = ((lng + 180) / 360) * n * TILE_SIZE;
  const rad = (lat * Math.PI) / 180;
  const gy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n * TILE_SIZE;
  return [gx, gy];
}
async function loadTile(x, y) {
  const k = `${x}/${y}`;
  if (tileCache.has(k)) return tileCache.get(k);
  const url = `${BASE}/${Z}/${x}/${y}.png`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
      const out = { data, channels: info.channels, width: info.width, height: info.height };
      tileCache.set(k, out);
      return out;
    } catch (e) {
      if (attempt === 1) { tileCache.set(k, null); return null; }
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  return null;
}
function elevationAt(lng, lat) {
  const [gx, gy] = globalPixel(lng, lat, Z);
  const tx = Math.floor(gx / TILE_SIZE), ty = Math.floor(gy / TILE_SIZE);
  const tile = tileCache.get(`${tx}/${ty}`);
  if (!tile) return 0;
  const px = Math.max(0, Math.min(TILE_SIZE - 1, Math.floor(gx - tx * TILE_SIZE)));
  const py = Math.max(0, Math.min(TILE_SIZE - 1, Math.floor(gy - ty * TILE_SIZE)));
  const i = (py * tile.width + px) * tile.channels;
  const h = tile.data[i] * 256 + tile.data[i + 1] + tile.data[i + 2] / 256 - 32768;
  return Number.isFinite(h) && h > -1000 && h < 9000 ? h : 0;
}
function bboxOf(coords) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const walk = (x) => {
    if (!Array.isArray(x)) return;
    if (typeof x[0] === 'number') { a = Math.min(a, x[0]); c = Math.max(c, x[0]); b = Math.min(b, x[1]); d = Math.max(d, x[1]); return; }
    for (const y of x) walk(y);
  };
  walk(coords);
  return [a, b, c, d];
}

const provinceFiles = readdirSync(join(ROOT, 'data', 'regions', 'boundaries'))
  .filter((f) => /^\d{6}\.json$/.test(f) && f.endsWith('0000.json'));
console.log(`省级边界 ${provinceFiles.length} 份，开始下载 z=${Z} Terrarium 瓦片…`);

let done = 0;
for (const f of provinceFiles) {
  const adcode = f.replace('.json', '');
  const outFile = join(OUT, `${adcode}.json`);
  if (existsSync(outFile)) { done++; continue; }
  const geo = JSON.parse(readFileSync(join(ROOT, 'data', 'regions', 'boundaries', f), 'utf-8'));
  const bb = bboxOf(geo.coordinates ?? geo.geometry?.coordinates);
  if (!Number.isFinite(bb[0])) continue;
  const [minLng, minLat, maxLng, maxLat] = bb;
  const [x0, y0] = tileXY(minLng, maxLat, Z);
  const [x1, y1] = tileXY(maxLng, minLat, Z);
  const jobs = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);
  // 并发 8，避免瞬时压力
  for (let i = 0; i < jobs.length; i += 8) {
    await Promise.all(jobs.slice(i, i + 8).map(([x, y]) => loadTile(x, y)));
  }
  const height = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const lng = minLng + ((i + 0.5) / N) * (maxLng - minLng);
      const lat = maxLat - ((j + 0.5) / N) * (maxLat - minLat);
      height.push(Math.round(elevationAt(lng, lat)));
    }
  }
  // 3×3 均值轻平滑，去掉单像素噪点
  const smooth = height.slice();
  for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += height[(j + dy) * N + i + dx];
    smooth[j * N + i] = Math.round(s / 9);
  }
  const min = Math.min(...smooth), max = Math.max(...smooth);
  writeFileSync(outFile, JSON.stringify({
    source: 'AWS Terrain Tiles / Terrarium (Mapzen, SRTM/GMTED; AWS Open Data)',
    attribution: 'Terrain Tiles on AWS Open Data — Mapzen / SRTM / GMTED',
    zoom: Z, n: N, bbox: [minLng, minLat, maxLng, maxLat], min, max, height: smooth,
  }));
  done++;
  process.stdout.write(`  ${adcode} ${min}~${max}m (${jobs.length} tiles)  [${done}/${provinceFiles.length}]\n`);
}
console.log(`完成：${done} 省 DEM，瓦片缓存 ${tileCache.size} 张，输出 data/geo/dem/`);
