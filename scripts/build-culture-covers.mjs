/** Build all culture covers from existing, attributed attraction photographs.
 * Usage: node scripts/build-culture-covers.mjs [--sample | --only=route-id,...]
 * Does not modify cultural narratives, source photos, or their source records.
 */
import sharp from 'sharp';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, 'data/media/culture-covers');
const routes = JSON.parse(await readFile(join(ROOT, 'data/culture/routes.json'), 'utf8'));
const topics = JSON.parse(await readFile(join(ROOT, 'data/culture/topics.json'), 'utf8'));
const attractions = JSON.parse(await readFile(join(ROOT, 'data/attractions/attractions.json'), 'utf8'));
const bySpot = new Map(attractions.map((a) => [a.id, a]));
const byTopic = new Map(topics.map((t) => [t.name, t]));
const sample = process.argv.includes('--sample');
const onlyArg = process.argv.slice(2).find((arg) => arg.startsWith('--only='));
if (process.argv.slice(2).some((arg) => arg !== '--sample' && !arg.startsWith('--only='))) throw new Error('Use --sample or --only=route-id,...');
if (sample && onlyArg) throw new Error('Choose one selection mode.');
const onlyIds = onlyArg ? new Set(onlyArg.slice(7).split(',').filter(Boolean)) : null;
const selectedRoutes = sample ? routes.slice(0, 7) : onlyIds ? routes.filter((r) => onlyIds.has(r.id)) : routes;
if (!selectedRoutes.length || (onlyIds && selectedRoutes.length !== onlyIds.size)) throw new Error('Unknown or empty route selection.');
const fontFiles = ['C:/Windows/Fonts/msyh.ttc', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'];
const boldFiles = ['C:/Windows/Fonts/msyhbd.ttc', '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'];
const fontFile = fontFiles.find(existsSync);
const boldFile = boldFiles.find(existsSync) || fontFile;
const fontName = fontFile?.includes('msyh') ? 'Microsoft YaHei' : 'Noto Sans CJK SC';
const palettes = {
  '宗教与思想': '#e1bd80', '地域文化圈': '#edbd8b', '民族与族群': '#d9a59a',
  '迁徙与融合': '#b7cba4', '交通与经济网络': '#a7cbd1', '艺术与技艺': '#cab6de',
  '思想教育与近现代转型': '#aebfdb', '生活民俗': '#dfad91',
  '国家与共同体': '#d6b584', '山海与生态文化': '#adc9b7',
};
const curatedNodes = {
  '妈祖信俗与海峡': ['湄洲岛', '妈阁庙', '鹿港'],
  '客家五次大迁徙': ['福建土楼', '培田', '开平'],
  '石窟造像的中国化': ['龙门', '云冈', '莫高窟'],
  '大运河与漕运': ['塘栖', '乌镇', '杨柳青'],
  '岭南文化': ['永庆坊', '岭南天地', '郑家大屋'],
  '海上丝绸之路': ['泉州开元寺', '广济桥', '妈阁庙'],
  '道教洞天与名山': ['武当', '青城', '罗浮'],
  '二十四节气': ['元阳', '龙脊', '篁岭'],
  '传统服饰': ['蟳埔', '千户苗寨', '大理'],
  '印刷与知识传播': ['天一阁', '杜甫草堂', '故宫'],
  '都江堰与水利': ['都江堰', '青城山', '乐山大佛'],
  '青铜礼器': ['三星堆', '殷墟', '陕西历史'],
  '长城关隘与边贸互市': ['金山岭', '山海关', '鸡鸣驿'],
};
const metadataCache = new Map();
const photoUses = new Map();
// Visually reviewed overrides: avoid a stone inscription, modern towers,
// unrelated portraits and cable cars where better representative photos exist.
const photoOverrides = {
  'nat-350000-122': '/media/attractions/nat-350000-122/nat-350000-122-2.jpeg',
  'zj-jiaxing-wuzhen': '/media/attractions/zj-jiaxing-wuzhen/zj-jiaxing-wuzhen-2.jpg',
  'nat-510000-219': '/media/attractions/nat-510000-219/nat-510000-219-2.jpeg',
  'nat-440000-180': '/media/attractions/nat-440000-180/nat-440000-180-2.jpeg',
  'nat-340000-111': '/media/attractions/nat-340000-111/nat-340000-111-2.jpeg',
  'nat-340000-058': '/media/attractions/nat-340000-058/nat-340000-058-3.jpeg',
  'nmg-hulunbuir': '/media/attractions/nmg-hulunbuir/nmg-hulunbuir-2.jpeg',
  'nat-150000-021': '/media/attractions/nat-150000-021/nat-150000-021-3.jpeg',
  'nat-450000-192': '/media/attractions/nat-450000-192/nat-450000-192-3.jpeg',
  'nat-500000-209': '/media/attractions/nat-500000-209/nat-500000-209-2.jpeg',
  'zj-hangzhou-westlake': '/media/attractions/zj-hangzhou-westlake/zj-hangzhou-westlake-2.jpeg',
  'sx-xian-terracotta': '/media/attractions/sx-xian-terracotta-1.jpg',
  'cd-dujiangyan': '/media/attractions/cd-dujiangyan/cd-dujiangyan-2.jpeg',
};
const escape = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function localPhotoPath(url) {
  if (typeof url !== 'string' || !/^\/media\/.+\.(jpe?g|png|webp)$/i.test(url)) return null;
  const path = resolve(ROOT, 'data', decodeURIComponent(url.slice(1)));
  const base = resolve(ROOT, 'data/media');
  if (!path.startsWith(base + '/') && !path.startsWith(base + '\\')) return null;
  return path;
}

async function metadata(path) {
  if (!metadataCache.has(path)) metadataCache.set(path, sharp(path).metadata().catch(() => null));
  return metadataCache.get(path);
}

function safePhoto(img) {
  const label = [img.alt, img.source?.title, img.source?.url, img.url].filter(Boolean).join(' ');
  return !/(?:AI[\s_-]*(?:示意|生成|image)|人工智能|示意图|扫描件|古籍扫描|导览图|地图集|\.pdf\b|\.djvu\b|\.svg\b|\.tiff?\b|Map_of_|locator_map)/i.test(label)
    && !/bj-summer-palace-1\.jpg|sz-wangyezhou-1\.jpg/i.test(img.url || '');
}

async function choosePhoto(node, routeIndex) {
  const spot = bySpot.get(node.spotId);
  if (!spot) return null;
  const candidates = [];
  for (const img of spot.detail?.images || []) {
    if (!safePhoto(img)) continue;
    const path = localPhotoPath(img.url);
    if (!path) continue;
    const meta = await metadata(path);
    if (!meta?.width || !meta.height) continue;
    const ratio = meta.width / meta.height;
    if (Math.min(meta.width, meta.height) < 220 || ratio < 0.32 || ratio > 3.8) continue;
    const quality = Math.min(meta.width * meta.height / 1_000_000, 2) * 2.1
      + (ratio >= 0.85 && ratio <= 2.3 ? 2.5 : 0)
      + (Math.min(meta.width, meta.height) >= 450 ? 2 : 0)
      + (img.isHero ? 1.2 : 0)
      - (photoUses.get(img.url) || 0) * 1.5;
    candidates.push({ img, path, meta, quality, spot, node });
  }
  candidates.sort((a, b) => b.quality - a.quality || a.img.url.localeCompare(b.img.url));
  if (!candidates.length) return null;
  const reviewed = candidates.find((c) => c.img.url === photoOverrides[spot.id]);
  if (reviewed) return reviewed;
  // Close-quality alternatives reduce repetition where several themes share a site.
  const best = candidates[0].quality;
  const alternatives = candidates.filter((c) => c.quality >= best - 0.35).slice(0, 3);
  return alternatives[routeIndex % alternatives.length];
}

async function pickPhotos(route, index) {
  const ranked = [...route.nodes];
  const desired = curatedNodes[route.name] || [];
  ranked.sort((a, b) => {
    const ai = desired.findIndex((s) => a.spotName.includes(s));
    const bi = desired.findIndex((s) => b.spotName.includes(s));
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
  });
  const result = [];
  const seen = new Set();
  for (const node of ranked) {
    if (seen.has(node.spotId)) continue;
    const candidate = await choosePhoto(node, index);
    if (candidate) {
      result.push(candidate);
      seen.add(node.spotId);
      photoUses.set(candidate.img.url, (photoUses.get(candidate.img.url) || 0) + 1);
    }
    if (result.length === 3) break;
  }
  if (result.length !== 3) throw new Error(`${route.id}: expected three distinct, usable local photographs, got ${result.length}`);
  return result;
}

function svg(width, height, content) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${content}</svg>`);
}

async function textLayer(text, { size = 28, color = '#ffffff', width = 1040, bold = false, maxHeight } = {}) {
  const input = {
    text: `<span foreground="${color}"${bold ? ' weight="bold"' : ''}>${escape(text)}</span>`,
    font: `${fontName} ${size}`, width, spacing: Math.round(size * 0.2), rgba: true,
  };
  // fontfile is explicit so Chinese text stays legible on Windows and Linux.
  const selectedFont = bold ? boldFile : fontFile;
  if (selectedFont) input.fontfile = selectedFont;
  let output = await sharp({ text: input }).png().toBuffer({ resolveWithObject: true });
  if (maxHeight && output.info.height > maxHeight && size > 20) {
    return textLayer(text, { size: size - 3, color, width, bold, maxHeight });
  }
  return output;
}

async function addText(layers, text, left, top, options) {
  const rendered = await textLayer(text, options);
  layers.push({ input: rendered.data, left, top });
  return rendered.info;
}

async function crop(photo, width, height) {
  return sharp(photo.path).rotate().resize(width, height, { fit: 'cover', position: sharp.strategy.attention })
    .modulate({ saturation: 0.93 }).png().toBuffer();
}

async function cover(route, photos, accent) {
  const layers = [
    { input: await crop(photos[0], 812, 800), left: 0, top: 0 },
    { input: await crop(photos[1], 384, 398), left: 816, top: 0 },
    { input: await crop(photos[2], 384, 398), left: 816, top: 402 },
    { input: svg(1200, 800, `<defs><linearGradient id="t" x2="0" y2="1"><stop stop-color="#08121b" stop-opacity=".48"/><stop offset=".3" stop-color="#08121b" stop-opacity="0"/><stop offset=".6" stop-color="#08121b" stop-opacity="0"/><stop offset="1" stop-color="#08121b" stop-opacity=".8"/></linearGradient></defs><rect width="1200" height="800" fill="url(#t)"/><rect x="52" y="49" width="44" height="4" rx="2" fill="${accent}"/>`), left: 0, top: 0 },
  ];
  await addText(layers, '文化地图', 52, 72, { size: 29, bold: true, width: 500 });
  await addText(layers, route.category, 52, 115, { size: 19, color: '#e7e0d3', width: 680 });
  const names = photos.map((p) => p.spot.name.replace(/（[^）]*）/g, '')).join('  /  ');
  await addText(layers, names, 52, 688, { size: 23, width: 1096, maxHeight: 62 });
  await addText(layers, '主题关联景点 · 实景照片拼图', 52, 758, { size: 17, color: '#c7cfce', width: 1000 });
  return sharp({ create: { width: 1200, height: 800, channels: 3, background: '#12202a' } })
    .composite(layers).webp({ quality: 74, effort: 5 }).toBuffer();
}

async function poster(route, photos, accent, seq) {
  const layers = [
    { input: await crop(photos[0], 760, 1012), left: 0, top: 0 },
    { input: await crop(photos[1], 436, 504), left: 764, top: 0 },
    { input: await crop(photos[2], 436, 504), left: 764, top: 508 },
    { input: svg(1200, 1600, `<defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#07111a" stop-opacity=".4"/><stop offset=".25" stop-color="#07111a" stop-opacity="0"/><stop offset=".52" stop-color="#07111a" stop-opacity="0"/><stop offset=".64" stop-color="#101923" stop-opacity="1"/></linearGradient></defs><rect width="1200" height="1600" fill="url(#s)"/><rect y="1012" width="1200" height="588" fill="#101923"/><path d="M80 1055h56" stroke="${accent}" stroke-width="4"/><path d="M80 1515h1040" stroke="${accent}" stroke-opacity=".3"/>`), left: 0, top: 0 },
  ];
  await addText(layers, '文化地图', 70, 55, { size: 29, bold: true, width: 600 });
  await addText(layers, 'CULTURAL JOURNEYS', 70, 100, { size: 17, color: '#e5ded1', width: 600 });
  await addText(layers, `NO. ${String(seq).padStart(3, '0')}`, 945, 65, { size: 21, color: '#f0e6d4', width: 230 });
  await addText(layers, route.category, 155, 1038, { size: 24, color: accent, width: 950 });
  const title = await addText(layers, route.name, 76, 1105, { size: 65, bold: true, width: 1048, maxHeight: 174 });
  const taglineTop = Math.max(1225, 1105 + title.height + 26);
  await addText(layers, route.tagline, 80, taglineTop, { size: 28, color: '#d6d9d7', width: 1040, maxHeight: 88 });
  const places = [...new Set(route.nodes.map((n) => n.place).filter(Boolean))].join('  ·  ');
  await addText(layers, places, 80, 1400, { size: 21, color: '#a7b4b6', width: 1040, maxHeight: 72 });
  await addText(layers, `${route.nodes.length} 个景点节点  /  ${route.timeline.length} 个时间阶段`, 80, 1463, { size: 21, color: accent, width: 1040 });
  await addText(layers, '主题宣传拼图 · 沿线景点实景照片', 80, 1540, { size: 18, color: '#a7b4b6', width: 1000 });
  return sharp({ create: { width: 1200, height: 1600, channels: 3, background: '#101923' } })
    .composite(layers).webp({ quality: 83, effort: 5 }).toBuffer();
}

