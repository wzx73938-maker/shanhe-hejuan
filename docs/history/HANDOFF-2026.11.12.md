# 交接说明 · HANDOFF

> 交接日期：2026-11-12
> 交互更新：2026-11-13 已移除滚轮自动行政下钻与返回；滚轮只缩放，点击地区进入，通过路径或上级/全国按钮返回。详见 `docs/3D-UPDATE-2026.11.13.md`。
> 本文给**接手的人（和你的 Agent）**读。目标：30 分钟内能跑起来、能改对地方、不踩已知的坑。
> 本文数字按 **2026-11-12 23:00** 的数据强化结果整理。首轮`MOBILE_MAP_IMAGES_UPDATE.md`中的778个景点统计是后续新增35个景点前的历史快照。

---

## 0. 三十秒上手

```bash
cd "E:/TOPclaude_work/华灿杯—旅游地图/travel-map-updated-2026.11.12"
npm ci                 # 首次；Node 必须 >= 20.9
npm run dev            # 后端 5178 + 前端 5173（Vite 代理 /api /media /_AMapService）
```

- 打开 `http://localhost:5173`
- 只想看成品：`npm run build && npm start` → `http://localhost:5178`（单端口，生产模式）
- 双击 `start.bat` = 上面一键版（自动检查 Node、缺依赖自动 `npm ci`）
- 想打成压缩包给别人：双击 `打包分享.bat`（完整源码包 / 本轮变更包，基于 `docs/baseline-manifest.json`）

**本项目不是 git 仓库。** 仓库根在上层工作区，直接提交会把老 `travel-map` 的文件标记成删除。**改动前请手动复制整个目录做快照，本项目没有任何回滚能力。**

---

## 1. 这是什么，到哪一步了

中国旅游规划 Web 应用。全国 → 省 → 市 → 区县 → 乡镇逐级下钻，看景点、看省份特色、排路线、做行程收藏。

| 维度 | 现状 |
|---|---|
| 技术栈 | npm workspaces 单仓三包：`shared`(类型) / `server`(Express+TS) / `web`(React 18 + Vite + Leaflet) |
| 景点库 | **813 条**，全部有配图、全部有参考来源 |
| 覆盖 | 34 个省级区划；下钻链 国家→省→市→区县；乡镇有全国点位，村级只有 10 个试点 |
| 媒体 | `data/media` **2666 个文件 464.6 MB** |
| 特色 | 真实 DEM 立体地形（实验层）、自由缩放与点选地区、类型+筛选合并面板、行程收藏、测距、路线推荐 |
| 质量门 | `typecheck` 0 错 · `build` 通过 · `e2e-check` 18/18 · `e2e-new-features` 23/23 |

---

## 2. 目录地图（改什么去哪儿）

| 想改什么 | 从这里开始 |
|---|---|
| 页面结构 / 侧栏 / 开关 | `web/src/App.tsx` |
| 点选下钻、自由缩放 | `web/src/components/MapView.tsx` |
| 地图绘制本体（标记、边界、河流） | `web/src/map/leafletEngine.ts` |
| 地点搜索框 | `web/src/components/SearchBox.tsx` |
| 景点详情面板 | `web/src/components/DetailPanel.tsx` |
| 筛选面板（类型 + 标签合并） | `web/src/components/FilterPanel.tsx` |
| 区域导航（搜索/上级/全国/居中） | `web/src/components/RegionNavigator.tsx` |
| 行程收藏 | `web/src/components/TripPanel.tsx` |
| 发现 / 路线推荐界面 | `DiscoveryPanel.tsx` / `RouteRecommendPanel.tsx` |
| 3D 立体地形（实验） | `web/src/three/chinaBlock.ts`（几何）+ `web/src/components/China3DView.tsx`（React 壳） |
| 全站样式 | `web/src/styles/global.css`；3D 专属在 `province-3d.css` |
| 状态管理 | `web/src/store/useStore.ts`（`useSyncExternalStore` + reducer，无 Redux） |
| 链接分享 / 状态恢复 | `web/src/store/hashState.ts`、`persist.ts`、`web/src/utils/sharecode.ts` |
| 后端路由 | `server/src/routes/*.ts`，挂载点全在 `server/src/app.ts` |
| 路线推荐算法 | `server/src/lib/recommend.ts` |
| 数据读取 / 根路径 | `server/src/lib/dataStore.ts`、`paths.ts` |
| 可重建数据的生成脚本 | `scripts/`（先读 `scripts/README.md`，别盲跑） |

