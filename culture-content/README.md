# culture-content · 文化内容生产工作区

这个目录是**内容源**，不是运行数据。网页真正读的是 `data/culture/{topics,routes}.json`。
两者之间用 `merge_batches.py` 单向生成 —— 所以**改内容请改这里，不要改 `data/culture/`**。

## 目录

| 文件 | 是什么 | 能不能删 |
|---|---|---|
| `景点索引.json` | 从 813 个景点抽出的索引（id/name/type/tags/province/regionAdcode/location/hmt）。写路线时 `spotName` 必须与这里的 `name` 逐字一致 | 不要删，合并脚本依赖它 |
| `文化主题总目.json` | 140 条主题总目（10 大类 × 14 条），`detailStatus` 由合并脚本回写 | 不要删 |
| `batch1.json` | 宗教与思想 12 + 地域文化圈 13 = 25 条 | 内容源，不要删 |
| `batch2.json` | 民族与族群 14 + 迁徙与融合 13 = 27 条 | 同上 |
| `batch3.json` | 交通与经济网络 12 + 艺术与技艺 14 = 26 条 | 同上 |
| `batch4.json` | 思想教育与近现代转型 14 + 生活民俗 14 = 28 条 | 同上 |
| `batch5.json` | 国家与共同体 14 + 山海与生态文化 14 = 28 条 | 同上 |
| `精做样本.json` | 7 条早期高质量样板（含 4 条已核来源），合并时**优先保留**，同名新条目会被跳过 | 不要删，除非确认要替换 |
| `build_dataset.py` | 从总目 + 精做样本生成 `文化主题总目.json` / `精做样本.md`（一般不用重跑） | 可删 |
| `merge_batches.py` | **唯一权威入口**：batch1-5 + 精做样本 → `data/culture/routes.json` + 同步 `topics.json` | 不要删 |

## 改内容的标准流程

```bash
# 1) 改 batchN.json（追加或修改一条路线，name 与总目逐字一致）
# 2) 重建
python culture-content/merge_batches.py
# 3) 看输出：应有「合并路线 140 条 / 节点 672 / 已匹配 100% / 未匹配 0」
# 4) 重启 server（模块级缓存，不重启读旧数据）
# 5) 验收
node scripts/verify-culture.mjs
```

## 一条路线的字段要求

见 `docs/CULTURE_MAP.md` 第 3 节。要点：

- `timeline` 5–6 项，**严格单调递增**，`event` 是具体事件（40–70 字）；
- `nodes` 4–6 站，`seq` 即文化发展顺序，`spotName` 从 `景点索引.json` 逐字复制；
- `change` 200–320 字，具体到人事/年代/形制/制度/技艺/节俗；
- `spotId`、`lnglat` **留 null**，合并脚本自动补；
- 不确定的年份写「约 / 相传 / 通说」，**不要编造**；没核实的来源留空 `sourceUrls: []`、`confidence: "medium"`。

## 当前状态与待办

- 140 条 / 672 节点 / 100% 匹配 / 0 待补。
- **全部路线来源未核实**（`sourceUrls` 为空）—— 这是最大待办，见 `docs/CULTURE_MAP.md` 第 9 节。

## 民间故事工作流（2026-11-14 新增）

| 文件 | 说明 |
|---|---|
| `folklore-batch1..5.json` | 5 路原始素材，每路 28 条；**不要手改**，要改就改对应 batch |
| `verified-anchors.json` | 3 条已联网核实的史实锚点（妈祖 / 客家 / 大运河），含来源 URL、caveats、legendLayer |
| `merge_folklore.py` | 唯一合并入口，幂等；输出 `data/culture/folklore.json` 并把锚点复制到运行数据目录 |

改故事后执行 `python culture-content/merge_folklore.py`。服务端按 mtime 自动重读，**不用重启**。

判空只看 `text === null`；留空条的理由统一在 `note`（合并层把 batch4 的 `note`、batch5 的 `caveat` 归一）。留白口径：制度沿革 / 边界主权 / 民族归属 / 港澳台同源 / 海疆与近代海防 / 国家间关系 / 当代认同且无可确信民间风物叙事 → 留白并写明理由。详见 `docs/CULTURE_MAP.md` 第 12 节。
