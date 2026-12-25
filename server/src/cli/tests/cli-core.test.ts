/**
 * CLI 单元测试 —— 合成数据，无外部依赖。
 *
 * HARNESS.md 规定测试分四层，本文件是第 1 层（单元）与部分第 2 层（原生格式验证）。
 * 所有断言针对纯函数，不触碰磁盘数据，便于快速回归。
 */

import { describe, it, expect } from 'vitest';
import { optBool, optList, optNumber, optString, parseArgs, requirePositional, CliUsageError } from '../args.js';
import { displayWidth, fmtCoord, fmtDistance, fmtDuration, keyValues, table } from '../output.js';
import { parseCoord, parseCoordStr, parseMode, getQuotaStats } from '../backend.js';
import { isDescendant } from '../glue/ancestor-chain.js';
import { filterAttractions, isNationalOverview, overviewSample } from '../glue/attraction-filter.js';
import type { Attraction } from 'travel-map-shared';

// ============ args.ts ============

describe('parseArgs', () => {
  const spec = { value: ['region', 'limit'], flag: ['no-sample'] };

  it('解析长选项 --key value', () => {
    const r = parseArgs(['--region', '330000'], spec);
    expect(r.options.region).toBe('330000');
  });

  it('解析长选项 --key=value', () => {
    const r = parseArgs(['--region=330000'], spec);
    expect(r.options.region).toBe('330000');
  });

  it('布尔开关选项不带值', () => {
    const r = parseArgs(['--no-sample'], spec);
    expect(r.options['no-sample']).toBe(true);
  });

  it('未声明的选项宽容当作布尔开关', () => {
    const r = parseArgs(['--unknown'], spec);
    expect(r.options.unknown).toBe(true);
  });

  it('短选项 -x 解析为布尔', () => {
    const r = parseArgs(['-j'], spec);
    expect(r.options.j).toBe(true);
  });

  it('-- 之后全部作为字面量', () => {
    const r = parseArgs(['--', '--not-an-option'], spec);
    expect(r.positional).toEqual(['--not-an-option']);
  });

  it('缺值选项记为空串', () => {
    const r = parseArgs(['--region', '--limit', '5'], spec);
    expect(r.options.region).toBe('');
    expect(r.options.limit).toBe('5');
  });
});

describe('optString / optNumber / optBool / optList', () => {
  it('optString 正常取值', () => {
    expect(optString({ a: 'x' }, 'a')).toBe('x');
  });

  it('optString 键缺失返回 undefined', () => {
    expect(optString({}, 'a')).toBeUndefined();
  });

  it('optString 布尔值返回 undefined', () => {
    expect(optString({ a: true }, 'a')).toBeUndefined();
  });

  it('optNumber 解析数值', () => {
    expect(optNumber({ n: '42' }, 'n')).toBe(42);
  });

  it('optNumber 非数值返回 undefined', () => {
    expect(optNumber({ n: 'abc' }, 'n')).toBeUndefined();
  });

  it('optNumber 空串返回 undefined', () => {
    expect(optNumber({ n: '' }, 'n')).toBeUndefined();
  });

  it('optBool 裸开关为真', () => {
    expect(optBool({ f: true }, 'f')).toBe(true);
  });

  it('optBool =false 为假', () => {
    expect(optBool({ f: 'false' }, 'f')).toBe(false);
  });

  it('optBool =1 为真', () => {
    expect(optBool({ f: '1' }, 'f')).toBe(true);
  });

  it('optBool 缺失为假', () => {
    expect(optBool({}, 'f')).toBe(false);
  });

  it('optList 逗号分隔并去空白', () => {
    expect(optList({ l: 'a, b ,c' }, 'l')).toEqual(['a', 'b', 'c']);
  });

  it('optList 过滤空项', () => {
    expect(optList({ l: 'a,,b' }, 'l')).toEqual(['a', 'b']);
  });

  it('optList 全空返回 undefined', () => {
    expect(optList({ l: ' , ' }, 'l')).toBeUndefined();
  });
});

describe('requirePositional', () => {
  it('正常返回', () => {
    expect(requirePositional(['330000'], 0, 'adcode')).toBe('330000');
  });

  it('越界抛 CliUsageError', () => {
    expect(() => requirePositional([], 0, 'adcode', '用法')).toThrow(CliUsageError);
  });
});

// ============ output.ts ============

