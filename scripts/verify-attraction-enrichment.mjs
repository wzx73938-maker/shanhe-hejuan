/**
 * 景点强化结果自检：图片来源、文件完整性、内容结构、字段回归。
 *
 * 只读，不改任何数据。输出 data/attractions/enrichment/reports/verify-report.json 并在终端打印摘要。
 * 运行：node scripts/verify-attraction-enrichment.mjs
 */
import { readFileSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const arr = JSON.parse(readFileSync(FILE, 'utf8'));

const problems = [];
const stats = {
  attractions: arr.length,
  withDetail: 0,
  imageCounts: {},
  totalImages: 0,
  imagesChecked: 0,
  imagesMissing: 0,
  imagesTooSmall: 0,
  duplicateUrls: 0,
  withPractical: 0,
  practicalLabels: {},
  withPracticalSection: 0,
  wikiItem: 0,
  wikiSearch: 0,
  sectionsMissing: 0,
  typeLevelMismatch: [],
};

const seen = new Set();
const hashes = new Map();
let dupHash = 0;

for (const a of arr) {
  const d = a.detail;
  if (!d) { problems.push(`无 detail：${a.id}`); continue; }
  stats.withDetail++;
  if (!d.summary || d.summary.length < 20) problems.push(`summary 过短：${a.id}`);
  for (const sid of ['sec-history', 'sec-spot', 'sec-play']) {
    if (!d.sections.some((s) => s.id === sid)) { stats.sectionsMissing++; problems.push(`缺段落 ${sid}：${a.id}`); }
  }
  const imgs = d.images ?? [];
  stats.imageCounts[imgs.length] = (stats.imageCounts[imgs.length] ?? 0) + 1;
  stats.totalImages += imgs.length;

  let heroes = 0;
  for (const im of imgs) {
    if (im.isHero) heroes++;
    if (seen.has(im.url)) { stats.duplicateUrls++; problems.push(`图片 URL 重复：${a.id} ${im.url}`); }
    seen.add(im.url);
    if (!im.source?.url || !im.source?.title) problems.push(`图片缺来源：${a.id} ${im.url}`);
  }
  if (imgs.length > 0 && heroes === 0) problems.push(`无主图：${a.id}`);

  if (Array.isArray(d.practical) && d.practical.length) {
    stats.withPractical++;
    for (const p of d.practical) stats.practicalLabels[p.label] = (stats.practicalLabels[p.label] ?? 0) + 1;
    const level = d.practical.find((p) => p.label === '景区级别')?.value ?? '';
    const m = level.match(/(\d)A级/);
    if (m && a.type && /^[345]A$/.test(a.type) && `${m[1]}A` !== a.type) {
      stats.typeLevelMismatch.push({ id: a.id, name: a.name, type: a.type, baike: level });
    }
  }
  if (d.sections.some((s) => s.id === 'sec-practical')) stats.withPracticalSection++;

  if (d.wikiUrl) {
    if (/\/item\//.test(d.wikiUrl)) stats.wikiItem++;
    else if (/[?&](word|search)=/.test(d.wikiUrl)) stats.wikiSearch++;
  }
}

// 逐张核对文件与像素（数量大，抽样 120 张 + 全部缺失检查）
const files = [...seen];
for (const url of files) {
  const abs = join(ROOT, 'data', url.replace(/^\//, ''));
  if (!existsSync(abs)) { stats.imagesMissing++; problems.push(`图片文件缺失：${url}`); }
}
const sample = files.filter((_, i) => i % Math.max(1, Math.floor(files.length / 120)) === 0).slice(0, 120);
for (const url of sample) {
  const abs = join(ROOT, 'data', url.replace(/^\//, ''));
  if (!existsSync(abs)) continue;
  try {
    const meta = await sharp(abs).metadata();
    stats.imagesChecked++;
    if ((meta.width ?? 0) < 600 || (meta.height ?? 0) < 400) {
      stats.imagesTooSmall++;
      problems.push(`图片过小：${url} ${meta.width}x${meta.height}`);
    }
    const buf = readFileSync(abs);
    const h = createHash('sha256').update(buf).digest('hex');
    if (hashes.has(h)) { dupHash++; problems.push(`图片内容重复：${url} 与 ${hashes.get(h)}`); }
    else hashes.set(h, url);
  } catch {
    problems.push(`图片无法解析：${url}`);
  }
}
stats.duplicateHashesInSample = dupHash;
stats.bytesTotal = files.reduce((s, u) => {
  try { return s + statSync(join(ROOT, 'data', u.replace(/^\//, ''))).size; } catch { return s; }
}, 0);

const report = { generatedAt: new Date().toISOString(), stats, problems: problems.slice(0, 200), problemCount: problems.length };
writeFileSync(join(ROOT, 'data', 'attractions', 'enrichment', 'reports', 'verify-report.json'), JSON.stringify(report, null, 1), 'utf8');

console.log(JSON.stringify(stats, null, 1));
console.log(`\n问题 ${problems.length} 条：`);
console.log(problems.slice(0, 20).join('\n') || '（无）');
console.log(`\n图片总量 ${(stats.bytesTotal / 1024 / 1024).toFixed(1)} MB`);
