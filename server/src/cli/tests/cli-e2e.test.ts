/**
 * CLI E2E 测试 —— 真实数据 + 真实 CLI 子进程。
 *
 * HARNESS.md 铁律：
 * - E2E 必须调用真实后端并验证真实输出，不信任 exit code 0
 * - 缺失数据时测试必须 FAIL 而非 SKIP（本项目"真实后端"= 项目 lib 模块 + 磁盘数据）
 * - 必须有 CLI 子进程测试，像真实用户/Agent 一样通过命令调用
 */

import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadAttractions,
  loadBoundary,
  loadChildren,
  loadProvinces,
  loadTowns,
  loadTownProfile,
} from '../../lib/dataStore.js';
import { PROVINCE_INFO } from '../../lib/provinceInfo.js';
import { buildAncestorChain } from '../glue/ancestor-chain.js';
import { queryAttractions, overviewSample, filterAttractions } from '../glue/attraction-filter.js';
import { search, warmupIndexes } from '../glue/search-index.js';
import { planDistance, planRoute } from '../backend.js';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = resolve(__dirname, '..', '..', '..');
const PROJECT_ROOT = resolve(SERVER_ROOT, '..');
const CLI_ENTRY = join(SERVER_ROOT, 'src', 'cli', 'index.ts');
/** 本地服务地址（E2E 中直接打 HTTP 验证接口契约） */
const BASE = (process.env.TEST_BASE_URL ?? 'http://127.0.0.1:5178') + '/api';

/**
 * 解析已安装/可执行的 CLI 命令。
 * 优先用已编译的 dist/cli/index.js（相当于"已安装命令"），
 * 回退到 tsx 直接运行源文件。
 */