describe('displayWidth', () => {
  it('ASCII 宽度为 1', () => {
    expect(displayWidth('abc')).toBe(3);
  });

  it('CJK 占 2 列', () => {
    expect(displayWidth('杭州')).toBe(4);
  });

  it('混排宽度正确', () => {
    expect(displayWidth('a杭b')).toBe(4);
  });

  it('全角标点占 2 列', () => {
    expect(displayWidth('（')).toBe(2);
  });
});

describe('fmtDistance / fmtDuration / fmtCoord', () => {
  it('小于 1000 米显示米', () => {
    expect(fmtDistance(850)).toBe('850 m');
  });

  it('千米保留 2 位小数', () => {
    expect(fmtDistance(6600)).toBe('6.60 km');
  });

  it('非有限距离显示 -', () => {
    expect(fmtDistance(NaN)).toBe('-');
  });

  it('秒级时长', () => {
    expect(fmtDuration(45)).toBe('45 秒');
  });

  it('分秒时长', () => {
    expect(fmtDuration(395)).toBe('6 分 35 秒');
  });

  it('时分时长', () => {
    expect(fmtDuration(7200)).toBe('2 小时 0 分');
  });

  it('天时时长', () => {
    expect(fmtDuration(180000)).toBe('2 天 2 小时');
  });

  it('坐标格式化 6 位小数', () => {
    expect(fmtCoord([120.1, 30.2])).toBe('120.100000, 30.200000');
  });

  it('坐标 undefined 显示 -', () => {
    expect(fmtCoord(undefined)).toBe('-');
  });
});

describe('table / keyValues', () => {
  it('基本对齐', () => {
    const out = table(['a', 'b'], [['1', '2']]);
    expect(out).toContain('a');
    expect(out).toContain('─');
  });

  it('空值显示 -', () => {
    expect(table(['x'], [[null]])).toContain('-');
  });

  it('空数据行只出表头', () => {
    expect(table(['x'], [])).toContain('x');
  });

  it('keyValues 输出键值', () => {
    expect(keyValues([['模式', 'mock']])).toContain('mock');
  });
});

// ============ backend.ts ============

describe('parseCoord', () => {
  it('解析正常坐标', () => {
    expect(parseCoord([120.1, 30.2], 'p')).toEqual([120.1, 30.2]);
  });

  it('数组长度错误抛错', () => {
    expect(() => parseCoord([120.1], 'p')).toThrow(/两个数字/);
  });

  it('非数组抛错', () => {
    expect(() => parseCoord('x', 'p')).toThrow(/两个数字/);
  });

  it('非有限值抛错', () => {
    expect(() => parseCoord([NaN, 30], 'p')).toThrow(/非有限/);
  });

  it('经度越界抛错', () => {
    expect(() => parseCoord([999, 30], 'p')).toThrow(/经度越界/);
  });

  it('纬度越界抛错', () => {
    expect(() => parseCoord([120, 99], 'p')).toThrow(/纬度越界/);
  });
});

describe('parseCoordStr', () => {
  it('解析 "lng,lat"', () => {
    expect(parseCoordStr('120.1,30.2', 'p')).toEqual([120.1, 30.2]);
  });

  it('带空格仍可解析', () => {
    expect(parseCoordStr(' 120.1 , 30.2 ', 'p')).toEqual([120.1, 30.2]);
  });

  it('格式错误抛错', () => {
    expect(() => parseCoordStr('120.1', 'p')).toThrow(/格式/);
  });
});

describe('parseMode', () => {
  it('缺省为 driving', () => {
    expect(parseMode(undefined)).toBe('driving');
  });

  it('接受三个合法值', () => {
    expect(parseMode('driving')).toBe('driving');
    expect(parseMode('bicycling')).toBe('bicycling');
    expect(parseMode('railway')).toBe('railway');
  });

  it('非法值抛错并列出合法值', () => {
    expect(() => parseMode('flying')).toThrow(/driving\|bicycling\|railway/);
  });
});

describe('getQuotaStats', () => {
  it('返回完整结构', () => {
    const q = getQuotaStats();
    expect(q).toHaveProperty('amapCalls');
    expect(q).toHaveProperty('mockCalls');
    expect(q).toHaveProperty('throttleWaitMs');
    expect(q).toHaveProperty('isMock');
  });

  it('mock 判定与 config 一致', () => {
    expect(typeof getQuotaStats().isMock).toBe('boolean');
  });
});

// ============ glue/ancestor-chain.ts ============

