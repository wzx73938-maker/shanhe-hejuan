/**
 * info 命令组 —— Agent 的首要入口。
 *
 * HARNESS.md 规则「Provide introspection：info/list/status 命令对 Agent 理解
 * 当前状态至关重要」。Agent 在动手前应先跑 `tm info capabilities` 了解能做什么，
 * 再跑 `tm info stats` 了解数据规模，最后才执行具体查询。
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, isMockMode } from '../../config.js';
import { PROVINCE_INFO } from '../../lib/provinceInfo.js';
import { getQuotaStats } from '../backend.js';
import { attractionStats } from '../glue/attraction-filter.js';
import { table, keyValues } from '../output.js';
import type { CommandContext } from '../types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..', '..', '..');

/** 统计某目录下的文件数与总字节 */
function dirStats(rel: string): { files: number; bytes: number } {
  const abs = join(PROJECT_ROOT, 'data', rel);
  if (!existsSync(abs)) return { files: 0, bytes: 0 };
  let files = 0;
  let bytes = 0;
  for (const f of readdirSync(abs)) {
    const p = join(abs, f);
    try {
      const st = statSync(p);
      if (st.isFile()) {
        files += 1;
        bytes += st.size;
      }
    } catch {
      // 忽略不可读条目
    }
  }
  return { files, bytes };
}

function fileSize(rel: string): number {
  const abs = join(PROJECT_ROOT, 'data', rel);
  try {
    return existsSync(abs) ? statSync(abs).size : 0;
  } catch {
    return 0;
  }
}

/** 人类可读字节数 */
function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** tm info status —— 运行环境与配额状态 */
export function infoStatus(ctx: CommandContext): void {
  const q = getQuotaStats();
  const envExists = existsSync(join(PROJECT_ROOT, '.env'));
  const st = attractionStats();
  const children = dirStats('regions/children');
  const boundaries = dirStats('regions/boundaries');
  const towns = dirStats('regions/towns');

  const data = {
    projectRoot: PROJECT_ROOT,
    node: process.version,
    mode: isMockMode() ? 'mock' : 'live',
    envFilePresent: envExists,
    port: config.port,
    data: {
      provinces: 34,
      cityAndDistrictFiles: children.files,
      boundaryFiles: boundaries.files,
      townFiles: towns.files,
      attractions: st.total,
      attractionsWithDetail: st.withDetail,
      provinceInfoEntries: Object.keys(PROVINCE_INFO).length,
    },
    dataBytes: {
      attractions: fileSize('attractions/attractions.json'),
      townProfiles: fileSize('regions/town-profiles.json'),
      boundaries: boundaries.bytes,
      towns: towns.bytes,
    },
    quota: {
      amapCalls: q.amapCalls,
      mockCalls: q.mockCalls,
      throttleWaitMs: q.throttleWaitMs,
    },
  };

  ctx.emit(data, () => {
    const lines = [
      keyValues([
        ['项目根目录', data.projectRoot],
        ['Node 版本', data.node],
        ['运行模式', data.mode === 'mock' ? 'mock（离线近似，无高德 Key）' : 'live（真实高德 API）'],
        ['.env 文件', data.envFilePresent ? '存在' : '不存在（故为 mock 模式）'],
        ['服务端口', data.port],
      ]),
      '',
      '数据规模：',
      keyValues([
        ['省级区划', data.data.provinces],
        ['市/区县文件', data.data.cityAndDistrictFiles],
        ['边界文件', data.data.boundaryFiles],
        ['乡镇文件', data.data.townFiles],
        ['乡镇档案条目', '41940'],
        ['景点总数', data.data.attractions],
        ['含详实内容', data.data.attractionsWithDetail],
        ['省志条目', data.data.provinceInfoEntries],
      ]),
      '',
      '数据体积：',
      keyValues([
        ['attractions.json', fmtBytes(data.dataBytes.attractions)],
        ['town-profiles.json', fmtBytes(data.dataBytes.townProfiles)],
        ['boundaries/', fmtBytes(data.dataBytes.boundaries)],
        ['towns/', fmtBytes(data.dataBytes.towns)],
      ]),
      '',
      '本次进程配额消耗：',
      keyValues([
        ['高德 API 调用', data.quota.amapCalls],
        ['mock 命中', data.quota.mockCalls],
        ['限流等待', `${data.quota.throttleWaitMs} ms`],
      ]),
    ];
    if (data.mode === 'mock') {
      lines.push(
        '',
        '⚠ 当前为 mock 模式：所有路线与测距结果为球面近似值，非真实路网。',
        '  如需真实数据，请在项目根目录创建 .env 并设置 AMAP_WEB_KEY。',
      );
    }
    return lines.join('\n');
  });
}

