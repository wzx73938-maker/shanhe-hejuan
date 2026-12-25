/**
 * search 命令组 —— 全局搜索。
 *
 * 搜索逻辑在 glue/search-index.ts（薄复刻 routes/search.ts 的闭包）。
 * 首次调用会构建索引并常驻内存（约 42400 条），后续查询很快。
 */

import { CliUsageError, optBool, optNumber } from '../args.js';
import { search, warmupIndexes, type SearchKind } from '../glue/search-index.js';
import { fmtCoord, table, warning } from '../output.js';
import type { CommandContext } from '../types.js';

const KINDS: SearchKind[] = ['province', 'city', 'district', 'town', 'attraction'];

/** tm search <关键词> */
export function searchQuery(ctx: CommandContext, args: string[], opts: Record<string, string | boolean>): void {
  // 支持不带引号的多词：`tm search 杭州 西湖` → "杭州西湖"
  const q = args.join('').trim();
  if (!q) {
    throw new CliUsageError(
      '缺少搜索关键词',
      '用法: tm search <关键词> [--limit N] [--kinds province,city,district,town,attraction] [--no-towns]',
    );
  }

  const limit = optNumber(opts, 'limit');
  const noTowns = optBool(opts, 'no-towns');
  const kindsRaw = opts['kinds'];
  let kinds: SearchKind[] | undefined;
  if (typeof kindsRaw === 'string' && kindsRaw) {
    const list = kindsRaw.split(',').map((s) => s.trim()).filter(Boolean);
    const bad = list.filter((k) => !KINDS.includes(k as SearchKind));
    if (bad.length > 0) {
      throw new CliUsageError(`未知类别: ${bad.join(', ')}`, `合法类别: ${KINDS.join('|')}`);
    }
    kinds = list as SearchKind[];
  }

  const result = search(q, { limit, kinds, includeTowns: !noTowns });

  ctx.emit(result, () => {
    if (result.items.length === 0) {
      return [
        `未找到与「${result.q}」匹配的行政区、乡镇或景点。`,
        '',
        '提示：',
        '  · 搜索会剥离空格，因此 tm search 杭 州 西 湖 等价于 tm search 杭州西湖',
        '  · 乡镇索引覆盖 41940 条，但名称不含"镇/乡/街道"以外的后缀差异时可加 --no-towns 提速',
      ].join('\n');
    }
    const lines: string[] = [];
    lines.push(`「${result.q}」命中 ${result.total} 条，显示前 ${result.items.length} 条：`);
    lines.push('');
    lines.push(
      table(
        ['类别', '名称', 'adcode/id', '上级', '坐标'],
        result.items.map((h) => [
          h.kind,
          h.name,
          h.adcode,
          h.parent || '-',
          fmtCoord(h.center),
        ]),
      ),
    );
    lines.push('', '提示：用返回的 adcode 调用 tm region children / tm attraction list --region 继续下钻。');
    return lines.join('\n');
  });
}

/** tm search warmup —— 预热索引并报告规模（供 Agent 评估首次查询延迟） */
export function searchWarmup(ctx: CommandContext): void {
  const t0 = Date.now();
  const sizes = warmupIndexes();
  const elapsed = Date.now() - t0;
  const data = { ...sizes, total: sizes.regions + sizes.towns + sizes.attractions, elapsedMs: elapsed };
  ctx.emit(data, () =>
    [
      '索引构建完成：',
      table(
        ['索引', '条目数'],
        [
          ['行政区（省/市/区县）', sizes.regions],
          ['乡镇', sizes.towns],
          ['景点', sizes.attractions],
          ['合计', data.total],
        ],
        ['left', 'right'],
      ),
      '',
      `耗时 ${elapsed} ms（索引常驻内存，后续查询不再重建）`,
    ].join('\n'),
  );
}
