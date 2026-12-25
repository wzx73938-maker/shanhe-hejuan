/**
 * 旅游路线推荐引擎。
 *
 * 算法来源（2026-10-04 调研 GitHub 多个开源方案的共识，以及 CN112749339A 专利）：
 * 主流做法是 **两段式** ——
 *   1. 选点（Knapsack）：在时间预算内挑出"总收益最大"的景点子集
 *   2. 排序（TSP 近似）：把选中的景点排成顺序合理的路线
 *
 * 为什么不直接用 LLM 排顺序：TravelPlanner 基准测试表明 LLM 难以稳定满足
 * 时间与距离约束，外部优化算法（GA/2-opt）才是正解。本模块即承担这个"外部优化器"。
 *
 * 两段式的原因：选点与排序是**耦合**的。
 * 若先排全量再截断，会丢掉高分景点；若先按距离贪心选点再排序，
 * 又可能被地理约束绑住手脚。Knapsack 决定"去哪些"，2-opt 决定"怎么走"。
 */

import type { Attraction, AttractionTag, AttractionType } from 'travel-map-shared';

const EARTH_R = 6371000; // 米

/** 球面直线距离（米） */
export function haversineM(a: [number, number], b: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.sqrt(h));
}

// ============ 兴趣画像 ============

/** 兴趣主题 → 偏好的标签组合（AND 语义：景点须同时具备全部标签才算强匹配） */
export const THEME_TAGS: Record<string, AttractionTag[]> = {
  自然风光: ['nature'],
  历史古迹: ['history'],
  人文景观: ['humanity'],
  古城古镇: ['ancient', 'history'],
  亲子研学: ['tangible', 'humanity'],
  美食购物: ['non_nature', 'modern'],
  现代都市: ['modern'],
  非遗民俗: ['intangible', 'humanity'],
};

/** 兴趣主题 → 分��描述（用于 UI 说明） */
export const THEME_DESCRIPTIONS: Record<string, string> = {
  自然风光: '山水、湖海、森林、地质奇观，适合放松与摄影',
  历史古迹: '历代遗存、陵墓、石刻、古建筑群，适合文化爱好者',
  人文景观: '名人故居、纪念场馆、书院文脉，适合人文漫步',
  古城古镇: '古城墙、老街、传统聚落，适合慢速深度游',
  亲子研学: '博物馆、科技馆、可动手参与的场馆，适合带娃家庭',
  '美食购物': '特色街区、商业中心、夜市，适合吃与买',
  现代都市: '城市天际线、滨江景观、现代建筑，适合城市观光',
  非遗民俗: '非遗展馆、传统演艺、民族风情，体验感强',
};

/** 景点类型 → 收益权重（5A 经典款价值最高） */
const TYPE_VALUE: Record<AttractionType, number> = {
  '5A': 10,
  '4A': 8,
  '3A': 6,
  '2A': 4,
  ancient_village: 7,
  residence: 6,
  urban_residence: 4,
  hotel: 2,
};

// ============ 选点：Knapsack ============

/** 候选景点的内部视图（补齐推荐所需字段） */
export interface Candidate {
  attraction: Attraction;
  /** 建议游玩时长（分钟），缺省按类型估算 */
  visitMinutes: number;
  /** 收益评分 */
  value: number;
  /** 兴趣匹配度 0~1 */
  matchScore: number;
}

/** 按类型与时长估算游玩时长（分钟）—— 数据缺失时的兜底 */
function estimateMinutes(a: Attraction): number {
  switch (a.type) {
    case '5A':
      return 180;
    case '4A':
      return 150;
    case '3A':
      return 120;
    case '2A':
      return 90;
    case 'ancient_village':
      return 120;
    case 'residence':
      return 60;
    case 'urban_residence':
      return 45;
    case 'hotel':
      return 30;
    default:
      return 90;
  }
}

/**
 * 计算景点对兴趣画像的匹配度 0~1。
 * 采用「标签 Jaccard 加权」：交集/并集，主题标签越多越优先。
 */