await mkdir(join(OUT, 'posters'), { recursive: true });
let manifest = [];
for (let i = 0; i < selectedRoutes.length; i++) {
  const route = selectedRoutes[i];
  if (!/^[a-zA-Z0-9_-]+$/.test(route.id)) throw new Error(`Unsafe route id: ${route.id}`);
  const photos = await pickPhotos(route, routes.indexOf(route));
  const accent = palettes[route.category] || '#e1bd80';
  const seq = byTopic.get(route.name)?.seq || i + 1;
  const coverBytes = await cover(route, photos, accent);
  const posterBytes = await poster(route, photos, accent, seq);
  const coverUrl = `/media/culture-covers/${route.id}.webp`;
  const posterUrl = `/media/culture-covers/posters/${route.id}.webp`;
  await writeFile(join(OUT, `${route.id}.webp`), coverBytes);
  await writeFile(join(OUT, 'posters', `${route.id}.webp`), posterBytes);
  manifest.push({
    routeId: route.id, topicId: byTopic.get(route.name)?.id || null, name: route.name,
    category: route.category, cover: { url: coverUrl, width: 1200, height: 800, bytes: coverBytes.length },
    poster: { url: posterUrl, width: 1200, height: 1600, bytes: posterBytes.length },
    kind: 'existing-attraction-photo-collage',
    note: '主题关联景点的宣传拼图，不是历史事件复原图；来源记录不等于商用授权。',
    photos: photos.map((p) => ({ spotId: p.spot.id, spotName: p.spot.name, originalUrl: p.img.url, alt: p.img.alt, source: p.img.source,
      originalWidth: p.meta.width, originalHeight: p.meta.height })),
  });
  if ((i + 1) % 10 === 0 || i === selectedRoutes.length - 1) console.log(`Culture covers: ${i + 1}/${selectedRoutes.length}`);
}

