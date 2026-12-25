#!/usr/bin/env node
/**
 * travel-map CLI —— Agent-Native 命令行接口。
 *
 * 依据 CLI-Anything (HKUDS) 的 HARNESS.md 方法论构建。
 * 设计文档见同目录 TRAVEL-MAP.md。
 *
 * 核心约束（HARNESS 硬性规则）：
 * - 所有命令支持 --json
 * - REPL 为默认行为（无子命令时进入）
 * - 报错响亮清晰，JSON 模式结构化到 stdout，便于 Agent 自我纠错
 * - 退出码：0 成功 / 1 运行失败 / 2 用法错误
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, CliUsageError } from './args.js';
import { emitError, fail, failUsage } from './output.js';
import { startRepl } from './commands/repl.js';
import { infoCapabilities, infoStats, infoStatus } from './commands/info.js';
import {
  regionAncestors,
  regionBoundary,
  regionChildren,
  regionNeighbors,
  regionProfile,
  regionProvinces,
  regionRoot,
  regionTowns,
  regionTownAreas,
  regionVillages,
} from './commands/region.js';
import { attractionList, attractionMarkers, attractionShow, attractionTypes } from './commands/attraction.js';
import { searchQuery, searchWarmup } from './commands/search.js';
import { routeDistance, routeItinerary, routeMatrix, routePlan } from './commands/route.js';
import { provinceBranches, provinceList, provinceShow } from './commands/province.js';
import { geoList, geoTerrain, geoWater } from './commands/geo.js';
import { clearIndexCache, warmupIndexes } from './glue/search-index.js';
import { getQuotaStats } from './backend.js';
import type { CommandContext, CommandSpec } from './types.js';

const VERSION = '1.0.0';

/**
 * 命令表。最长前缀匹配：'region' 匹配不到时尝试 'region children' 等。
 * 顺序无关 —— 分发器按路径长度降序尝试。
 */
