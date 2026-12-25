# data/ —— 本地数据目录

本目录保存**本地化**的行政区划与景点数据。设计原则：**尽量不依赖高德实时搜索**
（搜索类 API 配额极低：个人 100 次/日），数据预先采集入库，前端/后端只做读取。

## 目录结构
```
data/
├── regions/
│   ├── provinces.json           全国 35 省级（含港澳台）Region[]
│   ├── children/{adcode}.json   某区划的子级列表 Region[]
│   ├── boundaries/{adcode}.json 某区划边界 {type, coordinates}
│   └── villages.json            浙江试点村 Village[]（中心点 + 示意半径）
├── attractions/
│   ├── attractions.json         景点数据 Attraction[]（含详实讲解与真实素材）
│   └── sources.md               全部素材来源追溯清单
└── media/                       本地化图片素材（按景点子目录存放）
```

## 行政区边界数据来源
| 级别 | 来源 | 说明 |
|---|---|---|
| 省 / 市 / 区县 | 阿里 DataV.GeoAtlas（`geo.datav.aliyun.com/areas_v3/bound/{adcode}.json`） | 免费非商用，实测可用；坐标 GCJ-02 兼容高德 |
| 乡镇 | 高德/DataV 均**不提供**乡镇边界 | 见下"边界能力边界" |
| 村 | **无免费边界矢量** | 用中心点 + 示意半径呈现 |

**边界能力边界（已核实官方文档）**：
- 高德 `AMap.DistrictSearch` / `v3/config/district` 最细只返回区/县边界，
  乡镇/街道级只返回属性（名称、adcode）不返回 polyline，村级不支持。
- 本项目对乡镇级采用 hxkj.vip（TangSY/echarts-map-demo）边界做逐级核验后本地化；
  村级以"中心点 + 范围圆 + 村内景点点位"呈现。

## 再生成
```bash
node scripts/fetch-geo.mjs      # 重新拉取 DataV 边界（覆盖省/市/区县）
node scripts/build-villages.mjs # 生成村级点位
```

## 景点详情字段（attractions.json）

每条 `detail` 的字段与用途：

| 字段 | 含义 |
|---|---|
| `summary` | 一句话概览 |
| `sections[]` | 讲解段落，固定含 `sec-history` / `sec-spot` / `sec-play`，部分景点另有 `sec-practical`（实用信息） |
| `images[]` | 实景图，`url` 形如 `/media/attractions/{id}/{id}-{n}.jpeg`；首张 `isHero` |
| `videos[]` | 官方视频链接（少量景点有） |
| `practical[]` | 实用信息键值：开放时间 / 门票 / 建议游玩 / 景区级别 / 气候 / 代表景点 / 位置 |
| `practicalSource` | 实用信息出处（百度百科词条） |
| `officialUrl` / `wikiUrl` | 官网与百科词条 |
| `references[]` | 全部参考来源（含每张图、每条信息的出处） |
| `playDurationMinutes` | 建议游玩分钟数 |

新增字段均为可选，旧版前端不读也不报错。字段约定与并行开发注意事项见
[docs/AGENT_COORDINATION_ATTRACTIONS.md](../docs/AGENT_COORDINATION_ATTRACTIONS.md)，
本轮数据变化与自检结果见 [docs/ATTRACTION_ENRICHMENT_20261112.md](../docs/ATTRACTION_ENRICHMENT_20261112.md)。

## 素材合规声明
- 所有景点图片均为**真实照片**，来自官方/权威公开来源（文旅局官网、景区官网、
  权威百科、官方宣传资料），**严禁 AI 生成图片**。
- 每个图片/视频/讲解段落均记录 `Source`（标题 + URL + 获取日期），汇总见
  `attractions/sources.md`。
- 讲解内容依据权威资料撰写，避免笼统概括，覆盖历史背景、人文沿革、人物与事件。
