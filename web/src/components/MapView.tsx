import { useEffect, useRef, useState } from 'react';
import type { AttractionMarker, Region } from 'travel-map-shared';
import { api } from '../api/client';
import { dispatch, useStore, getCurrentRegion, currentLevel, getState } from '../store/useStore';
import type { BoundaryFeature, MapEngine } from '../map/types';
import { createAmapEngine } from '../map/amapEngine';
import { createLeafletEngine } from '../map/leafletEngine';
import { captureRegionRender } from '../map/regionRenderGuard';
import { TAG_LABELS, TYPE_META, MAX_POINT_AREAS_PER_DISTRICT } from './constants';
import { captureRegionNavigation, enterChildRegion } from '../store/regionNavigation';
import { navigationChildren } from '../store/regionNavigationCore';
import { toast } from '../store/toast';
import { clearTripRoute, focusTripRoute } from '../store/tripRouteActions';

/** haversine 直线距离（公里） */
function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLng = ((b[0] - a[0]) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[1] * Math.PI) / 180) * Math.cos((b[1] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

function fmtDist(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)}m` : km < 100 ? `${km.toFixed(1)}km` : `${Math.round(km)}km`;
}

/** 悬停富提示：名称 + 等级 + 标签 + 最近的两个景点及距离（帮助规划出行时感知分布） */
function buildAttractionTip(m: AttractionMarker, all: AttractionMarker[]): string {
  const meta = TYPE_META[m.type] ?? TYPE_META['4A'];
  const tags = m.tags.map((t) => TAG_LABELS[t]).filter(Boolean).join(' · ');
  const near = all
    .filter((x) => x.id !== m.id)
    .map((x) => ({ x, d: haversineKm(m.location, x.location) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 2);
  const nearHtml = near
    .map((n) => `<div class="near-item"><span>📍 ${n.x.name}</span><span>${fmtDist(n.d)}</span></div>`)
    .join('');
  return `<div class="attr-tip">` +
    `<div class="attr-tip-title"><span class="attr-tip-badge" style="--c:${meta.color}">${meta.icon}</span>${m.name}</div>` +
    `<div class="attr-tip-tags">${meta.label}${tags ? ` · ${tags}` : ''}</div>` +
    (near.length > 0 ? `<div class="attr-tip-near">${nearHtml}</div>` : '') +
    `</div>`;
}

/**
 * 地图视图 —— 负责引擎初始化、行政下钻、边界渲染、景点标注、测距。
 * 选择引擎：有高德 JS key → AMap（真实模式）；否则 → Leaflet（mock 模式）。
 */

const ZOOM_BY_LEVEL: Record<string, number> = {
  country: 4,
  province: 7,
  city: 9,
  district: 11,
  town: 12.5,
  village: 14,
};

export function MapView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<MapEngine | null>(null);
  const boundaryRef = useRef<ReturnType<MapEngine['addBoundaryLayer']> | null>(null);
  const outlineRef = useRef<ReturnType<MapEngine['drawRegionOutline']> | null>(null);
  const markerRefs = useRef<ReturnType<MapEngine['addMarkers']>>([]);
  const routeRef = useRef<ReturnType<MapEngine['drawRoute']> | null>(null);
  const measureLineRef = useRef<ReturnType<MapEngine['drawMeasureLine']> | null>(null);
  const villageRefs = useRef<ReturnType<MapEngine['drawPointArea']>[]>([]);
  /** 邻国衬托层（仅国家视图） */
  const neighborLayerRef = useRef<{ remove: () => void } | null>(null);

  const regionChain = useStore((s) => s.regionChain);
  const selectedTags = useStore((s) => s.selectedTags);
  const selectedTypes = useStore((s) => s.selectedTypes);
  const measureMode = useStore((s) => s.measureMode);
  const measurePoints = useStore((s) => s.measurePoints);
  const routeResult = useStore((s) => s.routeResult);
  const tripRoute = useStore((s) => s.tripRoute);
  const mapFocus = useStore((s) => s.mapFocus);
  const [engineReady, setEngineReady] = useState(false);


  const [loadingRegion, setLoadingRegion] = useState<string | null>(null);
  /** 渲染代际令牌：每次下钻/返回递增，过期异步渲染一律丢弃（修复退出后图层错乱、显示不完全） */
  const renderSeqRef = useRef(0);
  const markerSeqRef = useRef(0);
  const detailSeqRef = useRef(0);

  // ---- 引擎初始化（一次性） ----
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    // A development hot reload can recreate the engine while this state is
    // still true. Force a fresh ready transition so region layers are redrawn.
    setEngineReady(false);
    let cancelled = false;
    let engine: MapEngine | null = null;

    (async () => {
      try {
        const health = await api.health();
        if (cancelled) return;
        // 高德 JS API key（官方设计前端可见），供 amapEngine 加载
        if (health.amapJsKey) {
          (window as unknown as Record<string, unknown>).__AMAP_JS_KEY__ = health.amapJsKey;
        }
        engine = health.amapJsAvailable
          ? await createAmapEngine({
              container: el,
              center: [104.2, 35.9],
              zoom: 4,
              onRegionClick: (r: Region) => handleRegionClick(r),
              onAttractionClick: (m: AttractionMarker) => handleAttractionClick(m),
              onMapClick: (lngLat) => handleMapClick(lngLat),
            })
          : await createLeafletEngine({
              container: el,
              center: [104.2, 35.9],
              zoom: 4,
              onRegionClick: (r: Region) => handleRegionClick(r),
              onAttractionClick: (m: AttractionMarker) => handleAttractionClick(m),
              onMapClick: (lngLat) => handleMapClick(lngLat),
            });
        if (cancelled) {
          engine.destroy();
          return;
        }
        engineRef.current = engine;
        engine.setMeasureMode(false);
        setEngineReady(true);
      } catch (e) {
        console.error('地图引擎初始化失败', e);
      }
    })();

    return () => {
      cancelled = true;
      renderSeqRef.current++;
      markerSeqRef.current++;
      detailSeqRef.current++;
      engineRef.current?.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- 当前区域下钻：加载子级 + 边界 + 景点 ----
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engineReady) return;
    const current = getCurrentRegion();
    const seq = ++renderSeqRef.current;
    // An unresolved navigation invalidates old detail requests, but the current region must
    // finish drawing if that navigation fails. A committed region change invalidates this render.
    const { stale, canAdjustViewport } = captureRegionRender(getState, () => seq === renderSeqRef.current);

    setLoadingRegion(current?.name ?? '全国');
    const run = async () => {
      if (!current || current.level === 'country') {
        // 返回"全国"：渲染全国省级边界 + 全国景点（修复 RESET 后空白）
        await renderNationalView(engine, stale, canAdjustViewport);
        return;
      }

      const level = currentLevel();
      // 下钻定位：不在此处 setCenter，改由各分支在渲染完成后定位——
      // 有子级边界时用 fitBounds 贴合实际范围（比中心点更准），无边界时 setCenter。
      // 全国视图由 renderNationalView 内部固定中心。

      if (level === 'village') {
        // 村级：叶节点，仅渲染村内景点
        clearRegionLayers();
        if (canAdjustViewport()) engine.setCenter(current.center, ZOOM_BY_LEVEL.village ?? 14);
      } else if (level === 'town') {
        // 乡镇级：子级为村（点状范围圈）
        const villages = (await api.getVillages(current.adcode)).items;
        if (stale()) return;
        clearRegionLayers();
        for (const v of villages) {
          const handle = engine.drawPointArea(v, () => {
            enterChildRegion({
              adcode: v.adcode, name: v.name, level: 'village',
              parentAdcode: current.adcode, center: v.center,
            });
          });
          villageRefs.current.push(handle);
        }
        if (canAdjustViewport()) engine.setCenter(current.center, ZOOM_BY_LEVEL.town ?? 13);
      } else {
        // 省/市/区县：子级为边界（省→市→区县），区县子级为乡镇（点状范围圈）
        // 自身边界与子级列表并行；旧图层一直保留到新几何数据准备完成。
        const boundaryRequest = api.getBoundary(current.adcode)
          .then((result) => result.boundary).catch(() => null);
        const childResp = await api.getChildren(current.adcode);
        if (stale()) return;
        const children = navigationChildren(current, childResp);
        // 用服务端权威标记 pointOnly 判定渲染分支，而非猜测 items[0].level
        if (children.length > 0 && childResp.pointOnly) {
          // 区县级：子级为乡镇。
          // 乡镇无真实边界（DataV 不提供），用服务端按中心点生成的
          // Voronoi 示意范围渲染多边形 —— 相邻乡镇共享边界，视觉上是一片
          // 连续的区域划分，比半径 3km 的圆圈互相重叠清晰得多。
          // 拉取乡镇示意范围。失败时回退到圆圈（旧行为），保证地图始终可用。
          const [areas, boundary] = await Promise.all([
            api.getTownAreas(current.adcode).catch(() => null),
            boundaryRequest,
          ]);
          if (stale()) return;
          clearRegionLayers();
          const coords = extractCoords(boundary);
          if (coords) {
            outlineRef.current = engine.drawRegionOutline(coords, { color: '#ff7a3d', weight: 3 });
          }

          if (areas && areas.items.length > 0) {
            // 渲染 Voronoi 多边形图层。ring 是闭合环，直接作为 Polygon 坐标。
            // 点击回调已在引擎侧统一走 options.onRegionClick（见下方 engineRef
            // 初始化处按 level 分流），此处只需保证多边形能被点中。
            boundaryRef.current = engine.addBoundaryLayer(
              areas.items.map((c) => ({
                adcode: c.adcode,
                name: c.name,
                parentAdcode: current.adcode,
                level: 'town' as const,
                coordinates: [c.ring],
                center: c.center,
              })),
            );
          } else {
            // 回退：沿用圆圈表达
            const ranked = [...children].sort(
              (a, b) =>
                haversineKm(current.center, a.center) - haversineKm(current.center, b.center),
            );
            const withCircle = new Set(
              ranked.slice(0, MAX_POINT_AREAS_PER_DISTRICT).map((t) => t.adcode),
            );
            for (const t of children) {
              const handle = engine.drawPointArea(
                {
                  adcode: t.adcode,
                  name: t.name,
                  center: t.center,
                  radiusMeters: t.radiusMeters ?? 2500,
                },
                () => {
                  handleRegionClick({ ...t, level: 'town', parentAdcode: current.adcode });
                },
                { withCircle: withCircle.has(t.adcode) },
              );
              villageRefs.current.push(handle);
            }
          }

          if (canAdjustViewport()) {
            const bounds = coords ? computeBounds([coords]) : null;
            if (bounds) engine.fitBounds(bounds, 36);
            else engine.setCenter(current.center, ZOOM_BY_LEVEL.district ?? 12.5);
          }
        } else {
          await renderRegionLayer(engine, current, children, boundaryRequest, stale, canAdjustViewport);
          if (stale()) return;
        }
      }
    };

    run().catch((error: Error) => {
      if (!stale()) {
        if (current && canAdjustViewport()) engine.setCenter(current.center, ZOOM_BY_LEVEL[current.level] ?? 7);
        toast.err(error.message || '地区加载失败，请重新选择地区');
      }
    }).finally(() => {
      if (!stale()) setLoadingRegion(null);
    });
    return () => { renderSeqRef.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionChain, engineReady]);

  // ---- 地区与筛选变化：景点独立并行加载，不阻塞边界或相机动画 ----
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engineReady) return;
    const seq = renderSeqRef.current;
    renderMarkers(engine, undefined, () => seq !== renderSeqRef.current).catch((error: Error) => {
      if (seq === renderSeqRef.current) toast.err(error.message || '景点加载失败');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionChain, selectedTags, selectedTypes, engineReady]);

  // ---- 测距模式开关 ----
  useEffect(() => {
    engineRef.current?.setMeasureMode(measureMode);
  }, [measureMode]);

  // ---- 测距两点变化 → 画连线（路线计算在 MeasurePanel 中完成） ----
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    measureLineRef.current?.remove();
    measureLineRef.current = null;

    const [a, b] = measurePoints;
    if (a && b && a.location && b.location) {
      measureLineRef.current = engine.drawMeasureLine(a.location, b.location);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measurePoints]);

  // ---- 测距路线结果 → 绘制轨迹 polyline ----
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    routeRef.current?.remove();
    routeRef.current = null;

    if (routeResult?.polyline) {
      const coords = parsePolyline(routeResult.polyline);
      if (coords.length >= 2) {
        routeRef.current = engine.drawRoute(coords);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeResult]);

  // Multi-stop trips own their layers, so two-point measurement never removes them.
  useEffect(() => {
    const engine = engineRef.current;
    const plan = tripRoute?.status === 'ready' ? tripRoute.plan : null;
    if (!engine || !engineReady || !plan) return;
    const lines = plan.legs.map(leg => engine.drawRoute(leg.coordinates, { color: '#1762e8', dashed: leg.approximate }));
    const stops = engine.drawTripStops(plan.stops);
    return () => { lines.forEach(line => line.remove()); stops.remove(); };
  }, [tripRoute?.plan, engineReady]);

  /**
   * 响应路线推荐面板的「聚焦某一站」请求。
   * 每次请求都会生成新对象，因此同坐标重复点击、切换地区后序号重置，
   * 以及引擎晚于搜索结果就绪时，均能触发定位。
   */
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engineReady || !mapFocus) return;
    if (mapFocus.bounds) {
      const mapRect = containerRef.current?.getBoundingClientRect();
      const panel = document.querySelector('.trip-panel')?.getBoundingClientRect();
      const insets = { top: 116, right: 48, bottom: 60, left: 48 };
      const narrow = window.matchMedia('(max-width: 768px)').matches;
      if (narrow) { insets.top = 170; insets.left = insets.right = 28; }
      if (mapRect && panel) {
        if (narrow) {
          insets.bottom = Math.max(60, Math.ceil(mapRect.bottom - panel.top) + 16);
        } else insets.right = Math.max(48, Math.ceil(mapRect.right - panel.left) + 28);
      }
      // Insets already include marker clearance. Keep a usable viewport even on short screens.
      if (mapRect) {
        const fitInsets = (start: 'top' | 'left', end: 'bottom' | 'right', size: number) => {
          if (!(size > 0)) return;
          const total = insets[start] + insets[end];
          const budget = Math.max(0, size - Math.min(140, size * 0.4));
          if (total > budget) {
            insets[start] = Math.floor(insets[start] * budget / total);
            insets[end] = Math.floor(insets[end] * budget / total);
          }
        };
        fitInsets('left', 'right', mapRect.width);
        fitInsets('top', 'bottom', mapRect.height);
      }
      engine.fitBounds(mapFocus.bounds, 0, insets);
    } else engine.setCenter(mapFocus.center, mapFocus.zoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapFocus, engineReady]);

/** 计算一组 GeoJSON 坐标的外接矩形 [[minLng,minLat],[maxLng,maxLat]]（支持 Polygon/MultiPolygon） */
function computeBounds(coordsList: unknown[]): [[number, number], [number, number]] | null {
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  const walk = (c: unknown) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      if (c[0] < minLng) minLng = c[0];
      if (c[0] > maxLng) maxLng = c[0];
      if (c[1] < minLat) minLat = c[1];
      if (c[1] > maxLat) maxLat = c[1];
    } else {
      for (const item of c) walk(item);
    }
  };
  for (const coords of coordsList) walk(coords);
  if (minLng === Infinity) return null;
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

  // 只在目标几何数据就绪后交换图层，同一帧完成移除与绘制，等待期间保留地图。
  function clearRegionLayers() {
    boundaryRef.current?.remove();
    boundaryRef.current = null;
    outlineRef.current?.remove();
    outlineRef.current = null;
    neighborLayerRef.current?.remove();
    neighborLayerRef.current = null;
    villageRefs.current.forEach((area) => area.remove());
    villageRefs.current = [];
  }

  async function loadBoundaryFeatures(children: Region[], parentAdcode: string): Promise<BoundaryFeature[]> {
    return (
      await Promise.all(
        children
          // 南海诸岛等特殊 adcode 无独立边界，跳过
          .filter((child) => /^\d+$/.test(child.adcode))
          .map(async (child) => {
            try {
              const { boundary } = await api.getBoundary(child.adcode);
              const coords = extractCoords(boundary);
              return coords
                ? {
                    adcode: child.adcode,
                    name: child.name,
                    parentAdcode,
                    level: child.level,
                    coordinates: coords,
                    center: child.center,
                  }
                : null;
            } catch {
              return null;
            }
          }),
      )
    ).filter((f): f is NonNullable<typeof f> => f !== null);
  }

  async function renderRegionLayer(
    engine: MapEngine, current: Region, children: Region[], boundaryRequest: Promise<unknown>,
    stale: () => boolean, canAdjustViewport: () => boolean,
  ) {
    const [features, boundary] = await Promise.all([
      loadBoundaryFeatures(children, current.adcode), boundaryRequest,
    ]);
    if (stale()) return;
    clearRegionLayers();
    const coords = extractCoords(boundary);
    if (coords) {
      outlineRef.current = engine.drawRegionOutline(coords, { color: '#ff7a3d', weight: 4 });
    }
    boundaryRef.current = engine.addBoundaryLayer(features);
    if (!canAdjustViewport()) return;
    // 优先自身边界，少数子级缺失时也不会缩放到局部；每次切层仅发起一次视角移动。
    const bounds = computeBounds(coords ? [coords] : features.map((feature) => feature.coordinates));
    if (bounds) engine.fitBounds(bounds, 36);
    else engine.setCenter(current.center, ZOOM_BY_LEVEL[current.level] ?? 8);
  }

  /** 全国视图：省级边界 + 全国景点（RESET 返回全国时调用） */
  async function renderNationalView(engine: MapEngine, stale: () => boolean, canAdjustViewport: () => boolean) {
    const [features, neighbors] = await Promise.all([
      api.getProvinces().then(({ items }) => loadBoundaryFeatures(items, '100000')),
      api.getNeighbors().then(({ items }) => items).catch(() => []),
    ]);
    if (stale()) return;
    clearRegionLayers();
    if (neighbors.length && engine.drawNeighborLayer) {
      neighborLayerRef.current = engine.drawNeighborLayer(neighbors);
    }
    boundaryRef.current = engine.addBoundaryLayer(features);
    if (canAdjustViewport()) engine.setCenter([104.2, 35.9], 4);
  }

  async function renderMarkers(engine: MapEngine, nationalAdcode?: string, stale?: () => boolean) {
    const current = nationalAdcode ? null : getCurrentRegion();
    const regionAdcode = nationalAdcode ?? current?.adcode ?? '100000';
    const seq = ++markerSeqRef.current;
    const chain = getState().regionChain;
    const filters = getState();

    const { items } = await api.getAttractions({
      regionAdcode,
      types: filters.selectedTypes.length > 0 ? filters.selectedTypes : undefined,
      tags: filters.selectedTags.length > 0 ? filters.selectedTags : undefined,
    });
    // 数据返回后若已过期（用户又下钻/返回），丢弃，避免旧图层覆盖新图层
    if (stale?.() || seq !== markerSeqRef.current || getState().regionChain !== chain) return;
    markerRefs.current.forEach((m) => m.remove());
    markerRefs.current = [];
    markerRefs.current = engine.addMarkers(items, { tooltipFor: (m) => buildAttractionTip(m, items) });
  }

  function handleRegionClick(r: Region) {
    if (getCurrentRegion()?.adcode === r.adcode) return;
    if (!enterChildRegion(r)) return;
    const stillCurrent = captureRegionNavigation();
    if (r.level === 'province') {
      api.getProvinceInfo(r.adcode).then((info) => {
        if (stillCurrent()) dispatch({ type: 'SET_PROVINCE', info });
      }).catch(() => undefined);
    } else if (r.level === 'town') {
      api.getTownProfile(r.adcode).then((town) => {
        if (stillCurrent()) dispatch({ type: 'SET_TOWN', town });
      }).catch(() => undefined);
    }
  }

  function handleMapClick(lngLat?: [number, number]) {
    // 测距模式下点击地图空白 → 自由落测量点；否则清空
    if (getState().measureMode && lngLat) {
      dispatch({ type: 'PLACE_MEASURE_POINT', lngLat });
    } else {
      dispatch({ type: 'CLEAR_MEASURE_POINTS' });
    }
  }

  function handleAttractionClick(m: AttractionMarker) {
    // 注意：此回调在引擎创建时绑定，闭包捕获的 measureMode 是旧值。
    // 必须用 getState() 读取最新状态，而非闭包变量。
    if (getState().measureMode) {
      // 测距模式：填充未占用的点位
      const { measurePoints: pts } = getState();
      if (!pts[0]) {
        dispatch({ type: 'SET_MEASURE_POINT', index: 0, attraction: m });
      } else if (!pts[1]) {
        dispatch({ type: 'SET_MEASURE_POINT', index: 1, attraction: m });
      }
      return;
    }
    // 详情
    const request = ++detailSeqRef.current;
    const stillCurrent = captureRegionNavigation();
    api.getAttraction(m.id).then((detail) => {
      if (request === detailSeqRef.current && stillCurrent()) {
        if (window.matchMedia('(max-width: 768px)').matches) {
          window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'detail' }));
        }
        dispatch({ type: 'SELECT_ATTRACTION', attraction: detail });
      }
    }).catch((error: Error) => {
      if (request === detailSeqRef.current && stillCurrent()) toast.err(error.message || '景点详情加载失败');
    });
  }

  return (
    <>
      <div ref={containerRef} id="map" className="map-host" />
      <div className="map-toolbar" role="toolbar" aria-label="地图工具">
        <button
          className={`btn btn-measure${measureMode ? ' active' : ''}`}
          onClick={() => {
            window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'measure' }));
            dispatch({ type: 'SET_MEASURE_MODE', on: !measureMode });
          }}
          aria-pressed={measureMode}
        >
          {measureMode ? '📍 测距中 · 点选两景点' : '📏 开启测距'}
        </button>
      </div>
      <div className="map-navigation-hint" role="status" aria-live="polite">
        {loadingRegion ? `正在切换到${loadingRegion}…` : '滚轮自由缩放 · 点击进入地区'}
      </div>
      {tripRoute?.status === 'ready' && tripRoute.plan && (
        <div className="trip-map-status" aria-label="地图行程路线" hidden={getState().show3D}>
          <span><b>{tripRoute.plan.stops.length} 站路线</b> · {tripRoute.plan.approximate ? '虚线为示意连线' : '道路规划路线'}</span>
          <button type="button" onClick={focusTripRoute}>查看全程</button>
          <button type="button" onClick={clearTripRoute}>清除</button>
        </div>
      )}
    </>
  );
}

/** 从后端 boundary 响应提取坐标（支持 GeoJSON Feature / FeatureCollection / 原始对象） */
function extractCoords(b: unknown): unknown | null {
  if (!b || typeof b !== 'object') return null;
  const obj = b as Record<string, unknown>;
  if (obj.type === 'Feature') return (obj.geometry as Record<string, unknown>)?.coordinates ?? null;
  if (obj.type === 'Polygon' || obj.type === 'MultiPolygon') return obj.coordinates ?? null;
  return null;
}

/** 解析高德 polyline 串："lng,lat;lng,lat;..." → [[lng,lat],...] */
function parsePolyline(polyline: string): [number, number][] {
  return polyline
    .split(';')
    .map((seg) => seg.split(',').map(Number))
    .filter((p): p is number[] => p.length === 2 && !Number.isNaN(p[0]) && !Number.isNaN(p[1]))
    .map((p) => [p[0], p[1]] as [number, number]);
}