const COMMANDS: CommandSpec[] = [
  // ---- info ----
  { path: ['info', 'status'], summary: '运行模式、数据规模、配额消耗', handler: infoStatus },
  { path: ['info', 'capabilities'], summary: '完整命令清单与语义说明', handler: infoCapabilities },
  { path: ['info', 'stats'], summary: '景点类型与标签分布', handler: infoStats },
  { path: ['info'], summary: '命令总览（等同 info capabilities）', handler: infoCapabilities, subcommands: ['status', 'capabilities', 'stats'] },

  // ---- region ----
  { path: ['region', 'root'], summary: '全国根节点', handler: regionRoot },
  { path: ['region', 'provinces'], summary: '34 个省级区划', handler: regionProvinces },
  { path: ['region', 'children'], summary: '子级行政区/乡镇点位', usage: 'tm region children <adcode>', handler: regionChildren },
  { path: ['region', 'boundary'], summary: '边界 GeoJSON', usage: 'tm region boundary <adcode>', flagOptions: ['json'], handler: regionBoundary },
  { path: ['region', 'towns'], summary: '某区县的乡镇点位', usage: 'tm region towns <districtAdcode>', handler: regionTowns },
  { path: ['region', 'profile'], summary: '乡镇信息档案', usage: 'tm region profile <adcode>', handler: regionProfile },
  { path: ['region', 'ancestors'], summary: '祖先链（深链恢复）', usage: 'tm region ancestors <adcode>', handler: regionAncestors },
  { path: ['region', 'villages'], summary: '某乡镇的村级点位', usage: 'tm region villages <townAdcode>', handler: regionVillages },
  { path: ['region', 'town-areas'], summary: '乡镇示意范围（Voronoi 分区，非真实边界）', usage: 'tm region town-areas <districtAdcode>', handler: regionTownAreas },
  { path: ['region', 'neighbors'], summary: '邻国数据', handler: regionNeighbors },

  // ---- attraction ----
  {
    path: ['attraction', 'list'],
    summary: '按区域/类型/标签筛选景点',
    usage: 'tm attraction list [--region adcode] [--types 5A,4A] [--tags nature,history] [--limit N] [--no-sample]',
    valueOptions: ['region', 'types', 'tags', 'limit'],
    flagOptions: ['no-sample', 'json'],
    handler: attractionList,
  },
  { path: ['attraction', 'show'], summary: '景点完整档案', usage: 'tm attraction show <id>', handler: attractionShow },
  { path: ['attraction', 'markers'], summary: '全部轻量标注', handler: attractionMarkers },
  { path: ['attraction', 'types'], summary: '类型与标签枚举', handler: attractionTypes },

  // ---- search ----
  {
    path: ['search', 'warmup'],
    summary: '预热搜索索引并报告规模',
    handler: searchWarmup,
  },
  {
    path: ['search'],
    summary: '全局搜索（省市区→乡镇→景点）',
    usage: 'tm search <关键词> [--limit N] [--kinds province,city,district,town,attraction] [--no-towns]',
    valueOptions: ['limit', 'kinds'],
    flagOptions: ['no-towns'],
    handler: searchQuery,
  },

  // ---- route ----
  {
    path: ['route', 'plan'],
    summary: '两点路线规划',
    usage: 'tm route plan <起lng,lat> <终lng,lat> [--mode driving|bicycling|railway] [--city1 adcode] [--city2 adcode]',
    valueOptions: ['mode', 'city1', 'city2'],
    handler: routePlan,
  },
  {
    path: ['route', 'distance'],
    summary: '两点间驾车距离与耗时',
    usage: 'tm route distance <点1lng,lat> <点2lng,lat>',
    handler: routeDistance,
  },
  {
    path: ['route', 'matrix'],
    summary: '多点两两距离矩阵',
    usage: 'tm route matrix <点1> <点2> [点3...]',
    handler: routeMatrix,
  },
  {
    path: ['route', 'itinerary'],
    summary: '多点行程规划（可重排顺序）',
    usage: 'tm route itinerary <点1lng,lat> <点2lng,lat> [点3...] [--mode M] [--optimize]',
    valueOptions: ['mode'],
    flagOptions: ['optimize'],
    handler: routeItinerary,
  },

  // ---- province ----
  { path: ['province', 'list'], summary: '列出各省及收录状态', handler: provinceList },
  { path: ['province', 'show'], summary: '省志全文', usage: 'tm province show <adcode>', handler: provinceShow },
  { path: ['province', 'branches'], summary: '省志七大分支摘要', usage: 'tm province branches <adcode>', handler: provinceBranches },

  // ---- geo ----
  { path: ['geo', 'list'], summary: '地理数据文件清单', handler: geoList },
  { path: ['geo', 'water'], summary: '河流与湖泊', flagOptions: ['full'], handler: geoWater },
  { path: ['geo', 'terrain'], summary: '地形与海域标注', handler: geoTerrain },

  // ---- session ----
  {
    path: ['session', 'stats'],
    summary: '索引缓存与配额状态',
    handler: (ctx) => {
      const q = getQuotaStats();
      const data = { quota: q, indexCache: 'search-index 模块级缓存（进程内）' };
      ctx.emit(data, () =>
        [
          '会话状态：',
          `  高德调用：${q.amapCalls}`,
          `  mock 命中：${q.mockCalls}`,
          `  限流等待：${q.throttleWaitMs} ms`,
          `  运行模式：${q.isMock ? 'mock' : 'live'}`,
        ].join('\n'),
      );
    },
  },
  {
    path: ['session', 'clear'],
    summary: '清空搜索索引缓存（释放内存）',
    handler: (ctx) => {
      clearIndexCache();
      ctx.emit({ cleared: true }, () => '✓ 搜索索引缓存已清空');
    },
  },
  {
    path: ['session', 'warmup'],
    summary: '预热搜索索引',
    handler: (ctx) => {
      const t0 = Date.now();
      const s = warmupIndexes();
      const ms = Date.now() - t0;
      ctx.emit({ ...s, elapsedMs: ms }, () => `✓ 索引已预热：行政区 ${s.regions} / 乡镇 ${s.towns} / 景点 ${s.attractions}（${ms} ms）`);
    },
  },
];

/** 顶层 help 文本 */
function topHelp(): string {
  const rows = COMMANDS.map((c) => [`tm ${c.path.join(' ')}`, c.summary] as [string, string]);
  return [
    `travel-map CLI v${VERSION} —— Agent-Native 命令行接口`,
    '',
    '用法：',
    '  tm <命令> [参数] [选项]',
    '  tm                     进入交互式会话（REPL）',
    '  tm help                显示本帮助',
    '  tm --version           显示版本',
    '',
    '全局选项：',
    '  --json                 以结构化 JSON 输出（所有命令均支持）',
    '',
    '命令清单：',
    rows.map(([c, d]) => `  ${c.padEnd(34)}  ${d}`).join('\n'),
    '',
    '提示：先运行 tm info capabilities 了解完整能力与筛选语义。',
  ].join('\n');
}

