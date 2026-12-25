/**
 * 旅游地图软件 —— 共享数据结构
 * server 与 web 共用。所有数据字段以本文件为准。
 */

/* ============ 行政区划 ============ */

/** 行政区级别：国家 / 省 / 市 / 区县 / 乡镇 / 村 */
export type RegionLevel = 'country' | 'province' | 'city' | 'district' | 'town' | 'village';

/** 行政区（含边界与子级信息） */
export interface Region {
  /** 6 位行政区划代码（村级用其归属 adcode） */
  adcode: string;
  name: string;
  level: RegionLevel;
  /** 上级 adcode，根节点为 '100000' */
  parentAdcode: string;
  /** 中心点坐标 [lng, lat]，GCJ-02 */
  center: [number, number];
  /** 是否直属（如直辖市辖区） */
  isDirect?: boolean;
  /** 子级数量（用于前端展示是否可下钻） */
  childCount?: number;
  /** 边界 GeoJSON（仅该区域自身边界） */
  boundary?: GeoJSONPolygon;
  /** 点状区域示意半径（乡镇/村级，无边界时用） */
  radiusMeters?: number;
}

/** GeoJSON Polygon（简化声明，与浏览器/服务端通用） */
export type GeoJSONPolygon = {
  type: 'Polygon' | 'MultiPolygon';
  coordinates: number[][][][] | number[][][];
};

/** 乡镇级点位：无免费边界矢量，用中心点 + 示意半径表示（与村级一致） */
export interface Town {
  adcode: string;
  name: string;
  parentDistrictAdcode: string;
  center: [number, number];
  /** 示意半径（米） */
  radiusMeters: number;
}

/** 乡镇/街道信息档案（点击乡镇点位时展示；内容由本地数据推导，真实可核对） */
export interface TownProfile {
  adcode: string;
  name: string;
  /** 所属省/市/区县 */
  provinceName: string;
  cityName: string;
  districtAdcode: string;
  districtName: string;
  center: [number, number];
  radiusMeters: number;
  /** 相对区县中心的方位（八方位，如"东南"） */
  bearing: string;
  /** 距区县中心直线距离（km） */
  distanceToDistrictKm: number;
  /** 邻近景点（≤12km，按距离升序，最多 5 个） */
  nearbyAttractions: { id: string; name: string; type: AttractionType; distanceKm: number }[];
  /** 该乡镇下是否有村级点位（决定是否可继续下钻） */
  hasVillages: boolean;
}

/** 村级点位：无边界，用中心点 + 示意半径表示 */
export interface Village {
  adcode: string;
  name: string;
  parentTownAdcode: string;
  center: [number, number];
  /** 示意半径（米），用于绘制村级范围圈 */
  radiusMeters: number;
}

/* ============ 景点 ============ */

/** 景点类型（等级/属性） */
export type AttractionType =
  | '5A'              // 5A级景区
  | '4A'              // 4A级景区
  | '3A'              // 3A级景区
  | '2A'              // 2A级景区
  | 'hotel'           // 经济型酒店
  | 'residence'       // 名人故居
  | 'ancient_village' // 古村落
  | 'urban_residence' // 现代化都市居所
  ;

/** 筛选标签 */
export type AttractionTag =
  | 'modern'      // 现代化
  | 'ancient'     // 古代
  | 'humanity'    // 人文
  | 'history'     // 历史
  | 'nature'      // 自然
  | 'non_nature'  // 非自然
  | 'intangible'  // 非物质
  | 'tangible'    // 物质
  ;

/** 素材来源（真实可追溯） */
export interface Source {
  /** 类型：官网 / 权威百科 / 官方文旅局 / 官方视频 / 新闻媒体 */
  kind: 'official' | 'wiki' | 'gov' | 'video' | 'media';
  title: string;
  url: string;
  /** 获取/核验日期 */
  accessed?: string;
}

/** 图片素材 */
export interface AttractionImage {
  /** 本地化路径（如 /media/attractions/hangzhou-west-lake-1.jpg） */
  url: string;
  alt: string;
  /** 来源（含版权说明） */
  source: Source;
  /** 是否主图 */
  isHero?: boolean;
}

/** 讲解分段（折叠用） */
export interface DetailSection {
  id: string;
  title: string;
  paragraphs: string[];
}

/** 官方视频 */
export interface OfficialVideo {
  title: string;
  /** 视频直链或官方页面 */
  url: string;
  source: Source;
}

/** 景点详情（详实讲解 + 真实素材） */
export interface AttractionDetail {
  /** 一句话简介 */
  summary: string;
  /** 分段讲解（历史背景/人文沿革/人物事件…） */
  sections: DetailSection[];
  images: AttractionImage[];
  videos: OfficialVideo[];
  /** 官方网站 */
  officialUrl?: string;
  /** 权威百科 */
  wikiUrl?: string;
  /** 平均游玩时间（分钟），如 180 = 约 3 小时 */
  playDurationMinutes?: number;
  /** 结构化实用信息（开放时间/门票/级别/气候/位置等），键值对，来源见 practicalSource */
  practical?: { label: string; value: string }[];
  /** 实用信息的采集来源（百科名片等） */
  practicalSource?: string;
  /** 完整讲解参考来源清单 */
  references: Source[];
}

