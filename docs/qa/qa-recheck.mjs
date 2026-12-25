/**
 * 定点复验（QA 严过关）—— 只核两处修复：
 *  A. union-narrative.css 层级/移动端高度 + trip-panel 可操作性（三档视口）
 *  B. UnionCompareCard.tsx 外链协议白名单（含危险协议注入）
 * 不改任何项目文件；临时模拟「改前 z=1200」仅在 DOM 内联样式中完成并恢复。
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = 'E:/TOPclaude_work/华灿杯—旅游地图/travel-map-source-20261113T065440Z-12f40954';
const OUT = 'E:/TOPclaude_work/_qa_verify/qa-recheck-results.json';
const require = createRequire(resolve(ROOT, 'package.json'));
const { chromium } = require('playwright-core');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:5173';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function rec(id, pass, evidence) {
  results.push({ id, pass: !!pass, evidence: String(evidence) });
  console.log(`${pass ? '[PASS]' : '[FAIL]'} ${id} :: ${evidence}`);
}
function note(id, evidence) {
  results.push({ id, pass: null, evidence: String(evidence) });
  console.log(`[INFO] ${id} :: ${evidence}`);
}
function watch(page) {
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/tile|ERR_|Failed to load resource|net::|favicon|404|ERR_FAILED/i.test(t)) return;
    errs.push('console: ' + t);
  });
  return errs;
}
const RECT = `const R=(e)=>{const r=e.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),right:Math.round(r.right),bottom:Math.round(r.bottom)};};`;

/* ---------- A. 三档视口 ---------- */
async function viewportCase(browser, vp) {
  const p = await browser.newPage({ viewport: { width: vp.w, height: vp.h } });
  const errs = watch(p);
  await p.goto(BASE + '/#/region/100000', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await p.waitForSelector('#map', { timeout: 20000 });
  await sleep(2300);
  const beforeMap = await p.evaluate(`(()=>{${RECT} return R(document.querySelector('#map'));})()`);
  await p.locator('.header-actions .union-entry').click();
  await sleep(800);
  const a = await p.evaluate(`(()=>{${RECT}
    const n=document.querySelector('#union-narrative'); const m=document.querySelector('#map');
    const cs=getComputedStyle(n);
    return {nr:R(n),map:R(m),z:cs.zIndex,pos:cs.position,maxH:cs.maxHeight,
            clientH:n.clientHeight,scrollH:n.scrollHeight,scrollW:document.documentElement.scrollWidth,innerW:innerWidth};
  })()`);
  const overlap = Math.max(0, Math.min(a.nr.bottom, a.map.y + a.map.h) - Math.max(a.nr.y, a.map.y));
  const coverPct = Math.round((1000 * overlap) / a.map.h) / 10;
  const viewPct = Math.round((1000 * a.nr.h) / vp.h) / 10;
  const noReflow = JSON.stringify(beforeMap) === JSON.stringify(a.map);
  const noOverflow = a.scrollW <= vp.w + 1;

  await p.locator('.header-actions button', { hasText: '我的旅行' }).click();
  await sleep(600);

  const probe = () => p.evaluate(`(()=>{${RECT}
    const n=document.querySelector('#union-narrative'); const panel=document.querySelector('.trip-panel');
    const pr=panel.getBoundingClientRect(); const x=Math.round(pr.x+pr.width/2);
    const ys=[0.12,0.5,0.88].map(k=>Math.round(pr.y+pr.height*k));
    const hits=ys.map(y=>{ const el=document.elementFromPoint(x,y);
      return {y, tag:el?el.tagName:null, cls:el?String(el.className).slice(0,48):null,
              inPanel:!!(el&&el.closest&&el.closest('.trip-panel')),
              inNarrative:!!(el&&el.closest&&el.closest('#union-narrative'))}; });
    return {panel:R(panel), panelZ:getComputedStyle(panel).zIndex,
            nZ:getComputedStyle(n).zIndex, inlineZ:n.style.zIndex, hits};
  })()`);
  const after = await probe();

  let tabFav = 'ERR', tabTrip = 'ERR';
  try {
    await p.locator('.trip-tab', { hasText: '收藏夹' }).click({ timeout: 4000 });
    tabFav = await p.locator('.trip-tab', { hasText: '收藏夹' }).getAttribute('aria-selected');
  } catch (e) { tabFav = 'FAIL:' + e.message.slice(0, 100); }
  try {
    await p.locator('.trip-tab', { hasText: '我的行程' }).click({ timeout: 4000 });
    tabTrip = await p.locator('.trip-tab', { hasText: '我的行程' }).getAttribute('aria-selected');
  } catch (e) { tabTrip = 'FAIL:' + e.message.slice(0, 100); }

  // 同一页面内临时把 z 改回 1200 模拟「改前」，随后无条件恢复（仅 DOM，不动文件）
  let simulated = null, restoredZ = null;
  try {
    await p.evaluate(() => { document.querySelector('#union-narrative').style.zIndex = '1200'; });
    simulated = await probe();
  } finally {
    restoredZ = await p.evaluate(() => {
      const n = document.querySelector('#union-narrative');
      n.style.zIndex = '';
      return { z: getComputedStyle(n).zIndex, inline: n.style.zIndex };
    });
  }

  const allPanel = after.hits.every((h) => h.inPanel);
  const tabsOk = tabFav === 'true' && tabTrip === 'true';
  rec(`A.${vp.name} 浮层几何/占比`, noOverflow && noReflow && a.z === '30',
    `矩形=${JSON.stringify(a.nr)} maxH=${a.maxH} clientH=${a.clientH} scrollH=${a.scrollH} | 占地图=${coverPct}% 占视口=${viewPct}% | z=${a.z} pos=${a.pos} | scrollW=${a.scrollW}/${vp.w} | 地图重排=${!noReflow}`);
  rec(`A.${vp.name} trip-panel 三点命中`, allPanel,
    `panel=${JSON.stringify(after.panel)} z=${after.panelZ} | 三点=${after.hits.map((h) => `${h.y}:${h.inPanel ? 'panel' : (h.inNarrative ? '浮层' : h.cls)}`).join(' / ')}`);
  rec(`A.${vp.name} 两个 tab 可点`, tabsOk, `收藏夹 aria-selected=${tabFav} | 我的行程 aria-selected=${tabTrip}`);
  note(`A.${vp.name} 模拟改前 z=1200 对照`,
    `三点=${simulated ? simulated.hits.map((h) => `${h.y}:${h.inPanel ? 'panel' : (h.inNarrative ? '浮层' : h.cls)}`).join(' / ') : 'ERR'} | 恢复后 z=${restoredZ?.z} inline="${restoredZ?.inline}"`);
  note(`A.${vp.name} pageerror`, String(errs.length));
  await p.close();
  return { vp, nr: a.nr, coverPct, viewPct, z: a.z, tabsOk, allPanel };
}

/* ---------- B. 外链协议注入 ---------- */
const NORMAL = {
  id: 'nat-350000-119', name: 'QA 外链测试景点', type: '5A', tags: ['history'],
  regionPath: ['350000'], regionAdcode: '350000', location: [119.1, 25.4], hasDetail: true,
  detail: {
    summary: 'QA 简介',
    sections: [{ id: 'sec-history', paragraphs: ['QA 历史段落'] }],
    images: [],
    references: [{ title: 'QA 参考来源', url: 'https://example.com/ref?q=1' }],
  },
};
const json = (o) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
const CASES = [
  { id: 'B1', name: 'javascript:alert(1)', url: 'javascript:alert(1)' },
  { id: 'B2', name: 'data:text/html', url: 'data:text/html,<script>alert(1)</script>' },
  { id: 'B3', name: '相对路径 /evil', url: '/evil' },
  { id: 'B4', name: '大写 JAVASCRIPT:', url: 'JAVASCRIPT:alert(1)' },
  { id: 'B5', name: '正常 https（白名单放行）', url: 'https://example.com/ref?q=1' },
  { id: 'B6', name: '真实数据（不拦截）', url: null },
];
async function linkCase(browser, c) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = watch(p);
  const dialogs = [];
  p.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
  if (c.url !== null) {
    await p.route('**/api/attractions/nat-350000-119', (route) => route.fulfill(json({
      ...NORMAL, detail: { ...NORMAL.detail, references: [{ title: 'QA 参考来源', url: c.url }] },
    })));
  }
  await p.goto(BASE + '/#/region/100000', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await p.waitForSelector('#map', { timeout: 20000 });
  await sleep(1800);
  await p.locator('.header-actions .union-entry').click();
  await sleep(1600);
  const r = await p.evaluate(() => {
    const side = document.querySelector('.union-compare-side[data-side="mainland"]');
    const aEls = [...(side?.querySelectorAll('a') ?? [])];
    const plain = side?.querySelector('.union-side-ref-plain');
    const danger = [...document.querySelectorAll('a[href]')]
      .map((a) => a.getAttribute('href') ?? '')
      .filter((h) => /^\s*(javascript|data|vbscript):/i.test(h));
    return {
      aCount: aEls.length,
      aHrefs: aEls.map((a) => a.getAttribute('href')),
      aTarget: aEls[0]?.getAttribute('target') ?? null,
      aRel: aEls[0]?.getAttribute('rel') ?? null,
      plain: plain ? { tag: plain.tagName, text: plain.textContent.trim().slice(0, 60), title: plain.getAttribute('title') } : null,
      danger,
      hasRefText: (side?.innerText ?? '').includes('参考来源：'),
    };
  });
  const isDanger = c.url !== null && !/^https?:\/\//i.test(c.url);
  const pass = isDanger
    ? r.aCount === 0 && r.plain?.tag === 'SPAN' && r.danger.length === 0 && r.hasRefText && errs.length === 0 && dialogs.length === 0
    : r.aCount === 1 && /^https?:\/\//i.test(r.aHrefs[0] ?? '') && r.aTarget === '_blank' && r.aRel === 'noopener noreferrer' &&
      r.danger.length === 0 && errs.length === 0;
  rec(`${c.id} ${c.name}`, pass,
    `侧卡<a>数=${r.aCount} href=${JSON.stringify(r.aHrefs)} target=${r.aTarget} rel=${r.aRel} | 降级SPAN=${r.plain ? `${r.plain.tag}:"${r.plain.text}" title="${r.plain.title}"` : '无'} | 全页危险协议链接=${r.danger.length} | dialog=${dialogs.length} | pageerror=${errs.length}`);
  await p.close();
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const layout = [];
  try {
    for (const vp of [
      { w: 375, h: 812, name: '375px' },
      { w: 768, h: 1024, name: '768px' },
      { w: 1440, h: 900, name: '1440px' },
    ]) {
      try { layout.push(await viewportCase(browser, vp)); }
      catch (e) { rec(`A.${vp.name}.FATAL`, false, String(e).slice(0, 200)); }
    }
    for (const c of CASES) {
      try { await linkCase(browser, c); }
      catch (e) { rec(`${c.id}.FATAL`, false, String(e).slice(0, 200)); }
    }
  } finally { await browser.close(); }
  note('桌面 1440 几何对照', `实测=${JSON.stringify(layout.find((x) => x.vp.name === '1440px')?.nr)} | 理论(68vh=612,bottom16,width1080)=x180..1260 / y272..884 / h612`);
  const pass = results.filter((r) => r.pass === true).length;
  const fail = results.filter((r) => r.pass === false).length;
  const info = results.filter((r) => r.pass === null).length;
  console.log(`\n=== 定点复验汇总: PASS=${pass} FAIL=${fail} INFO=${info} ===`);
  writeFileSync(OUT, JSON.stringify({ pass, fail, info, layout, results }, null, 2), 'utf-8');
}
main().catch((e) => { console.error(e); process.exit(1); });
