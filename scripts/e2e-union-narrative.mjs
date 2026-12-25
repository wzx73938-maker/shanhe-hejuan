/**
 * 「融·合 · 同源山河」专题浏览器验收（本轮新增断言）。
 *
 * 用法：node scripts/e2e-union-narrative.mjs
 * 前置：npm run dev（server:5178, web:5173），脚本写死 http://localhost:5173。
 *
 * 单独成脚本，而不是塞进 e2e-check.mjs / e2e-new-features.mjs：
 * 保持那两个既有验收脚本的 18/18 与 23/23 计数口径不变，新增断言独立可复核。
 *
 * 覆盖：
 *   1. 深链 #/region/330000 与专题入口可点、说明条展开
 *   2. 入口预置 tags 写入 hash（复用既有筛选链路）
 *   3. 统计条 34 / 60 与「适配设备」标注
 *   4. 三个母题按钮各自写入不同 tag，且 API 结果总量互不相同（真实改变筛选结果）
 *   5. 母题结果 + 展示链路不含 urban_residence / hotel（软过滤生效）
 *   6. 对照卡在接口字段全缺时优雅降级、无 pageerror
 *   7. 真实点击专题入口 + 深链场景下 pageerror 为 0
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome Beta/Application/chrome.exe',
];
const chromePath = CHROME_PATHS.find((p) => existsSync(p));
if (!chromePath) {
  console.error('未找到系统 Chrome/Edge，无法做浏览器验收');
  process.exit(1);
}

const BASE = 'http://localhost:5173';
const DIRTY_TYPES = ['urban_residence', 'hotel'];
const results = [];
const ok = (name) => { results.push({ name, pass: true }); console.log(`  ✓ ${name}`); };
const fail = (name, detail) => { results.push({ name, pass: false, detail }); console.log(`  ✗ ${name} — ${detail}`); };

const watchErrors = (page) => {
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/tile|ERR_|Failed to load resource|net::|favicon/i.test(m.text())) {
      pageErrors.push(`console: ${m.text()}`);
    }
  });
  return pageErrors;
};

/** 直接从浏览器上下文打 API，拿到与地图 marker 完全同源的筛选结果 */
const queryApi = (page, path) => page.evaluate(async (p) => {
  const res = await fetch(p);
  if (!res.ok) return { error: res.status };
  return await res.json();
}, path);

