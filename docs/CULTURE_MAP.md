# 文化地图模块 · 交接说明

> 交付日期：2026-11-13 夜
> 交付范围：在原有「景点地图」之上新增「文化路线」能力，**未改动**原有景点、行政区、3D 地形、行程、路线推荐等模块的行为。
> 本文是该模块的唯一说明文档。原有项目说明见根目录 `HANDOFF.md`。

---

## 1. 一句话概括

原地图是**按行政区**看景点；文化地图是**按文化脉络**看景点：选一条文化主题（如「妈祖信俗与海峡」），按时间顺序看沿线景点，点景点会先跳到它所在的省/市，再定位并打开详情；详情里多一块「文化在此地」，讲清这个文化传到此处发生了什么、怎么变、留下什么。

---

## 2. 现在有什么（实测数字）

| 项 | 数值 |
|---|---|
| 文化主题（总目） | **140 条**，10 个大类，每类 14 条 |
| 文化路线（有完整内容） | **140 条**（覆盖全部总目，0 条待补） |
| 路线节点 | **672 个**，100% 匹配现有 813 个景点（无虚构景点） |
| 时间线阶段 | 每条 5–6 个，严格按时间排序 |
| 内容体量 | `data/culture/routes.json` 约 1.1 MB |
| 来源核实 | **0 条**（全部 `confidence: medium`、`sourceUrls: []`，界面标「来源待补」） |

10 个大类：宗教与思想 / 地域文化圈 / 民族与族群 / 迁徙与融合 / 交通与经济网络 / 艺术与技艺 / 思想教育与近现代转型 / 生活民俗 / 国家与共同体 / 山海与生态文化。

---

## 3. 数据在哪、长什么样

```
data/culture/
├── topics.json    # 总目：140 条，列表用（seq/id/name/category/tagline/keyPlaces/detailStatus）
└── routes.json    # 路线：140 条完整内容（见下）
```

单条路线的结构（`routes.json` 的元素）：

```jsonc
{
  "id": "mazu-strait",
  "name": "妈祖信俗与海峡",          // 必须与 topics.json 的 name 完全一致
  "category": "宗教与思想",
  "subcategory": "民间信仰与两岸同源",
  "tagline": "从湄洲渔村到两岸共同的海上守护",
  "summary": "200-300 字总述",
  "timeline": [                      // 5-6 项，严格单调递增
    { "period": "北宋", "year": "960—987", "event": "40-70 字的可核验事件", "place": "福建莆田湄洲岛" }
  ],
  "logic": "180-260 字：为什么景点按这个顺序串（传播路径/因果）",
  "nodes": [                         // 4-6 站，序号即文化发展顺序
    {
      "seq": 1,
      "spotName": "湄洲岛妈祖祖庙",   // 必须与 813 景点库的 name 逐字一致
      "spotId": "nat-350000-119",    // 由合并脚本自动补，不要手填
      "place": "福建莆田",
      "lnglat": [119.1167, 25.0667], // 由合并脚本从景点库自动补
      "era": "北宋至今",
      "role": "起点",                 // 起点/传播/转折/鼎盛/分化/融合/复兴/当代传承
      "change": "200-320 字：文化在此地的变迁、特色、发展",
      "sourceUrls": [],
      "needsNewSpot": false
    }
  ],
  "fusionPoints": ["融合点", "…"],    // 3-5 项
  "hmtLink": "涉港澳台同源时写清，否则 null",
  "sourceUrls": [],
  "confidence": "high | medium"
}
```

**`spotId` 与 `lnglat` 不要手写**：合并脚本会按 `spotName` 去 813 景点库里精确/归一化匹配后自动补；匹配不到会把 `needsNewSpot` 置 true、`spotId` 置 null，前端显示「待收录」，不会画出错误坐标。

---

## 4. 内容生产工作流（改内容只走这条路）

```
culture-content/batch1..5.json   5 路原始产出（按大类分组）
        │
        │  python culture-content/merge_batches.py
        ▼
data/culture/routes.json         合并结果（自动补 spotId / lnglat / 去重）
data/culture/topics.json         同步 detailStatus（有路线=精做）
```

**为什么不能直接改 `routes.json`**：`merge_batches.py` 每次都会从 batch 全量重建 `routes.json`，你手改的内容下次合并就被覆盖。要持久化，必须改 `culture-content/batchN.json`。

