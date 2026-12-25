# 山河合卷 · 中华旅游地图（华灿杯参赛完整版）

> **版本标识：`2026.11.15-checkin-journal.1`（山河合卷完整版）**
> 本仓库为「华灿杯—旅游地图」系列中**最新、功能最齐全的完整版本**，整合了五级行政下钻、中国全图就地 3D 真实 DEM 立体地形、813+ 景点图文与配图库、文化地图专题、独立地标打卡、图文游记相册、分享卡片与 JSON 含图片备份等完整功能。

> **Shanhe Hejuan (Chinese Cultural & Travel Atlas)** — A full-stack offline-ready interactive China travel & culture map built with React, Three.js, Leaflet, TypeScript, and Express. Features 5-level administrative drill-down, real SRTM DEM 3D terrain relief, 813+ curated attractions with 2,400+ local images, cultural folklore datasets, landmark check-ins, photo journals, share cards, and a full CLI.

---

## 核心功能一览

- **五级行政下钻与自由缩放**：支持全国 → 省 → 市 → 区县 → 乡镇（Voronoi 示意分区）切换；内置「切换地区」全局搜索与上级归属消歧，移动端底部抽屉面板全面适配（320 / 375 / 390 / 768 / 桌面端）。
- **中国全图就地 3D 立体地形**：点击「🏔 立体地图」即可在 34 省同场视角下选中省市，基于 **真实 DEM（AWS Terrain Tiles / SRTM 派生 96×96 网格）** 就地抬升渲染；自动匹配垂直倍率（×4 / ×6 / ×8），支持「看全地区」「景点近景」与二维详情面板无缝联动。
- **景点与文化内容库**：
  - 全库 **813 个景点、2,473 张本地配图**（存于 `data/media/`，支持完全离线浏览）。
  - 深度整合文化主题总目、民俗批次（`folklore-batch*.json`）与融合专题（`fusion-batch*.json`），见 [`culture-content/`](culture-content/)。
- **独立地标打卡 & 图文游记**：
  - 无需预先规划路线，在任意景点详情中即可发起打卡（支持浏览器单次定位附近核验或选择历史日期手动补记）。
  - 支持填写游记标题（≤80 字）、正文（≤2000 字）与最多 **6 张压缩风景照片**（本地重绘压缩并剔除 EXIF/GPS 元数据，存储于 IndexedDB）。
  - 支持生成完整**图文分享卡片**（预览 / PNG 下载 / 文案复制）及 **含图片的 v2 JSON 备份与恢复**。
- **行程路线与 CLI 工具**：
  - **无高德 Key 也能全功能运行**：自动进入 `MOCK` 模式（路线、距离与耗时为示意近似值）。
  - 配置自己的高德 Key 后可切换真实路线/检索服务。
  - 内置命令行工具 `tm`（`npm run cli`），方便脚本化或 Agent 查询景点、省市与路线。

> **隐私与存储说明**：个人打卡记录与照片仅保存在使用者自己的浏览器本地（`localStorage` + `IndexedDB`），不包含云相册或公开社区，也不会上传原始经纬度。换设备或清理浏览器数据前，请通过「我的打卡」导出 JSON 备份。

---

## 快速开始

### 环境要求

