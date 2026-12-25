/**
 * 新增功能的浏览器验收 —— 覆盖收藏夹/行程、URL 状态同步、附近景点、
 * 搜索空态、toast、离线横幅、骨架屏这些"没有后端测试能覆盖"的行为。
 *
 * 用法：node scripts/e2e-new-features.mjs
 * 前置：npm run dev（server:5178, web:5173）
 *
 * 与 e2e-check.mjs 的关系：不重复它的下钻/筛选/测距用例，只验本轮新增的部分。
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
const results = [];
const ok = (n) => { results.push({ n, pass: true }); console.log(`  \u2713 ${n}`); };
const fail = (n, d) => { results.push({ n, pass: false, d }); console.log(`  \u2717 ${n} \u2014 ${d}`); };

async function main() {
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    // 瓦片 404 / 网络抖动不算回归，只盯真正的运行时异常
    if (m.type() === 'error' && !/tile|ERR_|Failed to load resource|net::/i.test(m.text())) {
      errors.push(`console: ${m.text()}`);
    }
  });

  const boot = async (hash = '') => {
    // 加一次性查询参数强制整文档重载：只改 hash 的 goto 是同文档导航，
    // 页面不会重新初始化，测的就不是"打开这条分享链接"的真实场景了。
    await page.goto(`${BASE}/?r=${Date.now()}${hash}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    try {
      await page.waitForSelector('#map', { timeout: 15000 });
    } catch (e) {
      const diag = await page.evaluate(() => ({
        hash: window.location.hash,
        hasSkeleton: !!document.querySelector('.boot-skeleton'),
        bodyText: (document.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 200),
      }));
      fail(`首屏渲染失败 hash=${hash}`, JSON.stringify(diag));
      throw e;
    }
    await page.waitForTimeout(2200);
  };

  try {
    /* ---------- 0. 首屏结构预期 ---------- */
    // 说明：2026-11-12 版无 hash 时 restoreFromHash 同步完成，骨架屏可能一闪而过。
    // 因此不再强依赖节流 provinces 观察骨架屏，改为断言"首屏有结构且不白屏"。
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 20000 });
    // React 挂载晚于 domcontentloaded，等首屏节点出现再断言，避免误判空白
    await page.waitForSelector('.app, .boot-skeleton', { timeout: 10000 }).then(
      () => ok('首屏结构预期：无白屏'),
      () => fail('首屏结构预期', '10s 内页面仍完全空白'),
    );
    await page.waitForSelector('#map', { timeout: 15000 });
    await page.waitForTimeout(2200);

    /* ---------- 1. URL 状态同步：筛选进 hash ---------- */
    const natureChip = page.locator('.filter-panel .chip', { hasText: '自然' }).first();
    await natureChip.click();
    await page.waitForTimeout(400);
    let hash = await page.evaluate(() => window.location.hash);
    hash.includes('tags=nature')
      ? ok(`筛选写入 hash：${hash}`)
      : fail('筛选写入 hash', `hash=${hash}`);

    const fiveA = page.locator('.filter-panel .chip', { hasText: '5A级景区' }).first();
    await fiveA.click();
    await page.waitForTimeout(400);
    hash = await page.evaluate(() => window.location.hash);
    hash.includes('types=5A') && hash.includes('tags=nature')
      ? ok(`多维筛选写入 hash：${hash}`)
      : fail('多维筛选写入 hash', `hash=${hash}`);

    /* ---------- 2. 刷新后筛选还原（分享链接的核心承诺） ---------- */
    const sharedHash = await page.evaluate(() => window.location.hash);
    await boot(sharedHash);
    const restored = await page.evaluate(() => ({
      hash: window.location.hash,
      pressed: [...document.querySelectorAll('.filter-panel .chip.active')].map((b) => b.textContent.trim()),
    }));
    restored.pressed.some((t) => t.includes('自然')) && restored.pressed.some((t) => t.includes('5A'))
      ? ok(`刷新后筛选还原：${restored.pressed.join(' / ')}`)
      : fail('刷新后筛选还原', `active=${JSON.stringify(restored.pressed)}`);
    restored.hash === sharedHash
      ? ok('刷新后 hash 未被回写污染（幂等）')
      : fail('hash 幂等', `写入=${sharedHash} 回读=${restored.hash}`);

    /* ---------- 3. 非法 hash 参数宽容丢弃 ---------- */
    await boot('/#/region/330000?tags=notarealtag&types=ZZZ&measure=flying');
    const badTolerant = await page.evaluate(() => ({
      chips: document.querySelectorAll('.filter-panel .chip.active').length,
      measure: !!document.querySelector('.measure-panel'),
    }));
    badTolerant.chips === 0 && badTolerant.measure === false
      ? ok('非法 hash 参数被丢弃（宽容解析，未白屏）')
      : fail('非法 hash 参数', JSON.stringify(badTolerant));

    /* ---------- 4. 清除筛选后 hash 收敛回纯深链 ---------- */
    await boot();
    await page.locator('.filter-panel .chip', { hasText: '历史' }).first().click();
    await page.waitForTimeout(300);
    await page.locator('.filter-actions .btn', { hasText: '清除筛选' }).click();
    await page.waitForTimeout(400);
    hash = await page.evaluate(() => window.location.hash);
    !hash.includes('tags=')
      ? ok(`清除筛选后 hash 收敛：${hash}`)
      : fail('清除筛选后 hash', `hash=${hash}`);

    /* ---------- 5. 搜索空态 ---------- */
    await page.locator('.search-input').fill('zzz不存在的地点zzz');
    await page.waitForTimeout(900);
    const emptyText = await page.locator('.search-item-empty').first().innerText().catch(() => '');
    emptyText.includes('未找到')
      ? ok(`搜索无匹配空态：${emptyText}`)
      : fail('搜索空态', `实际="${emptyText}"`);

    /* ---------- 6. 附近景点 ---------- */
    // 取样点：桐乡市（330483）里的乌镇景区 —— 唯一有详情且 30km 内确有其他景点的区县，
    // 换别的区县 nearby 会是空数组，测的就不是真实场景了。
    const SAMPLE_ADCODE = '330483';
    await boot(`/#/region/${SAMPLE_ADCODE}`);
    const firstName = await page.evaluate(async (adcode) => {
      const r = await fetch(`/api/attractions?regionAdcode=${adcode}`);
      const j = await r.json();
      const withDetail = j.items.find((m) => m.hasDetail) ?? j.items[0];
      return withDetail?.name ?? '';
    }, SAMPLE_ADCODE);
    if (firstName) {
      await page.locator('.search-input').fill(firstName);
      await page.waitForTimeout(900);
      await page.locator('.search-item').first().click();
      await page.waitForTimeout(2600);
      const detailOpen = await page.locator('.detail-panel').isVisible().catch(() => false);
      detailOpen ? ok(`景点详情打开：${firstName}`) : fail('景点详情打开', '.detail-panel 不可见');

      /* ---------- 7. 收藏 ---------- */
      await page.locator('.btn-star').click();
      await page.waitForTimeout(500);
      const toastAfterFav = await page.locator('.toast').first().innerText().catch(() => '');
      toastAfterFav.includes('已收藏')
        ? ok(`收藏 toast 回音：${toastAfterFav.trim()}`)
        : fail('收藏 toast', `实际="${toastAfterFav}"`);

      const lsFav = await page.evaluate(() => localStorage.getItem('travelmap:favorites:v1'));
      lsFav && lsFav.includes(firstName)
        ? ok('收藏写入 localStorage')
        : fail('收藏持久化', `localStorage=${String(lsFav).slice(0, 80)}`);

      /* ---------- 8. 加入行程 ---------- */
      await page.locator('.detail-actions button', { hasText: '加入行程' }).click();
      await page.waitForTimeout(500);
      const lsTrip = await page.evaluate(() => localStorage.getItem('travelmap:trip:v1'));
      lsTrip && lsTrip.includes(firstName)
        ? ok('加入行程写入 localStorage')
        : fail('行程持久化', `localStorage=${String(lsTrip).slice(0, 80)}`);
      const inTripBtn = await page.locator('.detail-actions button', { hasText: '已在行程' }).isVisible().catch(() => false);
      inTripBtn ? ok('按钮态切换为「已在行程」且禁用') : fail('按钮态', '未显示已在行程');

      /* ---------- 9. 附近景点（折叠 → 展开 → 加载） ---------- */
      await page.locator('.detail-actions button', { hasText: '附近景点' }).click();
      await page.waitForTimeout(1600);
      const nearbyCount = await page.locator('.nearby-item').count();
      nearbyCount > 0
        ? ok(`附近景点加载：${nearbyCount} 条`)
        : fail('附近景点', `条目数=${nearbyCount}`);

      /* ---------- 10. 行程面板 + 导出 ---------- */
      // 设计约定：详情面板与行程面板互斥。先验"开着详情时点不开行程"，
      // 再关掉详情，确认行程面板这时才出现。
      await page.locator('.header-actions .btn-plain', { hasText: '我的旅行' }).click();
      await page.waitForTimeout(700);
      const openedWhileDetail =
        (await page.locator('.trip-panel').isVisible().catch(() => false)) &&
        (await page.locator('.detail-panel').isVisible().catch(() => false));
      !openedWhileDetail
        ? ok('行程面板不与详情面板叠压（互斥）')
        : fail('面板互斥', '两者同时可见');

      // 按钮已被点过处于 on 态，这里要的是"确保打开"而不是"再点一次"
      const ensureTripOpen = async () => {
        if (!(await page.locator('.trip-panel').isVisible().catch(() => false))) {
          await page.locator('.header-actions .btn-plain', { hasText: '我的旅行' }).click();
          await page.waitForTimeout(800);
        }
      };
      const closeDetail = page.locator('.detail-panel button', { hasText: '✕' }).first();
      if (await closeDetail.isVisible().catch(() => false)) await closeDetail.click();
      await page.waitForTimeout(500);
      await ensureTripOpen();
      const panelVisible = await page.locator('.trip-panel').isVisible().catch(() => false);
      panelVisible ? ok('我的旅行面板打开') : fail('行程面板', '.trip-panel 不可见');

      const tripRows = await page.locator('.trip-list .trip-item').count();
      tripRows > 0 ? ok(`行程列表渲染：${tripRows} 条`) : fail('行程列表', `行数=${tripRows}`);

      const summaryText = await page.locator('.trip-summary').innerText().catch(() => '');
      summaryText.includes('直线') && summaryText.includes('天')
        ? ok(`行程汇总：${summaryText.replace(/\s+/g, ' ').slice(0, 60)}`)
        : fail('行程汇总', `实际="${summaryText}"`);

      await page.locator('.trip-actions .btn', { hasText: '导出文本' }).click();
      await page.waitForTimeout(600);
      const exportText = await page.locator('.export-area').inputValue().catch(() => '');
      exportText.includes(firstName)
        ? ok(`行程文本导出含景点名（前 ${exportText.length} 字）`)
        : fail('行程导出', `内容前 80 字="${exportText.slice(0, 80)}"`);

      /* ---------- 11. 刷新后收藏与行程仍在 ---------- */
      await boot();
      await ensureTripOpen();
      await page.waitForTimeout(600);
      const favTabCount = await page.locator('.trip-tab', { hasText: '收藏夹' }).innerText().catch(() => '');
      favTabCount.includes('1')
        ? ok(`刷新后收藏仍在：${favTabCount.trim()}`)
        : fail('刷新后收藏', `tab 文案="${favTabCount.trim()}"`);
    } else {
      fail('景区取样', '未能取到测试景点');
    }

    /* ---------- 12. 离线横幅 ---------- */
    await page.context().setOffline(true);
    await page.waitForTimeout(600);
    const offlineShown = await page.locator('.offline-banner').isVisible().catch(() => false);
    offlineShown ? ok('离线横幅出现') : fail('离线横幅', '未出现');
    await page.context().setOffline(false);
    await page.waitForTimeout(600);
    const offlineGone = !(await page.locator('.offline-banner').isVisible().catch(() => false));
    offlineGone ? ok('恢复联网后横幅撤除') : fail('离线横幅撤除', '仍可见');

    /* ---------- 13. 无 runtime 错误 ---------- */
    if (errors.length === 0) ok('全程无未捕获运行时错误');
    else fail('运行时错误', errors.slice(0, 5).join(' | '));
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});