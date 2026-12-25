/**
 * 全国景点补充合并脚本 —— 将 scripts/data/nationwide-{a,b,c}.mjs 的简版数据
 * 构建为完整 Attraction 结构并合并进 data/attractions/attractions.json。
 *
 * 合规约束：
 * - 不生成任何 AI 图片（images 恒为空数组）
 * - 每条含历史背景简介 + 百科链接（Source 可溯源），与既有"简版详情"标准一致
 * - 按名称去重，已有景点（如详实版浙江核心景点）不会被覆盖
 *
 * 运行：node scripts/seed-nationwide-attractions.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BATCH_A } from './data/nationwide-a.mjs';
import { BATCH_B } from './data/nationwide-b.mjs';
import { BATCH_C } from './data/nationwide-c.mjs';
import { BATCH_D1 } from './data/nationwide-d1.mjs';
import { BATCH_D2 } from './data/nationwide-d2.mjs';
import { BATCH_F } from './data/nationwide-f.mjs';
import { BATCH_G } from './data/nationwide-g.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const TODAY = new Date().toISOString().slice(0, 10);

const existing = JSON.parse(readFileSync(FILE, 'utf-8'));
const existingNames = new Set(existing.map((a) => a.name));
const existingIds = new Set(existing.map((a) => a.id));

const ALL = [...BATCH_A, ...BATCH_B, ...BATCH_C, ...BATCH_D1, ...BATCH_D2, ...BATCH_F, ...BATCH_G];

let added = 0;
let skipped = 0;
const addedByProv = {};

for (const item of ALL) {
  if (existingNames.has(item.n)) {
    skipped++;
    continue;
  }
  const seq = String(added + 1).padStart(3, '0');
  let id = `nat-${item.p}-${seq}`;
  while (existingIds.has(id)) id += 'x';
  existingIds.add(id);

  const regionPath = [item.p, item.c, item.d].filter(Boolean);
  const wikiUrl = `https://baike.baidu.com/item/${encodeURIComponent(item.w ?? item.n)}`;
  const attraction = {
    id,
    name: item.n,
    type: item.t,
    tags: item.k,
    regionAdcode: item.d ?? item.c ?? item.p,
    regionPath,
    location: item.g,
    hasDetail: true,
    detail: {
      summary: item.s,
      sections: [{ id: 'sec-0', title: '历史背景', paragraphs: [item.s] }],
      images: [],
      videos: [],
      wikiUrl,
      playDurationMinutes: item.m,
      references: [{ kind: 'wiki', title: '权威百科', url: wikiUrl, accessed: TODAY }],
    },
  };
  existing.push(attraction);
  existingNames.add(item.n);
  addedByProv[item.p] = (addedByProv[item.p] || 0) + 1;
  added++;
}

writeFileSync(FILE, JSON.stringify(existing, null, 1), 'utf-8');
console.log(`新增 ${added} 个景点，跳过重复 ${skipped} 个，总计 ${existing.length} 个`);
console.log('分省新增：', JSON.stringify(addedByProv));
