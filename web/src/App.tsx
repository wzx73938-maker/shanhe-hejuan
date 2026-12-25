import { useEffect, useRef, useState } from 'react';
import { api } from './api/client';
import { dispatch, getState, useStore } from './store/useStore';
import { buildRegionHash, parseHash, type HashFilters } from './store/hashState';
import { usePersisted } from './store/persist';
import { MapView } from './components/MapView';
import { DetailPanel } from './components/DetailPanel';
import { MeasurePanel } from './components/MeasurePanel';
import { Breadcrumb } from './components/Breadcrumb';
import { ProvinceInfoPanel } from './components/ProvinceInfoPanel';
import { TownInfoPanel } from './components/TownInfoPanel';
import { SearchBox } from './components/SearchBox';
import { TripPanel } from './components/TripPanel';
import { CheckinPanel } from './components/CheckinPanel';
import { useCheckins } from './checkin/store';
import { OfflineBanner } from './components/OfflineBanner';
import { ToastHost } from './components/ToastHost';
import { BootSkeleton } from './components/BootSkeleton';
import { China3DView } from './components/China3DView';
import { toast } from './store/toast';
import { RegionNavigator } from './components/RegionNavigator';
import { MapToolbox, type ToolKey } from './components/MapToolbox';
import { goToNational, navigateToRegion } from './store/regionNavigation';
import { UnionNarrative } from './components/UnionNarrative';
import { CultureBoard, CultureBoardEntry } from './components/CultureBoard';
import { installPanelStack } from './utils/panelStack';

