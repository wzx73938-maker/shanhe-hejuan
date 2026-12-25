import { describe, expect, it } from 'vitest';
import { haversine, mockDistance, mockRoute } from './mock.js';

describe('mock 测距计算', () => {
  it('haversine 对同一点返回 0', () => {
    const p: [number, number] = [120.1, 30.2];
    expect(haversine(p, p)).toBe(0);
  });

  it('haversine 两点间距离合理（杭州→上海约 160km）', () => {
    const hz: [number, number] = [120.1536, 30.2875];
    const sh: [number, number] = [121.4737, 31.2304];
    const km = haversine(hz, sh) / 1000;
    expect(km).toBeGreaterThan(140);
    expect(km).toBeLessThan(190);
  });

  it('mockRoute 返回 isMock 且不同 mode 距离不同', () => {
    const a: [number, number] = [120.1, 30.2];
    const b: [number, number] = [121.1, 31.2];
    const driving = mockRoute('driving', a, b);
    const biking = mockRoute('bicycling', a, b);
    expect(driving.isMock).toBe(true);
    expect(driving.distance).toBeGreaterThan(0);
    expect(driving.duration).toBeGreaterThan(0);
    // 骑行速度慢，耗时更长
    expect(biking.duration).toBeGreaterThan(driving.duration);
  });

  it('mockRoute 生成 polyline 轨迹', () => {
    const r = mockRoute('driving', [120.1, 30.2], [121.1, 31.2]);
    expect(r.polyline).toBeTruthy();
    expect(r.polyline!.split(';').length).toBeGreaterThanOrEqual(2);
  });
});
