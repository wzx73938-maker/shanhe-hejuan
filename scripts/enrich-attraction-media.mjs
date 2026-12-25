/**
 * 景点信息与配图强化采集（增量、可续跑、不改动其他业务字段）
 *
 * 产出两类补丁，写到 data/attractions/enrichment/batches/patches.json：
 *   1) practical：开放时间 / 门票 / 建议游玩 / 景点级别 / 气候 / 著名景点
 *      来源：百度百科名片开放接口（BaikeLemmaCardApi），逐条校验词条与行政区是否吻合
 *   2) images：真实照片（非 AI 生成），来自必应图片检索命中的公开网页，逐张校验像素与体积
 *      本地落盘 data/media/attractions/{id}/{id}-{n}.jpeg，并写回 source 溯源
 *
 * 只读 attractions.json，不在此脚本内改主库；落库由 scripts/apply-attraction-enrichment.mjs 完成。
 *
 * 用法：
 *   node scripts/enrich-attraction-media.mjs --mode=facts
 *   node scripts/enrich-attraction-media.mjs --mode=images --limit=8
 *   node scripts/enrich-attraction-media.mjs --mode=all
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, createWriteStream, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ATTRACTIONS = join(ROOT, 'data', 'attractions', 'attractions.json');
const MEDIA = join(ROOT, 'data', 'media', 'attractions');
const WORK = join(ROOT, 'data', 'attractions', 'enrichment');
const CACHE_BAIKE = join(WORK, 'cache', 'baike');
const CACHE_BING = join(WORK, 'cache', 'bing');
for (const d of [WORK, CACHE_BAIKE, CACHE_BING, join(WORK, 'batches'), join(WORK, 'logs'), MEDIA]) mkdirSync(d, { recursive: true });

const TODAY = new Date().toISOString().slice(0, 10);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const args = Object.fromEntries(process.argv.slice(2).map((s) => {
  const m = s.match(/^--([^=]+)=?(.*)$/);
  return m ? [m[1], m[2] === '' ? 'true' : m[2]] : [s, 'true'];
}));
const MODE = args.mode ?? 'all';
const LIMIT = Number(args.limit ?? 0);
const TARGET_IMAGES = Number(args.target ?? 3);
const CONCURRENCY = Number(args.concurrency ?? 3);
/** 定向补采：--ids=id1,id2 只处理指定景点；--query="..." 覆盖检索词（配合单个 id 使用） */
const ONLY_IDS = args.ids ? new Set(String(args.ids).split(',').map((s) => s.trim()).filter(Boolean)) : null;
const QUERY_OVERRIDE = args.query ? String(args.query) : null;
/** --force：忽略已有 practical 强制重算（用于修正解析规则后重刷） */
const FORCE = args.force === 'true';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

function log(line) {
  const msg = `[${new Date().toISOString().slice(11, 19)}] ${line}`;
  console.log(msg);
  try { createWriteStream(join(WORK, 'logs', 'enrich.log'), { flags: 'a' }).end(msg + '\n'); } catch { /* 日志失败不影响采集 */ }
}

async function fetchWithRetry(url, { timeout = 20000, retries = 3, headers = {}, binary = false } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', ...headers },
        signal: AbortSignal.timeout(timeout),
        redirect: 'follow',
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        await sleep(1200 * (i + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return binary ? Buffer.from(await res.arrayBuffer()) : await res.text();
    } catch (e) {
      lastErr = e;
      if (i < retries) await sleep(800 * (i + 1));
    }
  }
  throw lastErr;
}

/* ---------------------------------------------------------------- 行政区名称 */

const regionsDir = join(ROOT, 'data', 'regions');
const provinces = JSON.parse(readFileSync(join(regionsDir, 'provinces.json'), 'utf8'));
const regionName = new Map(provinces.map((p) => [p.adcode, p.name]));
for (const f of (await import('node:fs')).readdirSync(join(regionsDir, 'children'))) {
  if (!f.endsWith('.json')) continue;
  try {
    for (const r of JSON.parse(readFileSync(join(regionsDir, 'children', f), 'utf8'))) regionName.set(r.adcode, r.name);
  } catch { /* 跳过损坏的区划文件 */ }
}
const strip = (s) => String(s ?? '').replace(/[省市县区]$/u, '');
function regionContext(a) {
  const names = (a.regionPath ?? []).map((c) => regionName.get(c)).filter(Boolean);
  const province = names[0] ?? '';
  const city = names[1] ?? province;
  return { province, city, district: names[2] ?? '', text: names.join(' ') };
}

