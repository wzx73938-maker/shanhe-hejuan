/**
 * 路线推荐引擎测试。
 *
 * 重点覆盖两个历史上真实踩过的坑：
 * 1. `days` 参数必须真正生效（曾因 estPerDay 写死导致请求 1 天排出 2 天）
 * 2. 响应结构不能被请求参数覆盖（曾因 `{...result, days}` 把行程数组覆盖成数字）
 */

import { describe, it, expect } from 'vitest';
import type { Attraction } from 'travel-map-shared';
import {
  buildCandidates,
  haversineM,
  matchScore,
  nearestNeighbor,
  recommend,
  splitIntoDays,
  travelMinutes,
  twoOpt,
  type Candidate,
} from '../lib/recommend.js';

/** 构造合成景点（避免依赖磁盘数据，让时长可控） */
function mk(
  id: string,
  name: string,
  type: Attraction['type'],
  tags: Attraction['tags'],
  lng: number,
  lat: number,
  minutes: number,
): Attraction {
  return {
    id,
    name,
    type,
    tags,
    regionAdcode: '330106',
    regionPath: ['330000', '330100', '330106'],
    location: [lng, lat],
    hasDetail: true,
    detail: {
      summary: `${name}简介`,
      sections: [
        { id: 'sec-history', title: '历史背景', paragraphs: ['x'] },
        { id: 'sec-spot', title: '核心看点', paragraphs: ['x'] },
        { id: 'sec-play', title: '游玩建议', paragraphs: ['x'] },
      ],
      images: [],
      videos: [],
      references: [{ kind: 'official', title: '官网', url: 'https://example.com' }],
      // 测试需要可控的时长，故显式写入 playDurationMinutes
      playDurationMinutes: minutes,
    },
  };
}

/** 一组地理上分散、时长各异的杭州周边景点 */
const SAMPLE: Attraction[] = [
  mk('a', '西湖', '5A', ['nature', 'history'], 120.1384, 30.2455, 240),
  mk('b', '灵隐寺', '5A', ['history', 'humanity'], 120.1014, 30.2431, 150),
  mk('c', '虎跑', '3A', ['nature'], 120.1, 30.24, 90),
  mk('d', '千岛湖', '5A', ['nature'], 119.0433, 29.6054, 300),
  mk('e', '瑶琳仙境', '5A', ['nature'], 119.6249, 29.7928, 120),
  mk('f', '宋城', '4A', ['modern', 'non_nature'], 120.2222, 30.1903, 180),
];

describe('haversineM', () => {
  it('同一坐标距离为 0', () => {
    expect(haversineM([120, 30], [120, 30])).toBeCloseTo(0, 3);
  });

  it('杭州西湖到灵隐寺约 3.5km', () => {
    const d = haversineM([120.1384, 30.2455], [120.1014, 30.2431]);
    expect(d).toBeGreaterThan(3000);
    expect(d).toBeLessThan(4000);
  });

  it('对称性', () => {
    const a: [number, number] = [120.1, 30.2];
    const b: [number, number] = [121.0, 31.0];
    expect(haversineM(a, b)).toBeCloseTo(haversineM(b, a), 6);
  });
});

describe('matchScore', () => {
  it('无主题要求时满分', () => {
    expect(matchScore(SAMPLE[0], [])).toBe(1);
  });

  it('全命中得高分', () => {
    // 西湖有 nature + history
    expect(matchScore(SAMPLE[0], ['nature', 'history'])).toBeGreaterThan(0.9);
  });

  it('部分命中得中分', () => {
    const s = matchScore(SAMPLE[0], ['nature', 'intangible']);
    expect(s).toBeGreaterThan(0);
    expect(s).toBeLessThan(0.8);
  });

  it('完全不命中为 0', () => {
    expect(matchScore(SAMPLE[5], ['ancient'])).toBe(0);
  });
});

