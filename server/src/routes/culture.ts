import { Router, type Response } from 'express';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_ROOT } from '../lib/paths.js';

/** 文化主题总目条目（列表用，不含长文本） */
export interface CultureTopic {
  seq: number;
  id: string;
  name: string;
  category: string;
  tagline: string;
  keyPlaces: string[];
  /** 精做 = 已有完整路线内容；待补 = 只有总目 */
  detailStatus: string;
}

export interface CultureNode {
  seq: number;
  spotName: string;
  spotId: string | null;
  place: string;
  lnglat: [number, number] | null;
  era: string;
  role: string;
  change: string;
  sourceUrls: string[];
  needsNewSpot?: boolean;
}

export interface CultureRoute {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  tagline: string;
  summary: string;
  timeline: { period: string; year: string; event: string; place: string }[];
  logic: string;
  nodes: CultureNode[];
  fusionPoints: string[];
  hmtLink: string | null;
  sourceUrls: string[];
  confidence: 'high' | 'medium';
  notes?: string;
}

/** 民间故事素材（明确标注非史实）与已联网核实的史实锚点 */
export interface FolkloreEntry {
  routeId: string;
  routeName: string;
  category: string;
  status: 'written' | 'pending' | 'missing';
  text: string | null;
  title?: string;
  region?: string;
  relatedSpot?: string | null;
  nature?: string;
  caveat?: string;
  note?: string;
  needsVerification?: boolean;
}
/** 「融·合」主题解读：把文化相遇、彼此改写与今天可见的遗存串成连贯叙事 */
export interface FusionEntry {
  routeId: string;
  routeName: string;
  category: string;
  fusionBridge: string;
  fusionNarrative: string;
  fusionAtSpots: { spotName: string; text: string }[];
}
export interface VerifiedAnchor {
  routeId: string;
  routeName: string;
  confidence: string;
  verifiedFacts: string[];
  caveats?: string[];
  legendLayer?: string[];
  sourceUrls: string[];
  sourceNotes?: string;
  verifiedAt?: string;
}

const DATA_DIR = join(PROJECT_ROOT, 'data', 'culture');
let folkloreMapCache: Map<string, FolkloreEntry> | null = null;
let anchorMapCache: Map<string, VerifiedAnchor> | null = null;
let fusionMapCache: Map<string, FusionEntry> | null = null;
let folkloreMtime = -1;
let anchorMtime = -1;
let fusionMtime = -1;

/** 内容文件改了就自动重读，避免「改了 JSON 但服务端一直读旧缓存」需要手动重启 */
function mtimeOf(file: string): number {
  const p = join(DATA_DIR, file);
  return existsSync(p) ? statSync(p).mtimeMs : 0;
}

function readJsonArray<T>(file: string): T[] {
  const p = join(DATA_DIR, file);
  if (!existsSync(p)) return [];
  return JSON.parse(readFileSync(p, 'utf8')) as T[];
}

/**
 * 带 mtime 失效的数组加载器。
 * - 文件被改写：下次访问自动重读（编辑内容不必重启服务）；
 * - 文件短暂缺失 / 正在被覆盖写入导致解析失败：**沿用上一次成功加载的数据**，
 *   不让一次磁盘抖动把整个接口打成 500（这是最容易在演示现场翻车的点）。
 * 只有"从未成功加载过且文件不可用"时才抛错。
 */
function makeArrayLoader<T>(file: string): () => T[] {
  let cache: T[] | null = null;
  let mtime = -1;
  return () => {
    const m = mtimeOf(file);
    if (m === 0) {
      if (cache) return cache;
      throw new Error(`culture data missing: ${file}`);
    }
    if (cache && m === mtime) return cache;
    try {
      cache = readJsonArray<T>(file);
      mtime = m;
    } catch (err) {
      if (!cache) throw err;
      console.error(`[culture] ${file} 解析失败，沿用上次成功加载的数据：`, (err as Error).message);
    }
    return cache as T[];
  };
}

const loadTopics = makeArrayLoader<CultureTopic>('topics.json');
const loadRoutes = makeArrayLoader<CultureRoute>('routes.json');

/** 统一 500：详情只进服务端日志，不回给客户端（避免泄漏绝对路径等内部信息） */
function fail(res: Response, err: unknown): void {
  console.error('[culture] 处理失败:', err);
  res.status(500).json({ error: 'culture_unavailable', message: '文化数据暂时不可用' });
}

function loadFolklore(): Map<string, FolkloreEntry> {
  const m = mtimeOf('folklore.json');
  if (!folkloreMapCache || m !== folkloreMtime) {
    folkloreMapCache = new Map(
      readJsonArray<FolkloreEntry>('folklore.json').map((x) => [x.routeId, x]),
    );
    folkloreMtime = m;
  }
  return folkloreMapCache;
}

