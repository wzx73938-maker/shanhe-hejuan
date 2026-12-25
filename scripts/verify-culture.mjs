import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p)=>existsSync(p));
const BASE = process.argv[2] ?? 'http://localhost:5173';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}/#/region/330000`, { waitUntil: 'networkidle' });
await page.waitForSelector('.app', { timeout: 20000 });
await page.waitForTimeout(2000);

const api = await page.evaluate(async () => {
  const t0 = performance.now();
  const s = await (await fetch('/api/culture/summary')).json();
  const bRaw = await (await fetch('/api/culture/routes?brief=1')).text();
  const t1 = performance.now();
  const fullRaw = await (await fetch('/api/culture/routes')).text();
  const t2 = performance.now();
  return { summary: s, briefKB: Math.round(bRaw.length/1024), briefMs: Math.round(t1-t0),
           fullKB: Math.round(fullRaw.length/1024), fullMs: Math.round(t2-t1) };
});
console.log('summary:', JSON.stringify(api.summary));
console.log('列表接口(brief):', api.briefKB, 'KB /', api.briefMs, 'ms  | 全量:', api.fullKB, 'KB /', api.fullMs, 'ms');

await page.getByRole('button', { name: /文化地图/ }).click();
await page.waitForSelector('.culture-board', { timeout: 8000 });
await page.waitForTimeout(600);
// 回归点：点顶栏「文化地图」后抽屉必须已展开（不能只留一条标题栏）；
// 老版本展开态是组件内部 state，外部入口打不开它。
const collapsedNow = await page.locator('.culture-board').getAttribute('data-collapsed');
if (collapsedNow === '1') {
  console.error('✗ 打开文化地图后抽屉仍处于收起态');
  await page.locator('.culture-head-actions button', { hasText: '展开' }).click();
  await page.waitForTimeout(600);
} else {
  console.log('✓ 打开文化地图后抽屉自动展开');
}
const cards = await page.locator('.culture-card').count();
console.log('经典路线卡片:', cards);

// 打开一条 batch 路线（陆上丝绸之路）
await page.locator('.culture-card', { hasText: '陆上丝绸之路' }).first().click();
await page.waitForSelector('.culture-route', { timeout: 8000 });
const rn = (await page.locator('.culture-route-head h3').textContent() || '').trim();
const tl = await page.locator('.culture-timeline li').count();
const nodes = await page.locator('.culture-nodes > li').count();
const c0 = (await page.locator('.node-change').first().innerText().catch(()=> '')).length;
console.log('路线:', rn, '| 时间线:', tl, '| 节点:', nodes, '| 首节 change 字数:', c0);

// 跨省跳转
const pinTexts = await page.locator('.node-main em').allTextContents();
let idx = 0;
for (let i = 0; i < pinTexts.length; i++) { if (!pinTexts[i].includes('浙江')) { idx = i; break; } }
const hashBefore = await page.evaluate(() => location.hash);
await page.locator('.node-go').nth(idx).click();
await page.waitForSelector('.detail-panel', { timeout: 25000 });
await page.waitForTimeout(1600);
const hashAfter = await page.evaluate(() => location.hash);
const crumb = (await page.locator('.breadcrumb').innerText().catch(()=> '')).replace(/\n/g,' ');
const cip = await page.locator('.culture-inplace').count();
console.log('跳转:', hashBefore, '→', hashAfter, '| 面包屑:', crumb, '| 文化章节:', cip);

// 全部主题
await page.locator('.culture-head-actions button', { hasText: '展开' }).click().catch(()=>{});
await page.waitForTimeout(300);
const backBtn = page.locator('.culture-back');
if (await backBtn.count()) await backBtn.click();
await page.waitForTimeout(400);
await page.locator('.culture-tabs button').nth(1).click();
await page.waitForTimeout(500);
const rows = await page.locator('.culture-row').count();
await page.locator('.culture-search').fill('盐');
await page.waitForTimeout(400);
const rows2 = await page.locator('.culture-row').count();
console.log('全部主题:', rows, '→ 搜索"盐":', rows2);
await page.locator('.culture-search').fill('');

// C1) 全部主题逐条可点：总目 id（c001）≠ 路线 id（mazu-strait），曾因此 404
const clickableRows = await page.locator('.culture-row.ready').count();
await page.locator('.culture-row.ready').nth(4).click();
await page.waitForSelector('.culture-route', { timeout: 12000 });
console.log(
  '全部主题可点:', clickableRows, '条 →',
  (await page.locator('.culture-route-head h3').textContent() || '').trim(),
  '| 错误提示', await page.locator('.culture-error').count(),
);
await page.locator('.culture-back').click();
await page.waitForTimeout(400);
await page.waitForTimeout(200);
// 截图统一落到 scripts/.shots/，不往项目根目录散落文件
await page.screenshot({ path: 'scripts/.shots/culture-full.png' }).catch(() => {});
// D) 顶栏搜索能搜到文化主题，点击直达路线（本轮新增）
await page.locator('.search-box input, input[placeholder*="搜索景点"]').first().fill('妈祖');
await page.waitForTimeout(900);
const cultureHits = await page.locator('.search-item', { hasText: '文化主题' }).count();
console.log('顶栏搜索"妈祖" → 文化主题命中:', cultureHits);
if (cultureHits > 0) {
  await page.locator('.search-item', { hasText: '文化主题' }).first().click();
  await page.waitForTimeout(1500);
  const opened = (await page.locator('.culture-route-head h3').textContent().catch(() => '') || '').trim();
  // 回归点：从顶栏搜索跳进来时抽屉必须自动展开，否则用户只看到一条标题栏
  const collapsedAfterSearch = await page.locator('.culture-board').getAttribute('data-collapsed');
  console.log(
    '  点击搜索结果后打开的路线:', opened || '(未打开)',
    '| 抽屉:', collapsedAfterSearch === '0' ? '已自动展开 ✓' : '仍收起 ✗',
  );
}

// E) 定位层级应为「市级」（面包屑恰好三段：全国 › 省 › 市）
const crumbSegs = crumb.split('›').map((x) => x.trim()).filter(Boolean);
console.log('定位层级:', crumbSegs.length === 3 ? '市级 ✓' : '非市级（' + crumb + '）');

console.log('pageerror:', errors.length, errors.slice(0, 3));
await browser.close();
