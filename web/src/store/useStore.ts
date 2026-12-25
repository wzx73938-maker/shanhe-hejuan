import { useSyncExternalStore } from 'react';
import type { Attraction, AttractionMarker, AttractionTag, AttractionType, ProvinceInfo, Region, RouteMode, RouteResult, TownProfile } from 'travel-map-shared';
import type { TripRouteState } from '../map/tripRoute';

/** 省级特色信息（点击省版图展示的分支）—— 类型以 travel-map-shared 为准 */
export type { ProvinceInfo };

/**
 * 轻量全局状态（无第三方依赖）。
 * 管理：当前区域链、筛选、测距模式。
 */

export type DrillingLevel = 'country' | 'province' | 'city' | 'district' | 'town' | 'village';

export interface AppState {
  /** 当前区域链（从国家开始，越深越详细） */
  regionChain: Region[];
  /** 当前筛选标签（跨级保持） */
  selectedTags: AttractionTag[];
  /** 当前景点类型筛选 */
  selectedTypes: AttractionType[];
  /** 3D 板块实验开关（开启后点击省份展示立体地形，不改变下钻主流程） */
  show3D: boolean;
  /** 当前 3D 板块对应的省份 */
  province3d: Region | null;
  /** 测距模式 */
  measureMode: boolean;
  /** 测距选中的两个景点 */
  measurePoints: [AttractionMarker | null, AttractionMarker | null];
  /** 路线模式 */
  routeMode: RouteMode;
  /** 选中的景点（详情面板） */
  selectedAttraction: Attraction | null;
  /** 测距路线结果（供地图绘制轨迹） */
  routeResult: RouteResult | null;
  /** User-selected multi-stop route, independent of two-point measurement. */
  tripRoute: TripRouteState;
  /** 选中的省份特色信息（点击省版图展示） */
  selectedProvince: ProvinceInfo | null;
  /** 选中的乡镇/街道信息档案（点击乡镇点位展示） */
  selectedTown: TownProfile | null;
  /** 当前选中的文化路线（文化地图面板），null 表示未选 */
  selectedCultureId: string | null;
  /** 文化地图面板是否展开 */
  cultureOpen: boolean;
  /**
   * 文化路线「打开请求」自增序号。
   * 顶栏搜索、景点详情「查看完整路线」等外部入口需要把抽屉从收起态拉到展开态；
   * 用自增序号而非 selectedCultureId，是因为重复点同一条路线时 id 不变、否则不会触发。
   */
  cultureRequestSeq: number;
  /**
   * 地图临时聚焦请求（路线推荐面板点击某一站时定位到该景点）。
   * 用「请求对象 + 自增序号」而非单纯坐标，是因为同一坐标需要能重复触发定位。
   */
  mapFocus: { center: [number, number]; zoom: number; seq: number; bounds?: [[number, number], [number, number]] } | null;
}

type Action =
  | { type: 'SET_REGION_CHAIN'; chain: Region[] }
  | { type: 'PUSH_REGION'; region: Region }
  | { type: 'BACK_REGION' }
  | { type: 'RESET_REGION' }
  | { type: 'TOGGLE_TAG'; tag: AttractionTag }
  | { type: 'CLEAR_TAGS' }
  | { type: 'TOGGLE_TYPE'; attractionType: AttractionType }
  | { type: 'CLEAR_TYPES' }
  | { type: 'SET_SHOW_3D'; on: boolean }
  | { type: 'SET_3D_PROVINCE'; region: Region | null }
  | { type: 'SET_CULTURE'; id: string | null }
  | { type: 'SET_CULTURE_OPEN'; open: boolean }
  | { type: 'SET_MEASURE_MODE'; on: boolean }
  | { type: 'SET_MEASURE_POINT'; index: 0 | 1; attraction: AttractionMarker | null }
  | { type: 'PLACE_MEASURE_POINT'; lngLat: [number, number] }
  | { type: 'CLEAR_MEASURE_POINTS' }
  | { type: 'SET_ROUTE_MODE'; mode: RouteMode }
  | { type: 'SET_ROUTE_RESULT'; result: RouteResult | null }
  | { type: 'SET_TRIP_ROUTE'; state: TripRouteState }
  | { type: 'SET_PROVINCE'; info: ProvinceInfo | null }
  | { type: 'SET_TOWN'; town: TownProfile | null }
  | { type: 'SELECT_ATTRACTION'; attraction: Attraction | null }
  | { type: 'MAP_FOCUS'; center: [number, number]; zoom: number }
  | { type: 'MAP_FIT_BOUNDS'; bounds: [[number, number], [number, number]] };

const initialState: AppState = {
  regionChain: [],
  selectedTags: [],
  selectedTypes: [],
  show3D: false,
  province3d: null,
  measureMode: false,
  measurePoints: [null, null],
  routeMode: 'driving',
  selectedAttraction: null,
  routeResult: null,
  tripRoute: { status: 'idle', plan: null, error: null, progress: { completed: 0, total: 0 }, signature: null, focusSeq: 0 },
  selectedProvince: null,
  selectedTown: null,
  selectedCultureId: null,
  cultureOpen: false,
  cultureRequestSeq: 0,
  mapFocus: null,
};

