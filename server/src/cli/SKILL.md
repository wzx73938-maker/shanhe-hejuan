---
name: "travel-map-cli"
description: "查询和操作 travel-map 旅游地图项目的全部数据能力：全国/省/市/区县/乡镇五级行政区下钻、778 个景点的检索与详情、按距离时间规划多点路线、测距、省志与地理要素。适用于需要查中国行政区划、景点信息、旅游路线，或为 travel-map 项目做数据分析与验证的场景。所有命令支持 --json 输出。"
---

# travel-map CLI — Agent 使用指南

命令行接口，让你不启动服务、不开浏览器就能用 travel-map 的数据。

## 何时用本技能

- 需要查中国任一行政区（省/市/区县/乡镇/村）的名称、adcode、边界、中心坐标
- 需要查景点详情（历史背景 / 核心看点 / 游玩建议，778 个景点全部有内容与来源）
- 需要规划旅游路线、算两点距离与耗时
- 为 travel-map 项目做数据校验、批量分析、回归验证

## 调用方式

```bash
# 开发期（无需编译）
npm run cli -- <命令> [参数] [选项]

# 编译后
node server/dist/cli/index.js <命令> [参数] [选项]

# 全局安装后
tm <命令> [参数] [选项]
```

以下统一写作 `tm`。

## 铁律

1. **所有命令加 `--json`** —— 输出结构化 JSON 到 stdout，可直接 `JSON.parse`。
   人类可读表格是给人看的，程序处理一律用 JSON。
2. **错误也是 JSON** —— 出错时 stdout 输出 `{"error": "...", "message": "..."}`。
   `error: "usage"` 表示用法错误（退出码 2），其余表示运行失败（退出码 1）。
3. **坐标格式 `[经度,纬度]`** —— GCJ-02 火星坐标系，与前端高德/Leaflet 完全一致。
   **不要传 WGS-84 原始坐标**，项目已完成偏移处理。
4. **不要自行 sleep 做限流** —— CLI 内置 2 req/s 令牌桶，会自动等待。

## 典型工作流

### 定位一个地方

```bash
tm search 灵隐 --limit 5 --json
```

返回按「精确 > 前缀 > 包含」排序的命中列表，每项含 `kind`（province/city/district/town/attraction）、
`name`、`adcode`、`center`、`parent`。用返回的 `adcode` 继续下钻：

```bash
tm region children 330106 --json          # 西湖区下的乡镇
tm region towns 330106 --json             # 同上，显式乡镇接口
tm region ancestors 33010650 --json       # 某乡镇的完整祖先链
```

### 查景点详情

```bash
tm attraction list --region 330106 --types 5A --json   # 先筛出目标
tm attraction show zj-hangzhou-westlake --json         # 再看完整档案
```

`attraction show` 返回的核心字段：

```
detail.summary                  一句话简介
detail.playDurationMinutes      建议游玩时长（分钟）
detail.sections[]               分节正文，节标题分布：
                                  历史背景/核心看点/游玩建议        （758 个）
                                  历史背景/核心看点/文化内涵/游玩建议（14 个）
                                  地理背景/核心看点/文化内涵/游玩建议（5 个）
                                  设计建造/核心看点/建筑特色/游玩建议（1 个，广州塔）
                                规则：「核心看点」与「游玩建议」全量必备且
                                「游玩建议」必为末节；首节按景点性质分化。
detail.images[]                 图片（含 alt 与来源）
detail.references[]             内容来源（official/wiki/gov/video/media + 核验日期）
```

**不要假设首节一定是「历史背景」** —— 现代建筑用「设计建造」，地理景观用「地理背景」。

### 规划路线

```bash
# 两点
tm route plan 120.1384,30.2455 120.1014,30.2431 --mode driving --json

# 多点，自动重排访问顺序
tm route itinerary 120.1384,30.2455 120.1014,30.2431 120.265,30.168 --optimize --json
```

- `--mode`：`driving`（默认）/ `bicycling` / `railway`
- `--optimize`：最近邻启发式重排。**重排基于球面直线距离，不消耗 API 配额**；
  实际段距离仍逐段调用后端计算。
- `railway` 建议加 `--city1 <城市adcode> --city2 <城市adcode>`，
  否则退化为经度四舍五入近似（返回 `hasCityFallback: true`）
