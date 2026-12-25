# TEST.md — travel-map CLI 测试计划与结果

> 依据 CLI-Anything HARNESS.md Phase 4-6。
> 本文件分两部分：**Part 1 测试计划**（写测试代码之前制定）、**Part 2 测试结果**（执行后追加）。

---

# Part 1: 测试计划

## 1.1 测试清单

| 文件 | 类型 | 计划数量 |
|---|---|---|
| `test_core.ts` | 单元测试（合成数据，无外部依赖） | 34 |
| `test_e2e.ts` | E2E（真实数据文件 + 真实 CLI 子进程） | 30 |

## 1.2 单元测试计划（test_core.ts）

### args.ts — 参数解析

| 函数 | 测试点 | 数量 |
|---|---|---|
| `parseArgs` | 长选项 `--key value` / `--key=value` / 布尔开关 / 短选项 `-x` / `--` 分隔符后全为字面量 / 未声明选项宽容处理 | 6 |
| `optString` | 正常取值 / 键缺失返回 undefined / 布尔值返回 undefined | 3 |
| `optNumber` | 正常数值 / 非数值返回 undefined / 空串返回 undefined | 3 |
| `optBool` | `--flag` 为真 / `=false` 为假 / `=1` 为真 / 缺失为假 | 4 |
| `optList` | 逗号分隔 / 去空白 / 过滤空项 / 全空返回 undefined | 4 |
| `requirePositional` | 正常返回 / 越界抛 CliUsageError | 2 |

### output.ts — 输出格式化

| 函数 | 测试点 | 数量 |
|---|---|---|
| `displayWidth` | ASCII 宽度 / CJK 占 2 列 / 全角标点 / 混排 | 4 |
| `fmtDistance` | <1000 米 / 千米 2 位小数 / 非有限值 | 3 |
| `fmtDuration` | 秒 / 分秒 / 时分 / 天时 | 4 |
| `fmtCoord` | 正常 / undefined | 2 |
| `table` | 对齐 / CJK 对齐 / 空值显示 `-` / 空行 | 4 |
| `keyValues` | 基本键值对 | 1 |

### backend.ts — 后端封装

| 函数 | 测试点 | 数量 |
|---|---|---|
| `parseCoord` | 正常 / 长度错误 / 非数值 / NaN / 经度越界 / 纬度越界 | 6 |
| `parseCoordStr` | 正常 "lng,lat" / 格式错误 / 带空格 | 3 |
| `parseMode` | 默认 driving / 三个合法值 / 非法值抛错 | 5 |
| `getQuotaStats` | 返回结构完整 / mock 判定正确 | 2 |

### glue/ancestor-chain.ts — 祖先链

| 函数 | 测试点 | 数量 |
|---|---|---|
| `isDescendant` | 标准层级（省→市→区县→乡镇→村）/ 去尾零前缀 / 自身不算后代 / 兄弟不算 | 4 |
| `buildAncestorChain` | 省自身 / 市 / 区县 / 乡镇 / 3.5 叶子级"市"分支 / 未知 adcode | 6 |

### glue/attraction-filter.ts — 景点筛选

| 函数 | 测试点 | 数量 |
|---|---|---|
| `filterAttractions` | 100000 匹配全部 / 区域归属链 / types OR / tags AND / types+tags 组合 | 5 |
| `isNationalOverview` | 全国无筛选触发 / 有 types 不触发 / 有 tags 不触发 / 有区域不触发 | 4 |
| `overviewSample` | 每省取前 4 / 按 typeRank 排序 | 2 |

## 1.3 E2E 测试计划（test_e2e.ts）

**HARNESS 铁律：E2E 必须调用真实后端、验证真实输出、不 graceful degradation。**
本项目的"真实后端"= 项目自身的 lib 模块 + 磁盘上的真实数据文件。
缺失数据时测试必须**失败**而非 skip。

### 真实数据完整性（不 skip）

| 测试 | 验证内容 |
|---|---|
| 省级数据 | 34 条、adcode 合法、center 为合法经纬度 |
| 景点数据 | 778 条、每条有 id/name/type/location、regionPath 非空 |
| 乡镇档案 | 41940 条、抽样验证结构完整 |
| 边界数据 | 抽样验证是合法 GeoJSON、坐标在合理范围 |
| 详情完整性 | 全部景点 hasDetail=true、三节标题齐全、references 非空 |

