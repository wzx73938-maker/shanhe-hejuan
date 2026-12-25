/**
 * 简要素材写入工具 —— 为"其他省份"景点写入精简 detail：
 * 一段历史背景 + 官方/百科链接 + 可选视频。无图片（浙江已按完整标准）。
 *
 * 用法：node scripts/build-brief-material.mjs <景点id> <素材JSON>
 * 素材 JSON 结构：
 * {
 *   "background": "60-120字历史背景概括",
 *   "officialUrl": "官方网站",
 *   "wikiUrl": "百度百科/维基",
 *   "video": { "title": "官方宣传视频", "url": "视频页面URL", "sourceTitle": "来源站名" } | null,
 *   "playDurationMinutes": 120
 * }
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ATTR_FILE = join(ROOT, 'data', 'attractions', 'attractions.json');

const [, , id, materialFile] = process.argv;
if (!id || !materialFile) {
  console.error('用法: node scripts/build-brief-material.mjs <景点id> <素材JSON>');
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

const videos = material.video
  ? [{
      title: material.video.title || '官方宣传视频',
      url: material.video.url,
      source: {
        kind: 'video',
        title: material.video.sourceTitle || '官方来源',
        url: material.video.url,
        accessed: new Date().toISOString().slice(0, 10),
      },
    }]
  : [];

const detail = {
  summary: existing.detail?.summary || material.background || '',
  sections: material.background
    ? [{ id: 'sec-0', title: '历史背景', paragraphs: [material.background] }]
    : [],
  images: existing.detail?.images ?? [],
  videos,
  officialUrl: material.officialUrl || '',
  wikiUrl: material.wikiUrl || '',
  playDurationMinutes: material.playDurationMinutes,
  references: [
    { kind: 'official', title: '官方网站', url: material.officialUrl, accessed: new Date().toISOString().slice(0, 10) },
    { kind: 'wiki', title: '权威百科', url: material.wikiUrl, accessed: new Date().toISOString().slice(0, 10) },
  ].filter((r) => r.url),
};

all[idx] = { ...existing, hasDetail: true, detail };
writeFileSync(ATTR_FILE, JSON.stringify(all, null, 2));
console.log(`✓ ${existing.name} 简要素材已写入 (${material.background?.length ?? 0}字背景, ${videos.length} 视频)`);
