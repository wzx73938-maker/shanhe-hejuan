import { useEffect, useRef } from 'react';
import { PanelResizer, usePanelResize } from './PanelResizer';
import { PanelDragHandle } from './PanelDrag';
import { dispatch, getState, useStore } from '../store/useStore';
import { api } from '../api/client';
import { captureRegionNavigation } from '../store/regionNavigation';
import { TYPE_META } from './constants';

/**
 * 乡镇/街道信息卡 —— 点击乡镇点位时展示：
 * 所属省市县、相对区县中心的方位与距离、范围半径、邻近景点（可点击看详情）、下钻村级入口。
 */
export function TownInfoPanel() {
  const rz = usePanelResize({ selector: '.detail-panel', anchor: 'top' });
  const town = useStore((s) => s.selectedTown);
  const detailRequestRef = useRef(0);
  useEffect(() => () => { detailRequestRef.current++; }, []);
  if (!town) return null;

  const close = () => dispatch({ type: 'SET_TOWN', town: null });

  const openAttraction = (id: string) => {
    const request = ++detailRequestRef.current;
    const stillCurrent = captureRegionNavigation();
    api
      .getAttraction(id)
      .then((attraction) => {
        if (request !== detailRequestRef.current || !stillCurrent() || getState().selectedTown !== town) return;
        dispatch({ type: 'SELECT_ATTRACTION', attraction });
        dispatch({ type: 'SET_TOWN', town: null });
      })
      .catch(() => undefined);
  };

  const drillToVillage = () => {
    dispatch({
      type: 'PUSH_REGION',
      region: {
        adcode: town.adcode,
        name: town.name,
        level: 'town',
        parentAdcode: town.districtAdcode,
        center: town.center,
      },
    });
    dispatch({ type: 'SET_TOWN', town: null });
  };

  const place = [town.provinceName, town.cityName, town.districtName].filter(Boolean).join(' · ');

  return (
    <div className="panel detail-panel" style={rz.style} data-panel-size={rz.size} data-panel-dragging={rz.dragging ? '1' : '0'}>
      <PanelResizer {...rz.resizerProps} />
      <PanelDragHandle id="town" handle=".detail-title" label="乡镇信息" />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <h2 className="detail-title">🏘️ {town.name}</h2>
        <button className="btn" onClick={close}>✕</button>
      </div>

      {place && <div className="panel-sub" style={{ marginTop: 2 }}>{place}</div>}

      <div className="detail-meta">
        <span>📍 距{town.districtName || '区县'}中心 {town.distanceToDistrictKm} km（{town.bearing}）</span>
        <span>⭕ 范围半径约 {(town.radiusMeters / 1000).toFixed(1)} km</span>
      </div>

      <div className="panel-sub" style={{ marginTop: 4 }}>邻近景点（直线距离）</div>
      {town.nearbyAttractions.length > 0 ? (
        town.nearbyAttractions.map((a) => {
          const meta = TYPE_META[a.type] ?? TYPE_META['4A'];
          return (
            <div key={a.id} className="detail-section">
              <div
                className="detail-section-header"
                style={{ cursor: 'pointer' }}
                onClick={() => openAttraction(a.id)}
              >
                <span>
                  <span
                    style={{
                      display: 'inline-block',
                      background: meta.color,
                      color: '#fff',
                      fontSize: 10,
                      borderRadius: 4,
                      padding: '1px 5px',
                      marginRight: 6,
                    }}
                  >
                    {meta.icon}
                  </span>
                  {a.name}
                </span>
                <span style={{ color: 'var(--text-dim)', fontSize: 12, fontWeight: 400 }}>{a.distanceKm} km</span>
              </div>
            </div>
          );
        })
      ) : (
        <p className="detail-summary" style={{ color: 'var(--text-dim)' }}>
          附近 12km 内暂无已收录景点。
        </p>
      )}

      <div className="detail-links" style={{ marginTop: 12 }}>
        {town.hasVillages && (
          <button className="btn btn-primary" onClick={drillToVillage}>
            进入村级视图 ›
          </button>
        )}
        {!town.hasVillages && (
          <span className="detail-source">该乡镇暂无村级细分数据，已是下钻末级。</span>
        )}
      </div>
    </div>
  );
}
