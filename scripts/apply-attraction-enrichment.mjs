/**
 * 把 data/attractions/enrichment/batches/patches.json 的增量补丁落进景点主库。
 *
 * 约束（与并行工作的另一位 agent 协同）：
 *   - 只增不删：不覆盖 summary / sections 原文，只在末尾追加 sec-practical；
 *   - 图片只追加，不替换已有图片，不改变已有主图；
 *   - 写入前重新读取主库（不持有旧快照），临时文件 + rename 原子替换；
 *   - 幂等：重复运行 0 写入；
 *   - 落库前备份到 enrichment/backup/。
 *
 * 运行：node scripts/apply-attraction-enrichment.mjs [--dry]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const WORK = join(ROOT, 'data', 'attractions', 'enrichment');
const BACKUP = join(WORK, 'backup');
const PATCHES = join(WORK, 'batches', 'patches.json');
const MANIFEST = join(WORK, 'manifests', 'image-enrichment-20261112.manifest.json');
const DRY = process.argv.includes('--dry');
const TODAY = new Date().toISOString().slice(0, 10);

if (!existsSync(PATCHES)) {
  console.error('缺 patches.json，先跑 scripts/enrich-attraction-media.mjs');
  process.exit(1);
}
const patches = JSON.parse(readFileSync(PATCHES, 'utf8'));
const raw = readFileSync(FILE, 'utf8');
const arr = JSON.parse(raw);
const byId = new Map(arr.map((a) => [a.id, a]));

let addImages = 0, addSections = 0, addFacts = 0, addLemma = 0, skipped = 0;
let updateFacts = 0, updateSections = 0;
const manifestEntries = [];

for (const [id, p] of Object.entries(patches)) {
  const a = byId.get(id);
  if (!a) { skipped++; continue; }
  a.detail = a.detail ?? { summary: '', sections: [], images: [], videos: [], references: [] };
  a.detail.sections = a.detail.sections ?? [];
  a.detail.images = a.detail.images ?? [];
  a.detail.references = a.detail.references ?? [];

  // 1) 图片：按 url 去重追加
  for (const img of p.images ?? []) {
    if (a.detail.images.some((x) => x.url === img.url)) continue;
    const entry = {
      url: img.url,
      alt: img.alt,
      source: img.source,
      isHero: Boolean(img.isHero),
    };
    a.detail.images.push(entry);
    addImages++;
    manifestEntries.push({
      attractionId: id,
      name: a.name,
      alt: img.alt,
      publisher: img.source?.title ?? '',
      sourceKind: 'media',
      pageUrl: img.source?.url ?? '',
      localPath: `data${img.url}`,
      width: img.width ?? null,
      height: img.height ?? null,
    });
    // 该图的来源同时补进参考资料（已有同 url 则不重复）
    if (img.source?.url && !a.detail.references.some((r) => r.url === img.source.url)) {
      a.detail.references.push({ kind: 'media', title: img.source.title, url: img.source.url, accessed: img.source.accessed });
    }
  }

  // 2) 实用信息：结构化字段 + 自动渲染的第四段（值有变化时同步更新，保证可收敛）
  if (Array.isArray(p.practical) && p.practical.length > 0) {
    const next = JSON.stringify(p.practical);
    if (JSON.stringify(a.detail.practical ?? null) !== next) {
      a.detail.practical = p.practical;
      if (p.practicalSource) a.detail.practicalSource = p.practicalSource;
      updateFacts++;
    }
    const paragraphs = (p.practicalParagraphs ?? []).filter(Boolean);
    const sec = a.detail.sections.find((s) => s.id === 'sec-practical');
    if (!sec && paragraphs.length > 0) {
      a.detail.sections.push({ id: 'sec-practical', title: '实用信息', paragraphs });
      addSections++;
    } else if (sec && paragraphs.length > 0 && JSON.stringify(sec.paragraphs) !== JSON.stringify(paragraphs)) {
      sec.paragraphs = paragraphs;
      updateSections++;
    }
  }

  // 3) 百科直达词条：把原来的搜索页换成词条页
  if (p.lemmaUrl && (!a.detail.wikiUrl || /baike\.baidu\.com\/(search|item\/.*\?)/.test(a.detail.wikiUrl))) {
    if (a.detail.wikiUrl !== p.lemmaUrl) { a.detail.wikiUrl = p.lemmaUrl; addLemma++; }
  }
}

// 主图兜底：有图但没有 isHero 的历史记录，把第一张标成主图
let heroFixed = 0;
for (const a of arr) {
  const imgs = a.detail?.images ?? [];
  if (imgs.length === 0) continue;
  if (imgs.some((i) => i.isHero)) continue;
  imgs[0].isHero = true;
  heroFixed++;
}

const summary = { addImages, addSections, addFacts, addLemma, updateFacts, updateSections, heroFixed, skipped, attractions: arr.length };

if (DRY) {
  console.log('DRY RUN', JSON.stringify(summary));
  process.exit(0);
}

if (addImages + addSections + addFacts + addLemma + updateFacts + updateSections + heroFixed === 0) {
  console.log('无新增内容，主库未改动', JSON.stringify(summary));
  process.exit(0);
}

// 备份 + 原子写入
mkdirSync(BACKUP, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const backupFile = join(BACKUP, `attractions-${stamp}.json`);
writeFileSync(backupFile, raw, 'utf8');
const tmp = `${FILE}.tmp-${process.pid}`;
writeFileSync(tmp, JSON.stringify(arr, null, 1), 'utf8');
renameSync(tmp, FILE);

// 图片采集清单（沿用既有 manifest 字段命名；与既有清单合并，不覆盖历史批次）
let prevEntries = [];
if (existsSync(MANIFEST)) {
  try {
    const prev = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    prevEntries = Array.isArray(prev.entries) ? prev.entries : [];
  } catch { prevEntries = []; }
}
const mergedByPath = new Map(prevEntries.map((e) => [e.localPath, e]));
const entriesWithSize = [];
for (const e of manifestEntries) {
  const abs = join(ROOT, e.localPath);
  let bytes = null;
  try { bytes = statSync(abs).size; } catch { /* 文件缺失时留空，验证脚本会报 */ }
  const item = { ...mergedByPath.get(e.localPath), ...e, bytes };
  mergedByPath.set(e.localPath, item);
  entriesWithSize.push(item);
}
const allEntries = [...mergedByPath.values()];
writeFileSync(MANIFEST, JSON.stringify({
  schemaVersion: 1,
  accessed: TODAY,
  count: allEntries.length,
  scope: '为 778 个景点补齐画廊实景图（每景点至少 3 张，不替换既有主图）',
  method: '必应图片检索 → 域名与标题打分筛选 → 像素/体积/格式校验 → 统一 JPEG 归一化',
  license: '照片版权归原发布方所有，仅记录出处页，未取得商用授权',
  imagesManifestSha256: createHash('sha256').update(JSON.stringify(allEntries)).digest('hex'),
  entries: allEntries,
}, null, 1), 'utf8');

console.log('落库完成', JSON.stringify(summary));
console.log('备份：', backupFile);
console.log('图片清单：', MANIFEST, allEntries.length, '条');
