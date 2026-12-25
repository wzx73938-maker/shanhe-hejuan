# 2026-11-15 增量交付：离线可打开 / 启动图标 / 面板自由拖动

**基于**：`2026.11.15-checkin-journal.1`（同学交接版）
**本轮识别**：`2026.11.15-offline-drag.1`

**一句话**：老师拿到**完整文件夹**后，不需要装 Node.js、不需要联网、不需要登录，双击 `start.bat` 就能打开；启动器有自定义图标；所有常驻浮动面板可以拖到任意位置并记住位置。

---

## 1. 改了什么

### 1.1 让「老师那边一定打得开」

| 文件 | 改动 |
| --- | --- |
| `start.bat` | 开头把包内 `tools\runtime` 放到**本次启动窗口** PATH 最前面（不改系统环境变量）；加品牌启动横幅；Node/npm 缺失提示改为引导保留 runtime |
| `tools/runtime/` | **新增**：便携 Node **v24.19.0**（`node.exe` 92MB）+ npm **11.17.0** CLI（16MB）+ 精简 `npm.cmd`，共约 105MB，全部落在项目内 E 盘 |
| `web/vite.config.ts` | `server.host: true`（IPv4/IPv6 双栈）、`strictPort: true`（端口占用立刻失败而非静默换 5174）；proxy 目标统一改 `127.0.0.1:5178` |
| `tools/start.mjs` | `HOME_URL` 改 `http://127.0.0.1:5173`；自动打开浏览器改用 `HOME_URL`，消除 `localhost` 在 `::1` / `127.0.0.1` 之间的解析漂移 |
| `tools/package.mjs` | 白名单补 `assets/` 与 `create-shortcut.vbs`；`tools/runtime/**` 整段豁免「跳过 node_modules / dist」规则；显式调用系统 bsdtar（Git Bash 的 GNU tar 不认 `--options`）；区分 ZIP 与整文件夹的交付提示 |
| `打包分享.bat` | 文案说明：离线交付请直接复制整个文件夹，保留 `node_modules` 与 `tools\runtime` |

**为什么这么做**：原包虽然已带完整 `node_modules`（202MB）与 `shared/dist`，但 `start.bat` 硬性要求系统安装 Node.js；Vite 又只监听 IPv6 `::1`（实测 `127.0.0.1:5173` 连不上）。老师电脑没装 Node、禁用 IPv6、或 localhost 解析到 IPv4，都会打不开。

### 1.2 启动图标与观感

| 文件 | 改动 |
| --- | --- |
| `assets/travel-map.svg` | **新增** 图标源文件：深青绿圆角底 + 金色定位针 + 青绿/金色交织路线带，呼应「融·合」 |
| `assets/travel-map.ico` | **新增** 16/32/48/64/128/256 六档 PNG 压缩 ICO，46KB |
| `assets/travel-map-512.png` | **新增** 预览大图 |
| `web/public/favicon.ico` | **新增** 浏览器标签图标 |
| `web/index.html` | 引用 favicon；`theme-color` 改 `#0e322e` 与图标一致；**删掉**旧的 emoji SVG 图标声明（浏览器取最后一个 link，会盖掉 ICO） |
| `create-shortcut.vbs` | **新增** 纯 ASCII、动态取脚本所在目录、用 `ChrW` 构造中文名「旅游地图」的桌面快捷方式脚本，`IconLocation` 指向 ICO |
| `scripts/build-icon.mjs` | **新增** 可复现图标构建脚本 |

### 1.3 全部浮动面板可拖到任意位置（位置持久化）

| 文件 | 改动 |
| --- | --- |
| `web/src/components/PanelDrag.tsx` | **新增** 自包含 `PanelDragHandle`：CSS 独立属性 `translate` 位移、稳定 id + localStorage、视口钳制、窗口 resize 重钳制、双击标题栏/小图标复位、收起态清理 |
| `web/src/styles/panel-drag.css` | **新增** 把手光标、常显低对比复位图标、拖动提示 |
| 9 个组件 | 各加 1 行 import + 1 行 `<PanelDragHandle>`：`MapToolbox` / `CultureBoard` / `UnionNarrative` / `DetailPanel` / `TripPanel` / `CheckinPanel` / `ProvinceInfoPanel` / `TownInfoPanel` / `MeasurePanel` |
| `map-toolbox.css` / `culture-board.css` / `global.css` | 给 13 处让位规则加 `:not([data-dragged='1'])` 例外，避免拖走后被 `right:452px` 弹开、被 `display:none` / `visibility:hidden` 藏掉、被中等屏宽媒体查询压成 54px |
| `scripts/e2e-panel-drag.mjs` | **新增** 21 项专项验收 |
| `web/src/utils/panelStack.ts` | **新增** 点击置顶：点哪个浮动面板，哪个面板整体提到最上层（inline z 从 2000 起递增，低于各模态与 toast）；`.map-wrap` 的 `z-index:1` 刻意不抬升——实测抬升会让 Leaflet 画布跟着升到同一层反盖侧栏面板 |
| 让位规则收敛 | **移除全部「面板消失/塌陷」类行为**：抽屉拉高时工具箱 `display:none`、≤1120px 工具箱隐藏、移动端 `visibility:hidden` 互斥隐藏、详情打开时抽屉塌成 54/52px——面板重叠一律保留，交由点击置顶管理；挪位类（right 452/428/408）保留但限定 ≥769px 并用 `min()` 防止窄屏把工具箱推出屏幕（实测 375px 曾出现 x=-314） |

