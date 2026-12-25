import { useEffect, useRef, useState } from 'react';
import type { AttractionType } from 'travel-map-shared';
import { api } from '../api/client';
import { dispatch, getState, useStore } from '../store/useStore';
import { navigateToRegion } from '../store/regionNavigation';
import { withSharecode } from '../utils/sharecode';
import { TYPE_META } from './constants';
import type { ChinaController, ChinaProvince, DemGrid, LakePoly, RiverLine, SpotMark } from '../three/chinaBlock';
import { recommendedRelief } from '../three/terrainPresentation';
import '../styles/province-3d.css';

// 全国渐进加载与选中地区共用请求；只缓存成功数据，失败后仍可重试。
const demCache = new Map<string, DemGrid>();
const demRequests = new Map<string, Promise<DemGrid | null>>();
let demActiveRequests = 0;
const demWaiters: (() => void)[] = [];
type WaterData = { rivers: RiverLine[]; lakes: LakePoly[] };
let waterCache: WaterData | null = null;
let waterRequest: Promise<WaterData | null> | null = null;

async function fetchJson<T>(path: string): Promise<T> {
  const response = await fetch(withSharecode(path), { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`资料请求失败（${response.status}）`);
  return response.json() as Promise<T>;
}

function validDem(value: DemGrid): boolean {
  return Number.isInteger(value?.n) && value.n >= 2 && value.n <= 1024
    && Array.isArray(value.bbox) && value.bbox.length === 4 && value.bbox.every(Number.isFinite)
    && value.bbox[2] > value.bbox[0] && value.bbox[3] > value.bbox[1]
    && Array.isArray(value.height) && value.height.length >= value.n * value.n
    && value.height.every((height) => height === null || Number.isFinite(height))
    && value.height.some((height) => typeof height === 'number' && Number.isFinite(height));
}

async function fetchDem(adcode: string): Promise<DemGrid> {
  // 地区详情也使用同一并发门，避免全国加载之外再发出额外高程请求。
  await new Promise<void>((resolve) => {
    const acquire = () => { demActiveRequests += 1; resolve(); };
    if (demActiveRequests < 4) acquire();
    else demWaiters.push(acquire);
  });
  try { return await fetchJson<DemGrid>(`/api/geo/dem/${adcode}`); }
  finally { demActiveRequests -= 1; demWaiters.shift()?.(); }
}

function getDem(adcode: string): Promise<DemGrid | null> {
  const cached = demCache.get(adcode);
  if (cached) return Promise.resolve(cached);
  const pending = demRequests.get(adcode);
  if (pending) return pending;
  const request = fetchDem(adcode)
    .then((dem) => {
      if (!validDem(dem)) { console.warn(`高程网格格式不完整 ${adcode}`, { n: dem?.n, bounds: dem?.bbox, length: dem?.height?.length }); return null; }
      demCache.set(adcode, dem);
      return dem;
    })
    .catch((error) => { console.warn(`高程读取失败 ${adcode}`, error); return null; })
    .finally(() => { demRequests.delete(adcode); });
  demRequests.set(adcode, request);
  return request;
}

function getWater(): Promise<WaterData | null> {
  if (waterCache) return Promise.resolve(waterCache);
  if (waterRequest) return waterRequest;
  waterRequest = fetchJson<WaterData>('/api/geo/water')
    .then((data) => {
      const water = { rivers: Array.isArray(data.rivers) ? data.rivers : [], lakes: Array.isArray(data.lakes) ? data.lakes : [] };
      waterCache = water;
      return water;
    })
    .catch(() => null)
    .finally(() => { waterRequest = null; });
  return waterRequest;
}

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch { return false; }
}

