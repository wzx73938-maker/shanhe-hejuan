/**
 * 「融·合」主题内容专项验收。
 * 前置：先跑 `python culture-content/merge_fusion.py`，且 dev 服务在 5173/5178。
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const BASE = process.argv[2] ?? 'http://localhost:5173';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { (ok ? pass++ : fail++); console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? ' | ' + extra : ''}`); };

// API 校验走 Node 原生 fetch（浏览器页面此时还是 about:blank，跨域会 Failed to fetch）
const API = process.argv[2] ? process.argv[2].replace(':5173', ':5178') : 'http://127.0.0.1:5178';
const brief = await (await fetch(API + '/api/culture/routes?brief=1')).json();
const ids = brief.items.map((r) => r.id);
const sample = ids.filter((_, i) => i % 15 === 0).slice(0, 10);
const details = await Promise.all(sample.map(async (id) =>
  (await (await fetch(API + '/api/culture/routes/' + encodeURIComponent(id))).json()).fusion));
const api = { total: ids.length, sample, details };

check('路线总数 140', api.total === 140, String(api.total));
check('抽样 10 条全部带 fusion', api.details.every((f) => f && typeof f.fusionNarrative === 'string'),
  `抽样 ${api.sample.length} 条`);
check('fusionBridge 长度合理', api.details.every((f) => f && f.fusionBridge.length >= 10 && f.fusionBridge.length <= 90));
check('fusionNarrative 长度合理', api.details.every((f) => f && f.fusionNarrative.length >= 120 && f.fusionNarrative.length <= 420),
  `min ${Math.min(...api.details.map((f) => f?.fusionNarrative.length ?? 0))} / max ${Math.max(...api.details.map((f) => f?.fusionNarrative.length ?? 0))}`);
check('每条都有景点级融合说明', api.details.every((f) => f && f.fusionAtSpots.length >= 1));

await page.goto(`${BASE}/#/region/330000`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.app', { timeout: 25000 });
await page.waitForTimeout(1800);
await page.getByRole('button', { name: /文化地图/ }).click();
await page.waitForSelector('.culture-card', { timeout: 10000 });
await page.waitForTimeout(700);
await page.locator('.culture-card').first().click();
await page.waitForSelector('.culture-route', { timeout: 10000 });
await page.waitForTimeout(700);

check('路线详情显示融合区块', await page.locator('.fusion-block').count() === 1);
check('融合引文有内容', (await page.locator('.fusion-bridge').textContent() || '').length >= 10);
check('融合叙事有内容', (await page.locator('.fusion-text').textContent() || '').length >= 120);
check('景点融合卡片可见', await page.locator('.fusion-spot').count() >= 1,
  String(await page.locator('.fusion-spot').count()));
const blockBox = await page.locator('.fusion-block').boundingBox();
check('融合区块未横向溢出', !!blockBox && blockBox.x >= 0 && blockBox.x + blockBox.width <= 1440,
  blockBox ? `${Math.round(blockBox.x)} + ${Math.round(blockBox.width)}` : 'null');

// 景点详情侧的融合视角
await page.locator('.culture-back').click();
await page.waitForTimeout(400);
await page.locator('.search-input').first().fill('湄洲岛妈祖祖庙');
await page.waitForTimeout(1200);
await page.locator('.search-dropdown .search-item').first().click().catch(() => {});
await page.waitForTimeout(1600);
const cip = await page.locator('.cip-fusion').count();
check('景点详情出现融合视角', cip >= 1, String(cip));

// 窄屏
await page.setViewportSize({ width: 375, height: 667 });
await page.waitForTimeout(600);
const overflow = await page.evaluate(() =>
  document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('375px 无横向溢出', overflow <= 1, `overflow=${overflow}`);

check('全程无 pageerror', errs.length === 0, errs.slice(0, 3).join(' | ') || '0');
console.log(`\n=== 融合内容验收结果: ${pass}/${pass + fail} 通过 ===`);
await browser.close();
if (fail > 0) process.exitCode = 1;
