import type { NextFunction, Request, Response } from 'express';

/**
 * 令牌桶限流 —— 保障高德 API 调用安全稳定。
 * 默认：每 60 秒补充 rate 个令牌，桶容量 burst。
 * 对 /api/amap 相关路由生效（这些路由会消耗高德配额）。
 */
export interface RateLimitOptions {
  /** 每秒补充速率（实际按窗口换算） */
  ratePerSecond: number;
  /** 桶容量（突发上限） */
  burst: number;
  /** 是否启用（mock 模式可宽松些） */
  enabled: boolean;
}

export function tokenBucket(options: RateLimitOptions) {
  let tokens = options.burst;
  let lastRefill = Date.now();

  return function rateLimit(req: Request, res: Response, next: NextFunction): void {
    if (!options.enabled) {
      next();
      return;
    }

    const now = Date.now();
    const elapsedSec = (now - lastRefill) / 1000;
    tokens = Math.min(options.burst, tokens + elapsedSec * options.ratePerSecond);
    lastRefill = now;

    if (tokens >= 1) {
      tokens -= 1;
      next();
    } else {
      res.setHeader('Retry-After', String(Math.ceil(1 / options.ratePerSecond)));
      res.status(429).json({ error: 'rate_limited', message: '请求过于频繁，请稍后再试' });
    }
  };
}

/** 高德配额感知的限流：默认 2 req/s，突发 10（mock 模式 100 req/s 不设防） */
export const amapRateLimit = tokenBucket({
  ratePerSecond: 2,
  burst: 10,
  enabled: true,
});
