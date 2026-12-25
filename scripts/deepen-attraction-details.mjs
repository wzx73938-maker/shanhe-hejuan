/**
 * 深度讲解合并脚本 —— 将 data/detail-deepen-20.mjs 的 4 节详实讲解
 * 按 id 合并进 data/attractions/attractions.json（保留 images/references 等字段）。
 *
 * 运行：node scripts/deepen-attraction-details.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');

const { DETAIL_DEEPEN } = await import('./data/detail-deepen-20.mjs');

const attractions = JSON.parse(readFileSync(FILE, 'utf-8'));
const byId = new Map(attractions.map((a) => [a.id, a]));

let upgraded = 0;
const missed = [];
for (const item of DETAIL_DEEPEN) {
  const att = byId.get(item.id);
  if (!att || !att.detail) {
    missed.push(`${item.id}:${item.name}`);
    continue;
  }
  if (item.summary) att.detail.summary = item.summary;
  // 深度讲解：4 节（历史背景/核心看点/文化内涵或建筑特色/游玩建议）
  att.detail.sections = item.sections.map((s) => ({
    id: s.id,
    title: s.title,
    paragraphs: s.paragraphs,
  }));
  upgraded++;
}

writeFileSync(FILE, JSON.stringify(attractions, null, 1), 'utf-8');
console.log(`深度讲解升级 ${upgraded} 条；未匹配 ${missed.length} 条：${missed.join('、')}`);
