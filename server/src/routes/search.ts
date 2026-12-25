import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import type { Attraction, TownProfile } from 'travel-map-shared';
import { isScenicAttraction } from '../lib/scenicFilter.js';

/**
 * 全局搜索 API —— 搜索框即时定位（自包含，不改既有 dataStore/路由）。
 * - GET /api/search?q=关键词&limit=12
 * 匹配：行政区（省/市/区县）→ 乡镇/街道 → 景点；按"精确 > 前缀 > 包含"排序。
 */
export const searchRouter = Router();

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, '..', '..', '..');

function loadJson<T>(relPath: string): T | null {
  const abs = join(PROJECT_ROOT, 'data', relPath);
  if (!existsSync(abs)) return null;
  try {
    return JSON.parse(readFileSync(abs, 'utf-8')) as T;
  } catch {
    return null;
  }
}

type Kind = 'province' | 'city' | 'district' | 'town' | 'attraction';
interface Hit {
  kind: Kind;
  name: string;
  target: string;
  center: [number, number];
  type?: string;
  parent?: string;
}

// ---------- 进程内索引（首次请求构建，之后复用） ----------
let regionIdx: Hit[] | null = null;
let townIdx: Hit[] | null = null;
let attrIdx: Hit[] | null = null;

function buildRegionIndex(): Hit[] {
  if (regionIdx) return regionIdx;
  const out: Hit[] = [];
  const provinces = loadJson<{ adcode: string; name: string; center: [number, number] }[]>('regions/provinces.json') ?? [];
  for (const p of provinces) {
    out.push({ kind: 'province', name: p.name, target: p.adcode, center: p.center });
  }
  const childDir = join(PROJECT_ROOT, 'data', 'regions', 'children');
  type Child = { adcode: string; name: string; level: string; center: [number, number]; parentAdcode: string };
  const childFiles = readdirSync(childDir).filter((x) => x.endsWith('.json'));
  const parentsWithChildren = new Set(childFiles.map((f) => f.replace('.json', '')));
  const childLists = childFiles.map((f) => ({
    parent: f.replace('.json', ''),
    items: loadJson<Child[]>(`regions/children/${f}`) ?? [],
  }));
  // Build all names first: district files must resolve their city regardless of file order.
  // Both passes use this one local read; subsequent searches reuse the finished index.
  const regions = new Map<string, { name: string; parentAdcode: string }>(
    provinces.map((p) => [p.adcode, { name: p.name, parentAdcode: '' }]),
  );
  for (const { parent, items } of childLists) {
    for (const it of items) regions.set(it.adcode, { name: it.name, parentAdcode: it.parentAdcode || parent });
  }
  const ancestorLabel = (parent: string): string => {
    const names: string[] = [];
    const seen = new Set<string>();
    while (parent && !seen.has(parent)) {
      seen.add(parent);
      const region = regions.get(parent);
      if (!region) break;
      names.unshift(region.name);
      parent = region.parentAdcode;
    }
    return names.join('·');
  };
  for (const { parent, items } of childLists) {
    for (const it of items) {
      if (!/^\d+$/.test(it.adcode)) continue;
      // 直辖市辖区/省直辖县级市（叶子级）视作区县级
      const isMunicipalityChild = ['110000', '120000', '310000', '500000'].includes(parent);
      const isLeaf = !parentsWithChildren.has(it.adcode);
      const kind: Kind = it.level === 'district' || isMunicipalityChild || isLeaf ? 'district' : 'city';
      const parentName = ancestorLabel(it.parentAdcode || parent);
      out.push({ kind, name: it.name, target: it.adcode, center: it.center, parent: parentName });
    }
  }
  regionIdx = out;
  return out;
}

function buildTownIndex(): Hit[] {
  if (townIdx) return townIdx;
  const profiles = loadJson<Record<string, TownProfile>>('regions/town-profiles.json') ?? {};
  townIdx = Object.values(profiles).map((p) => ({
    kind: 'town' as const,
    name: p.name,
    target: p.adcode,
    center: p.center,
    parent: [p.cityName, p.districtName].filter(Boolean).join('·'),
  }));
  return townIdx;
}

function buildAttractionIndex(): Hit[] {
  if (attrIdx) return attrIdx;
  // 旁路说明：search.ts 自己读 JSON，不经过 dataStore.loadAttractions()，
  // 必须复用同一条软过滤规则，否则搜索候选仍会漏出非景区条目，且点开详情会撞 404。
  const all = (loadJson<Attraction[]>('attractions/attractions.json') ?? []).filter(isScenicAttraction);
  attrIdx = all.map((a) => ({
    kind: 'attraction' as const,
    name: a.name,
    target: a.id,
    center: a.location,
    type: a.type,
  }));
  return attrIdx;
}

/** 打分：3=完全匹配 2=前缀 1=包含 */
function score(q: string, name: string): number {
  const n = name.toLowerCase();
  const query = q.toLowerCase();
  if (n === query) return 3;
  if (n.startsWith(query)) return 2;
  if (n.includes(query)) return 1;
  return 0;
}

searchRouter.get('/', (req, res) => {
  // 纵深防御：剥离可能的 HTML/控制字符（React 已自动转义，此处保证响应永不携带可执行载荷）
  const q = String(req.query.q ?? '')
    .replace(/[<>"'`;\\]/g, '')
    .trim()
    .replace(/\s+/g, '')
    .slice(0, 64);
  const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 12));
  if (!q) {
    res.json({ items: [] });
    return;
  }

  const hits: Hit[] = [];
  const seen = new Set<string>();
  for (const src of [buildRegionIndex(), buildTownIndex(), buildAttractionIndex()]) {
    for (const h of src) {
      if (score(q, h.name) === 0) continue;
      const key = `${h.kind}:${h.target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push(h);
    }
  }

  const kindOrder: Record<Kind, number> = { province: 0, city: 1, district: 2, town: 3, attraction: 4 };
  hits.sort((x, y) => {
    const d = score(q, y.name) - score(q, x.name);
    if (d !== 0) return d;
    if (x.name.length !== y.name.length) return x.name.length - y.name.length;
    return kindOrder[x.kind] - kindOrder[y.kind];
  });

  res.json({ items: hits.slice(0, limit), total: hits.length, q });
});
