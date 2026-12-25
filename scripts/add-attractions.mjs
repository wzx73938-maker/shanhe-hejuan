/**
 * 批量新增景点：把人工撰写的景点条目并入主库。
 *
 * 输入：data/attractions/enrichment/input/new-attractions-input.json
 *   [{ name, query, type, tags, duration, summary, sections:[[id,title,paragraphs]] }]
 *
 * 自动补齐（不手填）：
 *   - 坐标：百度地图检索 → BD09 墨卡托反算 → GCJ-02
 *   - 行政区：优先用百度 admin_info 的 area_id，缺失则取最近区县中心
 *   - 实用信息：百度百科名片（复用 enrich 脚本的缓存）
 *   - 百科词条链接：百科 lemma id
 * 图片留空，由 enrich-attraction-media.mjs 统一采集。
 *
 * 幂等：同名景点已存在则跳过。运行：node scripts/add-attractions.mjs [--dry]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const INPUT = join(ROOT, 'data', 'attractions', 'enrichment', 'input', 'new-attractions-input.json');
const GEO_CACHE = join(ROOT, 'data', 'attractions', 'enrichment', 'input', 'new-geo-resolved.json');
const BAIKE_CACHE = join(ROOT, 'data', 'attractions', 'enrichment', 'cache', 'baike');
const DRY = process.argv.includes('--dry');
const TODAY = new Date().toISOString().slice(0, 10);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

/* ------------------------------------------------ 百度 MC → GCJ-02（克拉索夫斯基椭球） */
const A = 6378245, E = 0.08181333401693149;
const fwdY = (lat) => {
  const p = (lat * Math.PI) / 180, s = Math.sin(p);
  return A * Math.log(Math.tan(Math.PI / 4 + p / 2) * Math.pow((1 - E * s) / (1 + E * s), E / 2));
};
const invY = (y) => {
  let lo = 10, hi = 56;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (fwdY(m) < y) lo = m; else hi = m; }
  return (lo + hi) / 2;
};
function mcToGcj(x, y) {
  const bl = (x / 20037508.34) * 180;
  const ba = invY(y);
  const bx = bl - 0.0065, by = ba - 0.006;
  const z = Math.sqrt(bx * bx + by * by) - 0.00002 * Math.sin(by * Math.PI);
  const t = Math.atan2(by, bx) - 0.000003 * Math.cos(bx * Math.PI);
  return [Number((z * Math.cos(t)).toFixed(6)), Number((z * Math.sin(t)).toFixed(6))];
}

/* ------------------------------------------------ 行政区索引 */
const regionsDir = join(ROOT, 'data', 'regions');
const regionById = new Map();
for (const f of readdirSync(join(regionsDir, 'children'))) {
  if (!f.endsWith('.json')) continue;
  try {
    for (const r of JSON.parse(readFileSync(join(regionsDir, 'children', f), 'utf8'))) regionById.set(r.adcode, r);
  } catch { /* 跳过异常文件 */ }
}
const districts = [...regionById.values()].filter((r) => ['district', 'city'].includes(r.level) && Array.isArray(r.center) && !/0000$/.test(String(r.adcode)));

const MUNICIPALITIES = new Set(['110000', '120000', '310000', '500000']);
function pathOf(adcode) {
  const path = [];
  let cur = regionById.get(String(adcode));
  let guard = 0;
  while (cur && guard++ < 6) {
    path.unshift(String(cur.adcode));
    cur = regionById.get(String(cur.parentAdcode));
  }
  // 直辖市补齐中间层（110100/120100/310100/500100），与主库既有记录保持一致
  if (path.length === 2 && MUNICIPALITIES.has(path[0])) {
    path.splice(1, 0, `${path[0].slice(0, 2)}0100`);
  }
  return path;
}
function nearestDistrict(loc) {
  const scored = districts.map((d) => {
    const dx = (d.center[0] - loc[0]) * 111 * Math.cos((loc[1] * Math.PI) / 180);
    const dy = (d.center[1] - loc[1]) * 111;
    return { d, km: Math.sqrt(dx * dx + dy * dy) };
  }).sort((a, b) => a.km - b.km);
  // 优先区县级（25km 内），否则用最近的市级
  const dist = scored.find((x) => x.d.level === 'district' && x.km < 25);
  const pick = dist ?? scored.find((x) => x.d.level === 'city') ?? scored[0];
  return pick ? { adcode: String(pick.d.adcode), distKm: pick.km } : null;
}

