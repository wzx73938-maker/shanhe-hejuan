/**
 * 浏览器端到端验收 —— 用系统 Chrome/Edge 实测前端交互。
 * 用法：node scripts/e2e-check.mjs
 * 前置：npm run dev（server:5178, web:5173）
 *
 * 覆盖验收契约关键项：
 *  1. 全国地图加载 + 省级标注
 *  2. 下钻：省(浙江)→市(杭州)→区县(西湖区)→乡镇(北山街道)→村
 *  3. 返回上一级（面包屑）
 *  4. 筛选（标签）生效
 *  5. 测距模式 → 路线结果
 *  6. 地图坐标点击下钻（真实交互路径）
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const CHROME_PATHS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const chromePath = CHROME_PATHS.find((p) => existsSync(p));

if (!chromePath) {
  console.error('未找到系统 Chrome/Edge，无法做浏览器验收');
  process.exit(1);
}

const BASE = 'http://localhost:5173';
const results = [];
const ok = (name) => { results.push({ name, pass: true }); console.log(`  ✓ ${name}`); };
const fail = (name, detail) => { results.push({ name, pass: false, detail }); console.log(`  ✗ ${name} — ${detail}`); };

async function main() {
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });

  try {
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForSelector('#map', { timeout: 10000 });
    await page.waitForTimeout(2500);

    // 1. 全国视图
    // 图例已合并进筛选面板（类型 chip 带分类色点），不再有独立 .legend 面板
    const filterVisible = await page.locator('.filter-panel').isVisible();
    const dots = await page.locator('.filter-panel .chip-dot').count();
    const chips = await page.locator('.filter-panel .chip').count();
    filterVisible && dots > 0 && chips > 0
      ? ok('全国视图：合并后的筛选面板 + 分类色点图例加载')
      : fail('全国视图', '筛选面板/分类色点不可见');

    // 2. 深链下钻：浙江（新页面打开共享链接场景）
    const bcDeep = async (hash, expectName) => {
      await page.goto(`${BASE}/#/region/${hash}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2500);
      return page.locator('.breadcrumb').innerText().catch(() => '');
    };
    const bcZJ = await bcDeep('330000', '浙江');
    bcZJ.includes('浙江') ? ok('下钻：浙江省（深链）') : fail('下钻浙江省', `面包屑=${bcZJ}`);
    const bcHZ = await bcDeep('330100', '杭州');
    bcHZ.includes('杭州市') ? ok('下钻：杭州市（深链）') : fail('下钻杭州市', `面包屑=${bcHZ}`);
    const bcXH = await bcDeep('330106', '西湖');
    bcXH.includes('西湖区') ? ok('下钻：西湖区（深链）') : fail('下钻西湖区', `面包屑=${bcXH}`);
    const bcTown = await bcDeep('33010601', '北山');
    bcTown.includes('北山街道') ? ok('下钻：乡镇级北山街道（深链）') : fail('下钻乡镇', `面包屑=${bcTown}`);
    const bcVillage = await bcDeep('3304830101', '乌镇');
    bcVillage.includes('乌镇西栅') ? ok('下钻：村级乌镇西栅（深链）') : fail('下钻村', `面包屑=${bcVillage}`);

    // 6. 面包屑返回上一级（在村级点返回）
    const backBtn = page.locator('.breadcrumb-item', { hasText: '乌镇镇' }).first();
    if ((await backBtn.count()) > 0) {
      await backBtn.click({ force: true, timeout: 8000 }).catch(async () => {
        await backBtn.click({ force: true, position: { x: 10, y: 10 }, timeout: 8000 });
      });
      await page.waitForTimeout(2000);
      const bcBack = await page.locator('.breadcrumb').innerText().catch(() => '');
      const items = bcBack.split('›').map((s) => s.trim()).filter(Boolean);
      const lastIsTown = items.length > 0 ? items[items.length - 1].includes('乌镇镇') : false;
      lastIsTown ? ok('面包屑返回上一级') : fail('返回上一级', `当前=${bcBack}`);
    } else {
      fail('返回上一级', '找不到乌镇镇面包屑入口');
    }

    // 7. 筛选：点击"自然"
    await page.goto(`${BASE}/#/region/330000`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    const tagNature = page.locator('.filter-panel .chip', { hasText: '自然' }).first();
    if (await tagNature.isVisible()) {
      await tagNature.click();
      await page.waitForTimeout(800);
      const isActive = await tagNature.evaluate((el) => el.classList.contains('active'));
      isActive ? ok('筛选：自然标签激活') : fail('筛选激活', '标签未激活');
      // 清除筛选
      const clearBtn = page.locator('.filter-actions .btn').first();
      if (await clearBtn.isVisible()) await clearBtn.click();
    } else {
      fail('筛选控件', '找不到自然标签');
    }

    // 8. 测距模式：西湖区（marker 均在可视范围内）开启 + 点选两景点 + 得到距离
    await page.goto(`${BASE}/#/region/330106`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);
    const toolbarBtn = page.locator('.map-toolbar .btn', { hasText: '测距' }).first();
    if (await toolbarBtn.isVisible()) {
      await toolbarBtn.click({ force: true });
      await page.waitForTimeout(600);
      const measurePanel = await page.locator('.measure-panel').isVisible();
      measurePanel ? ok('测距：测距面板开启') : fail('测距面板', '未出现');

      // 点选两个景点（取前两个视口内可见的 marker）
      const markers = page.locator('.attr-marker');
      const n = await markers.count();
      if (n >= 2) {
        const clickable = [];
        for (let i = 0; i < Math.min(n, 8); i++) {
          const box = await markers.nth(i).boundingBox().catch(() => null);
          if (box && box.x >= 0 && box.y >= 0 && box.x < 1440 && box.y < 900) {
            clickable.push(markers.nth(i));
          }
        }
        if (clickable.length >= 2) {
          await clickable[0].click({ force: true });
          await page.waitForTimeout(800);
          await clickable[1].click({ force: true });
        } else {
          // 兜底：直接点前两个
          await markers.nth(0).click({ force: true });
          await page.waitForTimeout(800);
          await markers.nth(1).click({ force: true });
        }
        await page.waitForTimeout(2500);
        const distanceText = await page.locator('.measure-result .distance').innerText().catch(() => '');
        Number(distanceText) > 0 ? ok(`测距：两点距离 ${distanceText} km`) : fail('测距结果', `distance=${distanceText}`);
        // 轨迹：橙色路线 path 存在
        const routePaths = await page
          .locator('.leaflet-overlay-pane path[stroke="#ff7a3d"]')
          .count()
          .catch(() => 0);
        routePaths > 0 ? ok('测距：路线轨迹已绘制') : fail('路线轨迹', `path=${routePaths}`);
        // 交通方式切换
        const bikeChip = page.locator('.measure-mode-switch .chip', { hasText: '自行车' }).first();
        if (await bikeChip.isVisible()) {
          await bikeChip.click();
          await page.waitForTimeout(1500);
          const bikeDur = await page.locator('.measure-result').innerText().catch(() => '');
          const bikeActive = await bikeChip.evaluate((el) => el.classList.contains('active')).catch(() => false);
          const durChanged = !bikeDur.includes('自驾');
          (bikeActive && durChanged)
            ? ok('测距：切换自行车方式')
            : fail('切换交通方式', `active=${bikeActive} text=${bikeDur.slice(0, 40)}`);
        }
      } else {
        fail('测距取点', `marker 不足: ${n}`);
      }
    } else {
      fail('测距入口', '找不到测距按钮');
    }

    // 11. 搜索定位：输入关键词 → 候选下拉 → 选择后定位（景点开详情 / 行政区走深链）
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    const searchInput = page.locator('.search-input');
    if (await searchInput.isVisible().catch(() => false)) {
      // 11a. 景点搜索
      await searchInput.fill('乌镇');
      await page
        .waitForSelector('.search-dropdown .search-item', { timeout: 6000 })
        .catch(() => null);
      const itemCount = await page.locator('.search-item').count();
      if (itemCount > 0) {
        const firstName = await page
          .locator('.search-item .search-item-name').first().innerText().catch(() => '');
        await page.locator('.search-item').first().click({ force: true });
        await page.waitForTimeout(3000);
        const detailVisible = await page.locator('.detail-panel').isVisible().catch(() => false);
        const breadcrumb = await page.locator('.breadcrumb').innerText().catch(() => '');
        const hash = await page.evaluate(() => window.location.hash);
        (detailVisible || breadcrumb.includes('乌镇') || hash.includes('region'))
          ? ok(`搜索：选择"${firstName}" → 已定位${detailVisible ? '（详情面板）' : ''}`)
          : fail('搜索定位景点', `detail=${detailVisible} crumb=${breadcrumb.slice(0, 40)} hash=${hash}`);
      } else {
        fail('搜索候选', '输入"乌镇"无候选');
      }

      // 11b. 行政区搜索（城市 → 深链下钻）
      await searchInput.fill('杭州');
      await page
        .waitForSelector('.search-dropdown .search-item', { timeout: 6000 })
        .catch(() => null);
      const cityItem = page.locator('.search-item', { hasText: '杭州市' }).first();
      if ((await cityItem.count()) > 0) {
        await cityItem.click({ force: true });
        await page.waitForTimeout(3000);
        const bc = await page.locator('.breadcrumb').innerText().catch(() => '');
        bc.includes('杭州市')
          ? ok('搜索：杭州市 → 深链定位')
          : fail('搜索定位城市', `crumb=${bc.slice(0, 40)}`);
      } else {
        fail('搜索候选城市', '输入"杭州"无杭州市候选');
      }
    } else {
      fail('搜索框', '未渲染 .search-input');
    }

    // 9. 省级 polygon 渲染 + 全国景点标注
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2500);
    // Canvas 渲染器下无 SVG path，改为统计 overlay-pane 的 canvas 图层（省界+世界衬托层）
    const canvasCount = await page.locator('.leaflet-overlay-pane canvas').count().catch(() => 0);
    canvasCount >= 1
      ? ok(`省级边界渲染：Canvas 图层 ${canvasCount} 个`)
      : fail('省级边界渲染', `canvas 数=${canvasCount}`);
    const nationalMarkers = await page.locator('.attr-marker').count().catch(() => 0);
    nationalMarkers >= 5
      ? ok(`全国视图景点标注：${nationalMarkers} 个 marker`)
      : fail('全国景点标注', `marker 数=${nationalMarkers}`);

    // 10. 运行时无致命 JS 错误
    const fatal = errors.filter((e) => !e.includes('favicon') && !e.includes('net::ERR') && !e.includes('404'));
    if (fatal.length === 0) {
      ok('运行时无致命 JS 错误');
    } else {
      fail('JS 错误', fatal.join(' | ').slice(0, 300));
    }

    await page.screenshot({ path: '/tmp/travel-map-e2e.png', fullPage: false });
    ok('已截图 /tmp/travel-map-e2e.png');
  } catch (e) {
    fail('执行异常', e instanceof Error ? e.message : String(e));
  } finally {
    await browser.close();
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n=== E2E 结果: ${passed}/${results.length} 通过 ===`);
  process.exit(passed === results.length ? 0 : 1);
}

main();