export function China3DView() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctrlRef = useRef<ChinaController | null>(null);
  const provincesRef = useRef<ChinaProvince[]>([]);
  const terrainAppliedRef = useRef(new Set<string>());
  const spotsRef = useRef<{ id: string }[]>([]);
  const regionSequence = useRef(0);
  const regionLoadingRef = useRef(false);
  const activeRegionKeyRef = useRef<string | null>(null);
  const activeBoundaryRef = useRef<unknown>(undefined);
  const appliedMapFocusRef = useRef<{ ctrl: ChinaController; request: NonNullable<ReturnType<typeof getState>['mapFocus']> } | null>(null);
  const regionChain = useStore((s) => s.regionChain);
  const regionKey = regionChain.map((region) => region.adcode).join('/');
  const mapFocus = useStore((s) => s.mapFocus);
  const current = [...regionChain].reverse().find((r) => r.adcode !== '100000') ?? null;
  const province = [...regionChain].reverse().find((r) => r.level === 'province') ?? null;
  const mobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [ready, setReady] = useState(false);
  const [sceneError, setSceneError] = useState('');
  const [sceneAttempt, setSceneAttempt] = useState(0);
  const [regionAttempt, setRegionAttempt] = useState(0);
  const [terrainAttempt, setTerrainAttempt] = useState(0);
  const [regionLoading, setRegionLoading] = useState(false);
  const [regionError, setRegionError] = useState('');
  const [regionWarning, setRegionWarning] = useState('');
  const [activeDem, setActiveDem] = useState<DemGrid | null>(null);
  const [national, setNational] = useState({ loaded: 0, completed: 0, total: 0 });
  const [relief, setRelief] = useState(8);
  const [reliefMode, setReliefMode] = useState<'auto' | number>('auto');
  const [cameraNotice, setCameraNotice] = useState('');
  const [view, setView] = useState<'oblique' | 'top'>('oblique');
  const [contours, setContours] = useState(false);
  const [labels, setLabels] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(false);
  const settingsRef = useRef({ relief, reliefMode, view, contours, labels });
  settingsRef.current = { relief, reliefMode, view, contours, labels };

  // 二维中遗留的面板先收起；立体景点仍可点击打开原有详情。
  useEffect(() => {
    dispatch({ type: 'SET_PROVINCE', info: null });
    dispatch({ type: 'SET_TOWN', town: null });
    dispatch({ type: 'SELECT_ATTRACTION', attraction: null });
  }, []);

  function pendingMapFocus(ctrl: ChinaController) {
    const request = getState().mapFocus;
    const applied = appliedMapFocusRef.current;
    return request && !(applied?.ctrl === ctrl && applied.request === request) ? request : null;
  }

  function applyMapFocus(ctrl: ChinaController, request: NonNullable<ReturnType<typeof getState>['mapFocus']>, frame = true) {
    appliedMapFocusRef.current = { ctrl, request };
    if (!frame) return;
    ctrl.resetView();
    setView('oblique');
  }

  // 场景与地区分别加载；重试场景会先销毁旧控制器，不留下双重事件或画布。
  useEffect(() => {
    let alive = true;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const contextLost = (event: Event) => {
      event.preventDefault();
      if (alive) { setReady(false); setSceneError('图形上下文已中断，请重新加载立体地图。'); }
    };
    canvas.addEventListener('webglcontextlost', contextLost);
    setReady(false);
    setSceneError('');
    terrainAppliedRef.current.clear();
    setNational({ loaded: 0, completed: 0, total: 0 });
    (async () => {
      try {
        if (!webglAvailable()) throw new Error('当前浏览器不支持 WebGL，请返回二维地图，或换用支持 WebGL 的浏览器。');
        const [response, { createChinaBlock }, neighbors] = await Promise.all([
          fetchJson<{ items: ChinaProvince[] }>('/api/geo/china-boundaries'),
          import('../three/chinaBlock'),
          api.getNeighbors().then((data) => data.items).catch(() => []),
        ]);
        if (!alive) return;
        const provinces = (response.items ?? []).filter((item) => item.adcode !== '100000');
        if (!provinces.length) throw new Error('行政边界暂未加载，请重试。');
        const ctrl = createChinaBlock({
          canvas, provinces, neighbors, reducedMotion: reduced, mobile,
          onProvinceClick: (adcode) => {
            void navigateToRegion(adcode).catch(() => {
              if (alive) setRegionError('地区切换失败，请重新选择地区。');
            });
          },
          onSpotClick: (index) => { void openSpot(index); },
        });
        const settings = settingsRef.current;
        ctrl.setRelief(settings.relief);
        ctrl.setView(settings.view);
        ctrl.setContours(settings.contours);
        ctrl.setLabels(settings.labels);
        provincesRef.current = provinces;
        ctrlRef.current = ctrl;
        (window as unknown as Record<string, unknown>).__china3d = ctrl;
        setReady(true);
      } catch (error) {
        if (alive) setSceneError(error instanceof Error ? error.message : '立体地图暂时无法加载。');
      }
    })();
    return () => {
      alive = false;
      canvas.removeEventListener('webglcontextlost', contextLost);
      regionSequence.current += 1;
      spotsRef.current = [];
      ctrlRef.current?.dispose();
      ctrlRef.current = null;
      delete (window as unknown as Record<string, unknown>).__china3d;
    };
    // 初始化时读取最新设置；视角控件直接操作当前控制器。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneAttempt]);

  // 最多四个高程请求并发，全国地形渐进出现；选中省份复用同一份请求和缓存。
  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ready || !ctrl) return;
    let alive = true;
    let cursor = 0, loaded = 0, completed = 0;
    const provinces = provincesRef.current;
    setNational({ loaded: 0, completed: 0, total: provinces.length });
    const worker = async () => {
      while (alive && cursor < provinces.length) {
        const item = provinces[cursor++];
        if (terrainAppliedRef.current.has(item.adcode)) {
          loaded += 1;
          completed += 1;
          setNational({ loaded, completed, total: provinces.length });
          continue;
        }
        const dem = await getDem(item.adcode);
        if (!alive || ctrlRef.current !== ctrl) return;
        if (dem) {
          try {
            ctrl.setTerrain(item.adcode, dem);
            terrainAppliedRef.current.add(item.adcode);
            loaded += 1;
          }
          catch (error) { console.warn(`地形网格建立失败 ${item.adcode}`, error); }
        }
        completed += 1;
        setNational({ loaded, completed, total: provinces.length });
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, provinces.length) }, () => worker()));
    return () => { alive = false; };
  }, [ready, terrainAttempt]);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ready || !ctrl) return;
    let alive = true;
    const sequence = ++regionSequence.current;
    const stillCurrent = () => alive && regionSequence.current === sequence && ctrlRef.current === ctrl
      && getState().regionChain.map((region) => region.adcode).join('/') === regionKey;
    regionLoadingRef.current = Boolean(current);
    activeRegionKeyRef.current = null;
    // 先清空旧区域，失败时也不会显示上一地区的图钉和地形。
    // 等新边界就绪后只移动一次镜头；实际回到全国时仍正常复位。
    const interaction = ctrl.interactionVersion();
    const initialFocus = pendingMapFocus(ctrl);
    ctrl.setActive(null, { frame: !current && !initialFocus });
    spotsRef.current = [];
    activeBoundaryRef.current = undefined;
    setActiveDem(null);
    setCameraNotice('');
    setRegionError('');
    setRegionWarning('');
    setRegionLoading(Boolean(current));
    if (!current) {
      if (settingsRef.current.reliefMode === 'auto') {
        settingsRef.current.relief = 8;
        setRelief(8);
        ctrl.setRelief(8);
      }
      activeRegionKeyRef.current = regionKey;
      if (initialFocus) applyMapFocus(ctrl, initialFocus);
      return () => { alive = false; };
    }
    const region = current;
    (async () => {
      try {
        const [boundaryResponse, markerResult, water, dem] = await Promise.all([
          api.getBoundary(region.adcode),
          api.getAttractions({ regionAdcode: region.adcode }).then((data) => ({ data, available: true }))
            .catch(() => ({ data: { items: [] }, available: false })),
          getWater(),
          province ? getDem(province.adcode) : Promise.resolve(null),
        ]);
        if (!stillCurrent()) return;
        const boundary = boundaryResponse.boundary as { coordinates?: unknown; geometry?: { coordinates?: unknown } };
        const coords = boundary?.coordinates ?? boundary?.geometry?.coordinates ?? boundary;
        if (!Array.isArray(coords) || !coords.length) throw new Error('该地区暂缺可用边界。');
        const markers = markerResult.data.items.filter((item) => Array.isArray(item.location));
        const classicIds = new Set([...markers]
          .sort((a, b) => Number(b.type === '5A') - Number(a.type === '5A'))
          .slice(0, 12).map((item) => item.id));
        const spots: SpotMark[] = markers.map((item) => ({
          id: item.id, name: item.name, location: item.location, type: item.type,
          color: TYPE_META[item.type as AttractionType]?.color ?? '#e8b568',
          classic: classicIds.has(item.id),
        }));
        // 市县直接使用原省域网格，渲染器依 DEM bbox 按经纬度采样；不伪造更多细节。
        const focus = pendingMapFocus(ctrl);
        const shouldFrame = ctrl.interactionVersion() === interaction;
        activeBoundaryRef.current = coords;
        if (settingsRef.current.reliefMode === 'auto') {
          const nextRelief = recommendedRelief(dem ?? undefined, coords);
          settingsRef.current.relief = nextRelief;
          setRelief(nextRelief);
          ctrl.setRelief(nextRelief);
        }
        ctrl.setActive({
          adcode: region.adcode, name: region.name, center: region.center, level: region.level,
          boundary: coords, dem: dem ?? undefined, spots,
          rivers: water?.rivers ?? [], lakes: water?.lakes ?? [],
        }, { frame: !focus && shouldFrame });
        activeRegionKeyRef.current = regionKey;
        regionLoadingRef.current = false;
        // 加载期间手动操作优先；晚到的聚焦请求只消费，不把镜头拉回。
        if (focus) applyMapFocus(ctrl, focus, shouldFrame);
        spotsRef.current = spots.map((spot) => ({ id: spot.id }));
        setActiveDem(dem);
        const warnings: string[] = [];
        if (!dem) warnings.push('该地区高程暂缺，保留平面边界');
        if (!markerResult.available) warnings.push('景点资料暂未加载');
        if (!water) warnings.push('河湖图层暂未加载');
        setRegionWarning(warnings.join('；'));
      } catch (error) {
        if (stillCurrent()) {
          ctrl.setActive(null, { frame: false });
          spotsRef.current = [];
          setRegionError(error instanceof Error ? error.message : '该地区暂时无法加载。');
        }
      } finally {
        if (stillCurrent()) { regionLoadingRef.current = false; setRegionLoading(false); }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, regionKey, current?.adcode, province?.adcode, regionAttempt]);

  async function openSpot(index: number) {
    const spot = spotsRef.current[index];
    const sequence = regionSequence.current;
    if (!spot) return;
    ctrlRef.current?.focusSpot(index);
    try {
      const detail = await api.getAttraction(spot.id);
      if (regionSequence.current === sequence && getState().show3D) dispatch({ type: 'SELECT_ATTRACTION', attraction: detail });
    } catch {
      if (regionSequence.current === sequence) setRegionWarning('景点详情暂未加载，可稍后再点图钉。');
    }
  }

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!mapFocus || !ready || !ctrl || regionLoadingRef.current || activeRegionKeyRef.current !== regionKey
      || getState().regionChain.map((region) => region.adcode).join('/') !== regionKey) return;
    const focus = pendingMapFocus(ctrl);
    if (focus && focus === mapFocus) applyMapFocus(ctrl, focus);
  }, [mapFocus, ready, regionKey]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !(event.target instanceof HTMLInputElement) && !document.querySelector('.region-navigation[data-open="true"]')) dispatch({ type: 'SET_SHOW_3D', on: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const nationalLoading = national.completed < national.total;
  const missing = national.total - national.loaded;
  const regionName = current?.name ?? '全国';
  const leave = () => dispatch({ type: 'SET_SHOW_3D', on: false });
  function changeView(next: 'oblique' | 'top') {
    setView(next);
    ctrlRef.current?.setView(next);
  }

  function changeRelief(next: 'auto' | number) {
    const value = next === 'auto' ? recommendedRelief(activeDem ?? undefined, activeBoundaryRef.current) : next;
    settingsRef.current = { ...settingsRef.current, relief: value, reliefMode: next };
    setReliefMode(next);
    setRelief(value);
    ctrlRef.current?.setRelief(value);
  }

  function focusNearestSpot() {
    const focused = ctrlRef.current?.focusNearestSpot();
    setCameraNotice(focused ? '' : '当前地区暂无可聚焦景点，请先选择省、市或县。');
    if (focused) setView('oblique');
  }

  return (
    <div className="china-3d-layer" aria-busy={!ready && !sceneError}>
      <canvas ref={canvasRef} className="china-3d-canvas" aria-label="中国立体地形，拖拽旋转，滚轮缩放，点击省份查看地区" />

      <div className="china-3d-bar">
        <div className="china-3d-heading">
          <span className="china-3d-kicker">地形探索 <span>3D</span></span>
          <strong className="china-3d-title">{regionName}</strong>
          <span className="china-3d-hint">拖拽旋转 · 滚轮缩放 · 点省份与景点探索</span>
        </div>
        <button className="china-3d-return" onClick={leave}>← 返回二维</button>
      </div>

      {ready && <div className="china-3d-progress" role="status">
        <span className={`china-3d-dot${nationalLoading ? ' is-loading' : ''}`} />
        <span>{nationalLoading ? `全国高程加载中 ${national.completed}/${national.total}` : `全国高程 ${national.loaded}/${national.total} 地区`}</span>
        {!nationalLoading && missing > 0 && <button onClick={() => setTerrainAttempt((value) => value + 1)}>补载</button>}
      </div>}

      {(!ready || regionLoading || sceneError || regionError) && <div className={`china-3d-message${sceneError || regionError ? ' is-error' : ''}`} role={sceneError || regionError ? 'alert' : 'status'}>
        {!sceneError && !regionError && <span className="china-3d-spinner" aria-hidden="true" />}
        <strong>{sceneError ? '立体地图暂不可用' : regionError ? `${regionName}加载未完成` : regionLoading ? `正在读取${regionName}` : '正在准备立体地图'}</strong>
        <p>{sceneError || regionError || (regionLoading ? '加载边界、高程与景点资料…' : '正在建立地形场景…')}</p>
        {(sceneError || regionError) && <div className="china-3d-message-actions">
          <button onClick={() => sceneError ? setSceneAttempt((value) => value + 1) : setRegionAttempt((value) => value + 1)}>重新加载</button>
          <button onClick={leave}>返回二维</button>
        </div>}
      </div>}

      {ready && regionWarning && !regionLoading && !regionError && <div className="china-3d-warning" role="status">
        <span>{regionWarning}</span>
        <button onClick={() => setRegionAttempt((value) => value + 1)}>重试</button>
      </div>}

      <div className="china-3d-bottom">
      <details className="china-3d-controls" open={controlsOpen} onToggle={(event) => setControlsOpen(event.currentTarget.open)}>
        <summary><span>视角与图层</span><span className="china-3d-controls-chevron" aria-hidden="true">⌃</span></summary>
        <div className="china-3d-controls-body">
          <div className="china-3d-framing" role="group" aria-label="镜头入口">
            <button disabled={!ready || regionLoading} onClick={() => { ctrlRef.current?.resetView(); setView('oblique'); setCameraNotice(''); }}>看全地区</button>
            <button disabled={!ready || regionLoading} onClick={focusNearestSpot}>景点近景</button>
          </div>
          {cameraNotice && <p className="china-3d-camera-notice" role="status">{cameraNotice}</p>}
          <div className="china-3d-segment" role="group" aria-label="地形视角">
            <button disabled={!ready} aria-pressed={view === 'oblique'} onClick={() => changeView('oblique')}>倾斜</button>
            <button disabled={!ready} aria-pressed={view === 'top'} onClick={() => changeView('top')}>俯视</button>
          </div>
          <div className="china-3d-zoom" role="group" aria-label="地图缩放">
            <button disabled={!ready} title="放大" aria-label="放大地图" onClick={() => ctrlRef.current?.zoom(0.8)}>＋</button>
            <button disabled={!ready} title="缩小" aria-label="缩小地图" onClick={() => ctrlRef.current?.zoom(1.25)}>−</button>
          </div>
          <label className="china-3d-relief">垂直放大
            <select disabled={!ready} aria-label="垂直放大倍数" value={reliefMode} onChange={(event) => changeRelief(event.target.value === 'auto' ? 'auto' : Number(event.target.value))}>
              <option value="auto">自动适配</option>
              <option value={1}>×1 真实比例</option>
              <option value={4}>×4 轻度起伏</option>
              <option value={6}>×6 适度起伏</option>
              <option value={8}>×8 地形观察</option>
              <option value={20}>×20 地形观察</option>
              <option value={40}>×40 增强起伏</option>
            </select>
          </label>
          <div className="china-3d-switches">
            <label><input type="checkbox" disabled={!ready} checked={contours} onChange={(event) => {
              setContours(event.target.checked);
              ctrlRef.current?.setContours(event.target.checked);
            }} />等高线</label>
            <label><input type="checkbox" disabled={!ready} checked={labels} onChange={(event) => {
              setLabels(event.target.checked);
              ctrlRef.current?.setLabels(event.target.checked);
            }} />地名</label>
          </div>
        </div>
      </details>

      <aside className="china-3d-legend" aria-label="高程图例与数据说明">
        <div className="china-3d-legend-heading"><strong>地表海拔</strong><span>{reliefMode === 'auto' ? '自动 · ' : ''}垂直 ×{relief}</span></div>
        <div className="china-3d-height-ramp" />
        <div className="china-3d-height-ticks"><span>0</span><span>1,000</span><span>3,000</span><span>6,000 m</span></div>
        <details className="china-3d-data-details">
          <summary>数据与说明</summary>
          <div className="china-3d-data-body">
        <p className="china-3d-source">高程：AWS Terrain Tiles · SRTM/GMTED 派生</p>
        <p className="china-3d-sampling">{current
          ? (regionLoading ? '正在读取当前地区采样网格…' : activeDem ? `${activeDem.n} × ${activeDem.n} 省域采样网格${current.level !== 'province' ? ' · 市县沿用省域高程' : ''}` : '当前地区高程暂缺，以平面显示')
          : !nationalLoading && missing > 0 ? `${missing} 个地区暂无高程，以平面显示` : '各省采样网格渐进加载，细节随原始采样范围而异'}</p>
        <p className="china-3d-note">采样地形，非实景影像；放大不增加地貌细节 · 非测绘成果</p>
        <p className="china-3d-note">周边灰绿色陆地为平面参照，不含高程</p>
          </div>
        </details>
      </aside>
      </div>
    </div>
  );
}