合并脚本做四件事：
1. 读 `batch1.json`–`batch5.json`（存在才读），按 `id` 与 `name` 去重；
2. 优先保留 `culture-content/精做样本.json` 的 7 条高质量路线（同名的新批次条目会被跳过）；
3. 每个 node 按 `spotName` 匹配景点库，补 `spotId` / `lnglat` / `place`；
4. 重写 `data/culture/routes.json`，并同步 `topics.json` 的 `detailStatus`。

**改完数据必须重启 server**：`server/src/routes/culture.ts` 用模块级变量缓存 JSON，热更新不会失效，不重启会一直读旧数据。

---

## 5. 接口

挂在 `/api/culture`，实现见 `server/src/routes/culture.ts`：

| 接口 | 用途 |
|---|---|
| `GET /summary` | 概览：主题数、分类、路线数、节点数、已核实数、待补数 |
| `GET /topics?q=&category=` | 主题总目，支持关键词与分类过滤；每条附带 `routeId`（同名路线的 id，供顶栏搜索直达） |
| `GET /topics/:id` | 单条主题 |
| `GET /routes?brief=1` | **列表用**，只回摘要（约 26 KB），含 `nodeCount` / `timelineCount` |
| `GET /routes` | 全量路线（约 460 KB），详情按需 |
| `GET /routes/:id` | 单条路线完整内容 |
| `GET /by-spot/:spotId` | 某景点出现在哪些路线、第几站、上一站/下一站（供详情页「文化在此地」） |

---

## 6. 前端在哪

| 文件 | 职责 |
|---|---|
| `web/src/components/CultureBoard.tsx` | 底部抽屉：经典路线横排 / 全部主题网格+搜索+分类 / 路线详情（3 个可折叠区块）；**跨省跳转逻辑在 `goNode`** |
| `web/src/components/CultureInPlace.tsx` | 景点详情里的「文化在此地」折叠块（变迁 / 时间线 / 路线逻辑 / 上一站下一站） |
| `web/src/styles/culture-board.css` | 该模块全部样式（含抽屉收起、详情让位、移动端断点） |
| `web/src/store/useStore.ts` | 新增 `selectedCultureId`、`cultureOpen` 与 `SET_CULTURE`、`SET_CULTURE_OPEN` |
| `web/src/App.tsx` | 顶部唯一入口按钮 `<CultureBoardEntry />` + 面板挂载 `<CultureBoard />` |

### 交互要点（改之前务必知道）

1. **抽屉默认收起为 54px**（`data-collapsed=1`），点「展开」才 46vh；点路线后保持展开。
2. **详情打开时抽屉自动让位**：`data-detail=1` 时 `right: 452px`（详情面板宽 420 + right 16），≤1100px 视口改为收起。这样不会遮挡景点信息。
3. **跨省跳转**：点「定位 →」时，先读景点的 `regionPath`，把 `location.hash` 设为 `#/region/{目标}` 切行政层级，轮询 `getState().regionChain` 确认切好（最多 6s）+ 420ms 稳定，再 `MAP_FOCUS` + `SELECT_ATTRACTION`。**只 focus 不切区会导致目标省的 marker 没渲染，看起来"位置不对"**。
4. **地图上不再画文化连线**：文化路线不叠加 Polyline（用户明确要求去掉），空间关系靠节点跳转 + 侧栏时间线表达。`MapView.tsx` 里已无 culture 相关代码。
5. **顶栏搜索已接入文化**：`SearchBox.tsx` 并行请求 `/api/culture/topics?q=`，文化结果置于结果最前（`kind: 'culture'`），点击后 `SET_CULTURE_OPEN(true)` + `SET_CULTURE(routeId)` 直接打开对应路线；没有 `routeId`（内容待补）时提示「仍在核实中」，不会误导航。
6. **定位只到「市」级**：`goNode` 取 `regionPath[1]`（省下面的市），直辖市退化为 `path[0]`，`MAP_FOCUS` 用 `zoom: 10`。**不要改回 `regionPath[last]`** —— 那会切到区县、视野过近，用户明确要求"定位到市就可以"。
7. **旧 id 自愈**：详情接口 404，或 `selectedId` 不在当前列表里（例如数据重新合并过、页面还挂着旧卡片），会自动清空选择并提示「已为你返回列表」，不会卡在错误态。这就是之前「经典路线点不动」的原因：前端拿了旧 id 请求，404 后一直停在错误状态。
8. **总目 id ≠ 路线 id（最容易踩的坑）**：`data/culture/topics.json` 里 id 是 `c001`、`c010` 这种序号，`routes.json` 里 id 是 `mazu-strait` 这种语义名，**两套完全独立**。任何"从主题跳路线"的地方都必须用 `/api/culture/topics` 返回的 `routeId` 字段；用 `t.id` 会请求 `/api/culture/routes/c010` → 404。面板内「全部主题」和搜索框曾因此点不动，已在 `CultureBoard.tsx` 修好并加了回归断言。
9. **「同源对照」按钮**同时承担原「融·合 · 同源山河」入口：保留 `union-entry` 类名与 `CLEAR_TAGS + TOGGLE_TAG(humanity)` + `travelmap:union-toggle` 事件，`scripts/e2e-union-narrative.mjs` 依赖它，**不要改类名或删预置 tags**。

