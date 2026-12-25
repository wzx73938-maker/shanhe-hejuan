/**
 * QA 独立验收脚本（严过关）—— 不复用实现者 e2e-union-narrative.mjs 的任何用例。
 * 覆盖：S2 全国视图抽样陷阱 / S3 深链刷新与连点 / S4 对照卡组合降级 /
 *       S5 脏数据软过滤全链路 / S7 移动端与布局。
 * 运行前置：npm run dev 已启动（web 5173 / API 5178）。
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = 'E:/TOPclaude_work/华灿杯—旅游地图/travel-map-source-20261113T065440Z-12f40954';
const OUT = 'E:/TOPclaude_work/_qa_verify/qa-results.json';
const require = createRequire(resolve(ROOT, 'package.json'));
const { chromium } = require('playwright-core');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:5173';
const DIRTY = ['urban_residence', 'hotel'];
const attrs = JSON.parse(readFileSync(resolve(ROOT, 'data/attractions/attractions.json'), 'utf-8'));
const dirtyAll = attrs.filter((a) => DIRTY.includes(a.type));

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

const api = (page, path) => page.evaluate(async (u) => {
  const r = await fetch(u, { cache: 'no-store' });
  let body = null;
  try { body = await r.json(); } catch { /* noop */ }
  return { status: r.status, body };
}, path);