**关键设计**：用 CSS 独立属性 `translate` 而不是 `transform`。`global.css:125` 的 `.panel{animation:panel-in .28s ... both}` 会把 inline transform 锁在 `translateY(0)`（CSS 动画优先级高于 inline style），且 `UnionNarrative` 等靠 `translateX(-50%)` 居中；独立属性是叠加关系，两者都不受影响。同时不碰 `top/bottom/height/minHeight/maxHeight`，与既有 `usePanelResize` 零冲突。

**稳定性**：`DetailPanel` 与 `TownInfoPanel` 同 `.detail-panel`、`CheckinPanel` 与 `TripPanel` 同 `.trip-panel`，因此按 9 个稳定 id 分别存储，且用 `closest()` 从自身节点向上定位、用 `root.querySelector()` 限定子树，不会串位；存的是**相对偏移**而非绝对坐标，窗口缩放/离线横幅/3D 布局变化后仍有效。

排除项：4 个 `inset:0` 模态框（游记编辑器/相册/分享/灯箱）、内嵌在工具箱里的 `FilterPanel`/`RouteRecommendPanel`/`DiscoveryPanel`、搜索框、地区下拉、3D 全屏层、Toast、面包屑等。

### 1.4 「融·合」主题内容库（140 条路线全覆盖）

| 文件 | 改动 |
| --- | --- |
| `culture-content/fusion-batch1..5.json` | **新增** 5 个内容批次（每个 28 条，合计 140），由 5 个并行的史学写手产出 |
| `culture-content/merge_fusion.py` | **新增** 合并与校验：routeId 一一对应、`fusionAtSpots` 的景点名必须逐字命中该路线 nodes（防编造节点）、四位年份必须能在原资料中找到（防编造年代）、AI 套话与港澳台称谓扫描 |
| `data/culture/fusion.json` | **新增** 运行时数据：**140 条 / 新增正文 39,642 字 / 景点级融合说明 420 条 / 230KB** |
| `server/src/routes/culture.ts` | 新增 `FusionEntry` 与 `loadFusion()`（mtime 缓存、文件缺失优雅降级）；`/routes/:id` 与 `/by-spot/:spotId` 附带 fusion；`by-spot` 索引失效键扩为四元组 |
| `web/src/styles/fusion.css` | **新增** 「融·合 / FUSION」视觉锚点：整行成块、左侧金色引文 + 右侧叙事 + 下方景点痕迹卡 |
| `web/src/components/CultureBoard.tsx` | 路线详情新增融合区块（数据缺失时整块自动隐藏） |
| `web/src/components/CultureInPlace.tsx` | 景点详情「文化在此地」新增轻量融合视角（一句话锚点 + 本景点可见的融合痕迹） |
| `scripts/e2e-fusion.mjs` | **新增** 13 项专项验收 |

内容红线：每条叙事只从该路线已有的 `summary` / `logic` / `timeline` / `nodes[].change` / `fusionPoints` / `hmtLink` 组织串讲，**未新增任何年份、人名、事件或典籍引文**；港澳台一律「中国香港 / 中国澳门 / 中国台湾」；无「综上所述 / 不仅…而且 / 彰显博大精深」类套话。

### 1.5 视觉第二轮精修（按独立设计评审执行）

第一轮精修后，由独立的视觉设计总监视角评审给出 **6.4/10** 判词与 Top8 清单，其中指出 **1 处反向劣化**（章节标题与正文同字号同色系，只剩字重差异，骨架塌了）。第二轮按清单修复：