---

## 3. 数据层（最容易被改坏的地方）

### 3.1 景点主库 `data/attractions/attractions.json`（3.66 MB，813 条）

```jsonc
{
  "id": "zj-hangzhou-westlake",        // 全局唯一，同时是图片目录名
  "name": "杭州西湖风景名胜区",
  "type": "5A",                        // 5A/4A/3A/2A + hotel/residence/ancient_village/urban_residence
  "tags": ["nature","humanity","history","tangible"],
  "regionAdcode": "330106",            // 归属区县
  "regionPath": ["330000","330100","330106"],
  "location": [120.1384, 30.2455],     // [lng, lat] WGS-84 已转 GCJ-02
  "hasDetail": true,
  "detail": {
    "summary": "……",                    // 列表/卡片用
    "sections": [                       // 详情正文，按 id 渲染
      {"id":"sec-history","title":"历史背景","paragraphs":["……"]},
      {"id":"sec-spot","title":"核心看点","paragraphs":["……"]},
      {"id":"sec-play","title":"游玩建议","paragraphs":["……"]},
      {"id":"sec-practical","title":"实用信息","paragraphs":["……"]}
    ],
    "images": [{"url":"/media/attractions/zj-hangzhou-westlake/xxx.jpg", "..." : "..."}],
    "videos": [{"title":"…","url":"…","source":{"kind":"video","title":"央视网","url":"…","accessed":"2026-08-15"}}],
    "officialUrl": "https://westlake.hangzhou.gov.cn",
    "wikiUrl": "https://baike.baidu.com/item/…",
    "playDurationMinutes": 240,
    "references": [{"kind":"gov","title":"…","url":"…","accessed":"…"}],
    "practical": [{"label":"开放时间","value":"全天开放"},{"label":"门票","value":"…"}],
    "practicalSource": "…"
  }
}
```

**当前覆盖率**

| 项 | 数量 |
|---|---|
| 总数 | 813 |
| 有 `sec-history` / `sec-spot` / `sec-play` | 813 / 813 / 813 |
| 有 `sec-practical` 章节 | **581**（缺 232） |
| 有结构化 `detail.practical` | **581**（同上，两者同步） |
| 无配图 | **0** |
| 无 `references` | **0** |
| 有视频 | 19 |

类型分布：5A 272 / 4A 417 / 3A 87 / 2A 2 / `urban_residence` 31 / `ancient_village` 2 / `residence` 1 / `hotel` 1。

### 3.2 其他数据

| 路径 | 内容 | 能否重建 |
|---|---|---|
| `data/regions/provinces.json` | 34 个省基础信息 | 否，别删 |
| `data/regions/children/*.json` | 每级下级区划（数千个小 JSON） | 否 |
| `data/regions/boundaries/` | 边界多边形 | 否 |
| `data/regions/towns/`、`villages.json`、`town-profiles.json`、`neighbors.json` | 乡镇点位/档案/邻接 | 部分可重建 |
| `data/regions/province-images.json` | 省份配图 | 否 |
| `data/geo/rivers.json` `lakes.json` `terrain.json` `marine.json` | 河流湖泊地形海域 | 部分可重建 |
| `data/geo/dem/*.json`（35 个，3.3 MB） | 省级高程网格 `n=160, zoom=8` | **可**：`node scripts/build-dem.mjs`（需联网拉 AWS Terrain Tiles） |
| `data/media/` | 网页实引图片 | 否，464.6 MB，**压缩包要带** |
| `data/attractions/enrichment/` | 上轮数据补充的报告 + 备份 | 报告可留，**backup/ 48 MB 属过程产物，交付包建议剔除** |

---

## 4. 接口清单（挂载点在 `server/src/app.ts`）

| 前缀 | 说明 |
|---|---|
| `/api/regions`（带 `validateAdcodeParam`） | 行政区、下级区划、祖先链 |
| `/api/attractions` | `/` 列表（按 regionAdcode/types/tags 筛选，全国视图无筛选时做代表性抽样）· `/markers` 地图标记 · `/nearby` 周边 · `/featured` 精选分组 · `/:id` 完整详情 |
| `/api/provinces` | 省份特色信息 |
| `/api/search` | 全站搜索（单独限流 **30 次 / 10 秒 / IP**） |
| `/api/recommend` | 路线推荐 |
| `/api/route`（挂在 `/api` 下） | 测距/路径 |
| `/api/geo/china-boundaries` | 34 省边界（简化 1/3，带缓存） |
| `/api/geo/dem/:adcode` | 省级高程网格（adcode 白名单校验，带缓存） |
| `/api/geo/water` · `/api/health` | 水系 / 健康检查 |
| `/media/*` | `data/media` 静态托管 |
| `/_AMapService/*` | 高德代理（无 Key 时路线走 MOCK） |

