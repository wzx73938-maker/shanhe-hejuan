/**
 * 景点链接可达性修复（幂等）：
 *  1. detail.wikiUrl 指向 zh.wikipedia.org（国内无法访问，实测 connect timeout）
 *     → 替换为百度百科搜索页 https://baike.baidu.com/search?word=景点名（实测 200 稳定可达）。
 *  2. references 中 baike.baidu.com/item/... 直链（实测 403 反爬拦截）
 *     → 同样替换为百度百科搜索页；词条名取 URL 解码后的原词。
 *  3. references 中 wikipedia.org（6 条）→ 百度百科搜索页。
 *  4. officialUrl（真实官网）与 wikimedia（图片出处，合规溯源）保持不变。
 * 运行：node scripts/fix-links.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../data/attractions/attractions.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const arr = JSON.parse(readFileSync(FILE, 'utf-8'));

const baikeSearch = (word) => `https://baike.baidu.com/search?word=${encodeURIComponent(word)}`;

let wikiFixed = 0, itemFixed = 0, refWikiFixed = 0;

for (const a of arr) {
  const d = a.detail;
  if (!d) continue;

  // 1) wikiUrl：维基（国内不可达）→ 百度百科搜索
  if (typeof d.wikiUrl === 'string' && d.wikiUrl.includes('wikipedia.org')) {
    d.wikiUrl = baikeSearch(a.name);
    wikiFixed++;
  }

  // 2) references：baike item 直链 403 → 百度百科搜索；wikipedia.org → 百度百科搜索
  for (const r of d.references ?? []) {
    const u = r.url;
    if (typeof u !== 'string') continue;
    if (u.includes('baike.baidu.com/item/')) {
      // 提取词条（解码后），重建为搜索链接
      try {
        const m = u.match(/baike\.baidu\.com\/item\/([^?#]+)/);
        const word = m ? decodeURIComponent(m[1]) : a.name;
        r.url = baikeSearch(word || a.name);
      } catch {
        r.url = baikeSearch(a.name);
      }
      itemFixed++;
    } else if (u.includes('wikipedia.org')) {
      r.url = baikeSearch(a.name);
      refWikiFixed++;
    }
  }
}

writeFileSync(FILE, JSON.stringify(arr, null, 1), 'utf-8');
console.log(`修复完成：wikiUrl ${wikiFixed} 条、baike item 引用 ${itemFixed} 条、wikipedia 引用 ${refWikiFixed} 条`);