function loadAnchors(): Map<string, VerifiedAnchor> {
  const m = mtimeOf('verified-anchors.json');
  if (!anchorMapCache || m !== anchorMtime) {
    const file = JSON.parse(
      existsSync(join(DATA_DIR, 'verified-anchors.json'))
        ? readFileSync(join(DATA_DIR, 'verified-anchors.json'), 'utf8')
        : '{"anchors":[]}',
    ) as { anchors: VerifiedAnchor[] };
    anchorMapCache = new Map((file.anchors ?? []).map((x) => [x.routeId, x]));
    anchorMtime = m;
  }
  return anchorMapCache;
}

function loadFusion(): Map<string, FusionEntry> {
  const m = mtimeOf('fusion.json');
  if (!fusionMapCache || m !== fusionMtime) {
    // 数据尚未合并时文件不存在，返回空 Map；前端据此自动隐藏融合区块，不报错。
    fusionMapCache = new Map(
      readJsonArray<FusionEntry>('fusion.json').map((x) => [x.routeId, x]),
    );
    fusionMtime = m;
  }
  return fusionMapCache;
}

export const cultureRouter = Router();

/** 概览：主题数、分类、路线数、节点数、已核史实的路线数 */
cultureRouter.get('/summary', (_req, res) => {
  try {
    const topics = loadTopics();
    const routes = loadRoutes();
    const anchors = loadAnchors();
    res.json({
      topics: topics.length,
      categories: [...new Set(topics.map((t) => t.category))],
      routes: routes.length,
      nodes: routes.reduce((n, r) => n + r.nodes.length, 0),
      // 与 /routes?brief 的 verified 口径保持一致：以「有已核史实锚点」为准，
      // 而不是 confidence==='high'（两者曾给出 4 与 3 两个不同数字）
      verified: routes.filter((r) => anchors.has(r.id)).length,
      pendingTopics: topics.filter((t) => t.detailStatus !== '精做').length,
    });
  } catch (err) {
    fail(res, err);
  }
});

/** 主题列表，支持 q 关键词与 category 过滤 */
cultureRouter.get('/topics', (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    let items = loadTopics();
    if (category) items = items.filter((t) => t.category === category);
    if (q) {
      items = items.filter((t) =>
        t.name.toLowerCase().includes(q) ||
        t.tagline.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.keyPlaces.some((p) => p.toLowerCase().includes(q)),
      );
    }
    // 附带同名路线的 id，供顶部搜索框直接打开对应路线（总目 id 与路线 id 不同）
    const routeByName = new Map(loadRoutes().map((r) => [r.name, r.id]));
    const withRoute = items.map((t) => ({ ...t, routeId: routeByName.get(t.name) ?? null }));
    res.json({ items: withRoute, total: withRoute.length });
  } catch (err) {
    fail(res, err);
  }
});

cultureRouter.get('/topics/:id', (req, res) => {
  try {
    const hit = loadTopics().find((t) => t.id === req.params.id);
    if (!hit) {
      res.status(404).json({ error: 'topic not found' });
      return;
    }
    res.json(hit);
  } catch (err) {
    fail(res, err);
  }
});

/**
 * 路线列表。`?brief=1` 只回列表摘要（不含 change 长文），避免 137 条详情一次性下发上兆；
 * 不带 brief 时回完整内容，供详情视图按需拉取。
 */
cultureRouter.get('/routes', (req, res) => {
  try {
    const routes = loadRoutes();
    if (req.query.brief === '1') {
      // 两个 Map 只取一次：写在 map 回调里会变成 140×2 次 statSync，
      // 正是「每次打开抽屉都卡一下」的来源（实测 2.2ms，热态下占接口耗时 96%）
      const folklore = loadFolklore();
      const anchors = loadAnchors();
      const items = routes.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        subcategory: r.subcategory,
        tagline: r.tagline,
        confidence: r.confidence,
        nodeCount: r.nodes.length,
        timelineCount: r.timeline.length,
        needsNewSpot: r.nodes.some((n) => !n.spotId),
        hasFolklore: folklore.get(r.id)?.status === 'written',
        verified: anchors.has(r.id),
      }));
      res.json({ items, total: items.length, brief: true });
      return;
    }
    res.json({ items: routes, total: routes.length });
  } catch (err) {
    fail(res, err);
  }
});

cultureRouter.get('/routes/:id', (req, res) => {
  try {
    const id = req.params.id;
    const hit = loadRoutes().find((r) => r.id === id);
    if (!hit) {
      res.status(404).json({ error: 'route not found' });
      return;
    }
    // 附加「民间传说（非史实）」与「已核史实锚点」，前端分区展示，避免混淆
    res.json({
      ...hit,
      folklore: loadFolklore().get(hit.id) ?? null,
      verifiedAnchor: loadAnchors().get(hit.id) ?? null,
      fusion: loadFusion().get(hit.id) ?? null,
    });
  } catch (err) {
    fail(res, err);
  }
});

