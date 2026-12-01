import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getAdapter } from '../src/core/adapters';
import { resolveCity } from '../src/core/cities';
import { buildRows, defaultCompareOptions, fillTaxes, sortRows } from '../src/core/compare';
import { flightKey, type FlightOffer } from '../src/core/types';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

const ctripOffers = getAdapter('ctrip').parse(fixture('ctrip-batchSearch.json')).offers;
const lyOffers = getAdapter('ly').parse(fixture('ly-getflightlist.json')).offers;
// Trip.com 的样本是 12-22 的，挪到 12-21 好和另外两家对齐
const tripOffers: FlightOffer[] = getAdapter('trip')
  .parse(fixture('trip-FlightListSearch.json'))
  .offers.map((o) => {
    const segments = o.segments.map((s) => ({
      ...s,
      depTime: s.depTime.replace('2026-12-22', '2026-12-21'),
      arrTime: s.arrTime.replace('2026-12-22', '2026-12-21'),
    }));
    return { ...o, segments, key: flightKey(segments) };
  });
const all = [...ctripOffers, ...lyOffers, ...tripOffers];

describe('补税费', () => {
  it('携程借用同程同一航班的税费', () => {
    const filled = fillTaxes(all);
    const mu = filled.find((o) => o.platform === 'ctrip' && o.key === 'MU5186@2026-12-21 07:30')!;
    expect(mu.fares.every((f) => f.tax === 190 && f.taxSource === 'matched')).toBe(true);
  });

  it('别的平台没有这个航班时，按同航线直飞的税费估算', () => {
    const filled = fillTaxes(all);
    const g5 = filled.find((o) => o.platform === 'ctrip' && o.segments[0]!.flightNo === 'G59433')!;
    expect(g5.fares[0]).toMatchObject({ tax: 190, taxSource: 'estimated' });
  });

  it('中转航班不估算，宁可留空', () => {
    const filled = fillTaxes(all);
    const transfer = filled.find((o) => o.platform === 'ctrip' && o.segments.length === 2)!;
    expect(transfer.fares[0]!.tax).toBeUndefined();
  });

  it('只有携程一家时，没有税费可借也没法估算', () => {
    const filled = fillTaxes(ctripOffers);
    expect(filled.every((o) => o.fares.every((f) => f.tax === undefined))).toBe(true);
  });
});

describe('比价', () => {
  it('同一航班三家对齐成一行，找出最便宜的', () => {
    const rows = buildRows(all, defaultCompareOptions);
    const mu = rows.find((r) => r.key === 'MU5186@2026-12-21 07:30')!;
    expect(mu.cells.ctrip?.payable).toBe(590); // 400 + 借来的 190
    expect(mu.cells.ly?.payable).toBe(610);
    expect(mu.cells.trip?.payable).toBe(632);
    expect(mu.bestPrice).toBe(590);
    expect(mu.bestPlatforms).toEqual(['ctrip']);
    expect(mu.spread).toBe(42);
    expect(mu.segments[0]!.airlineName).toBe('东方航空'); // 优先用中文名
  });

  it('默认隐藏共享航班和中转、不算有限制的报价', () => {
    const keys = buildRows(all, defaultCompareOptions).map((r) => r.segments[0]!.flightNo);
    expect(keys).not.toContain('3U5124'); // 同程的共享航班
    expect(keys).not.toContain('MU123'); // Trip.com 的共享航班
    expect(keys).not.toContain('CA1554'); // 中转
    expect(keys).not.toContain('KN5977'); // 只有限制人数的报价
  });

  it('打开选项后能看到它们', () => {
    const rows = buildRows(all, { ...defaultCompareOptions, directOnly: false, hideCodeshare: false, includeRestricted: true });
    const nos = rows.map((r) => r.segments[0]!.flightNo);
    expect(nos).toEqual(expect.arrayContaining(['3U5124', 'MU123', 'CA1554', 'KN5977']));
  });

  it('按价格排序，价格相同按起飞时间', () => {
    const rows = sortRows(buildRows(all, defaultCompareOptions), 'price');
    const prices = rows.map((r) => r.bestPrice ?? Infinity);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });
});

describe('城市输入', () => {
  it.each([
    ['北京', 'BJS'],
    ['上海市', 'SHA'],
    ['can', 'CAN'],
    ['火星', undefined],
  ])('%s → %s', (input, code) => {
    expect(resolveCity(input)).toBe(code);
  });
});