全局限流 600 次 / 10 秒 / IP。

**注意**：`/`、`/markers`、`/featured` 三个接口只返回精简字段（`id/name/type/tags/location/regionAdcode/hasDetail` + 首图），**只有 `GET /api/attractions/:id` 带完整 `detail`**。地图标记、卡片、3D 都只用精简字段，所以改详情正文不会影响列表性能；而 2D 和 3D 的详情都走 `/:id`，数据一改两边同时生效，不需要在两处同步。

---

## 5. 前端关键机制（改之前必须知道）

1. **状态**：`useStore.ts` 里 `AppState` + reducer + `useSyncExternalStore`。动作：`SET_REGION_CHAIN` `PUSH_REGION` `BACK_REGION` `RESET_REGION` `TOGGLE_TAG/TYPE` `CLEAR_*` `SET_SHOW_3D` `SET_3D_PROVINCE` `SELECT_ATTRACTION` `SET_PROVINCE` `SET_TOWN` `MAP_FOCUS` `SET_MEASURE_*` `SET_ROUTE_*`。没有中间件、没有 thunk。
2. **下钻链**：`regionChain` 从国家开始逐级追加。地图点选与区域导航共用同一条链。
3. **防旧请求覆盖**：`web/src/map/regionRenderGuard.ts` 的 `captureRegionRender`。异步取数返回前必须校验链没变过，否则会把用户已经切走的区域画回来。
4. **滚轮仅缩放**：`MapView.tsx` 不再注册用于切换行政层级的 wheel 监听。滚轮交给地图原生缩放；`enterChildRegion` 只由明确点选触发，返回走路径或上级/全国按钮。不要恢复旧的滚轮阈值、冷却或自动居中逻辑；旧 `travelmap:wheelDrill` 本地存储键不再读取。
5. **筛选面板**：`FilterPanel.tsx` 已把「景点类型」和「分类筛选」合并成一个面板。默认露出 6 个高频 chip（5A / 4A / 自然 / 人文 / 历史 / 古村），点「更多」再展开剩余全部类型与标签。类型用彩色圆点 `chip-dot` 表示，原来的 `Legend.tsx` 已不再被 `App` 引用（文件还在，可删）。
6. **3D 图层**：`App.tsx` 里 `show3D` 控制。开启时给根节点加 `china-3d-on`，靠 CSS 改层级：3D 层 620、业务面板 900、区域导航 880，同时 `#map { visibility: hidden }`。**必须这样，否则 Leaflet 的 pane（z-index 400/500）会盖住 WebGL 画布。**
7. **降级链**：`BootSkeleton` → `ErrorBoundary` → `OfflineBanner`；3D 单独探测 WebGL，不可用直接退回二维。

---

## 6. 本轮（2026-11-12）改了什么

便于你 diff 复核，按风险从高到低：

| 文件 | 变更 | 风险 |
|---|---|---|
| `web/src/components/MapView.tsx` | 自由缩放、点选下钻；异步返回后校验链；2026-11-13 移除滚轮自动切层 | **中**：和地图交互耦合，改这里要回归下钻/点选/测距 |
| `web/src/components/FilterPanel.tsx` | 重写：两个面板合并为一个，chip + 色点 | 低 |
| `web/src/App.tsx` | 去 `Legend`；加 3D 开关与 `china-3d-on` 根类名 | 低 |
| `web/src/store/useStore.ts` | `show3D`、`province3d`；2026-11-13 已删除 `wheelDrill` 状态、动作与本地存储读写 | 低 |
| `web/src/map/leafletEngine.ts` | `zoomSnap 0.25`、`wheelPxPerZoomLevel 160`、`wheelDebounceTime 20` | 低 |
| `shared/src/types.ts` | `AttractionDetail` 增 `practical` / `practicalSource` | 低，但**改完必须 `npm run build --workspace shared`** |
| `web/src/components/DetailPanel.tsx` + `global.css` | 新增「实用信息」标签值成行展示 | 低 |
| `server/src/app.ts` | 新增 `/api/geo/dem/:adcode`、`/api/geo/china-boundaries` | 低（只读、带缓存与校验） |
| `web/src/three/chinaBlock.ts`（新，~700 行） | 全国 34 省 3D 场景：抬升、真实 DEM、河流湖泊、景点打点、标签防重叠 | **高**：独立模块，坏了不影响二维 |
| `web/src/components/China3DView.tsx`（新） | 3D 的 React 壳，点景点直接复用二维 `DetailPanel` | 中 |
| `web/src/styles/province-3d.css` | 3D 层样式 + `china-3d-on` 层级覆盖 | 中（层级错了整层看不见） |
| `scripts/build-dem.mjs`（新）+ `data/geo/dem/**` | 离线生成 35 省高程网格 | 低，纯产物 |
| `web/vite.config.ts` | `optimizeDeps.include: ['three', 'orbitControls']` | 低，但**别删**，删了 dev 会崩（见第 10 节） |
| `scripts/e2e-check.mjs` | 图例断言改为断言 `.filter-panel` + `.chip-dot` | 低 |
| `docs/PROVINCE_3D_DESIGN.md`（重写）、`docs/DESIGN_REVIEW.md`（新）、`README.md` | 文档同步 | 无 |

