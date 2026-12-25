# TRAVEL-MAP.md — travel-map 的 Agent Harness 分析与设计

> 依据 `cli-anything/HARNESS.md` 方法论（HKUDS/CLI-Anything, Apache-2.0）编写。
> 记录 Phase 1（源码分析）与 Phase 2（接口设计）的结论，作为 Phase 3 实现的依据。

---

## Phase 1: Codebase Analysis

### 1.1 项目性质与"后端引擎"识别

travel-map 不是 GUI 桌面软件，而是一个 **Web 应用**（Vue + Leaflet 前端 / Express 后端）。
套用 HARNESS 的「后端引擎」概念时，对应关系是：

| GUI 软件项目 | travel-map 的对应物 |
|---|---|
| 后端引擎（渲染者） | `server/src/lib/*` —— 真实业务逻辑所在 |
| 项目文件格式 | `data/**/*.json` —— GeoJSON / 行政区 / 景点档案 |
| 自带 CLI 积木 | `amapClient.ts`（高德 HTTP 封装）、`mock.ts`（离线算法） |
| 用户界面 | `web/src/` —— Leaflet 地图 + 面板组件 |

**关键结论**：真实"引擎"是 TypeScript 模块，不是可执行文件。
因此 CLI 必须用 TypeScript 编写并直接 import 这些模块。

### 1.2 ⚠️ 核心设计决策：为什么用 TypeScript 而非 Python

HARNESS.md 的示例 harness 全部是 Python + Click，原始场景是"给**别人写的**GUI 软件套 CLI"。
本项目的目标软件**就是我们自己的 TS 源码**，若用 Python 重写数据逻辑，将直接违反 HARNESS
的第一铁律：

> **Use the Real Software — Don't Reimplement It**（绝不重写软件逻辑）

用 Python 实现 `search` 就得重新解析 13MB 的 `town-profiles.json`、重新实现打分排序、
重新处理 kind 判定 —— 这些逻辑在 `routes/search.ts` 里已经存在且经过验证。
重写等于制造第二套实现，必然与前端行为漂移。

**决策**：CLI 用 TypeScript，置于 `server/src/cli/`，直接 import `lib/` 的真实函数。

| HARNESS 原始做法 | 本项目做法 | 是否违背原则 |
|---|---|---|
| Python + Click | TypeScript + 自建轻量参数解析 | ❌ 不违背（语言不是原则，调用真实后端才是） |
| `pip install -e .` | `npm run cli` / `npx tsx` | ❌ 不违背 |
| 调 `libreoffice` 子进程 | import `lib/dataStore.js` | ❌ 不违背（后端就是本项目模块） |
| `utils/lo_backend.py` 封装后端 | `cli/backend.ts` 统一封装高德调用 | ❌ 不违背 |
| `--json` 机器可读 | `--json` 机器可读 | ❌ 一致 |
| REPL 默认 | REPL 默认（`tm repl` + 裸命令进入） | ❌ 一致 |

### 1.3 能力地图：可调用性分类

这是 Phase 1 最重要的产出。逐个核实后分为三类：

#### A 类：已 export，可直接 import（零成本）

| 能力 | 函数 | 位置 |
|---|---|---|
| 加载省列表 | `loadProvinces()` | `lib/dataStore.ts:43` |
| 加载子级行政区 | `loadChildren(adcode)` | `lib/dataStore.ts:48` |
| 加载边界 | `loadBoundary(adcode)` | `lib/dataStore.ts:54` |
| 加载乡镇点位 | `loadTowns(adcode)` | `lib/dataStore.ts:60` |
| 加载村级点位 | `loadVillagesByTown(adcode)` | `lib/dataStore.ts:71` |
| 加载乡镇档案 | `loadTownProfile(adcode)` | `lib/dataStore.ts:85` |
| 加载全部景点 | `loadAttractions()` | `lib/dataStore.ts:91` |
| 加载地图标注 | `loadAttractionMarkers()` | `lib/dataStore.ts:96` |
| 根节点 | `getRootRegion()` | `lib/dataStore.ts:32` |
| 驾车路线 | `driving(o,d)` | `lib/amapClient.ts:61` |
| 骑行路线 | `bicycling(o,d)` | `lib/amapClient.ts:85` |
| 铁路路线 | `railway(o,d,c1,c2)` | `lib/amapClient.ts:111` |
| 测距 | `measureDistance(o,d)` | `lib/amapClient.ts:158` |
| 路线分发 | `routeByMode(mode,o,d,c1,c2)` | `lib/amapClient.ts:181` |
| Mock 路线/测距 | `mockRoute` / `mockDistance` / `haversine` | `lib/mock.ts` |
| 省志静态数据 | `PROVINCE_INFO` | `lib/provinceInfo.ts:8` |
| adcode 校验 | `isValidAdcode(adcode)` | `lib/dataStore.ts:16` |
| mock 判定 | `isMockMode()` | `config.ts:28` |