---

## 7. 怎么加一条新文化路线

1. 在 `culture-content/文化主题总目.json` 加一条（`seq` 递增、`id` 唯一、`name` 唯一、`detailStatus` 先写 `待补`）。
2. 在对应大类的 `batchN.json` 末尾追加一条完整路线，`name` 与总目**逐字一致**。
3. `nodes[].spotName` 从 `culture-content/景点索引.json` 里挑，**逐字复制**；库里没有的景点先补进 `data/attractions/attractions.json`（走原有数据流程），否则会被标 `needsNewSpot`。
4. 运行 `python culture-content/merge_batches.py`，看输出的「未匹配」列表。
5. 重启 server，打开页面确认卡片数与内容。
6. 跑 `node scripts/verify-culture.mjs` 做端到端验证（见第 9 节）。

### 内容质量红线

- 时间线必须单调递增、`event` 是具体事件；**不确定的年份写「约」「相传」「通说」，不要编造精确年份、人名、事件**。
- `change` 必须具体到人事/年代/形制/制度/技艺/节俗，**禁止「体现了深厚底蕴」这类空话**；不同景点不能是同一段话换地名。
- 港澳台一律写「中国香港 / 中国澳门 / 中国台湾」，不得表述为独立国家。
- 不要伪造 `sourceUrls`；没核实就留空并标 `confidence: medium`。

---

## 8. 验收

```bash
npm run typecheck                    # 期望 0 错
npm run build                        # 期望三包通过
npm run dev                          # e2e 需要 5173 活着（不要同时 npm run build，会触发 vite reload 后退出）
node scripts/e2e-check.mjs           # 18/18
node scripts/e2e-new-features.mjs    # 23/23
node scripts/e2e-union-narrative.mjs # 14/14
node scripts/verify-culture.mjs      # 文化模块端到端（接口/卡片/时间线/跨省跳转/pageerror）
python culture-content/merge_batches.py  # 数据自检：应有 140 条 / 672 节点 / 100% 匹配
```

最近一次实测（2026-11-13 23:20）：`typecheck 0` / `build ✓ 1.9s` / e2e 18+23+14 全通 / 文化端到端 pageerror 0 / 合并结果 140 条 672 节点 100% 匹配。
`verify-culture.mjs` 现在覆盖：接口规模、140 张卡片、路线详情（时间线/节点/change 字数）、跨省跳转且**落在市级**、顶栏搜索文化并直达路线、全部主题搜索、pageerror。

---

## 9. 已知待办（按优先级）

| # | 待办 | 说明 |
|---|---|---|
| 1 | **来源核实** | 140 条全部 `sourceUrls: []`、`confidence: medium`。需要逐条挂权威来源（政府文旅/UNESCO/博物馆/地方志），核实后改 `confidence: high` 并把 URL 写进 `sourceUrls`。**这是当前最大短板**，界面已如实标「来源待补」。 |
| 2 | **7 条早期精做的 19 个节点偏短** | `精做样本.json` 的 7 条写于早期，部分 `change` 只有 89–160 字，其余 133 条为 200–320 字。建议扩写到 200 字以上拉平。 |
| 3 | **8 条史实把握较弱** | `sinosphere-east-asia`、`hmt-shared-roots`、`taiwan-shared-origin`、`fengshui-settlement`、`printing-knowledge`、`materia-medica`、`salt-mining`、`sacred-mountains-religion`。建议把「通说」降级为「相传/一说」。 |
| 4 | 参赛材料未做 | 用户 22:09 明确暂停视频与提交材料，`参赛材料/` 已删除。恢复前需重新确认规格与授权。 |
| 5 | 部分主题的景点是「邻近代指」 | 如关公信仰缺解州关帝庙、丝绸织造缺织造署遗址，用邻近街区承载。若要更严谨，需先补景点数据。 |

