/**
 * province 命令组 —— 省志数据。
 *
 * 数据源 lib/provinceInfo.ts 的 PROVINCE_INFO（编译期静态字面量，无 I/O）。
 * 未收录的省份按 routes/province.ts 的兜底逻辑构造占位条目。
 */

import type { ProvinceInfo } from 'travel-map-shared';
import { PROVINCE_INFO } from '../../lib/provinceInfo.js';
import { loadProvinces } from '../../lib/dataStore.js';
import { CliUsageError } from '../args.js';
import { table, warning } from '../output.js';
import { requireAdcode } from './region.js';
import type { CommandContext } from '../types.js';

const BRANCH_LABELS: [keyof ProvinceInfo['branches'], string][] = [
  ['attractions', '景点'],
  ['food', '美食'],
  ['customs', '习俗'],
  ['scenery', '风景'],
  ['universities', '高校'],
  ['economy', '经济'],
  ['humanity', '人文'],
];

/**
 * 取省志，未收录时按 routes/province.ts:20-33 的兜底逻辑构造占位。
 */
function resolveProvinceInfo(adcode: string): { info: ProvinceInfo; isFallback: boolean } {
  const hit = PROVINCE_INFO[adcode];
  if (hit) return { info: hit, isFallback: false };
  const prov = loadProvinces().find((p) => p.adcode === adcode);
  if (!prov) return { info: null as unknown as ProvinceInfo, isFallback: true };
  return {
    info: {
      adcode,
      name: prov.name,
      overview: '信息整理中',
      branches: {
        attractions: '信息整理中',
        food: '信息整理中',
        customs: '信息整理中',
        scenery: '信息整理中',
        universities: '信息整理中',
        economy: '信息整理中',
        humanity: '信息整理中',
      },
    },
    isFallback: true,
  };
}

/** tm province show <adcode> */
export function provinceShow(ctx: CommandContext, args: string[]): void {
  const adcode = requireAdcode(args[0]);
  const { info, isFallback } = resolveProvinceInfo(adcode);
  if (!info) {
    ctx.emit({ province: null, adcode, found: false }, () => {
      warning(`未找到省份: ${adcode}`);
      return `未找到省份: ${adcode}\n提示：用 tm region provinces 查看全部省级 adcode`;
    });
    return;
  }
  ctx.emit({ province: info, isFallback }, () => {
    const lines: string[] = [`${info.name}（${adcode}）`, ''];
    if (isFallback) {
      lines.push('⚠ 该省份尚未收录省志，以下为占位内容。', '');
    }
    lines.push(`── 概况 ──`, `  ${info.overview}`);
    for (const [key, label] of BRANCH_LABELS) {
      const v = info.branches?.[key];
      if (!v) continue;
      lines.push('', `── ${label} ──`, `  ${v}`);
    }
    if (info.images && info.images.length > 0) {
      lines.push('', `── 图片 ──`, `  ${info.images.length} 张`);
    }
    return lines.join('\n');
  });
}

/** tm province branches <adcode> */
export function provinceBranches(ctx: CommandContext, args: string[]): void {
  const adcode = requireAdcode(args[0]);
  const { info, isFallback } = resolveProvinceInfo(adcode);
  if (!info) {
    ctx.emit({ branches: null, adcode, found: false }, () => `未找到省份: ${adcode}`);
    return;
  }
  const branches = BRANCH_LABELS.map(([key, label]) => ({
    key,
    label,
    content: info.branches?.[key] ?? '',
  }));
  ctx.emit({ adcode, name: info.name, branches, isFallback }, () =>
    [
      `${info.name} 省志分支：`,
      '',
      table(
        ['分支', '内容摘要'],
        branches.map((b) => [b.label, b.content.length > 60 ? b.content.slice(0, 60) + '…' : b.content]),
      ),
      '',
      '（完整内容用 tm province show <adcode>）',
    ].join('\n'),
  );
}

/** tm province list —— 列出已收录与未收录的省份 */
export function provinceList(ctx: CommandContext): void {
  const provinces = loadProvinces();
  const rows = provinces.map((p) => {
    const has = Object.prototype.hasOwnProperty.call(PROVINCE_INFO, p.adcode);
    return [p.adcode, p.name, has ? '已收录' : '未收录'];
  });
  const collected = Object.keys(PROVINCE_INFO).length;
  const data = {
    total: provinces.length,
    collected,
    uncollected: provinces.length - collected,
    items: provinces.map((p) => ({
      adcode: p.adcode,
      name: p.name,
      collected: Object.prototype.hasOwnProperty.call(PROVINCE_INFO, p.adcode),
    })),
  };
  ctx.emit(data, () =>
    [
      `省级区划 ${data.total} 个，已收录省志 ${collected} 个，未收录 ${data.uncollected} 个。`,
      '',
      table(
        ['adcode', '名称', '省志'],
        rows,
        ['left', 'left', 'left'],
      ),
    ].join('\n'),
  );
}
