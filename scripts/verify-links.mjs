/**
 * 外链体检：把景点库里的官网、百科、参考来源、图片来源、视频链接逐条请求一遍。
 *
 * 分类：
 *   ok        2xx
 *   redirect  3xx 且最终 2xx（记录 finalUrl）
 *   blocked   401/403/405/418/429/451 —— 站点反爬或地区限制，链接本身不一定坏
 *   dead      400/404/410/5xx 重试仍失败、DNS 失败、连接被拒
 *   timeout   超时
 *
 * 只读，不改数据。结果写 data/attractions/enrichment/reports/link-report.json
 * 运行：node scripts/verify-links.mjs [--limit=200] [--kind=official,wiki]
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const OUT = join(ROOT, 'data', 'attractions', 'enrichment', 'reports', 'link-report.json');

const args = Object.fromEntries(process.argv.slice(2).map((s) => {
  const m = s.match(/^--([^=]+)=?(.*)$/);
  return m ? [m[1], m[2] === '' ? 'true' : m[2]] : [s, 'true'];
}));
const LIMIT = Number(args.limit ?? 0);
const KINDS = args.kind ? new Set(String(args.kind).split(',')) : null;
const CONCURRENCY = Number(args.concurrency ?? 8);

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const arr = JSON.parse(readFileSync(FILE, 'utf8'));
const inv = new Map();
const add = (u, kind, ctx) => {
  if (!u || !/^https?:\/\//i.test(u)) return;
  const key = u.split('#')[0];
  if (!inv.has(key)) inv.set(key, { url: key, kinds: new Set(), ids: new Set() });
  inv.get(key).kinds.add(kind);
  inv.get(key).ids.add(ctx);
};
for (const a of arr) {
  add(a.detail?.officialUrl, 'official', a.id);
  add(a.detail?.wikiUrl, 'wiki', a.id);
  for (const r of a.detail?.references ?? []) add(r.url, 'ref', a.id);
  for (const i of a.detail?.images ?? []) add(i.source?.url, 'imgsrc', a.id);
  for (const v of a.detail?.videos ?? []) add(v.url, 'video', a.id);
}

let targets = [...inv.values()].map((v) => ({ url: v.url, kinds: [...v.kinds], ids: [...v.ids].slice(0, 3) }));
if (KINDS) targets = targets.filter((t) => t.kinds.some((k) => KINDS.has(k)));
if (LIMIT > 0) targets = targets.slice(0, LIMIT);
console.log(`待检链接 ${targets.length}`);

/** 先 HEAD，失败再用 Range GET（不少站点 HEAD 返回 403/405） */
async function probe(url) {
  const tryFetch = async (method) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 9000);
    try {
      const res = await fetch(url, {
        method,
        redirect: 'follow',
        signal: ctl.signal,
        headers: {
          'User-Agent': UA,
          'Accept-Language': 'zh-CN,zh;q=0.9',
          ...(method === 'GET' ? { Range: 'bytes=0-1024' } : {}),
        },
      });
      return { status: res.status, finalUrl: res.url };
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    let r = await tryFetch('HEAD');
    if (r.status === 403 || r.status === 405 || r.status === 400 || r.status === 501) {
      r = await tryFetch('GET');
    }
    return r;
  } catch (e) {
    return { status: 0, error: e.name === 'AbortError' ? 'timeout' : (e.message || 'error') };
  }
}

function classify(r) {
  if (r.status >= 200 && r.status < 300) return 'ok';
  if (r.status === 0) return r.error === 'timeout' ? 'timeout' : 'dead';
  if ([401, 403, 405, 418, 429, 451].includes(r.status)) return 'blocked';
  if (r.status === 404 || r.status === 410 || r.status === 400) return 'dead';
  if (r.status >= 500) return 'dead';
  if (r.status >= 300 && r.status < 400) return 'ok';
  return 'unknown';
}

const results = new Map();
let i = 0, done = 0;
const stat = {};
async function worker() {
  while (i < targets.length) {
    const t = targets[i++];
    let r = await probe(t.url);
    let verdict = classify(r);
    if (verdict === 'dead' && r.status >= 500) {
      await sleep(800);
      r = await probe(t.url);
      verdict = classify(r);
    }
    stat[verdict] = (stat[verdict] ?? 0) + 1;
    results.set(t.url, { ...t, verdict, status: r.status, finalUrl: r.finalUrl ?? t.url, error: r.error });
    done++;
    if (done % 100 === 0) console.log(`进度 ${done}/${targets.length}`, JSON.stringify(stat));
    await sleep(60 + Math.random() * 120);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

// 合并历史结果，支持分批跑
let prev = [];
if (existsSync(OUT)) {
  try { prev = JSON.parse(readFileSync(OUT, 'utf8')).results ?? []; } catch { prev = []; }
}
const merged = new Map(prev.map((x) => [x.url, x]));
for (const [u, v] of results) merged.set(u, v);
const all = [...merged.values()];

const byVerdict = {};
const byHostDead = {};
for (const x of all) {
  byVerdict[x.verdict] = (byVerdict[x.verdict] ?? 0) + 1;
  if (x.verdict === 'dead' || x.verdict === 'timeout') {
    try { const h = new URL(x.url).hostname; byHostDead[h] = (byHostDead[h] ?? 0) + 1; } catch { /* 忽略坏 URL */ }
  }
}
writeFileSync(OUT, JSON.stringify({
  checkedAt: new Date().toISOString(),
  total: all.length,
  byVerdict,
  deadByHost: Object.entries(byHostDead).sort((a, b) => b[1] - a[1]).slice(0, 40),
  results: all,
}, null, 1), 'utf8');

console.log('完成', JSON.stringify(byVerdict));
console.log('失效最多域名：', Object.entries(byHostDead).sort((a, b) => b[1] - a[1]).slice(0, 10));
