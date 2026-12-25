/**
 * 「融·合 · 同源山河」统计常量**实算与核验**脚本。
 *
 * 用法：node scripts/build-union-constants.mjs
 *
 * 专题说明条顶部的「34 省级全覆盖 · 含港澳台」「60 个港澳台景点」不是凭记忆硬编的：
 * 本脚本从 `data/regions/provinces.json` 与 `data/attractions/attractions.json`
 * 实际统计，并逐项校验 `web/src/data/unionNarrative.ts` 里的构建时常量。
 * 数据更新导致数字漂移时脚本会失败，提示重新生成常量，避免展板与数据对不上。
 *
 * 统计口径：
 *   provinceCount      = provinces.json 数组长度
 *   hmtProvinceCount   = 其中 adcode ∈ {710000, 810000, 820000} 的数量
 *   hmtAttractionCount = attractions.json 中 regionPath[0] ∈ 上述集合的条目数
 *   taiwan/hongkong/macau = 按 710000 / 810000 / 820000 分项计数
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (rel) => JSON.parse(readFileSync(resolve(ROOT, rel), 'utf-8'));

const provinces = readJson('data/regions/provinces.json');
const attractions = readJson('data/attractions/attractions.json');

const HMT_CODES = ['710000', '810000', '820000'];
const HMT_NAMES = { '710000': '台湾省', '810000': '香港特别行政区', '820000': '澳门特别行政区' };

const provinceCount = provinces.length;
const hmtProvinceCount = HMT_CODES.filter((code) =>
  provinces.some((p) => p.adcode === code),
).length;
const counts = Object.fromEntries(HMT_CODES.map((code) => [code, 0]));
for (const a of attractions) {
  const first = Array.isArray(a.regionPath) ? a.regionPath[0] : undefined;
  if (typeof first === 'string' && first in counts) counts[first] += 1;
}
const hmtAttractionCount = HMT_CODES.reduce((sum, code) => sum + counts[code], 0);

const expected = {
  provinceCount,
  hmtProvinceCount,
  hmtAttractionCount,
  taiwanCount: counts['710000'],
  hongkongCount: counts['810000'],
  macauCount: counts['820000'],
};

console.log('=== 「融·合 · 同源山河」统计实算 ===');
console.log(`  provinces.json             : ${provinceCount} 条省级行政区`);
for (const code of HMT_CODES) {
  const province = provinces.find((p) => p.adcode === code);
  console.log(`  ${code} ${HMT_NAMES[code]}：${counts[code]} 个景点（行政区：${province?.name ?? '缺失'}）`);
}
console.log(`  港澳台景点合计             : ${hmtAttractionCount}`);
console.log(`  attractions.json 原始总数  : ${attractions.length}（未被删除任何条目）`);

const src = readFileSync(resolve(ROOT, 'web/src/data/unionNarrative.ts'), 'utf-8');
const readNum = (key) => {
  const match = src.match(new RegExp(`\\b${key}:\\s*(\\d+)`));
  return match ? Number(match[1]) : null;
};

console.log('\n=== 校验 web/src/data/unionNarrative.ts 构建时常量 ===');
let mismatches = 0;
for (const [key, value] of Object.entries(expected)) {
  const actual = readNum(key);
  const pass = actual === value;
  if (!pass) mismatches += 1;
  console.log(`  ${pass ? '✓' : '✗'} ${key}: 源码=${actual} 实算=${value}`);
}

if (mismatches > 0) {
  console.error(`\n${mismatches} 个构建时常量与实算不符，请更新 web/src/data/unionNarrative.ts 的 UNION_STATS。`);
  process.exit(1);
}
console.log('\n全部构建时常量与实算一致。');