#### B 类：埋在 Express 闭包内，需薄复刻（胶水层，非业务逻辑）

| 能力 | 闭包内函数 | 位置 | 复刻量 | 处理方式 |
|---|---|---|---|---|
| 全局搜索 | `buildRegionIndex` / `buildTownIndex` / `buildAttractionIndex` / `score` | `routes/search.ts:42-102` | ~55 行 | import A 类函数重建索引，复刻 `score` 5 行 + kind 判定 |
| 景点筛选 | `filterAttractions` / `overviewSample` | `routes/attraction.ts:21-60` | ~35 行 | 复刻筛选语义与全国抽样规则 |
| 祖先链 | `buildAncestorChain` / `findTownNode` / `isDescendant` | `routes/region.ts:158-241` | ~40 行 | 复刻五级查找 + 3.5 步叶子分支 |

**复刻的是胶水，不是算法**：所有实际数据读取仍走 A 类函数；复刻的只是参数校验、
过滤谓词、排序规则这类十几行的拼装逻辑。

#### C 类：Express 中间件，CLI 直调时需等价实现

| 能力 | 位置 | CLI 处理 |
|---|---|---|
| 高德令牌桶限流 2 req/s、突发 10 | `lib/rateLimit.ts:43` | ⚠️ **必须等价实现** —— `amapClient` 内部无任何限流，函数直调会完全绕过保护，打爆高德配额 |
| IP 固定窗限流 | `lib/security.ts:36` | 不需要（无网络暴露面） |
| CORS 白名单 | `lib/security.ts:69` | 不需要（CLI 非浏览器） |

### 1.4 数据模型

```
data/
├── regions/
│   ├── provinces.json          34 条，Region[]
│   ├── children/{adcode}.json  361 文件，Region[]   level: city|district
│   ├── boundaries/{adcode}.json 3212 文件，裸 GeoJSON（无外层包裹）
│   ├── towns/{adcode}.json     2846 文件，Town[]   ⚠️ 无 level 字段
│   ├── town-profiles.json      ~13MB / 41940 key，Record<adcode,TownProfile>
│   ├── villages.json           仅 10 条
│   └── neighbors.json          邻国数据
├── attractions/attractions.json 2.3MB / 778 条
├── geo/{rivers,lakes,terrain,marine}.json
└── media/                      静态素材
```

**adcode 层级编码规则**（理解下钻体系的关键）：

```
省 2位(330000) → 市 4位(330100) → 区县 6位(330106) → 乡镇 8位(33010601) → 村 10位
```

`isDescendant` 的实现是「去掉尾部零后做前缀匹配」（`region.ts:239`）。

### 1.5 隐藏行为（Agent 必须知道，否则结果不符预期）

| 行为 | 位置 | 影响 |
|---|---|---|
| **全国视图每省只取前 4 个景点** | `attraction.ts:42-60` | `regionAdcode=100000` 且无 types/tags 筛选时触发抽样。要完整列表必须显式传筛选条件 |
| **types 是 OR，tags 是 AND** | `attraction.ts:21-35` | 不对称逻辑，容易误用 |
| **区域筛选用 `regionPath.includes()`** | `attraction.ts` | 不是 adcode 前缀匹配，规则不同 |
| **railway 的 city1/c2 默认取经度四舍五入** | `route.ts:59-60` | 兜底近似，非真实 adcode。CLI 应允许显式传入 |
| **搜索索引每次遍历 42400 条** | `search.ts:104` | CPU 密集，HTTP 层为此单独限流 3 req/s |
| **dotenv 依赖 `process.cwd()`** | `config.ts:1` | ⚠️ 从任意目录执行 CLI 会静默丢失 `.env` → 意外进入 mock 模式 |

