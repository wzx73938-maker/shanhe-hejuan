/**
 * 宣传截图生成 —— 用系统 Chrome/Edge 截取当前版本关键界面到 docs/screenshots/。
 * 用法：node scripts/promo-shots.mjs（需 npm run dev 已启动）
 * 产出：national / province / attraction / search / district / measure 六张 1600x900。
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const chromePath = CHROME_PATHS.find((p) => existsSync(p));
if (!chromePath) {
  console.error('未找到系统 Chrome/Edge');
  process.exit(1);
}

const BASE = 'http://localhost:5173';
const OUT = 'docs/screenshots';
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // 1. 全国视图
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#map', { timeout: 15000 });
  await sleep(4500);
  await page.screenshot({ path: `${OUT}/01-national.png` });
  console.log('✓ 01-national.png');

  // 2. 省面板（点开北京市：主图 + 分支）
  const bj = page.locator('.region-label', { hasText: '北京' }).first();
  const box = await bj.boundingBox().catch(() => null);
  if (box) {
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(3000);
    await page.screenshot({ path: `${OUT}/02-province.png` });
    console.log('✓ 02-province.png (panel:', await page.locator('.province-panel').count(), ')');
  }

  // 3. 景点详情（故宫：深链后点 marker 或直接搜索定位）
  await page.goto(`${BASE}/#/region/110000`, { waitUntil: 'domcontentloaded' });
  await sleep(3500);
  const marker = page.locator('.attr-marker', { hasText: '故宫' }).first();
  const mbox = await marker.boundingBox().catch(() => null);
  if (mbox) {
    await page.mouse.click(mbox.x + mbox.width / 2, mbox.y + mbox.height / 2);
    await sleep(2500);
    await page.screenshot({ path: `${OUT}/03-attraction.png` });
    console.log('✓ 03-attraction.png (detail:', await page.locator('.detail-panel').count(), ')');
  }

  // 4. 搜索框（输入"乌镇"出候选）
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await sleep(3500);
  await page.locator('.search-input').fill('乌镇');
  await page.waitForSelector('.search-dropdown .search-item', { timeout: 6000 }).catch(() => null);
  await sleep(600);
  await page.screenshot({ path: `${OUT}/04-search.png` });
  console.log('✓ 04-search.png');

  // 5. 区县下钻（杭州西湖区：乡镇点位 + 轮廓 + 景点）
  await page.goto(`${BASE}/#/region/330106`, { waitUntil: 'domcontentloaded' });
  await sleep(4000);
  await page.screenshot({ path: `${OUT}/05-district.png` });
  console.log('✓ 05-district.png');

  // 6. 测距模式（开测距面板）
  const btn = page.locator('.map-toolbar .btn', { hasText: '测距' }).first();
  if (await btn.isVisible()) {
    await btn.click({ force: true });
    await sleep(1500);
    await page.screenshot({ path: `${OUT}/06-measure.png` });
    console.log('✓ 06-measure.png');
  }

  if (errors.length) console.log('pageerrors:', errors.join('; ').slice(0, 300));
  await browser.close();
}

main();