- [Node.js](https://nodejs.org/) **22 LTS 或 24**（最低要求 **20.9**，受 `sharp` 依赖约束）
- 现代浏览器（Chrome / Edge / Safari / Firefox）

### 方式一：命令行安装与运行（Windows / macOS / Linux）

```bash
git clone https://github.com/WZX73938-maker/shanhe-hejuan.git
cd shanhe-hejuan

# 1. 安装依赖
npm ci

# 2. 依次构建 shared、server、web
npm run build

# 3. 启动生产服务（或使用 npm run dev 进入开发模式）
npm start
```

开发模式（前后端热重载）：

```bash
npm run dev
```

启动后访问浏览器终端输出的地址（默认开发模式 `http://localhost:5173/`，后端 API 默认 `http://127.0.0.1:5178/`）。

### 方式二：Windows 一键启动

在项目根目录双击 **`start.bat`**。首次缺少依赖时会自动联网执行 `npm ci`，随后拉起前后端服务并自动打开浏览器；运行期间请保留命令行窗口，按 `Ctrl+C` 停止。

### 可选：配置真实高德服务

项目默认以 **MOCK 离线演示模式** 运行。如需启用真实高德地图 JS API 与路线规划：

1. 将 `.env.example` 复制为 `.env`。
2. 填入你自己在 [高德开放平台](https://console.amap.com/dev/key/app) 申请的 `AMAP_WEB_KEY`、`AMAP_JS_KEY` 与 `AMAP_JS_SECURITY_CODE`。
3. **切勿将 `.env` 文件提交到公开仓库或发给他人**（已加入 `.gitignore`）。

---

## 常用脚本与测试

```bash
npm run build       # 依次构建 shared → server → web
npm run typecheck   # 运行 server 与 web 的 TypeScript 类型检查
npm test            # 运行后端与核心逻辑测试（vitest）
npm run test:cli    # 运行 CLI 专项测试（注：部分 e2e 用例需后端先监听 5178 端口）
npm run cli -- --help  # 查看命令行工具用法
```

> **提示**：2026-12-25 验证时，`npm run build`（含 `shared`、`server`、`web` 完整 TS 编译与 Vite 打包）**0 错误通过**；Vitest 单元与集成测试 **251/255 通过**（其余 4 项为 `cli-e2e.test.ts` 中需先启动本地服务监听 `127.0.0.1:5178` 的联调用例）。

---

## 目录结构

```text
shanhe-hejuan/
├── web/                  # 前端应用（React 18 + Vite 6 + Leaflet + Three.js）
├── server/               # 后端服务与 CLI（Express + TypeScript + Vitest）
├── shared/               # 前后端共享类型定义（travel-map-shared）
├── data/                 # 本地全离线数据（813 景点、2473 配图、34 省 DEM、行政边界）
│   ├── attractions/      # 景点数据与配图来源清单
│   ├── geo/              # 边界、河流与 DEM 地形数据
│   ├── media/            # 本地景点图片资源
│   ├── regions/          # 全国五级行政区划与乡镇画像
│   └── culture/          # 文化主题运行数据
├── culture-content/      # 文化/民俗/融合专题原始批次与合并脚本
├── scripts/              # 数据构建、DEM 生成与离线校验脚本
├── tools/                # 跨平台启动脚本（start.mjs 等）
├── assets/               # 应用图标（SVG / PNG / ICO）
├── docs/                 # 设计文档、3D 验收、QA 报告与历史交接归档
├── HANDOFF.md            # 完整功能交接说明与验收清单
├── start.bat             # Windows 一键启动器
└── 打包分享.bat           # 离线打包脚本
```

---

## 延伸文档

- [完整交接说明 `HANDOFF.md`](HANDOFF.md)
- [3D 立体地图设计与验收 `docs/PROVINCE_3D_DESIGN.md`](docs/PROVINCE_3D_DESIGN.md)
- [文化地图与内容说明 `docs/CULTURE_MAP.md`](docs/CULTURE_MAP.md)
- [离线交付说明 `docs/OFFLINE_DELIVERY_2026.11.15.md`](docs/OFFLINE_DELIVERY_2026.11.15.md)
- [已知问题与边界 `docs/KNOWN_ISSUES.md`](docs/KNOWN_ISSUES.md)
- [景点配图来源清单 `data/attractions/official-images-20261112.manifest.json`](data/attractions/official-images-20261112.manifest.json)

---

## 数据声明与许可

- 本项目包含的景点图片来源于政府、文旅部门、景区官网与港澳机构及明确注明的媒体供图，**仅用于学术研究、竞赛展示与非商业学习，不代表取得商业授权**；具体来源记录见 `data/attractions/official-images-20261112.manifest.json`。
- 本仓库不包含任何个人签署文件（如版权协议 PDF、报名表等）或便携版 `node.exe`。
- 作者：**WZX73938-maker**（<wzx73938@gmail.com>）
- 代码许可证：[MIT License](LICENSE)