let state: AppState = initialState;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case 'SET_REGION_CHAIN':
      return {
        ...s,
        regionChain: a.chain,
        selectedProvince: null,
        selectedTown: null,
        selectedAttraction: null,
        measurePoints: [null, null],
        routeResult: null,
        mapFocus: null,
      };
    case 'PUSH_REGION':
      // 注意：PUSH 不清面板状态——"点击省级 → SET_PROVINCE → PUSH"为原子流程，
      // 若在 PUSH 时清理会把刚设置的省面板误清掉。
      return { ...s, regionChain: [...s.regionChain, a.region] };
    case 'BACK_REGION':
      // 返回上一级：同步收起省面板/乡镇卡/景点详情，避免残留指向已离开视野的面板
      return {
        ...s,
        regionChain: s.regionChain.slice(0, -1),
        selectedProvince: null,
        selectedTown: null,
        selectedAttraction: null,
      };
    case 'RESET_REGION':
      return {
        ...s,
        regionChain: [],
        selectedProvince: null,
        selectedTown: null,
        selectedAttraction: null,
      };
    case 'TOGGLE_TAG':
      return {
        ...s,
        selectedTags: s.selectedTags.includes(a.tag)
          ? s.selectedTags.filter((t) => t !== a.tag)
          : [...s.selectedTags, a.tag],
      };
    case 'CLEAR_TAGS':
      return { ...s, selectedTags: [] };
    case 'TOGGLE_TYPE':
      return {
        ...s,
        selectedTypes: s.selectedTypes.includes(a.attractionType)
          ? s.selectedTypes.filter((t) => t !== a.attractionType)
          : [...s.selectedTypes, a.attractionType],
      };
    case 'CLEAR_TYPES':
      return { ...s, selectedTypes: [] };
    case 'SET_SHOW_3D':
      return { ...s, show3D: a.on, province3d: a.on ? s.province3d : null };
    case 'SET_3D_PROVINCE':
      return { ...s, province3d: a.region };
    case 'SET_MEASURE_MODE':
      // 退出测距必须同时清空测量结果：MeasurePanel 在 measureMode=false 时会被卸载，
      // 它自己「清空结果」的 effect 分支根本不会执行，留下的 routeResult 会让地图上
      // 一直画着一条已经无关的路线（且无任何 UI 能删掉它，只能刷新）。
      return {
        ...s,
        measureMode: a.on,
        measurePoints: a.on ? s.measurePoints : [null, null],
        routeResult: a.on ? s.routeResult : null,
      };
    case 'SET_MEASURE_POINT':
      return {
        ...s,
        measurePoints: a.index === 0 ? [a.attraction, s.measurePoints[1]] : [s.measurePoints[0], a.attraction],
      };
    case 'PLACE_MEASURE_POINT': {
      // 自由测距：在地图坐标处落点（构造临时 marker）
      const temp: AttractionMarker = {
        id: `free-${Date.now()}`,
        name: `📍 测量点`,
        type: '4A',
        tags: [],
        location: a.lngLat,
        regionAdcode: '',
        hasDetail: false,
      };
      const pts = s.measurePoints;
      if (!pts[0]) return { ...s, measurePoints: [temp, null] };
      if (!pts[1]) return { ...s, measurePoints: [pts[0], temp] };
      return s;
    }
    case 'CLEAR_MEASURE_POINTS':
      return { ...s, measurePoints: [null, null] };
    case 'SET_ROUTE_MODE':
      return { ...s, routeMode: a.mode };
    case 'SET_ROUTE_RESULT':
      return { ...s, routeResult: a.result };
    case 'SET_TRIP_ROUTE':
      return { ...s, tripRoute: a.state };
    case 'MAP_FIT_BOUNDS':
      return { ...s, mapFocus: {
        center: [(a.bounds[0][0] + a.bounds[1][0]) / 2, (a.bounds[0][1] + a.bounds[1][1]) / 2],
        zoom: 7, bounds: a.bounds, seq: (s.mapFocus?.seq ?? 0) + 1,
      } };
    case 'SET_PROVINCE':
      return { ...s, selectedProvince: a.info };
    case 'SET_TOWN':
      return { ...s, selectedTown: a.town };
    case 'SET_CULTURE':
      // 选中某条路线即视为一次「打开请求」，让抽屉有能力自动展开（清空选中不算）
      return {
        ...s,
        selectedCultureId: a.id,
        cultureRequestSeq: a.id ? s.cultureRequestSeq + 1 : s.cultureRequestSeq,
      };
    case 'SET_CULTURE_OPEN':
      return { ...s, cultureOpen: a.open };
    case 'SELECT_ATTRACTION':
      return { ...s, selectedAttraction: a.attraction };
    case 'MAP_FOCUS':
      // seq 递增以保证重复聚焦同一坐标时也能触发 MapView 的副作用
      return {
        ...s,
        mapFocus: { center: a.center, zoom: a.zoom, seq: (s.mapFocus?.seq ?? 0) + 1 },
      };
    default:
      return s;
  }
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => selector(state),
  );
}

export function dispatch(action: Action): void {
  state = reducer(state, action);
  emit();
}

/** 读取最新状态（非响应式，供事件处理器使用） */
export function getState(): AppState {
  return state;
}

export function getCurrentRegion(s: AppState = state): Region | null {
  return s.regionChain.length > 0 ? s.regionChain[s.regionChain.length - 1] : null;
}

export function currentLevel(s: AppState = state): DrillingLevel {
  const len = s.regionChain.length;
  if (len === 0) return 'country';
  // 优先使用区域自身携带的 level（链长推断在直辖市/层级跳跃场景会错位，
  // 例如北京点击东城区时链长=2 但实际是 district）
  const last = s.regionChain[len - 1];
  if (last.level === 'country') return 'country';
  const valid: DrillingLevel[] = ['province', 'city', 'district', 'town', 'village'];
  if (last.level && (valid as string[]).includes(last.level)) {
    return last.level as DrillingLevel;
  }
  const levels: DrillingLevel[] = ['province', 'city', 'district', 'town', 'village'];
  return levels[Math.min(len - 1, levels.length - 1)];
}
