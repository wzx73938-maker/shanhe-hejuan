import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROJECT_ROOT } from './lib/paths.js';

describe('travel-map server API', () => {
  let server: ReturnType<typeof createServer>;
  let base: string;

  beforeAll(async () => {
    const app = createApp();
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address() as AddressInfo;
    base = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  });

  it('GET /api/health 返回 mock 模式', async () => {
    const res = await fetch(`${base}/api/health`);
    const body = (await res.json()) as { ok: boolean; mock: boolean };
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(typeof body.mock).toBe('boolean');
  });

  it('GET /api/regions/provinces 返回省级列表', async () => {
    const res = await fetch(`${base}/api/regions/provinces`);
    const body = (await res.json()) as { items: unknown[] };
    expect(res.status).toBe(200);
    expect(body.items.length).toBeGreaterThanOrEqual(30);
  });

  it('GET /api/regions/330000/children 返回浙江 11 市', async () => {
    const res = await fetch(`${base}/api/regions/330000/children`);
    const body = (await res.json()) as { items: Array<{ adcode: string; name: string }> };
    expect(body.items).toHaveLength(11);
    expect(body.items[0].name).toContain('杭');
  });

  it('GET /api/regions/330000/boundary 返回边界', async () => {
    const res = await fetch(`${base}/api/regions/330000/boundary`);
    const body = (await res.json()) as { boundary: { type: string } };
    expect(res.status).toBe(200);
    expect(['Polygon', 'MultiPolygon']).toContain(body.boundary.type);
  });

  it('GET /api/geo/china-boundaries 保留小岛/孔洞且所有有效环闭合', async () => {
    type Ring = number[][];
    const ringsOf = (value: unknown): Ring[] => {
      if (!Array.isArray(value) || !value.length) return [];
      if (Array.isArray(value[0]) && typeof value[0][0] === 'number') return [value as Ring];
      return value.flatMap(ringsOf);
    };
    const res = await fetch(`${base}/api/geo/china-boundaries`);
    const body = (await res.json()) as { items: Array<{ adcode: string; coordinates: unknown }> };
    expect(res.status).toBe(200);
    let checkedSmallRings = 0;
    for (const item of body.items) {
      const original = JSON.parse(readFileSync(join(PROJECT_ROOT, 'data', 'regions', 'boundaries', `${item.adcode}.json`), 'utf-8'));
      const before = ringsOf(original.coordinates ?? original.geometry?.coordinates);
      const after = ringsOf(item.coordinates);
      expect(after.length).toBe(before.length);
      for (let i = 0; i < after.length; i++) {
        const ring = after[i];
        // 源文件已有少量单点/线段环；不能用测试要求渲染器捏造缺失顶点。
        if (new Set(before[i].map((p) => `${p[0]},${p[1]}`)).size < 3) {
          expect(ring).toEqual(before[i]);
          continue;
        }
        expect(ring.length).toBeGreaterThanOrEqual(4);
        expect(ring[0]).toEqual(ring[ring.length - 1]);
        expect(new Set(ring.map((p) => `${p[0]},${p[1]}`)).size).toBeGreaterThanOrEqual(3);
        if (before[i].length <= 12) {
          expect(ring).toEqual(before[i]);
          checkedSmallRings++;
        }
      }
    }
    expect(checkedSmallRings).toBeGreaterThan(0);
  });

  it('全国 34 份 DEM 加载不消耗路线配额，两个路线端点仍受配额限制', async () => {
    const provinces = JSON.parse(readFileSync(join(PROJECT_ROOT, 'data', 'regions', 'provinces.json'), 'utf-8')) as Array<{ adcode: string }>;
    const available = provinces.filter((p) => /^\d{6}$/.test(p.adcode));
    expect(available.length).toBeGreaterThanOrEqual(34);
    const responses = await Promise.all(available.slice(0, 34).map((p) => fetch(`${base}/api/geo/dem/${p.adcode}`)));
    expect(responses.map((response) => response.status)).toEqual(Array(34).fill(200));
    const request = {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: [120.1, 30.2], destination: [121.1, 31.2], mode: 'driving' }),
    };
    const first = await fetch(`${base}/api/route`, request);
    expect(first.status).toBe(200);
    // 两端点共用10令牌突发桶：必须仍有防刷保护，不能为修复DEM而关闭限流。
    const burst = await Promise.all(Array.from({ length: 14 }, (_, i) => fetch(`${base}/api/${i % 2 ? 'route' : 'distance'}`, request)));
    expect(burst.some((response) => response.status === 429)).toBe(true);
    expect((await fetch(`${base}/api/route`, request)).status).toBe(429);
    expect((await fetch(`${base}/api/distance`, request)).status).toBe(429);
    expect((await fetch(`${base}/api/geo/dem/${available[0].adcode}`)).status).toBe(200);
    // 留给下面的旧路线测试足够的配额，避免测试间依赖共享桶余额。
    await new Promise((resolve) => setTimeout(resolve, 2500));
  });

  it('GET /api/attractions 按区域筛选浙江景点', async () => {
    const res = await fetch(`${base}/api/attractions?regionAdcode=330000`);
    const body = (await res.json()) as { total: number };
    expect(body.total).toBeGreaterThan(10);
  });

  it('GET /api/attractions 支持 tags 筛选', async () => {
    const res = await fetch(
      `${base}/api/attractions?regionAdcode=330000&tags=nature`,
    );
    const body = (await res.json()) as { items: Array<{ tags: string[] }>; total: number };
    expect(body.total).toBeGreaterThan(0);
    for (const item of body.items) {
      expect(item.tags).toContain('nature');
    }
  });

  it('POST /api/route mock 模式返回路线', async () => {
    const res = await fetch(`${base}/api/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: [120.1, 30.2],
        destination: [121.1, 31.2],
        mode: 'driving',
      }),
    });
    const body = (await res.json()) as { isMock: boolean; distance: number };
    expect(res.status).toBe(200);
    expect(body.isMock).toBe(true);
    expect(body.distance).toBeGreaterThan(0);
  });

  it('POST /api/route 校验非法 mode', async () => {
    const res = await fetch(`${base}/api/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: [120.1, 30.2],
        destination: [121.1, 31.2],
        mode: 'flying',
      }),
    });
    expect(res.status).toBe(400);
  });

  it('POST /api/route 校验非法坐标', async () => {
    const res = await fetch(`${base}/api/route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ origin: 'bad', destination: [1, 2], mode: 'driving' }),
    });
    expect(res.status).toBe(400);
  });

  it('GET /api/search 返回行政区候选（城市带 target adcode）', async () => {
    const res = await fetch(`${base}/api/search?q=杭州`);
    const body = (await res.json()) as {
      items: Array<{ kind: string; name: string; target: string; parent?: string }>;
    };
    expect(res.status).toBe(200);
    expect(body.items.length).toBeGreaterThan(0);
    const city = body.items.find((i) => i.kind === 'city' && i.name.includes('杭州'));
    expect(city?.target).toBe('330100');
    expect(city?.parent).toBe('浙江省');
  });

  it('GET /api/search 为同名西湖区返回不同省市，缓存查询仍保留归属', async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`${base}/api/search?q=${encodeURIComponent('西湖')}`);
      const body = (await res.json()) as {
        items: Array<{ kind: string; name: string; target: string; parent?: string }>;
      };
      expect(res.status).toBe(200);
      const districts = body.items.filter((item) => item.kind === 'district' && item.name === '西湖区');
      expect(districts.find((item) => item.target === '330106')?.parent).toBe('浙江省·杭州市');
      expect(districts.find((item) => item.target === '360103')?.parent).toBe('江西省·南昌市');
    }
  });

  it('GET /api/search 为直辖市区县只显示实际省级归属', async () => {
    const res = await fetch(`${base}/api/search?q=${encodeURIComponent('东城区')}`);
    const body = (await res.json()) as { items: Array<{ target: string; parent?: string }> };
    expect(body.items.find((item) => item.target === '110101')?.parent).toBe('北京市');
  });

  it('GET /api/search 支持乡镇与景点候选', async () => {
    const res = await fetch(`${base}/api/search?q=东华门`);
    const body = (await res.json()) as { items: Array<{ kind: string; name: string }> };
    expect(res.status).toBe(200);
    const town = body.items.find((i) => i.kind === 'town');
    expect(town?.name).toContain('东华门');

    const resAttr = await fetch(`${base}/api/search?q=乌镇`);
    const bodyAttr = (await resAttr.json()) as {
      items: Array<{ kind: string; name: string; target: string }>;
    };
    const attraction = bodyAttr.items.find((i) => i.kind === 'attraction');
    expect(attraction).toBeDefined();
    // 景点 target 是景点 id，可进一步取详情
    if (attraction) {
      const detail = await fetch(`${base}/api/attractions/${attraction.target}`);
      expect(detail.status).toBe(200);
    }
  });

  it('GET /api/search 空关键词返回空数组', async () => {
    const res = await fetch(`${base}/api/search?q=`);
    const body = (await res.json()) as { items: unknown[] };
    expect(body.items).toHaveLength(0);
  });

  it('GET /api/regions/:adcode/ancestors 支持直辖市辖区乡镇深链', async () => {
    // 东华门街道（11010150）挂在东城区（110101，叶子级）下
    const res = await fetch(`${base}/api/regions/11010150/ancestors`);
    const body = (await res.json()) as {
      chain: Array<{ adcode: string; name: string; level: string }>;
    };
    expect(res.status).toBe(200);
    const names = body.chain.map((c) => c.name);
    expect(names).toContain('东华门街道');
    expect(names).toContain('东城区');
    expect(body.chain[body.chain.length - 1].level).toBe('town');
  });

  it('GET /api/attractions/nearby 按直线距离升序返回最近景点', async () => {
    // 杭州西湖（120.1497, 30.2465）附近
    const res = await fetch(`${base}/api/attractions/nearby?lng=120.1497&lat=30.2465&radiusKm=60&limit=5`);
    const body = (await res.json()) as {
      items: Array<{ id: string; name: string; distanceMeters: number; location: [number, number] }>;
      distanceKind: string;
      total: number;
    };
    expect(res.status).toBe(200);
    expect(body.distanceKind).toBe('straight');
    expect(body.total).toBeGreaterThan(0);
    expect(body.items.length).toBeLessThanOrEqual(5);
    // 距离必须升序
    for (let i = 1; i < body.items.length; i += 1) {
      expect(body.items[i].distanceMeters).toBeGreaterThanOrEqual(body.items[i - 1].distanceMeters);
    }
    // 半径内最远的也要在 60km 之内
    for (const it of body.items) expect(it.distanceMeters).toBeLessThanOrEqual(60_000);
  });

  it('GET /api/attractions/nearby 支持 exclude 排除自身', async () => {
    const all = (await (
      await fetch(`${base}/api/attractions/nearby?lng=120.1497&lat=30.2465&radiusKm=60&limit=3`)
    ).json()) as { items: Array<{ id: string }> };
    const first = all.items[0];
    const res = await fetch(
      `${base}/api/attractions/nearby?lng=120.1497&lat=30.2465&radiusKm=60&limit=3&exclude=${first.id}`,
    );
    const body = (await res.json()) as { items: Array<{ id: string }> };
    expect(res.status).toBe(200);
    for (const it of body.items) expect(it.id).not.toBe(first.id);
  });

  it('GET /api/attractions/nearby 非法坐标返回 400', async () => {
    const res = await fetch(`${base}/api/attractions/nearby?lng=abc&lat=30`);
    expect(res.status).toBe(400);
    const res2 = await fetch(`${base}/api/attractions/nearby?lng=200&lat=30`);
    expect(res2.status).toBe(400);
    const res3 = await fetch(`${base}/api/attractions/nearby`);
    expect(res3.status).toBe(400);
  });

  it('GET /api/attractions/nearby 支持 types/tags 过滤', async () => {
    const res = await fetch(
      `${base}/api/attractions/nearby?lng=120.1497&lat=30.2465&radiusKm=500&types=5A`,
    );
    const body = (await res.json()) as { items: Array<{ type: string }> };
    expect(res.status).toBe(200);
    for (const it of body.items) expect(it.type).toBe('5A');
  });
});