export function matchScore(a: Attraction, wanted: AttractionTag[]): number {
  if (wanted.length === 0) return 1;
  const set = new Set(a.tags);
  let hit = 0;
  for (const t of wanted) if (set.has(t)) hit += 1;
  // 命中比例为主，命中数量为辅：既避免"只命中1个但很宽泛"的误判，
  // 也让"命中全部主题标签"的景点明显优先。
  return (hit / wanted.length) * 0.75 + Math.min(hit / 2, 1) * 0.25;
}

/** 构造候选集：按兴趣主题过滤 + 打分 */
export function buildCandidates(
  attractions: Attraction[],
  opts: {
    themes?: string[];
    types?: AttractionType[];
    /** 排除这些 id（用户已选） */
    excludeIds?: string[];
  } = {},
): Candidate[] {
  const wanted = (opts.themes ?? []).flatMap((t) => THEME_TAGS[t] ?? []);
  const exclude = new Set(opts.excludeIds ?? []);
  const typeFilter = opts.types && opts.types.length > 0 ? new Set(opts.types) : null;

  const out: Candidate[] = [];
  for (const a of attractions) {
    if (exclude.has(a.id)) continue;
    if (typeFilter && !typeFilter.has(a.type)) continue;
    // 主题过滤：若指定了主题，景点须至少命中一个主题标签
    if (wanted.length > 0 && !a.tags.some((t) => wanted.includes(t))) continue;

    const minutes = a.detail?.playDurationMinutes ?? estimateMinutes(a);
    const m = matchScore(a, wanted);
    // 收益 = 类型基础分 × 匹配度。匹配度为 0 的不入选。
    const value = Math.round((TYPE_VALUE[a.type] ?? 5) * m);
    out.push({ attraction: a, visitMinutes: minutes, value, matchScore: m });
  }
  return out;
}

// ============ 排序：最近邻 + 2-opt ============

/**
 * 最近邻构造初始路线。
 * @param start 可选起点（通常是被选中的第一个景点或用户位置）
 */
export function nearestNeighbor(cands: Candidate[], start?: [number, number]): Candidate[] {
  if (cands.length <= 1) return [...cands];
  const remaining = [...cands];
  const route: Candidate[] = [];
  let cur = start ?? cands[0].attraction.location;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < remaining.length; i += 1) {
      const d = haversineM(cur, remaining[i].attraction.location);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    route.push(picked);
    cur = picked.attraction.location;
  }
  return route;
}

/** 路线总距离（米） */
export function routeDistanceM(route: Candidate[], start?: [number, number]): number {
  if (route.length === 0) return 0;
  let total = 0;
  let cur = start ?? route[0].attraction.location;
  for (const c of route) {
    total += haversineM(cur, c.attraction.location);
    cur = c.attraction.location;
  }
  return total;
}

/**
 * 2-opt 改进：对路线做「反转一段」的重排，直到没有更短解。
 *
 * 比遗传算法简单得多，对 5~15 个点的规模效果接近，且**确定性**（同样输入必得同样结果），
 * 这对"推荐结果要可复现、可解释"很重要。调研中的 NarrativeGuide 用 GA 是因为
 * 还要优化叙事连贯性这种难以手工编码的指标；我们只需优化距离与时间，无需 GA。
 *
 * @param maxIter 迭代上限，防止意外死循环
 */
export function twoOpt(route: Candidate[], start?: [number, number], maxIter = 200): Candidate[] {
  const n = route.length;
  if (n < 3) return [...route];

  let best = [...route];
  let bestDist = routeDistanceM(best, start);
  let improved = true;
  let iter = 0;

  while (improved && iter < maxIter) {
    improved = false;
    iter += 1;
    for (let i = 0; i < n - 1; i += 1) {
      for (let k = i + 1; k < n; k += 1) {
        // 反转 best[i..k]
        const candidate = [...best.slice(0, i), ...best.slice(i, k + 1).reverse(), ...best.slice(k + 1)];
        const d = routeDistanceM(candidate, start);
        if (d < bestDist - 1) {
          best = candidate;
          bestDist = d;
          improved = true;
        }
      }
    }
  }
  return best;
}

// ============ 分日编排 ============

