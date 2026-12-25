/**
 * 景点内容加深合并脚本 —— 在现有三节（历史背景/核心看点/游玩建议）各追加新段落。
 * 仅对标准三节（sec-history/sec-spot/sec-play）生效；原生自定义节（详实版）自动跳过。
 * 内容文件：scripts/data/enrich-*.mjs，字段 {name, history:[], spot:[], play:[]}。
 * 运行：node scripts/enrich-attraction-details.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');

const { ENRICH_A1 } = await import('./data/enrich-a1.mjs');
const { ENRICH_F1 } = await import('./data/enrich-f1.mjs');
const { ENRICH_F2 } = await import('./data/enrich-f2.mjs');
const { ENRICH_B1 } = await import('./data/enrich-b1.mjs');
const ALL = [...ENRICH_A1, ...ENRICH_F1, ...ENRICH_F2, ...ENRICH_B1];

const attractions = JSON.parse(readFileSync(FILE, 'utf-8'));
const byName = new Map(attractions.map((a) => [a.name, a]));

let upgraded = 0;
const missed = [];
for (const item of ALL) {
  const att = byName.get(item.name);
  if (!att?.detail) { missed.push(item.name); continue; }
  const secs = new Map(att.detail.sections.map((s) => [s.id, s]));
  const history = secs.get('sec-history');
  const spot = secs.get('sec-spot');
  const play = secs.get('sec-play');
  // 仅标准三节加深；详实版自定义节跳过
  if (!history || !spot || !play) { missed.push(`${item.name}(非标准节)`); continue; }
  // 幂等追加：句子已存在则跳过（防止与抓图脚本并发写文件后重跑造成重复）
  for (const s of item.history) if (!history.paragraphs.includes(s)) history.paragraphs.push(s);
  for (const s of item.spot) if (!spot.paragraphs.includes(s)) spot.paragraphs.push(s);
  for (const s of item.play) if (!play.paragraphs.includes(s)) play.paragraphs.push(s);
  upgraded++;
}

writeFileSync(FILE, JSON.stringify(attractions, null, 1), 'utf-8');
console.log(`加深 ${upgraded} 条；跳过 ${missed.length}：${missed.slice(0, 8).join('、')}`);
