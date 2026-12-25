/**
 * 生成 server/src/lib/provinceInfo.ts —— 34 省详实版（结构不变，仅内容增强）。
 * 运行：node scripts/build-province-info.mjs
 */
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVINCE_DETAIL_A } from './data/province-detail-a.mjs';
import { PROVINCE_DETAIL_B } from './data/province-detail-b.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT = join(ROOT, 'server', 'src', 'lib', 'provinceInfo.ts');

// 省级真实图片（scripts/fetch-province-images.mjs 生成）：adcode → AttractionImage[]
const IMAGES_FILE = join(ROOT, 'data', 'regions', 'province-images.json');
const provinceImages = existsSync(IMAGES_FILE)
  ? JSON.parse(readFileSync(IMAGES_FILE, 'utf-8'))
  : {};

const all = [...PROVINCE_DETAIL_A, ...PROVINCE_DETAIL_B];
const lines = [];
lines.push('/**');
lines.push(' * 省级特色信息数据 —— 点击省版图时展示的 7 个分支。');
lines.push(' * 内容为权威常识性概括（历史/地理/文化/经济），由 scripts/build-province-info.mjs 生成。');
lines.push(' * 修改内容请编辑 scripts/data/province-detail-{a,b}.mjs 后重新生成。');
lines.push(' */');
lines.push("import type { ProvinceInfo } from 'travel-map-shared';");
lines.push('');
lines.push('export const PROVINCE_INFO: Record<string, ProvinceInfo> = {');
for (const p of all) {
  lines.push(`  '${p.adcode}': {`);
  lines.push(`    adcode: '${p.adcode}', name: '${p.name}',`);
  lines.push(`    overview: ${JSON.stringify(p.overview)},`);
  const imgs = provinceImages[p.adcode] ?? [];
  if (imgs.length > 0) {
    lines.push(`    images: ${JSON.stringify(imgs)},`);
  }
  lines.push('    branches: {');
  for (const key of ['attractions', 'food', 'customs', 'scenery', 'universities', 'economy', 'humanity']) {
    lines.push(`      ${key}: ${JSON.stringify(p.branches[key])},`);
  }
  lines.push('    },');
  lines.push('  },');
}
lines.push('};');
lines.push('');

writeFileSync(OUT, lines.join('\n'), 'utf-8');
console.log(`✓ 已生成 ${OUT}（${all.length} 个省）`);