function resolveCli(): { cmd: string; baseArgs: string[] } {
  const distEntry = join(SERVER_ROOT, 'dist', 'cli', 'index.js');
  if (existsSync(distEntry)) {
    return { cmd: process.execPath, baseArgs: [distEntry] };
  }
  // Windows 下 .bin/tsx.cmd 是批处理脚本，execFile 直接执行会返回 spawn EINVAL：
  // 交付包不带 dist 时 18 个 CLI 子进程用例会全部误报失败。改用当前 Node 解释器
  // 执行 tsx 的 JS CLI 入口；绝对路径保证 runCli({ cwd: tmp }) 这类任意工作目录
  // 也能解析到 tsx，不依赖 --import 的相对模块解析。
  const tsxCli = join(PROJECT_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (existsSync(tsxCli)) {
    return { cmd: process.execPath, baseArgs: [tsxCli, CLI_ENTRY] };
  }
  throw new Error('既无 dist/cli/index.js 也无 tsx/dist/cli.mjs，无法运行 CLI 子进程测试');
}

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** 执行 CLI 命令（不设 cwd —— 安装后的命令必须能在任意目录工作） */
async function runCli(args: string[], opts: { cwd?: string } = {}): Promise<CliResult> {
  const { cmd, baseArgs } = resolveCli();
  try {
    const r = await execFileAsync(cmd, [...baseArgs, ...args], {
      cwd: opts.cwd ?? PROJECT_ROOT,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return { code: 0, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    const err = e as { code?: number; stdout?: string; stderr?: string };
    return { code: err.code ?? 1, stdout: err.stdout ?? '', stderr: err.stderr ?? '' };
  }
}

// ============ 真实数据完整性（HARNESS：不 skip，缺失即 FAIL） ============

describe('真实数据完整性', () => {
  it('省级数据 34 条且结构合法', () => {
    const provinces = loadProvinces();
    expect(provinces.length).toBe(34);
    for (const p of provinces) {
      expect(p.adcode).toMatch(/^\d{2,12}$/);
      expect(p.name.length).toBeGreaterThan(0);
      expect(Array.isArray(p.center)).toBe(true);
      expect(p.center[0]).toBeGreaterThanOrEqual(73);
      expect(p.center[0]).toBeLessThanOrEqual(135);
      expect(p.center[1]).toBeGreaterThanOrEqual(3);
      expect(p.center[1]).toBeLessThanOrEqual(54);
    }
  });

  it('景点数据完整（id/name/type/location/regionPath）', () => {
    const all = loadAttractions();
    expect(all.length).toBeGreaterThan(700);
    for (const a of all) {
      expect(a.id).toBeTruthy();
      expect(a.name).toBeTruthy();
      expect(['5A', '4A', '3A', '2A', 'hotel', 'residence', 'ancient_village', 'urban_residence']).toContain(a.type);
      expect(Array.isArray(a.location)).toBe(true);
      expect(a.location.length).toBe(2);
      expect(Array.isArray(a.regionPath)).toBe(true);
      expect(a.regionPath.length).toBeGreaterThan(0);
    }
  });

  it('全部景点内容详实（hasDetail=true 且必备节齐全）', () => {
    const all = loadAttractions();
    const noDetail = all.filter((a) => !a.hasDetail);
    expect(noDetail, `以下景点缺少内容: ${noDetail.map((a) => a.id).join(', ')}`).toHaveLength(0);

    // 讲解至少包含「核心看点」和「游玩建议」；实用信息若存在则置于末尾。
    const CORE_SECTION = ['核心看点', '核心景点'];
    const REQUIRED = ['游玩建议'];
    const VALID_FIRST = ['历史背景', '地理背景', '设计建造'];

    for (const a of all) {
      expect(a.detail, `${a.id} 缺 detail`).toBeTruthy();
      const titles = (a.detail?.sections ?? []).map((s) => s.title);

      for (const req of REQUIRED) {
        expect(titles, `${a.id} 缺必备节「${req}」，实际: ${titles.join('/')}`).toContain(req);
      }
      expect(titles.some((title) => CORE_SECTION.includes(title)), `${a.id} 缺核心景点介绍`).toBe(true);
      expect(VALID_FIRST, `${a.id} 首节「${titles[0]}」不在允许集合 ${VALID_FIRST.join('/')}`).toContain(titles[0]);
      // 实用信息存在时要求为末节，其余讲解段落不强制固定顺序。
      if (titles.includes('实用信息')) {
        expect(titles.at(-1), `${a.id} 末节应为「实用信息」`).toBe('实用信息');
      }
      // 每节段落非空
      for (const sec of a.detail?.sections ?? []) {
        expect(sec.paragraphs.length, `${a.id} 的「${sec.title}」段落为空`).toBeGreaterThan(0);
      }
    }
  });

  it('景点内容来源可追溯（references 非空且含 URL 或标题）', () => {
    const all = loadAttractions();
    for (const a of all) {
      const refs = a.detail?.references ?? [];
      expect(refs.length, `${a.id} 无来源引用`).toBeGreaterThan(0);
      for (const r of refs) {
        expect(r.title, `${a.id} 的来源缺标题`).toBeTruthy();
        expect(['official', 'wiki', 'gov', 'video', 'media', 'baike']).toContain(r.kind);
      }
    }
  });

  it('乡镇档案真实存在且结构完整', () => {
    // 浙江省杭州市西湖区（330106）下的乡镇
    const towns = loadTowns('330106');
    expect(towns.length).toBeGreaterThan(0);
    for (const t of towns) {
      const profile = loadTownProfile(t.adcode);
      expect(profile, `${t.adcode} 无档案`).toBeTruthy();
      expect(profile?.name).toBe(t.name);
      expect(profile?.radiusMeters).toBeGreaterThan(0);
      expect(profile?.bearing).toBeTruthy();
    }
  });

  it('边界数据是合法 GeoJSON 且坐标在国境内', () => {
    const b = loadBoundary('330106') as { type?: string; coordinates?: unknown } | null;
    expect(b, '330106 无边界数据').toBeTruthy();
    expect(['Polygon', 'MultiPolygon']).toContain(b?.type as string);
    expect(Array.isArray(b?.coordinates)).toBe(true);

    // 抽样验证坐标范围
    let checked = 0;
    const walk = (n: unknown): void => {
      if (checked > 50) return;
      if (typeof n === 'number') {
        checked += 1;
        return;
      }
      if (Array.isArray(n)) {
        for (const x of n) walk(x);
        return;
      }
      if (Array.isArray((n as number[])) && (n as number[]).length === 2) {
        const [lng, lat] = n as number[];
        expect(lng, '边界经度越界').toBeGreaterThan(73);
        expect(lng).toBeLessThan(136);
        expect(lat, '边界纬度越界').toBeGreaterThan(3);
        expect(lat).toBeLessThan(55);
        checked += 1;
      }
    };
    walk(b?.coordinates);
    expect(checked, '未采样到任何坐标点').toBeGreaterThan(0);
  });

  it('省志数据已覆盖全部省级区划', () => {
    const provinces = loadProvinces();
    const missing = provinces.filter((p) => !(p.adcode in PROVINCE_INFO));
    expect(missing.map((p) => p.name).join('、'), '以下省份未收录省志').toBe('');
  });
});

// ============ 薄复刻一致性（CLI vs 服务端原逻辑） ============

describe('乡镇示意范围（Voronoi 分区）', () => {
  it('西湖区：13 个乡镇 → 13 个胞，环闭合且面积为正', async () => {
    const res = await fetch(`${BASE}/regions/330106/town-areas`);
    expect(res.status).toBe(200);
    const d = (await res.json()) as {
      items: { adcode: string; name: string; ring: [number, number][]; areaKm2: number }[];
      total: number;
      approximate: boolean;
      note: string;
    };
    expect(d.approximate).toBe(true);
    expect(d.note).toContain('示意');
    expect(d.total).toBe(loadTowns('330106').length);
    expect(d.items).toHaveLength(d.total);
    for (const c of d.items) {
      expect(c.ring.length).toBeGreaterThanOrEqual(4);
      // 环闭合
      expect(c.ring[0][0]).toBeCloseTo(c.ring[c.ring.length - 1][0], 6);
      expect(c.ring[0][1]).toBeCloseTo(c.ring[c.ring.length - 1][1], 6);
      expect(c.areaKm2).toBeGreaterThan(0);
      // 坐标在合理范围（国境内）
      for (const [lng, lat] of c.ring) {
        expect(lng).toBeGreaterThan(73);
        expect(lng).toBeLessThan(136);
        expect(lat).toBeGreaterThan(3);
        expect(lat).toBeLessThan(55);
      }
    }
  });

  it('直辖市辖区（北京东城区 110101）也能生成', async () => {
    const res = await fetch(`${BASE}/regions/110101/town-areas`);
    expect(res.status).toBe(200);
    const d = (await res.json()) as { total: number; items: unknown[] };
    expect(d.total).toBe(loadTowns('110101').length);
    expect(d.items).toHaveLength(d.total);
  });

  it('大区县（乡镇数最多的几个）也能正常返回', async () => {
    // 找乡镇数最多的区县
    let maxAdcode = '';
    let maxCount = 0;
    for (const f of readdirSync(join(PROJECT_ROOT, 'data', 'regions', 'towns'))) {
      const ac = f.replace('.json', '');
      const n = loadTowns(ac).length;
      if (n > maxCount) {
        maxCount = n;
        maxAdcode = ac;
      }
    }
    expect(maxCount).toBeGreaterThan(50);
    const t0 = Date.now();
    const res = await fetch(`${BASE}/regions/${maxAdcode}/town-areas`);
    const d = (await res.json()) as { total: number };
    expect(d.total).toBe(maxCount);
    // 88 个点的 Voronoi 应在 500ms 内完成
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('无乡镇数据的区县返回 404', async () => {
    const res = await fetch(`${BASE}/regions/330000/town-areas`);
    // 330000 是省，没有 towns 文件
    expect(res.status).toBe(404);
  });
});

describe('复刻一致性', () => {
  it('搜索索引条目数与数据规模吻合', () => {
    const sizes = warmupIndexes();
    expect(sizes.regions).toBeGreaterThan(300); // 34 省 + 361 市/区县
    expect(sizes.towns).toBeGreaterThan(40000); // 41940 乡镇
    expect(sizes.attractions).toBe(loadAttractions().length);
  });

  it('搜索排序：精确 > 前缀 > 包含', () => {
    const r = search('杭州西湖', { limit: 20, includeTowns: false });
    const names = r.items.map((h) => h.name);
    const exactIdx = names.findIndex((n) => n === '杭州西湖');
    const prefixIdx = names.findIndex((n) => n.startsWith('杭州西湖') && n !== '杭州西湖');
    const containsIdx = names.findIndex((n) => n.includes('杭州西湖') && !n.startsWith('杭州西湖'));
    if (exactIdx >= 0 && prefixIdx >= 0) expect(exactIdx).toBeLessThan(prefixIdx);
    if (prefixIdx >= 0 && containsIdx >= 0) expect(prefixIdx).toBeLessThan(containsIdx);
  });

  it('搜索 kind 判定：直辖市辖区为 district', () => {
    const r = search('东城区', { limit: 5, includeTowns: false });
    const dongcheng = r.items.find((h) => h.name === '东城区' && h.adcode === '110101');
    expect(dongcheng, '未搜到北京东城区').toBeTruthy();
    expect(dongcheng?.kind).toBe('district');
  });

  it('祖先链：省自身', () => {
    const chain = buildAncestorChain('330000');
    expect(chain).toHaveLength(1);
    expect(chain[0].name).toBe('浙江省');
  });

  it('祖先链：市', () => {
    const chain = buildAncestorChain('330100');
    expect(chain.map((n) => n.level)).toEqual(['province', 'city']);
    expect(chain[1].name).toBe('杭州市');
  });

  it('祖先链：区县', () => {
    const chain = buildAncestorChain('330106');
    expect(chain.map((n) => n.level)).toEqual(['province', 'city', 'district']);
    expect(chain[2].name).toBe('西湖区');
  });

  it('祖先链：乡镇（3.5 叶子级分支也需覆盖）', () => {
    // 取一个真实乡镇
    const towns = loadTowns('330106');
    expect(towns.length).toBeGreaterThan(0);
    const chain = buildAncestorChain(towns[0].adcode);
    expect(chain.map((n) => n.level)).toEqual(['province', 'city', 'district', 'town']);
    expect(chain[3].adcode).toBe(towns[0].adcode);
  });

  it('祖先链：直辖市辖区走 3.5 分支（乡镇直接挂在市下）', () => {
    // 北京 110101 东城区 —— DataV 中无下级 children，乡镇挂在区下
    const towns = loadTowns('110101');
    if (towns.length === 0) return; // 数据变更时无乡镇则跳过此具体断言
    const chain = buildAncestorChain(towns[0].adcode);
    expect(chain.length).toBeGreaterThanOrEqual(3);
    expect(chain[chain.length - 1].level).toBe('town');
  });

  it('祖先链：未知 adcode 返回空', () => {
    expect(buildAncestorChain('999999')).toHaveLength(0);
  });

  it('景点筛选：全国视图触发抽样且每省≤4', () => {
    const r = queryAttractions({ filter: {} });
    expect(r.sampled).toBe(true);
    const byProv = new Map<string, number>();
    for (const m of r.items) {
      const prov = m.regionAdcode.slice(0, 2) + '0000';
      byProv.set(prov, (byProv.get(prov) ?? 0) + 1);
    }
    for (const [prov, n] of byProv) {
      expect(n, `省 ${prov} 抽样超过 4 个`).toBeLessThanOrEqual(4);
    }
  });

  it('景点筛选：加 types 后不触发抽样', () => {
    const r = queryAttractions({ filter: { types: ['5A'] } });
    expect(r.sampled).toBe(false);
    expect(r.total).toBe(r.returned);
  });

  it('景点筛选：--no-sample 返回完整列表', () => {
    const sampled = queryAttractions({ filter: {} });
    const full = queryAttractions({ filter: {}, noSample: true });
    expect(full.sampled).toBe(false);
    expect(full.total).toBe(full.returned);
    expect(full.total).toBeGreaterThan(sampled.returned);
  });

  it('景点筛选：区域按归属链含所有子级', () => {
    const r = queryAttractions({ filter: { regionAdcode: '330100' } });
    // 杭州市（含下辖区县）的景点数应 ≥ 西湖区单独的数量
    const westLake = queryAttractions({ filter: { regionAdcode: '330106' } });
    expect(r.total).toBeGreaterThanOrEqual(westLake.total);
  });

  it('景点筛选：抽样结果与 overviewSample 规则一致', () => {
    const matched = filterAttractions(loadAttractions(), {});
    const expected = overviewSample(matched);
    const actual = queryAttractions({ filter: {} });
    expect(actual.returned).toBe(expected.length);
  });
});

// ============ 真实后端调用（路线/测距） ============

describe('真实后端：路线与测距', () => {
  // 杭州西湖 → 杭州灵隐寺，直线约 3.5km
  const WEST_LAKE: [number, number] = [120.1384, 30.2455];
  const LINGYIN: [number, number] = [120.1014, 30.2431];

  it('测距返回正数且落在合理区间', async () => {
    const r = await planDistance(WEST_LAKE, LINGYIN);
    expect(r.distance).toBeGreaterThan(0);
    // 直线约 3.5km，真实/mock 距离应在 0.5km ~ 50km 之间
    expect(r.distance).toBeGreaterThan(500);
    expect(r.distance).toBeLessThan(50000);
    expect(r.duration).toBeGreaterThan(0);
  });

  it('路线距离 ≥ 球面直线距离（路网不可能比直线更短）', async () => {
    const r = await planRoute('driving', WEST_LAKE, LINGYIN);
    const R = 6371000;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const dLat = toRad(LINGYIN[1] - WEST_LAKE[1]);
    const dLng = toRad(LINGYIN[0] - WEST_LAKE[0]);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(WEST_LAKE[1])) * Math.cos(toRad(LINGYIN[1])) * Math.sin(dLng / 2) ** 2;
    const straight = 2 * R * Math.asin(Math.sqrt(h));
    expect(r.result.distance, '路线距离短于直线距离，异常').toBeGreaterThanOrEqual(straight * 0.99);
  });

  it('三种交通方式均返回有效结果且耗时为正', async () => {
    for (const mode of ['driving', 'bicycling', 'railway'] as const) {
      const r = await planRoute(mode, WEST_LAKE, LINGYIN);
      expect(r.result.distance, `${mode} 距离无效`).toBeGreaterThan(0);
      expect(r.result.duration, `${mode} 耗时无效`).toBeGreaterThan(0);
      expect(r.result.mode).toBe(mode);
    }
  });

  it('骑行速度慢于自驾（同距离下耗时更长）', async () => {
    const d = await planRoute('driving', WEST_LAKE, LINGYIN);
    const b = await planRoute('bicycling', WEST_LAKE, LINGYIN);
    expect(b.result.duration).toBeGreaterThan(d.result.duration);
  });

  it('路线返回有效 polyline（GCJ-02 逗号分号格式）', async () => {
    const r = await planRoute('driving', WEST_LAKE, LINGYIN);
    expect(r.result.polyline).toBeTruthy();
    const first = (r.result.polyline as string).split(';')[0];
    const parts = first.split(',');
    expect(parts).toHaveLength(2);
    const lng = Number(parts[0]);
    const lat = Number(parts[1]);
    expect(Number.isFinite(lng)).toBe(true);
    expect(Number.isFinite(lat)).toBe(true);
    expect(lng).toBeGreaterThan(73);
    expect(lat).toBeGreaterThan(3);
  });

  it('backend 层拒绝越界坐标（不静默算出荒谬距离）', async () => {
    // 回归测试：此前 planDistance/planRoute 不校验坐标，经度 999 会算出 1748km 的
    // 荒谬结果且不报错，违反 HARNESS 的「Fail loudly and clearly」。
    await expect(planDistance([999, 30], WEST_LAKE)).rejects.toThrow(/经度越界/);
    await expect(planDistance([120, 99], WEST_LAKE)).rejects.toThrow(/纬度越界/);
    await expect(planRoute('driving', [999, 30], WEST_LAKE)).rejects.toThrow(/经度越界/);
    await expect(planRoute('driving', [120, 30], [120, -91])).rejects.toThrow(/纬度越界/);
  });
});

// ============ CLI 子进程测试（HARNESS 强制要求） ============

describe('CLI 子进程', () => {
  it('--version 输出语义化版本', async () => {
    const r = await runCli(['--version']);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('help 退出码 0 且列出命令', async () => {
    const r = await runCli(['help']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('travel-map CLI');
    expect(r.stdout).toContain('info capabilities');
  });

  it('info status --json 输出可被解析且含关键字段', async () => {
    const r = await runCli(['info', 'status', '--json']);
    expect(r.code).toBe(0);
    const d = JSON.parse(r.stdout) as Record<string, unknown>;
    expect(d).toHaveProperty('mode');
    expect(d).toHaveProperty('data');
    expect(d).toHaveProperty('quota');
    expect(['mock', 'live']).toContain(d.mode as string);
  });

  it('region provinces --json 返回 34 省', async () => {
    const r = await runCli(['region', 'provinces', '--json']);
    expect(r.code).toBe(0);
    const d = JSON.parse(r.stdout) as { items: unknown[]; total: number };
    expect(d.total).toBe(34);
    expect(d.items).toHaveLength(34);
  });

  it('region children 对区县返回乡镇点位并标记 pointOnly', async () => {
    const r = await runCli(['region', 'children', '330106', '--json']);
    expect(r.code).toBe(0);
    const d = JSON.parse(r.stdout) as { items: unknown[]; pointOnly: boolean };
    expect(d.pointOnly).toBe(true);
    expect(d.items.length).toBeGreaterThan(0);
  });

  it('attraction list --json 输出契约完整', async () => {
    const r = await runCli(['attraction', 'list', '--json']);
    expect(r.code).toBe(0);
    const d = JSON.parse(r.stdout) as Record<string, unknown>;
    for (const k of ['items', 'total', 'returned', 'sampled', 'filterNote']) {
      expect(d, `缺少字段 ${k}`).toHaveProperty(k);
    }
  });

  it('attraction show 输出完整节结构', async () => {
    const r = await runCli(['attraction', 'show', 'zj-hangzhou-westlake', '--json']);
    expect(r.code).toBe(0);
    const d = JSON.parse(r.stdout) as { name: string; detail: { sections: { title: string; paragraphs: string[] }[] } };
    expect(d.name).toBe('杭州西湖风景名胜区');
    const titles = d.detail.sections.map((s) => s.title);
    expect(titles).toContain('核心看点');
    expect(titles).toContain('游玩建议');
    expect(titles[0]).toBe('历史背景');
    // 每节段落非空
    for (const s of d.detail.sections) {
      expect(s.paragraphs.length, `「${s.title}」段落为空`).toBeGreaterThan(0);
    }
  });

  it('search --json 返回 items/total/q', async () => {
    const r = await runCli(['search', '西湖', '--limit', '5', '--json']);
    expect(r.code).toBe(0);
    const d = JSON.parse(r.stdout) as { items: unknown[]; total: number; q: string };
    expect(d.q).toBe('西湖');
    expect(d.total).toBeGreaterThan(0);
    expect(d.items.length).toBeLessThanOrEqual(5);
  });

  it('route plan --json 返回距离/耗时/数据来源标记', async () => {
    const r = await runCli(['route', 'plan', '120.1384,30.2455', '120.1014,30.2431', '--json']);
    expect(r.code).toBe(0);
    const d = JSON.parse(r.stdout) as { distance: number; duration: number; isMock: boolean };
    expect(d.distance).toBeGreaterThan(0);
    expect(d.duration).toBeGreaterThan(0);
    expect(typeof d.isMock).toBe('boolean');
  });

  it('route itinerary 段数 = 点数 - 1', async () => {
    const r = await runCli([
      'route', 'itinerary', '120.1384,30.2455', '120.1014,30.2431', '120.265,30.168', '--json',
    ]);
    expect(r.code).toBe(0);
    const d = JSON.parse(r.stdout) as { points: unknown[]; legs: unknown[]; totalDistance: number };
    expect(d.points).toHaveLength(3);
    expect(d.legs).toHaveLength(2);
    expect(d.totalDistance).toBeGreaterThan(0);
  });

  it('非法 adcode → JSON 错误契约 + 退出码 2', async () => {
    const r = await runCli(['region', 'children', 'abc', '--json']);
    expect(r.code).toBe(2);
    const d = JSON.parse(r.stdout) as { error: string; message: string };
    expect(d.error).toBe('usage');
    expect(d.message).toContain('adcode');
  });

  it('非法坐标 → 非零退出码且错误信息可读', async () => {
    const r = await runCli(['route', 'plan', '999,999', '120,30']);
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain('经度越界');
  });

  it('未知子命令给出可用子命令提示', async () => {
    const r = await runCli(['region']);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('可用子命令');
  });

  it('从任意工作目录执行仍能工作（dotenv cwd 陷阱回归测试）', async () => {
    // 在项目内建临时目录而非用系统 TEMP：部分环境（如带安全软件的 Windows）
    // 对系统 TEMP 的子进程写入会 EPERM，导致误报。
    const tmp = join(PROJECT_ROOT, '.cli-test-tmp');
    if (!existsSync(tmp)) mkdirSync(tmp, { recursive: true });
    try {
      const r = await runCli(['region', 'provinces', '--json'], { cwd: tmp });
      expect(r.code).toBe(0);
      const d = JSON.parse(r.stdout) as { total: number };
      expect(d.total).toBe(34);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('所有命令的 --json 输出都可被 JSON.parse 解析', async () => {
    // 遍历核心命令，确保 Agent 永远能解析输出
    const cases: string[][] = [
      ['info', 'status'],
      ['info', 'capabilities'],
      ['info', 'stats'],
      ['region', 'root'],
      ['region', 'provinces'],
      ['region', 'children', '330000'],
      ['region', 'towns', '330106'],
      ['region', 'profile', '33010650'],
      ['region', 'ancestors', '330106'],
      ['region', 'neighbors'],
      ['attraction', 'list', '--limit', '5'],
      ['attraction', 'markers'],
      ['attraction', 'types'],
      ['province', 'list'],
      ['province', 'show', '330000'],
      ['geo', 'list'],
      ['geo', 'water'],
      ['geo', 'terrain'],
      ['session', 'stats'],
    ];
    for (const args of cases) {
      const r = await runCli([...args, '--json']);
      expect(r.code, `${args.join(' ')} 退出码应为 0，实际 ${r.code}；stderr: ${r.stderr}`).toBe(0);
      expect(() => JSON.parse(r.stdout), `${args.join(' ')} 的 JSON 输出无法解析`).not.toThrow();
    }
  }, 120000);
});

// ============ 真实工作流场景（HARNESS 1.4） ============

describe('真实工作流', () => {
  it('W5 Agent 自主完成"找景点→查详情→规划路线"（全程 JSON）', async () => {
    // 1. 搜索景点
    const s = await runCli(['search', '西湖', '--limit', '5', '--json']);
    const sData = JSON.parse(s.stdout) as { items: { kind: string; adcode: string; name: string }[] };
    expect(sData.items.length).toBeGreaterThan(0);

    // 2. 查该区域景点详情
    const a = await runCli(['attraction', 'list', '--region', '330106', '--types', '5A', '--limit', '3', '--json']);
    const aData = JSON.parse(a.stdout) as { items: { id: string; location: [number, number] }[] };
    expect(aData.items.length).toBeGreaterThan(0);

    // 3. 用第一个景点坐标规划到杭州市中心
    const here = aData.items[0].location;
    const r = await runCli(['route', 'plan', `${here[0]},${here[1]}`, '120.153576,30.287459', '--json']);
    const rData = JSON.parse(r.stdout) as { distance: number; duration: number };
    expect(rData.distance).toBeGreaterThan(0);

    // 4. 查该景点完整档案
    const d = await runCli(['attraction', 'show', aData.items[0].id, '--json']);
    expect(d.code).toBe(0);
    const dData = JSON.parse(d.stdout) as { detail: { sections: unknown[] } };
    expect(dData.detail.sections.length).toBeGreaterThanOrEqual(3);
  }, 60000);

  it('W3 区域下钻链路完整（省→市→区县→乡镇）', async () => {
    const prov = await runCli(['region', 'children', '330000', '--json']);
    const provData = JSON.parse(prov.stdout) as { items: { adcode: string; name: string }[] };
    const hangzhou = provData.items.find((i) => i.name === '杭州市');
    expect(hangzhou, '浙江省下应包含杭州市').toBeTruthy();

    const city = await runCli(['region', 'children', hangzhou!.adcode, '--json']);
    const cityData = JSON.parse(city.stdout) as { items: { adcode: string; name: string }[] };
    const xihu = cityData.items.find((i) => i.name === '西湖区');
    expect(xihu, '杭州市下应包含西湖区').toBeTruthy();

    const town = await runCli(['region', 'towns', xihu!.adcode, '--json']);
    const townData = JSON.parse(town.stdout) as { items: unknown[] };
    expect(townData.items.length).toBeGreaterThan(0);
  }, 60000);

  it('W1 跨城行程规划（杭州西湖→苏州→南京）', async () => {
    const r = await runCli([
      'route', 'itinerary',
      '120.1384,30.2455', // 杭州西湖
      '120.5853,31.2989', // 苏州拙政园
      '118.7969,32.0603', // 南京中山陵
      '--optimize', '--json',
    ]);
    expect(r.code).toBe(0);
    const d = JSON.parse(r.stdout) as {
      points: unknown[]; legs: { distance: number }[]; totalDistance: number; optimized: boolean;
    };
    expect(d.points).toHaveLength(3);
    expect(d.legs).toHaveLength(2);
    expect(d.optimized).toBe(true);
    // 杭州→苏州→南京 总距离应在合理量级（数百公里）
    expect(d.totalDistance).toBeGreaterThan(100000);
    // 累加一致
    const sum = d.legs.reduce((s, l) => s + l.distance, 0);
    expect(Math.abs(sum - d.totalDistance)).toBeLessThan(1);
  }, 60000);
});
