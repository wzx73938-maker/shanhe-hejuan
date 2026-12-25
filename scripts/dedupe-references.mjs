/**
 * 参考来源去重（幂等）
 *
 * 背景：detail.references 中有 776 条 kind='wiki' 的条目，其 url 与
 * detail.wikiUrl **完全相同**。详情页同时渲染 wikiUrl 与 references，
 * 导致同一个链接显示两遍（一次在「去看看」，一次在「参考来源」）。
 *
 * 处理：剔除与 wikiUrl 完全重复的 references 条目；其余一律保留
 * （包含 wikimedia 图片出处、gov/media 等独立来源 —— 那是可溯源的关键信息，
 * 不能因为"看着像重复"就删）。
 *
 * 另把百度搜索页链接的 title 规范为「百度百科·<景点名>（搜索页）」，
 * 避免用户点进去才发现不是词条而觉得被误导。
 *
 * 运行：node scripts/dedupe-references.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../data/attractions/attractions.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const arr = JSON.parse(readFileSync(FILE, 'utf-8'));

const TODAY = new Date().toISOString().slice(0, 10);
let removed = 0;
let restored = 0;
let retitled = 0;
let affectedAttractions = 0;

for (const a of arr) {
  const det = a.detail;
  if (!det || !Array.isArray(det.references)) continue;

  const wikiUrl = det.wikiUrl ?? null;
  const before = det.references.length;

  // 1) 剔除与 wikiUrl 完全相同的条目
  det.references = det.references.filter((r) => {
    if (wikiUrl && r.url === wikiUrl) {
      removed += 1;
      return false;
    }
    return true;
  });

  // 2) 去重后若 references 为空，但 wikiUrl 存在，则把 wikiUrl 重新纳入 references。
  //    ⚠️ 这是必须的处理：部分"简版详情"景点原本只有那一条重复引用，
  //    直接剔除会让 references 变空，详情页就没有任何来源可展示了。
  //    wikiUrl 本身就是可溯源的百科链接，纳入 references 是合理的。
  if (det.references.length === 0 && wikiUrl) {
    const word = decodeURIComponent((wikiUrl.split('word=')[1] ?? a.name).replace(/\+/g, ' '));
    det.references = [
      {
        kind: 'wiki',
        title: `百度百科·${word}（搜索页）`,
        url: wikiUrl,
        accessed: TODAY,
      },
    ];
    restored += 1;
  }

  // 3) 百度搜索页的 title 加上「搜索页」后缀，让性质在文案上就一目了然
  for (const r of det.references) {
    if (r.url?.includes('baike.baidu.com/search')) {
      const base = a.name.replace(/风景名胜区|旅游景区|风景区|景区$/g, '').trim() || a.name;
      const want = `百度百科·${base}（搜索页）`;
      if (r.title !== want) {
        r.title = want;
        retitled += 1;
      }
    }
  }

  if (det.references.length !== before) affectedAttractions += 1;
}

writeFileSync(FILE, JSON.stringify(arr, null, 2), 'utf-8');
console.log(`剔除重复引用 ${removed} 条（涉及 ${affectedAttractions} 个景点）`);
console.log(`回填 wikiUrl 为来源 ${restored} 条（原本只有那一条重复引用）`);
console.log(`规范化搜索页标题 ${retitled} 条`);
console.log(
  `参考来源总数：${arr.reduce((s, a) => s + (a.detail?.references?.length ?? 0), 0)} 条`,
);