---

## 7. 怎么验（每次改完都跑）

```bash
npm run typecheck                          # 期望 0 error
npm run build                              # 期望三包全过
npm run dev                                # 另开一个终端，e2e 需要 5173 活着
node scripts/e2e-check.mjs                 # 期望 18/18
node scripts/e2e-new-features.mjs          # 期望 23/23
```

e2e 用 `playwright-core` + 系统 Chrome/Edge，**不开 headless 下载**，所以要装浏览器。脚本写死 `http://localhost:5173`。

---

## 8. 已知问题（诚实清单，按优先级）

### 8.1 数据侧（比 3D 更值得先做）

1. **232 条缺实用信息**（46 个 5A、112 个 4A、52 个 3A，其余为非景区条目）。点开这些景点，「实用信息」是空的。
2. **32 条不是景区**：`urban_residence` 31 条 + `hotel` 1 条，例如「如家酒店（杭州西湖店）」「杭州钱江新城CBD」「绍兴咸亨酒店」。它们会进地图标记和路线推荐，一眼看出数据脏。
3. **交付包体积**：媒体 464.6 MB + `enrichment/backup` 48.4 MB。backup 是过程产物，打包时应剔除。
4. **`attractions.json` 单文件 3.66 MB 全量加载**：首屏内存与解析成本都在这里，没有分片。
5. 19 条有 `videos`，但详情页没有播放位（不做也行，知道存在）。

### 8.2 3D 实验层的天花板（评估结论，不是 bug）

已经跑通的：34 省拼成中国图 → 点省原地抬升成陆块（侧壁岩层 + 金色描边，周边压暗）→ 真实 DEM 起伏 + 等高设色 + 河流湖泊 → 景点按二维同色打点、标签屏幕字号恒定并防重叠 → 点标记开二维详情 → 下钻到市同样抬升 → 鼠标拖拽旋转/滚轮缩放。

三道绕不过去、且**不是继续写代码能解决**的限制：

| 限制 | 现状 | 结论 |
|---|---|---|
| 数据分辨率 | DEM `z=8`（约 529 m/px）归并到 `n=160`，等于**每 2.8 km 一个采样点** | 只能表现山系/盆地/高原边缘，**单个山峰与景区尺度地貌在物理上不可能出现**。要到景区级需 `z=12~13`，源数据 16~32 倍、单省几十~上百 MB，Web 端不可行 |
| 美术上限 | 等高设色 + Lambert 光照，无卫星贴图/法线/AO/植被 | 属于"科普地形沙盘"水准，做到"游戏级真实"需要美术资产与烘焙管线 |
| 性能 | 单省最高 34k 三角面（移动 15k）+ 34 块底板 + 精灵 + 2048 阴影图 | 只在无头软件渲染下测过，**真机 FPS 未验证**；集显笔记本和手机有掉帧风险 |

**建议：把 3D 冻结为可选实验层**（默认关闭、桌面端可用、入口文案标注"实验"），不要再投入迭代。它现在不影响二维任何流程，删掉也只影响 `chinaBlock.ts` / `China3DView.tsx` / `province-3d.css` / `App.tsx` 的一个开关。

### 8.3 既有后端/产品问题

见 `docs/KNOWN_ISSUES.md`：推荐行程可能突破时间预算、交通时间与里程统计不准、后端部分乡镇祖先链不完整（前端有补齐但不等于接口修好）、空行程缺导入入口、无 Key 时路线为 MOCK 估算。