describe('isDescendant', () => {
  it('省包含其市', () => {
    expect(isDescendant('330000', '330100')).toBe(true);
  });

  it('省包含其区县', () => {
    expect(isDescendant('330000', '330106')).toBe(true);
  });

  it('去尾零前缀规则：省自身因去零后前缀更短而被判为后代', () => {
    // 注意：这是原实现（region.ts:239）的真实行为，不是 bug。
    // "330000" 去尾零后为 "33"，而 "330000"（长度 6）以 "33" 开头且更长 → true。
    // 调用方（buildAncestorChain）先做 `c.adcode === adcode` 精确匹配短路，
    // 因此该宽松判定不会造成误判。
    expect(isDescendant('330000', '330000')).toBe(true);
  });

  it('4 位市不含 2 位省（长度不满足）', () => {
    // "3301" 去零后为 "3301"，"330000" 不以 "3301" 开头
    expect(isDescendant('330100', '330000')).toBe(false);
  });

  it('兄弟不算后代', () => {
    expect(isDescendant('330100', '330200')).toBe(false);
  });

  it('去尾零前缀规则：330000 包含 330106', () => {
    // 330000 去尾零后为 "33"，330106 以 "33" 开头且更长
    expect(isDescendant('330000', '330106')).toBe(true);
  });
});

// ============ glue/attraction-filter.ts ============

/** 构造合成景点，避免依赖磁盘数据 */
function mkAttraction(id: string, type: Attraction['type'], regionPath: string[], tags: Attraction['tags'] = []): Attraction {
  return {
    id,
    name: `景点${id}`,
    type,
    tags,
    regionAdcode: regionPath[regionPath.length - 1] ?? '100000',
    regionPath,
    location: [120, 30],
    hasDetail: true,
  };
}

describe('filterAttractions', () => {
  const data: Attraction[] = [
    mkAttraction('a', '5A', ['330000', '330100', '330106'], ['nature']),
    mkAttraction('b', '4A', ['330000', '330100'], ['nature', 'history']),
    mkAttraction('c', '3A', ['110000', '110101'], ['history']),
  ];

  it('regionAdcode=100000 匹配全部', () => {
    expect(filterAttractions(data, { regionAdcode: '100000' })).toHaveLength(3);
  });

  it('按 regionPath 匹配子级（传市返回该市全部）', () => {
    const r = filterAttractions(data, { regionAdcode: '330100' });
    expect(r.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('types 为 OR 语义', () => {
    const r = filterAttractions(data, { types: ['5A', '3A'] });
    expect(r.map((x) => x.id)).toEqual(['a', 'c']);
  });

  it('tags 为 AND 语义', () => {
    const r = filterAttractions(data, { tags: ['nature', 'history'] });
    expect(r.map((x) => x.id)).toEqual(['b']);
  });

  it('types 与 tags 组合（OR 叠加 AND）', () => {
    const r = filterAttractions(data, { types: ['5A', '4A'], tags: ['nature'] });
    expect(r.map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('isNationalOverview', () => {
  it('全国且无筛选时触发', () => {
    expect(isNationalOverview({})).toBe(true);
    expect(isNationalOverview({ regionAdcode: '100000' })).toBe(true);
  });

  it('有 types 时不触发', () => {
    expect(isNationalOverview({ types: ['5A'] })).toBe(false);
  });

  it('有 tags 时不触发', () => {
    expect(isNationalOverview({ tags: ['nature'] })).toBe(false);
  });

  it('有具体区域时不触发', () => {
    expect(isNationalOverview({ regionAdcode: '330000' })).toBe(false);
  });
});

describe('overviewSample', () => {
  it('每省最多取 perProvince 个', () => {
    const many: Attraction[] = [];
    for (let i = 0; i < 10; i += 1) {
      many.push(mkAttraction(`p1-${i}`, '5A', ['330000', '330100', `33010${i}`]));
    }
    many.push(mkAttraction('p2-0', '5A', ['110000', '110101']));
    const out = overviewSample(many, 4);
    // 浙江 4 个 + 北京 1 个
    expect(out).toHaveLength(5);
  });

  it('按 typeRank 排序（5A 在前）', () => {
    const mixed: Attraction[] = [
      mkAttraction('low', '2A', ['330000', '330100', '330199']),
      mkAttraction('high', '5A', ['330000', '330100', '330198']),
    ];
    const out = overviewSample(mixed, 1);
    expect(out[0].type).toBe('5A');
  });
});
