import { withSharecode } from '../utils/sharecode';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { AttractionMarker } from 'travel-map-shared';
import type { BoundaryLayerResult, MapEngine, MapEngineOptions, MarkerHandle } from './types';
import { moveMapViewport } from './viewportTransition';
import { TYPE_META, POINT_AREA_STYLE, TOWN_AREA_STYLE, REGION_AREA_STYLE } from '../components/constants';

/**
 * Leaflet 引擎（MOCK 模式）—— 简洁的轮廓式中国地图。
 *
 * 设计要点（对应需求）：
 * - 无底图瓦片，纯色背景，只呈现中国行政区轮廓，地名中文常显
 * - 点击省/市/区县 → 下钻（逐级：省→市→区县→乡镇→村），当前级高亮
 * - 子级边界带中文地名 label，可点击下钻
 * - 当前级自身轮廓用粗高亮线，任何缩放级别都清晰可见（修复"缩小后边界消失"）
 */

function isMultiPolygon(c: unknown): c is number[][][][] {
  return (
    Array.isArray(c) &&
    c.length > 0 &&
    Array.isArray(c[0]) &&
    Array.isArray(c[0][0]) &&
    Array.isArray(c[0][0][0]) && // MultiPolygon 的第 3 层仍是数组（Polygon 此处是 number）
    typeof c[0][0][0][0] === 'number'
  );
}

/** 归一化 GeoJSON 坐标到 leaflet LatLng 嵌套数组（Polygon → 2 层，MultiPolygon → 3 层） */
function coordsToLatLngs(coords: unknown): L.LatLngExpression[][] | L.LatLngExpression[][][] {
  const toRing = (ring: number[][]) => ring.map(([lng, lat]) => [lat, lng] as [number, number]);
  if (isMultiPolygon(coords)) {
    return coords.map((poly) => poly.map(toRing));
  }
  // 假设是 Polygon
  return (coords as number[][][]).map(toRing);
}

/** 水系/地形要素（河流线、湖泊面、山脉高原面） */
interface WaterFeature {
  name: string;
  nameZh?: string;
  kind?: 'range' | 'plateau';
  coordinates: unknown;
}

/** 线状坐标（LineString/MultiLineString）→ 每条线的 LatLng 数组 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function toLines(coords: any): L.LatLngExpression[][] {
  if (!Array.isArray(coords)) return [];
  const first = coords[0];
  if (!Array.isArray(first)) return [];
  if (typeof first[0] === 'number') {
    // LineString：点数组
    return [coords.map((p: any) => [p[1], p[0]] as [number, number])];
  }
  // MultiLineString
  return coords.map((line: any) => line.map((p: any) => [p[1], p[0]] as [number, number]));
}

/** 点到线段距离 */
function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = x1 + t * dx;
  const qy = y1 + t * dy;
  return Math.hypot(px - qx, py - qy);
}

