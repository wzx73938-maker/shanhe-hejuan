/**
 * 省级代表图片采集 —— Wikimedia Commons（开放许可真实照片，非 AI 生成）【并发版】
 *
 * 每省 2 张：按人工策划的关键词（该省最知名地标/景色，客观契合）搜索，
 * 过滤许可（CC0 / CC BY / CC BY-SA / Public domain，排除 NC）→
 * 下载 960px 缩略图到 data/media/provinces/ → 写 data/regions/province-images.json
 * （build-province-info.mjs 读取并注入省级面板）。6 路并发，幂等。
 *
 * 运行：node scripts/fetch-province-images.mjs [省adcode...]
 */
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPhotoCandidate } from './lib/photo-candidate.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const MEDIA_DIR = join(ROOT, 'data', 'media', 'provinces');
const OUT_FILE = join(ROOT, 'data', 'regions', 'province-images.json');
const API = 'https://commons.wikimedia.org/w/api.php';
const TODAY = new Date().toISOString().slice(0, 10);
const CONCURRENCY = 4;
const UA = 'TravelMap/1.0 (offline travel guide; local data enrichment)';

mkdirSync(MEDIA_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 带 UA + 退避重试的请求（429/5xx/网络错误重试） */
async function fetchUA(url, { timeout = 20000, retries = 2 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(timeout),
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        await sleep(1500 * (i + 1));
        continue;
      }
      return res;
    } catch (e) {
      lastErr = e;
      await sleep(1200 * (i + 1));
    }
  }
  throw lastErr;
}

/** 许可白名单：允许 CC0 / CC BY / CC BY-SA / Public domain；排除 NC（非商业） */
function licenseAllowed(shortName = '') {
  const s = shortName.toLowerCase();
  if (!s) return false;
  if (s.includes('nc')) return false;
  return s.includes('cc0') || s.includes('cc by') || s.includes('public domain') || s.includes(' pd') || s.includes('pd');
}

/** 每省 2 个关键词（省 adcode → [主图关键词, 第二张关键词]） */
const TERMS = {
  '110000': ['故宫', '八达岭长城'],
  '120000': ['天津之眼', '天津五大道'],
  '130000': ['承德避暑山庄', '山海关'],
  '140000': ['平遥古城', '五台山'],
  '150000': ['呼伦贝尔草原', '额济纳胡杨林'],
  '210000': ['大连星海广场', '沈阳故宫'],
  '220000': ['长白山天池', '吉林雾凇'],
  '230000': ['哈尔滨圣索菲亚教堂', '五大连池'],
  '310000': ['上海外滩', '上海东方明珠'],
  '320000': ['苏州拙政园', '南京中山陵'],
  '330000': ['杭州西湖', '乌镇'],
  '340000': ['黄山', '宏村'],
  '350000': ['厦门鼓浪屿', '武夷山'],
  '360000': ['庐山', '婺源'],
  '370000': ['泰山', '青岛栈桥'],
  '410000': ['嵩山少林寺', '洛阳龙门石窟'],
  '420000': ['武汉黄鹤楼', '武当山'],
  '430000': ['张家界', '岳阳楼'],
  '440000': ['广州塔', '丹霞山'],
  '450000': ['桂林漓江', '德天瀑布'],
  '460000': ['三亚亚龙湾', '海南天涯海角'],
  '500000': ['重庆洪崖洞', '长江三峡'],
  '510000': ['九寨沟', '峨眉山'],
  '520000': ['黄果树瀑布', '西江千户苗寨'],
  '530000': ['丽江古城', '大理洱海'],
  '540000': ['布达拉宫', '纳木错'],
  '610000': ['秦始皇兵马俑', '华山'],
  '620000': ['敦煌莫高窟', '张掖七彩丹霞'],
  '630000': ['青海湖', '茶卡盐湖'],
  '640000': ['中卫沙坡头', '西夏王陵'],
  '650000': ['天山天池', '喀纳斯湖'],
  '710000': ['台北101', '日月潭'],
  '810000': ['香港维多利亚港', '香港太平山'],
  '820000': ['澳门大三巴牌坊', '澳门旅游塔'],
};

/** 中文维基百科词条首图兜底（真实照片，许可见原页） */
async function wikiLeadImage(name) {
  try {
    const s = await fetchUA(
      `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(name)}&srlimit=1&format=json&origin=*`,
      { timeout: 15000 },
    ).then((r) => r.json());
    const title = s?.query?.search?.[0]?.title;
    if (!title) return null;
    const pi = await fetchUA(
      `https://zh.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(title)}&prop=pageimages&piprop=thumbnail|name|original&pithumbsize=960&format=json&origin=*`,
      { timeout: 15000 },
    ).then((r) => r.json());
    const pages = pi?.query?.pages ?? {};
    const page = Object.values(pages)[0];
    const thumb = page?.thumbnail?.source;
    if (!thumb) return null;
    if (!isPhotoCandidate({ title: page?.pageimage, url: page?.original?.source, thumburl: thumb })) return null;
    return { title: `维基百科 · ${title}`, url: thumb, lic: 'Wikipedia（许可见原页）', artist: '', page: `https://zh.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}` };
  } catch {
    return null;
  }
}

