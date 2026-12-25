import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { dispatch, getState } from '../store/useStore';
import { captureRegionNavigation } from '../store/regionNavigation';
import { toast } from '../store/toast';
import { withSharecode } from '../utils/sharecode';

/** 发现侧栏：编辑精选 + 区域探索，填补全国视图的空白，提供可点击的图文内容入口 */

interface FeaturedItem {
  id: string;
  name: string;
  type: string;
  tags: string[];
  city: string;
  image: string | null;
  playMinutes: number;
  location: [number, number];
}

interface FeaturedGroup {
  key: string;
  title: string;
  subtitle: string;
  items: FeaturedItem[];
}

/** 按月给出时令旅行灵感，让页面有季节感 */
const MONTH_TIPS = [
  '',
  '隆冬 · 去南国晒太阳，或看一场雪',
  '早春 · 江南梅开，山野初醒',
  '仲春 · 油菜花铺满田野',
  '清明 · 新绿漫山，适合古镇慢走',
  '初夏 · 湖上清风，山间避暑',
  '盛夏 · 高原与草原最舒服',
  '暑热 · 雪山冰川与夜风',
  '初秋 · 登高看云，天高气爽',
  '仲秋 · 古城月色与桂花',
  '深秋 · 红叶、胡杨与金色草原',
  '初冬 · 晒秋人家与温泉',
  '岁末 · 雪落长城，围炉听风',
];

/** 数字滚动（指数缓出），让概览有"活起来"的感觉 */
function useCountUp(target: number, duration = 900): number {
  const [value, setValue] = useState(0);
  const rafRef = useRef(0);
  useEffect(() => {
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, duration]);
  return value;
}

/** 七大区域快捷视角 */
const AREAS: { name: string; center: [number, number]; zoom: number }[] = [
  { name: '华北', center: [114.5, 38.5], zoom: 6 },
  { name: '东北', center: [127.0, 45.5], zoom: 5.2 },
  { name: '华东', center: [119.5, 31.0], zoom: 6 },
  { name: '华中', center: [112.5, 30.5], zoom: 6 },
  { name: '华南', center: [111.5, 23.0], zoom: 6 },
  { name: '西南', center: [101.5, 28.0], zoom: 5.5 },
  { name: '西北', center: [95.0, 38.5], zoom: 4.8 },
];

export function DiscoveryPanel({
  onClose,
  regionAdcode,
  regionName,
  embedded = false,
}: {
  onClose: () => void;
  regionAdcode?: string;
  regionName?: string;
  embedded?: boolean;
}) {
  const [groups, setGroups] = useState<FeaturedGroup[] | null>(null);
  const [active, setActive] = useState('landmark');
  const [failed, setFailed] = useState(false);
  const detailRequestRef = useRef(0);
  const monthTip = MONTH_TIPS[new Date().getMonth() + 1] ?? '';
  const nSpots = useCountUp(778);
  const nProv = useCountUp(34);
  const nDist = useCountUp(2842);
  const nTown = useCountUp(41929);

  useEffect(() => () => { detailRequestRef.current++; }, []);

  useEffect(() => {
    let alive = true;
    setGroups(null);
    setFailed(false);
    api
      .getFeatured(regionAdcode)
      .then((d) => {
        if (!alive) return;
        setGroups(d.groups);
        setActive(d.groups[0]?.key ?? 'landmark');
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [regionAdcode]);

  const group = groups?.find((g) => g.key === active) ?? groups?.[0];

  function openItem(item: FeaturedItem) {
    const request = ++detailRequestRef.current;
    const stillCurrent = captureRegionNavigation();
    api.getAttraction(item.id).then((detail) => {
      if (request !== detailRequestRef.current || !stillCurrent()) return;
      if (window.matchMedia('(max-width: 768px)').matches) {
        window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'detail' }));
        if (getState().measureMode) dispatch({ type: 'SET_MEASURE_MODE', on: false });
      }
      dispatch({ type: 'SELECT_ATTRACTION', attraction: detail });
      dispatch({ type: 'MAP_FOCUS', center: item.location, zoom: 9.5 });
    }).catch(() => {
      if (request === detailRequestRef.current && stillCurrent()) toast.err('景点详情加载失败');
    });
  }

  return (
    <aside className={`panel discover-panel${embedded ? ' embedded' : ''}`}>
      <div className="discover-head">
        <div>
          <div className="discover-title">{regionName ? `发现 · ${regionName}` : '发现 · 中国'}</div>
          <div className="discover-sub">
            <b>{nSpots}</b> 个景点 · <b>{nProv}</b> 省 · <b>{nDist.toLocaleString()}</b> 区县 ·{' '}
            <b>{nTown.toLocaleString()}</b> 乡镇
          </div>
          <div className="discover-season">🍂 {monthTip}</div>
        </div>
        <button className="panel-close" onClick={onClose} title="收起发现">
          ×
        </button>
      </div>

      <div className="discover-tabs" style={groups?.length === 1 ? { display: 'none' } : undefined}>
        {groups?.map((g) => (
          <button
            key={g.key}
            className={g.key === active ? 'discover-tab on' : 'discover-tab'}
            onClick={() => setActive(g.key)}
          >
            {g.title}
          </button>
        ))}
      </div>
      {group && <div className="discover-group-sub">{group.subtitle}</div>}

      <div className="discover-list">
        {!groups && !failed && <div className="discover-empty">正在挑选值得去的地方…</div>}
        {failed && <div className="discover-empty">精选内容加载失败，稍后重试</div>}
        {group?.items.map((item) => (
          <button key={item.id} className="discover-card" onClick={() => openItem(item)}>
            {item.image ? (
              <img src={withSharecode(item.image)} alt={item.name} loading="lazy" />
            ) : (
              <span className="discover-card-ph">🗺️</span>
            )}
            <span className="discover-card-main">
              <span className="discover-card-name">{item.name}</span>
              <span className="discover-card-meta">
                {item.city}
                {item.type ? ` · ${item.type}` : ''}
                {item.playMinutes ? ` · 约 ${Math.round(item.playMinutes / 60)} 小时` : ''}
              </span>
            </span>
            <span className="discover-card-go">›</span>
          </button>
        ))}
      </div>

      <div className="discover-area">
        <div className="discover-area-title">按区域逛</div>
        <div className="discover-area-chips">
          {AREAS.map((a) => (
            <button
              key={a.name}
              className="discover-chip"
              onClick={() => dispatch({ type: 'MAP_FOCUS', center: a.center, zoom: a.zoom })}
            >
              {a.name}
            </button>
          ))}
        </div>
        <div className="discover-tip">点击景点卡片看详情；滚轮只缩放，使用“切换地区”直接前往省市县。</div>
      </div>
    </aside>
  );
}
