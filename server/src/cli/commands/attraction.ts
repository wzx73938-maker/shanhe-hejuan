/**
 * attraction 命令组 —— 景点查询。
 *
 * 筛选逻辑在 glue/attraction-filter.ts（薄复刻 routes/attraction.ts 的闭包），
 * 数据读取走 lib/dataStore.js 的真实函数。
 */

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Attraction, AttractionFilter } from 'travel-map-shared';
import { loadAttractions } from '../../lib/dataStore.js';
import { CliUsageError, optBool, optList, optNumber, optString } from '../args.js';
import {
  ATTRACTION_TAGS,
  ATTRACTION_TYPES,
  attractionStats,
  queryAttractions,
} from '../glue/attraction-filter.js';
import { fmtCoord, table, warning } from '../output.js';
import type { CommandContext } from '../types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..', '..', '..');

/** 加载景点完整档案（绕过 2.3MB 的重复解析，一次读完） */
function loadAllAttractions(): Attraction[] {
  return loadAttractions();
}

/** tm attraction list */
export function attractionList(ctx: CommandContext, _args: string[], opts: Record<string, string | boolean>): void {
  const types = optList(opts, 'types');
  const tags = optList(opts, 'tags');
  const regionAdcode = optString(opts, 'region');
  const limit = optNumber(opts, 'limit');
  const noSample = optBool(opts, 'no-sample');

  if (types) {
    const bad = types.filter((t) => !(ATTRACTION_TYPES as readonly string[]).includes(t));
    if (bad.length > 0) {
      throw new CliUsageError(
        `未知景点类型: ${bad.join(', ')}`,
        `合法类型: ${ATTRACTION_TYPES.join('|')}`,
      );
    }
  }
  if (tags) {
    const bad = tags.filter((t) => !(ATTRACTION_TAGS as readonly string[]).includes(t));
    if (bad.length > 0) {
      throw new CliUsageError(
        `未知景点标签: ${bad.join(', ')}`,
        `合法标签: ${ATTRACTION_TAGS.join('|')}`,
      );
    }
  }

  const filter: AttractionFilter = {};
  if (regionAdcode) filter.regionAdcode = regionAdcode;
  if (types) filter.types = types as AttractionFilter['types'];
  if (tags) filter.tags = tags as AttractionFilter['tags'];

  const result = queryAttractions({ filter, noSample, limit });

  ctx.emit(result, () => {
    if (result.items.length === 0) {
      return [
        '无匹配景点。',
        '',
        result.filterNote,
        '',
        '提示：区域筛选按归属链匹配（含所有子级）。可用 tm region children <adcode> 逐级下钻确认 adcode。',
      ].join('\n');
    }
    const lines: string[] = [];
    lines.push(
      `景点 ${result.returned} 条（完整匹配 ${result.total} 条）${result.regionAdcode ? ` · 区域 ${result.regionAdcode}` : ''}`,
    );
    if (result.sampleNote) {
      lines.push('', `⚠ ${result.sampleNote}`);
    }
    lines.push(
      '',
      table(
        ['名称', '类型', '坐标', '标签'],
        result.items.map((m) => [m.name, m.type, fmtCoord(m.location), m.tags.join(',')]),
      ),
    );
    lines.push('', result.filterNote);
    return lines.join('\n');
  });
}

/** tm attraction show <id> */
export function attractionShow(ctx: CommandContext, args: string[]): void {
  const id = args[0];
  if (!id) throw new CliUsageError('缺少参数 <id>', '用法: tm attraction show <id>');
  const all = loadAllAttractions();
  const a = all.find((x) => x.id === id);
  if (!a) {
    ctx.emit({ attraction: null, id, found: false }, () => {
      warning(`无此景点: ${id}`);
      return [
        `无此景点: ${id}`,
        '',
        '提示：用 tm search <关键词> 搜索景点，或 tm attraction list 浏览全部。',
      ].join('\n');
    });
    return;
  }
  ctx.emit(a, () => renderAttractionDetail(a));
}