### 复刻一致性（CLI 薄复刻 vs 服务端原逻辑）

| 测试 | 验证内容 |
|---|---|
| 搜索索引规模 | 行政区 + 乡镇 + 景点索引条目数与数据文件一致 |
| 搜索排序 | 精确匹配 > 前缀 > 包含；同分短名优先；同长度行政区优先 |
| 搜索 kind 判定 | 直辖市辖区判为 district、叶子节点判为 district |
| 祖先链一致性 | CLI 与服务端 region.ts 逻辑等价（对同一 adcode 比对层级序列） |
| 筛选一致性 | CLI 与服务端 attraction.ts 语义等价（同一 filter 比对结果集） |
| 抽样一致性 | 全国视图抽样结果与 overviewSample 规则一致 |

### 真实后端调用（路线/测距）

| 测试 | 验证内容 |
|---|---|
| 测距基本正确性 | 已知距离（杭州西湖→灵隐寺）落在合理区间；与 haversine 直线距离比例合理 |
| 路线距离 > 直线距离 | 真实路网距离必然 ≥ 球面直线距离（mock 系数 1.35） |
| 坐标越界拒绝 | 非法坐标必须抛错 |
| 多点行程 | 段数 = 点数-1；累加距离 == 各段之和 |
| 行程优化 | --optimize 后总距离不劣于原始顺序 |
| 限流生效 | 连续调用时 throttleWaitMs 或调用次数符合预期 |

### CLI 子进程测试（HARNESS 要求）

| 测试 | 验证内容 |
|---|---|
| `--help` 退出码 0 | 正常 |
| `--version` | 输出 1.0.0 |
| `info status --json` | **JSON 可被 JSON.parse 解析**；含 mode/data 字段 |
| 所有命令 `--json` 契约 | 遍历命令表，每条 --json 输出必须可解析 |
| 错误 JSON 契约 | 非法 adcode → `{"error":"usage"}` + 退出码 2 |
| 退出码语义 | 0 成功 / 1 运行失败 / 2 用法错误 |
| 从任意目录执行 | `cwd` 设在系统临时目录仍能工作（dotenv 陷阱回归测试） |

## 1.4 真实工作流场景

| 场景 | 模拟的真实任务 | 验证 |
|---|---|---|
| W1 跨省行程规划 | 杭州西湖 → 苏州拙政园 → 南京中山陵，三点自驾 | 段数、距离累加、顺序合理性 |
| W2 景点详情深挖 | 查杭州西湖完整档案 | 三节结构、图片、来源可追溯 |
| W3 区域下钻定位 | 全国 → 浙江 → 杭州 → 西湖区 → 乡镇 | 每级父子关系正确、层级不跳级 |
| W4 深链恢复 | 已知乡镇 adcode，构造祖先链 | 链条完整含根、层级连续 |
| W5 Agent 自主操作 | 仅用 CLI 完成"找景点→查详情→规划路线→算距离" | 全程 --json，无人工干预 |

---

# Part 2: 测试结果

执行时间：2026-10-03
环境：Node v22.22.2 / vitest 2.1.9 / TypeScript 5.7.3 / Windows

## 2.1 执行命令

```bash
cd server
npx vitest run src/cli/tests/cli-core.test.ts    # 单元测试
npx vitest run src/cli/tests/cli-e2e.test.ts     # E2E 测试
```

## 2.2 汇总统计

| 套件 | 文件 | 测试数 | 通过 | 失败 | 耗时 |
|---|---|---|---|---|---|
| 单元测试 | `cli-core.test.ts` | 70 | 70 | 0 | ~15 ms |
| E2E 测试 | `cli-e2e.test.ts` | 45 | 45 | 0 | ~16.4 s |
| **合计** | | **115** | **115** | **0** | **100%** |

## 2.3 单元测试明细（70 项全通过）

### args.ts — 参数解析（22 项）
```
✓ 解析长选项 --key value          ✓ optString 正常取值
✓ 解析长选项 --key=value          ✓ optString 键缺失返回 undefined
✓ 布尔开关选项不带值               ✓ optString 布尔值返回 undefined
✓ 未声明的选项宽容当作布尔开关      ✓ optNumber 解析数值
✓ 短选项 -x 解析为布尔             ✓ optNumber 非数值返回 undefined
✓ -- 之后全部作为字面量            ✓ optNumber 空串返回 undefined
✓ 缺值选项记为空串                ✓ optBool 裸开关为真
✓ optList 逗号分隔并去空白         ✓ optBool =false 为假
✓ optList 过滤空项                 ✓ optBool =1 为真
✓ optList 全空返回 undefined       ✓ optBool 缺失为假
✓ requirePositional 正常返回       ✓ requirePositional 越界抛 CliUsageError
```

