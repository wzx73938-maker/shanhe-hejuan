# 项目目录地图

版本：v2026.11.11-clean.1。本轮目标是清晰交付和减少可再生文件，不重写业务代码、不改变数据路径。

| 目录或文件 | 用途 | 日常是否需要改 |
|---|---|---|
| `web/src/` | 网页组件、地图引擎、状态和样式 | 前端开发主要工作区 |
| `server/src/` | API、推荐算法、数据读取和CLI | 后端开发主要工作区 |
| `shared/src/types.ts` | 前后端共同使用的类型 | 改接口、数据结构前先协调 |
| `data/` | 本地景点、行政区、地图底层数据、图片及内容源 | 按条目维护，不能整目录清空 |
| `scripts/` | 原有验证、采集、构建、素材处理及历史批次 | 按需手动运行，先读脚本说明 |
| `tools/` | 整理版新增的启动和分享打包工具 | 通常不用改 |
| `docs/` | 使用、协作、整理和验证资料 | 规则或接口变化时同步更新 |
| `package.json` / `package-lock.json` | 三个workspace的命令、依赖与锁定版本 | 增减依赖时一起交回 |
| `.env.example` | 配置变量说明 | 可分享；实际密钥放各自`.env` |
| `node_modules/` | 本机安装的依赖 | 自动生成，分享时不带 |
| `web/dist` / `server/dist` / `shared/dist` | 构建产物 | 由构建生成，分享包不带 |

## 常改文件

| 想改什么 | 从哪里开始 |
|---|---|
| 页面结构、侧栏显示 | `web/src/App.tsx` |
| 下钻、缩放和地图交互 | `web/src/components/MapView.tsx` |
| 地图绘制 | `web/src/map/leafletEngine.ts`；高德相关在`amapEngine.ts` |
| 搜索、详情、行程 | `SearchBox.tsx`、`DetailPanel.tsx`、`TripPanel.tsx` |
| 发现与路线推荐界面 | `DiscoveryPanel.tsx`、`RouteRecommendPanel.tsx` |
| 收藏行程保存、分享状态 | `web/src/store/persist.ts`、`hashState.ts`与`App.tsx` |
| 全站样式 | `web/src/styles/global.css`，修改前先找到对应类名 |
| 前端API请求 | `web/src/api/client.ts` |
| 路线推荐算法 | `server/src/lib/recommend.ts` |
| 行政区、搜索、景点接口 | `server/src/routes/region.ts`、`server/src/routes/search.ts`、`server/src/routes/attraction.ts` |
| 数据读取与根目录 | `server/src/lib/dataStore.ts`、`paths.ts` |

## 这些运行数据必须保留

- `data/attractions/attractions.json`：景点主库。
- `data/regions/provinces.json`、`children/`、`boundaries/`、`towns/`、`villages.json`、`town-profiles.json`、`neighbors.json`：行政层级、边界、搜索与世界背景。数千个小JSON主要是实际运行输入。
- `data/geo/`：河流、湖泊、地形、海域。部分数据虽然允许缺省，删除会减少地图显示内容。
- `data/media/`：网页实际引用的图片；本次全部保留，未做有损压缩或抽稀。
- `data/attractions/curated/`、`sources.md`、`data/regions/province-images.json`：维护源与出处资料。不能仅因网页不直接读取就删掉。

历史任务快照、重复清单等放入独立归档；恢复须遵守归档清单中的原路径。`scripts/`和相关素材源保留原有相对位置，避免维护脚本找不到文件。

## 修改时的边界

不手工搬迁运行数据。后端读文件沿用现有根目录与数据仓库机制；新增图片、API请求沿用sharecode包装。不要把全站CSS、共享类型和主景点JSON同时分配给两个人大改。详情、行程、省级与乡镇侧栏的显示关系属于现有交互约定，需单独验收。