/* ---------------------------------------------------------------- 百度百科名片 */

const FACT_LABELS = ['开放时间', '门票价格', '建议游玩时长', '景点级别', '气候条件', '著名景点', '地理位置'];
const LABEL_OUT = {
  开放时间: '开放时间',
  门票价格: '门票',
  建议游玩时长: '建议游玩',
  景点级别: '景区级别',
  气候条件: '气候',
  著名景点: '代表景点',
  地理位置: '位置',
};
const cleanHtml = (s) => String(s ?? '')
  .replace(/<sup[\s\S]*?<\/sup>/gi, '')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();

/** 名称核心词：去掉通用后缀，用于判断词条是否对得上 */
function coreName(name) {
  return String(name)
    .replace(/[（(].*?[)）]/g, '')
    .replace(/·.*$/, '')
    .replace(/(国家)?(5A|4A|3A|2A|AAAAA|AAAA)级(旅游)?景区?/g, '')
    .replace(/(风景名胜区|旅游景区|旅游度假区|国家森林公园|国家地质公园|国家湿地公园|自然保护区|遗址公园|考古遗址公园|历史文化街区|文化街区|旅游区|度假区|景区|公园|古镇|古村|古城|博物院|博物馆|纪念馆|故居|遗址|街区|广场|会址|中心)$/u, '')
    .trim();
}

/** 词条查询词：全名 → 核心名 → 核心名+景区/风景区（全名带"景区"常查不到） */
function baikeQueries(a) {
  const core = coreName(a.name);
  return [...new Set([a.name, core, `${core}景区`, `${core}风景区`].filter((q) => q && q.length >= 2))];
}

async function baikeCard(a) {
  const cacheFile = join(CACHE_BAIKE, `${a.id}.json`);
  if (existsSync(cacheFile)) {
    const cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
    if (cached?.title) return cached; // 只缓存命中的词条，空响应下次重查
  }
  let data = null;
  for (const q of baikeQueries(a)) {
    const url = `https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?scope=103&format=json&appid=379020&bk_key=${encodeURIComponent(q)}&bk_length=600`;
    try {
      const j = JSON.parse(await fetchWithRetry(url, { timeout: 15000 }));
      if (j?.title && Array.isArray(j.card) && j.card.length > 0) { data = j; break; }
    } catch { /* 换下一个查询词 */ }
    await sleep(120 + Math.random() * 180);
  }
  writeFileSync(cacheFile, JSON.stringify(data), 'utf8');
  return data;
}

