/**
 * 合并手写真实内容（data/attractions/curated/*.json）进景点主库。
 * 覆盖规则：summary 与 sections 整体替换；仅在维护源明确提供 images 数组时同步图片。
 * 其余字段（videos/officialUrl/wikiUrl/references 等）保留。
 * 幂等。运行：node scripts/merge-curated.mjs
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const FILE = new URL('../data/attractions/attractions.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CURATED_DIR = new URL('../data/attractions/curated/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

const arr = JSON.parse(readFileSync(FILE, 'utf-8'));
const byName = new Map(arr.map((a) => [a.name, a]));

let merged = 0;
for (const f of readdirSync(CURATED_DIR)) {
  if (!f.endsWith('.json')) continue;
  const list = JSON.parse(readFileSync(CURATED_DIR + f, 'utf-8'));
  for (const item of list) {
    const a = byName.get(item.name);
    if (!a) continue;
    a.detail = a.detail ?? {};
    a.detail.summary = item.summary;
    a.detail.sections = item.sections;
    if (Array.isArray(item.images)) a.detail.images = structuredClone(item.images);
    merged++;
  }
}
writeFileSync(FILE, JSON.stringify(arr, null, 1), 'utf-8');
console.log(`合并手写内容：${merged} 个景点已更新（覆盖 ${((merged / arr.length) * 100).toFixed(0)}%）`);
