# 中国全图就地 3D 板块 · 设计与实现（v2，2026-11-12）

> **架构变更**：v1「全屏独立舞台 + 卡片轨道」已废弃删除。v2 按需求改为：
> **整个中国在同一 3D 场景中**，点击省份/进入城市 → 该区域**就地抬升**，其余省份保持平面并变暗；
> 景点用二维同款分类色图钉（无卡片）；点击图钉 → **直接复用二维详情面板**；省份信息复用二维省份面板。
> 实现：`web/src/three/chinaBlock.ts`、`web/src/components/China3DView.tsx`、`web/src/styles/province-3d.css`。

## 0. 数据源（真实 DEM，非自造 SVG）

| 数据 | 来源 | 说明 |
|---|---|---|
| 高程 | **AWS Terrain Tiles / Terrarium**（Mapzen 处理，SRTM / GMTED 派生，AWS Open Data，无 Key） | `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`，解码 `h = R*256 + G + B/256 - 32768`（米） |
| 预生成 | `scripts/build-dem.mjs` | z=7 瓦片 → 35 个省级 96×96 高度网格（1.3MB），落盘 `data/geo/dem/{adcode}.json`；实测西藏 76~6299m、四川 176~5540m、浙江 -110~1285m |
| 接口 | `GET /api/geo/dem/:adcode` | 服务端缓存；市/区县由前端 `cropDem()` 按 bbox 从省 DEM 双线性重采样 |
| 省界 | `GET /api/geo/china-boundaries` | 34 省边界抽稀 1/3 点，服务端缓存 |
| 省/市/县界 | `GET /api/regions/:adcode/boundary` | 选中区域用完整精度 |
| 河湖 | `GET /api/geo/water` | 321 河流 + 269 湖泊，按选中区域 PIP 裁剪 |
| 景点/省份信息 | **二维地图同源接口** | `/api/attractions?regionAdcode=`、`/api/attractions/:id`、`/api/regions/:adcode/info` |

**参考案例**：AWS Builder Center 的 DisasterLens（React + Leaflet + Three.js + AWS Terrain Tiles 高程网格），与本项目技术栈一致。

## 1. 交互状态机

```
2D 全国 ──「🏔 立体地图」──> 3D 全国（34 省平面板块 + 省名标签）
  │ 点击省份平面（Raycaster）/地区选择器/深链
  ▼
3D 省份选中：目标省精确边界三角化+自适应细分 → 真实 DEM 抬升（0.95s）
  其他省降透明到 0.34、省名淡化；相机平滑聚焦（保持周边在场，可滚轮拉远看全中国）
  │ 点景点图钉 → dispatch SELECT_ATTRACTION → 二维 DetailPanel（右侧）
  │ 滚轮/地区选择器进市 → 市界抬升（省 DEM 裁剪）+ 该市景点图钉
  ▼
3D 城市/区县选中（同机制，层级无关）
  │ ESC / 「返回二维」 → 恢复 Leaflet 二维地图
  ▼
2D 地图（regionChain 保持不变）
```

**LOD**：经典景点（前 12）常显图钉；相机距离 <3.4 显示全部；标签在 <2.7 或前 6 个经典显示，避免堆叠。

## 2. 视觉与动画参数

| 项 | 参数 |
|---|---|
| 投影 | Web Mercator → 场景坐标，全国中心原点，`x=(lng+180)/360-0.789)*10` |
| 平面省 | `#283A58` / 描边 `#7C8AB5`@0.72，选中后透明度 0.34 |
| 地形分层 | 低地 `#3E5C46` → 丘陵 `#6E7843` → 山地 `#8C6A44` → 高山 `#B9A98C` → 雪线 `#E2DCCB`，带间线性插值 + 坡度露岩 |
| 高度 | `真实 DEM 归一化 × 0.88 + 程序化细节 0.12`，按区域实际场景尺度自适应（0.22~0.55） |
| 光照 | 西北 315°/38° `#FFEDD6` 1.3 + 半球 0.5 + 环境 0.28 + ACES + 自阴影（PCFSoft 2048） |
| 省界/河流/湖泊 | `#F5B942` 描边渐显 / `#5BC8E8` 贴地细管 / `#1B3A5C` 贴地多边形 |
| 岩层侧壁 | 垂直渐变 + `sin(t*30)` 层理 + 顶缘亮切面，非纯色挤出 |
| 景点图钉 | 二维 `TYPE_META` 分类色光柱 + 名称标签（全国尺度 0.052×0.016），hover/选中放大发光 |
| 动画 | 抬升 950ms `easeOutExpo`；相机聚焦/拉远平滑插值；`prefers-reduced-motion` 直出终态；静态期停 RAF |
| 多方位 | OrbitControls：拖拽旋转、滚轮缩放（0.35~9）、平移；`minPolarAngle .34 / max 1.36` |

## 3. 数据结构

```ts
interface DemGrid { n:number; min:number; max:number; height:number[]; bbox:[number,number,number,number]; source?:string }
interface SpotMark { id:string; name:string; location:[number,number]; type:string; color:string; classic:boolean }
interface ActiveRegion {
  adcode:string; name:string; center:[number,number]; boundary:unknown;
  dem?:DemGrid; spots:SpotMark[]; rivers:RiverLine[]; lakes:LakePoly[];
}
```

