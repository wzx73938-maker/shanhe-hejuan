/**
 * 真实景点图片采集 —— Wikimedia Commons（开放许可照片，非 AI 生成）【并发+UA版】
 *
 * 名单：所有无图景点。流程：Commons API 搜索 → 过滤许可（CC0 / CC BY / CC BY-SA /
 * Public domain，排除 NC）→ 下载 960px 缩略图到 data/media/attractions/ →
 * 写回 detail.images + references。
 * 网络策略：合规 User-Agent + 失败退避重试 + 4 路并发 + 请求间隔，规避限流。
 * 幂等：已有图片的景点/文件跳过。
 *
 * 运行：node scripts/fetch-wikimedia-images.mjs
 */
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPhotoCandidate } from './lib/photo-candidate.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const ATTRACTIONS_FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const MEDIA_DIR = join(ROOT, 'data', 'media', 'attractions');
const API = 'https://commons.wikimedia.org/w/api.php';
const TODAY = new Date().toISOString().slice(0, 10);
const CONCURRENCY = 4;
const UA = 'TravelMap/1.0 (offline travel guide; local data enrichment)';

mkdirSync(MEDIA_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 带 UA + 退避重试的请求（429/5xx/网络错误重试） */
async function fetchUA(url, { timeout = 25000, retries = 4 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(timeout),
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        await sleep(1800 * (i + 1));
        continue;
      }
      return res;
    } catch (e) {
      lastErr = e;
      await sleep(1500 * (i + 1));
    }
  }
  throw lastErr;
}

/** 人工精选搜索词（按景点名覆盖，优先于名称变体；用于难命中景点） */
const CURATED_TERMS = {
  '花明楼刘少奇故里': '刘少奇故居',
  '德天跨国瀑布': '德天瀑布',
  '延安革命纪念地': '宝塔山',
  '张掖七彩丹霞': '七彩丹霞',
  '门源百里油菜花海': '门源油菜花',
  '喀纳斯': '喀纳斯湖',
  '那拉提草原': '那拉提',
  '太鲁阁峡谷': '太鲁阁',
  '多伦湖': '多伦湖',
  '五营国家森林公园': '五营',
  '甪直古镇': '甪直',
  '溱湖国家湿地公园': '溱湖',
  '俞源太极星象村': '俞源',
  '松阳古村落群（杨家堂）': '松阳',
  '槟榔谷黎苗文化旅游区': '槟榔谷',
  '鲁朗林海': '鲁朗',
  '库木塔格沙漠': '库木塔格',
  '平溪线铁道（十分）': '平溪线',
  '博鳌亚洲论坛永久会址': '博鳌',
  '文成公主实景剧场': '文成公主',
  '驳二艺术特区': '驳二',
  '怪兽大厦（鲗鱼涌）': '怪兽大厦',
  '海埂大坝': '海埂',
  '太古里（春熙路）': '远洋太古里',
  '斗南花市': '斗南',
  '中环涂鸦街': '涂鸦街',
  '渔人码头': '渔人码头',
};

/** 许可白名单：允许 CC0 / CC BY / CC BY-SA / Public domain；排除 NC（非商业） */
function licenseAllowed(shortName = '') {
  const s = shortName.toLowerCase();
  if (!s) return false;
  if (s.includes('nc')) return false;
  return s.includes('cc0') || s.includes('cc by') || s.includes('public domain') || s.includes(' pd') || s.includes('pd');
}

