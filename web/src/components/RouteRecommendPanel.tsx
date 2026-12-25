import { useEffect, useState } from 'react';
import type { RouteRecommendation, RouteTheme } from 'travel-map-shared';
import { api } from '../api/client';
import { dispatch, useStore } from '../store/useStore';
import { TYPE_META } from './constants';

/**
 * 路线推荐面板 —— 生成个性化分日行程。
 *
 * 算法在服务端（server/src/lib/recommend.ts）：Knapsack 贪心选点 + 最近邻 +
 * 2-opt 改进，纯本地计算，不消耗高德配额。调研依据见 TRAVEL-MAP-RECOMMEND.md。
 *
 * 交互：选兴趣主题 → 调 /api/recommend/plan → 展示分日安排 →
 * 点某一站可在地图上定位，点「在地图连路线」可把整条路线画到地图上。
 */
export function RouteRecommendPanel({ embedded = false }: { embedded?: boolean } = {}) {
  const regionChain = useStore((s) => s.regionChain);
  const measureMode = useStore((s) => s.measureMode);
  const selectedAttraction = useStore((s) => s.selectedAttraction);
  const selectedProvince = useStore((s) => s.selectedProvince);
  const selectedTown = useStore((s) => s.selectedTown);
  const [themes, setThemes] = useState<RouteTheme[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [days, setDays] = useState(2);
  const [hours, setHours] = useState(8);
  const [mode, setMode] = useState('driving');
  const [result, setResult] = useState<RouteRecommendation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(() => !embedded && window.matchMedia('(max-width: 768px)').matches);

  useEffect(() => {
    const showFullTripMap = () => setCollapsed(true);
    window.addEventListener('travelmap:trip-route-focus', showFullTripMap);
    return () => window.removeEventListener('travelmap:trip-route-focus', showFullTripMap);
  }, []);

  useEffect(() => {
    const mobileViewport = window.matchMedia('(max-width: 768px)');
    const closeOnNarrowViewport = () => {
      if (mobileViewport.matches) setCollapsed(true);
    };
    const closeForOtherTool = (event: Event) => {
      if (window.matchMedia('(max-width: 768px)').matches && (event as CustomEvent<string>).detail !== 'route') {
        setCollapsed(true);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && window.matchMedia('(max-width: 768px)').matches) setCollapsed(true);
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
    if (window.matchMedia('(max-width: 768px)').matches) setCollapsed(true);
  }, [measureMode, selectedAttraction, selectedProvince, selectedTown]);

  const openRoutePanel = () => {
    window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'route' }));
    setCollapsed(false);
  };

  // 主题列表是服务端静态配置，拉一次就够。原先写在 render 体内会违反 hooks
  // 规则：StrictMode 下双请求，且每次折叠/展开都会重拉一次。
  useEffect(() => {
    if (themes !== null) return;
    let cancelled = false;
    api
      .getRouteThemes()
      .then((r) => {
        if (!cancelled) setThemes(r.items);
      })
      .catch(() => {
        if (!cancelled) setThemes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [themes]);

  const toggleTheme = (name: string): void => {
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name],
    );
  };

  // 推荐范围：跟随当前下钻层级。regionChain 为空时传 100000（全国），
  // 服务端会跳过该参数并用全国候选池。
  const currentAdcode = regionChain.length > 0 ? regionChain[regionChain.length - 1].adcode : '100000';
  const scopeLabel =
    regionChain.length > 0 ? regionChain[regionChain.length - 1].name : '全国';

  const run = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const r = await api.recommendRoute({
        themes: selected,
        region: currentAdcode,
        days,
        hoursPerDay: hours,
        mode,
      });
      setResult(r);
    } catch (e) {
      const err = e as { message?: string };
      setError(err.message ?? '推荐失败');
      setResult(null);
    } finally {
      setLoading(false);
    }
  };
  const focusStop = (center: [number, number]): void => {
    dispatch({ type: 'MAP_FOCUS', center, zoom: 13 });
  };

  if (collapsed && !embedded) {
    return (
      <button className="route-panel-toggle" onClick={openRoutePanel} aria-expanded={false} aria-controls="map-route-panel">
        🧭 推荐路线
      </button>
    );
  }

  return (
    <div id="map-route-panel" className={`panel route-panel${embedded ? ' embedded' : ' is-open'}`} aria-label="推荐路线">
      <div className="panel-title">
        🧭 推荐路线
        {!embedded && (
          <button className="panel-collapse" onClick={() => setCollapsed(true)} title="收起" aria-label="收起推荐路线">
            ✕
          </button>
        )}
      </div>

      <div className="route-scope">范围：{scopeLabel}</div>
      {currentAdcode === '100000' && (
        <div className="route-hint">
          💡 全国景点分布跨度极大，无法在几天内串成一条路线。
          <br />
          请先在地图上点击省/市/区县下钻，锁定目的地后再生成。
        </div>
      )}

      <div className="panel-sub">兴趣主题（可多选，留空则不限）</div>
      <div className="route-themes">
        {(themes ?? []).map((t) => (
          <button
            key={t.name}
            className={`route-theme ${selected.includes(t.name) ? 'on' : ''}`}
            onClick={() => toggleTheme(t.name)}
            title={t.description}
          >
            {t.name}
          </button>
        ))}
        {themes !== null && themes.length === 0 && (
          <span className="ref-note">主题列表加载失败，可直接生成（不限主题）</span>
        )}
      </div>

      <div className="route-params">
        <label>
          天数
          <input
            type="number"
            min={1}
            max={7}
            value={days}
            onChange={(e) => setDays(Math.min(7, Math.max(1, Number(e.target.value) || 1)))}
          />
        </label>
        <label>
          每天小时
          <input
            type="number"
            min={1}
            max={16}
            value={hours}
            onChange={(e) => setHours(Math.min(16, Math.max(1, Number(e.target.value) || 1)))}
          />
        </label>
        <label>
          交通
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="driving">自驾</option>
            <option value="bicycling">骑行</option>
            <option value="railway">高铁</option>
            <option value="walking">步行</option>
          </select>
        </label>
      </div>

      <button className="route-run" onClick={run} disabled={loading}>
        {loading ? '生成中…' : '生成行程'}
      </button>

      {error && <div className="route-error">✗ {error}</div>}

      {result && (
        <div className="route-result">
          <div className="route-summary">
            {result.summary.days} 天 · {result.summary.stopCount} 站 · 游览{' '}
            {Math.round(result.summary.totalVisitMinutes / 60)} 小时 · 直线{' '}
            {(result.summary.totalDistanceMeters / 1000).toFixed(0)} km
          </div>

          {result.days.map((d) => (
            <div key={d.day} className="route-day">
              <div className="route-day-head">
                第 {d.day} 天
                <span className="route-day-meta">
                  游览 {Math.round(d.visitMinutes / 60 * 10) / 10}h + 交通{' '}
                  {Math.round(d.travelMinutes / 60 * 10) / 10}h
                </span>
              </div>
              {d.stops.map((s, i) => {
                const meta = TYPE_META[s.attraction.type] ?? TYPE_META['4A'];
                return (
                  <div
                    key={s.attraction.id}
                    className="route-stop"
                    onClick={() => focusStop(s.attraction.location)}
                  >
                    <span className="route-stop-idx" style={{ background: meta.color }}>
                      {i + 1}
                    </span>
                    <span className="route-stop-name">{s.attraction.name}</span>
                    <span className="route-stop-meta">
                      {s.visitMinutes}分
                      {s.fromPrevMeters > 0 &&
                        ` · ${(s.fromPrevMeters / 1000).toFixed(0)}km`}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}

          <div className="route-foot">
            算法：{result.meta.algorithm}
            <br />
            候选 {result.meta.candidateCount} 个
            {result.meta.truncated && `（已截取前 ${result.meta.poolLimit} 个参与排序）`}
          </div>
        </div>
      )}
    </div>
  );
}
