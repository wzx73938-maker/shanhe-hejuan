import type { NextFunction, Request, Response } from 'express';
import { LRUCache } from './cache.js';

/**
 * 安全加固中间件集合：
 * 1. adcode 参数格式校验（阻断路径穿越 / 注入）
 * 2. 按 IP 的全局滑动窗口限流（防刷防压测打崩）
 * 3. CORS 白名单（仅本机前端可跨域访问）
 */

/** 行政区划编码：4~12 位纯数字（省2位 … 村10位）。拒绝任何 . / \ % 等字符。 */
export function isValidAdcode(v: unknown): boolean {
  return typeof v === 'string' && /^\d{2,12}$/.test(v);
}

/**
 * 要求指定参数为合法 adcode，否则 400。
 * 用法：regionRouter.param('adcode', validateAdcodeParam)
 */
export function validateAdcodeParam(req: Request, res: Response, next: NextFunction): void {
  const keys = ['adcode', 'townAdcode'];
  for (const k of keys) {
    const v = (req.params as Record<string, string | undefined>)[k];
    if (v !== undefined && !isValidAdcode(v)) {
      res.status(400).json({ error: 'invalid_param', message: `非法的行政区编码: ${k}` });
      return;
    }
  }
  next();
}

/**
 * 按 IP 滑动窗口限流（内存实现，LRU 有界防内存膨胀）。
 * 默认：10 秒窗口最多 600 次（正常地图浏览远低于此，脚本攻击会被 429）。
 */
/** 是否信任反向代理传来的 X-Forwarded-For（仅在显式配置 TRUST_PROXY 时开启） */
const TRUST_PROXY = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY ?? '');

export function createIpRateLimiter(opts: { windowMs: number; max: number; maxTrackedIps?: number }) {
  /** ip -> 窗口起始时间内的请求数（简化固定窗口） */
  const hits = new LRUCache<string, { count: number; windowStart: number }>(opts.maxTrackedIps ?? 5000);

  return function ipRateLimit(req: Request, res: Response, next: NextFunction): void {
    // 客户端可以随意伪造 X-Forwarded-For，未显式声明"在反代之后"时一律忽略，
    // 否则攻击者每次换一个伪造 IP 就能绕开限流（限流形同虚设）。
    const forwarded = TRUST_PROXY
      ? (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim()
      : undefined;
    const ip = forwarded || req.ip || 'unknown';
    const now = Date.now();
    let entry = hits.get(ip);
    if (!entry || now - entry.windowStart >= opts.windowMs) {
      entry = { count: 0, windowStart: now };
    }
    entry.count += 1;
    hits.set(ip, entry);

    if (entry.count > opts.max) {
      res.setHeader('Retry-After', String(Math.ceil(opts.windowMs / 1000)));
      res.status(429).json({ error: 'rate_limited', message: '请求过于频繁，请稍后再试' });
      return;
    }
    next();
  };
}

/** 允许的跨域来源（本机开发/桌面端） */
const ALLOWED_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
]);

/** 环境变量扩展白名单（部署时可选，逗号分隔），例如 https://example.com */
const EXTRA_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

/**
 * CORS 来源判定：
 *  - 无 Origin（同源请求/桌面端/curl）放行；
 *  - 本机任意端口（开发、本地生产预览）放行；
 *  - 托管平台域名（*.app.workbuddy.host）放行；
 *  - 环境变量 ALLOWED_ORIGINS 扩展放行；
 *  - 其余一律拒绝（攻击测试的 evil 来源仍被挡）。
 */
export function corsOriginAllowlist(origin: string | undefined, cb: (err: Error | null, ok?: boolean) => void): void {
  if (!origin) {
    cb(null, true);
    return;
  }
  if (ALLOWED_ORIGINS.has(origin) || EXTRA_ORIGINS.has(origin)) {
    cb(null, true);
    return;
  }
  let host = '';
  try {
    host = new URL(origin).hostname;
  } catch {
    cb(new Error('origin_not_allowed'));
    return;
  }
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host.endsWith('.app.workbuddy.host')
  ) {
    cb(null, true);
    return;
  }
  cb(new Error('origin_not_allowed'));
}