/** 景点视角下的路线切片（/by-spot 的元素） */
interface BySpotItem {
  routeId: string;
  routeName: string;
  routeCategory: string;
  tagline: string;
  logic: string;
  confidence: CultureRoute['confidence'];
  timeline: CultureRoute['timeline'];
  totalNodes: number;
  prev: { spotName: string; place: string; era: string; role: string } | null;
  next: { spotName: string; place: string; era: string; role: string } | null;
  node: CultureNode;
  folklore: {
    title: string; text: string | null; routeId: string; routeName: string;
    nature: string; caveat: string;
  } | null;
  verifiedAnchor: VerifiedAnchor | null;
  /** 景点侧的「融合视角」：一句话锚点 + 本景点具体可见的融合痕迹 */
  fusion: { bridge: string; narrative: string; atThisSpot: string | null } | null;
}

/**
 * /by-spot 索引：按 spotId 预聚合「这个景点出现在哪些路线、是第几站、前后站是谁」。
 * 调用方是景点详情面板，同一景点会被反复打开（实测同一 spotId 并发 13 次重复请求，
 * 每次都要全量扫 140 条路线 + 672 个节点）。
 *
 * 失效策略：按「路线数组 / 民间故事 Map / 核验锚点 Map / 融合解读 Map」四个对象的引用是否变化来判断。
 * 上面这些 loader 一旦检测到文件改动就会返回**新对象**，索引随之自动重建，
 * 因此不存在"改了数据还在读旧索引"的窗口，也不需要额外维护版本号。
 */
let bySpotKey: readonly [unknown, unknown, unknown, unknown] | null = null;
let bySpotIndex = new Map<string, BySpotItem[]>();

function getBySpotIndex(): Map<string, BySpotItem[]> {
  const routes = loadRoutes();
  const folklore = loadFolklore();
  const anchors = loadAnchors();
  const fusion = loadFusion();
  if (bySpotKey && bySpotKey[0] === routes && bySpotKey[1] === folklore
      && bySpotKey[2] === anchors && bySpotKey[3] === fusion) {
    return bySpotIndex;
  }
  const allFolklore = [...folklore.values()];
  const brief = (n: CultureNode | undefined) =>
    n ? { spotName: n.spotName, place: n.place, era: n.era, role: n.role } : null;
  const next = new Map<string, BySpotItem[]>();
  for (const r of routes) {
    r.nodes.forEach((node, idx) => {
      if (!node.spotId) return;
      const spotName = node.spotName;
      // 优先匹配本路线自己的传说，其次才借用同名景点在其他路线下的传说
      const own = allFolklore.find(
        (f) => f.routeId === r.id && f.status === 'written' && f.relatedSpot === spotName,
      );
      const shared = allFolklore.find(
        (f) => f.status === 'written' && f.relatedSpot === spotName,
      );
      const found = own ?? shared ?? null;
      const fusionEntry = fusion.get(r.id) ?? null;
      const atThisSpot = fusionEntry?.fusionAtSpots.find((f) => f.spotName === spotName)?.text ?? null;
      const item: BySpotItem = {
        routeId: r.id,
        routeName: r.name,
        routeCategory: r.category,
        tagline: r.tagline,
        logic: r.logic,
        confidence: r.confidence,
        timeline: r.timeline,
        totalNodes: r.nodes.length,
        prev: brief(r.nodes[idx - 1]),
        next: brief(r.nodes[idx + 1]),
        node,
        folklore: found
          ? {
              title: found.title ?? '民间传说',
              text: found.text,
              routeId: found.routeId,
              routeName: found.routeName,
              nature: found.nature ?? '民间传说',
              caveat: found.caveat ?? '此则为民间叙事，非史实记载。',
            }
          : null,
        verifiedAnchor: anchors.get(r.id) ?? null,
        fusion: fusionEntry
          ? { bridge: fusionEntry.fusionBridge, narrative: fusionEntry.fusionNarrative, atThisSpot }
          : null,
      };
      const list = next.get(node.spotId);
      if (list) list.push(item);
      else next.set(node.spotId, [item]);
    });
  }
  bySpotIndex = next;
  bySpotKey = [routes, folklore, anchors, fusion] as const;
  return next;
}

/** 某景点参与了哪些文化路线，以及在其中的位置（供详情面板"文化在此地"章节使用） */
cultureRouter.get('/by-spot/:spotId', (req, res) => {
  try {
    const items = getBySpotIndex().get(req.params.spotId) ?? [];
    res.json({ items, total: items.length });
  } catch (err) {
    fail(res, err);
  }
});
