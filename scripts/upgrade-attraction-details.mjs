/**
 * 景点详情升级合并脚本 —— 将 data/detail-upgrade-*.mjs 的三节详情（历史背景/核心看点/游玩建议）
 * 按名称合并进 data/attractions/attractions.json。
 *
 * 运行：node scripts/upgrade-attraction-details.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const TODAY = new Date().toISOString().slice(0, 10);

const { DETAIL_UPGRADE_A1 } = await import('./data/detail-upgrade-a1.mjs');
const { DETAIL_UPGRADE_A2 } = await import('./data/detail-upgrade-a2.mjs');
const { DETAIL_UPGRADE_B1 } = await import('./data/detail-upgrade-b1.mjs');
const { DETAIL_UPGRADE_B2 } = await import('./data/detail-upgrade-b2.mjs');
const { DETAIL_UPGRADE_C1 } = await import('./data/detail-upgrade-c1.mjs');
const { DETAIL_UPGRADE_C2 } = await import('./data/detail-upgrade-c2.mjs');
const { DETAIL_UPGRADE_C3 } = await import('./data/detail-upgrade-c3.mjs');
const { DETAIL_UPGRADE_D1 } = await import('./data/detail-upgrade-d1.mjs');
const { DETAIL_UPGRADE_D2 } = await import('./data/detail-upgrade-d2.mjs');
const { DETAIL_UPGRADE_D3 } = await import('./data/detail-upgrade-d3.mjs');
const { DETAIL_UPGRADE_D4 } = await import('./data/detail-upgrade-d4.mjs');
const { DETAIL_UPGRADE_E1 } = await import('./data/detail-upgrade-e1.mjs');
const { DETAIL_UPGRADE_E2 } = await import('./data/detail-upgrade-e2.mjs');
const { DETAIL_UPGRADE_F } = await import('./data/detail-upgrade-f.mjs');
const ALL = [
  ...DETAIL_UPGRADE_A1,
  ...DETAIL_UPGRADE_A2,
  ...DETAIL_UPGRADE_B1,
  ...DETAIL_UPGRADE_B2,
  ...DETAIL_UPGRADE_C1,
  ...DETAIL_UPGRADE_C2,
  ...DETAIL_UPGRADE_C3,
  ...DETAIL_UPGRADE_D1,
  ...DETAIL_UPGRADE_D2,
  ...DETAIL_UPGRADE_D3,
  ...DETAIL_UPGRADE_D4,
  ...DETAIL_UPGRADE_E1,
  ...DETAIL_UPGRADE_E2,
  ...DETAIL_UPGRADE_F,
];

const attractions = JSON.parse(readFileSync(FILE, 'utf-8'));
const byName = new Map(attractions.map((a) => [a.name, a]));

let upgraded = 0;
let missed = [];
for (const item of ALL) {
  const att = byName.get(item.name);
  if (!att || !att.detail) {
    missed.push(item.name);
    continue;
  }
  // 三节详情：历史背景 / 核心看点 / 游玩建议
  att.detail.sections = [
    { id: 'sec-history', title: '历史背景', paragraphs: item.history },
    { id: 'sec-spot', title: '核心看点', paragraphs: item.spot },
    { id: 'sec-play', title: '游玩建议', paragraphs: item.play },
  ];
  if (item.summary) att.detail.summary = item.summary;
  // 补一条来源记录（权威百科已存在则跳过）
  if (!att.detail.references.some((r) => r.kind === 'wiki')) {
    att.detail.references.push({ kind: 'wiki', title: '权威百科', url: att.detail.wikiUrl ?? '', accessed: TODAY });
  }
  upgraded++;
}

writeFileSync(FILE, JSON.stringify(attractions, null, 1), 'utf-8');
console.log(`升级 ${upgraded} 条；未匹配 ${missed.length} 条：${missed.slice(0, 10).join('、')}`);
