# data/attractions/enrichment —— 景点强化素材与中间产物

本目录是 2026-11-12「景点信息与配图强化」的**唯一工作区**：所有采集缓存、补丁、备份、
报告、清单都在这里，不散落在 `data/` 或项目根目录。

运行时只读 `attractions.json` 与 `data/media/attractions/`；本目录内文件可删可重建，
但 `batches/` 与 `backup/` 建议保留——前者是内容来源，后者是回滚点。

```
enrichment/
├── cache/                   采集缓存（可删，重跑会重新请求）
│   ├── baike/{景点id}.json   百度百科名片原始响应（实用信息与词条链接的来源）
│   └── bing/{景点id}.json    必应图片检索候选（已打分，含来源页与标题）
├── batches/                 内容补丁（每轮一份，落库脚本的输入）
│   ├── patches.json          当前待落库/已落库的增量
│   └── applied/              历史批次归档（run1 全量、图片补采、定向修复）
├── backup/                  每次改主库前的全量备份（attractions-*.json）
├── input/                   人工输入与坐标解析结果
│   ├── new-attractions-input.json   新增景点的文案（人写）
│   ├── new-candidates.json          新增景点候选与百科名片探测结果
│   ├── new-geo.json                 百度检索原始解析
│   └── new-geo-resolved.json        坐标/行政区缓存（BD09→GCJ-02 后）
├── manifests/               对外可查的来源清单
│   └── image-enrichment-20261112.manifest.json   1629 条新增配图的出处、尺寸、字节
├── reports/                 体检与自检报告
│   ├── verify-report.json           全库结构自检（图片/段落/字段一致性）
│   ├── link-report.json             3200+ 外链逐条 HTTP 体检结果
│   ├── link-repair-summary.json     链接修复动作统计
│   ├── official-site-recovery.json  官网自动找回的复核记录（全部回退）
│   ├── flat-candidates.json         误采地图/示意图的识别名单
│   └── new-attractions-added.json   新增景点 id 与坐标
└── logs/                    运行日志
```

## 与脚本的对应关系

| 脚本 | 读 | 写 |
|---|---|---|
| `scripts/enrich-attraction-media.mjs` | `cache/`、`attractions.json` | `cache/`、`batches/patches.json`、`logs/`、`data/media/` |
| `scripts/apply-attraction-enrichment.mjs` | `batches/patches.json` | `attractions.json`、`backup/`、`manifests/` |
| `scripts/verify-attraction-enrichment.mjs` | `attractions.json` | `reports/verify-report.json` |
| `scripts/verify-links.mjs` | `attractions.json` | `reports/link-report.json` |
| `scripts/repair-links.mjs` | `reports/link-report.json` | `attractions.json`、`backup/`、`reports/` |
| `scripts/add-attractions.mjs` | `input/new-attractions-input.json` | `attractions.json`、`input/`、`backup/` |
| `scripts/find-official-sites.mjs` | `attractions.json` | `reports/official-site-recovery.json` |

## 注意

- `cache/` 与 `logs/` 属于可再生内容，打包分享时会被 `tools/package.mjs` 的 `cache` 规则跳过。
- `backup/` 里保留了三份关键快照：本轮开工前（778 条原样）、去图前、加景点前。
- 图片本体不在本目录，仍在 `data/media/attractions/{id}/`，因为那是网页运行路径。