/** 景点主体 */
export interface Attraction {
  id: string;
  name: string;
  type: AttractionType;
  tags: AttractionTag[];
  /** 所在行政 adcode（当前级，用于按区域加载） */
  regionAdcode: string;
  /** 归属链 adcode 数组：省→市→区县→乡镇→村 */
  regionPath: string[];
  /** 坐标 [lng, lat]，GCJ-02 */
  location: [number, number];
  /** 是否已完整采集素材（无素材的占位景点不展示详情） */
  hasDetail: boolean;
  detail?: AttractionDetail;
}

/* ============ 省级特色信息 ============ */

/** 省份特色分支信息（点击省版图展示） */
export interface ProvinceInfo {
  adcode: string;
  name: string;
  /** 概况 */
  overview: string;
  /** 真实图片（代表景色/地标，来源可追溯；首张为主图） */
  images?: AttractionImage[];
  /** 分支信息 */
  branches: {
    /** 著名景点 */
    attractions: string;
    /** 特色美食 */
    food: string;
    /** 风俗文化 */
    customs: string;
    /** 自然景色 */
    scenery: string;
    /** 知名大学 */
    universities: string;
    /** 经济产业 */
    economy: string;
    /** 人文历史 */
    humanity: string;
  };
}

/* ============ 测距与路线 ============ */

/** 交通方式 */
export type RouteMode = 'driving' | 'bicycling' | 'railway';

/** 路线结果 */
export interface RouteResult {
  mode: RouteMode;
  origin: [number, number];
  destination: [number, number];
  distance: number;      // 米
  duration: number;      // 秒
  /** 轨迹坐标串（高德 polyline，GCJ-02），可选 */
  polyline?: string;
  /** 交通提示（如铁路换乘说明） */
  transit?: string;
  /** 是否来自 mock */
  isMock: boolean;
}

/** 测距结果（轻量） */
export interface DistanceResult {
  distance: number;  // 米
  duration: number;  // 秒
  mode: RouteMode;
  isMock: boolean;
}

/* ============ API 通用 ============ */

export interface ApiListResponse<T> {
  items: T[];
  total: number;
}

/** 筛选参数 */
export interface AttractionFilter {
  /** 当前行政 adcode */
  regionAdcode?: string;
  /** 景点类型（可多选） */
  types?: AttractionType[];
  /** 筛选标签（可多选） */
  tags?: AttractionTag[];
}

/** 景点标注（列表轻量对象，地图 Marker 用） */
export type AttractionMarker = Pick<Attraction, 'id' | 'name' | 'type' | 'tags' | 'location' | 'regionAdcode'> & {
  hasDetail: boolean;
};

/** 附近景点（/api/attractions/nearby 返回项：标注 + 直线距离） */
export type NearbyAttraction = AttractionMarker & {
  /** 距查询点的球面直线距离（米） */
  distanceMeters: number;
};

/* ============ 收藏与行程（前端本地持久化，shared 仅定义结构） ============ */

/**
 * 收藏条目。
 *
 * 只存展示与定位所需的最小快照，不存完整 detail —— 详情永远从
 * `/api/attractions/:id` 现取，避免 localStorage 里堆几十 MB 素材，
 * 也避免数据更新后收藏页展示过期文案。
 */
export interface FavoriteItem {
  /** 景点 id */
  id: string;
  name: string;
  type: AttractionType;
  /** 坐标 [lng, lat]，GCJ-02 */
  location: [number, number];
  regionAdcode: string;
  hasDetail: boolean;
  /** 收藏时间戳（毫秒），用于按时间排序 */
  savedAt: number;
}

/** 我的行程中的一条（与推荐结果解耦，纯用户手工编排） */
export interface TripPlanItem {
  id: string;
  name: string;
  type: AttractionType;
  location: [number, number];
  regionAdcode: string;
  hasDetail: boolean;
  /** 计划停留时长（分钟），缺省 120 */
  visitMinutes: number;
  /** 计划日期（ISO 日期串 YYYY-MM-DD），缺省表示未定日期 */
  date?: string;
  note?: string;
  savedAt: number;
}

/* ============ 路线推荐（server/src/lib/recommend.ts） ============ */

/** 兴趣主题（THEME_TAGS 的 key） */
export type ThemeName =
  | '自然风光'
  | '历史古迹'
  | '人文景观'
  | '古城古镇'
  | '亲子研学'
  | '美食购物'
  | '现代都市'
  | '非遗民俗';

/** 主题 → 标签组合 */
export interface RouteTheme {
  name: string;
  description: string;
  tags: AttractionTag[];
}

/** 行程中的一站 */
export interface RouteStop {
  attraction: Attraction;
  visitMinutes: number;
  /** 距上一站的直线距离（米），第一站为 0 */
  fromPrevMeters: number;
}

/** 单日安排 */
export interface RouteDay {
  day: number;
  stops: RouteStop[];
  visitMinutes: number;
  travelMinutes: number;
  totalMinutes: number;
  endCenter: [number, number];
}

/** 推荐结果 */
export interface RouteRecommendation {
  days: RouteDay[];
  picks: {
    attraction: Attraction;
    visitMinutes: number;
    value: number;
    matchScore: number;
  }[];
  summary: {
    days: number;
    stopCount: number;
    totalVisitMinutes: number;
    totalTravelMinutes: number;
    totalDistanceMeters: number;
    avgVisitMinutes: number;
  };
  meta: {
    candidateCount: number;
    poolLimit: number;
    truncated: boolean;
    themes: string[];
    days: number;
    hoursPerDay: number;
    algorithm: string;
  };
  region: string | null;
  /** 回显的请求参数（放在 params 下，避免与顶层的 days 数组撞名） */
  params: {
    hours: number;
    days: number;
    mode: string;
    themes: string[];
    region: string | null;
  };
}
