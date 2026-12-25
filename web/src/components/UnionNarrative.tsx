import { useEffect, useState, type ReactElement } from 'react';
import { PanelResizer, usePanelResize } from './PanelResizer';
import { PanelDragHandle } from './PanelDrag';
import { dispatch, useStore } from '../store/useStore';
import {
  UNION_COMPARE_PAIRS,
  UNION_DEFAULT_TAG,
  UNION_STATS,
  UNION_THEMES,
  type UnionTheme,
} from '../data/unionNarrative';
import { UnionCompareCard } from './UnionCompareCard';
import '../styles/union-narrative.css';

/**
 * 「融·合 · 同源山河」专题 —— 最小侵入实现。
 *
 * ## 刻意不碰的东西
 * - **不进全局 store**：显隐是本组件的局部 `useState`，仅通过 DOM 自定义事件
 *   与 header 按钮通信；不新增任何全局 mode 状态。
 * - **不写 hash**：筛选态完全复用既有 `CLEAR_TAGS` / `TOGGLE_TAG` action，
 *   URL 同步仍由 `App.tsx` 原有的 store→hash effect 负责，本组件一行都不改它。
 * - **不碰 App.tsx 的 StrictMode 守卫 / hash 同步 / 移动端面板互斥**。
 * - **不碰 FilterPanel**：不新增 chip，不改动 TAG_ORDER / TYPE_ORDER 顺序。
 * - **不碰 shared/src/types.ts 与 web/src/three/**：无新字段、无 3D 改动。
 *
 * ## 为什么母题只传 1 个 tag
 * 服务端 `filterAttractions` 与 CLI 复刻里 `tags` 是 **AND** 语义
 * （`f.tags.every(...)`）。传多个 tag 会求交集，结果被腰斩甚至为空。
 * 另外 `regionAdcode=100000` 且无 types/tags 时才会触发「每省只取前 4」
 * 的抽样；带上 1 个 tag 恰好绕开抽样，母题结果完整。
 */
const TOGGLE_EVENT = 'travelmap:union-toggle';

/** 顶栏专题入口按钮：点击只做两件事 —— 预置 tags + 通知说明条切换显隐 */
export function UnionNarrativeEntry(): ReactElement {
  return (
    <button
      type="button"
      className="btn-plain union-entry"
      aria-controls="union-narrative"
      title="打开「融·合 · 同源山河」专题说明与母题筛选"
      onClick={() => {
        // ① 预置一组 tags：复用既有筛选 action，走现有 /api/attractions 链路
        dispatch({ type: 'CLEAR_TAGS' });
        dispatch({ type: 'TOGGLE_TAG', tag: UNION_DEFAULT_TAG });
        // ② 只发一个 DOM 事件切换说明条显隐，不进 store、不写 hash
        window.dispatchEvent(new CustomEvent(TOGGLE_EVENT));
      }}
    >
      ◎ 融·合 · 同源山河
    </button>
  );
}

/** 说明条：自带局部 state，统计条 / 母题按钮 / 对照卡 / 适配设备标注都在这里 */
export function UnionNarrative(): ReactElement {
  const rz = usePanelResize({ selector: '.union-narrative', anchor: 'bottom' });
  const [open, setOpen] = useState(false);
  const [activePairId, setActivePairId] = useState<string>(UNION_COMPARE_PAIRS[0].id);
  const selectedTags = useStore((s) => s.selectedTags);

  useEffect(() => {
    const onToggle = () => setOpen((v) => !v);
    window.addEventListener(TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(TOGGLE_EVENT, onToggle);
  }, []);

  const applyTheme = (theme: UnionTheme): void => {
    // 单 tag：AND 语义下多传会求交集，结果腰斩
    dispatch({ type: 'CLEAR_TAGS' });
    dispatch({ type: 'TOGGLE_TAG', tag: theme.tag });
    if (UNION_COMPARE_PAIRS.some((p) => p.id === theme.id)) setActivePairId(theme.id);
  };

  const isThemeActive = (tag: UnionTheme['tag']): boolean =>
    selectedTags.length === 1 && selectedTags[0] === tag;

  const activePair =
    UNION_COMPARE_PAIRS.find((p) => p.id === activePairId) ?? UNION_COMPARE_PAIRS[0];

  if (!open) return <></>;

  return (
    <section
      id="union-narrative"
      className="union-narrative"
      aria-label="融·合 · 同源山河 专题说明"
      style={rz.style}
      data-panel-size={rz.size}
      data-panel-dragging={rz.dragging ? '1' : '0'}
    >
      {open && <PanelResizer {...rz.resizerProps} />}
      <PanelDragHandle id="union-narrative" handle=".union-head" label="同源山河说明" />
      <div className="union-head">
        <div className="union-head-text">
          <h2 className="union-title">融·合 · 同源山河</h2>
          <p className="union-subtitle">
            基于已收录景点数据与参考来源的主题浏览入口；讲解文字全部取自景点已有内容，未新增史实叙述。
          </p>
        </div>
        <div className="union-head-actions">
          <button
            type="button"
            className="btn union-close"
            aria-label="收起专题说明"
            onClick={() => setOpen(false)}
          >
            ✕
          </button>
        </div>
      </div>

      <div className="union-stats" role="note" aria-label="专题数据规模">
        <span className="union-stat">
          {UNION_STATS.provinceCount} 省级全覆盖 · 含港澳台
        </span>
        <span className="union-stat">{UNION_STATS.hmtAttractionCount} 个港澳台景点</span>
        <span className="union-stat union-device">适配设备：PC 端浏览器为主，兼容移动端触控</span>
      </div>

      <div className="union-themes" role="group" aria-label="母题预置筛选">
        <span className="union-label">母题浏览</span>
        {UNION_THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            className={`union-theme-btn${isThemeActive(theme.tag) ? ' active' : ''}`}
            data-theme={theme.id}
            data-tag={theme.tag}
            title={theme.hint}
            aria-pressed={isThemeActive(theme.tag)}
            onClick={() => applyTheme(theme)}
          >
            {theme.label}
          </button>
        ))}
        <span className="union-theme-hint">
          点击后地图按该标签重新筛选；结果不含非景区类型条目。
        </span>
      </div>

      <div className="union-pairs" role="tablist" aria-label="两岸暨港澳对照">
        {UNION_COMPARE_PAIRS.map((pair) => (
          <button
            key={pair.id}
            type="button"
            role="tab"
            aria-selected={activePair.id === pair.id}
            className={`union-pair-tab${activePair.id === pair.id ? ' active' : ''}`}
            data-pair={pair.id}
            onClick={() => setActivePairId(pair.id)}
          >
            {pair.title}
          </button>
        ))}
      </div>

      <UnionCompareCard pair={activePair} />

      <p className="union-foot">
        数据口径：{UNION_STATS.provinceCount} 个省级行政区取自 provinces.json（含台湾省 / 香港 / 澳门）；
        港澳台景点按 attractions.json 归属链首级统计，分别为 {UNION_STATS.taiwanCount} /{' '}
        {UNION_STATS.hongkongCount} / {UNION_STATS.macauCount}，合计 {UNION_STATS.hmtAttractionCount} 个。
        非景区类型（都市居所 / 酒店）在展示链路为可撤销的软过滤，主数据文件未删除任何条目。
        MOCK 模式下路线为直线示意，非真实导航。
      </p>
    </section>
  );
}
