/**
 * 搜索索引 —— 薄复刻 routes/search.ts 的闭包逻辑。
 *
 * HARNESS.md 原则「Use the Real Software」的适用：这里不重写任何搜索算法，
 * 只是把 Express 闭包里未 export 的胶水逻辑（索引构建 + 打分 + kind 判定）
 * 重新拼装一次，以便 CLI 无需启动 HTTP 服务即可查询。
 *
 * 实际数据读取全部委托给 lib/dataStore.js 的真实导出函数。
 * 唯一例外是 town-profiles（13MB）与 children 目录遍历 —— dataStore 没有
 * 提供"批量遍历所有 children"和"取全部 town profile"的接口，此处直接读文件，
 * 加载后进入进程内缓存，避免重复解析。
 *
 * 复刻的胶水清单（与原实现逐行对应）：
 *   - buildRegionIndex  → routes/search.ts:42-66
 *   - buildTownIndex    → routes/search.ts:68-79
 *   - buildAttractionIndex → routes/search.ts:81-92
 *   - score             → routes/search.ts:95-102
 *   - 排序规则           → routes/search.ts:130-135
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TownProfile } from 'travel-map-shared';
import { loadAttractions, loadProvinces } from '../../lib/dataStore.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** travel-map/ 根目录：server/src/cli/glue → 上溯四级 */
const PROJECT_ROOT = join(__dirname, '..', '..', '..', '..');
const DATA_DIR = join(PROJECT_ROOT, 'data');

export type SearchKind = 'province' | 'city' | 'district' | 'town' | 'attraction';

export interface SearchHit {
  kind: SearchKind;
  name: string;
  target: string;
  center: [number, number];
  type?: string;
  parent?: string;
  /** 归一化的 adcode（景点为 id，乡镇/行政区为 adcode） */
  adcode: string;
}

// ---------- 进程内索引（首次构建后复用，与原实现同策略） ----------

interface ChildItem {
  adcode: string;
  name: string;
  level: string;
  center: [number, number];
  parentAdcode: string;
}

let regionIdx: SearchHit[] | null = null;
let townIdx: SearchHit[] | null = null;
let attrIdx: SearchHit[] | null = null;

/** 遍历 children/ 目录加载全部子级行政区（dataStore 无批量接口，此处直接读盘） */
function loadAllChildren(): { parent: string; items: ChildItem[] }[] {
  const childDir = join(DATA_DIR, 'regions', 'children');
  const out: { parent: string; items: ChildItem[] }[] = [];
  for (const f of readdirSync(childDir).filter((x) => x.endsWith('.json'))) {
    const abs = join(childDir, f);
    try {
      const items = JSON.parse(readFileSync(abs, 'utf-8')) as ChildItem[];
      out.push({ parent: f.replace('.json', ''), items });
    } catch {
      // 单个文件损坏不应让整个搜索不可用，跳过
    }
  }
  return out;
}

/** 对应 routes/search.ts:42-66 */
function buildRegionIndex(): SearchHit[] {
  if (regionIdx) return regionIdx;
  const out: SearchHit[] = [];

  // 省级 —— 走真实 dataStore
  const provinces = loadProvinces();
  for (const p of provinces) {
    out.push({ kind: 'province', name: p.name, target: p.adcode, center: p.center, adcode: p.adcode });
  }

  // 市/区县 —— 需遍历全部 children 文件（dataStore 仅提供按父查子）
  const provName = new Map(provinces.map((p) => [p.adcode, p.name]));
  const childDir = join(DATA_DIR, 'regions', 'children');
  for (const { parent, items } of loadAllChildren()) {
    for (const it of items) {
      if (!/^\d+$/.test(it.adcode)) continue;
      // 直辖市辖区/省直辖县级市（叶子级）视作区县级 —— 与原实现同规则
      const isMunicipalityChild = ['110000', '120000', '310000', '500000'].includes(parent);
      const isLeaf = !existsSync(join(childDir, `${it.adcode}.json`));
      const kind: SearchKind =
        it.level === 'district' || isMunicipalityChild || isLeaf ? 'district' : 'city';
      const parentName = provName.get(it.parentAdcode) ?? provName.get(parent) ?? '';
      out.push({ kind, name: it.name, target: it.adcode, center: it.center, parent: parentName, adcode: it.adcode });
    }
  }

  regionIdx = out;
  return out;
}