**数据契约（重要）**：3D 视图**不自己渲染景点详情**。点击图钉只做 `api.getAttraction(id) → dispatch SELECT_ATTRACTION`，由二维 `DetailPanel` 渲染；省份信息同理 `SET_PROVINCE → ProvinceInfoPanel`。因此**其他 Agent 丰富景点内容（新增字段/图片/来源）后，只要二维接口与面板更新，3D 侧自动同步，无需改动**。

## 4. 组件拆分

| 文件 | 职责 |
|---|---|
| `three/chinaBlock.ts` | 34 省平面、选中区域抬升（三角化/细分/DEM/侧壁/河湖/图钉）、OrbitControls、Raycaster、LOD、`screenOf/spotScreenOf/stats` |
| `components/China3DView.tsx` | 数据编排、区域监听、DEM 裁剪、二维面板 dispatch、提示/归因 |
| `App.tsx` | 顶部开关、3D 模式隐藏筛选/搜索/推荐/发现面板，保留地区选择器与右侧面板，`china-3d-on` 层级类 |
| `server/src/app.ts` | 全国边界 / DEM 接口（含缓存与 adcode 校验） |
| `styles/province-3d.css` | 3D 层、提示条、层级覆盖 |
| `scripts/build-dem.mjs` | DEM 预生成（可重复运行，已存在则跳过） |

## 5. 技术选型与降级

- **Three.js（采纳）**：真 3D BufferGeometry + 实时法线光照；与 Leaflet 解耦；懒加载不拖首屏。
- Mapbox GL terrain / deck.gl TerrainLayer 未采用：需 Key 或在线 DEM 瓦片，本项目离线优先。
- **降级**：WebGL 不可用 → 显示错误信息并保留二维地图（3D 层隐藏）；DEM 缺失 → 程序化高度场；移动端网格上限 5000 三角形、关闭阴影。
- **层级**：`china-3d-layer` z-index 620（高于 Leaflet panes 400/500），右侧面板 900，地区选择器 880，Leaflet 控件隐藏。

## 6. 关键代码骨架

```ts
// 中国全图：34 省平面 + 选中区域抬升
const ctrl = createChinaBlock({ canvas, provinces, onProvinceClick: a => navigateToRegion(a), onSpotClick: openSpot });
ctrl.setActive({ adcode, boundary, dem: provinceDem ? cropDem(...) : undefined, spots, rivers, lakes });

// 点击图钉 → 复用二维详情（其他 Agent 的数据自动生效）
const detail = await api.getAttraction(id);
dispatch({ type: 'SELECT_ATTRACTION', attraction: detail });

// 真实 DEM 采样（双线性，88% 真实 + 12% 程序化细节）
const h = (a*(1-tx)+b*tx)*(1-ty) + (c*(1-tx)+d*tx)*ty;
```

## 7. 验收清单（逐条对应需求）

| # | 需求 | 状态 |
|---|---|---|
| 1 | 整个中国地图中呈现，不是分离模块 | ✅ 34 省同场，选中省就地抬升 |
| 2 | 单击省份地块抬升、其余平面变暗 | ✅ 0.95s 隆起 + 其他省 0.34 透明 |
| 3 | 景点像二维一样标记（不是卡片） | ✅ 分类色光柱 + 名称标签，零卡片 |
| 4 | 点击景点侧边展示详细具体信息 | ✅ 复用二维 DetailPanel（三节/图片/来源/链接） |
| 5 | 省份信息也要有 | ✅ 复用二维 ProvinceInfoPanel |
| 6 | 深入城市同样效果 | ✅ 市界抬升 + 省 DEM 裁剪 + 该市景点（实测杭州市 15 景点） |
| 7 | 别的 Agent 丰富数据可直接调取 | ✅ 完全复用二维接口与面板，无自有详情渲染 |
| 8 | 建模精细真实，参考外部案例 | ✅ AWS Terrain Tiles SRTM DEM + DisasterLens 案例；精确边界三角化+自适应细分+自阴影 |
| 9 | 鼠标多方位查看 | ✅ OrbitControls 拖拽旋转/滚轮缩放/平移（实测画面变化） |
| 10 | 景点类型与筛选合并、一个面板 | ✅ 图例并入筛选 chip 分类色点，独立 Legend 删除 |
| 11 | 滚轮缩小退出别太快 | ✅ 退出阈值 420（进入 240）+ 1.4s 迟滞 + 260ms 预拉远过渡 + 1.2s 冷却 |
| 12 | 无 DEM 时降级 / reduced-motion / 移动端 | ✅ 程序化高度场 / 直出终态 / 低网格 |
| 13 | 质量门禁 | ✅ typecheck 0、build 0、e2e 18/18 + 23/23、浏览器零运行时错误 |

**已知限制**：z=7 DEM（~1.2km/像素）为展示级精度，非测绘成果；3D 模式下滚轮控制相机距离，切行政层级用地区选择器/深链/面包屑；真机 WebGL 帧率未测。

_实现日期：2026-11-12 · 未提交 GitHub（用户要求）_
