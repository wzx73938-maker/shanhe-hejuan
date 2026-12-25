/**
 * 找回可用官网：为缺少 officialUrl 的景点检索并验证官方网站。
 *
 * 判定从严：
 *   1. 必应检索「景点名 官网 / 官方网站」，只看前 8 条；
 *   2. 域名必须是 .gov.cn 或页面标题/摘要含「官网」「官方网站」「旅游网」；
 *   3. 实际请求页面必须 200，且正文包含景点名核心词；
 *   4. 同一域名最多挂 3 个景点，避免把门户首页当官网。
 *
 * 只补不改：已有 officialUrl 的不动。运行：node scripts/find-official-sites.mjs [--dry] [--limit=50]
 */
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const OUT = join(ROOT, 'data', 'attractions', 'enrichment', 'reports', 'official-site-recovery.json');
const DRY = process.argv.includes('--dry');
const LIMIT = Number((process.argv.find((s) => s.startsWith('--limit=')) ?? '').split('=')[1] ?? 0);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const db = JSON.parse(readFileSync(FILE, 'utf8'));
let targets = db.filter((a) => !a.detail?.officialUrl);
if (LIMIT > 0) targets = targets.slice(0, LIMIT);
console.log('待找回官网', targets.length);

const HOST_BLOCK = ['baike.baidu', 'wikipedia', 'qunar', 'ctrip', 'mafengwo', 'dianping', 'meituan', 'xiaohongshu', 'douyin', 'sohu', 'sina', '163.com', 'qq.com', 'toutiao', 'zhihu', 'bilibili', 'amap', 'baidu.com'];

async function bingSearch(q) {
  const u = `https://cn.bing.com/search?q=${encodeURIComponent(q)}&setlang=zh-CN&ensearch=0`;
  const html = await (await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9' }, signal: AbortSignal.timeout(15000) })).text();
  const out = [];
  for (const m of html.matchAll(/<li class="b_algo"[\s\S]*?<h2[^>]*><a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    out.push({ url: m[1], title: m[2].replace(/<[^>]+>/g, '').trim() });
  }
  return out;
}

async function pageOk(url, core) {
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return false;
    const html = await res.text();
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, '');
    return text.includes(core);
  } catch {
    return false;
  }
}

const recovered = [];
const hostCount = new Map();
for (const a of targets) {
  const core = a.name.replace(/[（(].*?[)）]/g, '').replace(/(风景区|景区|旅游区|古镇|古城|博物馆|博物院|公园|自然保护区)$/u, '').slice(0, 6);
  let picked = null;
  try {
    const results = await bingSearch(`${a.name} 官网`);
    for (const r of results.slice(0, 8)) {
      let host = '';
      try { host = new URL(r.url).hostname; } catch { continue; }
      if (HOST_BLOCK.some((b) => host.includes(b))) continue;
      if (!/(\.gov\.cn|\.org\.cn|\.com\.cn|\.cn|\.com)$/.test(host)) continue;
      if ((hostCount.get(host) ?? 0) >= 3) continue;
      const trusted = host.endsWith('.gov.cn') || /官网|官方网站|旅游网|景区/.test(r.title);
      if (!trusted) continue;
      if (!(await pageOk(r.url, core))) continue;
      picked = { url: r.url, title: r.title, host };
      break;
    }
  } catch { /* 检索失败跳过 */ }

  if (picked) {
    hostCount.set(picked.host, (hostCount.get(picked.host) ?? 0) + 1);
    a.detail.officialUrl = picked.url;
    recovered.push({ id: a.id, name: a.name, url: picked.url, title: picked.title });
    console.log('✔', a.name, '→', picked.url);
  } else {
    console.log('×', a.name);
  }
  await sleep(250 + Math.random() * 250);
}

writeFileSync(OUT, JSON.stringify({ recoveredAt: new Date().toISOString(), count: recovered.length, entries: recovered }, null, 1), 'utf8');
if (DRY) { console.log('DRY 找回', recovered.length); process.exit(0); }
if (recovered.length === 0) process.exit(0);
const backupDir = join(ROOT, 'data', 'attractions', 'enrichment', 'backup');
mkdirSync(backupDir, { recursive: true });
writeFileSync(join(backupDir, `attractions-before-official-${Date.now()}.json`), readFileSync(FILE, 'utf8'));
const tmp = `${FILE}.tmp-${process.pid}`;
writeFileSync(tmp, JSON.stringify(db, null, 1), 'utf8');
renameSync(tmp, FILE);
console.log('找回官网', recovered.length);