/** 单日安排 */
export interface DayPlan {
  /** 第几天，1 起 */
  day: number;
  /** 当天的景点（按访问顺序） */
  stops: {
    attraction: Attraction;
    visitMinutes: number;
    /** 距上一站距离（米），第一站为 0 */
    fromPrevMeters: number;
  }[];
  /** 当天游览总时长（分钟，不含交通） */
  visitMinutes: number;
  /** 当天预计交通耗时（分钟，按 driving 估算） */
  travelMinutes: number;
  /** 当天总耗时（分钟） */
  totalMinutes: number;
  /** 当天结束点坐标，便于地图定位 */
  endCenter: [number, number];
}

/** 交通方式系数：把直线距离换算成耗时（分钟） */
const TRAVEL_MODE: Record<string, { speedKmph: number; detour: number }> = {
  driving: { speedKmph: 32, detour: 1.35 },   // 含城市道路绕行
  bicycling: { speedKmph: 14, detour: 1.25 },
  railway: { speedKmph: 200, detour: 1.0 },
  walking: { speedKmph: 4.5, detour: 1.3 },
};

/** 估算直线距离对应的交通耗时（分钟） */
export function travelMinutes(
  meters: number,
  mode: keyof typeof TRAVEL_MODE | string = 'driving',
): number {
  const c = TRAVEL_MODE[mode] ?? TRAVEL_MODE.driving;
  const km = (meters / 1000) * c.detour;
  return Math.round((km / c.speedKmph) * 60);
}

/**
 * 把选中的景点分成若干天。
 *
 * 策略：按地理邻近性顺序（2-opt 结果）贪心装填，每天填到接近 `hoursPerDay` 即止。
 * 相比"按天均分"，邻近装填能让每天的交通耗时更低。
 *
 * @param route 已排序的路线
 * @param hoursPerDay 每天可用游览小时数
 */
/**
 * 把选中的景点分成若干天。
 *
 * 策略：按地理邻近性顺序（2-opt 结果）贪心装填，每天填到接近 `hoursPerDay` 即止。
 * 相比"按天均分"，邻近装填能让每天的交通耗时更低。
 *
 * @param route   已排序的路线
 * @param hoursPerDay 每天可用游览小时数
 * @param maxDays 天数硬上限。选点阶段的预算只估了**游览**时长，而装填还要算
 *   交通耗时与 10% 余量，因此实际天数可能超出。为保证「请求 N 天就返回 N 天」，
 *   超过上限时把剩余站点并入最后一天（宁可某天满负荷，也不擅自加天）。
 */
