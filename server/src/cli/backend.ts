/**
 * 后端封装层 —— 对应 HARNESS.md 的 `utils/<software>_backend.py`。
 *
 * 职责（严格对应 HARNESS 的 backend 契约）：
 * 1. 判定 mock 模式并路由到离线算法（mock.ts）或真实高德（amapClient.ts）
 * 2. 实施限流 —— ⚠️ 这是本项目特有的必需项，详见下方说明
 * 3. 把底层错误翻译成 Agent 可自我纠错的清晰消息
 * 4. 记录每次调用的配额消耗，供 info status 命令内省
 *
 * ⚠️ 关于限流的必要性（Phase 1 分析结论）：
 * `lib/rateLimit.ts` 的令牌桶挂在 Express 路由上（`routes/route.ts:22`），
 * 而 `lib/amapClient.ts` 内部**没有任何限流**。CLI 直接函数调用会完全绕过
 * HTTP 层的保护，一次多景点路线规划就会打爆高德个人认证配额（5000 次/日）。
 * 因此 CLI 必须自行实施与 HTTP 层同等的限流标准。
 */

import type { DistanceResult, RouteMode, RouteResult } from 'travel-map-shared';
import { isMockMode } from '../config.js';
import { routeByMode, measureDistance } from '../lib/amapClient.js';
import { mockDistance, mockRoute } from '../lib/mock.js';

/** 限流参数 —— 与 lib/rateLimit.ts:43 的 amapRateLimit 保持一致 */
const RATE_PER_SECOND = 2;
const BURST = 10;

const MODES: RouteMode[] = ['driving', 'bicycling', 'railway'];

/** 配额消耗统计（供 info status 内省） */
export interface QuotaStats {
  /** 累计高德调用次数（mock 模式恒为 0） */
  amapCalls: number;
  /** mock 模式命中的次数 */
  mockCalls: number;
  /** 因限流而等待的总毫秒数 */
  throttleWaitMs: number;
  /** 当前是否处于 mock 模式 */
  isMock: boolean;
}

const quota: QuotaStats = {
  amapCalls: 0,
  mockCalls: 0,
  throttleWaitMs: 0,
  isMock: isMockMode(),
};

/** 读取当前配额统计（供 info status 使用） */
export function getQuotaStats(): QuotaStats {
  return { ...quota, isMock: isMockMode() };
}

/**
 * 令牌桶限流器。
 * 桶容量 BURST，按 RATE_PER_SECOND 匀速补充；取令牌不足时 sleep 等待。
 * 与 HTTP 层的区别：HTTP 层是中间件（超限返回 429），CLI 层选择 sleep 等待——
 * 因为 Agent 的语义是"我需要这个结果"，而非"请稍后重试"。
 */
class TokenBucket {
  private tokens: number;
  private lastRefill = Date.now();

  constructor(
    private readonly ratePerSecond: number,
    private readonly capacity: number,
  ) {
    this.tokens = capacity;
  }

  /** 取一个令牌，必要时等待 */
  async take(): Promise<void> {
    for (;;) {
      this.refill();
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      // 需要等待的时间：补满 1 个令牌所需毫秒
      const deficit = 1 - this.tokens;
      const waitMs = Math.max(10, Math.ceil((deficit / this.ratePerSecond) * 1000));
      quota.throttleWaitMs += waitMs;
      await sleep(waitMs);
    }
  }

