import { flightKey, type Fare, type FlightOffer, type ParseResult, type Segment } from '../types';
import type { PlatformAdapter } from './types';
import { arr, cabinFromLabel, num, normTime, obj, str } from './util';

/**
 * 同程 www.ly.com
 *
 * 航班列表接口：POST /flights/api/getflightlist
 * - body.FlightInfoSimpleList[]：每个航班一条，字段名都是缩写
 * - pt：机建，ot：燃油（成人）；cfts[]：各舱位报价，ap 是成人票价
 * - boardPoint / offPoint：出发 / 到达航站楼
 * - mfn / mac / man：共享航班的实际承运航班号 / 航司代码 / 航司名
 * - body.paging.dataflag："last" 表示最后一批
 *
 * 注意：最早起飞的一批航班（约 10 个）是服务端直接写进网页的，在
 * window.__NUXT__.state.book1.flightLists 里（dataflag 为 "some"），接口只返回剩下的。
 * 所以两边都要读，见 readInitialData。
 * 样本见 tests/fixtures/ly-getflightlist.json
 */

function parseFlight(f: unknown): FlightOffer | undefined {
  const o = obj(f);
  const flightNo = str(o?.flightNo);
  const depTime = normTime(o?.flyOffTime);
  const arrTime = normTime(o?.arrivalTime);
  const depAirport = str(o?.originAirportCode);
  const arrAirport = str(o?.arriveAirportCode);
  if (!o || !flightNo || !depTime || !arrTime || !depAirport || !arrAirport) return undefined;

  const segment: Segment = {
    flightNo,
    airlineCode: str(o.airCompanyCode) ?? flightNo.slice(0, 2),
    airlineName: str(o.airCompanyName),
    operatingFlightNo: str(o.mfn),
    operatingAirlineCode: str(o.mac),
    depAirport,
    arrAirport,
    depAirportName: str(o.oapname),
    arrAirportName: str(o.aapname),
    depTerminal: str(o.boardPoint),
    arrTerminal: str(o.offPoint),
    depTime,
    arrTime,
    aircraft: str(o.equipmentName),
    stops: num(o.stopNum),
  };

  const airportFee = num(o.pt);
  const fuel = num(o.ot);
  const tax = airportFee !== undefined && fuel !== undefined ? airportFee + fuel : undefined;
  const taxSource = tax !== undefined ? ('platform' as const) : undefined;

  let fares: Fare[] = arr(o.cfts)
    .map((c): Fare | undefined => {
      const co = obj(c);
      const basePrice = num(co?.ap);
      if (!co || basePrice === undefined || basePrice <= 0) return undefined;
      const label = str(co.rd);
      return {
        cabin: cabinFromLabel(label) ?? (arr(co.pin).map(String).includes('4') ? 'business' : 'economy'),
        basePrice,
        tax,
        taxSource,
        restrictions: [],
        notes: [],
        label,
      };
    })
    .filter((x): x is Fare => !!x);

  // 没有舱位明细时，退回用"最低经济舱价"
  const lowest = num(o.lcp);
  if (fares.length === 0 && lowest !== undefined && lowest > 0) {
    fares = [{ cabin: 'economy', basePrice: lowest, tax, taxSource, restrictions: [], notes: [], label: str(o.lcd) }];
  }
  if (fares.length === 0) return undefined;

  return { platform: 'ly', key: flightKey([segment]), segments: [segment], fares };
}

export const ly: PlatformAdapter = {
  id: 'ly',
  name: '同程',
  homeUrl: 'https://www.ly.com/',
  matches: ['*://www.ly.com/flights/*'],
  hostnames: ['www.ly.com'],

  buildSearchUrl(q) {
    return `https://www.ly.com/flights/itinerary/oneway/${q.from.toUpperCase()}-${q.to.toUpperCase()}?date=${q.date}`;
  },

  isSearchResponse(url) {
    return /\/flights\/api\/getflightlist/i.test(url);
  },

  parse(data): ParseResult {
    const root = obj(data);
    const list = obj(root?.body)?.FlightInfoSimpleList;
    if (!root || !Array.isArray(list)) {
      return { offers: [], message: str(root?.resDesc) ?? '同程返回的数据格式不认识' };
    }
    const offers = list.map(parseFlight).filter((x): x is FlightOffer => !!x);
    const dataflag = str(obj(obj(root.body)?.paging)?.dataflag);
    return { offers, complete: dataflag === undefined || dataflag === 'last' };
  },

  readInitialData(win) {
    const nuxt = obj((win as unknown as { __NUXT__?: unknown }).__NUXT__);
    const book = obj(obj(nuxt?.state)?.book1);
    if (!book || !Array.isArray(book.flightLists)) return undefined;
    // 包装成和接口一样的形状，交给 parse()
    return { resCode: 0, body: { FlightInfoSimpleList: book.flightLists, paging: { dataflag: book.dataflag } } };
  },
};