- 返回含 `legs[]`（每段详情）、`totalDistance`、`totalDuration`
- `isMock: true` 表示当前无高德 key，结果为球面近似值

### 查省志

```bash
tm province show 330000 --json        # 浙江省省志全文
tm province branches 330000 --json    # 仅七大分支摘要
tm province list --json               # 34 省及收录状态
```

七大分支固定为：景点 / 美食 / 习俗 / 风景 / 高校 / 经济 / 人文。

## 筛选语义（最容易踩坑）

### types 是 OR，tags 是 AND —— 不对称

```bash
tm attraction list --types 5A,4A --json          # 5A 或 4A
tm attraction list --tags nature,history --json  # nature 且 history
```

### 全国视图默认抽样

不传 `--region`（或传 `100000`）且不带 `--types`/`--tags` 时，
**每省只返回等级最高的 4 个**（全省共 136 条），这是前端为避免 marker 密布的优化。

```bash
tm attraction list --json                 # 136 条（抽样）
tm attraction list --no-sample --json     # 778 条（完整）
tm attraction list --types 5A --json      # 259 条（加筛选自动完整）
```

检查返回的 `sampled` 布尔字段判断是否发生抽样，`sampleNote` 字段有说明文字。

### 区域按归属链匹配，包含所有子级

```bash
tm attraction list --region 330100 --json   # 杭州市全部（--region 330106 西湖区是其子级）
```

依据是 `regionPath` 归属链（省→市→区县→乡镇→村）的 `includes` 判断，**不是 adcode 前缀匹配**。

## adcode 层级

| 层级 | 位数 | 示例 |
|---|---|---|
| 省 | 2 | `330000` 浙江省 |
| 市 | 4 | `330100` 杭州市 |
| 区县 | 6 | `330106` 西湖区 |
| 乡镇 | 8 | `33010650` |
| 村 | 10 | — |

前导零有意义，`330000` 与 `330100` 完全不同。用 `tm search` 查名称比手写 adcode 安全。

## 数据规模参考

```
省级区划      34
市/区县文件   361
乡镇档案      41940   （覆盖到村级，乡镇档案含附近景点/方位/距离）
景点          778     （全部 hasDetail=true，全部有来源引用）
边界文件      3212
省志          34      （全部收录）
```

## 命令全集

```
info status | capabilities | stats
region root | provinces | children <adcode> | boundary <adcode> | towns <adcode>
      | profile <adcode> | ancestors <adcode> | villages <adcode> | neighbors
attraction list | show <id> | markers | types
search <关键词> | search warmup
route plan <起> <终> | distance <点1> <点2> | matrix <点...> | itinerary <点...>
province list | show <adcode> | branches <adcode>
geo list | water | terrain
session stats | clear | warmup
```

`tm info capabilities --json` 返回每条命令的完整说明、参数与选项，是最权威的参考。

## 排错

| 现象 | 原因与处理 |
|---|---|
| `isMock: true`，距离明显偏小 | 无 `.env` 或 `AMAP_WEB_KEY` 为空。创建 `.env` 填入 key 即切换 live |
| `{"error":"usage","message":"未知 adcode"}` | adcode 不存在或位数不对。用 `tm search <名称>` 查真实 adcode |
| `经度越界` / `纬度越界` | 坐标格式错。须为 `lng,lat`，且经度 ±180、纬度 ±90 内 |
| 搜索很慢（首次） | 首次调用需构建 42400 条索引（约 0.4 s）。用 `tm search warmup` 预热 |
| 路线命令等待较久 | 令牌桶限流生效中。10 次调用约需 5 秒，属正常保护 |
| `town` 类结果带 `·` 分隔的上级 | 格式为 `市名·区县名`，如 `杭州市·西湖区` |

## 注意事项

- `region children` 对**区县及以下**返回乡镇点位并标记 `pointOnly: true`（该层级无行政边界数据）。
  只有省/市层级才有真实子级行政区。
- `region ancestors` 返回的 `chain` **已包含中国根节点**（服务端 HTTP 接口不含根节点，
  CLI 为方便使用补上了）。
- `geo water` 默认只输出统计摘要；需要完整 GeoJSON（2.8 MB）请用 `--json` 或 `--full`。
- `session clear` 可释放搜索索引占用的内存（长驻进程场景）。
