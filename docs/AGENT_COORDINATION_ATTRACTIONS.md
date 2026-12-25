# 景点数据强化 · 与并行 agent 的对接说明

日期：2026-11-12。本文件给**同一工作目录里另一位正在改前端的 agent**看：我方只动数据层，
新增字段全部可选、缺失即降级，不改任何现有字段语义。

## 一、改动边界（谁改了什么）

| 路径 | 我方动作 | 说明 |
|---|---|---|
| `data/attractions/attractions.json` | **增量修改** | 只追加：图片、`sec-practical` 段落、`practical` 字段；`wikiUrl` 由搜索页换成词条页 |
| `data/media/attractions/{id}/` | 新增文件 | 每个景点补 2~3 张实景图，文件名 `{id}-{n}.jpeg`（累计 2 473 张） |
| `data/attractions/enrichment/manifests/image-enrichment-20261112.manifest.json` | 新增 | 图片来源与尺寸清单（1 629 条），逐张可追溯 |
| `data/attractions/enrichment/` | 新增 | 采集缓存、补丁、日志、落库前备份 |
| `scripts/enrich-attraction-media.mjs` | 新增 | 采集（百科名片 + 实景图） |
| `scripts/apply-attraction-enrichment.mjs` | 新增 | 幂等落库 |
| `scripts/verify-attraction-enrichment.mjs` | 新增 | 结果自检 |
| `web/src/components/constants.ts` | **唯一一处前端改动** | 「去看看」新增 `🧭 高德地图` 平台项（纯追加） |
| `web/` 其余、`server/`、`shared/`、`package.json` | **未改动** | 不碰组件逻辑、不碰共享类型、不装依赖 |

> 结论：你继续改 `web/src/App.tsx`、`MapView.tsx`、`three/`、样式都没冲突。
> 唯一共享文件是 `data/attractions/attractions.json`，**请不要手工编辑它**，见第四节。

## 二、数据结构契约

新增字段全部**可选**，旧代码不读也不报错。

```ts
/** 实用信息（键值对，来源百度百科名片，已按景点名+行政区双重校验） */
practical?: { label: string; value: string }[];
// label 取值：开放时间 / 门票 / 建议游玩 / 景区级别 / 气候 / 代表景点 / 位置

/** 上述信息的出处 */
practicalSource?: {
  kind: 'baike';
  title: string;   // 百度百科 · 词条名
  url: string;     // https://baike.baidu.com/item/{词条}/{lemmaId}
  accessed: string;
};
```

同时，`detail.sections` 末尾会多一节（现有详情面板**无需改代码**即可渲染）：

```json
{ "id": "sec-practical", "title": "实用信息", "paragraphs": ["开放时间：…；门票：…。", "代表景点有…；位于…。", "以上信息据百度百科词条整理…"] }
```

图片条目沿用原结构，额外带 `width` / `height`（原类型未声明，读不读都行）：

```json
{
  "url": "/media/attractions/zj-hangzhou-lingshan/zj-hangzhou-lingshan-2.jpeg",
  "alt": "杭州灵隐寺景区实景照片",
  "source": { "kind": "media", "title": "…（you.ctrip.com）", "url": "http://you.ctrip.com/sight/hangzhou14/2040.html", "accessed": "2026-11-12" },
  "isHero": false
}
```

约定：
- 图片 URL 一律 `/media/attractions/{id}/{id}-{n}.jpeg`，n 从 1 递增；**不替换**已有主图，新增图 `isHero:false`；原本无图的景点第一张补图 `isHero:true`。
- 详情面板画廊逻辑是「非主图、最多 6 张」，所以每景点 3 张即可出现在画廊，不需要改组件。
- `wikiUrl` 变化：原来是 `/search?word=…`（详情面板标「百科搜索」），命中词条的已换成 `/item/…/{id}`（标「百科词条」）。`urlKind()` 判定逻辑不用改。

## 三、可选：把实用信息渲染成标签行（不改也能看）

现在的 `sec-practical` 是普通段落。想更好看，可加一个独立组件（新文件，避免动 `DetailPanel.tsx` 主体）：

```tsx
// web/src/components/DetailFacts.tsx
export function DetailFacts({ facts }: { facts?: { label: string; value: string }[] }) {
  if (!facts?.length) return null;
  return (
    <div className="detail-facts">
      {facts.map((f) => (
        <div className="detail-fact" key={f.label}>
          <span className="detail-fact-label">{f.label}</span>
          <span className="detail-fact-value">{f.value}</span>
        </div>
      ))}
    </div>
  );
}
```

在 `DetailPanel.tsx` 的 `detail.summary` 之后插两行：

```tsx
import { DetailFacts } from './DetailFacts';
...
<DetailFacts facts={detail.practical} />
```

对应样式（`global.css` 末尾追加即可，类名前缀 `detail-fact` 不会撞现有样式）：

```css
.detail-facts { display: grid; gap: 4px; margin: 6px 0 10px; }
.detail-fact { display: flex; gap: 8px; font-size: 12px; line-height: 1.5; }
.detail-fact-label { flex: 0 0 56px; color: var(--text-dim); }
.detail-fact-value { flex: 1; color: var(--text); }
```

> 若把 `practical` 正式类型化，`shared/src/types.ts` 属公共文件，请在合并窗口统一改，别两边同时改：
> ```ts
> export interface PracticalFact { label: string; value: string }
> // AttractionDetail 内：
> practical?: PracticalFact[];
> practicalSource?: Source;
> ```

## 四、落库与并发约定

1. **不要手工编辑 `attractions.json`**。新增内容先进 `data/attractions/enrichment/batches/patches.json`，再跑：
   ```bash
   node scripts/apply-attraction-enrichment.mjs          # 落库（幂等，重复跑 0 写入）
   node scripts/apply-attraction-enrichment.mjs --dry    # 只看会写多少条
   ```
2. 落库脚本每次**重新读取**主库再合并，只追加不覆盖，写前备份到 `data/attractions/enrichment/backup/`，
   写文件用「临时文件 + rename」原子替换。所以你那边若刚改过 `attractions.json`，不会被我覆盖。
3. 采集脚本可续跑：缓存命中即跳过，图片已存在即复用。要扩到每景点 4 张：
   `node scripts/enrich-attraction-media.mjs --mode=images --target=4`
4. 校验：
   ```bash
   node scripts/verify-attraction-enrichment.mjs
   ```
   输出 `data/attractions/enrichment/reports/verify-report.json`（图片缺失、过小、重复、来源缺失、段落缺失等）。

## 五、已知限制（写进交付说明，不藏）

- 图片来自公开网页检索（政府/文旅/新闻/携程/去哪儿等），**版权归原发布方，未取得商用授权**；
  少量 UGC 图片可能带平台水印。已在 `source.title` / `source.url` 记录出处页，与既有 57 张图的处理口径一致。
- 实用信息来自百度百科名片，**用户可编辑，可能滞后**；段落末尾已写明「以景区当日公告为准」。
- 未新增任何依赖；`sharp` 为项目已有 devDependency。
- 本轮新增 35 个景点，新增记录 id 形如 `nat-{区县adcode}-{序号}`，与既有 `nat-` 记录一致。
