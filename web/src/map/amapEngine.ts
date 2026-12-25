import AMapLoader from '@amap/amap-jsapi-loader';
import type { AttractionMarker } from 'travel-map-shared';
import type { BoundaryLayerResult, MapEngine, MapEngineOptions, MarkerHandle } from './types';
import { TYPE_META, POINT_AREA_STYLE, TOWN_AREA_STYLE, REGION_AREA_STYLE } from '../components/constants';

/**
 * 高德 AMap JS API v2 引擎 —— 真实模式。
 * 需要 AMAP_JS_KEY + AMAP_JS_SECURITY_CODE（经 /_AMapService 服务端代理）。
 * 对齐高德地图标准交互体验。
 */

// 全局 AMap 类型（运行时由 loader 注入）
type AMapNamespace = any;

let cachedAMap: AMapNamespace | null = null;

async function loadAMap(): Promise<AMapNamespace> {
  if (cachedAMap) return cachedAMap;
  // 安全密钥经服务端代理（/_AMapService），jscode 不暴露前端
  (window as any)._AMapSecurityConfig = {
    serviceHost: '/_AMapService',
  };
  const AMap = await AMapLoader.load({
    key: (window as any).__AMAP_JS_KEY__,
    version: '2.0',
    plugins: [],
  });
  cachedAMap = AMap;
  return AMap;
}

function isMultiPolygon(c: unknown): c is number[][][][] {
  return (
    Array.isArray(c) &&
    c.length > 0 &&
    Array.isArray(c[0]) &&
    Array.isArray(c[0][0]) &&
    Array.isArray(c[0][0][0]) && // MultiPolygon 第 3 层仍是数组
    typeof c[0][0][0][0] === 'number'
  );
}

/** GeoJSON 坐标 → AMap polygon path 数组 */
function coordsToPaths(coords: unknown): any[][] {
  const toPath = (rings: number[][][]) =>
    rings.map((ring) => ring.map(([lng, lat]) => [lng, lat]));
  if (isMultiPolygon(coords)) {
    return (coords as number[][][][]).flatMap(toPath);
  }
  return toPath(coords as number[][][]);
}