async function openPage(browser, hash = '', viewport = { width: 1440, height: 900 }) {
  const p = await browser.newPage({ viewport });
  const errs = watch(p);
  const reqs = [];
  p.on('request', (r) => {
    if (/\/api\/attractions(\?|$)/.test(r.url()) && !r.url().includes('/markers')) reqs.push(r.url());
  });
  await p.goto(BASE + hash, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await p.waitForSelector('#map', { timeout: 20000 });
  await sleep(2500);
  return { p, errs, reqs };
}

/* ============ S2 全国视图抽样陷阱 ============ */
async function section2(browser) {
  const { p, errs, reqs } = await openPage(browser, '/#/region/100000');
  const mk = await api(p, '/api/attractions/markers');
  const markers = mk.body?.items ?? [];
  const byTag = (t) => markers.filter((m) => Array.isArray(m.tags) && m.tags.includes(t)).length;
  const def = await api(p, '/api/attractions?regionAdcode=100000');
  const defTotal = def.body?.total, defRet = def.body?.items?.length;
  rec('S2.0 默认全国视图确实触发 overviewSample 抽样',
    defTotal === defRet && defTotal < mk.body?.total,
    `total=${defTotal} returned=${defRet} markers全量=${mk.body?.total} 抽样砍掉=${mk.body?.total - defTotal} 条（既有行为，非本轮引入）`);

  await p.locator('.header-actions .union-entry').click();
  await sleep(500);
  const themes = [
    { id: 'mazu', tag: 'intangible' },
    { id: 'hakka', tag: 'humanity' },
    { id: 'sunyatsen', tag: 'history' },
  ];
  const totals = [];
  for (const t of themes) {
    const before = reqs.length;
    await p.locator(`.union-theme-btn[data-theme="${t.id}"]`).click();
    await sleep(650);
    const hash = await p.evaluate(() => location.hash);
    const newReqs = reqs.slice(before);
    const r = await api(p, `/api/attractions?regionAdcode=100000&tags=${t.tag}`);
    const total = r.body?.total, returned = r.body?.items?.length;
    const expect = byTag(t.tag);
    const dirty = (r.body?.items ?? []).filter((i) => DIRTY.includes(i.type)).length;
    totals.push(`${t.tag}=${total}`);
    rec(`S2.${t.id} 全国视图母题未被抽样腰斩`,
      total === returned && total === expect && dirty === 0 &&
      hash.includes(`tags=${t.tag}`) && newReqs.some((u) => u.includes(`tags=${t.tag}`)),
      `hash=${hash} | API total=${total} returned=${returned} | 独立期望(按markers实算)=${expect} | total===returned=${total === returned} | 被腰斩=${total < expect} | 脏类型=${dirty} | 前端请求=${newReqs.filter((u) => u.includes('tags='))[0] ?? '无'}`);
  }
  note('S2.9 全国视图三母题实际条数', totals.join(' / ') + ` | pageerror=${errs.length}`);
  await p.close();
}

/* ============ S3 深链 / 刷新 / 快速连点 / 叠加 ============ */
async function section3(browser) {
  const { p, errs, reqs } = await openPage(browser, '/#/region/440000');
  const entry = p.locator('.header-actions .union-entry');
  await entry.click();
  await sleep(600);
  const h1 = await p.evaluate(() => location.hash);
  rec('S3.1 点专题入口写 hash', h1.includes('region/440000') && h1.includes('tags=humanity'), `hash=${h1}`);

  const beforeReload = reqs.length;
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#map', { timeout: 20000 });
  await sleep(2500);
  const h2 = await p.evaluate(() => location.hash);
  const panelVisible = await p.locator('#union-narrative').isVisible().catch(() => false);
  const restoredReqs = reqs.slice(beforeReload).filter((u) => u.includes('tags=humanity'));
  let chipPressed = 'ERR';
  try {
    // 桌面端 #map-filter-panel 常驻可见，.filter-panel-toggle 被 CSS 隐藏，不可点
    const chip = p.locator('#map-filter-panel button.chip').filter({ hasText: /^人文$/ }).first();
    chipPressed = await chip.getAttribute('aria-pressed');
  } catch (e) { chipPressed = 'ERR:' + e.message; }
  rec('S3.2 刷新后筛选状态恢复', h2 === h1 && chipPressed === 'true' && restoredReqs.length > 0,
    `hash=${h2} | 人文chip aria-pressed=${chipPressed} | 刷新后前端带 tags=humanity 的请求数=${restoredReqs.length}`);
  note('S3.3 刷新后说明条显隐', `#union-narrative 可见=${panelVisible} —— 局部 state 不写 hash，按设计不持久化`);

  const hSeq = [];
  for (let i = 0; i < 4; i++) {
    await entry.click({ noWaitAfter: true });
    hSeq.push(await p.evaluate(() => location.hash));
  }
  await sleep(800);
  const h3 = await p.evaluate(() => location.hash);
  const vis3 = await p.locator('#union-narrative').isVisible().catch(() => false);
  rec('S3.4 快速连点入口 4 次 hash 稳定', new Set(hSeq).size === 1 && h3 === h1 && vis3 === false,
    `hash序列去重=${[...new Set(hSeq)].join(',')} | 终态=${h3} | 说明条可见=${vis3}（偶数次 toggle 回关闭）`);

  if (!vis3) { await entry.click(); await sleep(400); }
  const seq = [];
  for (const id of ['mazu', 'hakka', 'sunyatsen', 'mazu']) {
    await p.locator(`.union-theme-btn[data-theme="${id}"]`).click({ noWaitAfter: true });
    seq.push(await p.evaluate(() => location.hash));
  }
  await sleep(900);
  const hFinal = await p.evaluate(() => location.hash);
  const lastTagReq = reqs.filter((u) => u.includes('tags=')).slice(-1)[0] ?? '';
  rec('S3.5 快速连点不同母题 store/URL 一致',
    hFinal.includes('tags=intangible') && lastTagReq.includes('tags=intangible'),
    `hash序列=${seq.join(' -> ')} | 终态=${hFinal} | 最后前端请求=${lastTagReq}`);

  // 桌面端筛选面板常驻，无需点隐藏的 toggle
  const chip5A = p.locator('#map-filter-panel button.chip').filter({ hasText: /5A/ }).first();
  await chip5A.click();
  await sleep(450);
  const hTypes = await p.evaluate(() => location.hash);
  await entry.click();
  await sleep(650);
  const hBoth = await p.evaluate(() => location.hash);
  rec('S3.6 入口与既有类型 chip 叠加', hBoth.includes('types=5A') && hBoth.includes('tags=humanity'),
    `仅类型时=${hTypes} | 点入口后=${hBoth}（CLEAR_TAGS 只清 tags，types 保留并叠加）`);
  const r = await api(p, '/api/attractions?regionAdcode=440000&types=5A&tags=humanity');
  const expect = attrs.filter((a) => !DIRTY.includes(a.type) && a.regionPath.includes('440000') &&
    a.type === '5A' && a.tags.includes('humanity')).length;
  rec('S3.7 叠加筛选结果与数据实算一致', r.body?.total === expect,
    `API total=${r.body?.total} | 实算(813条中非脏+广东+5A+人文)=${expect}`);
  note('S3.9 pageerror', String(errs.length));
  await p.close();
}

/* ============ S4 对照卡组合降级（6 组） ============ */
const NORMAL = {
  id: 'nat-350000-119', name: 'QA 正常景点', type: '5A', tags: ['history'],
  regionPath: ['350000'], regionAdcode: '350000', location: [119.1, 25.4], hasDetail: true,
  detail: {
    summary: 'QA 正常简介',
    sections: [{ id: 'sec-history', paragraphs: ['QA 历史段落'] }],
    images: [{ url: '/qa-normal.png', alt: 'QA 图' }],
    references: [{ title: 'QA 参考', url: 'https://example.com' }],
  },
};
const json = (o) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
const ATTR_URL = '**/api/attractions/nat-350000-119';
const PROV_URL = '**/api/provinces/350000';

const CASES = [
  {
    id: 'C1', name: 'sections 缺 sec-history',
    setup: (p) => p.route(ATTR_URL, (route) => route.fulfill(json({
      ...NORMAL, detail: { ...NORMAL.detail, sections: [{ id: 'sec-other', paragraphs: ['不该出现的段落'] }] },
    }))),
    check: ({ side }) => ({
      pass: side.includes('暂无历史讲解') && !side.includes('不该出现') && side.includes('QA 正常简介'),
      evidence: `历史段落占位="${side.includes('暂无历史讲解')}" 未渲染错误段落="${!side.includes('不该出现')}"`,
    }),
  },
  {
    id: 'C2', name: 'images[0].url 返回 404 → onError 隐藏',
    setup: async (p) => {
      await p.route(ATTR_URL, (route) => route.fulfill(json({
        ...NORMAL, detail: { ...NORMAL.detail, images: [{ url: '/qa-404.png', alt: '坏图' }] },
      })));
      await p.route('**/qa-404.png*', (route) => route.fulfill({ status: 404, body: 'not found' }));
    },
    check: ({ side, imgInfo, pageErrs }) => ({
      pass: pageErrs.length === 0 && imgInfo.count === 1 && imgInfo.display === 'none' && !side.includes('暂无图片'),
      evidence: `img 数=${imgInfo.count} display=${imgInfo.display} src=${imgInfo.src} 未出现图片占位="${!side.includes('暂无图片')}"`,
    }),
  },
  {
    id: 'C3', name: '省份介绍接口 500',
    setup: async (p) => {
      // 同时固定景点响应，隔离「省份接口 500」这一个变量
      await p.route(ATTR_URL, (route) => route.fulfill(json(NORMAL)));
      await p.route(PROV_URL, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
    },
    check: ({ side, pageErrs }) => ({
      pass: pageErrs.length === 0 && side.includes('暂无省份介绍') && side.includes('QA 正常简介'),
      evidence: `省份占位="${side.includes('暂无省份介绍')}" 景点正文仍正常="${side.includes('QA 正常简介')}"`,
    }),
  },
  {
    id: 'C4', name: '景点请求直接 reject',
    setup: (p) => p.route(ATTR_URL, (route) => route.abort('failed')),
    check: ({ side, pageErrs }) => ({
      pass: pageErrs.length === 0 && side.includes('景点数据加载失败') && side.includes('暂无简介') &&
        side.includes('暂无历史讲解') && side.includes('暂无图片'),
      evidence: `加载失败提示="${side.includes('景点数据加载失败')}" 四个占位齐备=${['暂无简介', '暂无历史讲解', '暂无图片'].every((s) => side.includes(s))}`,
    }),
  },
  {
    id: 'C5', name: '字段类型异常（字符串冒充数组 / 数字冒充字符串）',
    setup: (p) => p.route(ATTR_URL, (route) => route.fulfill(json({
      id: 'nat-350000-119', name: 12345, type: '5A', tags: 'oops',
      detail: { summary: 999, sections: 'oops', images: 'oops', references: 'oops' },
    }))),
    check: ({ side, pageErrs }) => ({
      pass: pageErrs.length === 0 && side.includes('未收录景点') && side.includes('暂无简介') &&
        side.includes('暂无历史讲解') && side.includes('暂无图片'),
      evidence: `name降级="${side.includes('未收录景点')}" 占位齐备=${['暂无简介', '暂无历史讲解', '暂无图片'].every((s) => side.includes(s))}`,
    }),
  },
  {
    id: 'C6', name: '组合叠加：双侧 reject + 省份 500',
    setup: async (p) => {
      await p.route(ATTR_URL, (route) => route.abort('failed'));
      await p.route('**/api/attractions/nat-820000-331', (route) => route.abort('failed'));
      await p.route('**/api/provinces/**', (route) => route.fulfill({ status: 500, body: 'boom' }));
    },
    check: async ({ side, pageErrs }) => ({ pass: false, evidence: 'placeholder' }),
  },
];

async function section4(browser) {
  for (const c of CASES) {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errs = watch(p);
    const consoleErrs = [];
    p.on('console', (m) => { if (m.type() === 'error') consoleErrs.push(m.text().slice(0, 90)); });
    try {
      await c.setup(p);
      await p.goto(BASE + '/#/region/100000', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.waitForSelector('#map', { timeout: 20000 });
      await sleep(1800);
      await p.locator('.header-actions .union-entry').click();
      await sleep(1700);
      const sideMain = await p.locator('.union-compare-side[data-side="mainland"]').innerText().catch(() => '');
      const sideHmt = await p.locator('.union-compare-side[data-side="hmt"]').innerText().catch(() => '');
      const imgInfo = await p.evaluate(() => {
        const s = document.querySelector('.union-compare-side[data-side="mainland"]');
        const img = s?.querySelector('img.union-side-img');
        return { count: img ? 1 : 0, display: img ? getComputedStyle(img).display : null, src: img?.getAttribute('src') ?? null };
      });
      const pageErrs = errs.filter((e) => e.startsWith('pageerror'));
      let out;
      if (c.id === 'C6') {
        out = {
          pass: pageErrs.length === 0 && sideMain.includes('景点数据加载失败') && sideHmt.includes('景点数据加载失败') &&
            sideMain.includes('暂无省份介绍') && sideHmt.includes('暂无省份介绍') &&
            sideMain.includes('暂无图片') && sideHmt.includes('暂无图片'),
          evidence: `双侧加载失败提示=${sideMain.includes('景点数据加载失败')}/${sideHmt.includes('景点数据加载失败')} 省份占位=${sideMain.includes('暂无省份介绍')}/${sideHmt.includes('暂无省份介绍')} 图片占位=${sideMain.includes('暂无图片')}/${sideHmt.includes('暂无图片')}`,
        };
      } else {
        out = c.check({ side: sideMain, imgInfo, pageErrs });
      }
      rec(`S4.${c.id} ${c.name}`, out.pass,
        `${out.evidence} | pageerror=${pageErrs.length} | consoleError=${consoleErrs.length} | 对照卡文本长度=${sideMain.length}`);
    } catch (e) {
      rec(`S4.${c.id} ${c.name}`, false, '执行异常: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      await p.close();
    }
  }
}

/* ============ S5 脏数据软过滤全链路 ============ */
async function section5(browser) {
  const { p, errs } = await openPage(browser, '');
  const hotelSample = dirtyAll.find((a) => a.name.includes('如家')) ?? dirtyAll.find((a) => a.type === 'hotel') ?? dirtyAll[0];
  const shimao = attrs.find((a) => a.name.includes('世茂海峡'));
  const mk = await api(p, '/api/attractions/markers');
  const mkItems = mk.body?.items ?? [];
  rec('S5.1 markers 总数与脏类型', mk.body?.total === 781 && mkItems.filter((i) => DIRTY.includes(i.type)).length === 0,
    `total=${mk.body?.total} 脏类型条目=${mkItems.filter((i) => DIRTY.includes(i.type)).length}（数据实算 813-31-1=781）`);

  const [lng, lat] = hotelSample.location;
  const nb = await api(p, `/api/attractions/nearby?lng=${lng}&lat=${lat}&radiusKm=5&limit=50`);
  const nbItems = nb.body?.items ?? [];
  rec('S5.2 /api/attractions/nearby 以脏条目坐标为圆心',
    nb.status === 200 && !nbItems.some((i) => i.id === hotelSample.id) && nbItems.filter((i) => DIRTY.includes(i.type)).length === 0,
    `样本=${hotelSample.name}(${lng},${lat}) type=${hotelSample.type} | 返回=${nbItems.length} 条 | 含该脏ID=${nbItems.some((i) => i.id === hotelSample.id)} | 脏类型=${nbItems.filter((i) => DIRTY.includes(i.type)).length}`);

  const rp = await api(p, '/api/recommend/plan?region=330000&days=2&hours=8');
  const rpText = JSON.stringify(rp.body ?? {});
  const leaked = dirtyAll.filter((d) => rpText.includes(d.id));
  const typeHit = DIRTY.filter((t) => rpText.includes(`"${t}"`));
  rec('S5.3 /api/recommend/plan', rp.status === 200 && leaked.length === 0 && typeHit.length === 0,
    `status=${rp.status} 响应长度=${rpText.length} | 命中脏景点ID=${leaked.length} | 响应含脏类型字面量=${typeHit.join(',') || '无'}`);

  const one = await api(p, `/api/attractions/${encodeURIComponent(hotelSample.id)}`);
  rec('S5.4 被过滤 ID 直接取详情', one.status === 404,
    `id=${hotelSample.id} name=${hotelSample.name} status=${one.status} body=${JSON.stringify(one.body).slice(0, 90)}`);

  for (const q of ['如家酒店', '世茂海峡大厦', '钱江新城', '上海中心大厦', '广州塔', '北京中信大厦']) {
    const s = await api(p, `/api/search?q=${encodeURIComponent(q)}&limit=20`);
    const items = s.body?.items ?? [];
    const attrHits = items.filter((i) => i.kind === 'attraction');
    const dirtyHits = attrHits.filter((i) => dirtyAll.some((d) => d.id === i.target));
    const inData = attrs.filter((a) => a.name.includes(q.replace('酒店', ''))).slice(0, 2).map((a) => `${a.name}(${a.type})`);
    rec(`S5.5 搜索「${q}」`, dirtyHits.length === 0,
      `总命中=${items.length} 景点命中=${attrHits.length} 脏条目命中=${dirtyHits.length} | 库中同名词条=${inData.join(' / ') || '无'}`);
  }

  const ft = await api(p, '/api/attractions/featured');
  const ftItems = (ft.body?.groups ?? []).flatMap((g) => g.items ?? []);
  rec('S5.6 /api/attractions/featured 独立复核', ftItems.filter((i) => DIRTY.includes(i.type)).length === 0,
    `分组数=${(ft.body?.groups ?? []).length} 条目=${ftItems.length} 脏类型=${ftItems.filter((i) => DIRTY.includes(i.type)).length}`);
  note('S5.9 世茂海峡大厦 & pageerror',
    `库中存在=${shimao ? shimao.name + '(' + shimao.type + ')' : '否'} | pageerror=${errs.length}`);
  await p.close();
}

/* ============ S7 移动端与布局 ============ */
async function section7(browser) {
  for (const vp of [{ w: 375, h: 812, name: '375px' }, { w: 768, h: 1024, name: '768px' }]) {
    const { p, errs } = await openPage(browser, '/#/region/100000', { width: vp.w, height: vp.h });
    const snap = () => p.evaluate(() => {
      const m = document.querySelector('#map').getBoundingClientRect();
      const n = document.querySelector('#union-narrative');
      const nr = n ? n.getBoundingClientRect() : null;
      const panels = [...document.querySelectorAll('.panel')].filter((e) => {
        const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0;
      }).map((e) => {
        const r = e.getBoundingClientRect();
        return { cls: String(e.className).slice(0, 36), z: getComputedStyle(e).zIndex,
          x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
      });
      return {
        map: { x: Math.round(m.x), y: Math.round(m.y), w: Math.round(m.width), h: Math.round(m.height) },
        nr: nr ? { x: Math.round(nr.x), y: Math.round(nr.y), w: Math.round(nr.width), h: Math.round(nr.height),
          right: Math.round(nr.right), bottom: Math.round(nr.bottom) } : null,
        z: n ? getComputedStyle(n).zIndex : null, pos: n ? getComputedStyle(n).position : null,
        scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
        headerBottom: Math.round(document.querySelector('.app-header').getBoundingClientRect().bottom),
        panels,
      };
    });
    const before = await snap();
    await p.locator('.header-actions .union-entry').click();
    await sleep(950);
    const after = await snap();
    const noOverflow = after.scrollW <= vp.w + 1;
    const inViewport = after.nr && after.nr.x >= -1 && after.nr.right <= vp.w + 1 && after.nr.bottom <= vp.h + 1;
    const noReflow = JSON.stringify(before.map) === JSON.stringify(after.map);
    rec(`S7.${vp.name} 无横向溢出`, noOverflow, `document.scrollWidth=${after.scrollW} innerWidth=${vp.w}`);
    rec(`S7.${vp.name} 浮层完整落在视口内`, inViewport,
      `浮层=${JSON.stringify(after.nr)} position=${after.pos} z-index=${after.z}`);
    rec(`S7.${vp.name} 地图未重排（fixed 不参与 flex 流）`, noReflow,
      `before.map=${JSON.stringify(before.map)} after.map=${JSON.stringify(after.map)}`);
    const coverH = after.nr ? Math.max(0, Math.min(after.nr.bottom, after.map.y + after.map.h) - Math.max(after.nr.y, after.map.y)) : 0;
    const coverPct = Math.round((100 * coverH) / after.map.h);
    note(`S7.${vp.name} 遮挡与面板冲突`,
      `浮层覆盖地图高度≈${coverPct}% | app-header 底部=${after.headerBottom} | 可见面板(z-index/矩形)=${JSON.stringify(after.panels)}`);

    try {
      await p.locator('.header-actions button', { hasText: '我的旅行' }).click();
      await sleep(500);
    } catch { /* noop */ }
    const conflict = await p.evaluate(() => {
      const n = document.querySelector('#union-narrative');
      if (!n) return { zNarrative: null, overlaps: [] };
      const nr = n.getBoundingClientRect();
      const overlaps = [...document.querySelectorAll('.panel')].map((e) => {
        const r = e.getBoundingClientRect();
        return { cls: String(e.className).slice(0, 36), z: getComputedStyle(e).zIndex,
          rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } };
      }).filter((e) => e.rect.w > 0 && e.rect.h > 0 &&
        e.rect.x + e.rect.w > nr.x && e.rect.x < nr.right && e.rect.y + e.rect.h > nr.y && e.rect.y < nr.bottom);
      return { zNarrative: getComputedStyle(n).zIndex, overlaps };
    });
    note(`S7.${vp.name} 打开「我的旅行」后与浮层重叠`, JSON.stringify(conflict));
    note(`S7.${vp.name} pageerror`, String(errs.length));
    await p.close();
  }
}

async function main() {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    for (const [name, fn] of [['S2', section2], ['S3', section3], ['S4', section4], ['S5', section5], ['S7', section7]]) {
      try { await fn(browser); }
      catch (e) { rec(`${name}.FATAL`, false, 'section 异常: ' + (e instanceof Error ? e.stack : String(e)).slice(0, 400)); }
    }
  } finally {
    await browser.close();
  }
  const pass = results.filter((r) => r.pass === true).length;
  const fail = results.filter((r) => r.pass === false).length;
  const info = results.filter((r) => r.pass === null).length;
  console.log(`\n=== QA 独立验收汇总: PASS=${pass} FAIL=${fail} INFO=${info} ===`);
  writeFileSync(OUT, JSON.stringify({ pass, fail, info, results }, null, 2), 'utf-8');
  console.log('结果已写入 ' + OUT);
}

main().catch((e) => { console.error(e); process.exit(1); });