async function searchImage(term) {
  // 变体 1：filetype 过滤；变体 2：纯文件名空间搜索（规避个别关键词的过滤问题）
  const queries = [`filetype:bitmap ${term}`, term];
  for (const q of queries) {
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
      /* 尝试下一变体 */
    }
  }
  return [];
}

/** 省份名 → 展示 alt */
const PROV_NAMES = {
  '110000': '北京市', '120000': '天津市', '130000': '河北省', '140000': '山西省',
  '150000': '内蒙古自治区', '210000': '辽宁省', '220000': '吉林省', '230000': '黑龙江省',
  '310000': '上海市', '320000': '江苏省', '330000': '浙江省', '340000': '安徽省',
  '350000': '福建省', '360000': '江西省', '370000': '山东省', '410000': '河南省',
  '420000': '湖北省', '430000': '湖南省', '440000': '广东省', '450000': '广西壮族自治区',
  '460000': '海南省', '500000': '重庆市', '510000': '四川省', '520000': '贵州省',
  '530000': '云南省', '540000': '西藏自治区', '610000': '陕西省', '620000': '甘肃省',
  '630000': '青海省', '640000': '宁夏回族自治区', '650000': '新疆维吾尔自治区',
  '710000': '台湾省', '810000': '香港特别行政区', '820000': '澳门特别行政区',
};

const args = process.argv.slice(2);
const targets = args.length > 0 ? args : Object.keys(TERMS);

/** 处理单个省（返回该省图片数组） */
async function processProvince(adcode) {
  const terms = TERMS[adcode] ?? [];
  const name = PROV_NAMES[adcode] ?? adcode;
  if (terms.length === 0) return { adcode, name, images: [] };

  const images = [];
  let idx = 0;
  for (const term of terms) {
    idx++;
    let img = (await searchImage(term))[0] ?? null;
    if (!img) img = await wikiLeadImage(term);
    if (!img) { console.warn(`  ${name} 「${term}」未找到合规图`); continue; }

    const file = join(MEDIA_DIR, `${adcode}-${idx}.jpg`);
    if (!existsSync(file)) {
      try {
        const r = await fetchUA(img.url, { timeout: 25000 });
        writeFileSync(file, Buffer.from(await r.arrayBuffer()));
        await sleep(80);
      } catch {
        console.warn(`  ${name} 「${term}」下载异常`);
        continue;
      }
    }
    images.push({
      url: `/media/provinces/${adcode}-${idx}.jpg`,
      alt: `${name} · ${term}`,
      source: {
        kind: 'wiki',
        title: `Wikimedia/维基 · ${img.artist ? img.artist + ' · ' : ''}${img.lic}`,
        url: img.page || img.url,
        accessed: TODAY,
      },
      isHero: idx === 1,
    });
  }
  return { adcode, name, images };
}

/** 通用并发池（带请求间隔抖动，规避限流） */
async function pool(items, worker, size) {
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      const cur = i++;
      await worker(items[cur]);
      await sleep(150 + Math.random() * 250);
    }
  };
  await Promise.all(Array.from({ length: size }, run));
}

// 合并旧结果：本轮未覆盖/未找到的，保留旧条目（文件已存在但搜索偶发失败的场景）
const old = existsSync(OUT_FILE) ? JSON.parse(readFileSync(OUT_FILE, 'utf-8')) : {};
const result = { ...old };
let ok = 0;
await pool(targets, async (adcode) => {
  const r = await processProvince(adcode);
  if (r.images.length > 0) {
    const prev = old[adcode] ?? [];
    // 旧条目中未被本轮覆盖的保留（避免搜索偶发失败丢失既有成果）
    const merged = [...prev.filter((o) => !r.images.some((n) => n.url === o.url)), ...r.images];
    result[adcode] = merged;
    ok += r.images.length;
  }
  console.log(`${r.name}: ${r.images.length}/2 张（累计 ${result[adcode]?.length ?? 0}）`);
}, CONCURRENCY);

writeFileSync(OUT_FILE, JSON.stringify(result, null, 1), 'utf-8');
const missing = Object.keys(TERMS).filter((k) => !result[k]);
console.log(`\n完成：成功 ${ok} 张，覆盖 ${Object.keys(result).length}/34 省`);
if (missing.length > 0) console.log(`缺图省：${missing.map((k) => PROV_NAMES[k]).join('、')}`);