describe('buildCandidates', () => {
  it('主题过滤只保留命中标签的景点', () => {
    const c = buildCandidates(SAMPLE, { themes: ['自然风光'] });
    expect(c.length).toBeGreaterThan(0);
    for (const x of c) {
      expect(x.attraction.tags).toContain('nature');
    }
  });

  it('excludeIds 生效', () => {
    const c = buildCandidates(SAMPLE, { excludeIds: ['a', 'b'] });
    expect(c.map((x) => x.attraction.id).sort()).toEqual(['c', 'd', 'e', 'f']);
  });

  it('类型过滤生效', () => {
    const c = buildCandidates(SAMPLE, { types: ['5A'] });
    expect(c.every((x) => x.attraction.type === '5A')).toBe(true);
  });

  it('游��时长取自 detail.playDurationMinutes', () => {
    const c = buildCandidates(SAMPLE);
    const xihu = c.find((x) => x.attraction.id === 'a');
    expect(xihu?.visitMinutes).toBe(240);
  });
});

describe('nearestNeighbor / twoOpt', () => {
  const cands = buildCandidates(SAMPLE);

  it('最近邻返回全部候选', () => {
    expect(nearestNeighbor(cands)).toHaveLength(cands.length);
  });

  it('2-opt 不改变元素集合（仅重排）', () => {
    const before = new Set(cands.map((c) => c.attraction.id));
    const after = new Set(twoOpt(nearestNeighbor(cands)).map((c) => c.attraction.id));
    expect(after).toEqual(before);
  });

  it('2-opt 不会让路线变长', () => {
    const nn = nearestNeighbor(cands);
    const opt = twoOpt(nn);
    const len = (r: Candidate[]): number => {
      let t = 0;
      for (let i = 0; i + 1 < r.length; i += 1) {
        t += haversineM(r[i].attraction.location, r[i + 1].attraction.location);
      }
      return t;
    };
    expect(len(opt)).toBeLessThanOrEqual(len(nn) + 1);
  });

  it('2-opt 是确定性的（同样输入必得同样结果）', () => {
    const a = twoOpt(nearestNeighbor(cands)).map((c) => c.attraction.id).join(',');
    const b = twoOpt(nearestNeighbor(cands)).map((c) => c.attraction.id).join(',');
    expect(a).toBe(b);
  });

  it('少于 3 个点时 2-opt 原样返回', () => {
    const two = cands.slice(0, 2);
    expect(twoOpt(two)).toHaveLength(2);
  });
});

describe('travelMinutes', () => {
  it('自驾比步行快', () => {
    const d = 10000;
    expect(travelMinutes(d, 'driving')).toBeLessThan(travelMinutes(d, 'walking'));
  });

  it('高铁比自驾快', () => {
    const d = 60000;
    expect(travelMinutes(d, 'railway')).toBeLessThan(travelMinutes(d, 'driving'));
  });

  it('距离与耗时成正比', () => {
    expect(travelMinutes(20000, 'driving')).toBeGreaterThan(travelMinutes(10000, 'driving'));
  });
});

describe('splitIntoDays', () => {
  const cands = buildCandidates(SAMPLE);

  it('maxDays 为硬上限', () => {
    for (const maxDays of [1, 2, 3, 4]) {
      const days = splitIntoDays(cands, 8, 'driving', undefined, maxDays);
      expect(days.length, `maxDays=${maxDays} 未被遵守`).toBeLessThanOrEqual(maxDays);
    }
  });

  it('站点总数在合并后保持不变', () => {
    for (const maxDays of [1, 2, 3]) {
      const days = splitIntoDays(cands, 8, 'driving', undefined, maxDays);
      const stops = days.reduce((s, d) => s + d.stops.length, 0);
      expect(stops).toBe(cands.length);
    }
  });

  it('天序号连续', () => {
    const days = splitIntoDays(cands, 8, 'driving', undefined, 3);
    days.forEach((d, i) => expect(d.day).toBe(i + 1));
  });

  it('每天的游览时长等于各站之和', () => {
    const days = splitIntoDays(cands, 8, 'driving', undefined, 2);
    for (const d of days) {
      const sum = d.stops.reduce((s, x) => s + x.visitMinutes, 0);
      expect(d.visitMinutes).toBe(sum);
    }
  });

  it('每天非空', () => {
    const days = splitIntoDays(cands, 8, 'driving', undefined, 3);
    for (const d of days) expect(d.stops.length).toBeGreaterThan(0);
  });

  it('空路线返回空数组', () => {
    expect(splitIntoDays([], 8)).toEqual([]);
  });
});