---

## Phase 2: CLI Architecture Design

### 2.1 交互模型：两者兼有

- **子命令模式** —— `tm region children 330000 --json`，用于脚本与 Agent 管道
- **REPL 模式** —— `tm` 裸命令或 `tm repl` 进入，用于交互式探索
- REPL 为**默认行为**（对齐 HARNESS 规则）

### 2.2 命令组设计

按 HARNESS「命令组匹配软件的逻辑域」划分：

| 命令组 | 对应 HARNESS 分类 | 命令 |
|---|---|---|
| `region` | 核心操作 | `root` `provinces` `children` `boundary` `towns` `profile` `ancestors` `villages` `neighbors` |
| `attraction` | 核心操作 | `list` `show` `markers` `types` |
| `search` | 核心操作 | `query` |
| `route` | 核心操作 | `plan` `distance` |
| `province` | 核心操作 | `show` `branches` |
| `geo` | 导入/导出 | `water` `terrain` |
| `info` | 内省（**Agent 首要入口**） | `stats` `status` `capabilities` |
| `session` | 会话状态 | `save` `load` `history` `clear` |
| `repl` | 交互 | 启动交互会话 |

### 2.3 状态模型

**不引入持久化会话**。理由：travel-map 的操作本质是**无状态查询**（读数据、算路线），
不像 GIMP/Blender 那样有"打开的项目"。HARNESS 说"设计状态模型"，
对无状态工具正确答案就是"没有状态"。

REPL 内保留**命令历史**（仅内存，供上下键回溯）与**索引缓存**（性能必需，非语义状态）。

### 2.4 输出格式

- 人类可读：默认，带对齐表格
- 机器可读：`--json`，**每个命令都必须支持**（HARNESS 硬性规则）
- 错误：`--json` 时输出 `{ error, message }` 到 stdout 并以非零码退出，便于 Agent 解析

### 2.5 后端集成层

`cli/backend.ts` 统一封装高德调用，复刻 HTTP 层的限流标准：

```
令牌桶：ratePerSecond = 2, burst = 10   （对齐 lib/rateLimit.ts:43）
```

超出速率时 sleep 等待，而非报错 —— 保持与 HTTP 路径一致的行为。

### 2.6 目录结构

```
server/src/cli/
├── index.ts          # 入口：参数解析、命令分发、--json 全局处理
├── args.ts           # 轻量参数解析器（无第三方依赖）
├── output.ts         # 表格/JSON 格式化、错误处理
├── backend.ts        # 后端封装：高德调用 + 限流 + mock 判定
├── commands/
│   ├── info.ts       # stats/status/capabilities
│   ├── region.ts
│   ├── attraction.ts
│   ├── search.ts
│   ├── route.ts
│   ├── province.ts
│   ├── geo.ts
│   └── repl.ts
└── glue/
    ├── search-index.ts   # B 类薄复刻
    ├── attraction-filter.ts
    └── ancestor-chain.ts
```

测试遵循项目既有约定（vitest），落在 `server/src/cli/tests/`。

### 2.7 违背原始 harness 之处（诚实声明）

| 项 | 原因 |
|---|---|
| 未使用 Click | 目标语言是 TS。引入 Python 依赖树会与"调用真实后端"冲突 |
| 未使用 ReplSkin | ReplSkin 是 Python 模块。改用等价的 TS 实现（相同视觉语言：banner/提示符/成功✗/错误✗/警告⚠） |
| 未做 PyPI 发布 | 私有项目，npm script 即可。发布到公共注册表无意义且涉及项目归属 |
| 未实现 preview 协议 | HARNESS 的 preview 面向"渲染中间态"。本项目无渲染过程，数据查询无需 preview |
| 未实现 undo/redo | 无状态工具，见 2.3 |