/* ------------------------------------------------ 百度检索 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function baiduPlace(q) {
  const u = `https://map.baidu.com/?qt=s&wd=${encodeURIComponent(q)}&c=1&from=webmap&tn=B_NORMAL_MAP&nn=0&ie=utf-8&oue=1&res=api`;
  const res = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN' }, signal: AbortSignal.timeout(15000) });
  const j = await res.json();
  const list = (j.content || []).filter((k) => k.x && k.y);
  if (list.length === 0) return null;
  const exact = list.find((k) => k.name === q) || list.find((k) => k.name.includes(q) || q.includes(k.name)) || list[0];
  return {
    hit: exact.name,
    addr: exact.addr || '',
    loc: mcToGcj(exact.x / 100, exact.y / 100),
    adcode: exact.admin_info?.area_id ?? null,
    province: exact.admin_info?.province_name ?? '',
    city: exact.admin_info?.city_name ?? '',
    area: exact.admin_info?.area_name ?? '',
  };
}

/* ------------------------------------------------ 百科名片 */
function readBaike(name) {
  // enrich 脚本按景点 id 缓存，这里按名称再查一次（少量请求）
  return null;
}
async function baikeCard(name) {
  const u = `https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?scope=103&format=json&appid=379020&bk_key=${encodeURIComponent(name)}&bk_length=600`;
  try {
    const j = await (await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })).json();
    if (!j?.title) return null;
    const card = Object.fromEntries((j.card || []).map((c) => [c.name, (c.value || []).join('；')]));
    return { title: j.title, desc: j.desc || '', card, lemma: j.newLemmaId ?? j.id ?? null };
  } catch {
    return null;
  }
}

const clean = (s) => String(s ?? '')
  .replace(/<sup[\s\S]*?<\/sup>/gi, '')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function normalizeLevel(v) {
  const MAP = { 1: '国家1A级旅游景区', 2: '国家2A级旅游景区', 3: '国家3A级旅游景区', 4: '国家4A级旅游景区', 5: '国家5A级旅游景区' };
  const m = String(v).match(/([1-5])\s*A|A{1,5}/);
  if (!m) return null;
  const g = /^\d/.test(m[0]) ? Number(m[0][0]) : m[0].length;
  return MAP[g] ? { label: MAP[g], grade: `${g}A` } : null;
}

/* ------------------------------------------------ 主流程 */
const db = JSON.parse(readFileSync(FILE, 'utf8'));
const input = JSON.parse(readFileSync(INPUT, 'utf8'));
const existingNames = new Set(db.map((a) => a.name.replace(/\s/g, '')));
const geoCache = existsSync(GEO_CACHE) ? JSON.parse(readFileSync(GEO_CACHE, 'utf8')) : {};

const added = [];
const skipped = [];
const failed = [];

