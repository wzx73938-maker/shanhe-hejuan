import { useEffect, useState } from 'react';
import { dispatch, useStore } from '../store/useStore';
import { TAG_LABELS, TYPE_META } from './constants';
import type { AttractionTag, AttractionType } from 'travel-map-shared';

/**
 * 标签/类型的**展示与遍历顺序**。
 * 导出供 `store/hashState` 复用：URL 里筛选参数的顺序必须与面板一致，
 * 否则同一组筛选会因点击先后顺序产生两种不同的 hash。
 */
export const TAG_ORDER: AttractionTag[] = [
  'modern',
  'ancient',
  'humanity',
  'history',
  'nature',
  'non_nature',
  'intangible',
  'tangible',
];

export const TYPE_ORDER: AttractionType[] = [
  '5A',
  '4A',
  '3A',
  '2A',
  'hotel',
  'residence',
  'ancient_village',
  'urban_residence',
];

/** 常用筛选：类型与标签合并成一组 chip，默认只露出高频项，界面更干净 */
type Chip = { key: string; label: string; kind: 'type' | 'tag'; value: AttractionType | AttractionTag };

const QUICK_CHIPS: Chip[] = [
  { key: 't-5A', label: TYPE_META['5A'].label, kind: 'type', value: '5A' },
  { key: 't-4A', label: TYPE_META['4A'].label, kind: 'type', value: '4A' },
  { key: 'g-nature', label: '自然', kind: 'tag', value: 'nature' },
  { key: 'g-humanity', label: '人文', kind: 'tag', value: 'humanity' },
  { key: 'g-history', label: '历史', kind: 'tag', value: 'history' },
  { key: 't-village', label: '古村', kind: 'type', value: 'ancient_village' },
];

const ALL_CHIPS: Chip[] = [
  ...QUICK_CHIPS,
  ...TYPE_ORDER.filter((t) => !QUICK_CHIPS.some((q) => q.kind === 'type' && q.value === t)).map((t) => ({
    key: `t-${t}`, label: TYPE_META[t].label.replace(/级景区$/, ''), kind: 'type' as const, value: t,
  })),
  ...TAG_ORDER.filter((t) => !QUICK_CHIPS.some((q) => q.kind === 'tag' && q.value === t)).map((t) => ({
    key: `g-${t}`, label: TAG_LABELS[t], kind: 'tag' as const, value: t,
  })),
];

export function FilterPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const selectedTags = useStore((s) => s.selectedTags);
  const selectedTypes = useStore((s) => s.selectedTypes);
  const measureMode = useStore((s) => s.measureMode);
  const selectedAttraction = useStore((s) => s.selectedAttraction);
  const selectedProvince = useStore((s) => s.selectedProvince);
  const selectedTown = useStore((s) => s.selectedTown);
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const mobileViewport = window.matchMedia('(max-width: 768px)');
    const closeOnNarrowViewport = () => {
      if (mobileViewport.matches) setExpanded(false);
    };
    const closeForOtherTool = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== 'filter') setExpanded(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('travelmap:mobile-tool', closeForOtherTool);
    window.addEventListener('keydown', closeOnEscape);
    mobileViewport.addEventListener('change', closeOnNarrowViewport);
    return () => {
      window.removeEventListener('travelmap:mobile-tool', closeForOtherTool);
      window.removeEventListener('keydown', closeOnEscape);
      mobileViewport.removeEventListener('change', closeOnNarrowViewport);
    };
  }, []);

  useEffect(() => {
    if (window.matchMedia('(max-width: 768px)').matches) setExpanded(false);
  }, [measureMode, selectedAttraction, selectedProvince, selectedTown]);

  const openFilters = () => {
    window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'filter' }));
    setExpanded(true);
  };

  const isOn = (c: Chip) =>
    c.kind === 'type'
      ? selectedTypes.includes(c.value as AttractionType)
      : selectedTags.includes(c.value as AttractionTag);
  const toggle = (c: Chip) =>
    c.kind === 'type'
      ? dispatch({ type: 'TOGGLE_TYPE', attractionType: c.value as AttractionType })
      : dispatch({ type: 'TOGGLE_TAG', tag: c.value as AttractionTag });

  const anyActive = selectedTags.length > 0 || selectedTypes.length > 0;
  // 已选中的冷门项也常驻显示，收起时不会"消失"
  const visible = showAll
    ? ALL_CHIPS
    : [...QUICK_CHIPS, ...ALL_CHIPS.filter((c) => !QUICK_CHIPS.includes(c) && isOn(c))];

  return (
    <>
      {!embedded && (
        <button
          className="filter-panel-toggle"
          onClick={openFilters}
          aria-expanded={expanded}
          aria-controls="map-filter-panel"
        >
          筛选{anyActive ? ` · ${selectedTags.length + selectedTypes.length}` : ''}
        </button>
      )}
      <div id="map-filter-panel" className={`panel filter-panel${expanded ? ' is-open' : ''}${embedded ? ' embedded' : ''}`} aria-label="筛选">
        <h3 className="panel-title">
          筛选
          {!embedded && <button className="panel-collapse mobile-tool-close" onClick={() => setExpanded(false)} aria-label="收起筛选">✕</button>}
        </h3>

        <div className="filter-section">
          <div className="tag-grid" role="group" aria-label="景点类型与主题合并筛选">
            {visible.map((c) => (
              <button
                key={c.key}
                className={`chip${isOn(c) ? ' active' : ''}`}
                onClick={() => toggle(c)}
                aria-pressed={isOn(c)}
                title={c.kind === 'type' ? '按景点等级/类型筛选' : '按主题标签筛选'}
              >
                {c.kind === 'type' && (
                  <span className="chip-dot" style={{ background: TYPE_META[c.value as AttractionType].color }} />
                )}
                {c.label}
              </button>
            ))}
          </div>
          <div className="filter-note">色点=景点类型；乡镇范围为示意划分，非实测边界</div>
          <div className="filter-actions">
            <button className="btn linklike" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
              {showAll ? '收起' : `更多（${ALL_CHIPS.length - QUICK_CHIPS.length}）`}
            </button>
            <button
              className="btn"
              disabled={!anyActive}
              onClick={() => {
                dispatch({ type: 'CLEAR_TAGS' });
                dispatch({ type: 'CLEAR_TYPES' });
              }}
            >
              清除筛选
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