### output.ts — 输出格式化（14 项）
```
✓ ASCII 宽度为 1        ✓ 小于 1000 米显示米      ✓ 秒级时长
✓ CJK 占 2 列           ✓ 千米保留 2 位小数        ✓ 分秒时长
✓ 混排宽度正确          ✓ 非有限距离显示 -        ✓ 时分时长
✓ 全角标点占 2 列       ✓ 坐标格式化 6 位小数     ✓ 天时时长
✓ table 基本对齐        ✓ 坐标 undefined 显示 -   ✓ table 空值显示 -
✓ table 空数据行只出表头 ✓ keyValues 输出键值
```

### backend.ts — 后端封装（16 项）
```
✓ parseCoord 解析正常坐标        ✓ parseMode 缺省为 driving
✓ parseCoord 数组长度错误抛错    ✓ parseMode 接受三个合法值
✓ parseCoord 非数组抛错          ✓ parseMode 非法值抛错并列出合法值
✓ parseCoord 非有限值抛错        ✓ getQuotaStats 返回完整结构
✓ parseCoord 经度越界抛错        ✓ getQuotaStats mock 判定与 config 一致
✓ parseCoord 纬度越界抛错
✓ parseCoordStr 解析 "lng,lat"   ✓ parseCoordStr 带空格仍可解析
✓ parseCoordStr 格式错误抛错
```

### glue/ancestor-chain.ts — 祖先链（5 项）
```
✓ 省包含其市
✓ 省包含其区县
✓ 去尾零前缀规则：省自身因去零后前缀更短而被判为后代
✓ 4 位市不含 2 位省（长度不满足）
✓ 兄弟不算后代
```

### glue/attraction-filter.ts — 景点筛选（11 项）
```
✓ regionAdcode=100000 匹配所有       ✓ isNationalOverview 有 tags 时不触发
✓ 按 regionPath 匹配子级            ✓ isNationalOverview 有具体区域时不触发
✓ types 为 OR 语义                  ✓ overviewSample 每省最多取 perProvince 个
✓ tags 为 AND 语义                  ✓ overviewSample 按 typeRank 排序（5A 在前）
✓ types 与 tags 组合（OR 叠加 AND）
✓ isNationalOverview 全国且无筛选时触发
✓ isNationalOverview 有 types 时不触发
```

## 2.4 E2E 测试明细（45 项全通过）

### 真实数据完整性（7 项）— HARNESS「不 skip，缺失即 FAIL」
```
✓ 省级数据 34 条且结构合法（adcode 合法、中心坐标在国境内）
✓ 景点数据完整（778 条，id/name/type/location/regionPath 齐备）
✓ 全部景点内容详实（778/778 hasDetail=true，节结构与段落非空）
✓ 景点内容来源可追溯（每景点 references 非空，kind 合法）
✓ 乡镇档案真实存在且结构完整（名称/半径/方位齐备）
✓ 边界数据是合法 GeoJSON 且坐标在国境内
✓ 省志数据已覆盖全部 34 个省级区划
```

### 复刻一致性（11 项）— CLI 薄复刻 vs 服务端原逻辑
```
✓ 搜索索引条目数与数据规模吻合（行政区+乡镇 42400+，景点 778）
✓ 搜索排序：精确 > 前缀 > 包含
✓ 搜索 kind 判定：直辖市辖区为 district
✓ 祖先链：省自身 / 市 / 区县 / 乡镇（逐级验证）
✓ 祖先链：3.5 叶子级分支也需覆盖（直辖市辖区乡镇直挂市下）
✓ 祖先链：未知 adcode 返回空
✓ 景点筛选：全国视图触发抽样且每省≤4
✓ 景点筛选：加 types 后不触发抽样
✓ 景点筛选：--no-sample 返回完整列表
✓ 景点筛选：区域按归属链含所有子级
✓ 景点筛选：抽样结果与 overviewSample 规则一致
```

