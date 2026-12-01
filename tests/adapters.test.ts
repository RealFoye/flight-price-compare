import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { adapterForHostname, getAdapter } from '../src/core/adapters';
import { defaultCompareOptions, pickFare } from '../src/core/compare';
import { farePayable } from '../src/core/types';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

describe('携程', () => {
  const ctrip = getAdapter('ctrip');
  const result = ctrip.parse(fixture('ctrip-batchSearch.json'));
  const mu5186 = result.offers.find((o) => o.key === 'MU5186@2026-12-21 07:30')!;

  it('识别搜索接口', () => {
    expect(ctrip.isSearchResponse('https://flights.ctrip.com/international/search/api/search/batchSearch?v=0.83')).toBe(true);
    expect(ctrip.isSearchResponse('https://flights.ctrip.com/international/search/api/flight/comfort/batchGetComfortTagList')).toBe(false);
  });

  it('解析出航班、登录状态和完成标记', () => {
    expect(result.offers).toHaveLength(3);
    expect(result.loggedIn).toBe(false);
    expect(result.needsVerification).toBe(false);
    expect(result.complete).toBe(true);
  });

  it('解析航段信息', () => {
    expect(mu5186.segments).toHaveLength(1);
    expect(mu5186.segments[0]).toMatchObject({
      flightNo: 'MU5186',
      airlineName: '东方航空',
      depAirport: 'PKX',
      arrAirport: 'PVG',
      depTime: '2026-12-21 07:30',
      arrTime: '2026-12-21 09:45',
      arrTerminal: 'T1',
    });
    expect(mu5186.segments[0]!.depTerminal).toBeUndefined();
  });

  it('列表价不含税，税费留空等后面补', () => {
    expect(mu5186.fares.every((f) => f.tax === undefined)).toBe(true);
  });

  it('识别购买限制和搭售', () => {
    const restricted = mu5186.fares.filter((f) => f.restrictions.length > 0).map((f) => f.basePrice);
    expect(restricted.sort()).toEqual([386, 399, 399]);
    const bundled = mu5186.fares.filter((f) => f.bundle);
    expect(bundled).toHaveLength(1);
    expect(bundled[0]!.bundle).toEqual({ name: '服务包', price: 48 });
  });

  it('默认挑"谁都能买、不带搭售"的最低价，勾选后才算有限制的低价', () => {
    expect(pickFare(mu5186, defaultCompareOptions)).toMatchObject({ basePrice: 400, bundle: undefined });
    expect(pickFare(mu5186, { ...defaultCompareOptions, includeRestricted: true })!.basePrice).toBe(386);
  });

  it('识别共享航班和中转', () => {
    const g5 = result.offers.find((o) => o.segments[0]!.flightNo === 'G59433')!;
    expect(g5.segments[0]).toMatchObject({ operatingFlightNo: 'MF8561', operatingAirlineCode: 'MF' });
    const transfer = result.offers.find((o) => o.segments.length === 2)!;
    expect(transfer.key).toBe('CA1554+CA8568@2026-12-21 11:55');
    expect(transfer.fares[0]!.cabin).toBe('economy');
  });

  it('数据格式不对时返回空结果而不是抛错', () => {
    expect(ctrip.parse(null).offers).toEqual([]);
    expect(ctrip.parse({ status: 1, msg: '系统繁忙' })).toMatchObject({ offers: [], message: '系统繁忙' });
  });
});