export async function createAmapEngine(options: MapEngineOptions): Promise<MapEngine> {
  const AMap = await loadAMap();
  const map = new AMap.Map(options.container, {
    center: options.center,
    zoom: options.zoom,
    viewMode: '2D',
    mapStyle: 'amap://styles/normal',
  });
  // 调试句柄（e2e/排障/搜索定位用，与 leafletEngine 的 __leafletMap 对齐）
  (window as unknown as Record<string, unknown>).__amapMap = map;

  map.on('click', (e: any) => {
    const lngLat = e?.lnglat ? [e.lnglat.lng, e.lnglat.lat] as [number, number] : undefined;
    options.onMapClick?.(lngLat);
  });

  const engine: MapEngine = {
    destroy() {
      map.destroy();
    },

    setCenter(center, zoom) {
      // 第 4 个参数为动画时长（秒），平滑飞行过渡
      map.setZoomAndCenter(zoom, center, false, 0.8);
    },

    fitBounds(bounds, padding = 40, insets) {
      // AMap avoid order is top, bottom, left, right (different from CSS).
      map.setBounds(new AMap.Bounds(bounds[0], bounds[1]), false, [
        padding + (insets?.top ?? 0),
        padding + (insets?.bottom ?? 0),
        padding + (insets?.left ?? 0),
        padding + (insets?.right ?? 0),
      ]);
    },

    addBoundaryLayer(features, opts) {
      const polygons: any[] = [];

      features.forEach((f) => {
        const paths = coordsToPaths(f.coordinates);
        const isHigh = opts?.highlightedAdcode === f.adcode;
        // 与 Leaflet 引擎保持一致：乡镇示意范围用更淡更细的样式
        const isTown = f.level === 'town';
        const base = isTown ? TOWN_AREA_STYLE : REGION_AREA_STYLE;
        paths.forEach((path) => {
          const polygon = new AMap.Polygon({
            path,
            strokeColor: isHigh ? '#ff7a3d' : base.color,
            strokeWeight: isHigh ? 3 : Math.max(1, base.weight),
            strokeOpacity: isHigh ? 1 : Math.max(base.opacity, 0.8),
            fillColor: isHigh ? '#ff7a3d' : base.fillColor,
            fillOpacity: isHigh ? 0.25 : base.fillOpacity,
          });
          polygon.on('click', (e: any) => {
            if (e.originalEvent) e.originalEvent.stopPropagation?.();
            options.onRegionClick({
              adcode: f.adcode,
              name: f.name,
              level: f.level ?? 'district',
              parentAdcode: f.parentAdcode ?? '',
              center: f.center ?? [0, 0],
            });
          });
          polygon.setMap(map);
          polygons.push(polygon);
        });
      });

      let highlighted = false;
      const result: BoundaryLayerResult = {
        remove() {
          polygons.forEach((p) => p.setMap(null));
        },
        setHighlight(on) {
          if (highlighted === on) return;
          highlighted = on;
          polygons.forEach((p) => {
            p.setOptions({
              strokeColor: on ? '#ff7a3d' : '#1677ff',
              fillColor: on ? '#ff7a3d' : '#1677ff',
              fillOpacity: on ? 0.25 : 0.08,
              strokeWeight: on ? 3 : 2,
            });
          });
        },
      };
      return result;
    },

    drawRegionOutline(coordinates, opts) {
      const paths = coordsToPaths(coordinates);
      const lines = paths.map((path) => {
        const line = new AMap.Polyline({
          path,
          strokeColor: opts?.color ?? '#ff7a3d',
          strokeWeight: opts?.weight ?? 3,
          strokeOpacity: 0.9,
        });
        line.setMap(map);
        return line;
      });
      return {
        remove() {
          lines.forEach((l) => l.setMap(null));
        },
      };
    },

    addMarkers(markers, opts) {
      const handles: MarkerHandle[] = [];
      // 三档尺寸：远视距小圆点不遮挡轮廓，近视距完整图标
      const tierForZoom = (z: number): 'dot' | 'sm' | 'lg' => (z < 6.5 ? 'dot' : z < 9 ? 'sm' : 'lg');
      const contentFor = (m: AttractionMarker, z: number): string => {
        const tier = tierForZoom(z);
        const meta = TYPE_META[m.type] ?? TYPE_META['4A'];
        return `<div class="attr-marker tier-${tier}" style="--c:${meta.color}"><span class="attr-marker-inner">${meta.icon}</span><span class="attr-marker-name">${m.name}</span></div>`;
      };

      const live: { marker: any; m: AttractionMarker }[] = [];
      const onZoom = () => {
        const z = map.getZoom();
        live.forEach(({ marker, m }) => marker.setContent(contentFor(m, z)));
      };
      map.on('zoomend', onZoom);

      markers.forEach((m) => {
        if (opts?.visible && !opts.visible(m)) return;
        const marker = new AMap.Marker({
          position: m.location,
          content: contentFor(m, map.getZoom()),
          offset: new AMap.Pixel(-15, -15),
          anchor: 'center',
        });
        marker.on('click', () => {
          options.onAttractionClick(m);
        });
        marker.on('mouseover', () => {
          const tip = opts?.tooltipFor ? opts.tooltipFor(m) : m.name;
          (marker as any).setLabel?.({ content: `<div class="attr-tip-amap">${tip}</div>`, direction: 'top' });
        });
        marker.on('mouseout', () => {
          (marker as any).setLabel?.({ content: '' });
        });
        marker.setMap(map);
        live.push({ marker, m });
        handles.push({
          remove: () => marker.setMap(null),
          setPosition([lng, lat]) {
            marker.setPosition([lng, lat]);
          },
        });
      });
      return handles;
    },

    drawRoute(polylineCoords, opts) {
      const line = new AMap.Polyline({
        path: polylineCoords,
        strokeColor: opts?.color ?? '#ff7a3d',
        strokeWeight: 5,
        strokeOpacity: 0.9,
        strokeStyle: opts?.dashed ? 'dashed' : 'solid',
        strokeDasharray: opts?.dashed ? [9, 7] : undefined,
        lineCap: 'round',
        lineJoin: 'round',
        bubble: false,
      });
      line.setMap(map);
      return { remove: () => line.setMap(null) };
    },

    drawTripStops(stops) {
      const markers = stops.map((stop, index) => {
        const endpoint = index === 0 ? '起点' : index === stops.length - 1 ? '终点' : '';
        const label = `第 ${index + 1} 站${endpoint ? `（${endpoint}）` : ''} · ${stop.name}`;
        const badge = document.createElement('div');
        badge.className = 'trip-route-stop';
        badge.dataset.stopIndex = String(index + 1);
        badge.setAttribute('aria-label', label);
        Object.assign(badge.style, {
          position: 'relative', width: '36px', height: '36px', boxSizing: 'border-box',
          border: '3px solid #fff', borderRadius: '50%', color: '#fff',
          background: index === 0 ? '#12805c' : index === stops.length - 1 ? '#bd480d' : '#1762e8',
          boxShadow: '0 2px 8px #13233c66', display: 'flex', alignItems: 'center',
          justifyContent: 'center', font: '700 15px/1 system-ui, sans-serif',
        });
        badge.textContent = String(index + 1);
        if (endpoint) {
          const tag = document.createElement('span');
          tag.textContent = endpoint;
          Object.assign(tag.style, {
            position: 'absolute', top: '31px', left: '50%', transform: 'translateX(-50%)',
            padding: '2px 5px', borderRadius: '4px', background: '#fff', color: '#172a43',
            boxShadow: '0 1px 4px #13233c40', whiteSpace: 'nowrap', font: '700 10px/1.3 system-ui, sans-serif',
          });
          badge.appendChild(tag);
        }
        const tip = document.createElement('span');
        tip.textContent = label;
        const marker = new AMap.Marker({
          position: stop.location,
          content: badge,
          anchor: 'center',
          offset: new AMap.Pixel(0, 0),
          title: label,
          zIndex: 1000,
          bubble: false,
        });
        marker.on('mouseover', () => marker.setLabel({ content: tip, direction: 'top' }));
        marker.on('mouseout', () => marker.setLabel({ content: '' }));
        marker.on('click', (event: any) => {
          event.originalEvent?.stopPropagation?.();
          marker.setLabel({ content: tip, direction: 'top' });
        });
        marker.setMap(map);
        return marker;
      });
      let removed = false;
      return {
        remove() {
          if (removed) return;
          removed = true;
          markers.forEach((marker) => marker.setMap(null));
        },
      };
    },

    drawMeasureLine(a, b) {
      const line = new AMap.Polyline({
        path: [a, b],
        strokeColor: '#52c41a',
        strokeWeight: 3,
        strokeStyle: 'dashed',
        strokeOpacity: 0.9,
      });
      line.setMap(map);
      return { remove: () => line.setMap(null) };
    },

    drawPointArea(v, onDrill, opts) {
      // 样式与 Leaflet 引擎共用 constants.ts，保证双引擎视觉一致。
      // 颜色刻意区别于 TYPE_META['5A']（#e6a23c 橙黄），避免被误读为景点范围。
      // 注：AMap 是运行时动态加载的，无全局类型命名空间，故用 ReturnType 推断。
      const showCircle = opts?.withCircle !== false;
      let circle: ReturnType<typeof AMap.Circle> | null = null;
      if (showCircle) {
        circle = new AMap.Circle({
          center: v.center,
          radius: v.radiusMeters,
          strokeColor: POINT_AREA_STYLE.color,
          strokeWeight: POINT_AREA_STYLE.weight,
          strokeOpacity: POINT_AREA_STYLE.opacity,
          strokeStyle: 'dashed',
          strokeDasharray: [6, 5],
          fillColor: POINT_AREA_STYLE.fillColor,
          fillOpacity: POINT_AREA_STYLE.fillOpacity,
          bubble: false,
        });
        circle.on('click', () => onDrill());
        circle.setMap(map);
      }
      const label = new AMap.Marker({
        position: v.center,
        content: `<div class="point-marker village-marker" style="--c:${POINT_AREA_STYLE.markerColor}"><span class="attr-marker-inner">🏘️</span></div>`,
        offset: new AMap.Pixel(-15, -15),
      });
      label.on('click', () => onDrill());
      label.setMap(map);
      label.setLabel({ content: v.name, direction: 'top' });
      return {
        remove() {
          circle?.setMap(null);
          label.setMap(null);
        },
      };
    },

    // 测距逻辑由父组件根据 store 状态处理，引擎无需感知
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    setMeasureMode(_on) {},
  };

  return engine;
}
