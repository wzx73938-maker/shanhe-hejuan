# travel-map CLI

> travel-map 项目的 **Agent-Native 命令行接口**。
> 依据 [CLI-Anything](https://github.com/HKUDS/CLI-Anything)（HKUDS，Apache-2.0）的 HARNESS 方法论构建。

让 AI Agent 无需启动 HTTP 服务、无需操作浏览器，即可直接查询 travel-map 的全部数据能力
——行政区下钻、景点检索、路线规划、测距、省志、地理要素。

---

## 快速开始

```bash
# 方式一：npm script（开发期推荐，无需编译）
npm run cli -- info status
npm run cli -- search 西湖
npm run cli -- attraction list --region 330106 --types 5A --json

# 方式二：编译后直接用 node
npm run cli:build
node server/dist/cli/index.js info status

# 方式三：全局安装后用 tm 命令
npm install -g ./server
tm info status
```

**进入交互式会话**（不带任何参数即进入 REPL）：

```bash
npm run cli            # 或 tm
```

## 前置依赖

| 依赖 | 必需 | 说明 |
|---|---|---|
| Node.js ≥ 20 | ✅ | 项目本身的要求 |
| `npm install` | ✅ | 依赖已含在仓库中 |
| `.env` + `AMAP_WEB_KEY` | ❌ | **可选**。缺失时自动进入 **mock 模式**：路线与测距用球面距离近似，便于离线演示 |

### 关于 mock 模式

`.env` 不存在或 `AMAP_WEB_KEY` 为空时，`info status` 会显示 `mode: mock`，
所有路线/测距结果带 `isMock: true` 标记，并在人类可读输出中显示 ⚠ 提示。
配置真实 key 后自动切换为 live 模式，无需改代码。

```bash
# .env.example 复制为 .env 并填入 key
cp .env.example .env
```

## 核心特性

| 特性 | 说明 |
|---|---|
| **全部命令支持 `--json`** | 结构化输出到 stdout，Agent 可直接 `JSON.parse` |
| **结构化错误** | JSON 模式下错误为 `{ error, message }`，便于 Agent 自我纠错 |
| **明确退出码** | `0` 成功 / `1` 运行失败 / `2` 用法错误 |
| **REPL 默认** | 不带参数直接进入交互式会话（HARNESS 强制规则） |
| **限流保护** | 2 req/s + 突发 10，与服务端 `amapRateLimit` 一致，防止打爆高德配额 |
| **坐标校验** | 经纬度越界直接报错，不静默产出荒谬结果 |
| **零新增依赖** | 参数解析与表格渲染均为自实现，不引入 commander/yargs |

## 命令速查

```
tm info status                    运行模式、数据规模、配额消耗
tm info capabilities              完整命令清单与语义说明（Agent 首选）
tm info stats                     景点类型与标签分布

tm region root                    全国根节点
tm region provinces               34 个省级区划
tm region children <adcode>       子级行政区 / 乡镇点位
tm region boundary <adcode>       边界 GeoJSON
tm region towns <districtAdcode>  某区县的乡镇点位
tm region profile <adcode>        乡镇档案（含附近景点、方位、距离）
tm region ancestors <adcode>      祖先链（URL 深链恢复）
tm region villages <townAdcode>   某乡镇的村级点位
tm region neighbors               邻国数据

tm attraction list                筛选景点
    [--region adcode] [--types 5A,4A] [--tags nature,history]
    [--limit N] [--no-sample]
tm attraction show <id>           景点完整档案
tm attraction markers             全部轻量标注
tm attraction types               类型与标签枚举

tm search <关键词>                全局搜索
    [--limit N] [--kinds ...] [--no-towns]
tm search warmup                  预热索引并报告规模

tm route plan <起> <终>           两点路线
    [--mode driving|bicycling|railway] [--city1 adcode] [--city2 adcode]
tm route distance <点1> <点2>     两点间驾车距离
tm route matrix <点1> <点2> ...   多点两两距离矩阵
tm route itinerary <点1> <点2> ...  多点行程（可加 --optimize 重排顺序）

tm province list                  各省及省志收录状态
tm province show <adcode>         省志全文
tm province branches <adcode>     省志七大分支摘要

tm geo list                       地理数据文件清单
tm geo water                      河流与湖泊
tm geo terrain                    地形与海域

tm session stats                  索引缓存与配额状态
tm session clear                  清空索引缓存（释放内存）
```

## 重要语义（Agent 必读）

### 1. 景点筛选：types 是 OR，tags 是 AND

```bash
tm attraction list --types 5A,4A          # 5A 或 4A（任一匹配）
tm attraction list --tags nature,history   # nature 且 history（须全有）
```

### 2. 全国视图默认抽样

不传 `--region`（或传 `100000`）且不带 `--types`/`--tags` 时，
**每省只返回等级最高的 4 个景点**（共 136 条），这是为了避免地图上数百个 marker 密布。

```bash
tm attraction list --no-sample            # 完整 778 条
tm attraction list --types 5A             # 加任一筛选即自动返回完整列表
```

输出中的 `sampled` 字段与 `sampleNote` 会明确告知是否发生抽样。

### 3. 区域筛选按归属链匹配

传区县 adcode 会自动包含其下所有乡镇的景点（依据 `regionPath` 归属链，非前缀匹配）。

```bash
tm attraction list --region 330100        # 杭州市（含全部区县）
tm attraction list --region 330106        # 仅西湖区
```

### 4. 坐标系为 GCJ-02

所有坐标均为 **[经度, 纬度]** 格式的 GCJ-02 火星坐标系，与前端高德/Leaflet 一致。
项目已完成 WGS-84 → GCJ-02 偏移处理，**不要传入 WGS-84 原始坐标**。

### 5. 铁路模式建议显式传城市

`railway` 模式走高德公交/铁路接口，需要城市 adcode。不传时会退化为
「经度四舍五入」的近似兜底（对齐服务端行为），结果中 `hasCityFallback: true` 标记。

```bash
tm route plan 120.1,30.2 121.4,31.2 --mode railway --city1 330100 --city2 310100
```

## Agent 集成示例

典型的 Agent 工作流（全程 JSON，无需解析人类可读输出）：

```bash
# 1. 先了解能力
tm info capabilities --json

# 2. 搜索目标景点，拿到 adcode
tm search 灵隐 --limit 5 --json
# → { "items": [{ "kind":"attraction", "adcode":"zj-hangzhou-lingyin", "location":[...] }] }

# 3. 查完整档案（含历史背景/核心看点/游玩建议）
tm attraction show zj-hangzhou-lingyin --json

# 4. 规划多点行程
tm route itinerary 120.1384,30.2455 120.1014,30.2431 120.265,30.168 --optimize --json

# 5. 下钻查看该区域乡镇
tm region children 330106 --json
```

批量查询时注意限流：CLI 已内置 2 req/s 令牌桶，无需自行 sleep。

## 测试

```bash
# 全部测试（单元 + E2E，共 115 项）
cd server && npx vitest run src/cli/tests/

# 分别运行
npx vitest run src/cli/tests/cli-core.test.ts   # 单元 70 项
npx vitest run src/cli/tests/cli-e2e.test.ts    # E2E 45 项

# 类型检查
npm run typecheck
```

测试计划与完整结果见 [`tests/TEST.md`](tests/TEST.md)。

## 架构与设计

- **设计文档**：[`TRAVEL-MAP.md`](TRAVEL-MAP.md) —— Phase 1 源码分析 + Phase 2 接口设计
- **测试文档**：[`tests/TEST.md`](tests/TEST.md) —— Phase 4-6 测试计划与结果
- **Agent 技能定义**：[`SKILL.md`](SKILL.md) —— Phase 6.5 生成的技能文件

### 为什么用 TypeScript 而不是 Python？

CLI-Anything 的原始场景是"给第三方 GUI 软件套 CLI"，用 Python + Click。
但本项目的目标软件**就是我们自己的 TypeScript 源码**。用 Python 重写数据逻辑
（重新解析 13MB 的 `town-profiles.json`、重新实现搜索打分与排序）会直接违反
HARNESS 的第一铁律：

> **Use the Real Software — Don't Reimplement It**（绝不重写软件逻辑）

重写等于制造第二套实现，必然与前端行为漂移。因此 CLI 用 TypeScript 编写，
直接 import `lib/` 下的真实函数，零逻辑重写。

详见 `TRAVEL-MAP.md` 的 §1.2。

## 目录结构

```
server/src/cli/
├── index.ts           入口：命令表 + 最长前缀分发 + REPL 触发
├── args.ts            轻量参数解析（零依赖）
├── output.ts          表格/JSON 格式化、错误契约
├── backend.ts         后端封装：高德调用 + 令牌桶限流 + 坐标校验
├── types.ts           共享类型
├── commands/          各命令组（info/region/attraction/search/route/province/geo/repl）
├── glue/              薄复刻层（仅在原逻辑被 Express 闭包锁住时）
│   ├── search-index.ts
│   ├── attraction-filter.ts
│   └── ancestor-chain.ts
├── tests/
│   ├── TEST.md
│   ├── cli-core.test.ts
│   └── cli-e2e.test.ts
├── TRAVEL-MAP.md      Phase 1-2 分析与设计
└── SKILL.md           Agent 技能定义
```

## License

与主项目一致。方法论源自 HKUDS/CLI-Anything（Apache-2.0）。