describe('recommend（端到端）', () => {
  it('days 参数真正生效——这是回归测试', () => {
    // 曾因 estPerDay 写死为 4，导致请求 1 天却排出 2 天
    for (const days of [1, 2, 3, 4]) {
      const r = recommend(SAMPLE, { hoursPerDay: 8, days, maxStops: 20 });
      expect(r.days.length, `请求 ${days} 天却排出 ${r.days.length} 天`).toBeLessThanOrEqual(days);
    }
  });

  it('小时数越大站数越多（单调不减）', () => {
    const r4 = recommend(SAMPLE, { hoursPerDay: 4, days: 2, maxStops: 20 });
    const r10 = recommend(SAMPLE, { hoursPerDay: 10, days: 2, maxStops: 20 });
    expect(r10.summary.stopCount).toBeGreaterThanOrEqual(r4.summary.stopCount);
  });

  it('主题过滤生效：只选命中主题标签的景点', () => {
    // 「非遗民俗」= intangible + humanity（AND 语义，命中任一标签即入围）
    const r = recommend(SAMPLE, { themes: ['非遗民俗'], hoursPerDay: 8, days: 2 });
    // SAMPLE 中带 humanity 的：西湖(no) 灵隐寺(yes) 千岛湖(no) 瑶琳(no) 宋城(no) 虎跑(no)
    expect(r.meta.candidateCount).toBe(1);
    expect(r.picks[0].attraction.id).toBe('b');
  });

  it('组合主题：任一标签命中即入围（OR 语义）', () => {
    // 「亲子研学」= tangible + humanity；「自然风光」= nature
    const r = recommend(SAMPLE, { themes: ['亲子研学', '自然风光'], hoursPerDay: 8, days: 2 });
    expect(r.meta.candidateCount).toBeGreaterThan(1);
  });

  it('maxStops 是硬上限', () => {
    const r = recommend(SAMPLE, { hoursPerDay: 16, days: 7, maxStops: 3 });
    expect(r.picks.length).toBeLessThanOrEqual(3);
  });

  it('meta 记录了算法名与请求参数', () => {
    const r = recommend(SAMPLE, { themes: ['自然风光'], hoursPerDay: 6, days: 2 });
    expect(r.meta.algorithm).toContain('2-opt');
    expect(r.meta.days).toBe(2);
    expect(r.meta.hoursPerDay).toBe(6);
    expect(r.meta.themes).toEqual(['自然风光']);
  });

  it('summary 各项统计与 days 一致', () => {
    const r = recommend(SAMPLE, { hoursPerDay: 8, days: 2, maxStops: 20 });
    expect(r.summary.days).toBe(r.days.length);
    expect(r.summary.stopCount).toBe(r.picks.length);
    const visit = r.days.reduce((s, d) => s + d.visitMinutes, 0);
    expect(r.summary.totalVisitMinutes).toBe(visit);
  });

  it('路线距离非负', () => {
    const r = recommend(SAMPLE, { hoursPerDay: 8, days: 2 });
    expect(r.summary.totalDistanceMeters).toBeGreaterThanOrEqual(0);
  });

  it('提供起点时第一段距离从起点算起', () => {
    const start: [number, number] = [120.0, 30.0];
    const r = recommend(SAMPLE, { hoursPerDay: 8, days: 2, start, maxStops: 20 });
    expect(r.days[0].stops[0].fromPrevMeters).toBeGreaterThan(0);
  });

  it('确定性：两次调用结果一致', () => {
    const a = recommend(SAMPLE, { themes: ['自然风光'], hoursPerDay: 8, days: 2 });
    const b = recommend(SAMPLE, { themes: ['自然风光'], hoursPerDay: 8, days: 2 });
    expect(a.picks.map((p) => p.attraction.id)).toEqual(b.picks.map((p) => p.attraction.id));
  });

  it('相同主题的请求结果稳定（不因对象顺序变化）', () => {
    const a = recommend(SAMPLE, { themes: ['自然风光', '历史古迹'], hoursPerDay: 8, days: 2 });
    const b = recommend(SAMPLE, { themes: ['历史古迹', '自然风光'], hoursPerDay: 8, days: 2 });
    expect(a.picks.map((p) => p.attraction.id)).toEqual(b.picks.map((p) => p.attraction.id));
  });
});