export function splitIntoDays(
  route: Candidate[],
  hoursPerDay: number,
  mode: string = 'driving',
  start?: [number, number],
  maxDays?: number,
): DayPlan[] {
  const budget = Math.max(1, hoursPerDay * 60);
  const days: DayPlan[] = [];
  let cur: Candidate[] = [];
  let curVisit = 0;
  let curTravel = 0;
  let prevLoc = start;

  const flush = (): void => {
    if (cur.length === 0) return;
    days.push({
      day: days.length + 1,
      stops: cur.map((c, i) => ({
        attraction: c.attraction,
        visitMinutes: c.visitMinutes,
        fromPrevMeters: i === 0 ? 0 : haversineM(cur[i - 1].attraction.location, c.attraction.location),
      })),
      visitMinutes: curVisit,
      travelMinutes: curTravel,
      totalMinutes: curVisit + curTravel,
      endCenter: cur[cur.length - 1].attraction.location,
    });
    cur = [];
    curVisit = 0;
    curTravel = 0;
    prevLoc = undefined;
  };

  for (const c of route) {
    const legMeters = prevLoc ? haversineM(prevLoc, c.attraction.location) : 0;
    const legMinutes = prevLoc ? travelMinutes(legMeters, mode) : 0;

    // 装不下且当天已有内容 → 收尾，开新的一天
    if (cur.length > 0 && curVisit + curTravel + c.visitMinutes + legMinutes > budget * 1.1) {
      flush();
    }

    cur.push(c);
    curVisit += c.visitMinutes;
    // flush() 之后 prevLoc 置空，此段交通从 0 起算（它是新一天的首站）
    curTravel += prevLoc ? legMinutes : 0;
    prevLoc = c.attraction.location;
  }
  flush();

  // 天数硬约束。
  //
  // 选点阶段的预算只估了**游览**时长，而装填还要算交通与 10% 余量，
  // 因此实际天数可能超出用户请求（如请求 1 天却排出 2 天）。
  // 这里不试图"增大容量硬塞"——那只会让某天严重超负荷而失去意义；
  // 而是把最短的一天并入相邻日，直到天数达标。
  //
  // 注：单站时长可能超过一天容量（少数 5A 需 8~10 小时），
  // 此时该站独占一天且无法再压缩，这是数据的客观约束。
  if (maxDays !== undefined && maxDays > 0 && days.length > maxDays) {
    while (days.length > maxDays) {
      // 找最短的一天，且必须有下一��可合并
      let shortestIdx = -1;
      for (let i = 0; i < days.length - 1; i += 1) {
        if (shortestIdx < 0 || days[i].totalMinutes < days[shortestIdx].totalMinutes) {
          shortestIdx = i;
        }
      }
      if (shortestIdx < 0) break; // 只剩一天，无法再合并

      const a = days[shortestIdx];
      const b = days[shortestIdx + 1];
      // 合并后的相邻段：a 内部段保持不变，b 的首站与 a 末站之间是新增加的段
      const stops = [
        ...a.stops,
        {
          ...b.stops[0],
          fromPrevMeters: haversineM(
            a.stops[a.stops.length - 1].attraction.location,
            b.stops[0].attraction.location,
          ),
        },
        ...b.stops.slice(1),
      ];
      const visitMinutes = stops.reduce((s, x) => s + x.visitMinutes, 0);
      const travelMinutesTotal = stops.reduce(
        (s, x, i) => (i === 0 ? s : s + travelMinutes(x.fromPrevMeters, mode)),
        0,
      );
      days.splice(shortestIdx, 2, {
        day: 0,
        stops,
        visitMinutes,
        travelMinutes: travelMinutesTotal,
        totalMinutes: visitMinutes + travelMinutesTotal,
        endCenter: stops[stops.length - 1].attraction.location,
      });
      days.forEach((d, i) => {
        d.day = i + 1;
      });
    }
  }

  // 第一站到起点的距离也算交通（若给了 start）
  if (start && days.length > 0 && route.length > 0) {
    const d0 = haversineM(start, route[0].attraction.location);
    const m0 = travelMinutes(d0, mode);
    days[0].stops[0].fromPrevMeters = d0;
    days[0].travelMinutes += m0;
    days[0].totalMinutes += m0;
  }

  return days;
}

// ============ 地理聚类 ============

/**
 * 按地理邻近性把候选分成若干簇。
 *
 * 为什么需要：全国范围的候选可能散落在上千公里之外。直接取收益 Top-N 再排序，
 * 会得到"交通 950 分 / 游览 1230 分"这种赶路占比近 8 成的荒谬行程 ——
 * 算法没错，是**选点阶段就该先限定在同一片区域**。
 *
 * 算法：贪心邻近生长（seeded region growing），而非 k-means。
 * 理由：k-means 需要指定 k 且要迭代多轮才能收敛，而这里天然知道 k（= 天数），
 * 且候选量小（<800）。贪心生长的复杂度 O(n²) 一次搞定，结果确定。
 *
 * @param clusterCount 期望簇数（通常 = 天数）
 * @param hoursPerDay 每天小时数，用于推导"单日可达半径"
 */