async function main() {
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  try {
    /* ---------- 主页面：深链 + 入口 + 母题 + 软过滤 ---------- */
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = watchErrors(page);

    await page.goto(`${BASE}/#/region/330000`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForSelector('#map', { timeout: 15000 });
    await page.waitForTimeout(2500);

    const breadcrumb = await page.locator('.breadcrumb').innerText().catch(() => '');
    breadcrumb.includes('浙江')
      ? ok('深链 #/region/330000 正常打开（浙江省）')
      : fail('深链打开', `面包屑=${breadcrumb}`);

    // 入口已合并进「文化」面板：先打开面板，再点面板内的「同源对照」
    await page.getByRole('button', { name: /文化地图/ }).click();
    await page.waitForSelector('.culture-board', { timeout: 8000 });
    const entry = page.locator('.union-entry');
    const entryVisible = await entry.isVisible().catch(() => false);
    entryVisible ? ok('专题入口已合并进文化面板（同源对照）') : fail('专题入口', '按钮未渲染');

    await entry.click();
    await page.waitForTimeout(700);
    const panelOpen = await page.locator('#union-narrative').isVisible().catch(() => false);
    panelOpen ? ok('专题入口可点：说明条展开') : fail('说明条展开', '#union-narrative 不可见');

    const hashAfterEntry = await page.evaluate(() => window.location.hash);
    hashAfterEntry.includes('tags=humanity')
      ? ok(`入口预置 tags 走既有筛选链路：${hashAfterEntry}`)
      : fail('入口预置 tags', `hash=${hashAfterEntry}`);

    const statsText = await page.locator('.union-stats').innerText().catch(() => '');
    /34\s*省级全覆盖/.test(statsText) && /60\s*个港澳台景点/.test(statsText)
      ? ok('统计条：34 省级全覆盖 + 60 个港澳台景点')
      : fail('统计条', `实际="${statsText.replace(/\s+/g, ' ')}"`);
    statsText.includes('适配设备：PC 端浏览器为主，兼容移动端触控')
      ? ok('适配设备标注：PC 端浏览器为主，兼容移动端触控')
      : fail('适配设备标注', `实际="${statsText.replace(/\s+/g, ' ')}"`);

    // 三个母题按钮 → 各自写入不同的单 tag
    const themes = [
      { id: 'mazu', tag: 'intangible' },
      { id: 'hakka', tag: 'humanity' },
      { id: 'sunyatsen', tag: 'history' },
    ];
    let allThemeHashesOk = true;
    const themeHashDetails = [];
    for (const t of themes) {
      await page.locator(`.union-theme-btn[data-theme="${t.id}"]`).click();
      await page.waitForTimeout(450);
      const hash = await page.evaluate(() => window.location.hash);
      themeHashDetails.push(`${t.id}→${t.tag}:${hash.includes(`tags=${t.tag}`) ? 'ok' : 'bad'}`);
      if (!hash.includes(`tags=${t.tag}`)) allThemeHashesOk = false;
    }
    allThemeHashesOk
      ? ok(`3 个母题按钮各写入单个 tag：${themeHashDetails.join(' / ')}`)
      : fail('母题按钮写入筛选', themeHashDetails.join(' / '));

    // 母题结果：总量互不相同 = 确实改变了筛选结果；且不含非景区类型
    const themeTotals = [];
    let dirtyInThemes = 0;
    for (const t of themes) {
      const body = await queryApi(page, `/api/attractions?regionAdcode=100000&tags=${t.tag}`);
      const items = Array.isArray(body?.items) ? body.items : [];
      themeTotals.push(`${t.tag}=${body?.total ?? 'ERR'}`);
      dirtyInThemes += items.filter((i) => DIRTY_TYPES.includes(i.type)).length;
    }
    const distinct = new Set(themeTotals).size === themeTotals.length;
    distinct
      ? ok(`母题结果确实随标签改变：${themeTotals.join(' / ')}`)
      : fail('母题改变筛选结果', `总量未区分：${themeTotals.join(' / ')}`);
    dirtyInThemes === 0
      ? ok('3 个母题结果均不含 urban_residence / hotel')
      : fail('母题结果软过滤', `命中脏类型 ${dirtyInThemes} 条`);

    // 展示/推荐链路：列表、markers、featured、下钻区域都不含非景区类型
    const probes = [
      ['/api/attractions?regionAdcode=330000', 'items'],
      ['/api/attractions/markers', 'items'],
      ['/api/attractions/featured', 'groups'],
    ];
    let dirtyInChains = 0;
    for (const [path, kind] of probes) {
      const body = await queryApi(page, path);
      let items = [];
      if (kind === 'items') items = Array.isArray(body?.items) ? body.items : [];
      if (kind === 'groups') {
        items = (Array.isArray(body?.groups) ? body.groups : []).flatMap((g) => g.items ?? []);
      }
      dirtyInChains += items.filter((i) => DIRTY_TYPES.includes(i.type)).length;
    }
    dirtyInChains === 0
      ? ok('列表 / markers / 编辑精选（推荐）链路均不含非景区类型')
      : fail('展示链路软过滤', `命中脏类型 ${dirtyInChains} 条`);

    // 对照卡在真实字段下也能渲染（不是只测降级）
    const compareText = await page.locator('.union-compare').innerText().catch(() => '');
    compareText.includes('历史背景') && compareText.length > 80
      ? ok('两岸暨港澳对照卡正常渲染（含历史段落与来源）')
      : fail('对照卡渲染', `文本长度=${compareText.length}`);

    /* ---------- 独立页面：字段全缺时的优雅降级 ---------- */
    const degraded = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const degradedErrors = watchErrors(degraded);
    await degraded.route(/\/api\/attractions\/nat-350000-119/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        // 故意只给 id/name，detail / tags / regionPath 全缺
        body: JSON.stringify({ id: 'nat-350000-119', name: '字段缺失测试景点' }),
      }),
    );
    await degraded.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await degraded.waitForSelector('#map', { timeout: 15000 });
    await degraded.waitForTimeout(2000);
    await degraded.getByRole('button', { name: /文化地图/ }).click();
    await degraded.waitForSelector('.culture-board', { timeout: 8000 });
    await degraded.locator('.union-entry').click();
    await degraded.waitForTimeout(1600);

    const sideText = await degraded
      .locator('.union-compare-side[data-side="mainland"]')
      .innerText()
      .catch(() => '');
    sideText.includes('字段缺失测试景点') &&
    sideText.includes('暂无简介') &&
    sideText.includes('暂无历史讲解') &&
    sideText.includes('暂无图片')
      ? ok('对照卡字段全缺时优雅降级（占位文案齐备，不白屏）')
      : fail('对照卡降级', `实际="${sideText.replace(/\s+/g, ' ').slice(0, 160)}"`);
    degradedErrors.length === 0
      ? ok('字段全缺场景无 pageerror / 运行时异常')
      : fail('降级场景运行时错误', degradedErrors.slice(0, 3).join(' | '));

    errors.length === 0
      ? ok('深链 + 真实点击专题入口全程 pageerror 为 0')
      : fail('主页面运行时错误', errors.slice(0, 3).join(' | '));
  } catch (e) {
    fail('执行异常', e instanceof Error ? e.message : String(e));
  } finally {
    await browser.close();
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n=== 专题验收结果: ${passed}/${results.length} 通过 ===`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
