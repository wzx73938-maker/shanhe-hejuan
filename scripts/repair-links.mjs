/**
 * 外链修复：按 link-report.json 的结果清理失效链接，并补齐可用的百科词条/官网。
 *
 * 规则：
 *   dead 的 officialUrl   → 删除（详情页不再显示「官方网站」）
 *   dead 的 wikiUrl       → 先试 baike 词条（去 id 的 /item/{词条}），再退回站内搜索
 *   dead 的 references    → 删除
 *   blocked / timeout     → 保留（多为反爬或地区网络限制，浏览器可打开）
 *   仍是搜索页的 wikiUrl  → 用百科名片接口解析成词条页
 *
 * 只读报告、只改主库；写前备份，幂等。
 * 运行：node scripts/repair-links.mjs [--dry]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const FILE = join(ROOT, 'data', 'attractions', 'attractions.json');
const REPORT = join(ROOT, 'data', 'attractions', 'enrichment', 'reports', 'link-report.json');
const DRY = process.argv.includes('--dry');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const TODAY = new Date().toISOString().slice(0, 10);

const db = JSON.parse(readFileSync(FILE, 'utf8'));
const report = JSON.parse(readFileSync(REPORT, 'utf8'));
const verdict = new Map(report.results.map((r) => [r.url, r.verdict]));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (u) => (u || '').split('#')[0];

async function headOk(url) {
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'follow', headers: { 'User-Agent': UA, Range: 'bytes=0-256' }, signal: AbortSignal.timeout(12000) });
    return res.status >= 200 && res.status < 400;
  } catch {
    return false;
  }
}

/** 用百科名片接口把景点名解析成词条页（标题+lemma id） */
async function resolveBaike(name) {
  const queries = [name, name.replace(/(风景区|景区|旅游区|古镇|古城|博物馆|博物院|公园)$/u, '').trim()];
  for (const q of [...new Set(queries)].filter((x) => x && x.length >= 2)) {
    try {
      const u = `https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?scope=103&format=json&appid=379020&bk_key=${encodeURIComponent(q)}&bk_length=200`;
      const j = await (await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) })).json();
      if (!j?.title) continue;
      const title = String(j.title).replace(/<[^>]+>/g, '').trim();
      const id = j.newLemmaId ?? j.id;
      if (!title || !id) continue;
      const core = q.replace(/[（(].*?[)）]/g, '').slice(0, 4);
      if (!title.includes(core) && !core.includes(title.slice(0, 3))) continue;
      return `https://baike.baidu.com/item/${encodeURIComponent(title)}/${id}`;
    } catch { /* 试下一个查询词 */ }
    await sleep(150);
  }
  return null;
}

let removedOfficial = 0, removedRefs = 0, fixedWiki = 0, upgradedWiki = 0, kept = 0;
const unresolved = [];

for (const a of db) {
  const d = a.detail;
  if (!d) continue;

  // 1) 官网
  if (d.officialUrl && ['dead', 'timeout'].includes(verdict.get(norm(d.officialUrl)))) {
    // timeout 的再确认一次，避免因临时网络问题误删
    const ok = await headOk(d.officialUrl);
    if (!ok) { d.officialUrl = undefined; removedOfficial++; } else kept++;
  }

  // 2) 百科词条
  if (d.wikiUrl) {
    const v = verdict.get(norm(d.wikiUrl));
    const isBaike = d.wikiUrl.includes('baike.baidu.com');
    const isSearch = /[?&](word|search|query)=/.test(d.wikiUrl);
    if (v === 'dead' || (isBaike && isSearch)) {
      // 词条 id 失效时先退回「只带词条名」的地址，百科会按标题重定向
      const stripped = d.wikiUrl.replace(/(\/item\/[^/?#]+)\/\d+/, '$1');
      if (v === 'dead' && stripped !== d.wikiUrl) {
        d.wikiUrl = stripped;
        fixedWiki++;
        continue;
      }
      const url = await resolveBaike(a.name);
      if (url) {
        if (v === 'dead') fixedWiki++; else upgradedWiki++;
        d.wikiUrl = url;
      } else if (v === 'dead') {
        d.wikiUrl = `https://baike.baidu.com/search?word=${encodeURIComponent(a.name)}`;
        fixedWiki++;
      } else {
        unresolved.push(a.name);
      }
    }
  }

  // 3) 参考来源
  if (Array.isArray(d.references) && d.references.length) {
    const before = d.references.length;
    // 只删确证失效（404/DNS）；timeout 多为境外站点或临时网络问题，保留出处
    d.references = d.references.filter((r) => verdict.get(norm(r.url)) !== 'dead');
    removedRefs += before - d.references.length;
  }
}

const stats = { removedOfficial, removedRefs, fixedWiki, upgradedWiki, wikiStillSearch: unresolved.length, keptOfficial: kept };
if (DRY) {
  console.log('DRY', JSON.stringify(stats));
  process.exit(0);
}
if (removedOfficial + removedRefs + fixedWiki + upgradedWiki === 0) {
  console.log('无改动', JSON.stringify(stats));
  process.exit(0);
}

const backup = join(ROOT, 'data', 'attractions', 'enrichment', 'backup');
mkdirSync(backup, { recursive: true });
writeFileSync(join(backup, `attractions-before-linkrepair-${Date.now()}.json`), readFileSync(FILE, 'utf8'));
const tmp = `${FILE}.tmp-${process.pid}`;
writeFileSync(tmp, JSON.stringify(db, null, 1), 'utf8');
renameSync(tmp, FILE);
writeFileSync(join(ROOT, 'data', 'attractions', 'enrichment', 'reports', 'link-repair-summary.json'), JSON.stringify({ ...stats, at: TODAY, unresolved: unresolved.slice(0, 200) }, null, 1), 'utf8');
console.log('修复完成', JSON.stringify(stats));
