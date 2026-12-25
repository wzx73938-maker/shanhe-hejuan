import { useEffect, useState } from 'react';
import { PanelResizer, usePanelResize } from './PanelResizer';
import { PanelDragHandle } from './PanelDrag';
import { dispatch, useStore } from '../store/useStore';
import { api } from '../api/client';
import { ROUTE_MODE_LABELS } from './constants';
import type { RouteMode, RouteResult } from 'travel-map-shared';

const MODES: RouteMode[] = ['driving', 'bicycling', 'railway'];

/**
 * 测距面板 —— 开启测距模式后依次点选两个景点，
 * 计算并展示两点间路线距离与通行时间，支持切换交通方式。
 */
export function MeasurePanel() {
  const rz = usePanelResize({ selector: '.measure-panel', anchor: 'top' });
  const measurePoints = useStore((s) => s.measurePoints);
  const routeMode = useStore((s) => s.routeMode);
  const [result, setResult] = useState<RouteResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [a, b] = measurePoints;

  useEffect(() => {
    if (a && b && a.location && b.location) {
      setLoading(true);
      setError(null);
      // 自由测量点 regionAdcode 为空，city 参数可缺省（后端有兜底）
      const city1 = a.regionAdcode?.slice(0, 4) || '';
      const city2 = b.regionAdcode?.slice(0, 4) || '';
      api
        .route(a.location, b.location, routeMode, city1 || undefined, city2 || undefined)
        .then((r) => {
          setResult(r);
          dispatch({ type: 'SET_ROUTE_RESULT', result: r });
        })
        .catch((e: Error) => {
          setResult(null);
          setError(e.message);
          dispatch({ type: 'SET_ROUTE_RESULT', result: null });
        })
        .finally(() => setLoading(false));
    } else {
      setResult(null);
      setError(null);
      dispatch({ type: 'SET_ROUTE_RESULT', result: null });
    }
  }, [a, b, routeMode]);

  const toggleMode = (m: RouteMode) => dispatch({ type: 'SET_ROUTE_MODE', mode: m });
  const clearPoints = () => {
    dispatch({ type: 'CLEAR_MEASURE_POINTS' });
    dispatch({ type: 'SET_ROUTE_RESULT', result: null });
    setResult(null);
  };
  const exitMeasure = () => dispatch({ type: 'SET_MEASURE_MODE', on: false });

  return (
    <div
      className="panel measure-panel"
      style={rz.style}
      data-panel-size={rz.size}
      data-panel-dragging={rz.dragging ? '1' : '0'}
    >
      <PanelResizer {...rz.resizerProps} />
      <PanelDragHandle id="measure" handle=".panel-title" label="测距面板" />
      <h3 className="panel-title">
        路线测距
        <button className="btn btn-danger" onClick={exitMeasure}>退出</button>
      </h3>

      <div className="measure-steps">
        <div>① {a ? `已选：${a.name}` : '点击地图上第一个景点'}️</div>
        <div>② {b ? `已选：${b.name}` : '点击地图上第二个景点'}</div>
      </div>

      {a && b && (
        <div className="measure-mode-switch">
          {MODES.map((m) => (
            <button
              key={m}
              className={`chip${routeMode === m ? ' active' : ''}`}
              onClick={() => toggleMode(m)}
            >
              {ROUTE_MODE_LABELS[m]}
            </button>
          ))}
        </div>
      )}

      {loading && <div className="measure-result">计算中…</div>}

      {result && !loading && (
        <div className="measure-result">
          <div>
            <span className="distance">{(result.distance / 1000).toFixed(1)}</span>
            <span> km</span>
          </div>
          <div>
            预计耗时：{(result.duration / 60).toFixed(0)} 分钟（{ROUTE_MODE_LABELS[result.mode]}）
          </div>
          {result.transit && <div style={{ color: 'var(--text-dim)', marginTop: 4 }}>{result.transit}</div>}
          {result.isMock && (
            <div style={{ color: 'var(--text-dim)', fontSize: 11, marginTop: 6 }}>
              ※ 直线示意，非真实导航：MOCK 模式近似值，配置高德 Key 后为真实路径
            </div>
          )}
        </div>
      )}

      {error && !loading && (
        <div className="measure-result" style={{ color: '#ff7875' }}>{error}</div>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn" onClick={clearPoints}>清除重选</button>
      </div>
    </div>
  );
}
