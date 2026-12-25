import { describe, expect, it } from 'vitest';
import { tokenBucket } from './rateLimit.js';
import type { Request, Response } from 'express';

function mockRes() {
  const res = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(k: string, v: string) {
      this.headers[k] = v;
    },
    json() {
      return this;
    },
  } as unknown as Response;
  return res;
}

describe('令牌桶限流', () => {
  it('启用时前 burst 次通过，之后限流', () => {
    const limiter = tokenBucket({ ratePerSecond: 1, burst: 2, enabled: true });
    const next = () => {};
    const res = mockRes();

    limiter({} as Request, res, next);
    expect(res.statusCode).toBe(200);

    limiter({} as Request, res, next);
    expect(res.statusCode).toBe(200);

    // 桶空，立刻请求 → 429
    limiter({} as Request, res, next);
    expect(res.statusCode).toBe(429);
    expect(res.headers['Retry-After']).toBeTruthy();
  });

  it('关闭时不限流', () => {
    const limiter = tokenBucket({ ratePerSecond: 0.001, burst: 1, enabled: false });
    const res = mockRes();
    for (let i = 0; i < 5; i++) {
      limiter({} as Request, res, () => {});
      expect(res.statusCode).toBe(200);
    }
  });
});