export default function App() {
  const measureMode = useStore((s) => s.measureMode);
  const show3D = useStore((s) => s.show3D);
  const routeMode = useStore((s) => s.routeMode);
  const selectedAttraction = useStore((s) => s.selectedAttraction);
  const selectedProvince = useStore((s) => s.selectedProvince);
  const selectedTown = useStore((s) => s.selectedTown);
  const regionChain = useStore((s) => s.regionChain);
  /** 当前深度（最深一级非"中国"区域），用于让发现面板展示本区域内容 */
  const currentRegion = [...regionChain].reverse().find((r) => r.adcode !== '100000');
  const selectedTags = useStore((s) => s.selectedTags);
  const selectedTypes = useStore((s) => s.selectedTypes);

  const favorites = usePersisted((s) => s.favorites);
  const trip = usePersisted((s) => s.trip);
  const checkins = useCheckins();

  const [isMock, setIsMock] = useState(true);
  const [booting, setBooting] = useState(true);
  const [tripOpen, setTripOpen] = useState(false);
  const [checkinOpen, setCheckinOpen] = useState(false);
  /** 地图工具箱：当前工具与收起态（移动端默认收起，避免挤占地图） */
  const [activeTool, setActiveTool] = useState<ToolKey>('filter');
  const [toolboxCollapsed, setToolboxCollapsed] = useState(() => window.matchMedia('(max-width: 768px)').matches);
  const initRef = useRef(false);
  /**
   * 「这次 store 变化来自 hash 解析，不要再把 hash 写回去」的守卫。
   * 不加它会在 hashchange 里写回等价 hash，虽然 replaceState 不触发事件，
   * 但 measure 模式下 mode 与 measureMode 会互相回灌，导致 URL 与 UI 抖动。
   */
  const skipHashWriteRef = useRef(false);

  useEffect(() => {
    if (selectedAttraction || selectedProvince || selectedTown) setCheckinOpen(false);
  }, [selectedAttraction, selectedProvince, selectedTown]);

  // 点击置顶：点哪个浮动面板，哪个面板就整体提到最上层（含跨 .map-wrap 层叠上下文）
  useEffect(() => {
    installPanelStack();
  }, []);

  useEffect(() => {
    const showFullTripMap = () => {
      if (!window.matchMedia('(max-width: 768px)').matches) return;
      setTripOpen(false);
      setToolboxCollapsed(true);
    };
    window.addEventListener('travelmap:trip-route-focus', showFullTripMap);
    return () => window.removeEventListener('travelmap:trip-route-focus', showFullTripMap);
  }, []);

  // 初始加载（防 StrictMode 双执行）：全国视图，或按 URL hash 恢复深链
  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    restoreFromHash()
      .catch((e) => console.warn('首屏深链恢复失败', e))
      .finally(() => setBooting(false));
    api
      .health()
      .then((h) => setIsMock(h.mock))
      .catch(() => setIsMock(true));
  }, []);

  // 监听 hash 变化（用户切换分享链接/书签时响应）
  useEffect(() => {
    const onHash = () => {
      const parsed = parseHash(window.location.hash);
      if (!parsed) return;
      skipHashWriteRef.current = true;
      applyHashFilters(parsed.filters);
      void navigateToRegion(parsed.adcode).catch((e) => console.warn('地区链接打开失败', e));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // store → URL：筛选 / 测距 / 路线模式变化时同步 hash
  useEffect(() => {
    if (skipHashWriteRef.current) {
      skipHashWriteRef.current = false;
      return;
    }
    if (booting) return;
    const filters: HashFilters = {
      tags: selectedTags,
      types: selectedTypes,
      measure: measureMode ? routeMode : null,
      routeMode,
    };
    const next = buildRegionHash(regionChain.at(-1)?.adcode ?? null, filters);
    if (next === window.location.hash) return;
    // replaceState 而非赋值：连续点筛选标签不该塞满浏览器后退栈
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${next}`);
  }, [selectedTags, selectedTypes, measureMode, routeMode, regionChain, booting]);

  if (booting) return <BootSkeleton />;

  const savedCount = favorites.length + trip.length;
  const checkinCount = new Set(checkins.map((record) => record.landmark.id)).size;
  const prepareSidebar = () => {
    window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'sidebar' }));
    if (window.matchMedia('(max-width: 768px)').matches && getState().measureMode) {
      dispatch({ type: 'SET_MEASURE_MODE', on: false });
    }
    dispatch({ type: 'SELECT_ATTRACTION', attraction: null });
    dispatch({ type: 'SET_PROVINCE', info: null });
    dispatch({ type: 'SET_TOWN', town: null });
  };

  return (
    <div className={`app${show3D ? ' china-3d-on' : ''}`}>
      <OfflineBanner />
      <header className="app-header">
        <div className="brand">
          <span className="brand-icon">🗺️</span>
          <span>旅游地图 · 深度旅行导览</span>
          {isMock && <span className="mock-badge">MOCK 演示模式</span>}
        </div>
        <Breadcrumb />
        <div className="header-actions">
          {/* 专题入口：显隐由 UnionNarrative 的局部 state 管理，经 DOM 事件通信；
              不新增全局 mode，不改动下方任何 hash 同步 / 面板互斥逻辑 */}
          {/* 文化入口已合并：文化地图面板内含「同源对照」，顶部不再单列专题按钮 */}
          <CultureBoardEntry />
          <button
            className="btn-plain"
            onClick={() => {
              const next = !show3D;
              dispatch({ type: 'SET_SHOW_3D', on: next });
              if (!next) return;
              toast.info('地形探索已开启：拖拽旋转、滚轮缩放，使用“切换地区”前往省市');
            }}
            aria-pressed={show3D}
            title="查看真实高程采样地形，支持旋转、俯视与垂直放大"
          >
            🏔 立体地图
          </button>
          <button
            className="btn-plain"
            onClick={() => { prepareSidebar(); setTripOpen(false); setCheckinOpen(false); setActiveTool('discover'); setToolboxCollapsed(false); }}
            aria-pressed={activeTool === 'discover' && !toolboxCollapsed}
            title="编辑精选与区域探索"
          >
            🧭 发现
          </button>
          <button
            className="btn-plain"
            onClick={() => { prepareSidebar(); setCheckinOpen(false); setTripOpen((v) => !v); }}
            aria-pressed={tripOpen}
            title="收藏夹与我的行程"
          >
            🧳 我的旅行
            {savedCount > 0 && <span className="count">{savedCount}</span>}
          </button>
          <button
            className="btn-plain"
            onClick={() => { prepareSidebar(); setTripOpen(false); setCheckinOpen((v) => !v); }}
            aria-pressed={checkinOpen}
            title="独立记录地标到访与附近核验"
          >
            📍 我的打卡
            {checkinCount > 0 && <span className="count">{checkinCount}</span>}
          </button>
        </div>
      </header>

      <main className="app-body">
        <div className="map-wrap">
          <MapView />
          {!show3D && (
            <MapToolbox
              activeTool={activeTool}
              onToolChange={setActiveTool}
              collapsed={toolboxCollapsed}
              onToggle={() => setToolboxCollapsed((v) => !v)}
              regionAdcode={currentRegion?.level === 'province' || currentRegion?.level === 'city' || currentRegion?.level === 'district' ? currentRegion.adcode : undefined}
              regionName={currentRegion?.level === 'city' || currentRegion?.level === 'district' ? currentRegion.name : undefined}
            />
          )}
          {!show3D && <SearchBox />}
          <RegionNavigator />
          {!show3D && measureMode && <MeasurePanel />}
          {show3D && <China3DView />}
        </div>
        {/* 我的旅行优先级低于景点详情：详情是当前操作上下文，不该被侧面板顶掉 */}
        {!selectedAttraction && !checkinOpen && tripOpen && <TripPanel onClose={() => setTripOpen(false)} />}
        {!selectedAttraction && !selectedProvince && !selectedTown && checkinOpen && <CheckinPanel onClose={() => setCheckinOpen(false)} />}
        {selectedAttraction && <DetailPanel />}
        {!selectedAttraction && selectedProvince && <ProvinceInfoPanel />}
        {!selectedAttraction && !selectedProvince && selectedTown && <TownInfoPanel />}
      </main>

      {/* 专题说明条：fixed 浮层，不参与 app-body 的 flex 布局，展开时不重排地图 */}
      <UnionNarrative />
      <CultureBoard />
      <ToastHost />
    </div>
  );
}

/** Restore filters and the complete region atomically from a shared link. */
async function restoreFromHash(): Promise<void> {
  const parsed = parseHash(window.location.hash);
  if (!parsed) { goToNational(); return; }
  applyHashFilters(parsed.filters);
  try { await navigateToRegion(parsed.adcode); }
  catch (error) { console.warn('地区链接打开失败，返回全国', error); goToNational(); }
}

/**
 * 把 hash 里的筛选写回 store。
 *
 * 逐条 TOGGLE 是刻意的：清空后按顺序逐个打开，终态与 URL 完全一致，
 * 避免"先全设再修正"造成的中间态触发一次多余的 marker 渲染。
 */
function applyHashFilters(f: HashFilters): void {
  if (f.tags.length > 0 || getState().selectedTags.length > 0) {
    dispatch({ type: 'CLEAR_TAGS' });
    for (const t of f.tags) dispatch({ type: 'TOGGLE_TAG', tag: t });
  }
  if (f.types.length > 0 || getState().selectedTypes.length > 0) {
    dispatch({ type: 'CLEAR_TYPES' });
    for (const t of f.types) dispatch({ type: 'TOGGLE_TYPE', attractionType: t });
  }
  const mode = f.measure ?? f.routeMode;
  if (mode && mode !== getState().routeMode) {
    dispatch({ type: 'SET_ROUTE_MODE', mode });
  }
  if (Boolean(f.measure) !== getState().measureMode) {
    dispatch({ type: 'SET_MEASURE_MODE', on: Boolean(f.measure) });
  }
}