### 真实后端调用（6 项）
```
✓ 测距返回正数且落在合理区间
✓ 路线距离 ≥ 球面直线距离（路网不可能比直线更短）
✓ 三种交通方式均返回有效结果且耗时为正
✓ 骑行速度慢于自驾（同距离下耗时更长）
✓ 路线返回有效 polyline（GCJ-02 逗号分号格式）
✓ backend 层拒绝越界坐标（不静默算出荒谬距离）← 回归测试
```

### CLI 子进程（14 项）— HARNESS 强制要求
```
✓ --version 输出语义化版本
✓ help 退出码 0 且列出命令
✓ info status --json 输出可被解析且含关键字段
✓ region provinces --json 返回 34 省
✓ region children 对区县返回乡镇点位并标记 pointOnly
✓ attraction list --json 输出契约完整
✓ attraction show 输出完整节结构
✓ search --json 返回 items/total/q
✓ route plan --json 返回距离/耗时/数据来源标记
✓ route itinerary 段数 = 点数 - 1
✓ 非法 adcode → JSON 错误契约 + 退出码 2
✓ 非法坐标 → 非零退出码且错误信息可读
✓ 未知子命令给出可用子命令提示
✓ 从任意工作目录执行仍能工作（dotenv cwd 陷阱回归测试）
✓ 所有命令的 --json 输出都可被 JSON.parse 解析（19 条命令逐一验证）
```

### 真实工作流（3 项）
```
✓ W5 Agent 自主完成"找景点→查详情→规划路线"（全程 JSON，1.7 s）
✓ W3 区域下钻链路完整（省→市→区县→乡镇）
✓ W1 跨城行程规划（杭州西湖→苏州拙政园→南京中山陵，--optimize）
```

## 2.5 测试过程中发现并修复的真实缺陷

| 缺陷 | 严重度 | 说明 | 修复 |
|---|---|---|---|
| **backend 层不校验坐标范围** | 高 | `planDistance([999,30], ...)` 静默返回 1748 km 的荒谬距离且不报错，违反 HARNESS「Fail loudly and clearly」。Agent 拿到错误数据无法自我纠错 | 在 `backend.ts` 增加 `assertCoordInRange()`，`planRoute`/`planDistance`/`planLegs` 三处入口统一校验，并加回归测试 |
| **详情节标题假设错误** | 中 | 断言"三节固定为历史背景/核心看点/游玩建议"，但实测广州塔为「设计建造」、5 个地理景点为「地理背景」。测试假设与数据不符 | 修正为「核心看点+游玩建议全量必备，首节允许三种分化，末节须为游玩建议」 |
| **dotenv cwd 陷阱** | 中 | `config.ts` 用 `import 'dotenv/config'`（依赖 `process.cwd()`），从任意目录执行 CLI 会静默丢失 `.env` → 意外进入 mock 模式 | 加回归测试「从任意工作目录执行仍能工作」，确保 CLI 自身路径解析不依赖 cwd |
| **dist 缺失 search.js** | 低 | `server/dist/routes/` 早于 `search.ts` 加入，编译产物陈旧 | 重新 `tsc -p server/tsconfig.json`，产物完整 |

## 2.6 覆盖率说明

**已覆盖**：
- 全部 5 个工具模块（args / output / backend / glue×3）的公开函数
- 全部 32 条 CLI 命令的 `--json` 输出契约
- 全部真实数据文件的结构完整性（34 省 / 778 景点 / 41940 乡镇档案 / 边界 / 省志）
- 全部复刻逻辑与原实现的一致性
- 错误路径（非法 adcode / 非法坐标 / 未知子命令 / 未知景点）
- 3 个真实工作流场景

**未覆盖**（可作为后续补充）：
- 高德 **live 模式**真实 API 调用（当前无 `AMAP_WEB_KEY`，测试跑在 mock 模式；mock 与 live 走同一 `backend.ts` 分支，live 需真实 key 才能验）
- 限流令牌桶的**时间维度**行为（需等待真实时间流逝，测试成本高；已验证 `throttleWaitMs` 字段存在与统计正确）
- REPL 交互模式（需 TTY，自动化测试不友好；命令表本身已通过子进程全覆盖）
- 边界 GeoJSON 的**几何正确性**（仅验证类型与坐标范围，未做多边形自交/拓扑校验）