/**
 * 渲染景点详情。
 *
 * 真实数据结构（shared/src/types.ts）：
 *   Attraction.detail?: AttractionDetail
 *   AttractionDetail = { summary, sections: DetailSection[], images, videos,
 *                        officialUrl?, wikiUrl?, playDurationMinutes?, references }
 *   DetailSection    = { id, title, paragraphs: string[] }
 *
 * detail.sections 的三节固定为「历史背景 / 核心看点 / 游玩建议」，
 * 顺序由数据保证，此处按数据原序渲染，不做重排或补位。
 */
function renderAttractionDetail(a: Attraction): string {
  const lines: string[] = [];
  lines.push(`${a.name}（${a.type}）`);
  lines.push('');
  lines.push(`ID       ${a.id}`);
  lines.push(`坐标     ${fmtCoord(a.location)}`);
  lines.push(`区域     ${a.regionAdcode}`);
  lines.push(`标签     ${a.tags.join(', ') || '-'}`);
  if (a.regionPath && a.regionPath.length > 0) lines.push(`归属链   ${a.regionPath.join(' → ')}`);

  const d = a.detail;
  if (!d) {
    lines.push('', '⚠ 此景点无详实内容（detail 字段缺失）');
    return lines.join('\n');
  }

  if (d.summary) {
    lines.push('', '── 简介 ──', `  ${d.summary}`);
  }
  if (d.playDurationMinutes) {
    lines.push('', `建议游玩时长：约 ${d.playDurationMinutes} 分钟`);
  }

  // 三节正文
  for (const sec of d.sections ?? []) {
    lines.push('', `── ${sec.title} ──`);
    for (const p of sec.paragraphs ?? []) {
      lines.push(`  ${p}`);
    }
  }

  if (d.images && d.images.length > 0) {
    const hero = d.images.find((i) => i.isHero) ?? d.images[0];
    lines.push('', `── 图片 ──`, `  ${d.images.length} 张，主图：${hero.alt || hero.url}`);
  }
  if (d.officialUrl) lines.push('', `官网     ${d.officialUrl}`);
  if (d.wikiUrl) lines.push(`百科     ${d.wikiUrl}`);
  if (d.references && d.references.length > 0) {
    lines.push('', `── 内容来源（${d.references.length}）──`);
    for (const r of d.references) {
      lines.push(`  [${r.kind}] ${r.title}${r.accessed ? ` (核验 ${r.accessed})` : ''}`);
    }
  }
  return lines.join('\n');
}

/** tm attraction markers —— 全部轻量标注 */
export function attractionMarkers(ctx: CommandContext): void {
  const all = loadAllAttractions();
  const items = all.map((a) => ({
    id: a.id,
    name: a.name,
    type: a.type,
    tags: a.tags,
    location: a.location,
    regionAdcode: a.regionAdcode,
    hasDetail: a.hasDetail,
  }));
  ctx.emit({ items, total: items.length }, () => {
    const byType = new Map<string, number>();
    for (const m of items) byType.set(m.type, (byType.get(m.type) ?? 0) + 1);
    const rows = [...byType.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => [t, n]);
    return [
      `地图标注总数：${items.length}`,
      '',
      table(['类型', '数量'], rows, ['left', 'right']),
      '',
      '（完整列表请用 --json）',
    ].join('\n');
  });
}

/** tm attraction types —— 类型与标签枚举 */
export function attractionTypes(ctx: CommandContext): void {
  const st = attractionStats();
  const data = {
    types: ATTRACTION_TYPES.map((t) => ({ value: t, count: st.byType[t] ?? 0 })),
    tags: ATTRACTION_TAGS.map((t) => ({ value: t, count: st.byTag[t] ?? 0 })),
    total: st.total,
    semantics: {
      types: 'OR —— --types 传入多个时，任一匹配即返回',
      tags: 'AND —— --tags 传入多个时，须全部匹配才返回',
    },
  };
  ctx.emit(data, () =>
    [
      `景点总数：${st.total}`,
      '',
      '类型（--types，OR 语义）：',
      table(['类型', '数量'], data.types.map((t) => [t.value, t.count]), ['left', 'right']),
      '',
      '标签（--tags，AND 语义）：',
      table(['标签', '数量'], data.tags.map((t) => [t.value, t.count]), ['left', 'right']),
    ].join('\n'),
  );
}
