import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Never load dotenv or use a real provider key in transport tests.
vi.mock('../config.js', () => ({
  config: { amapHost: 'https://amap.example.invalid', amapWebKey: 'test-placeholder' },
}));

import { bicycling, driving } from './amapClient.js';

const origin: [number, number] = [104.05, 30.65];
const destination: [number, number] = [103.98, 29.58];
const fetchMock = vi.fn();

function respond(path: Record<string, unknown>) {
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ status: '1', info: 'OK', route: { paths: [path] } }),
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

for (const [mode, requestRoute, label] of [
  ['driving', driving, '驾车'],
  ['bicycling', bicycling, '骑行'],
] as const) {
  describe(`AMap v5 ${mode} transport`, () => {
    it('requests cost and uses cost.duration before the legacy duration field', async () => {
      respond({ distance: '12345', cost: { duration: '1800' }, duration: '9999', polyline: '104.05,30.65;103.98,29.58' });
      const result = await requestRoute(origin, destination);
      const url = new URL(fetchMock.mock.calls[0][0] as string);
      expect(url.pathname).toBe(`/v5/direction/${mode}`);
      expect(url.searchParams.get('show_fields')?.split(',')).toEqual(expect.arrayContaining(['cost', 'polyline', 'steps']));
      expect(result).toMatchObject({ mode, origin, destination, distance: 12345, duration: 1800, isMock: false });
      expect(result.polyline).toBe('104.05,30.65;103.98,29.58');
    });

    it('supports the legacy duration response when cost.duration is absent', async () => {
      respond({ distance: '500', duration: '75' });
      expect(await requestRoute(origin, destination)).toMatchObject({ distance: 500, duration: 75 });
    });

    it('keeps merging step polylines when the path has no top-level polyline', async () => {
      respond({ distance: '500', cost: { duration: '75' }, steps: [{ polyline: '104.05,30.65;104,30' }, { polyline: '104,30;103.98,29.58' }] });
      expect((await requestRoute(origin, destination)).polyline).toBe('104.05,30.65;104,30;104,30;103.98,29.58');
    });

    it('accepts finite zero and decimal metrics without converting them to missing values', async () => {
      respond({ distance: 0, cost: { duration: ' 0.5 ' } });
      expect(await requestRoute(origin, destination)).toMatchObject({ distance: 0, duration: 0.5 });
    });

    it('does not hide an explicitly invalid v5 duration behind a valid legacy duration', async () => {
      respond({ distance: '500', cost: { duration: null }, duration: '75' });
      await expect(requestRoute(origin, destination)).rejects.toThrow(`高德${label}路径返回的耗时缺失或无效`);
    });

    const invalidMetrics: Array<[string, unknown]> = [
      ['missing', undefined], ['null', null], ['empty', ''], ['whitespace', '  '],
      ['text', 'unknown'], ['negative number', -1], ['negative string', '-1'],
      ['Infinity', Infinity], ['NaN', NaN], ['boolean', false], ['array', []],
      ['object', {}], ['hexadecimal string', '0x10'], ['scientific string', '1e3'],
    ];

    it.each(invalidMetrics)('rejects %s distance and duration values with a clear provider error', async (_name, value) => {
      respond({ distance: value, cost: { duration: '75' } });
      await expect(requestRoute(origin, destination)).rejects.toThrow(`高德${label}路径返回的距离缺失或无效`);

      respond({ distance: '500', cost: { duration: value } });
      await expect(requestRoute(origin, destination)).rejects.toThrow(`高德${label}路径返回的耗时缺失或无效`);

      respond({ distance: '500', duration: value });
      await expect(requestRoute(origin, destination)).rejects.toThrow(`高德${label}路径返回的耗时缺失或无效`);
    });

    it('preserves provider failure handling before metric parsing', async () => {
      fetchMock.mockResolvedValue({ ok: true, json: async () => ({ status: '0', info: 'INVALID_USER_KEY' }) });
      await expect(requestRoute(origin, destination)).rejects.toThrow(`高德${label}路径失败: INVALID_USER_KEY`);
    });
  });
}