/** 射线法判断点是否在环内 */
function pointInRing(px: number, py: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * 计算多边形"视觉中心"（最大内切圆心近似）用于地名 label 居中。
 * 几何质心对狭长/多岛/带飞地的行政区（甘肃、河北、浙江等）会落到边缘或区外，
 * 这里改用网格采样的 pole-of-inaccessibility：在最大子多边形外接框内找
 * 距边界最远且位于区内的点，视觉效果即"居中"。
 */
const polygonCentroidCache = new WeakMap<object, [number, number] | null>();

function polygonCentroid(coords: unknown): [number, number] | null {
  const key = typeof coords === 'object' && coords !== null ? coords : null;
  if (key) {
    const cached = polygonCentroidCache.get(key);
    if (cached !== undefined) return cached;
  }
  const center = calculatePolygonCentroid(coords);
  // 边界坐标为只读数据；弱引用缓存避免往返切层时重复采样，也不阻止旧数据回收。
  if (key) polygonCentroidCache.set(key, center);
  return center;
}

function calculatePolygonCentroid(coords: unknown): [number, number] | null {
  const toRing = (ring: number[][]) => ring.map(([lng, lat]) => [lng, lat] as [number, number]);
  let ring: [number, number][] | null = null;
  if (isMultiPolygon(coords)) {
    // 取面积最大的子多边形
    let bestArea = -1;
    for (const poly of coords as number[][][][]) {
      const r = toRing(poly[0]);
      let area = 0;
      for (let i = 0; i < r.length - 1; i++) {
        area += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
      }
      const a = Math.abs(area / 2);
      if (a > bestArea) {
        bestArea = a;
        ring = r;
      }
    }
  } else {
    ring = toRing((coords as number[][][])[0]);
  }
  if (!ring || ring.length < 3) return null;

  // 外接框
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  // 网格采样找区内距边界最远点（两轮细化）
  const edgeDist = (px: number, py: number): number => {
    let d = Infinity;
    for (let i = 0; i < ring!.length - 1; i++) {
      d = Math.min(d, distToSegment(px, py, ring![i][0], ring![i][1], ring![i + 1][0], ring![i + 1][1]));
    }
    return d;
  };
  let best: [number, number] | null = null;
  let bestD = -1;
  let x0 = minX, x1 = maxX, y0 = minY, y1 = maxY;
  for (let round = 0; round < 2; round++) {
    const stepX = (x1 - x0) / 12;
    const stepY = (y1 - y0) / 12;
    for (let i = 0; i <= 12; i++) {
      for (let j = 0; j <= 12; j++) {
        const px = x0 + i * stepX;
        const py = y0 + j * stepY;
        if (!pointInRing(px, py, ring)) continue;
        const d = edgeDist(px, py);
        if (d > bestD) {
          bestD = d;
          best = [px, py];
        }
      }
    }
    if (!best) break;
    // 以最优点为中心缩小搜索范围再细化一轮
    x0 = best[0] - stepX;
    x1 = best[0] + stepX;
    y0 = best[1] - stepY;
    y1 = best[1] + stepY;
  }
  // 兜底：质心
  if (!best) return ring[0];
  return best;
}

/** 中文地名 label 的 divIcon */
function labelIcon(name: string, opts?: { highlighted?: boolean }): L.DivIcon {
  return L.divIcon({
    className: 'region-label-wrap',
    html: `<div class="region-label${opts?.highlighted ? ' highlighted' : ''}">${name}</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

/**
 * 主要河流中英文对照（Natural Earth 数据为英文名，标注时映射为中文）
 */
const RIVER_ZH: Record<string, string> = {
  'Yangtze': '长江', 'Huang He': '黄河', 'Yellow River': '黄河', 'Xi Jiang': '西江', 'Pearl': '珠江',
  'Amur': '黑龙江', 'Songhua': '松花江', 'Liao He': '辽河', 'Huai He': '淮河', 'Hai He': '海河',
  'Tarim': '塔里木河', 'Yarlung Tsangpo': '雅鲁藏布江', 'Brahmaputra': '雅鲁藏布江',
  'Mekong': '澜沧江', 'Lancang': '澜沧江', 'Salween': '怒江', 'Nu Jiang': '怒江',
  'Ili': '伊犁河', 'Ertix': '额尔齐斯河', 'Irtysh': '额尔齐斯河', 'Yalu': '鸭绿江',
  'Nen': '嫩江', 'Han': '汉江', 'Wei': '渭河', 'Gan': '赣江', 'Xiliao He': '西辽河',
  // 世界大河
  'Amazon': '亚马逊河', 'Nile': '尼罗河', 'Mississippi': '密西西比河', 'Missouri': '密苏里河',
  'Ob': '鄂毕河', 'Yenisey': '叶尼塞河', 'Yenisei': '叶尼塞河', 'Lena': '勒拿河',
  'Volga': '伏尔加河', 'Danube': '多瑙河', 'Rhine': '莱茵河', 'Dnieper': '第聂伯河',
  'Don': '顿河', 'Ural': '乌拉尔河', 'Ganges': '恒河', 'Indus': '印度河',
  'Euphrates': '幼发拉底河', 'Tigris': '底格里斯河', 'Colorado': '科罗拉多河',
  'Columbia': '哥伦比亚河', 'Mackenzie': '马更些河', 'Saint Lawrence': '圣劳伦斯河',
  'Yukon': '育空河', 'Rio Grande': '格兰德河', 'Parana': '巴拉那河', 'Orinoco': '奥里诺科河',
  'Sao Francisco': '圣弗朗西斯科河', 'Congo': '刚果河', 'Niger': '尼日尔河',
  'Zambezi': '赞比西河', 'Orange': '奥兰治河', 'Nelson': '纳尔逊河', 'Murray': '墨累河',
  'Darling': '达令河', 'Amu Darya': '阿姆河', 'Syr Darya': '锡尔河', 'Helmand': '赫尔曼德河',
};
const LAKE_ZH: Record<string, string> = {
  'Qinghai Hu': '青海湖', 'Poyang Hu': '鄱阳湖', 'Dongting Hu': '洞庭湖', 'Tai Hu': '太湖',
  'Hulun Nur': '呼伦湖', 'Nam Co': '纳木错', 'Selincuo': '色林错', 'Hongze Hu': '洪泽湖',
  'Bosten Hu': '博斯腾湖', 'Ebinur Nur': '艾比湖', 'Ulungur Hu': '乌伦古湖', 'Dai Hai': '岱海',
  'Xinkai Hu': '兴凯湖', 'Chagan Nur': '查干湖', 'Ayakkum Hu': '阿雅克库木湖',
  // 世界大湖
  'Baikal': '贝加尔湖', 'Caspian Sea': '里海', 'Aral Sea': '咸海', 'Balkhash': '巴尔喀什湖',
  'Issyk-Kul': '伊塞克湖', 'Lake Victoria': '维多利亚湖', 'Victoria Nyanza': '维多利亚湖',
  'Tanganyika': '坦噶尼喀湖', 'Malawi': '马拉维湖', 'Chad': '乍得湖',
  'Superior': '苏必利尔湖', 'Michigan': '密歇根湖', 'Huron': '休伦湖', 'Erie': '伊利湖',
  'Ontario': '安大略湖', 'Great Bear Lake': '大熊湖', 'Great Slave Lake': '大奴湖',
  'Titicaca': '的的喀喀湖', 'Ladoga': '拉多加湖', 'Onega': '奥涅加湖', 'Vnern': '维纳恩湖',
};
/** 海域中文名（世界主要海洋/边缘海/海湾） */
const MARINE_ZH: Record<string, string> = {
  'North Pacific Ocean': '北太平洋', 'South Pacific Ocean': '南太平洋', 'North Atlantic Ocean': '北大西洋',
  'South Atlantic Ocean': '南大西洋', 'Indian Ocean': '印度洋', 'Arctic Ocean': '北冰洋',
  'Southern Ocean': '南大洋', 'South China Sea': '南海', 'East China Sea': '东海',
  'Yellow Sea': '黄海', 'Sea of Japan': '日本海', 'Sea of Okhotsk': '鄂霍次克海',
  'Bering Sea': '白令海', 'Philippine Sea': '菲律宾海', 'Java Sea': '爪哇海',
  'Andaman Sea': '安达曼海', 'Gulf of Thailand': '泰国湾', 'Celebes Sea': '苏拉威西海',
  'Arafura Sea': '阿拉弗拉海', 'Timor Sea': '帝汶海', 'Coral Sea': '珊瑚海',
  'Tasman Sea': '塔斯曼海', 'Mediterranean Sea': '地中海', 'Black Sea': '黑海',
  'Caspian Sea': '里海', 'Red Sea': '红海', 'Persian Gulf': '波斯湾', 'Gulf of Aden': '亚丁湾',
  'Arabian Sea': '阿拉伯海', 'Bay of Bengal': '孟加拉湾', 'Gulf of Oman': '阿曼湾',
  'North Sea': '北海', 'Baltic Sea': '波罗的海', 'Norwegian Sea': '挪威海',
  'Barents Sea': '巴伦支海', 'Kara Sea': '喀拉海', 'Laptev Sea': '拉普捷夫海',
  'East Siberian Sea': '东西伯利亚海', 'Chukchi Sea': '楚科奇海', 'Beaufort Sea': '波弗特海',
  'Hudson Bay': '哈德逊湾', 'Gulf of Mexico': '墨西哥湾', 'Caribbean Sea': '加勒比海',
  'Gulf of Alaska': '阿拉斯加湾',
};
/** 国家/地区中文名（世界层点击与悬停显示） */
const COUNTRY_ZH: Record<string, string> = {
  'United States of America': '美国', 'Russia': '俄罗斯', 'Japan': '日本', 'India': '印度',
  'Brazil': '巴西', 'Germany': '德国', 'France': '法国', 'United Kingdom': '英国',
  'Italy': '意大利', 'Canada': '加拿大', 'Australia': '澳大利亚', 'South Korea': '韩国',
  'North Korea': '朝鲜', 'Mongolia': '蒙古', 'Kazakhstan': '哈萨克斯坦', 'Vietnam': '越南',
  'Thailand': '泰国', 'Myanmar': '缅甸', 'Laos': '老挝', 'Cambodia': '柬埔寨',
  'Malaysia': '马来西亚', 'Indonesia': '印度尼西亚', 'Philippines': '菲律宾',
  'Pakistan': '巴基斯坦', 'Afghanistan': '阿富汗', 'Iran': '伊朗', 'Iraq': '伊拉克',
  'Saudi Arabia': '沙特阿拉伯', 'Turkey': '土耳其', 'Egypt': '埃及', 'South Africa': '南非',
  'Nigeria': '尼日利亚', 'Ethiopia': '埃塞俄比亚', 'Kenya': '肯尼亚', 'Argentina': '阿根廷',
  'Chile': '智利', 'Peru': '秘鲁', 'Colombia': '哥伦比亚', 'Mexico': '墨西哥',
  'Spain': '西班牙', 'Portugal': '葡萄牙', 'Netherlands': '荷兰', 'Belgium': '比利时',
  'Switzerland': '瑞士', 'Austria': '奥地利', 'Poland': '波兰', 'Sweden': '瑞典',
  'Norway': '挪威', 'Finland': '芬兰', 'Denmark': '丹麦', 'Greece': '希腊',
  'Ukraine': '乌克兰', 'Belarus': '白俄罗斯', 'Romania': '罗马尼亚', 'Hungary': '匈牙利',
  'Czechia': '捷克', 'Serbia': '塞尔维亚', 'Croatia': '克罗地亚', 'Bulgaria': '保加利亚',
  'New Zealand': '新西兰', 'Nepal': '尼泊尔', 'Bhutan': '不丹', 'Bangladesh': '孟加拉国',
  'Sri Lanka': '斯里兰卡', 'Israel': '以色列', 'United Arab Emirates': '阿联酋',
  'Qatar': '卡塔尔', 'Kuwait': '科威特', 'Oman': '阿曼', 'Yemen': '也门', 'Jordan': '约旦',
  'Syria': '叙利亚', 'Lebanon': '黎巴嫩', 'Georgia': '格鲁吉亚', 'Armenia': '亚美尼亚',
  'Azerbaijan': '阿塞拜疆', 'Uzbekistan': '乌兹别克斯坦', 'Turkmenistan': '土库曼斯坦',
  'Kyrgyzstan': '吉尔吉斯斯坦', 'Tajikistan': '塔吉克斯坦', 'Cuba': '古巴',
  'Venezuela': '委内瑞拉', 'Ecuador': '厄瓜多尔', 'Bolivia': '玻利维亚',
  'Paraguay': '巴拉圭', 'Uruguay': '乌拉圭', 'Greenland': '格陵兰（丹麦）',
  'Iceland': '冰岛', 'Ireland': '爱尔兰', 'Morocco': '摩洛哥', 'Algeria': '阿尔及利亚',
  'Libya': '利比亚', 'Tunisia': '突尼斯', 'Sudan': '苏丹', 'Tanzania': '坦桑尼亚',
  'Angola': '安哥拉', 'Mozambique': '莫桑比克', 'Zimbabwe': '津巴布韦',
  'Botswana': '博茨瓦纳', 'Namibia': '纳米比亚', 'Madagascar': '马达加斯加',
  'Somalia': '索马里', 'Ghana': '加纳', 'Ivory Coast': '科特迪瓦', 'Senegal': '塞内加尔',
  'Mali': '马里', 'Fiji': '斐济', 'Papua New Guinea': '巴布亚新几内亚',
  'Antarctica': '南极洲', 'Taiwan': '台湾',
};

export function createLeafletEngine(options: MapEngineOptions): Promise<MapEngine> {
  return Promise.resolve().then(() => {
    // 无底图：海洋底色 + 真实水系层（简洁地理参照）
    const map = L.map(options.container, {
      center: [options.center[1], options.center[0]],
      zoom: options.zoom,
      zoomControl: true,
      attributionControl: false,
      // 无底图设计下开启平滑动画（动图式过渡），不会出现瓦片白屏
      zoomAnimation: true,
      markerZoomAnimation: true,
      fadeAnimation: true,
      zoomSnap: 0.25,
      // 滚轮步进更细、去抖更短：缩放跟手，配合"累积阈值换层级"不产生拖拽感
      wheelPxPerZoomLevel: 160,
      wheelDebounceTime: 20,
      // 缩放下限：最小到"世界地图刚好铺满屏幕"（z=3），不会缩到地球只剩邮票大
      minZoom: 3,
      // 平移边界：限制在世界范围内（留少量余量），避免拖出空白
      maxBounds: [
        [-85, -200],
        [85, 200],
      ],
      maxBoundsViscosity: 0.8,
    });
    // 海洋底色：常规世界地图的浅蓝海洋
    map.getContainer().style.background = '#d8e9f5';
    // 共享 Canvas 渲染器：世界衬托层与行政区划边界画在同一画布（添加顺序即层级：
    // 世界先画在底、省界后画在上），点击命中统一由该 renderer 处理——
    // 多个 Canvas renderer 叠放时点击只会落入最上层画布，这是共用渲染器的根本原因
    const mainRenderer = L.canvas({ padding: 0.3 });
    // 调试句柄（e2e/排障用）
    (window as unknown as Record<string, unknown>).__leafletMap = map;

    // 真实水系层（Natural Earth 10m 河流/湖泊）：pane 380（世界衬托层之上、行政区之下），
    // Canvas 渲染、非交互、跨层级常驻——下钻到省/市/县仍是地理参照
    let destroyed = false;
    if (!map.getPane('water')) {
      const pane = map.createPane('water');
      pane.style.zIndex = '380';
      pane.style.pointerEvents = 'none';
    }
    const waterRenderer = L.canvas({ pane: 'water', padding: 0.3 });
    const waterLayer = L.layerGroup();
    waterLayer.addTo(map);
    fetch(withSharecode('/api/geo/water'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(({ rivers, lakes, terrain, marine }: { rivers: WaterFeature[]; lakes: WaterFeature[]; terrain?: WaterFeature[]; marine?: { name: string; center: [number, number] }[] }) => {
        if (destroyed) return; // 引擎已销毁
        // 海域标注（世界主要海洋/边缘海/海湾，斜体蓝字）
        if (marine?.length) {
          const marineIcon = (text: string) =>
            L.divIcon({
              className: 'water-label-wrap',
              html: `<span class="water-label marine-label">${text}</span>`,
              iconSize: [0, 0],
            });
          for (const m of marine) {
            const zh = MARINE_ZH[m.name];
            if (!zh) continue;
            waterLayer.addLayer(L.marker([m.center[1], m.center[0]], { icon: marineIcon(zh), interactive: false }));
          }
        }
        // 地形起伏层（山脉/高原晕染）：pane 360（世界衬托层之上、水系之下），
        // 低对比高地晕染——只提供"起伏感"，不与主体争夺注意力
        if (terrain?.length) {
          if (!map.getPane('terrain')) {
            const pane = map.createPane('terrain');
            pane.style.zIndex = '360';
            pane.style.pointerEvents = 'none'; // 不能挡住世界层国家的点击
          }
          const terrainRenderer = L.canvas({ pane: 'terrain', padding: 0.3 });
          for (const t of terrain) {
            const latlngs = coordsToLatLngs(t.coordinates);
            const flat = Array.isArray(latlngs[0]) && Array.isArray(latlngs[0][0])
              ? (latlngs as L.LatLngExpression[][][])
              : [latlngs as L.LatLngExpression[][]];
            for (const ll of flat) {
              waterLayer.addLayer(
                L.polygon(ll, {
                  renderer: terrainRenderer,
                  color: '#d8cca8',
                  weight: 0.5,
                  opacity: 0.35,
                  fillColor: t.kind === 'plateau' ? '#f0e6cd' : '#ecdfc2',
                  fillOpacity: 0.32,
                  interactive: false,
                }),
              );
            }
          }
        }
        // 湖泊：稍深于海洋的水蓝，带柔和岸线
        for (const lake of lakes) {
          const latlngs = coordsToLatLngs(lake.coordinates);
          const flat = Array.isArray(latlngs[0]) && Array.isArray(latlngs[0][0])
            ? (latlngs as L.LatLngExpression[][][])
            : [latlngs as L.LatLngExpression[][]];
          for (const ll of flat) {
            waterLayer.addLayer(
              L.polygon(ll, {
                renderer: waterRenderer,
                color: '#97bfe0',
                weight: 0.8,
                opacity: 0.7,
                fillColor: '#bfddf3',
                fillOpacity: 0.9,
                interactive: false,
              }),
            );
          }
        }
        // 河流：低饱和水蓝细线
        for (const river of rivers) {
          for (const line of toLines(river.coordinates)) {
            waterLayer.addLayer(
              L.polyline(line, {
                renderer: waterRenderer,
                color: '#7db4de',
                weight: 1,
                opacity: 0.72,
                smoothFactor: 1,
                interactive: false,
              }),
            );
          }
        }
        // 主要河流/湖泊中文标注（白名单：中国主要河流 + 世界著名大河大湖）
        const labelIcon = (text: string) =>
          L.divIcon({ className: 'water-label-wrap', html: `<span class="water-label">${text}</span>`, iconSize: [0, 0] });
        const RIVER_LABEL_ALLOW = new Set([
          'Yangtze', 'Huang He', 'Amur', 'Xi Jiang', 'Yarlung Tsangpo', 'Tarim',
          'Amazon', 'Nile', 'Mississippi', 'Ob', 'Yenisey', 'Lena', 'Volga',
          'Danube', 'Rhine', 'Ganges', 'Indus', 'Congo', 'Mackenzie', 'Saint Lawrence',
        ]);
        const LAKE_LABEL_ALLOW = new Set(['Qinghai Hu', 'Poyang Hu', 'Dongting Hu', 'Tai Hu', 'Baikal', 'Caspian Sea', 'Superior', 'Victoria Nyanza', 'Balkhash']);
        const ringCount = (c: unknown): number =>
          Array.isArray(c) && typeof c[0] === 'number'
            ? 1
            : (c as unknown[]).reduce((s: number, x: unknown) => s + ringCount(x), 0);
        for (const river of rivers) {
          if (!RIVER_LABEL_ALLOW.has(river.name)) continue;
          const zh = RIVER_ZH[river.name];
          if (!zh) continue;
          const lines = toLines(river.coordinates);
          const longest = lines.reduce((a, b) => (b.length > a.length ? b : a), lines[0]);
          const mid = longest[Math.floor(longest.length / 2)];
          if (mid) waterLayer.addLayer(L.marker(mid, { icon: labelIcon(zh), interactive: false }));
        }
        for (const lake of lakes) {
          if (!LAKE_LABEL_ALLOW.has(lake.name)) continue;
          const zh = lake.nameZh || LAKE_ZH[lake.name];
          if (!zh) continue;
          const latlngs = coordsToLatLngs(lake.coordinates);
          const first = (Array.isArray(latlngs[0]) && typeof latlngs[0][0] === 'number' ? latlngs : latlngs[0]) as L.LatLngExpression[];
          const mid = first[Math.floor(first.length / 2)];
          if (mid) waterLayer.addLayer(L.marker(mid as L.LatLngExpression, { icon: labelIcon(zh), interactive: false }));
        }
      })
      .catch(() => {
        // 水系数据缺失不影响地图本体
      });

    map.on('click', (e: L.LeafletMouseEvent) => {
      options.onMapClick?.([e.latlng.lng, e.latlng.lat]);
    });

    const engine: MapEngine = {
      destroy() {
        destroyed = true;
        map.remove();
      },

      setCenter([lng, lat], zoom) {
        moveMapViewport(map, [lat, lng], zoom, window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      },

      fitBounds([[lng1, lat1], [lng2, lat2]], padding = 40, insets) {
        const bounds = L.latLngBounds([lat1, lng1], [lat2, lng2]);
        const paddingTopLeft = L.point(padding + (insets?.left ?? 0), padding + (insets?.top ?? 0));
        const paddingBottomRight = L.point(padding + (insets?.right ?? 0), padding + (insets?.bottom ?? 0));
        const zoom = Math.min(map.getMaxZoom(), map.getBoundsZoom(bounds, false, paddingTopLeft.add(paddingBottomRight)));
        // Match Leaflet's projected bounds center (a latitude midpoint is inaccurate for large areas).
        const midpoint = map.project(bounds.getSouthWest(), zoom).add(map.project(bounds.getNorthEast(), zoom)).divideBy(2);
        // Same pixel offset as Leaflet's native asymmetric fitBounds padding; retain the shared interruptible transition.
        const paddingOffset = paddingBottomRight.subtract(paddingTopLeft).divideBy(2);
        const center = map.unproject(midpoint.add(paddingOffset), zoom);
        moveMapViewport(map, [center.lat, center.lng], zoom, window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      },

      /**
       * 渲染子级边界（可点击下钻），每个区域带中文地名常显 label。
       * - highlightedAdcode：高亮的区域（强调色）
       */
      addBoundaryLayer(features, opts) {
        // 使用共享 mainRenderer（与世界衬托层同画布，点击命中统一；Canvas 下多边形点击事件可用）
        const layer = L.layerGroup();

        features.forEach((f) => {
          const latlngs = coordsToLatLngs(f.coordinates);
          const isHigh = opts?.highlightedAdcode === f.adcode;
          // 乡镇示意范围用更淡更细的样式，与省/市/区县边界区分开——
          // 让用户能分辨"这是推算的示意，不是实测边界"
          const isTown = f.level === 'town';
          const base = isTown ? TOWN_AREA_STYLE : REGION_AREA_STYLE;
          const poly = L.polygon(latlngs, {
            renderer: mainRenderer,
            color: isHigh ? '#ff7a3d' : base.color,
            weight: isHigh ? 3 : base.weight,
            opacity: isHigh ? 1 : base.opacity,
            fillColor: isHigh ? '#ff7a3d' : base.fillColor,
            fillOpacity: isHigh ? 0.22 : base.fillOpacity,
          });
          poly.on('click', (e) => {
            L.DomEvent.stopPropagation(e.originalEvent);
            options.onRegionClick({
              adcode: f.adcode,
              name: f.name,
              level: f.level ?? 'district',
              parentAdcode: f.parentAdcode ?? '',
              center: f.center ?? [0, 0],
            });
          });
          layer.addLayer(poly);

          // 中文地名 label：可点击下钻（标签常显；hover 有放大反馈）
          const labelPos = polygonCentroid(f.coordinates) ?? (f.center ? [f.center[1], f.center[0]] : null);
          if (labelPos && f.name) {
            const label = L.marker([labelPos[1], labelPos[0]], {
              icon: labelIcon(f.name, { highlighted: isHigh }),
              interactive: true,
              keyboard: false,
              riseOnHover: true,
            });
            label.on('click', (e) => {
              L.DomEvent.stopPropagation((e as L.LeafletMouseEvent).originalEvent);
              options.onRegionClick({
                adcode: f.adcode,
                name: f.name,
                level: f.level ?? 'district',
                parentAdcode: f.parentAdcode ?? '',
                center: (f.center ?? (labelPos.slice().reverse() as [number, number])) as [number, number],
              });
            });
            layer.addLayer(label);
          }
        });

        layer.addTo(map);

        let highlighted = false;
        const result: BoundaryLayerResult = {
          remove() {
            layer.remove();
          },
          setHighlight(on) {
            if (highlighted === on) return;
            highlighted = on;
          layer.eachLayer((lay) => {
            if (lay instanceof L.Polygon) {
              lay.setStyle({
                color: on ? '#ff7a3d' : '#8fb3d9',
                fillColor: on ? '#ff7a3d' : '#7ba7d9',
                fillOpacity: on ? 0.2 : 0.05,
                weight: on ? 3 : 1.2,
              });
            }
          });
          },
        };
        return result;
      },

      /** 世界衬托层：常规世界地图样式 + 国家可点击（跳转外部地图）。
       *  使用共享 mainRenderer（与省界同画布）：世界先画在底层，点击命中统一处理。 */
      drawNeighborLayer(features) {
        const layer = L.layerGroup();
        features.forEach((f) => {
          const latlngs = coordsToLatLngs(f.coordinates);
          const poly = L.polygon(latlngs, {
            renderer: mainRenderer,
            color: '#b3ab99',
            weight: 0.6,
            opacity: 0.55,
            fillColor: '#f4f0e4',
            fillOpacity: 1,
          });
          // 点击国家 → 弹出卡片，跳转外部地图查看（中国本体不在此层，下钻不受影响）
          const zh = COUNTRY_ZH[f.name];
          poly.on('click', (e) => {
            L.DomEvent.stopPropagation(e.originalEvent);
            const center = polygonCentroid(f.coordinates);
            const osm = center
              ? `https://www.openstreetmap.org/#map=5/${center[1].toFixed(2)}/${center[0].toFixed(2)}`
              : `https://www.openstreetmap.org/search?query=${encodeURIComponent(f.name)}`;
            const amap = `https://ditu.amap.com/search?query=${encodeURIComponent(zh ?? f.name)}`;
            L.popup({ closeButton: true, autoPan: false, offset: [0, -4] })
              .setLatLng(e.latlng)
              .setContent(
                `<div class="country-pop"><b>${zh ?? f.name}</b><span class="country-pop-en">${zh ? f.name : ''}</span>` +
                  `<div class="country-pop-links">` +
                  `<a href="${osm}" target="_blank" rel="noopener noreferrer">🌍 OSM 查看</a>` +
                  `<a href="${amap}" target="_blank" rel="noopener noreferrer">🧭 高德搜索</a>` +
                  `</div></div>`,
              )
              .openOn(map);
          });
          poly.bindTooltip(zh ?? f.name, { sticky: true, direction: 'top', className: 'country-tip' });
          layer.addLayer(poly);
        });
        layer.addTo(map);
        return {
          remove() {
            layer.remove();
          },
        };
      },

      drawRegionOutline(coordinates, opts) {
        const latlngs = coordsToLatLngs(coordinates);
        const isMulti = Array.isArray(latlngs[0]) && Array.isArray(latlngs[0][0]) && Array.isArray(latlngs[0][0][0]);
        const polygons: L.LatLngExpression[][][] = isMulti
          ? (latlngs as L.LatLngExpression[][][])
          : [latlngs as L.LatLngExpression[][]];
        const lines = polygons.map((poly) =>
          L.polyline(poly, {
            color: opts?.color ?? '#ff7a3d',
            weight: opts?.weight ?? 4,
            opacity: 0.95,
          }).addTo(map),
        );
        return { remove: () => lines.forEach((l) => l.remove()) };
      },

      addMarkers(markers, opts) {
        const handles: MarkerHandle[] = [];
        // 三档尺寸：远视距用小圆点（不遮挡省市轮廓），近视距才显示完整图标与名称
        const tierForZoom = (z: number): 'dot' | 'sm' | 'lg' => (z < 6.5 ? 'dot' : z < 9 ? 'sm' : 'lg');
        const sizeForTier = (t: 'dot' | 'sm' | 'lg'): number => (t === 'dot' ? 12 : t === 'sm' ? 22 : 32);
        const iconFor = (m: AttractionMarker, tier: 'dot' | 'sm' | 'lg') => {
          const s = sizeForTier(tier);
          return L.divIcon({
            className: 'attr-marker-wrap',
            html: `<div class="attr-marker tier-${tier}" style="--c:${(TYPE_META[m.type] ?? TYPE_META['4A']).color}">
      <span class="attr-marker-inner">${(TYPE_META[m.type] ?? TYPE_META['4A']).icon}</span>
      <span class="attr-marker-name">${m.name}</span>
    </div>`,
            iconSize: [s, s],
            iconAnchor: [s / 2, s / 2],
          });
        };

        const live = new Map<L.Marker, AttractionMarker>();
        let currentTier = tierForZoom(map.getZoom());
        const updateSizes = () => {
          const nextTier = tierForZoom(map.getZoom());
          if (nextTier === currentTier) return;
          currentTier = nextTier;
          live.forEach((att, mk) => {
            mk.setIcon(iconFor(att, currentTier));
          });
        };

        markers.forEach((m) => {
          if (opts?.visible && !opts.visible(m)) return;
          const marker = L.marker([m.location[1], m.location[0]], {
            icon: iconFor(m, currentTier),
          }).addTo(map);
          live.set(marker, m);
          marker.on('click', (e) => {
            L.DomEvent.stopPropagation(e.originalEvent);
            options.onAttractionClick(m);
          });
          marker.on('mouseover', () => (marker as L.Marker).openTooltip());
          // 悬停时才计算邻近景点距离，避免切层时为全部标记重复排序。
          const tooltipFor = opts?.tooltipFor;
          marker.bindTooltip(tooltipFor ? () => tooltipFor(m) : m.name, {
            direction: 'top',
            offset: L.point(0, -14),
            className: 'attr-tip-wrap',
            sticky: false,
          });

          handles.push({
            remove: () => {
              if (!live.delete(marker)) return;
              marker.remove();
              if (live.size === 0) map.off('zoomend', updateSizes);
            },
            setPosition([lng, lat]) {
              marker.setLatLng([lat, lng]);
            },
          });
        });

        if (live.size > 0) map.on('zoomend', updateSizes);
        return handles;
      },

      drawRoute(polylineCoords, opts) {
        const latlngs = polylineCoords.map(([lng, lat]) => [lat, lng] as [number, number]);
        const line = L.polyline(latlngs, {
          color: opts?.color ?? '#ff7a3d',
          weight: 5,
          opacity: 0.9,
          dashArray: opts?.dashed ? '9 7' : undefined,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(map);
        return { remove: () => line.remove() };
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
          const marker = L.marker([stop.location[1], stop.location[0]], {
            icon: L.divIcon({ className: 'trip-route-marker-wrap', html: badge, iconSize: [36, 36], iconAnchor: [18, 18] }),
            title: label,
            alt: label,
            zIndexOffset: 1000,
            bubblingMouseEvents: false,
          }).addTo(map);
          marker.bindTooltip(tip, { direction: 'top', offset: L.point(0, -20), className: 'attr-tip-wrap' });
          marker.on('click', (event) => {
            L.DomEvent.stopPropagation(event.originalEvent);
            marker.openTooltip();
          });
          return marker;
        });
        let removed = false;
        return {
          remove() {
            if (removed) return;
            removed = true;
            markers.forEach((marker) => marker.remove());
          },
        };
      },

      drawMeasureLine(a, b) {
        const line = L.polyline(
          [
            [a[1], a[0]],
            [b[1], b[0]],
          ],
          { color: '#52c41a', weight: 3, dashArray: '8 6', opacity: 0.9 },
        ).addTo(map);
        return { remove: () => line.remove() };
      },

      drawPointArea(v, onDrill, opts) {
        // 样式集中到 constants.ts，此处只处理渲染细节
        const showCircle = opts?.withCircle !== false;
        // 关键：显式指定 renderer: mainRenderer —— 否则 Leaflet 会懒加载独立 SVG
        // 渲染器（z-index 200），而省界画在共享 Canvas 上（z-index 100），
        // 两者不在同一渲染管线，SVG 抗锯齿会让圆圈边缘显得"模糊"。
        let circle: L.Circle | null = null;
        if (showCircle) {
          circle = L.circle([v.center[1], v.center[0]], {
            radius: v.radiusMeters,
            color: POINT_AREA_STYLE.color,
            fillColor: POINT_AREA_STYLE.fillColor,
            weight: POINT_AREA_STYLE.weight,
            opacity: POINT_AREA_STYLE.opacity,
            fillOpacity: POINT_AREA_STYLE.fillOpacity,
            dashArray: POINT_AREA_STYLE.dashArray,
            renderer: mainRenderer,
          }).addTo(map);
          circle.on('click', (e) => {
            L.DomEvent.stopPropagation(e.originalEvent);
            onDrill();
          });
        }
        const marker = L.marker([v.center[1], v.center[0]], {
          icon: L.divIcon({
            className: 'attr-marker-wrap',
            html: `<div class="point-marker village-marker" style="--c:${POINT_AREA_STYLE.markerColor}"><span class="attr-marker-inner">🏘️</span></div>`,
            iconSize: [30, 30],
            iconAnchor: [15, 15],
          }),
        }).addTo(map);
        marker.bindTooltip(v.name, { direction: 'top' });
        marker.on('click', (e) => {
          L.DomEvent.stopPropagation(e.originalEvent);
          onDrill();
        });
        return { remove: () => { circle?.remove(); marker.remove(); } };
      },

      // 测距逻辑由父组件根据 store 状态处理，引擎无需感知
      setMeasureMode() {},
    };

    return engine;
  });
}
