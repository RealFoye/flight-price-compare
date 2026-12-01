import { flightKey, type Fare, type FlightOffer, type ParseResult, type Segment } from '../types';
import type { PlatformAdapter } from './types';
import { arr, cabinFromCode, detectWhaleguard, num, normTime, obj, str } from './util';

/**
 * 携程 flights.ctrip.com
 *
 * 航班列表接口：POST /international/search/api/search/batchSearch（页面用 fetch 发起）
 * - data.flightItineraryList[]：每条行程，flightSegments[].flightList[] 是各段航班，priceList[] 是报价
 * - 国内航线的 adultPrice 不含机建燃油，接口里也没有税费字段
 * - data.lgn：是否已登录；data.context.showAuthCode：是否要验证码；data.context.finished：是否返回完毕
 * 样本见 tests/fixtures/ctrip-batchSearch.json
 */

/** 这些产品类型说明报价有购买限制（年龄、人数、学生等） */
const LIMITED_PRODUCT_TYPES = ['LimitedAge', 'LimitedPassengerNum', 'LimitedStudent', 'StrongLimitedProduct'];

function parseSegment(f: unknown): Segment | undefined {
  const o = obj(f);
  const flightNo = str(o?.flightNo);
  const depTime = normTime(o?.departureDateTime);
  const arrTime = normTime(o?.arrivalDateTime);
  const depAirport = str(o?.departureAirportCode);
  const arrAirport = str(o?.arrivalAirportCode);
  if (!o || !flightNo || !depTime || !arrTime || !depAirport || !arrAirport) return undefined;
  const operatingFlightNo = str(o.operateFlightNo);
  return {
    flightNo,
    airlineCode: str(o.marketAirlineCode) ?? flightNo.slice(0, 2),
    airlineName: str(o.marketAirlineName),
    operatingFlightNo: operatingFlightNo && operatingFlightNo !== flightNo ? operatingFlightNo : undefined,
    operatingAirlineCode: operatingFlightNo ? str(o.operateAirlineCode) : undefined,
    depAirport,
    arrAirport,
    depAirportName: str(o.departureAirportName),
    arrAirportName: str(o.arrivalAirportName),
    depTerminal: str(o.departureTerminal),
    arrTerminal: str(o.arrivalTerminal),
    depTime,
    arrTime,
    aircraft: str(o.aircraftName),
    stops: num(o.stopCount),
  };
}

function parseFare(p: unknown): Fare | undefined {
  const o = obj(p);
  const basePrice = num(o?.adultPrice);
  if (!o || basePrice === undefined || basePrice <= 0) return undefined;

  const restrictions = arr(o.restrictionList)
    .map((r) => str(obj(r)?.label) ?? str(obj(r)?.description))
    .filter((s): s is string => !!s);
  const productTypes = arr(obj(arr(obj(arr(o.priceUnitList)[0])?.flightSeatList)[0])?.productTypes).map(String);
  if (restrictions.length === 0 && productTypes.some((t) => LIMITED_PRODUCT_TYPES.includes(t))) {
    restrictions.push('有购买限制');
  }

  const packagePrice = num(obj(o.servicePackage)?.price);
  const notes: string[] = [];
  const penaltyTag = str(obj(o.penalty)?.defaultPenaltyTag);
  if (penaltyTag) notes.push(penaltyTag);
  const tickets = num(o.ticketCount);
  if (tickets !== undefined && tickets > 0 && tickets <= 5) notes.push(`剩 ${tickets} 张`);

  return {
    cabin: cabinFromCode(o.cabin),
    basePrice,
    restrictions,
    bundle: packagePrice && packagePrice > 0 ? { name: '服务包', price: packagePrice } : undefined,
    notes,
  };
}

export const ctrip: PlatformAdapter = {
  id: 'ctrip',
  name: '携程',
  homeUrl: 'https://www.ctrip.com/',
  matches: ['*://flights.ctrip.com/*'],
  hostnames: ['flights.ctrip.com'],

  buildSearchUrl(q) {
    const from = q.from.toLowerCase();
    const to = q.to.toLowerCase();
    return `https://flights.ctrip.com/online/list/oneway-${from}-${to}?depdate=${q.date}&cabin=y_s&adult=1&child=0&infant=0`;
  },

  isSearchResponse(url) {
    return /\/international\/search\/api\/search\/batchSearch/.test(url);
  },

  parse(data): ParseResult {
    const d = obj(obj(data)?.data);
    const ctx = obj(d?.context);
    const loggedIn = typeof d?.lgn === 'boolean' ? d.lgn : undefined;
    const needsVerification = ctx?.showAuthCode === true;
    if (!d) {
      return { offers: [], message: str(obj(data)?.msg) ?? '携程返回的数据格式不认识' };
    }

    const offers: FlightOffer[] = [];
    for (const it of arr(d.flightItineraryList)) {
      const itin = obj(it);
      const segments = arr(itin?.flightSegments)
        .flatMap((s) => arr(obj(s)?.flightList))
        .map(parseSegment);
      if (segments.length === 0 || segments.some((s) => !s)) continue;
      const segs = segments as Segment[];
      const fares = arr(itin?.priceList)
        .map(parseFare)
        .filter((f): f is Fare => !!f);
      if (fares.length === 0) continue;
      offers.push({ platform: 'ctrip', key: flightKey(segs), segments: segs, fares });
    }

    return { offers, loggedIn, needsVerification, complete: ctx?.finished !== false };
  },

  detectBlocked: (doc) => detectWhaleguard(doc, '携程'),
};