/** 对应 routes/search.ts:68-79 */
function buildTownIndex(): SearchHit[] {
  if (townIdx) return townIdx;
  // town-profiles 无对应的"取全部"导出函数（loadTownProfile 需已知 adcode），
  // 故直读该文件。这是 13MB 级读取，进入缓存后不再重复解析。
  let profiles: Record<string, TownProfile> = {};
  try {
    profiles = JSON.parse(readFileSync(join(DATA_DIR, 'regions', 'town-profiles.json'), 'utf-8')) as Record<
      string,
      TownProfile
    >;
  } catch {
    profiles = {};
  }
  townIdx = Object.values(profiles).map((p) => ({
    kind: 'town' as const,
    name: p.name,
    target: p.adcode,
    center: p.center,
    parent: [p.cityName, p.districtName].filter(Boolean).join('·'),
    adcode: p.adcode,
  }));
  return townIdx;
}

/** 对应 routes/search.ts:81-92 */
function buildAttractionIndex(): SearchHit[] {
  if (attrIdx) return attrIdx;
  // 走真实 dataStore
  const all = loadAttractions();
  attrIdx = all.map((a) => ({
    kind: 'attraction' as const,
    name: a.name,
    target: a.id,
    center: a.location,
    type: a.type,
    adcode: a.id,
  }));
  return attrIdx;
}

/** 对应 routes/search.ts:95-102：3=完全匹配 2=前缀 1=包含 0=不匹配 */
function score(q: string, name: string): number {
  const n = name.toLowerCase();
  const query = q.toLowerCase();
  if (n === query) return 3;
  if (n.startsWith(query)) return 2;
  if (n.includes(query)) return 1;
  return 0;
}

export interface SearchOptions {
  limit?: number;
  /** 限定搜索的类别 */
  kinds?: SearchKind[];
  /** 包含乡镇索引（默认包含；乡镇索引构建需读 13MB 文件） */
  includeTowns?: boolean;
}

export interface SearchResult {
  items: SearchHit[];
  /** 去重后命中总数（不是 items.length）—— 与原实现语义一致 */
  total: number;
  q: string;
}

/**
 * 执行搜索。对应 routes/search.ts:104-138。
 * @param rawQuery 原始关键词，会做与原实现相同的净化
 */
export function search(rawQuery: string, opts: SearchOptions = {}): SearchResult {
  // 输入净化 —— 与原实现逐行一致
  const q = rawQuery
    .replace(/[<>"'`;\\]/g, '')
    .trim()
    .replace(/\s+/g, '')
    .slice(0, 64);
  const limit = Math.min(20, Math.max(1, opts.limit ?? 12));
  if (!q) return { items: [], total: 0, q };

  const includeTowns = opts.includeTowns !== false;
  const sources: SearchHit[][] = includeTowns
    ? [buildRegionIndex(), buildTownIndex(), buildAttractionIndex()]
    : [buildRegionIndex(), buildAttractionIndex()];

  const hits: SearchHit[] = [];
  const seen = new Set<string>();
  for (const src of sources) {
    for (const h of src) {
      if (score(q, h.name) === 0) continue;
      if (opts.kinds && !opts.kinds.includes(h.kind)) continue;
      const key = `${h.kind}:${h.target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(h);
    }
  }

  const kindOrder: Record<SearchKind, number> = { province: 0, city: 1, district: 2, town: 3, attraction: 4 };
  hits.sort((x, y) => {
    const d = score(q, y.name) - score(q, x.name);
    if (d !== 0) return d;
    if (x.name.length !== y.name.length) return x.name.length - y.name.length;
    return kindOrder[x.kind] - kindOrder[y.kind];
  });

  return { items: hits.slice(0, limit), total: hits.length, q };
}

/** 预热索引（供 info capabilities 报告索引规模，避免首次搜索的延迟 surprises） */
export function warmupIndexes(): { regions: number; towns: number; attractions: number } {
  return {
    regions: buildRegionIndex().length,
    towns: buildTownIndex().length,
    attractions: buildAttractionIndex().length,
  };
}

/** 显式释放索引缓存（长驻进程中控制内存用） */
export function clearIndexCache(): void {
  regionIdx = null;
  townIdx = null;
  attrIdx = null;
}
