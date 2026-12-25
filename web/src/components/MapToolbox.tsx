import type { ReactElement } from 'react';
import { PanelResizer, usePanelResize } from './PanelResizer';
import { PanelDragHandle } from './PanelDrag';
import { FilterPanel } from './FilterPanel';
import { RouteRecommendPanel } from './RouteRecommendPanel';
import { DiscoveryPanel } from './DiscoveryPanel';
import '../styles/map-toolbox.css';

export type ToolKey = 'filter' | 'route' | 'discover';

interface MapToolboxProps {
  activeTool: ToolKey;
  onToolChange: (tool: ToolKey) => void;
  collapsed: boolean;
  onToggle: () => void;
  regionAdcode?: string;
  regionName?: string;
}

const TOOLS: { key: ToolKey; label: string; icon: string }[] = [
  { key: 'filter', label: '筛选', icon: '🎛' },
  { key: 'route', label: '推荐路线', icon: '🧭' },
  { key: 'discover', label: '发现中国', icon: '✨' },
];

/**
 * 地图工具箱：把原先散在右上（筛选）、左下（推荐路线）、右侧（发现中国）的
 * 三块面板收进同一个容器，用三个 tab 切换。容器只占顶部 45vh，
 * 因此底部文化地图抽屉（从 54vh 起）展开时不会再压住它们。
 */
export function MapToolbox({
  activeTool,
  onToolChange,
  collapsed,
  onToggle,
  regionAdcode,
  regionName,
}: MapToolboxProps): ReactElement {
  const rz = usePanelResize({ selector: '.map-toolbox', anchor: 'top' });
  return (
    <section
      className="map-toolbox"
      data-collapsed={collapsed ? '1' : '0'}
      aria-label="地图工具箱"
      style={rz.style}
      data-panel-size={rz.size}
      data-panel-dragging={rz.dragging ? '1' : '0'}
    >
      {!collapsed && <PanelResizer {...rz.resizerProps} />}
            {!collapsed && <PanelDragHandle id="map-toolbox" handle=".toolbox-tabs" label="地图工具箱" />}
      <div className="toolbox-tabs" role="tablist" aria-label="工具切换">
        {TOOLS.map((t) => (
          <button
            key={t.key}
            role="tab"
            className={`toolbox-tab${activeTool === t.key && !collapsed ? ' on' : ''}`}
            aria-selected={activeTool === t.key && !collapsed}
            onClick={() => {
              onToolChange(t.key);
              // 收起态点某个工具：直接展开并显示它
              if (collapsed) onToggle();
            }}
          >
            <span aria-hidden="true">{t.icon}</span>
            {t.label}
          </button>
        ))}
        <button
          className="toolbox-toggle"
          onClick={onToggle}
          aria-label={collapsed ? '展开工具箱' : '收起工具箱'}
          title={collapsed ? '展开工具箱' : '收起工具箱'}
        >
          {collapsed ? '▲' : '▼'}
        </button>
      </div>

      {!collapsed && (
        <div className="toolbox-body">
          {activeTool === 'filter' && <FilterPanel embedded />}
          {activeTool === 'route' && <RouteRecommendPanel embedded />}
          {activeTool === 'discover' && (
            <DiscoveryPanel
              embedded
              onClose={onToggle}
              regionAdcode={regionAdcode}
              regionName={regionName}
            />
          )}
        </div>
      )}
    </section>
  );
}