/** 名称变体：原名 → 去 ·/括号 后缀 → 逐级去掉 公园/景区/博物馆 等通用词尾 */
function nameVariants(name) {
  const dropTail = (s) => s.replace(/·.*$|（.*$|\(.*$/, '').trim();
  const stripKind = (s) =>
    s.replace(/风景名胜区$|旅游景区$|旅游区$|国家森林公园$|国家地质公园$|国家级自然保护区$|遗址公园$|历史文化街区$|古镇$|古村$|公园$|景区$|遗址$|博物馆$|纪念馆$|故居$|博物院$|街区$|度假区$|生态旅游区$|山$/, '').trim();
  const out = [];
  const push = (v) => { if (v && v.length >= 2 && !out.includes(v)) out.push(v); };
  push(name);
  const t1 = dropTail(name);
  push(t1);
  const t2 = stripKind(name);
  push(t2);
  const t3 = stripKind(t1);
  push(t3);
  return out;
}

async function searchImage(name) {
  // 人工精选词优先
  const sources = CURATED_TERMS[name] ? [CURATED_TERMS[name], ...nameVariants(name)] : nameVariants(name);
  for (const v of sources) {
    // 变体 A：filetype 过滤；变体 B：纯文件名空间搜索（规避过滤偶发漏检）
    for (const q of [`filetype:bitmap ${v}`, v]) {
      const params = new URLSearchParams({
        action: 'query',
        generator: 'search',
        gsrsearch: q,
        gsrnamespace: '6',
        gsrlimit: '10',
        prop: 'imageinfo',
        iiprop: 'url|extmetadata|mime|mediatype',
        iiurlwidth: '960',
        format: 'json',
        origin: '*',
      });
      try {
        const res = await fetchUA(`${API}?${params}`);
        const d = await res.json();
        const pages = d?.query?.pages ?? {};
        const out = [];
        for (const p of Object.values(pages)) {
          const ii = p.imageinfo?.[0];
          if (!ii?.thumburl) continue;
          if (!isPhotoCandidate({ title: p.title, ...ii })) continue;
          const em = ii.extmetadata ?? {};
          const lic = em.LicenseShortName?.value ?? '';
          const artist = (em.Artist?.value ?? '').replace(/<[^>]+>/g, '').trim().slice(0, 120);
          if (!licenseAllowed(lic)) continue;
          out.push({ title: p.title, url: ii.thumburl, lic, artist, page: ii.descriptionurl ?? '' });
        }
        if (out.length > 0) return out;
      } catch {
        /* 该查询失败，尝试下一变体 */
      }
    }
  }
  return [];
}

/** 兜底：中文维基百科词条首图（真实照片，许可见原页；逐级试名称变体） */
async function wikiLeadImage(name) {
  for (const v of nameVariants(name)) {
    try {
      const s = await fetchUA(
        `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(v)}&srlimit=1&format=json&origin=*`,
        { timeout: 15000 },
      ).then((r) => r.json());
      const title = s?.query?.search?.[0]?.title;
      if (!title) continue;
      const pi = await fetchUA(
        `https://zh.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(title)}&prop=pageimages&piprop=thumbnail|name|original&pithumbsize=960&format=json&origin=*`,
        { timeout: 15000 },
      ).then((r) => r.json());
      const pages = pi?.query?.pages ?? {};
      const page = Object.values(pages)[0];
      const thumb = page?.thumbnail?.source;
      if (!thumb) continue;
      if (!isPhotoCandidate({ title: page?.pageimage, url: page?.original?.source, thumburl: thumb })) continue;
      return { title: `维基百科 · ${title}`, url: thumb, lic: 'Wikipedia（许可见原页）', artist: '', page: `https://zh.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}` };
    } catch {
      /* 尝试下一变体 */
    }
  }
  return null;
}

const attractions = JSON.parse(readFileSync(ATTRACTIONS_FILE, 'utf-8'));
/** 待配图：无图，或主图仍是 AI 示意图（/attractions-ai/）→ 用 Commons 真实照片替换 */
const isAiHero = (a) => {
  const imgs = a.detail?.images ?? [];
  const hero = imgs.find((i) => i.isHero) ?? imgs[0];
  return Boolean(hero && typeof hero.url === 'string' && hero.url.includes('/attractions-ai/'));
};
const targets = attractions.filter((a) => (a.detail?.images ?? []).length === 0 || isAiHero(a));
console.log(`待配图景点：${targets.length}（并发 ${CONCURRENCY}，含 AI 示意图替换）`);

let ok = 0, fail = 0;
const failures = [];
/** 处理单个景点 */
async function processOne(a) {
  const imgs = a.detail?.images ?? [];
  if (imgs.length > 0 && !isAiHero(a)) return; // 已有真实图，幂等跳过
  let img = (await searchImage(a.name))[0] ?? null;
  if (!img) img = await wikiLeadImage(a.name);
  if (!img) { fail++; failures.push(a.name); return; }

  const file = join(MEDIA_DIR, `${a.id}-1.jpg`);
  if (!existsSync(file)) {
    try {
      const r = await fetchUA(img.url, { timeout: 25000 });
      writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    } catch {
      fail++;
      failures.push(a.name);
      return;
    }
    await sleep(80);
  }
  const source = { kind: 'wiki', title: `Wikimedia/维基 · ${img.artist ? img.artist + ' · ' : ''}${img.lic}`, url: img.page || img.url, accessed: TODAY };
  // AI 示意图降级为非主图（保留兜底展示），真实照片置顶为主图
  if (a.detail?.images) {
    for (const im of a.detail.images) {
      if (typeof im.url === 'string' && im.url.includes('/attractions-ai/')) im.isHero = false;
    }
  }
  a.detail.images = [
    { url: `/media/attractions/${a.id}-1.jpg`, alt: a.name, source, isHero: true },
    ...(a.detail.images ?? []),
  ];
  if (!a.detail.references.some((r) => r.url === source.url)) {
    a.detail.references.push(source);
  }
  ok++;
}

/** 通用并发池（带请求间隔抖动，规避限流） */
async function pool(items, worker, size) {
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      const cur = i++;
      await worker(items[cur]);
      if ((ok + fail) % 25 === 0) console.log(`进度：${ok + fail}/${items.length}（成功 ${ok}）`);
      await sleep(120 + Math.random() * 200);
    }
  };
  await Promise.all(Array.from({ length: size }, run));
}

await pool(targets, processOne, CONCURRENCY);
writeFileSync(ATTRACTIONS_FILE, JSON.stringify(attractions, null, 1), 'utf-8');
console.log(`完成：成功 ${ok}，失败 ${fail}`);
if (failures.length > 0) console.log(`失败名单（${failures.length}）：${failures.slice(0, 30).join('、')}${failures.length > 30 ? '…' : ''}`);