---

## 10. 回退

- **只撤文化模块**：删除 `data/culture/`、`culture-content/`、`server/src/routes/culture.ts`、`web/src/components/CultureBoard.tsx`、`web/src/components/CultureInPlace.tsx`、`web/src/styles/culture-board.css`，并移除 `app.ts` 的 `/api/culture` 挂载、`useStore.ts` 的两个字段与两个 action、`App.tsx` 的入口与面板、`DetailPanel.tsx` 的 `<CultureInPlace />`。e2e-union-narrative 的入口定位也要改回 header。
- **整体回退到赛前**：复制同盘 `travel-map-backup-20261113-pre-contest`（546.2 MB / 9508 文件，不含 node_modules），逐文件覆盖。
- 项目**没有 git**，任何改动前请先手动复制目录做快照。

---

## 11. 文件清单（本模块新增/修改）

**新增**
```
data/culture/topics.json
data/culture/routes.json
culture-content/景点索引.json        813 条景点索引（内容生产用）
culture-content/文化主题总目.json    140 条总目
culture-content/batch1..5.json       5 路原始产出
culture-content/精做样本.json        7 条高质量样板
culture-content/build_dataset.py     总目/样本构建脚本
culture-content/merge_batches.py     合并脚本（唯一权威入口）
server/src/routes/culture.ts
web/src/components/CultureBoard.tsx
web/src/components/CultureInPlace.tsx
web/src/styles/culture-board.css
scripts/verify-culture.mjs
docs/CULTURE_MAP.md（本文）
docs/screenshots/*.png               4 张界面截图
docs/reference/huacan-2026-topics.pdf 官方定向主题文件
docs/qa/*                            QA 独立验收脚本与结果
```

**修改**
```
web/src/App.tsx            顶部入口按钮 + 面板挂载（移除原 UnionNarrativeEntry 渲染）
web/src/store/useStore.ts  两个字段 + 两个 action
web/src/components/DetailPanel.tsx  插入 <CultureInPlace />
server/src/app.ts          挂载 /api/culture
scripts/e2e-union-narrative.mjs     入口改为从文化面板内点击
```

---

## 12. 2026-11-14 夜 · 三模块合并 + 民间故事与史实核验

### 12.1 主页面三个面板合并为「地图工具箱」

原先散在三处的面板（右上「筛选」、左下「推荐路线」、右侧「发现中国」）在文化地图抽屉展开时会被压住，现收进同一个容器。

| 文件 | 作用 |
|---|---|
| `web/src/components/MapToolbox.tsx` | 新容器：顶部 3 个 tab 按钮（🎛 筛选 / 🧭 推荐路线 / ✨ 发现中国）+ 收起按钮，内容按 `activeTool` 切换 |
| `web/src/styles/map-toolbox.css` | 容器样式；把三个原面板的 `position:absolute` 覆写为流式内容，隐藏各自收起按钮 |
| `web/src/App.tsx` | 新增 `activeTool` / `toolboxCollapsed`，移除 `discoverOpen`；顶部「🧭 发现」按钮改为切到发现 tab 并展开 |
| `FilterPanel.tsx` / `RouteRecommendPanel.tsx` / `DiscoveryPanel.tsx` | 各加可选 `embedded` prop：嵌入态不渲染自己的 toggle/关闭按钮、强制展开；**未嵌入时行为与原来完全一致** |

关键布局约定（改之前务必看）：

- 工具箱 `top: 64px`（**必须在全局搜索框 `top:16` 之下**，否则中等屏宽会横向重叠、点击被 `search-input` 拦截）、`right:16`、`max-height: min(42vh, 400px)`。
- 文化抽屉从约 54vh 起；抽屉展开且未与详情并排时，`.app:has(.culture-board[data-collapsed='0'][data-detail='0']) .map-toolbox` 把高度压到 `min(30vh,270px)`，三个按钮与内容仍可见可滚动。实测工具箱底 383 / 抽屉顶 394，**不重叠**。
- 移动端 `390×844`：默认收起（只留 tab 条）、展开后 `top:62px / max-height:38vh`，无横向溢出。