| 问题 | 修法 |
| --- | --- |
| 章节标题与正文同为 13px，层级塌陷 | 标题 `15px / 600 + 1px 金色 hairline 下划线`，与 13px 正文拉开两级 |
| 「半统一」：抽屉里仍有 1 处冷蓝标题 + 5 处冷蓝文字 | 折叠类标题统一暖金 `rgba(240,197,116,.78)`；`.cip-role` 归中性灰；蓝色只保留给真链接（来源 / 核验） |
| 抽屉 490px 里底部 104px（21%）无人认领空带 | 卡片 244→280px、封面 `3:2 → 4:3`，空带压到约 60px |
| 融合区块总占位 ≈357px 接近 370px 滚动视口 | 外距 22/20→14/12、内距 20/24/22→14/18/16、去掉 radial 渐变与 inset 阴影，总占位 ≈250px |
| 无详情面板时抽屉 1408px 出现 66 汉字超长行 | 叙事 `max-width:620px`（约 46 字/行），并去掉中英混排下忽宽忽窄的 `justify` |
| 融合块左右栏 0.85fr/1.7fr 不对称 | 改 `0.9fr / 1.1fr`，双轴并置呼应「融合」 |
| 375px 顶栏按钮疑似折行 | 实测 `scrollHeight === clientHeight` 全部单行（h=40 来自 min-height），已加 `nowrap` 兜底 |
| 中等屏宽塌陷（评审第二轮新发现） | `culture-board.css` 1100px / 768px 两条媒体查询补 `:not([data-dragged='1'])`，实测 1000px / 1440px 下拖走抽屉再开详情高度 `490 → 490` 不塌陷 |

评审明确列为「绝对不要动」的优点（两视图等高、`:has()` 动态让位、右缘呼吸 16px、封面左浮动、01/02 两屏全局样式、reduced-motion / focus-visible / tabular-nums / dvh / safe-area）本轮全部未触碰。

### 1.6 启动器三重兜底

`tools/start.mjs` 的 `openBrowser()` 改为按序尝试三种打开方式：`cmd start` → `rundll32 url.dll,FileProtocolHandler` → `PowerShell Start-Process`，任一成功即停止，超时视为已发出；`start.bat` 横幅直接印出网址兜底。实测 `openBrowser() => true`，双击链路输出「正在打开默认浏览器」且无失败提示。

| 文件 | 改动 |
| --- | --- |
### 1.7 体检发现的 3 个 P3 与打包链路修复

| `server/src/cli/tests/cli-e2e.test.ts` | 交付包无 `server/dist` 时，Windows 下 `execFile` 直接跑 `tsx.cmd` 返回 `spawn EINVAL`，18 个 CLI 用例误报失败。改为 `process.execPath` + 绝对路径 `tsx/dist/cli.mjs`，任意 cwd 都可用 |
| `web/src/components/LandmarkCheckin.tsx` | 写入失败提示剥掉错误消息尾句号，消除「。。」 |
| `web/src/components/SearchBox.tsx` | 加 `searchNonce` 让相同文本重新输入也能触发搜索；`onFocus` 在选中结果后重新聚焦时补一次搜索 |

---

## 2. 删了什么

- `web/index.html` 里旧的 emoji SVG favicon 声明（会覆盖新 ICO）。
- `scripts/.shots/` 里 4 张历史测试截图。
- **没有删除任何源码、数据或文档文件**；没有改动 `data/`、`culture-content/`、`package.json`、`package-lock.json`。

## 3. 加了什么依赖

- **没有任何新增 npm 依赖**，`package.json` / `package-lock.json` 未改。
- 新增的是**随包便携运行时** `tools/runtime/`（约 105MB，含 `node.exe` 与 npm CLI），不是 npm 包，也不写 C 盘、不改系统环境变量。

---

## 4. 老师怎么打开

1. 把**整个文件夹**完整复制或解压到任意位置（中文路径已实测可用）。
2. 双击 `start.bat`；可选：先双击 `create-shortcut.vbs`，桌面会出现带自定义图标的「旅游地图」快捷方式，之后点它即可。
3. 浏览器自动打开 `http://127.0.0.1:5173/`。
4. 不需要安装 Node.js、不需要联网、不需要登录；**保留启动窗口**，按 Ctrl+C 关闭。

> ⚠️ **不要用 `打包分享.bat` 生成的 ZIP 做离线交付**。ZIP 按设计排除 `node_modules`，对方首次运行仍需联网装依赖；ZIP 里已含图标与便携 runtime，但项目依赖只有整文件夹才带得全。