/**
 * 命令分发：最长前缀匹配。
 * @param argv 参数（已切分为 token）
 * @param ctx 输出上下文
 */
export async function dispatch(
  argv: string[],
  ctx: CommandContext,
  flags: { interactive?: boolean } = {},
): Promise<void> {
  // 找到最长的命令路径匹配
  let best: CommandSpec | null = null;
  let consumed = 0;
  for (const cmd of COMMANDS) {
    if (cmd.path.length > argv.length) continue;
    let match = true;
    for (let i = 0; i < cmd.path.length; i += 1) {
      if (argv[i] !== cmd.path[i]) {
        match = false;
        break;
      }
    }
    if (match && (!best || cmd.path.length > best.path.length)) {
      best = cmd;
      consumed = cmd.path.length;
    }
  }

  if (!best) {
    // 尝试给出最接近的建议
    const head = argv[0];
    const candidates = COMMANDS.filter((c) => c.path[0] === head).map((c) => c.path.join(' '));
    if (candidates.length > 0) {
      failUsage(
        ctx,
        `未知子命令: ${head}`,
        `tm ${head} 可用子命令：\n  ${candidates.join('\n  ')}`,
      );
    }
    failUsage(ctx, `未知命令: ${head ?? '(空)'}`, '运行 tm help 查看命令清单');
  }

  const spec = best as CommandSpec;
  const rest = argv.slice(consumed);
  const parsed = parseArgs(rest, { value: spec.valueOptions ?? [], flag: spec.flagOptions ?? [] });

  try {
    await spec.handler(ctx, parsed.positional, parsed.options);
  } catch (e) {
    if (e instanceof CliUsageError) {
      failUsage(ctx, e.message, e.usage ?? spec.usage);
    }
    fail(ctx, e);
  }
}

/** 主入口 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);

  // 全局开关
  if (argv.includes('--version') || argv.includes('-v')) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  const ctx: CommandContext = {
    json: argv.includes('--json'),
    emit(data: unknown, renderHuman: (d: never) => string): void {
      if (ctx.json) {
        process.stdout.write(JSON.stringify(data, null, 2) + '\n');
      } else {
        const t = renderHuman(data as never);
        if (t) process.stdout.write(t.endsWith('\n') ? t : t + '\n');
      }
    },
    exit(code = 0): never {
      process.exit(code);
    },
  };

  const positionalOnly = argv.filter((a) => !a.startsWith('-'));

  // 无参数或仅 --json → REPL（HARNESS：REPL 为默认行为）
  if (positionalOnly.length === 0) {
    await startRepl(ctx.json);
    return;
  }

  // help
  if (positionalOnly[0] === 'help' || positionalOnly[0] === '--help' || positionalOnly[0] === '-h') {
    if (ctx.json) {
      process.stdout.write(
        JSON.stringify(
          {
            version: VERSION,
            commands: COMMANDS.map((c) => ({ path: c.path.join(' '), summary: c.summary, usage: c.usage ?? null })),
          },
          null,
          2,
        ) + '\n',
      );
    } else {
      process.stdout.write(topHelp() + '\n');
    }
    return;
  }

  // repl 显式子命令
  if (positionalOnly[0] === 'repl') {
    await startRepl(ctx.json);
    return;
  }

  await dispatch(argv, ctx);
}

// 仅在被直接执行时运行（便于测试 import 这套命令表）。
// 源文件（cli/index.ts，经 tsx 运行）与编译产物（dist/cli/index.js）深度不同，
// 故 argv[1] 路径两种都要匹配。
const invokedPath = process.argv[1];
const isDirectRun =
  invokedPath !== undefined &&
  (/cli[/\\]index\.(ts|js)$/.test(invokedPath) ||
    fileURLToPath(import.meta.url) === resolve(invokedPath));

if (isDirectRun) {
  main().catch((e) => {
    process.stderr.write(`\u2717 \u672a\u6355\u83b7\u5f02\u5e38: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  });
}

export { COMMANDS, VERSION, topHelp, main };