#### 12.1.1 文化抽屉可拖拽调整高度（2026-11-14 夜）

`CultureBoard.tsx` 在抽屉顶部加 `.culture-resizer` 把手（`role="separator"`），用 Pointer Events + `setPointerCapture` 实现：向上拖放大、向下拖缩小，拖到哪算哪。

- 高度存在组件局部 state `dragHeight`（px）；非空时通过 inline `style` 覆盖 CSS 默认 `46vh / 58vh`，并置 `minHeight:0 / maxHeight:'none'`。`min-height: 200px` 的 CSS 会被 `[data-resized='1'] { min-height:0 }` 与 inline 一起解除，否则缩不小。
- 约束：`clampHeight` 下限 150px、上限 `window.innerHeight - 76`（给页面顶部留位置）。拖拽中 `data-dragging='1'` 关掉 `transition`，避免跟手延迟。
- **双击把手复位**（`setDragHeight(null)`），回到 CSS 默认高度。收起态不渲染把手。
- 拖到超过 62vh 时 `data-tall='1'`，`map-toolbox.css` 里 `.app:has(.culture-board[data-tall='1']) .map-toolbox { display:none }` 让工具箱整体让位，避免被高抽屉盖住点不到；缩小或复位后自动恢复。
- 内容区 `.culture-scroll` / `.culture-list` 在 `[data-resized='1']` 下 `min-height:0`，随高度变化自动填满并可滚动（实测可视 576px、内容 1703px）。
- 移动端 `touch-action:none` 支持触摸拖动；实测把手可见、无横向溢出。

实测（1440×900）：初始 490 → 上拖 200px 得 690 → 拖到屏幕顶得 824（正好上限）→ 下拖 400px 得 424 → 双击复位回 414。pageerror 0，四套回归全绿。

### 12.2 民间故事与史实核验（严格分区，不得混为一谈）

**核心原则：民间传说按定义不是史实。** 两个区块完全独立，前端用醒目徽标与免责声明区分，绝不把传说写进时间线。

| 文件 | 内容 |
|---|---|
| `culture-content/folklore-batch1..5.json` | 5 路离线写作的原始素材（每路 28 条） |
| `culture-content/merge_folklore.py` | 唯一合并入口，幂等；统一字段、校验 routeId/relatedSpot、归一留白原因 |
| `data/culture/folklore.json` | **140 条 / 实写 120 / 留白 20 / 未覆盖 0** |
| `culture-content/verified-anchors.json`（副本在 `data/culture/`） | **3 条已联网核实**的史实锚点：妈祖信俗与海峡、客家五次大迁徙、大运河与漕运 |
| `server/src/routes/culture.ts` | `/routes?brief=1` 加 `hasFolklore`/`verified`；`/routes/:id` 附加 `folklore` + `verifiedAnchor`；`/by-spot/:spotId` 附加关联到该景点的故事 |
| `web/src/components/CultureBoard.tsx` | 卡片徽标「✓ 史实已核」「◇ 民间传说」；路线详情新增「民间故事与传说（非史实记载）」与「史实核验」两个折叠区块 |
| `web/src/components/CultureInPlace.tsx` | 景点详情显示该景点关联的民间传说（折叠）+ 已核来源提示 |

**已核来源（一手）**：福建省人民政府、福建省文物局、人民日报客户端、中国台湾网（妈祖）；梅州日报、南方日报访谈、台湾阳明交大学术论文、中评网（客家，并注明罗香林血统论已被学界修正）；中国新闻网、人民日报海外版年表、新华网、中国非物质文化遗产网（大运河）。

**留白口径（全组统一，必须遵守）**：制度沿革 / 边界主权 / 民族归属 / 港澳台同源 / 海疆与近代海防 / 国家间关系 / 当代认同，且无确信流传较广的纯民间风物叙事 → 一律留白，并写明具体理由（`note`）。20 条留白集中在「国家与共同体」10 条、「思想教育与近现代转型」9 条、「迁徙与融合」1 条。红色文化、抗战记忆等**不得编造故事情节**。

**写作红线**：不写精确年号、真实历史人物姓名、具名古籍/碑刻、可核验具体年份；一律用「相传 / 民间有说法 / 老辈人讲」；风趣来自叙述节奏与一点会心点评，不是编段子、不是网络梗；民族题材用官方规范称谓，港澳台一律「中国香港 / 中国澳门 / 中国台湾」。

