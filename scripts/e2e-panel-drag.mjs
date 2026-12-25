/**
 * 面板自由拖动专项验收。
 * 运行前需先启动 npm run dev（web 5173 / api 5178）。
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const BASE = process.argv[2] ?? 'http://localhost:5173';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { (ok ? pass++ : fail++); console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? ' | ' + extra : ''}`); };

const rectOf = (sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) };
}, sel);

/** 在标题栏左侧 padding 区按下（避开 tab/关闭按钮），拖动指定位移 */
async function drag(handleSel, dx, dy) {
  const h = await page.locator(handleSel).boundingBox();
  if (!h) return false;
  const x = h.x + 2, y = h.y + Math.min(3, h.height / 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  return true;
}

// HMR 活跃时 networkidle 可能一直等不到，改用 domcontentloaded + 显式等 .app。
await page.goto(`${BASE}/#/region/330000`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.app', { timeout: 25000 });
await page.waitForTimeout(1800);
console.log('面板自由拖动验收');

// 1. 工具箱（absolute）确实能被拖走
const before = await rectOf('.map-toolbox');
await drag('.toolbox-tabs', -160, 120);
const after = await rectOf('.map-toolbox');
check('工具箱拖动生效', !!before && !!after && (after.left !== before.left || after.top !== before.top),
  `${before?.left},${before?.top} → ${after?.left},${after?.top}`);

const dragged = await page.locator('.map-toolbox').getAttribute('data-dragged');
check('写入 data-dragged 标记', dragged === '1', String(dragged));
const translate = await page.evaluate(() => document.querySelector('.map-toolbox')?.style.translate);
check('使用独立 translate 属性', !!translate && translate.includes('px'), translate || '(空)');
check('复位按钮出现', await page.locator('.map-toolbox .panel-drag-reset:visible').count() > 0);

// 2. 刷新后位置仍在（localStorage 持久化）
const stored = await page.evaluate(() => localStorage.getItem('travelmap:panel-pos:v1:map-toolbox'));
check('位置写入 localStorage', !!stored, stored || '(空)');
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.map-toolbox', { timeout: 25000 });
await page.waitForTimeout(1200);
const restored = await rectOf('.map-toolbox');
check('刷新后位置保持', Math.abs(restored.left - after.left) <= 2 && Math.abs(restored.top - after.top) <= 2,
  `${restored.left},${restored.top}`);

// 3. 拖到视口边缘不出界
await drag('.toolbox-tabs', -1400, -1200);
const edge = await rectOf('.map-toolbox');
check('拖到左上角仍留在视口内', !!edge && edge.left >= 0 && edge.top >= 0, JSON.stringify(edge));
await drag('.toolbox-tabs', 3000, 3000);
const edge2 = await rectOf('.map-toolbox');
check('拖到右下角仍留在视口内', !!edge2 && edge2.right <= 1440 && edge2.bottom <= 900, JSON.stringify(edge2));

// 4. 复位按钮：回默认位置、清标记、让位规则恢复
await page.locator('.map-toolbox .panel-drag-reset').click();
await page.waitForTimeout(400);
const resetRect = await rectOf('.map-toolbox');
check('复位回到默认位置', Math.abs(resetRect.left - before.left) <= 2 && Math.abs(resetRect.top - before.top) <= 2,
  `${resetRect.left},${resetRect.top}`);
check('复位清除 data-dragged', await page.locator('.map-toolbox').getAttribute('data-dragged') === null);
check('复位清除 localStorage', await page.evaluate(() => localStorage.getItem('travelmap:panel-pos:v1:map-toolbox')) === null);
check('复位入口始终可见', await page.locator('.map-toolbox .panel-drag-reset:visible').count() === 1);

// 5. 拖动与 resize 把手共存：拖完仍能改高度
await drag('.toolbox-tabs', -120, 60);
const rz = await page.locator('.map-toolbox .panel-resizer').boundingBox();
const h0 = (await rectOf('.map-toolbox')).h;
if (rz) {
  await page.mouse.move(rz.x + rz.width / 2, rz.y + rz.height / 2);
  await page.mouse.down();
  await page.mouse.move(rz.x + rz.width / 2, rz.y + rz.height / 2 - 120, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(350);
}
const h1 = (await rectOf('.map-toolbox')).h;
check('拖动后 resize 把手仍可用', h1 > h0, `${h0} → ${h1}`);

// 6. 标题栏按钮点击不触发拖动
const leftBeforeDrag = (await rectOf('.map-toolbox')).left;
await page.locator('.toolbox-tab').nth(1).click();
await page.waitForTimeout(300);
const afterTab = await rectOf('.map-toolbox');
check('点 tab 不会误触发拖动', Math.abs(afterTab.left - leftBeforeDrag) <= 2);
check('tab 切换仍然生效', await page.locator('.toolbox-tab.on').count() > 0);

// 7. 拖走后打开详情面板，不被 right:452px 弹开
const pinned = (await rectOf('.map-toolbox')).right;
await page.locator('.search-input').first().fill('乌镇');
await page.waitForTimeout(1100);
await page.locator('.search-dropdown .search-item').first().click().catch(() => {});
await page.waitForTimeout(1600);
const afterDetail = await rectOf('.map-toolbox');
check('打开详情面板后工具箱未被让位规则弹开', Math.abs(afterDetail.right - pinned) <= 2, `${pinned} → ${afterDetail.right}`);

// 8. 文化抽屉（fixed）也能拖
await page.getByRole('button', { name: /文化地图/ }).click();
await page.waitForSelector('.culture-board', { timeout: 10000 });
await page.waitForTimeout(700);
const cb0 = await rectOf('.culture-board');
await drag('.culture-head', -120, -80);
const cb1 = await rectOf('.culture-board');
check('fixed 定位的文化抽屉也能拖动', cb1.left !== cb0.left || cb1.top !== cb0.top,
  `${cb0.left},${cb0.top} → ${cb1.left},${cb1.top}`);
check('抽屉写入独立标记', await page.locator('.culture-board').getAttribute('data-dragged') === '1');

// 9. 收起态不被 translate 移走
await page.locator('.culture-head-actions button', { hasText: '收起' }).click();
await page.waitForTimeout(400);
const collapsed = await page.evaluate(() => {
  const el = document.querySelector('.culture-board');
  return { translate: el?.style.translate, height: Math.round(el?.getBoundingClientRect().height ?? 0) };
});
check('收起态不应用位移', !collapsed.translate, JSON.stringify(collapsed));

// 10. 禁用 localStorage 不崩、本次会话仍可拖
await page.getByRole('button', { name: /文化地图/ }).click().catch(() => {});
await page.waitForTimeout(300);
await page.evaluate(() => {
  Storage.prototype.setItem = function () { throw new DOMException('blocked', 'QuotaExceededError'); };
  Storage.prototype.getItem = function () { return null; };
});
const beforeNoStorage = await rectOf('.map-toolbox');
await drag('.toolbox-tabs', -60, 40);
const afterNoStorage = await rectOf('.map-toolbox');
check('localStorage 被禁用时仍能拖动且页面不崩',
  afterNoStorage.left !== beforeNoStorage.left || afterNoStorage.top !== beforeNoStorage.top,
  `${beforeNoStorage.left} → ${afterNoStorage.left}`);

check('全程无 pageerror', errors.length === 0, errors.slice(0, 3).join(' | ') || '0');
console.log(`\n=== 拖动验收结果: ${pass}/${pass + fail} 通过 ===`);
await browser.close();
if (fail > 0) process.exitCode = 1;
