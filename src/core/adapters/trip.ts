import { flightKey, type Fare, type FlightOffer, type ParseResult, type Segment } from '../types';
import type { PlatformAdapter } from './types';
import { arr, cabinFromCode, detectWhaleguard, num, normTime, obj, str } from './util';

/**
 * Trip.com www.trip.com
 *
 * 航班列表接口：POST /restapi/soa2/27015/FlightListSearch（一次返回全部行程）
 * 注意：同一页面还会调 FlightMiddleSearch，那是单个航班的报价详情，不是列表。
 * - itineraryList[].journeyList[0].transSectionList[]：各段航班
 * - itineraryList[].policies[].price.adult：salePrice 票价 + tax 税费 = totalPrice 含税价
 * - flightInfo.shareFlightNo / actualAirlineCode：共享航班的实际承运
 * - policyFlags 里的 LIMIT_PASSENGER_NUM：限制乘客人数
 * 样本见 tests/fixtures/trip-FlightListSearch.json
 */

function parseSegment(s: unknown, airlineNames: Map<string, string>): Segment | undefined {
  const o = obj(s);
  if (!o || (str(o.transportType) ?? 'FLIGHT') !== 'FLIGHT') return undefined;
  const fi = obj(o.flightInfo);
  const dep = obj(o.departPoint);
  const arrP = obj(o.arrivePoint);
  const flightNo = str(fi?.flightNo);
  const depTime = normTime(o.departDateTime);
  const arrTime = normTime(o.arriveDateTime);
  const depAirport = str(dep?.airportCode);
  const arrAirport = str(arrP?.airportCode);
  if (!fi || !flightNo || !depTime || !arrTime || !depAirport || !arrAirport) return undefined;
  const airlineCode = str(fi.airlineCode) ?? flightNo.slice(0, 2);
  const operatingFlightNo = str(fi.shareFlightNo);
  return {
    flightNo,
    airlineCode,
    airlineName: airlineNames.get(airlineCode),
    operatingFlightNo: operatingFlightNo && operatingFlightNo !== flightNo ? operatingFlightNo : undefined,
    operatingAirlineCode: operatingFlightNo ? (str(fi.actualAirlineCode) ?? str(fi.shareAirlineCode)) : undefined,
    depAirport,
    arrAirport,
    depTerminal: str(dep?.terminal),
    arrTerminal: str(arrP?.terminal),
    depTime,
    arrTime,
    aircraft: str(obj(fi.craftInfo)?.name),
    stops: arr(fi.stopList).length,
  };
}

function parseFare(p: unknown): Fare | undefined {
  const o = obj(p);
  const adult = obj(obj(o?.price)?.adult);
  const tax = num(adult?.tax);
  const sale = num(adult?.salePrice);
  const total = num(adult?.totalPrice) ?? (sale !== undefined && tax !== undefined ? sale + tax : undefined);
  if (!o || total === undefined || tax === undefined || total <= 0) return undefined;

  const flags = arr(o.policyFlags).map(String);
  const tags = arr(o.tagList).map(obj);
  const restrictions = flags.includes('LIMIT_PASSENGER_NUM') ? ['限制乘客人数'] : [];
  const notes: string[] = [];
  if (tags.some((t) => t?.key === 'EXCLUSIVE_FARE')) notes.push('专享价');
  const seats = num(o.seatCount);
  if (tags.some((t) => t?.key === 'LOW_SEAT_COUNT') && seats !== undefined) notes.push(`剩 ${seats} 张`);

  return {
    cabin: cabinFromCode(o.policyMainGrade),
    // 用"含税价 - 税费"倒推票价，这样登录后的折扣也会算进去
    basePrice: total - tax,
    tax,
    taxSource: 'platform',
    restrictions,
    notes,
  };
}

export const trip: PlatformAdapter = {
  id: 'trip',
  name: 'Trip.com',
  homeUrl: 'https://www.trip.com/',
  matches: ['*://*.trip.com/flights/*', '*://*.trip.com/chinaflights/*'],
  hostnames: ['trip.com'],

  buildSearchUrl(q) {
    const from = q.from.toLowerCase();
    const to = q.to.toLowerCase();
    return `https://www.trip.com/flights/showfarefirst?dcity=${from}&acity=${to}&ddate=${q.date}&triptype=ow&class=y&quantity=1&locale=zh-CN&curr=CNY`;
  },

  isSearchResponse(url) {
    return /\/restapi\/soa2\/\d+\/FlightListSearch/.test(url);
  },

  parse(data): ParseResult {
    const root = obj(data);
    const list = root?.itineraryList;
    if (!root || !Array.isArray(list)) {
      return { offers: [], message: 'Trip.com 返回的数据格式不认识' };
    }
    const currency = str(obj(root.basicInfo)?.currency);
    if (currency && currency !== 'CNY') {
      return { offers: [], message: `Trip.com 返回的币种是 ${currency}，不是人民币，请在 Trip.com 页面右上角把币种改成 CNY` };
    }

    const airlineNames = new Map<string, string>();
    for (const a of arr(root.airlineList)) {
      const code = str(obj(a)?.code);
      const name = str(obj(a)?.name);
      if (code && name) airlineNames.set(code, name);
    }

    const offers: FlightOffer[] = [];
    for (const it of list) {
      const itin = obj(it);
      const segments = arr(obj(arr(itin?.journeyList)[0])?.transSectionList).map((s) => parseSegment(s, airlineNames));
      if (segments.length === 0 || segments.some((s) => !s)) continue;
      const segs = segments as Segment[];
      const fares = arr(itin?.policies)
        .map(parseFare)
        .filter((f): f is Fare => !!f);
      if (fares.length === 0) continue;
      offers.push({ platform: 'trip', key: flightKey(segs), segments: segs, fares });
    }
    return { offers, complete: true };
  },

  detectBlocked: (doc) => detectWhaleguard(doc, 'Trip.com'),
};