### 12.3 工程改进与验收

- `server/src/routes/culture.ts` 的 `loadFolklore()` / `loadAnchors()` 改为**按文件 mtime 自动失效缓存**：改 `data/culture/*.json` 后无需重启服务（旧版必须重启，接手时注意）。
- 合并层兼容字段差异：batch4 用 `note` 写留白理由、batch5 写在 `caveat`，`merge_folklore.py` 按 `覆盖表 → note → caveat → 默认` 归一，对外统一输出 `note`；留空条统一以 `text === null` 判空。
- 验收（2026-11-14 夜）：`typecheck 0` / `build ✓` / `e2e-check 18/18` / `e2e-new-features 23/23` / `e2e-union-narrative 14/14` / `verify-culture` 全绿 / pageerror 0；工具箱三 tab 与收起展开、文化抽屉不遮挡、移动端无横向溢出全部实测通过。
- 140 条素材经独立全量校验：routeId 零差集、字段 100% 统一、红线 0 命中、正文两两重复度最高 0.27、110 个 `relatedSpot` 全部与景点索引逐字一致。

### 12.4 仍未解决（诚实边界）

1. **137 条路线的 `sourceUrls` 仍为空**、`confidence` 仍为 medium，界面标「来源待补」。只核实了 3 条样板；672 个节点与 420 条图片来源在 13 天备赛期内不可能全部核实，需按展板/视频实际引用的路线优先补。
2. **民间故事本身不宣称史实准确**，只承诺「不与史实混淆 + 不编造精确年代人物」。若要在参赛材料引用，必须保留「民间传说 · 非史实记载」标注。
3. 参赛提交件（展板 / 视频 / 流程图 / 承诺书 / 授权清单）仍为 0，且 420 条照片来源里有 77 条 UGC、181 条 CC BY 缺授权状态 —— 这是冲国奖的真正卡点，代码层面无法解决。

---

## 13. 全站面板统一可缩放（2026-11-14 夜）

用户要求「每个展示板都能拖上边沿放大缩小，像桌面软件窗口，并做好文字与内容适配」。做法是一套通用能力，不在每个组件里复制逻辑。

### 13.1 三个核心文件

| 文件 | 作用 |
|---|---|
| `web/src/components/PanelResizer.tsx` | 导出 `usePanelResize()` hook 与 `<PanelResizer />` 把手（Pointer Events + `setPointerCapture`） |
| `web/src/styles/panel-resize.css` | 把手视觉、拖拽反馈、以及 `data-panel-size` 三档的文字/内容适配 |
| 各面板组件 | 调用 hook，把 `style` / `data-panel-size` / `data-panel-dragging` 挂到根元素，把手放在第一个子元素 |

### 13.2 已接入的 8 个面板

`CultureBoard`（文化地图抽屉）、`MapToolbox`（工具箱）、`DetailPanel`（景点详情）、`ProvinceInfoPanel`（省份信息）、`TownInfoPanel`（乡镇档案）、`TripPanel`（我的旅行）、`MeasurePanel`（测距）、`UnionNarrative`（同源山河说明条）。

各组件只加 3 处：import、`const rz = usePanelResize({ selector: '…' })`、根节点属性 + `<PanelResizer>`。收起态不渲染把手（工具箱用 `!collapsed`、说明条用 `open`）。

### 13.3 交互模型（改之前务必理解）

- **只有用户拖动后才写 inline 样式**，未拖动时完全沿用各面板既有 CSS，零布局回归。
- 拖动时统一用 `top + height`（`bottom:'auto'`）。上边沿跟手移动，**最低到视口 76px**（header 下沿，避免把手被顶栏按钮拦截）；到顶后继续向上拖则内容区向下扩展，仍能放大到接近全屏。向下拖缩小，最小 170px。
- 上限 `maxH = max(原高度, 视口高 - 92)` —— 已占满高度的详情面板向上拖不会反而变小。
- **双击把手复位**；拖拽中 `data-panel-dragging='1'` 关掉 transition 保证跟手，并给面板一圈柔和金色描边作为反馈。
- 移动端 `touch-action:none` 支持触摸拖动。

### 13.4 文字与内容适配（三档）