  private refill(): void {
    const now = Date.now();
    const elapsedSec = (now - this.lastRefill) / 1000;
    if (elapsedSec <= 0) return;
    this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.ratePerSecond);
    this.lastRefill = now;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const bucket = new TokenBucket(RATE_PER_SECOND, BURST);

/** 校验坐标：[lng,lat]，必须是两个有限数 */
export function parseCoord(v: unknown, label: string): [number, number] {
  if (!Array.isArray(v) || v.length !== 2) {
    throw new Error(`${label} 需为 [lng,lat] 两个数字，收到 ${JSON.stringify(v)}`);
  }
  const [lng, lat] = v as unknown[];
  const ln = Number(lng);
  const la = Number(lat);
  if (!Number.isFinite(ln) || !Number.isFinite(la)) {
    throw new Error(`${label} 含非有限数值: ${JSON.stringify(v)}`);
  }
  if (ln < -180 || ln > 180) throw new Error(`${label} 经度越界: ${ln}（应在 -180~180）`);
  if (la < -90 || la > 90) throw new Error(`${label} 纬度越界: ${la}（应在 -90~90）`);
  return [ln, la];
}

/** 解析坐标字符串 "lng,lat" */
export function parseCoordStr(s: string, label: string): [number, number] {
  const parts = s.split(',');
  if (parts.length !== 2) {
    throw new Error(`${label} 格式应为 "lng,lat"，收到 "${s}"`);
  }
  return parseCoord([Number(parts[0].trim()), Number(parts[1].trim())], label);
}

/** 校验交通方式 */
export function parseMode(v: string | undefined): RouteMode {
  const m = (v ?? 'driving') as RouteMode;
  if (!MODES.includes(m)) {
    throw new Error(`不支持的交通方式: ${v}（须为 ${MODES.join('|')}）`);
  }
  return m;
}

/**
 * 路线规划 —— 真实调用高德或 mock 后端。
 *
 * ⚠️ 坐标在此处强制校验：parseCoordStr 只保证是"两个数字"，越界值（如经度 999）
 * 若放行，mock 后端会算出 1748 公里的荒谬距离且不报错。这违反 HARNESS 的
 * 「Fail loudly and clearly」——Agent 需要拿到明确错误才能自我纠错。
 *
 * @param city1/city2 铁路模式必填（公交/铁路接口需要城市 adcode）。
 *   缺省时沿用 routes/route.ts:59-60 的兜底近似（经度四舍五入），
 *   但会在返回值中标注 hasCityFallback，供 Agent 知晓结果精度受限。
 */
export async function planRoute(
  mode: RouteMode,
  origin: [number, number],
  destination: [number, number],
  city1?: string,
  city2?: string,
): Promise<{ result: RouteResult; hasCityFallback: boolean }> {
  assertCoordInRange(origin, '起点');
  assertCoordInRange(destination, '终点');

  if (isMockMode()) {
    quota.mockCalls += 1;
    return { result: mockRoute(mode, origin, destination), hasCityFallback: false };
  }

  const c1 = city1 && city1 ? city1 : String(Math.round(origin[0]));
  const c2 = city2 && city2 ? city2 : String(Math.round(destination[0]));
  const hasCityFallback = !(city1 && city2);

  await bucket.take();
  quota.amapCalls += 1;
  const result = await routeByMode(mode, origin, destination, c1, c2);
  return { result, hasCityFallback };
}

/** 测距 —— 真实调用高德 v3/distance 或 mock 后端 */
export async function planDistance(origin: [number, number], destination: [number, number]): Promise<DistanceResult> {
  assertCoordInRange(origin, '起点');
  assertCoordInRange(destination, '终点');

  if (isMockMode()) {
    quota.mockCalls += 1;
    return mockDistance(origin, destination);
  }
  await bucket.take();
  quota.amapCalls += 1;
  return measureDistance(origin, destination);
}

/** 坐标范围断言 —— 供已通过 parseCoord 的调用方二次防线 */
function assertCoordInRange(c: [number, number], label: string): void {
  if (!Number.isFinite(c[0]) || !Number.isFinite(c[1])) {
    throw new Error(`${label} 含非有限数值: [${c[0]}, ${c[1]}]`);
  }
  if (c[0] < -180 || c[0] > 180) throw new Error(`${label} 经度越界: ${c[0]}（应在 -180~180）`);
  if (c[1] < -90 || c[1] > 90) throw new Error(`${label} 纬度越界: ${c[1]}（应在 -90~90）`);
}

/**
 * 批量路线规划（多景点顺序优化）。
 * 逐段调用真实后端并累加，配额消耗与段数成正比 —— 调用方需自行控制规模。
 */
export async function planLegs(
  mode: RouteMode,
  points: [number, number][],
  cityOf?: (i: number) => { city1?: string; city2?: string },
): Promise<RouteResult[]> {
  const out: RouteResult[] = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    assertCoordInRange(points[i], `第 ${i + 1} 个点`);
    assertCoordInRange(points[i + 1], `第 ${i + 2} 个点`);
    const c = cityOf?.(i) ?? {};
    const { result } = await planRoute(mode, points[i], points[i + 1], c.city1, c.city2);
    out.push(result);
  }
  return out;
}