### 8.4 文档漂移

`docs/KNOWN_ISSUES.md` 已更新为当前 **813 个景点、0 个缺图**。`CLEANUP_REPORT.md`、`MOBILE_MAP_IMAGES_UPDATE.md`和`docs/validation/source-data-assets.json`保留此前版本的历史统计，勿将它们当作当前总量。

---

## 9. 协作边界（两个人别互相覆盖）

| 归属 | 文件 |
|---|---|
| 前端体验 | `web/src/components/*`、`web/src/styles/*` |
| 数据与内容 | `data/attractions/**`、`data/media/**`、`scripts/enrich-*` `add-attractions` `apply-attraction-enrichment` |
| **公共文件，一轮只由一人改** | `web/src/App.tsx`、`web/src/styles/global.css`、`shared/src/types.ts`、`web/src/api/client.ts`、`data/attractions/attractions.json`、`package.json`、`package-lock.json` |

交回时保持相对路径，用 `打包分享.bat` 生成本轮变更包，并在 ZIP 旁附上 `docs/COLLABORATION.md` 里那张说明表（负责人 / 基于版本 / 改动文件 / 验证命令与实际结果 / 未完成事项）。

---

## 10. 踩坑清单（都是真踩过的）

1. **中文路径**：项目路径含中文。PowerShell / Git Bash 对中文路径的读写偶发失败（尤其 `.step`/`.pdf` 类）。Python 能正常处理，涉及文件操作优先用 Python 和 Node 脚本。
2. **删文件别用 `rm`**：本机安全策略会把删除重定向并可能直接拦下（`CanonicalizePath` 失败会连带整条 `&&` 命令中断）。用 Python `Path.unlink()`。
3. **Vite 优化 `three` 会崩**：新增依赖触发重优化时会删 `deps_temp_*`，被安全删除机制拦下 → `[SAFE_DELETE_BULK_CONFIRM_REQUIRED]`。已在 `vite.config.ts` 用 `optimizeDeps.include` 固定。真崩了：删 `node_modules/.vite` 后重启。
4. **WebGL 探测别在渲染 canvas 上做**：`getContext()` + `loseContext()` 会让 Three.js 后续报 `Cannot read properties of null (reading 'precision')`。必须在独立临时 canvas 上探测，并用 `key` 强制重建。
5. **Leaflet 层级**：pane 是 400/500。任何要盖住地图的自定义层必须 > 500，3D 场景必须同时隐藏 `#map`，否则 WebGL 被 Leaflet 吞掉。
6. **3D 根类名别和面板类名撞**：曾用 `p3d-detail` 当阶段类名，和详情面板样式撞车导致根节点被当面板渲染。现在用 `p3d-phase-*`。
7. **CSS 引入路径**：`components/` 下的组件引样式要写 `../styles/xxx.css`。
8. **改 `shared` 类型后必须重建**：`npm run build --workspace shared`，否则 `web` 读的是旧 `dist/*.d.ts`，会报类型不存在的怪错。
9. **`sprite` 默认缩放是 1×1**：不每帧按相机距离排版，标签会糊满整个屏幕。3D 里 `layout()` 必须无条件调用。
10. **相机目标点移动时必须同步平移相机**：只 `lerp(controls.target)` 不改 `camera.position`，俯角会被掰平、视角变成贴地平视。

---

## 11. 常见任务 recipe

**补一条实用信息（会的人 1 分钟）**
给 `detail` 加 `practical: [{label,value}...]`，同时往 `sections` 加/改 `{"id":"sec-practical",...}`（两者保持一致）。前端不用改，二维详情和 3D 详情同时生效。验证：`node scripts/verify-attraction-enrichment.mjs`。

**加一个景点**
编辑 `data/attractions/attractions.json`（`id` 唯一，`regionAdcode` 要落在已有区划内），图片放 `data/media/attractions/<id>/`，`detail.images[].url` 写 `/media/attractions/<id>/xxx.jpg`。

**重建高程数据**
`node scripts/build-dem.mjs`（需联网，拉 AWS Terrain Tiles z=8，35 省约 5 分钟）。

**改省份特色文案**
`scripts/build-province-info.mjs` 生成 → `data/regions/` 对应文件。

**只查数据不进浏览器**
`npm run cli`（`server/src/cli/`，有 region / attraction / search / route / geo / province 子命令），适合 Agent 用，比开浏览器省 token。

---

## 12. 项目整理记录（2026-11-12）

