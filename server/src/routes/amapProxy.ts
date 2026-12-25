import { Router } from 'express';
import { config } from '../config.js';
import { amapRateLimit } from '../lib/rateLimit.js';

/**
 * 高德 JS API v2 安全密钥代理。
 *
 * 前端只配置 window._AMapSecurityConfig = { serviceHost: '/_AMapService' }，
 * 高德会在请求 JS API 数据时向 /_AMapService/** 发起请求，
 * 真正的 securityJsCode 由本代理在服务端追加，前端不可见。
 */
export const amapProxyRouter = Router();

amapProxyRouter.use(amapRateLimit);

amapProxyRouter.use(async (req, res) => {
  try {
    const upstreamUrl = new URL(
      `${config.amapHost}/${req.originalUrl.replace(/^\/_AMapService\//, '')}`,
    );
    // 追加安全密钥（高德约定的代理参数）
    upstreamUrl.searchParams.set('jscode', config.amapJsSecurityCode);
    // 透传前端 key（JS API key 前端可见是官方设计）
    upstreamUrl.searchParams.set('key', config.amapJsKey);

    const upstream = await fetch(upstreamUrl.toString(), { signal: AbortSignal.timeout(8000) });
    const text = await upstream.text();
    res.status(upstream.status);
    // 仅透传关键响应头（Headers 对象需用 get 读取，Object.entries 对 Headers 无效）
    for (const k of ['content-type', 'content-length', 'cache-control']) {
      const v = upstream.headers.get(k);
      if (v) res.setHeader(k, v);
    }
    res.send(text);
  } catch (e) {
    const err = e as Error;
    res.status(502).json({ error: 'amap_proxy_failed', message: err.message });
  }
});
