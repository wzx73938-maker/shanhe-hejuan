# 路线推荐设计 —— 调研结论与实现推导

> 2026-10-04。记录 GitHub / 学术界的方案调研结论，以及本项目的实现取舍。
> 目的是让后续维护者知道"为什么这么做"，避免重新调研一遍。

---

## 一、问题定义

给定：兴趣偏好、可用天数、每天可用小时数、交通方式、地理范围。
输出：分日的景点序列，��「去哪些」和「怎么走」都合理。

这是两个耦合但不同的子问题：
- **选点**：在时间预算内挑出高价值景点子集
- **排序**：把选中的景点排成地理上合理的访问顺序

## 二、GitHub 方案调研

我实际抓取了以下开源项目的 README 与算法说明：

| 项目 | 算法 | 可借鉴点 |
|---|---|---|
| [Route-Optimization-with-Dynamic-Programming](https://github.com/FrancescoPisacane/Route-Optimization-with-Dynamic-Programming) | Held-Karp（DP，O(n²2ⁿ)） | 提到「>15~20 个点性能指数级下降」，说明**规模上限**是关键约束 |
| [intelligent-tour-planner](https://guthub.com/whispergogogo/intelligent-tour-planner) | **Knapsack（DP）+ 最近邻 TSP** | ⭐ 共识做法：先按时间预算选点，再排顺序 |
| [itinerary_algorithm](https://github.com/guiTavares13/itinerary_algorithm) | K-Means 聚类 + TSP | 按地理聚类分天，与我们的「邻近装填」思路一致 |
| [Iternary-creator](https://github.com/OscarPastry/Iternary-creator-repo) | TSP + 兴趣匹配 | `prioritize_activities(data, interests)` 把兴趣作为排序输入 |
| [tsp-navigator](https://github.com/AkNegi924/tsp-navigator) | NetworkX TSP + 偏好输入 | 用成熟图库而非手写 |

**共识结论**：Knapsack + TSP 两段式。我完全采纳这个框架。

## 三、学术方案

### NarrativeGuide（arXiv:2502.14456）

用知识图谱 + **遗传算法（GA）** 做行程优化，目标函数是
`叙事连贯性 + 景点质量 + 旅行时间的加权和`。

它报告的核心发现很有价值：
> GA-enabled optimization 大幅降低旅行时间（柏林案例中比纯 LLM 方案快达 27 倍），
> 且选中的景点质量分更高。

**但我们不采用 GA**，理由有二：
1. GA 优化的是「叙事连贯性」——那是个难以手工编码的指标。我们没有叙事生成需求，
   只需优化距离与时间，GA 是杀鸡用牛刀。
2. **确定性**。同样输入必须得到同样输出，推荐结果要可复现、可解释、可写进测试。
   GA 是随机搜索，天然不满足。

### CN112749339A 专利（旅游知识图谱路线推荐）

方法一：直接调高德 API 做多点路线规划。
方法二：改进粒子群 / Pointer Network。

**注意方法一才是最务实的**——这也印证了「不该自己重造路径规划引擎」。

## 四、本项目的实现

### 4.1 为什么选 2-opt 而不是 GA 或 Held-Karp

| 方案 | 复杂度 | 确定性 | 规模 | 决策 |
|---|---|---|---|---|
| Held-Karp | O(n²2ⁿ) | ✅ | ≤15~20 点 | 规模稍大就爆 |
| 遗传算法 | O(迭代 × n²) | ❌ | 任意 | 不可复现、难测试 |
| **2-opt** | O(n²) 每轮 | ✅ | 任意 | ✅ **选中** |

2-opt 的思路极简：反复尝试「反转路线中的一段」，若总距离变短就采纳。
对 5~15 个点规模，它与 Held-Karp 的最优解差距通常在几个百分点内，
但实现只有 20 行、结果确定、可单测。

实测：15 个点的推荐在 **3ms 内**完成（`server/src/lib/recommend.ts`）。

### 4.2 三阶段流水线

```
候选池构造 buildCandidates()
  ↓  按主题过滤 + 收益打分（类型权重 × 匹配度）
按收益截断（poolLimit，默认 12）
  ↓  控制 2-opt 的 O(n²)
选点：贪心背包
  ↓  按「单位时间收益」密度装填，预算 = hoursPerDay × days
排序：最近邻构造 + 2-opt 改进
  ↓
分日装填 splitIntoDays()
  ↓  地理邻近贪心装填，超出 maxDays 时合并最短的一天
```

### 4.3 关键取舍：收益与距离分离

- **收益（value）用于选点** —— `类型基础分 × 兴趣匹配度`
- **距离（haversine）用于排序** —— 2-opt 只优化距离

**为什么不混用**：如果直接按「离区域中心的远近」排序来选点，
热门景点会被冷门挤掉。收益必须独立于地理。

匹配度公式（`matchScore`）：
```
命中率 × 0.75 + min(命中数/2, 1) × 0.25
```
- 前项保证「命中要求的比例」是主因
- 后项让「命中更多主题标签」的景点明显优先
- 权重 0.75/0.25 是经验值，偏向比例而非数量

### 4.4 踩过的坑：days 参数曾经完全失效

**症状**：请求 1 天排出 2 天，请求 3 天排出 6 天。

**根因链**（两层）：
1. 选点阶段的 `estPerDay` 被写死为 4，`days` 参数压根没参与计算
2. 修好第 1 点后仍不准：选点预算只估了**游览**时长，
   而分日装填还要算**交通耗时 + 10% 余量** → 选得下、装不下 → 天数溢出

**最终解法**：`splitIntoDays` 接受 `maxDays` 硬约束，
超出时把**最短的一天并入相邻日**（而非「增大容量硬塞」——
那只会让某天严重超负荷而失去意义）。

回归测试见 `server/src/lib/recommend.test.ts` 的
「days 参数真正生效——这是回归测试」。

### 4.5 另一个 bug：响应结构被请求参数覆盖

```ts
// ❌ 错误：res.json({ ...result, days })
// result.days 是「分日行程数组」，顶层再放 days（天数）会覆盖成数字
// 后果：前端拿不到任何行程，只有 summary
res.json({ ...result, region, hours, days, mode });

// ✅ 正确：请求参数单独放 params
res.json({ ...result, region, params: { hours, days, mode, themes, region } });
```

这个 bug 只靠读代码发现不了，是**实际 curl 打接口**才暴露的。
教训：拼对象时要警惕 key 覆盖，尤其当展开的对象与附加字段同名时。

## 五、数据前提

推荐质量完全依赖数据，实测当前状况：

```
778 个景点
playDurationMinutes 覆盖  777 / 778   （中位 150 分钟）
标签组合               40+ 种，前 3 名：nature(186) / ancient+history+tangible(56) / ancient+humanity(54)
```

**时长数据是排程的必需输入**（没有它只能按类型粗估）。
当前覆盖 99.9%，是幸运；若后续新增景点，务必同时补 `playDurationMinutes`。

同一城市的景点密度决定推荐是否有意义：
```
310100 上海 27 个   110100 北京 26 个   120100 天津 18 个
330100 杭州 15 个   510100 成都 11 个   610100 西安 11 个
```
**密度最低的城市只有 6~7 个景点**，此时推荐 2 天会显得勉强。
这是数据规模的客观限制，不是算法问题——扩充景点库能直接改善。

## 六、后续可做

1. **主题路线模板**：如「西湖一日游」「黄山两日游」，用预置序列替代纯算法输出，
   体验上比算法更「像那么回事」
2. **偏好强度**：当前主题是等权二元，可扩展为滑块式权重
3. **多目标优化**：把「拥挤度」「门票价格」加入目标（需先有这些数据）
4. **真实路网距离**：当前用球面直线距离估算交通时间，
   配置高德 key 后可改为真实路网（`amapClient.ts` 已有能力）
5. **用户反馈闭环**：借鉴 NarrativeGuide，用用户调整行为反哺权重

## 附：涉及文件

| 文件 | 职责 |
|---|---|
| `server/src/lib/recommend.ts` | 算法核心（选点 + 排序 + 分日） |
| `server/src/routes/recommend.ts` | HTTP 端点 + 参数校验 + 限流 |
| `server/src/lib/recommend.test.ts` | 36 项测试，含 days 回归测试 |
| `shared/src/types.ts` | `RouteRecommendation` 等类型 |
| `web/src/components/RouteRecommendPanel.tsx` | 推荐面板 UI |
| `web/src/store/useStore.ts` | `MAP_FOCUS` action（点击某站定位） |
