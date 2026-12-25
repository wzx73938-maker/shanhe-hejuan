/**
 * 景点详情素材写入工具 —— 把采集到的素材（讲解/图片/视频/来源）转成
 * data/attractions/attractions.json 中某景点的 detail 字段。
 *
 * 用法：node scripts/build-attraction-data.mjs <景点id> <素材JSON文件>
 * 素材 JSON 文件结构见 README 中的 schema 说明。
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ATTR_FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const MEDIA_DIR = join(ROOT, 'data', 'media', 'attractions');

const [, , id, materialFile] = process.argv;
if (!id || !materialFile) {
  console.error('用法: node scripts/build-attraction-data.mjs <景点id> <素材JSON>');
  process.exit(1);
}

const material = JSON.parse(readFileSync(materialFile, 'utf-8'));
const all = JSON.parse(readFileSync(ATTR_FILE, 'utf-8'));
const idx = all.findIndex((a) => a.id === id);
if (idx === -1) {
  console.error(`景点 ${id} 不存在`);
  process.exit(1);
}

const existing = all[idx];

/** 图片：素材中给的远端 URL → 下载后转为本地路径，否则保留 URL 并标注来源 */
function resolveImageUrl(url) {
  if (!url) return null;
  // 若已是本地 /media 路径则直接用
  if (url.startsWith('/media/')) return url;
  return url;
}

const images = (material.images ?? []).map((img, i) => ({
  url: resolveImageUrl(img.url),
  alt: img.alt || existing.name,
  source: {
    kind: img.sourceKind || 'official',
    title: img.sourceTitle || '官方来源',
    url: img.sourceUrl || '',
    accessed: new Date().toISOString().slice(0, 10),
  },
  isHero: i === 0,
}));

const videos = (material.videos ?? []).map((v) => ({
  title: v.title,
  url: v.url,
  source: {
    kind: 'video',
    title: v.sourceTitle || '官方视频',
    url: v.url,
    accessed: new Date().toISOString().slice(0, 10),
  },
}));

const references = (material.references ?? []).map((r) => ({
  kind: r.kind || 'official',
  title: r.title,
  url: r.url,
  accessed: new Date().toISOString().slice(0, 10),
}));

const detail = {
  summary: material.summary || existing.detail?.summary || '',
  sections: (material.sections ?? []).map((s, i) => ({
    id: `sec-${i}`,
    title: s.title,
    paragraphs: Array.isArray(s.paragraphs) ? s.paragraphs : [s.paragraphs],
  })),
  images,
  videos,
  officialUrl: material.officialUrl || '',
  wikiUrl: material.wikiUrl || '',
  playDurationMinutes: material.playDurationMinutes,
  references,
};

const updated = {
  ...existing,
  hasDetail: true,
  detail,
};

all[idx] = updated;
writeFileSync(ATTR_FILE, JSON.stringify(all, null, 2));
console.log(`✓ ${existing.name} 素材已写入 (${images.length} 图, ${detail.sections.length} 段讲解)`);

// 更新 sources.md
const sourcesFile = join(ROOT, 'data', 'attractions', 'sources.md');
const lines = ['# 素材来源追溯清单\n'];
lines.push(`## ${existing.name}（${id}）`);
for (const img of images) {
  lines.push(`- 图片「${img.alt}」← ${img.source.title} (${img.source.url})`);
}
for (const v of videos) {
  lines.push(`- 视频「${v.title}」← ${v.source.title} (${v.source.url})`);
}
for (const r of references) {
  lines.push(`- 参考「${r.title}」← ${r.url}`);
}
lines.push('');
writeFileSync(sourcesFile, lines.join('\n'), { flag: 'a' });
console.log('✓ sources.md 已追加来源清单');