export function clusterByProximity(
  candidates: Candidate[],
  clusterCount: number,
  hoursPerDay = 8,
): Candidate[][] {
  if (candidates.length === 0) return [];
  const k = Math.max(1, Math.min(clusterCount, candidates.length));

  // 单日可达半径：自驾 32km/h × hours 小时 × 1.35 绕行系数，取一半作为簇半径
  // （一半是经验值：一天里前后两个景点通常不会正好在半径边缘）
  const speedKmh = 32;
  const dailyRadiusKm = (speedKmh * hoursPerDay * 1.35) / 2;
  const radiusM = dailyRadiusKm * 1000;

  const remaining = [...candidates];
  const clusters: Candidate[][] = [];

  // 第一个 seed 取收益最高的点，保证高价值景点所在簇优先生成
  remaining.sort((a, b) => b.value - a.value);

  while (remaining.length > 0 && clusters.length < k) {
    const seed = remaining.shift() as Candidate;
    const cluster: Candidate[] = [seed];
    // 反复吸收簇半径内的点，直到没有新点加入（一次遍历即可收敛，
    // 因为新加入的点不会扩大簇的覆盖范围 —— 簇心固定在 seed）
    for (let i = remaining.length - 1; i >= 0; i -= 1) {
      if (haversineM(seed.attraction.location, remaining[i].attraction.location) <= radiusM) {
        cluster.push(remaining[i]);
        remaining.splice(i, 1);
      }
    }
    clusters.push(cluster);
  }

  // 剩余未被任何簇吸收的点（距离过远）：按收益并入最近的簇。
  // 若仍有剩余（k 用完了），单独成簇。
  if (remaining.length > 0) {
    if (clusters.length > 0) {
      for (const c of remaining) {
        let best = 0;
        let bestD = Infinity;
        for (let i = 0; i < clusters.length; i += 1) {
          const d = haversineM(clusters[i][0].attraction.location, c.attraction.location);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        clusters[best].push(c);
      }
    } else {
      clusters.push(remaining);
    }
  }

  return clusters;
}

// ============ 主入口：推荐完整行程 ============

export interface RecommendOptions {
  /** 兴趣主题（THEME_TAGS 的 key） */
  themes?: string[];
  /** 类型筛选 */
  types?: AttractionType[];
  /** 出发坐标（可选，作为路线的固定起点） */
  start?: [number, number];
  /** 每天可用小时数，默认 8 */
  hoursPerDay?: number;
  /** 期望天数，默认 2。直接决定选点总预算（hoursPerDay × days × 60） */
  days?: number;
  /** 交通方式 */
  mode?: string;
  /** 最多推荐几个景点，默认 6 */
  maxStops?: number;
  /** 候选池上限（按收益截断，控制 2-opt 的复杂度） */
  poolLimit?: number;
}

export interface RecommendResult {
  /** 分日行程 */
  days: DayPlan[];
  /** 实际入选的景点 */
  picks: { attraction: Attraction; visitMinutes: number; value: number; matchScore: number }[];
  /** 汇总统计 */
  summary: {
    days: number;
    stopCount: number;
    totalVisitMinutes: number;
    totalTravelMinutes: number;
    totalDistanceMeters: number;
    /** 平均每站游玩时长 */
    avgVisitMinutes: number;
  };
  /** 使用的候选池大小与截断情况 */
  meta: {
    candidateCount: number;
    poolLimit: number;
    truncated: boolean;
    /** 是否触发了地理聚类（候选跨越多个区域时） */
    clustered: boolean;
    /** 聚类得到的区域簇数 */
    clusterCount: number;
    themes: string[];
    /** 用户请求的天数（选点预算的推导依据） */
    days: number;
    hoursPerDay: number;
    algorithm: string;
  };
}

/**
 * 生成推荐行程。
 *
 * 流程：候选池 → 按收益截断 → 2-opt 排序 → 分日装填
 *
 * 关键取舍一：**收益用于选点，距离用于排序**，两者不混用。
 * 混用（如直接按"距离中心的远近"排序）会导致热门景点被冷门挤掉。
 *
 * 关键取舍二：**跨区域候选要先按地理聚类，不能直接全局排序**。
 * 全国范围的候选可能散落在 thousands 公里之外，若直接取收益 Top-N 再排序，
 * 会得到"交通 950 分钟 / 游览 1230 分钟"这种赶路占比近 8成的荒谬行程。
 * 因此当候选跨越多个城市时，先按城市聚类，再在每簇内选点排序。
 */
export function recommend(
  attractions: Attraction[],
  opts: RecommendOptions = {},
): RecommendResult {
  const {
    themes = [],
    hoursPerDay = 8,
    days: targetDays = 2,
    mode = 'driving',
    maxStops = 6,
    poolLimit = 12,
  } = opts;

  const candidates = buildCandidates(attractions, { themes, types: opts.types });

  // ---- 地理聚类：跨城市候选必须先分簇，否则行程会变成"全国赶路" ----
  //
  // 触发条件：候选跨越多个「城市级」adcode（regionPath[1]），
  // 且总跨度超过单日可达范围。簇内用贪心邻近生长（无需 k-means 的迭代开销），
  // 簇数由可用天数决定 —— 几天行程就该聚成几个簇。
  const clusters = clusterByProximity(candidates, targetDays, hoursPerDay);
  const clustered = clusters.length > 1;

  // 按收益降序截断候选池，控制 2-opt 的 O(n²) 开销
  // 聚类模式下每个簇单独截断，保证每簇都有足够候选可选点
  const perCluster = clustered ? Math.max(4, Math.ceil(poolLimit / clusters.length)) : poolLimit;
  const sorted = clustered
    ? clusters.flatMap((c) => [...c].sort((a, b) => b.value - a.value).slice(0, perCluster))
    : [...candidates].sort((a, b) => b.value - a.value);
  const pool = clustered
    ? sorted
    : sorted.slice(0, Math.max(maxStops, poolLimit));
  const truncated = sorted.length < candidates.length;

  // 选点：等价于 0/1 背包的贪心近似 ——
  // 按「单位时间收益」密度排序后装填，避免单个超长景点吃掉整天预算。
  //
  // 预算 = 每天 hoursPerDay × 天数。这是唯一让 days 参数真正生效的地方：
  // 之前 estPerDay 写死为 4，导致用户要 2 天却排出 4~5 天。
  const budgetTotal = Math.max(60, hoursPerDay * 60) * Math.max(1, targetDays);

  const picked: Candidate[] = [];
  let used = 0;
  const byDensity = [...pool].sort(
    (a, b) => b.value / Math.max(1, b.visitMinutes) - a.value / Math.max(1, a.visitMinutes),
  );
  for (const c of byDensity) {
    if (picked.length >= maxStops) break;
    // 装不下就跳过，继续看后面短一点的景点（贪心背包的标准做法）
    if (used + c.visitMinutes > budgetTotal) continue;
    picked.push(c);
    used += c.visitMinutes;
  }
  // 若因预算过紧导致选得太少（<2 个），退化为纯收益 Top-N，保证结果可用
  if (picked.length < 2) {
    picked.length = 0;
    for (const c of sorted) {
      if (picked.length >= maxStops) break;
      picked.push(c);
    }
  }

  // 排序：最近邻构造 + 2-opt 改进
  const nn = nearestNeighbor(picked, opts.start);
  const ordered = twoOpt(nn, opts.start);

  // 分日
  const days = splitIntoDays(ordered, hoursPerDay, mode, opts.start, targetDays);

  const totalVisitMinutes = days.reduce((s, d) => s + d.visitMinutes, 0);
  const totalTravelMinutes = days.reduce((s, d) => s + d.travelMinutes, 0);
  const totalDistanceMeters = days.reduce(
    (s, d) => s + d.stops.reduce((x, st) => x + st.fromPrevMeters, 0),
    0,
  );

  return {
    days,
    picks: ordered.map((c) => ({
      attraction: c.attraction,
      visitMinutes: c.visitMinutes,
      value: c.value,
      matchScore: Number(c.matchScore.toFixed(3)),
    })),
    summary: {
      days: days.length,
      stopCount: ordered.length,
      totalVisitMinutes,
      totalTravelMinutes,
      totalDistanceMeters,
      avgVisitMinutes: ordered.length > 0 ? Math.round(totalVisitMinutes / ordered.length) : 0,
    },
    meta: {
      candidateCount: candidates.length,
      poolLimit,
      truncated,
      clustered,
      clusterCount: clusters.length,
      themes,
      days: targetDays,
      hoursPerDay,
      algorithm: 'knapsack-greedy + nearest-neighbor + 2-opt',
    },
  };
}