备用生产模式：先停 dev，再 `npm run build && npm start`，访问 `http://127.0.0.1:5178/`。本包已保留 `web/dist`，两条路径都验证过。

---

## 5. 如何验证（本轮实测数字）

| 项目 | 结果 |
| --- | --- |
| `npm run typecheck` | server + web **0 错误** |
| CLI 子进程测试（单独跑 `cli-e2e.test.ts`） | **49/49**，含「从任意工作目录执行」 |
| `npm test --workspace server`（全量） | 串行模式 `npx vitest run --no-file-parallelism --pool=forks` → **8 个测试文件 / 255 用例全部通过、exit 0、0 errors**；默认并行模式在本机沙箱偶发 1~2 条 vitest 自身写临时目录的 EPERM，改串行即消失，属环境竞态非源码 |
| `e2e-check.mjs` | **18/18** |
| `e2e-new-features.mjs` | **23/23** |
| `e2e-union-narrative.mjs` | **14/14** |
| `verify-culture.mjs` | 全项通过（140 主题 / 140 路线 / 672 节点，抽屉自动展开、市级定位） |
| `e2e-panel-drag.mjs` | **21/21**（拖动、刷新持久化、四边钳制、复位、resize 共存、让位规则不反弹、fixed/absolute 双基准、收起态、禁用 localStorage） |
| 中等屏宽塌陷回归（独立验收发现） | 1000px 下拖走文化抽屉再打开景点详情（`data-detail=1`）：高度 **490 → 490 未塌陷**；1440px 同样 **490 → 490**；`pageerror 0`。已给 `culture-board.css` 的 1100px / 768px 两条媒体查询补 `:not([data-dragged='1'])` |
| `e2e-fusion.mjs`（融合内容专项） | **13/13**：140 条全覆盖、抽样叙事 255–260 字、景点级说明每条齐备、路线详情融合区块渲染、景点详情融合视角、375px 无横向溢出、pageerror 0 |
| 375px 顶栏按钮 | 实测 `scrollHeight === clientHeight` 全部单行（h=40 来自 min-height:40px，非折行） |
| `npm run build` | **1.92s 通过** |
| 生产模式 `npm start` 单端口 5178 | `/`、`/favicon.ico`、`/api/health`、`/api/culture/summary`、`/api/regions/provinces`、深链全部 **200** |
| 生产页面真实浏览器 | app 挂载、42 个 marker、140 张文化卡片、favicon `image/x-icon`、**pageerror 0**、**requestfailed 0** |
| 便携运行时真实启动 | **4 秒就绪**；`127.0.0.1` / `localhost` / `[::1]` 三种地址全 200；监听 `0.0.0.0:5173` + `[::]:5173` |
| 打包实测 | 11794 文件 / 586MB ZIP，8 项关键产物（图标、node.exe、npm-cli.js、快捷方式脚本、favicon 等）全部在包内 |

后端全端点体检：22 个 GET 中 21 个 200，`/api/regions/towns/330106` 返回 404 是「该 adcode 无乡镇档案」的正确语义（330106 是区县不是乡镇）。

---

## 6. 已知边界 / 遗留（如实记录）

1. `web/dist` 本轮生成并保留，方便生产模式直接用；打包脚本按设计仍排除它。
2. `npm test --workspace server` 默认并行模式在本机沙箱偶发 1~2 条 vitest 自身临时目录 EPERM；用 `npx vitest run --no-file-parallelism --pool=forks` 得到 **255/255 全通过、exit 0**。老师机器一般不会遇到，文档里的正式数字采用串行结果。
3. 构建有两条**非阻断**警告：`checkin/store.ts` 被动态与静态混合导入导致不拆 chunk；`chinaBlock` 等 chunk >500KB。
4. 小屏（≤768px）按设计禁用位置拖动；`window.resize` 未加 rAF 节流（可选加固，不影响正确性）。
5. `create-shortcut.vbs` 因本机安全策略禁止 `cscript` / COM 实例化，**未能实机执行验证**；已静态校验为纯 ASCII（1520 字节、0 个非 ASCII 字节），动态路径与 `ChrW` 中文名逻辑已人工复核。
6. **投稿合规风险（与本次代码改动无关，但更要紧）**：136 条文化路线 `sourceUrls` 为空；420 张图片素材的 manifest 缺 `license` 字段（含 77 张 UGC、181 张 CC-BY）。建议优先补齐版权溯源，避免影响参赛资格。
7. 参赛提交材料（设计图 / 交互流程 PDF / 演示视频 / 原创承诺书）仍为 0，创意赛道截止 2026-11-27 17:00。