`data-panel-size` 由 hook 按高度计算：`compact`（<320px）/ `normal`（320–620）/ `roomy`（>620）。
- 紧凑档：正文 12px / 行高 1.6、间距与卡片 padding 收紧、网格列数减少、隐藏次要文案（副标题、季节提示、流传地域、上下站提示）。
- 宽松档：正文 13.6px / 行高 1.95、区块间距与卡片 padding 放大、网格列数增多。
- **根元素字号不写死**（否则工具箱放大后字反而变小）：字号只作用在正文元素上，各面板保留自己的基准排版。
- 字号与行高有 0.18s 过渡，拖拽结束后的尺寸变化也平滑。

### 13.5 实测与验收

| 面板 | 放大 | 缩小 | 分档 | 复位 |
|---|---|---|---|---|
| 地图工具箱 | 218 → 438 | → 238（compact） | normal / compact | ✓ |
| 我的旅行 | 819 → 819（已占满） | → 619 | roomy / normal | ✓ |
| 景点详情 | 819 → 819 | → 619 | roomy / normal | ✓ |
| 文化抽屉 | 463 → 711（roomy，正文 13.6px） | → 191（compact，正文 12px） | roomy / compact | ✓ |
| 同源山河说明条 | 612 → 808（roomy） | → 608 | roomy / normal | ✓ |

`typecheck 0` / `build ✓` / e2e `18/18 + 23/23 + 14/14` / `verify-culture` 全绿 / pageerror 0；临时脚本与根目录截图已清理。

> 已知边界：`.detail-panel` 与 `TownInfoPanel` 共用同一选择器，但二者渲染条件互斥，同一时刻只会挂载一个，不会互相干扰。

---

## 14. 全面质量加固（本轮）

本节记录一次"全项目体检 + 修复"，覆盖后端健壮性、前端逻辑缺陷、视觉一致性三块。所有改动均经四套端到端验收回归。

### 14.1 后端加固

| 问题 | 位置 | 修法 |
|---|---|---|
| `topics.json` / `routes.json` **完全没有**热更新失效，改了内容必须重启服务 | `server/src/routes/culture.ts` | 统一抽象 `makeArrayLoader()`：按 mtime 失效；文件短暂缺失或正在被覆盖导致解析失败时**沿用上次成功加载的数据**（不让一次磁盘抖动把接口打成 500） |
| 500 响应体直接回 `String(err)`，泄漏绝对路径 | `culture.ts` 全部 catch | 统一 `fail(res, err)`：详情只进服务端日志，客户端拿 `culture_unavailable` |
| `/summary` 的 `verified` 用 `confidence==='high'`，`/routes?brief` 用"有核验锚点"，同一个概念报出 4 与 3 两个数字 | `culture.ts` | 统一以核验锚点为准（现均为 3） |
| `/routes?brief` 在 `map` 回调里调用 `loadFolklore()/loadAnchors()`，变成 140×2 次 `statSync` | `culture.ts` | 两个 Map 提到循环外，只取一次 |
| `/by-spot/:spotId` 每次全量扫 140 条路线 × 672 个节点；同一景点实测并发 13 次重复请求 | `culture.ts` | 建 spotId 索引；**按三个数据对象的引用是否变化**判断失效（loader 一改就返回新对象，索引自动重建，不存在读旧数据的窗口） |
| `loadAttractions()` 每次请求都重读重解析 3.6MB `attractions.json`（地图标记 / 列表 / 搜索 / 推荐全走它） | `server/src/lib/dataStore.ts` | 进程内惰性缓存；返回值声明为只读共享（已确认所有 `.sort()` 都作用在临时数组上） |
| 限流取 `X-Forwarded-For` 且无 `trust proxy`，伪造该头即可无限换 IP 绕过限流 | `server/src/lib/security.ts` | 仅当显式配置 `TRUST_PROXY=1` 时才信任该头 |

### 14.2 前端逻辑缺陷

