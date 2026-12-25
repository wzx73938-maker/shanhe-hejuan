# scripts 维护工具说明

整理版保留原`scripts/`目录全部 **72 个文件**及其相对路径，包括70个`.mjs`脚本和2个配套文件；另保留`data/`中的批次源、素材模板。本说明是索引，不会自动执行任何采集、补文案或改库任务。

## 日常验证

| 命令或脚本 | 用途与前提 |
|---|---|
| `npm run typecheck` | 前后端类型检查；首次安装后先构建shared |
| `npm run build` | 构建三个workspace |
| `npm test` | 后端与CLI测试；部分CLI E2E要求5178已有服务 |
| `node scripts/e2e-check.mjs` | 地图下钻、筛选、测距等浏览器验收 |
| `node scripts/e2e-new-features.mjs` | 收藏行程、分享状态、附近景点等浏览器验收 |
| `attack-sim.mjs`、`fuzz-search.mjs`、`stress-sim.mjs` | 本地安全/负载检查，先读目标地址及请求量，只对自己的测试服务运行 |
| `promo-shots.mjs` | 生成宣传截图，会写入`docs/screenshots/` |

两套浏览器脚本需要先`npm run dev`，并有脚本可识别的Chrome/Edge。基础脚本原截图路径是/tmp，Windows复跑时需适配；本轮验证采用工作副本适配，原脚本未改。测试失败要记录实际原因；不能把旧文档里的通过数当作本轮结果。

## 按需数据维护

- `build-attraction-data.mjs`、`build-brief-material.mjs`：读取指定素材JSON并写入主景点库。
- `merge-curated.mjs`、`polish-attractions.mjs`：把内容源合并/处理到主库；会写数据，先备份。
- `build-province-info.mjs`：读取`scripts/data/province-detail-*.mjs`和`data/regions/province-images.json`，生成省级内容代码。
- `download-media.mjs`、`fetch-wikimedia-images.mjs`、`fetch-province-images.mjs`、`register-ai-images.mjs`：处理图片与登记信息；运行前读参数、来源说明和输出路径。
- `compress-media.mjs`：图片有损处理，可能移动原图，不能作为普通清理命令运行。
- `dedupe-references.mjs`、`fix-links.mjs`：修改引用或链接，先备份并抽查结果。

## 景点信息与配图强化（2026-11-12）

| 命令 | 用途 |
|---|---|
| `node scripts/enrich-attraction-media.mjs --mode=all --target=3` | 采集实用信息（百度百科名片）与实景图（必应检索→校验→归一化），可续跑；`--ids=` / `--query=` 定向补采，`--repair=blocked` 剔除水印源 |
| `node scripts/apply-attraction-enrichment.mjs [--dry]` | 把 `enrichment/batches/patches.json` 增量落进主库：只追加、幂等、写前备份、原子替换 |
| `node scripts/add-attractions.mjs [--dry]` | 把 `enrichment/input/new-attractions-input.json` 里人工撰写的景点并入主库，自动解析坐标与行政区 |
| `node scripts/verify-links.mjs [--kind=official,wiki]` | 外链逐条体检（官网/百科/参考来源），输出 `enrichment/reports/link-report.json` |
| `node scripts/repair-links.mjs [--dry]` | 按体检结果删除失效官网与来源、修复/升级百科词条 |
| `node scripts/find-official-sites.mjs` | 检索并验证景点官网（自动结果需人工复核，本轮全部回退） |
| `node scripts/verify-attraction-enrichment.mjs` | 全库自检：图片是否存在/过小/重复、来源是否缺失、段落是否齐全，输出 `enrichment/reports/verify-report.json` |

这些脚本只读写 `data/attractions/`（含 `enrichment/` 工作区）与 `data/media/attractions/`，不碰 `web/`、`server/`、`shared/`。
中间产物统一放在 `data/attractions/enrichment/`，目录说明见该目录 README。
运行前建议先 `--dry` 看写入量；两个采集脚本会联网，注意频次。

## 历史采集、生成与补全批次

`fetch-geo/city/district/more-provinces`、`build-towns*`、`build-villages`、`build-town-profiles`、`build-water`、`build-terrain`、`refetch-smooth-boundaries`、`simplify-neighbors`用于采集或生成地图数据。

`seed-*`、`add-missing-provinces`、`brief-materials-batch`、`modern/niche/zj-brief-batch`、`enrich-*`、`deepen-*`、`upgrade-*`及`scripts/data/`批次源记录了原数据建设过程。它们可能覆盖或合并已有内容；**不会随start.bat、npm run dev或npm run build自动执行**。

保留原路径是因为脚本使用`import.meta.url`定位项目、通过`./data/xxx.mjs`导入批次，以及读写固定的`data/`相对位置。只移动脚本、不同步依赖会破坏维护能力。需要重新采集时，先检查参数、目标、联网要求和改写范围，再在副本上执行。

整理版启动与分享工具在根目录`tools/`；它们负责启动和打包，不负责更新景点内容。
