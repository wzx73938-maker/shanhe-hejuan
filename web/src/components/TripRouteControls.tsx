import { useState } from 'react';
import type { TripPlanItem } from 'travel-map-shared';
import type { TripRouteMode } from '../map/tripRoute';
import { useStore } from '../store/useStore';
import {
  cancelTripRoute,
  clearTripRoute,
  focusTripRoute,
  generateTripRoute,
} from '../store/tripRouteActions';
import '../styles/trip-route.css';

const MODE_LABEL: Record<TripRouteMode, string> = {
  driving: '自驾',
  bicycling: '骑行',
};

/** Road planning for the user's selected stops, without changing their order. */
export function TripRouteControls({ trip }: { trip: TripPlanItem[] }) {
  const route = useStore((s) => s.tripRoute);
  const [mode, setMode] = useState<TripRouteMode>(() => route.plan?.mode ?? 'driving');
  const loading = route.status === 'loading';
  const plan = route.status === 'ready' ? route.plan : null;
  const canGenerate = trip.length >= 2 && trip.length <= 20;

  const changeMode = (next: TripRouteMode): void => {
    if (next === mode) return;
    setMode(next);
    clearTripRoute();
  };

  return (
    <section className="trip-route-controls" aria-label="行程地图路线">
      <div className="trip-route-head">
        <h3 className="trip-route-title">地图路线</h3>
        <label className="trip-route-mode">
          交通
          <select
            aria-label="地图路线交通方式"
            value={mode}
            disabled={loading}
            onChange={(event) => changeMode(event.target.value as TripRouteMode)}
          >
            <option value="driving">自驾</option>
            <option value="bicycling">骑行</option>
          </select>
        </label>
      </div>

      <p className="trip-route-note">
        按当前行程顺序连接。调整景点或顺序后，请重新生成。
      </p>

      {trip.length < 2 && (
        <p className="trip-route-note">再加入至少 {2 - trip.length} 个景点，即可生成地图路线。</p>
      )}
      {trip.length > 20 && (
        <p className="trip-route-warning">一次最多连接 20 个景点，请将当前行程调整到 20 站以内。</p>
      )}

      <button
        type="button"
        className="btn trip-route-generate"
        disabled={loading || !canGenerate}
        onClick={() => void generateTripRoute(trip, mode)}
      >
        {loading ? '正在生成地图路线…' : plan ? '重新生成地图路线' : '生成地图路线'}
      </button>

      {loading && (
        <>
          <p className="trip-route-status" role="status" aria-live="polite">
            正在连接各站：已完成 {route.progress.completed} / {route.progress.total} 段
          </p>
          <div className="trip-route-actions">
            <button type="button" className="btn" onClick={cancelTripRoute}>取消生成</button>
          </div>
        </>
      )}

      {route.status === 'error' && route.error && (
        <p className="trip-route-error" role="alert">{route.error}</p>
      )}

      {plan && (
        <>
          <div className="trip-route-summary" role="status" aria-live="polite">
            <span>{plan.stops.length} 站 · {MODE_LABEL[plan.mode]}</span>
            <span>{formatDistance(plan.distance)}</span>
            <span>交通约 {formatDuration(plan.duration)}</span>
          </div>
          <p className={plan.isMock || plan.approximate ? 'trip-route-warning' : 'trip-route-note'}>
            {plan.isMock
              ? '直线示意，非真实导航：MOCK 模式下仅按坐标连线，距离/耗时为近似值；配置高德 Key 后才返回真实道路路径。'
              : plan.approximate
                ? '直线示意，非真实导航：部分路段为示意连线，距离/耗时仅供参考。'
                : '道路规划结果，耗时仅供参考；不含景点停留与排队时间。'}
          </p>
          <div className="trip-route-actions">
            <button type="button" className="btn" onClick={focusTripRoute}>查看全程</button>
            <button type="button" className="btn" onClick={clearTripRoute}>清除路线</button>
          </div>
          <ol className="trip-route-legs" aria-label="行程各段路线">
            {plan.legs.map((leg) => (
              <li className="trip-route-leg" key={`${leg.fromIndex}-${leg.toIndex}`}>
                <span className="trip-route-leg-name">
                  {leg.fromIndex + 1}. {plan.stops[leg.fromIndex]?.name ?? '上一站'}
                  {' → '}
                  {leg.toIndex + 1}. {plan.stops[leg.toIndex]?.name ?? '下一站'}
                </span>
                <span className="trip-route-leg-meta">
                  {formatDistance(leg.distance)} · 约 {formatDuration(leg.duration)}
                  {(leg.isMock || leg.approximate) && <span className="trip-route-kind">估算</span>}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} 米` : `${(meters / 1000).toFixed(1)} 公里`;
}

function formatDuration(seconds: number): string {
  if (seconds > 0 && seconds < 60) return '不足 1 分钟';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分钟`;
}