const name = sample ? 'cover-manifest.sample.json' : 'cover-manifest.json';
if (onlyIds) {
  const prior = JSON.parse(await readFile(join(ROOT, 'data/culture', name), 'utf8'));
  const merged = new Map(prior.assets.map((a) => [a.routeId, a]));
  for (const item of manifest) merged.set(item.routeId, item);
  manifest = routes.map((r) => merged.get(r.id)).filter(Boolean);
}
await writeFile(join(ROOT, 'data/culture', name), JSON.stringify({
  version: '2026.11.14', generatedAt: new Date().toISOString(), routeCount: manifest.length,
  assets: manifest, recipe: 'scripts/build-culture-covers.mjs; three local photographs from distinct nodes per route',
}, null, 2) + '\n');

// Contact sheets provide a bounded visual review of every completed cover.
await mkdir(join(ROOT, 'docs/screenshots/culture-covers'), { recursive: true });
for (let start = 0; start < manifest.length; start += 20) {
  const page = manifest.slice(start, start + 20);
  const cols = 4, cellW = 420, cellH = 334;
  const sheets = [];
  for (let j = 0; j < page.length; j++) {
    const entry = page[j], x = (j % cols) * cellW, y = Math.floor(j / cols) * cellH;
    const thumb = await sharp(join(OUT, `${entry.routeId}.webp`)).resize(400, 267).png().toBuffer();
    sheets.push({ input: thumb, left: x + 10, top: y + 10 });
    const label = await textLayer(`${String(start + j + 1).padStart(3, '0')}  ${entry.name}`, { size: 18, width: 400, maxHeight: 44 });
    sheets.push({ input: label.data, left: x + 10, top: y + 283 });
  }
  await sharp({ create: { width: cols * cellW, height: Math.ceil(page.length / cols) * cellH, channels: 3, background: '#101923' } })
    .composite(sheets).jpeg({ quality: 85 }).toFile(join(ROOT, 'docs/screenshots/culture-covers', `sheet-${String(start / 20 + 1).padStart(2, '0')}.jpg`));
}
console.log(JSON.stringify({ routes: manifest.length, covers: manifest.length, posters: manifest.length,
  coverBytes: manifest.reduce((n, m) => n + m.cover.bytes, 0), posterBytes: manifest.reduce((n, m) => n + m.poster.bytes, 0), sample }));