for (const item of input) {
  const key = `${item.name} ${item.query || ''}`.trim();
  if (existingNames.has(item.name)) { skipped.push(`${item.name}（同名已存在）`); continue; }
  // 1) 坐标与行政区
  let geo = geoCache[key];
  if (!geo) {
    try { geo = await baiduPlace(item.query || item.name); } catch { geo = null; }
    if (geo) geoCache[key] = geo;
    await sleep(220);
  }
  if (!geo || !geo.loc) { failed.push(`${item.name}（坐标解析失败）`); continue; }

  // 近名 + 近距去重（同地同景不同名）
  const core = (n) => String(n).replace(/[（(].*?[)）]/g, '').replace(/(国家\d?A级)?(旅游)?(景区|风景区|旅游区|国家级自然保护区|自然保护区|博物馆|博物院|公园|古镇|古城)$/u, '').trim();
  const itemCore = core(item.name);
  const nearDuplicate = db.find((a) => {
    if (!a.location) return false;
    const dLng = (a.location[0] - geo.loc[0]) * 111 * Math.cos((geo.loc[1] * Math.PI) / 180);
    const dLat = (a.location[1] - geo.loc[1]) * 111;
    if (Math.sqrt(dLng * dLng + dLat * dLat) > 5) return false;
    const aCore = core(a.name);
    if (aCore === itemCore) return true;
    // 核心词太短（如只剩城市名）时不做包含判断，避免「苏州博物馆」撞上「苏州拙政园」
    if (Math.min(aCore.length, itemCore.length) < 3) return false;
    return aCore.includes(itemCore) || itemCore.includes(aCore);
  });
  if (nearDuplicate) { skipped.push(`${item.name}（与「${nearDuplicate.name}」同地同景）`); continue; }

  let adcode = geo.adcode ? String(geo.adcode) : null;
  if (!adcode || !regionById.has(adcode)) {
    const near = nearestDistrict(geo.loc);
    adcode = near?.adcode ?? null;
  }
  if (!adcode) { failed.push(`${item.name}（行政区无法确定）`); continue; }
  const regionPath = pathOf(adcode);
  if (regionPath.length < 2) { failed.push(`${item.name}（行政区路径不完整）`); continue; }

  // 2) 百科名片 → 实用信息 / 词条
  let card = null;
  const cached = existsSync(join(BAIKE_CACHE, `new-${item.name}.json`))
    ? JSON.parse(readFileSync(join(BAIKE_CACHE, `new-${item.name}.json`), 'utf8'))
    : null;
  if (cached) card = cached;
  else {
    card = await baikeCard(item.name);
    writeFileSync(join(BAIKE_CACHE, `new-${item.name}.json`), JSON.stringify(card), 'utf8');
    await sleep(200);
  }

  const practical = [];
  const pushFact = (label, raw, out) => {
    const v = clean(raw).replace(/\[\d+\]/g, '').trim();
    if (v && v.length <= 160) practical.push({ label: out || label, value: v });
  };
  if (card?.card) {
    const c = card.card;
    if (c['开放时间']) pushFact('开放时间', c['开放时间']);
    if (c['门票价格']) pushFact('门票', c['门票价格']);
    if (c['建议游玩时长']) pushFact('建议游玩', c['建议游玩时长']);
    if (c['景点级别']) {
      const lv = normalizeLevel(clean(c['景点级别']));
      if (lv) practical.push({ label: '景区级别', value: lv.label });
    }
    if (c['气候条件']) pushFact('气候', c['气候条件']);
    if (c['著名景点']) pushFact('代表景点', c['著名景点']);
    if (geo.addr) practical.push({ label: '位置', value: geo.addr });
  }

  const sectionObjs = item.sections.map(([id, title, paragraphs]) => ({ id, title, paragraphs }));
  if (practical.length) {
    const pick = (l) => practical.find((p) => p.label === l)?.value ?? '';
    const trim = (s) => s.replace(/[。；;]$/u, '').trim();
    const lines = [];
    const l1 = [pick('开放时间') && `开放时间：${trim(pick('开放时间'))}`, pick('门票') && `门票：${trim(pick('门票'))}`, pick('建议游玩') && `建议游玩：${trim(pick('建议游玩'))}`, pick('景区级别') && `景区级别：${trim(pick('景区级别'))}`].filter(Boolean);
    if (l1.length) lines.push(`${l1.join('；')}。`);
    const l2 = [pick('代表景点') && `代表景点有${trim(pick('代表景点'))}`, pick('气候') && `属${trim(pick('气候'))}`, pick('位置') && `位于${trim(pick('位置'))}`].filter(Boolean);
    if (l2.length) lines.push(`${l2.join('；')}。`);
    lines.push('以上信息据百度百科词条整理，票价与开放时间可能调整，出行前请以景区当日公告为准。');
    sectionObjs.push({ id: 'sec-practical', title: '实用信息', paragraphs: lines });
  }

  // 3) 组装记录
  const sameAdcode = db.filter((a) => a.regionAdcode === String(adcode));
  const seq = String(sameAdcode.length + added.filter((a) => a.regionAdcode === String(adcode)).length + 1).padStart(3, '0');
  const id = `nat-${adcode}-${seq}`;
  const lv = card?.card?.['景点级别'] ? normalizeLevel(clean(card.card['景点级别'])) : null;
  const type = lv?.grade ?? item.type;

  const record = {
    id,
    name: item.name,
    type,
    tags: item.tags,
    regionAdcode: String(adcode),
    regionPath,
    location: geo.loc,
    hasDetail: true,
    detail: {
      summary: item.summary,
      sections: sectionObjs,
      images: [],
      videos: [],
      practical,
      practicalSource: card ? { kind: 'baike', title: `百度百科 · ${clean(card.title)}`, url: `https://baike.baidu.com/item/${encodeURIComponent(clean(card.title))}/${card.lemma}`, accessed: TODAY } : undefined,
      officialUrl: undefined,
      wikiUrl: card?.lemma ? `https://baike.baidu.com/item/${encodeURIComponent(clean(card.title))}/${card.lemma}` : `https://baike.baidu.com/search?word=${encodeURIComponent(item.name)}`,
      playDurationMinutes: item.duration,
      references: card?.lemma ? [{ kind: 'baike', title: `百度百科 · ${clean(card.title)}`, url: `https://baike.baidu.com/item/${encodeURIComponent(clean(card.title))}/${card.lemma}`, accessed: TODAY }] : [],
    },
  };
  added.push(record);
}

writeFileSync(GEO_CACHE, JSON.stringify(geoCache, null, 1), 'utf8');
console.log(`新增 ${added.length}，跳过 ${skipped.length}，失败 ${failed.length}`);
if (skipped.length) console.log('跳过：', skipped.join('；'));
if (failed.length) console.log('失败：', failed.join('；'));
if (DRY) {
  console.log(JSON.stringify(added.slice(0, 2), null, 1).slice(0, 1200));
  process.exit(0);
}
if (added.length === 0) process.exit(0);

// 备份 + 原子写入
const backup = join(ROOT, 'data', 'attractions', 'enrichment', 'backup');
mkdirSync(backup, { recursive: true });
writeFileSync(join(backup, `attractions-before-add-${Date.now()}.json`), JSON.stringify(db, null, 1), 'utf8');
const merged = [...db, ...added];
const tmp = `${FILE}.tmp-${process.pid}`;
writeFileSync(tmp, JSON.stringify(merged, null, 1), 'utf8');
renameSync(tmp, FILE);
writeFileSync(join(ROOT, 'data', 'attractions', 'enrichment', 'reports', 'new-attractions-added.json'), JSON.stringify(added.map((a) => ({ id: a.id, name: a.name, location: a.location, adcode: a.regionAdcode })), null, 1), 'utf8');
console.log('已写入主库，总数', merged.length);