- 根目录调试截图已集中到 `docs/screenshots/3d-review-2026-11-12/`；分享包会排除 `screenshots/` 目录。
- 本轮临时 3D 诊断脚本已归档在同一目录的 `debug-scripts-2026-11-12.zip`；日常 E2E 检查脚本与 `scripts/build-dem.mjs` 保留在原位。
- `web/src/components/Legend.tsx` 已确认无引用并移除；筛选颜色由 `FilterPanel.tsx` 显示。
- `data/attractions/enrichment/backup/` 保留作数据恢复副本；分享包会排除此目录，不要手动删除或覆盖。
- 本机保留 `node_modules/` 以便 `start.bat` 直接启动；`*/dist/` 是可重建产物，分享包不会包含。
- `docs/baseline-manifest.json` 是协作底稿，必须保持原样。

---

## 13. 自选景点地图路线（2026-11-13）

「我的旅行 → 我的行程」新增「地图路线」：连接用户已加入的 2–20 个景点，提供自驾、骑行两种模式。按清单顺序请求 A→B、B→C 等连续路段，不自动重排，也不自动回到起点。地图显示逐段线路和站点序号，另有起点、终点标记；支持生成进度、取消、逐段明细、查看全程及清除路线。清除地图路线不删除行程清单。

### 相关文件与状态

| 文件 | 职责 |
|---|---|
| `web/src/map/tripRoute.ts`（新增） | 行程签名、坐标与轨迹校验、连续路段生成、全程 bounds、距离与耗时汇总；MOCK 或缺失/无效轨迹降级为明确标注的示意连线 |
| `web/src/store/tripRouteActions.ts`（新增） | 生成、取消、清除、全程定位；请求代际、AbortController 与当前行程签名校验 |
| `web/src/components/TripRouteControls.tsx`（新增） | 「我的行程」内的路线控件、进度、逐段结果与估算提示 |
| `web/src/styles/trip-route.css`（新增） | 路线控件及地图路线状态条样式 |
| `web/src/store/useStore.ts` | 新增会话态 `tripRoute`、`SET_TRIP_ROUTE`、`MAP_FIT_BOUNDS`；地图聚焦状态支持 bounds |
| `web/src/store/persist.ts` | `subscribePersisted` 供面板外订阅行程变更；已有收藏、行程持久化格式不变 |
| `web/src/api/client.ts` | 路线请求传递 AbortSignal，兼容原有两点路线调用 |
| `web/src/components/TripPanel.tsx`、`MapView.tsx` | 控件接入、独立行程路线图层、全程取景及状态条 |
| `web/src/map/types.ts`、`leafletEngine.ts`、`amapEngine.ts` | 线路颜色/虚线选项、编号站点图层、非对称取景留白 |

### 后续修改需保留的约定

- **独立图层**：多点行程与两点测距分开管理，清理一方不得误删另一方的线或标记。生成行程路线时退出测距与 3D，回到二维展示。
- **整体提交与防旧响应**：所有路段生成成功后一次提交；中途失败不展示半条路线。新生成、取消、清除以及行程签名变化都会阻止旧响应重新画回。
- **签名与失效**：签名包括景点 id、名称、坐标、所属地区与顺序。生成前核对当前持久化行程，避免过期参数留下 loading；地点/顺序/坐标变化后清除旧路线并提示重新生成。备注及停留分钟不参与签名；即使面板关闭也保持变更订阅。
- **节流**：连续路段请求默认间隔 550ms，适配现有路线接口每秒 2 次的限制；等待期间同样支持取消。
- **全程取景**：不改行政地区链，使用地图引擎的 bounds 定位。`travelmap:trip-route-focus` 事件协调面板显示，收起可能遮挡路线的推荐面板；手机上查看全程会同时收起行程面板。
- **路线真实性**：真实、完整的道路轨迹画实线；MOCK 或缺失/无效轨迹画虚线并显示示意/估算提示。当前无真实高德 Key，**真实 Key 环境尚未验收**；不得将本轮示意路线描述为已验证的道路导航或实时交通预测。

高德 v5 驾车/骑行客户端已补充 `show_fields=cost,polyline,steps`，优先读取 `path.cost.duration` 并兼容旧 `path.duration`；缺失或无效距离/耗时会明确报错，相关校验使用模拟传输测试，不代表真实 Key 环境验收。

相关测试位于 `scripts/trip-route.test.mjs`，地图渲染覆盖也扩展到 `scripts/map-region-render.test.mjs`。此处仅记录实现与检查入口，具体执行结果以本轮更新记录为准。
