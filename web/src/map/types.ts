import type { AttractionMarker, Region } from 'travel-map-shared';

/**
 * 地图引擎统一接口 —— 高德(真实) 与 Leaflet(mock) 均实现此接口，
 * React 层只依赖接口，不关心底层实现。
 */

export interface MapEngineOptions {
  container: HTMLElement;
  /** 初始中心 [lng, lat] */
  center: [number, number];
  zoom: number;
  /** 点击区域边界回调 */
  onRegionClick: (region: Region) => void;
  /** 点击景点回调 */
  onAttractionClick: (marker: AttractionMarker) => void;
  /** 点击地图空白处（测距模式：传坐标供自由落点；否则清空） */
  onMapClick?: (lngLat?: [number, number]) => void;
}

export interface BoundaryFeature {
  adcode: string;
  name: string;
  parentAdcode?: string;
  level?: Region['level'];
  /** GeoJSON Polygon/MultiPolygon 坐标 */
  coordinates: unknown;
  center?: [number, number];
}

export interface BoundaryLayerResult {
  /** 移除该层 */
  remove: () => void;
  /** 高亮/取消高亮 */
  setHighlight: (on: boolean) => void;
}

export interface MarkerHandle {
  /** 移除该 marker */
  remove: () => void;
  /** 更新位置 */
  setPosition: (lngLat: [number, number]) => void;
}

export interface MapEngine {
  destroy(): void;
  setCenter(center: [number, number], zoom: number): void;
  fitBounds(
    bounds: [[number, number], [number, number]],
    padding?: number,
    insets?: { top: number; right: number; bottom: number; left: number },
  ): void;
  /** 渲染区域边界图层（子级，可点击下钻，带中文地名） */
  addBoundaryLayer(
    features: BoundaryFeature[],
    opts?: { highlightedAdcode?: string },
  ): BoundaryLayerResult;
  /** 绘制当前区域自身的高亮轮廓（描边，突出省/市/区县边界） */
  drawRegionOutline(coordinates: unknown, opts?: { color?: string; weight?: number }): { remove: () => void };
  /** 绘制邻国轮廓衬托层（仅 Leaflet 引擎实现，国家视图用，非交互） */
  drawNeighborLayer?(features: { name: string; coordinates: unknown }[]): { remove: () => void };
  /** 渲染景点 markers（tooltipFor：悬停时展示的富文本 HTML，如名称+等级+邻近景点距离） */
  addMarkers(
    markers: AttractionMarker[],
    opts?: { visible?: (m: AttractionMarker) => boolean; tooltipFor?: (m: AttractionMarker) => string },
  ): MarkerHandle[];
  /** 绘制路线轨迹 */
  drawRoute(polylineCoords: [number, number][], opts?: { color?: string; dashed?: boolean }): { remove: () => void };
  /** 行程专用序号标记，与普通景点图钉独立，移除路线时一并清理 */
  drawTripStops(stops: { name: string; location: [number, number] }[]): { remove: () => void };
  /** 绘制测距连线（两点直线） */
  drawMeasureLine(a: [number, number], b: [number, number]): { remove: () => void };
  /**
   * 绘制点状行政区域（乡镇/村级：中心点 + 示意半径，点击下钻）。
   *
   * 区县及以下层级没有行政边界数据（DataV 不提供），只能用中心点 + 半径画圆
   * 表达管辖范围，因此**这是示意范围，不是真实行政边界**。
   *
   * @param opts.withCircle 传false 时只画中心点、不画范围圈。
   *   用于密集区县限流：几十个半径 3km 的圈叠在一起会糊成一片色块，
   *   此时只对离中心最近的一批画圈，其余保留中心点与 tooltip。
   */
  drawPointArea(
    v: { adcode: string; name: string; center: [number, number]; radiusMeters: number },
    onDrill: () => void,
    opts?: { withCircle?: boolean },
  ): { remove: () => void };
  /** 设置测距模式（改变点击语义） */
  setMeasureMode(on: boolean): void;
}

export type MapEngineFactory = (
  options: MapEngineOptions,
) => Promise<MapEngine>;
