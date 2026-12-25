import { Router } from 'express';
import type { RouteMode } from 'travel-map-shared';
import { routeByMode, measureDistance } from '../lib/amapClient.js';
import { mockDistance, mockRoute } from '../lib/mock.js';
import { cache } from '../lib/cache.js';
import { amapRateLimit } from '../lib/rateLimit.js';
import { isMockMode } from '../config.js';

/**
 * 测距与路线规划 API
 * - POST /api/route    { origin:[lng,lat], destination:[lng,lat], mode, city1?, city2? }
 * - POST /api/distance { origin:[lng,lat], destination:[lng,lat] }
 *
 * 高德调用统一走后端（key 在服务端），带缓存与限流。
 * 无 key 时（mock 模式）返回近似结果，便于离线演示。
 */
export const routeRouter = Router();

const MODES: RouteMode[] = ['driving', 'bicycling', 'railway'];

function parseCoord(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [lng, lat] = v;
  if (typeof lng !== 'number' || typeof lat !== 'number') return null;
  if (Number.isNaN(lng) || Number.isNaN(lat)) return null;
  return [lng, lat];
}

// 仅这两个 POST 端点消耗高德配额。不能放在 router.use：该 Router 挂在 /api，
// 否则继续匹配后续 geo/health 路由的请求也会被错误扣掉配额。
routeRouter.post('/route', amapRateLimit, async (req, res) => {
  const { origin, destination, mode, city1, city2 } = req.body ?? {};
  const o = parseCoord(origin);
  const d = parseCoord(destination);
  const m = (mode ?? 'driving') as RouteMode;

  if (!o || !d) {
    res.status(400).json({ error: 'invalid_coord', message: 'origin/destination 需为 [lng,lat]' });
    return;
  }
  if (!MODES.includes(m)) {
    res.status(400).json({ error: 'invalid_mode', message: `mode 须为 ${MODES.join('|')}` });
    return;
  }

  const cacheKey = `route:${m}:${o.join(',')}|${d.join(',')}`;
  const cached = cache.route.get(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    let result;
    if (isMockMode()) {
      result = mockRoute(m, o, d);
    } else {
      const c1 = typeof city1 === 'string' && city1 ? city1 : String(Math.round(o[0]));
      const c2 = typeof city2 === 'string' && city2 ? city2 : String(Math.round(d[0]));
      result = await routeByMode(m, o, d, c1, c2);
    }
    cache.route.set(cacheKey, result);
    res.json(result);
  } catch (e) {
    const err = e as Error;
    res.status(502).json({ error: 'route_failed', message: err.message });
  }
});

routeRouter.post('/distance', amapRateLimit, async (req, res) => {
  const { origin, destination } = req.body ?? {};
  const o = parseCoord(origin);
  const d = parseCoord(destination);
  if (!o || !d) {
    res.status(400).json({ error: 'invalid_coord', message: 'origin/destination 需为 [lng,lat]' });
    return;
  }

  const cacheKey = `dist:${o.join(',')}|${d.join(',')}`;
  const cached = cache.route.get(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    const result = isMockMode() ? mockDistance(o, d) : await measureDistance(o, d);
    cache.route.set(cacheKey, result);
    res.json(result);
  } catch (e) {
    const err = e as Error;
    res.status(502).json({ error: 'distance_failed', message: err.message });
  }
});