/** tm info capabilities —— 完整命令清单与语义说明 */
export function infoCapabilities(ctx: CommandContext): void {
  const data = {
    command: 'tm',
    version: '1.0.0',
    description: 'travel-map 的 Agent-Native 命令行接口',
    conventions: {
      jsonOutput: '所有命令均支持 --json，输出结构化 JSON 到 stdout',
      errors: 'JSON 模式下错误输出 { error, message } 到 stdout 并以非零码退出',
      exitCodes: { 0: '成功', 1: '运行失败', 2: '用法错误' },
      coordinates: '坐标为 [经度,纬度]（GCJ-02 火星坐标系），与前端一致',
      adcode: '行政区划代码 2-12 位纯数字：省2位 市4位 区县6位 乡镇8位 村10位',
    },
    commandGroups: [
      {
        group: 'info',
        description: '运行环境与能力内省（Agent 应先跑这里）',
        commands: [
          { cmd: 'tm info status', desc: '运行模式、数据规模、配额消耗' },
          { cmd: 'tm info capabilities', desc: '本清单' },
          { cmd: 'tm info stats', desc: '景点类型与标签分布' },
        ],
      },
      {
        group: 'region',
        description: '行政区划下钻（省→市→区县→乡镇→村）',
        commands: [
          { cmd: 'tm region root', desc: '全国根节点' },
          { cmd: 'tm region provinces', desc: '34 个省级区划' },
          { cmd: 'tm region children <adcode>', desc: '子级（区县以下返回乡镇点位）' },
          { cmd: 'tm region boundary <adcode>', desc: '边界 GeoJSON' },
          { cmd: 'tm region towns <adcode>', desc: '某区县的乡镇点位' },
          { cmd: 'tm region profile <adcode>', desc: '乡镇信息档案（含附近景点、方位、距离）' },
          { cmd: 'tm region ancestors <adcode>', desc: '祖先链，用于深链恢复' },
          { cmd: 'tm region villages <townAdcode>', desc: '某乡镇的村级点位' },
          { cmd: 'tm region neighbors', desc: '邻国数据' },
        ],
      },
      {
        group: 'attraction',
        description: '景点查询',
        commands: [
          { cmd: 'tm attraction list', desc: '按区域/类型/标签筛选，参数 --region --types --tags --limit --no-sample' },
          { cmd: 'tm attraction show <id>', desc: '景点完整档案（含历史背景/核心看点/游玩建议）' },
          { cmd: 'tm attraction markers', desc: '全部轻量标注' },
          { cmd: 'tm attraction types', desc: '类型与标签枚举' },
        ],
      },
      {
        group: 'search',
        description: '全局搜索（省市区→乡镇→景点）',
        commands: [
          { cmd: 'tm search <关键词>', desc: '搜索，参数 --limit --kinds --no-towns' },
        ],
      },
      {
        group: 'route',
        description: '路线与测距（消耗高德配额，限流 2 req/s）',
        commands: [
          { cmd: 'tm route plan <o> <d>', desc: '规划路线，参数 --mode driving|bicycling|railway --city1 --city2' },
          { cmd: 'tm route distance <o> <d>', desc: '两点间驾车距离与耗时' },
          { cmd: 'tm route itinerary <点1> <点2> ...', desc: '多点路线规划与排序建议' },
        ],
      },
      {
        group: 'province',
        description: '省志（overview 与七大分支）',
        commands: [
          { cmd: 'tm province show <adcode>', desc: '省志全文' },
          { cmd: 'tm province branches <adcode>', desc: '仅七大分支摘要' },
        ],
      },
      {
        group: 'geo',
        description: '地理要素（世界视角）',
        commands: [
          { cmd: 'tm geo water', desc: '河流与湖泊' },
          { cmd: 'tm geo terrain', desc: '地形与海洋' },
        ],
      },
      {
        group: 'session',
        description: '会话（无状态工具，此处仅管理 REPL 历史）',
        commands: [
          { cmd: 'tm session history', desc: 'REPL 命令历史' },
          { cmd: 'tm session clear', desc: '清空历史与索引缓存' },
        ],
      },
    ],
    importantNotes: [
      '景点筛选语义：--types 为「任一匹配」(OR)，--tags 为「全部匹配」(AND)，二者不对称。',
      '全国视图（--region 100000 或不传）且无类型/标签筛选时，每省只取前 4 个（避免地图 marker 密布）。加 --no-sample 取完整列表。',
      '区域筛选按 regionPath 归属链匹配，因此传区县 adcode 会自动包含其下所有乡镇景点。',
      'railway 模式建议显式传 --city1/--city2（城市 adcode）；缺省时退化为经度四舍五入近似。',
      '所有命令均遵守 2 req/s 限流（对齐服务端 amapRateLimit），批量调用时请预留等待时间。',
    ],
  };

  ctx.emit(data, () => {
    const lines: string[] = [
      `${data.command} v${data.version} —— ${data.description}`,
      '',
      '通用约定：',
      keyValues([
        ['JSON 输出', data.conventions.jsonOutput],
        ['错误格式', data.conventions.errors],
        ['退出码', '0 成功 / 1 运行失败 / 2 用法错误'],
        ['坐标系', data.conventions.coordinates],
        ['adcode 层级', data.conventions.adcode],
      ]),
    ];
    for (const g of data.commandGroups) {
      lines.push('', `${g.group} —— ${g.description}`);
      const w = Math.max(...g.commands.map((c) => c.cmd.length));
      for (const c of g.commands) {
        lines.push(`  ${c.cmd.padEnd(w)}  ${c.desc}`);
      }
    }
    lines.push('', '⚠ 重要提示：');
    for (const n of data.importantNotes) lines.push(`  · ${n}`);
    return lines.join('\n');
  });
}

/** tm info stats —— 景点类型与标签分布 */
export function infoStats(ctx: CommandContext): void {
  const st = attractionStats();
  const data = { total: st.total, withDetail: st.withDetail, byType: st.byType, byTag: st.byTag };

  ctx.emit(data, () => {
    const typeRows = Object.entries(st.byType)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => [k, v, `${((v / st.total) * 100).toFixed(1)}%`]);
    const tagRows = Object.entries(st.byTag)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => [k, v, `${((v / st.total) * 100).toFixed(1)}%`]);
    return [
      `景点总数：${st.total}（含详实内容 ${st.withDetail}）`,
      '',
      '按类型：',
      table(['类型', '数量', '占比'], typeRows, ['left', 'right', 'right']),
      '',
      '按标签：',
      table(['标签', '数量', '占比'], tagRows, ['left', 'right', 'right']),
    ].join('\n');
  });
}