| 问题 | 位置 | 修法 |
|---|---|---|
| 冷启动从顶栏搜索点文化主题，抽屉停在**收起态**（只看到一条标题栏） | `CultureBoard.tsx` + `useStore.ts` | 展开态原先是组件内部 `useState`，外部入口根本打不开。新增 `cultureRequestSeq`：每次 `SET_CULTURE` 选中路线时自增，抽屉据此自动展开；**用户手动"收起"不会被覆盖**（open 与 seq 都没变，effect 不重跑） |
| 拖着把手往下拖，面板会整块**滑出视口**，之后既看不到内容也抓不到把手，只能刷新 | `PanelResizer.tsx` | 高度先收到 `minHeight`，同时把上边沿钳到 `视口高 - 16 - h`，保证底边始终留在视口内 |
| 退出测距后地图上**残留一条擦不掉的路线** | `useStore.ts` `SET_MEASURE_MODE` | `MeasurePanel` 在 `measureMode=false` 时被卸载，它自己清理结果的 effect 分支不会执行。改为在 reducer 里退出时同步清空 `routeResult` |
| 请求无超时，后端未起/连接被挂住时界面永远停在 loading | `web/src/api/client.ts` | `fetchWithTimeout`（20s），有外部 `AbortSignal` 时用 `AbortSignal.any` 合成，调用方主动取消不报"超时" |

### 14.3 视觉与层级（实测驱动，非推测）

| 问题 | 实测结论 | 修法 |
|---|---|---|
| 工具箱被景点详情面板**整块盖住**（都在右侧带，面板在不同层叠上下文里层级更高） | 重叠区 `elementFromPoint` 命中的是 `.detail-panel`，工具箱看不见也点不到 | `.app:has(.detail-panel) .map-toolbox { right: 452px }`，省/行程面板同理（408 / 428），与抽屉右边界对齐 |
| 文化抽屉只给详情面板让位，**行程面板/省面板会被压住**（抽屉 z-index 900 > 面板 40/45） | 抽屉右边界 1012 > 行程面板左边界 1024 才算安全 | 三个面板分别让位 452 / 428 / 408 |
| 搜索下拉框 z-index(800) **低于**工具箱(810)，工具箱让位后移进下拉范围，下拉项点不动 | Playwright 点击被 `.toolbox-tab` 拦截，重试 30s 超时 | `.search-box` 提到 880（瞬时交互层应压在常驻面板之上） |
| 140 张卡片有 136 张挂橙色「来源待补」告警，列表刷成一片警告色 | 视觉上把"几站/几阶段/讲什么"压下去，且像没做完 | 列表只标已核的「✓ 史实已核」；核验口径放到详情页「史实核验」区块 + 列表底部一行说明 |
| 路线详情页封面固定 660px 靠左，右侧 700px 全空，首屏只有一张图 | 抽屉宽 1370px，横向空间浪费一半 | 封面改左浮动（`min(42%,460px)`），正文绕排右侧；≤768px 取消浮动 |
| 地图标记内白字压在浅色圆点上（4A `#f6c344` 对白字约 1.9:1） | 低于可读阈值，5A/4A 字样在实尺寸下认不出 | 加深色描边 + 极淡投影，保留"按等级分色"的视觉语言 |
| "经典路线"490px 与"全部主题"58vh 两个高度，切 tab 时抽屉往下长一截 | 切换瞬间像界面在跳 | 统一为 `min(490px, 58vh)` |

### 14.4 回归结果

`typecheck 0` / `build ✓ 1.80s` / e2e `18/18 + 23/23 + 14/14` / `verify-culture` 全绿 / `pageerror 0`。

实测补充：抽屉往下拖 450px 后 `top=714 bottom=884`（视口 900），面板未滑出；工具箱让位后 `left=640 right=988`，与详情面板（`left=1004`）留 16px 间隙。

### 14.5 未做与建议（按优先级）

1. **设计令牌化（建议下一轮做）**：颜色仍有大量硬编码散落（同一语义出现多个近似值），圆角/阴影/动效时长无统一尺度。已在审计中产出一份完整令牌表（颜色/圆角/阴影/间距/字号/动效），但**整站替换属于高风险机械改动**，建议单独一轮、配合逐屏截图比对来做。
2. **136 条路线 `sourceUrls` 为空**：这是真实缺口，不能靠编造链接补。当前策略是"如实标注 + 把已核的 3 条讲透"，详见 §12。若要补全需逐条联网核验，属于人力密集工作。
3. **图片版权字段缺失**：420 张素材含 77 张 UGC + 181 张 CC-BY，manifest 里没有 `license` 字段。这是**投稿层面的实质风险**，比代码问题更要紧。
4. 窄屏（≤1120px）右侧面板打开时工具箱改为收起：348px 宽的工具箱在剩余空间里会露一半、文字叠在一起，收起比叠字好，但属取舍而非最优解。
