import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { existsSync, readFileSync } from 'node:fs';
import { pinoHttp } from 'pino-http';
import { join } from 'node:path';
import { config } from './config.js';
import { regionRouter } from './routes/region.js';
import { attractionRouter } from './routes/attraction.js';
import { provinceRouter } from './routes/province.js';
import { cultureRouter } from './routes/culture.js';
import { routeRouter } from './routes/route.js';
import { amapProxyRouter } from './routes/amapProxy.js';
import { createIpRateLimiter, corsOriginAllowlist, validateAdcodeParam } from './lib/security.js';
import { cache } from './lib/cache.js';
import { PROJECT_ROOT } from './lib/paths.js';
import { searchRouter } from './routes/search.js';
import { recommendRouter } from './routes/recommend.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');

  // 部署平台分享码透传：入口链接带 ?sharecode=xxx，平台会拦截"不带 sharecode"的子资源请求。
  // 首次访问把 sharecode 种进 cookie，随后端对 assets/media/api 子资源请求 307 重定向补参，
  // 使浏览器加载的 JS/CSS/图片/接口全部通过平台校验（本地开发无 sharecode 时原样放行）。
  app.use((req, res, next) => {
    const sc = typeof req.query.sharecode === 'string' ? req.query.sharecode : null;
    if (sc) {
      res.cookie('sc', sc, { path: '/', maxAge: 30 * 24 * 3600 * 1000, sameSite: 'lax' });
    }
    if (
      !sc &&
      process.env.NODE_ENV !== 'development' &&
      /^\/(assets|media|api)\//.test(req.path)
    ) {
      const fromCookie = (req.headers.cookie ?? '').match(/(?:^|;\s*)sc=([^;]+)/)?.[1];
      if (fromCookie) {
        const sep = req.originalUrl.includes('?') ? '&' : '?';
        return res.redirect(307, `${req.originalUrl}${sep}sharecode=${encodeURIComponent(fromCookie)}`);
      }
    }
    next();
  });

  app.use(
    helmet({
      // 高德 JS API 需要内联脚本/样式等；按需放开
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use(
    cors({
      origin: corsOriginAllowlist,
      methods: ['GET', 'POST', 'OPTIONS'],
      maxAge: 86400,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  // 全局限流：按 IP 每 10 秒最多 600 次（正常浏览远低于此，防脚本攻击/压测打崩）
  app.use('/api', createIpRateLimiter({ windowMs: 10_000, max: 600 }));
  // 搜索专用更严限流：每次全量扫描 4 万+ 乡镇索引（CPU 密集），30 次/10秒
  // （正常输入去抖后 <5 次/秒；429 快速拒绝不消耗索引扫描 CPU，防轰击打满事件循环）
  app.use('/api/search', createIpRateLimiter({ windowMs: 10_000, max: 30 }));
  app.use(
    pinoHttp({
      level: config.logLevel,
      autoLogging: false,
    }),
  );

  // 高德 JS API 安全密钥代理（放在 /_AMapService 固定前缀）
  app.use('/_AMapService', amapProxyRouter);

  // 业务 API（adcode 类参数统一校验，阻断路径穿越/注入）
  app.use('/api/regions', validateAdcodeParam, regionRouter);
  app.use('/api/attractions', attractionRouter);
  app.use('/api/provinces', provinceRouter);
  app.use('/api/culture', cultureRouter);
  app.use('/api/search', searchRouter);
  // 路线推荐（纯本地计算，不消耗高德配额；内部自带限流）
  app.use('/api/recommend', recommendRouter);
  app.use('/api', routeRouter);

  // 水系数据（河流/湖泊，常驻地理参照层，LRU 缓存）
  /** 全国 34 省边界（3D 场景一次性加载，大环抽稀，小岛与孔洞保留，服务端缓存） */
  app.get('/api/geo/china-boundaries', (_req, res) => {
    const key = 'geo:china-boundaries';
    const cached = cache.regions.get(key);
    if (cached) { res.json(cached); return; }
    const provinces = JSON.parse(readFileSync(join(PROJECT_ROOT, 'data', 'regions', 'provinces.json'), 'utf-8')) as { adcode: string; name: string; center: number[] }[];
    const simplify = (c: unknown): unknown => {
      if (!Array.isArray(c)) return c;
      if (typeof c[0] === 'number') return c;
      // 小岛/孔洞不能每 3 点抽样：三角形会退化成只有两个点的环。
      const ring = c as number[][];
      if (ring.length > 0 && Array.isArray(ring[0]) && typeof ring[0][0] === 'number') {
        const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];
        const open = ring.length > 1 && same(ring[0], ring[ring.length - 1]) ? ring.slice(0, -1) : ring.slice();
        // 原始数据中的退化环原样透传，不伪造缺失边界点。
        if (new Set(open.map((p) => `${p[0]},${p[1]}`)).size < 3) return ring;
        let out = open.length > 12 ? open.filter((_, i) => i % 3 === 0) : open;
        // 不让重复点导致抽稀结果退化；首尾通过坐标值判断，而非数组引用。
        if (new Set(out.map((p) => `${p[0]},${p[1]}`)).size < 3) out = open;
        return out.length ? [...out, out[0]] : [];
      }
      return c.map(simplify);
    };
    const items = provinces.filter((p) => /^\d+$/.test(p.adcode)).map((p) => {
      const file = join(PROJECT_ROOT, 'data', 'regions', 'boundaries', `${p.adcode}.json`);
      if (!existsSync(file)) return null;
      try {
        const geo = JSON.parse(readFileSync(file, 'utf-8'));
        return { adcode: p.adcode, name: p.name, center: p.center, coordinates: simplify(geo.coordinates ?? geo.geometry?.coordinates) };
      } catch { return null; }
    }).filter(Boolean);
    const body = { items };
    cache.regions.set(key, body);
    res.json(body);
  });

  /** 省级真实 DEM 高度网格（AWS Terrain Tiles / Terrarium 预生成，离线可用） */
  app.get('/api/geo/dem/:adcode', (req, res) => {
    const adcode = req.params.adcode;
    if (!/^\d{6}$/.test(adcode)) { res.status(400).json({ error: 'bad_adcode' }); return; }
    const key = `geo:dem:${adcode}`;
    const cached = cache.regions.get(key);
    if (cached) { res.json(cached); return; }
    const file = join(PROJECT_ROOT, 'data', 'geo', 'dem', `${adcode}.json`);
    if (!existsSync(file)) { res.status(404).json({ error: 'no_dem' }); return; }
    try {
      const body = JSON.parse(readFileSync(file, 'utf-8'));
      cache.regions.set(key, body);
      res.json(body);
    } catch { res.status(500).json({ error: 'dem_parse_failed' }); }
  });

  app.get('/api/geo/water', (_req, res) => {
    const cached = cache.regions.get('geo:water');
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const rivers = JSON.parse(readFileSync(join(PROJECT_ROOT, 'data', 'geo', 'rivers.json'), 'utf-8'));
      const lakes = JSON.parse(readFileSync(join(PROJECT_ROOT, 'data', 'geo', 'lakes.json'), 'utf-8'));
      // 地形起伏层（山脉/高原晕染）与海域标注可能不存在，可选
      let terrain: unknown = [];
      let marine: unknown = [];
      try {
        terrain = JSON.parse(readFileSync(join(PROJECT_ROOT, 'data', 'geo', 'terrain.json'), 'utf-8'));
      } catch {
        /* 旧版本无地形数据 */
      }
      try {
        marine = JSON.parse(readFileSync(join(PROJECT_ROOT, 'data', 'geo', 'marine.json'), 'utf-8'));
      } catch {
        /* 无海域标注 */
      }
      const body = { rivers, lakes, terrain, marine };
      cache.regions.set('geo:water', body);
      res.json(body);
    } catch {
      res.status(404).json({ error: 'not_found', message: '水系数据缺失' });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mock: config.isMock,
      /** 前端是否可加载高德 JS API（有 JS key） */
      amapJsAvailable: Boolean(config.amapJsKey),
      /** 高德 JS API key（官方设计前端可见，域名白名单保护；Web 服务 key 绝不透出） */
      amapJsKey: config.amapJsKey || null,
      time: new Date().toISOString(),
    });
  });

  // 静态资源：本地化素材（图片/视频）
  app.use('/media', express.static(join(PROJECT_ROOT, 'data', 'media')));

  // 前端构建产物（web/dist）：生产模式单端口部署（API + 静态 + SPA fallback）
  const webDist = join(PROJECT_ROOT, 'web', 'dist');
  if (existsSync(webDist)) {
    app.use(
      express.static(webDist, {
        // 入口 index.html 与图片不缓存，其余资源按文件名哈希长期缓存
        setHeaders: (res, path) => {
          if (path.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
          else if (/\.(js|css|png|jpg|jpeg|svg|woff2?)$/.test(path))
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        },
      }),
    );
    // SPA fallback：非 /api、/media 的路由一律回 index.html（深链 #/region/xxx 由前端处理）
    app.get(/^\/(?!api|media).*/, (_req, res) => {
      res.sendFile(join(webDist, 'index.html'));
    });
  }

  // 统一错误处理（不向客户端泄漏堆栈；保留 http-errors 的正确状态码如 413/400）
  app.use(
    (err: Error & { status?: number; statusCode?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error('[server] unhandled error:', err.message);
      if (err.message === 'origin_not_allowed') {
        res.status(403).json({ error: 'forbidden', message: '来源不被允许' });
        return;
      }
      const status = err.status ?? err.statusCode;
      if (status && status >= 400 && status < 500) {
        res.status(status).json({ error: 'bad_request', message: '请求不合法' });
        return;
      }
      res.status(500).json({ error: 'internal_error', message: '服务内部错误' });
    },
  );

  return app;
}
