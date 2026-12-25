/**
 * AI 生成示意图登记 —— 扫描 data/media/attractions-ai/ 下以景点名开头的 png，
 * 按名称匹配景点 → 重命名为 {id}.png → 写回 detail.images（标注"AI 生成示意图"）。
 * 幂等：已登记（文件名已是 {id}.png）自动跳过。
 * 运行：node scripts/register-ai-images.mjs
 */
import { readFileSync, writeFileSync, readdirSync, renameSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIR = join(ROOT, 'data', 'media', 'attractions-ai');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const TODAY = new Date().toISOString().slice(0, 10);

const attractions = JSON.parse(readFileSync(FILE, 'utf-8'));
const byName = new Map(attractions.map((a) => [a.name, a]));

let registered = 0;
for (const f of readdirSync(DIR)) {
  if (!f.endsWith('.png')) continue;
  // 已登记（{id}.png）跳过
  const idMatch = f.match(/^(nat-[0-9a-z-]+|zj-[0-9a-z-]+|bj-[a-z-]+|sh-[a-z-]+|js-[a-z-]+|cs-[a-z-]+|hn-[a-z-]+|sx-[a-z-]+|yn-[a-z-]+|gd-[a-z-]+|gx-[a-z-]+|cq-[a-z-]+|jx-[a-z-]+|qh-[a-z-]+|ah-[a-z-]+|fj-[a-z-]+|gz-[a-z-]+|jl-[a-z-]+|hlj-[a-z-]+|nmg-[a-z-]+|nx-[a-z-]+|sz-[a-z-]+|cd-[a-z-]+|xa-[a-z-]+|dl-[a-z-]+|qd-[a-z-]+|wh-[a-z-]+|gs-[a-z-]+|xj-[a-z-]+|xz-[a-z-]+|heb-[a-z-]+)\.png$/);
  if (idMatch) continue;

  // 名称匹配：先按首段，再按归一化前缀（特殊字符 ·-（） 在文件名中被转义/截断）
  let att = byName.get(f.split('_')[0]);
  if (!att) {
    // 特殊字符（·-（））在文件名中被替换为 "_"：将景点名同样归一化后匹配
    const norm = (s) => s.replace(/[·\-（）()]/g, '_');
    const cands = attractions.filter((a) => f.startsWith(norm(a.name)) || f.includes(norm(a.name)));
    if (cands.length === 1) att = cands[0];
  }
  if (!att) {
    console.warn(`未匹配景点: ${f.split('_')[0]}（文件 ${f}）`);
    continue;
  }
  const target = join(DIR, `${att.id}.png`);
  renameSync(join(DIR, f), target);
  att.detail.images = [
    { url: `/media/attractions-ai/${att.id}.png`, alt: `${att.name}（AI 生成示意图）`, source: { kind: 'media', title: 'AI 生成示意图（依据景点公开特征生成，仅供参考）', url: '', accessed: TODAY }, isHero: true },
    ...(att.detail.images ?? []),
  ];
  registered++;
}

writeFileSync(FILE, JSON.stringify(attractions, null, 1), 'utf-8');
console.log(`✓ 登记 ${registered} 张 AI 示意图`);