/** AAAAA 级 → 国家5A级旅游景区；兼容「国家4A级旅游景区（AAAA）」「AAAAA级」「5A」等混写 */
function normalizeLevel(v) {
  const MAP = {
    1: '国家1A级旅游景区', 2: '国家2A级旅游景区', 3: '国家3A级旅游景区',
    4: '国家4A级旅游景区', 5: '国家5A级旅游景区',
  };
  const toGrade = (tok) => {
    const t = String(tok).replace(/\s+/g, '');
    const m = t.match(/^(\d)A{1,5}$/); // 4A / 5A
    if (m) return Number(m[1]);
    if (/^A+$/.test(t)) return t.length; // AAAA → 4
    return null;
  };
  // 用占位符避免二次替换把已规范化的文本再拆一遍
  const mark = (m, tok) => {
    const g = toGrade(tok);
    return g && MAP[g] ? `\u0001${g}\u0001` : m;
  };
  let out = String(v)
    .replace(/(?:国家)?\s*(\d\s*A{1,5}|A{1,5})\s*级?\s*旅游景区?/g, mark)
    .replace(/(?:国家)?\s*(\d\s*A{1,5}|A{1,5})\s*级/g, mark);
  const only = out.trim().match(/^(?:国家)?\s*(\d\s*A{1,5}|A{1,5})$/);
  if (only) {
    const g = toGrade(only[1]);
    if (g && MAP[g]) out = `\u0001${g}\u0001`;
  }
  return out
    .replace(/\u0001(\d)\u0001/g, (m, g) => MAP[g])
    .replace(/旅游景区景区/g, '旅游景区')
    .replace(/A级旅游景区级/g, 'A级旅游景区')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 去掉值里与标签重复的前缀，例如「门票：门票+游览车」 */
function stripLabelPrefix(value, label) {
  return String(value)
    .replace(new RegExp(`^${label}\\s*[:：]?\\s*`), '')
    .replace(/^[（(]?\s*门票\s*[+＋]\s*/, '')
    .trim();
}

function buildFacts(a, card) {
  if (!card || !card.title || !Array.isArray(card.card)) return null;
  const ctx = regionContext(a);
  const title = cleanHtml(card.title);
  const core = coreName(a.name);
  const cardMap = new Map(card.card.map((c) => [cleanHtml(c.name), cleanHtml((c.value ?? []).join('；'))]));
  const addr = cardMap.get('地理位置') ?? '';
  const desc = cleanHtml(card.desc);

  // 词条匹配：标题或摘要含核心词，或地理位置落在所属省市
  const hay = `${title} ${desc} ${addr}`;
  const nameHit = core.length >= 2 && hay.includes(core);
  const regionHit = (ctx.city && hay.includes(strip(ctx.city)))
    || (ctx.province && hay.includes(strip(ctx.province)))
    || (ctx.district && hay.includes(strip(ctx.district)));
  if (!nameHit && !regionHit) return null;

  const practical = [];
  for (const label of FACT_LABELS) {
    const raw = cardMap.get(label);
    if (!raw) continue;
    let value = raw.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim();
    if (label === '景点级别') value = normalizeLevel(value);
    if (label === '门票价格') value = stripLabelPrefix(value, '门票');
    if (label === '开放时间') value = stripLabelPrefix(value, '开放时间');
    if (!value || value.length > 160) continue;
    practical.push({ label: LABEL_OUT[label] ?? label, value });
  }
  if (practical.filter((p) => p.label !== '位置').length === 0) return null;

  const lemmaId = card.newLemmaId ?? card.id;
  const baikeUrl = lemmaId
    ? `https://baike.baidu.com/item/${encodeURIComponent(title)}/${lemmaId}`
    : null;

  return { title, desc, practical, baikeUrl, matchedBy: nameHit ? 'name' : 'region' };
}

function factsParagraphs(practical) {
  const pick = (label) => practical.find((p) => p.label === label)?.value ?? '';
  const trim = (s) => s.replace(/[。；;]$/u, '').trim();
  const out = [];
  const line1 = [
    pick('开放时间') && `开放时间：${trim(pick('开放时间'))}`,
    pick('门票') && `门票：${trim(pick('门票'))}`,
    pick('建议游玩') && `建议游玩：${trim(pick('建议游玩'))}`,
    pick('景区级别') && `景区级别：${trim(pick('景区级别'))}`,
  ].filter(Boolean);
  if (line1.length) out.push(`${line1.join('；')}。`);
  const line2 = [
    pick('代表景点') && `代表景点有${trim(pick('代表景点'))}`,
    pick('气候') && `属${trim(pick('气候'))}`,
    pick('位置') && `位于${trim(pick('位置'))}`,
  ].filter(Boolean);
  if (line2.length) out.push(`${line2.join('；')}。`);
  if (out.length) out.push('以上信息据百度百科词条整理，票价与开放时间可能调整，出行前请以景区当日公告为准。');
  return out;
}

/* ---------------------------------------------------------------- 必应图片 */

const HOST_BLOCK = [
  '699pic', 'nximg', 'nipic', 'zcool', '58pic', 'huitu', 'veer', 'getimg', 'photophoto',
  'tukuppt', 'pikbest', 'lovepik', '51miz', 'stock', 'shutterstock', 'dreamstime', 'istock',
  'pixabay', 'pexels', 'unsplash', 'freepik', 'logo', 'favicon', 'avatar', 'iconfont',
  // UGC/图库常带平台水印，直接排除
  'toutiao', 'pstatp', 'byteimg', 'vcg.com', 'dfic', 'sucai', '51yuansu', 'zhitu',
  'vip.people.com.cn', 'peoplephoto', // 人民图片网：整组带"人民图片"水印
];
const HOST_TRUST = [
  'gov.cn', 'xinhuanet', 'news.cn', 'people.com.cn', 'cctv.com', 'chinadaily', 'china.com.cn',
  'chinanews', 'gmw.cn', 'ce.cn', 'thepaper.cn', 'huanqiu', 'ifeng.com',
  'mafengwo', 'ctrip', 'qunar', 'ly.com', 'lvmama', 'trip.com', 'baike',
];
const HOST_OK = [
  'sina', 'sohu', '163.com', 'qq.com', 'zhihu', 'douban', 'bilibili',
  'leju', 'ganji', 'dianping', 'meituan', 'xiaohongshu', 'weibo',
];

function hostOf(u) {
  try { return new URL(u).hostname.toLowerCase(); } catch { return ''; }
}
function scoreCandidate(c, core) {
  const host = hostOf(c.purl || c.murl);
  const title = c.t || '';
  let score = 0;
  if (HOST_BLOCK.some((b) => host.includes(b))) return -1;
  if (HOST_TRUST.some((b) => host.includes(b))) score += 80;
  else if (HOST_OK.some((b) => host.includes(b))) score += 25;
  else if (host.endsWith('.gov.cn') || host.endsWith('.org.cn')) score += 60;
  else score += 0;
  if (core && title.includes(core)) score += 35;
  else if (core && core.length >= 3 && title.includes(core.slice(0, 3))) score += 12;
  if (/景区|风景|风光|旅游|实景|俯瞰|门票|游玩攻略|摄影/.test(title)) score += 10;
  if (/地图|路线图|示意图|logo|标志|门票样张|海报|卡通|手绘/.test(title)) score -= 45;
  if ((c.first ?? 1) > 1) score -= 8; // 第二页结果整体更杂
  return score;
}

async function bingSearch(query, first) {
  const url = `https://cn.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=${first}&mkt=zh-CN`;
  const html = await fetchWithRetry(url, { timeout: 20000, headers: { Accept: 'text/html,application/xhtml+xml' } });
  const out = [];
  for (const m of html.match(/m="\{[\s\S]*?\}"/g) ?? []) {
    const body = m.slice(3, -1)
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
    try {
      const j = JSON.parse(body);
      if (j.murl) out.push({ murl: j.murl, purl: j.purl ?? '', t: cleanHtml(j.t ?? '') });
    } catch { /* 单条解析失败忽略 */ }
  }
  return out;
}

async function candidatesFor(a) {
  const cacheFile = join(CACHE_BING, `${a.id}.json`);
  const core = coreName(a.name);
  if (existsSync(cacheFile) && !QUERY_OVERRIDE) {
    // 打分规则可能调整，缓存结果重新计分后使用
    const cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
    return cached
      .map((c) => ({ ...c, score: scoreCandidate(c, core) }))
      .sort((x, y) => y.score - x.score);
  }
  const ctx = regionContext(a);
  const queries = QUERY_OVERRIDE ? [QUERY_OVERRIDE] : [
    `${a.name} ${strip(ctx.city)}`,
    `${core} 景区 实景`,
    `${core} ${strip(ctx.province)}`,
  ];
  const seen = new Set();
  const all = [];
  for (const q of queries) {
    for (const first of [1, 36]) {
      try {
        const list = await bingSearch(q, first);
        for (const c of list) {
          if (!c.murl || seen.has(c.murl)) continue;
          seen.add(c.murl);
          all.push({ ...c, first, score: scoreCandidate({ ...c, first }, core), query: q });
        }
      } catch { /* 该查询失败，继续下一个 */ }
      await sleep(150 + Math.random() * 250);
      if (all.filter((c) => c.score >= 55).length >= TARGET_IMAGES + 3) break;
    }
    if (all.filter((c) => c.score >= 55).length >= TARGET_IMAGES + 3) break;
  }
  const sorted = all.sort((x, y) => y.score - x.score).slice(0, 24);
  if (!QUERY_OVERRIDE) writeFileSync(cacheFile, JSON.stringify(sorted), 'utf8');
  return sorted;
}

/** 粗略识别地图/导览图/信息图：大面积低饱和亮色 + 整体低饱和 */
async function looksLikeFlatGraphic(buf) {
  try {
    const { data, info } = await sharp(buf).resize(80, 80, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
    const n = info.width * info.height;
    let light = 0, sat = 0;
    for (let i = 0; i < data.length; i += 3) {
      const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const s = mx === 0 ? 0 : (mx - mn) / mx;
      sat += s;
      if (mx > 0.82 && s < 0.12) light++;
    }
    return light / n > 0.32 && sat / n < 0.22;
  } catch {
    return false;
  }
}

/** 下载并校验一张图片，返回落盘信息或 null */
async function grabImage(cand, destFile) {
  let buf;
  try {
    buf = await fetchWithRetry(cand.murl, { timeout: 25000, binary: true, headers: { Referer: cand.purl || 'https://cn.bing.com/' } });
  } catch { return null; }
  if (!buf || buf.length < 25_000 || buf.length > 15_000_000) return null;
  let meta;
  try { meta = await sharp(buf).metadata(); } catch { return null; }
  const { width: w, height: h, format } = meta;
  if (!w || !h) return null;
  if (!['jpeg', 'jpg', 'png', 'webp', 'avif', 'heif'].includes(String(format))) return null;
  if (w < 720 || h < 480) return null; // 小图放进画廊会糊
  const ratio = w / h;
  if (ratio < 0.55 || ratio > 2.4) return null;
  if (await looksLikeFlatGraphic(buf)) return null; // 地图、导览图、文字海报一律不要
  const out = await sharp(buf)
    .rotate()
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer();
  writeFileSync(destFile, out);
  const m2 = await sharp(out).metadata();
  return { width: m2.width, height: m2.height, bytes: out.length, sha256: sha256(out) };
}

/* ---------------------------------------------------------------- 主流程 */

const attractions = JSON.parse(readFileSync(ATTRACTIONS, 'utf8'));
const patchFile = join(WORK, 'batches', 'patches.json');
const patches = existsSync(patchFile) ? JSON.parse(readFileSync(patchFile, 'utf8')) : {};

function savePatches() {
  writeFileSync(patchFile, JSON.stringify(patches, null, 1), 'utf8');
}

// --repair=blocked：把已采到但落在水印图库域名上的图片剔掉，后续按需补采
if (args.repair === 'blocked') {
  let pruned = 0, touched = 0;
  for (const [, p] of Object.entries(patches)) {
    if (!p.images?.length) continue;
    const keep = [];
    for (const im of p.images) {
      const host = hostOf(im.source?.url || im.url);
      if (HOST_BLOCK.some((b) => host.includes(b))) {
        const abs = join(ROOT, im.url.replace(/^\//, ''));
        if (existsSync(abs)) { try { unlinkSync(abs); } catch { /* 删不掉就留着，不影响主库 */ } }
        pruned++;
      } else keep.push(im);
    }
    if (keep.length !== p.images.length) touched++;
    if (keep.length) p.images = keep; else delete p.images;
  }
  savePatches();
  log(`repair：剔除水印源图片 ${pruned} 张，涉及 ${touched} 个景点`);
}

const patchImgs = (a) => patches[a.id]?.images?.length ?? 0;
const needFacts = (a) => MODE !== 'images' && (FORCE || !(a.detail?.practical?.length));
const needImages = (a) => MODE !== 'facts' && ((a.detail?.images ?? []).length + patchImgs(a)) < TARGET_IMAGES;

let targets = attractions.filter((a) => needFacts(a) || needImages(a));
if (ONLY_IDS) targets = targets.filter((a) => ONLY_IDS.has(a.id));
if (LIMIT > 0) targets = targets.slice(0, LIMIT);
log(`待处理 ${targets.length} / ${attractions.length}（mode=${MODE}，目标图 ${TARGET_IMAGES}）`);

let factsOk = 0, factsMiss = 0, imgOk = 0, imgMiss = 0, done = 0;

async function processOne(a) {
  const patch = patches[a.id] ?? { id: a.id, name: a.name };

  if (needFacts(a) && MODE !== 'images') {
    const card = await baikeCard(a);
    const facts = buildFacts(a, card);
    if (facts) {
      patch.practical = facts.practical;
      patch.practicalSource = {
        kind: 'baike',
        title: `百度百科 · ${facts.title}`,
        url: facts.baikeUrl ?? `https://baike.baidu.com/search?word=${encodeURIComponent(a.name)}`,
        accessed: TODAY,
      };
      patch.practicalParagraphs = factsParagraphs(facts.practical);
      patch.lemmaUrl = facts.baikeUrl;
      factsOk++;
    } else {
      factsMiss++;
    }
  }

  if (needImages(a) && MODE !== 'facts') {
    const baseCount = (a.detail?.images ?? []).length;
    const existing = baseCount + (patch.images?.length ?? 0);
    const want = Math.max(0, TARGET_IMAGES - existing);
    if (want > 0) {
      const cands = await candidatesFor(a);
      const dir = join(MEDIA, a.id);
      mkdirSync(dir, { recursive: true });
      const usedHash = new Set();
      const perPage = new Map();
      const added = [];
      // 序号取现有最大编号 +1，避免与已存在的 /{id}-N.jpeg 撞名
      const usedSeq = [...(a.detail?.images ?? []), ...(patch.images ?? [])]
        .map((i) => Number(String(i.url).match(/-(\d+)\.[a-z]+$/i)?.[1] ?? 0))
        .filter((n) => Number.isFinite(n));
      let seq = (usedSeq.length ? Math.max(...usedSeq) : 0) + 1;
      // 先取高分候选，不够再放宽；同一来源页最多取 2 张，避免整页复制
      const picks = [...cands.filter((c) => c.score >= 55), ...cands.filter((c) => c.score >= 30 && c.score < 55)];
      for (const c of picks) {
        if (added.length >= want) break;
        const key = c.purl || c.murl;
        if ((perPage.get(key) ?? 0) >= 1) continue;
        const dest = join(dir, `${a.id}-${seq}.jpeg`);
        let info = null;
        if (existsSync(dest)) {
          const meta = await sharp(dest).metadata();
          // 已有文件也要过一遍图形过滤，避免复用之前误采的地图/海报
          if (!(await looksLikeFlatGraphic(readFileSync(dest)))) {
            info = { width: meta.width, height: meta.height, bytes: 0, sha256: '' };
          }
        }
        if (!info) info = await grabImage(c, dest);
        if (!info) continue;
        if (info.sha256 && usedHash.has(info.sha256)) continue;
        if (info.sha256) usedHash.add(info.sha256);
        perPage.set(key, (perPage.get(key) ?? 0) + 1);
        added.push({
          url: `/media/attractions/${a.id}/${a.id}-${seq}.jpeg`,
          alt: `${a.name}实景照片`,
          source: {
            kind: 'media',
            title: `${(c.t || a.name).slice(0, 70)}（${hostOf(c.purl || c.murl)}）`,
            url: c.purl || c.murl,
            accessed: TODAY,
          },
          // 原本无图的景点，第一张补图充当主图；其余只进画廊
          isHero: baseCount === 0 && added.length === 0,
          width: info.width,
          height: info.height,
        });
        seq++;
        await sleep(120);
      }
      if (added.length) {
        patch.images = [...(patch.images ?? []), ...added];
        imgOk += added.length;
      } else {
        imgMiss++;
      }
    }
  }

  if (patch.practical || patch.images) patches[a.id] = patch;
  done++;
  if (done % 10 === 0) {
    savePatches();
    log(`进度 ${done}/${targets.length}｜百科命中 ${factsOk} 未命中 ${factsMiss}｜新增图 ${imgOk} 图失败 ${imgMiss}`);
  }
}

async function pool(items, worker, size) {
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) {
      const cur = items[i++];
      try { await worker(cur); } catch (e) { log(`失败 ${cur.id}：${e.message}`); }
      await sleep(180 + Math.random() * 320);
    }
  }));
}

await pool(targets, processOne, CONCURRENCY);
savePatches();
log(`完成：百科命中 ${factsOk} / 未命中 ${factsMiss}；新增图片 ${imgOk} 张，图片失败 ${imgMiss}；补丁 ${Object.keys(patches).length} 条`);