describe('同程', () => {
  const ly = getAdapter('ly');
  const result = ly.parse(fixture('ly-getflightlist.json'));
  const mu5186 = result.offers.find((o) => o.key === 'MU5186@2026-12-21 07:30')!;

  it('识别搜索接口', () => {
    expect(ly.isSearchResponse('https://www.ly.com/flights/api/getflightlist')).toBe(true);
    expect(ly.isSearchResponse('https://www.ly.com/flights/api/getpricecalendar')).toBe(false);
  });

  it('解析航段，boardPoint / offPoint 是出发 / 到达航站楼', () => {
    expect(result.offers).toHaveLength(3);
    expect(mu5186.segments[0]).toMatchObject({ depAirport: 'PKX', arrAirport: 'PVG', arrTerminal: 'T1', depTime: '2026-12-21 07:30' });
    expect(mu5186.segments[0]!.depTerminal).toBeUndefined();
  });

  it('税费 = 机建 pt + 燃油 ot', () => {
    const economy = mu5186.fares.find((f) => f.cabin === 'economy')!;
    expect(economy).toMatchObject({ basePrice: 420, tax: 190, taxSource: 'platform', label: '2折经济舱' });
    expect(farePayable(economy)).toBe(610);
    expect(mu5186.fares.find((f) => f.cabin === 'business')!.basePrice).toBe(1075);
  });

  it('识别共享航班', () => {
    const share = result.offers.find((o) => o.segments[0]!.flightNo === '3U5124')!;
    expect(share.segments[0]).toMatchObject({ operatingFlightNo: 'MU5100', operatingAirlineCode: 'MU' });
  });

  it('数据格式不对时返回空结果', () => {
    expect(ly.parse({ resCode: 1, resDesc: '请求失败' })).toMatchObject({ offers: [], message: '请求失败' });
  });

  it('按分页标记判断收齐没有：some 还有后续，last 是最后一批', () => {
    const page = (dataflag: string) => ({ resCode: 0, body: { FlightInfoSimpleList: [], paging: { dataflag } } });
    expect(ly.parse(page('some')).complete).toBe(false);
    expect(ly.parse(page('last')).complete).toBe(true);
  });

  it('读取服务端写在网页里的第一批航班', () => {
    const list = (fixture('ly-getflightlist.json') as { body: { FlightInfoSimpleList: unknown[] } }).body.FlightInfoSimpleList;
    const win = { __NUXT__: { state: { book1: { flightLists: list.slice(0, 2), dataflag: 'some' } } } } as unknown as Window;
    const r = ly.parse(ly.readInitialData!(win));
    expect(r.offers.map((o) => o.segments[0]!.flightNo)).toEqual(['MU5186', '3U5124']);
    expect(r.complete).toBe(false);
    expect(ly.readInitialData!({} as Window)).toBeUndefined();
  });
});

describe('Trip.com', () => {
  const trip = getAdapter('trip');
  const result = trip.parse(fixture('trip-FlightListSearch.json'));

  it('只认列表接口，不认单个航班的详情接口', () => {
    expect(trip.isSearchResponse('https://www.trip.com/restapi/soa2/27015/FlightListSearch')).toBe(true);
    expect(trip.isSearchResponse('https://www.trip.com/restapi/soa2/27015/FlightMiddleSearch')).toBe(false);
  });

  it('含税价 = 票价 + 税费', () => {
    const mu5186 = result.offers.find((o) => o.key === 'MU5186@2026-12-22 07:30')!;
    expect(mu5186.fares[0]).toMatchObject({ cabin: 'economy', basePrice: 442, tax: 190 });
    expect(farePayable(mu5186.fares[0]!)).toBe(632);
  });

  it('识别共享航班、人数限制、专享价', () => {
    const share = result.offers.find((o) => o.segments[0]!.flightNo === 'MU123')!;
    expect(share.segments[0]).toMatchObject({ operatingFlightNo: 'FM9102', operatingAirlineCode: 'FM' });
    expect(share.fares[0]!.notes).toContain('剩 3 张');
    const kn = result.offers.find((o) => o.segments[0]!.flightNo === 'KN5977')!;
    expect(kn.fares[0]!.restrictions).toEqual(['限制乘客人数']);
    expect(kn.fares[0]!.notes).toContain('专享价');
  });

  it('中转航班的税费按两段算', () => {
    const transfer = result.offers.find((o) => o.segments.length === 2)!;
    expect(transfer.key).toBe('SC4658+SC4659@2026-12-22 10:25');
    expect(farePayable(transfer.fares[0]!)).toBe(800);
  });

  it('币种不是人民币时提示用户', () => {
    const r = trip.parse({ basicInfo: { currency: 'USD' }, itineraryList: [] });
    expect(r.offers).toEqual([]);
    expect(r.message).toContain('USD');
  });
});

describe('识别携程集团的拦截页', () => {
  const doc = (text: string) => ({ body: { innerText: text } }) as unknown as Document;
  it('拦截页给出提示，正常页面不误报', () => {
    expect(getAdapter('ctrip').detectBlocked!(doc('whaleguard blockId: 9e6601ae'))).toContain('携程');
    expect(getAdapter('trip').detectBlocked!(doc('whaleguard blockId: d0b42e66'))).toContain('Trip.com');
    expect(getAdapter('ctrip').detectBlocked!(doc('北京 → 上海 12月21日'))).toBeUndefined();
  });
});

describe('按域名找平台', () => {
  it.each([
    ['flights.ctrip.com', 'ctrip'],
    ['www.ly.com', 'ly'],
    ['www.trip.com', 'trip'],
    ['hk.trip.com', 'trip'],
  ])('%s → %s', (host, id) => {
    expect(adapterForHostname(host)?.id).toBe(id);
  });

  it('不相干的域名不匹配', () => {
    expect(adapterForHostname('www.ctrip.com')).toBeUndefined();
    expect(adapterForHostname('notrip.com')).toBeUndefined();
  });
});
