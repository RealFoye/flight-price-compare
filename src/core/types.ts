/**
 * 统一数据格式。
 *
 * 每个平台的适配器（src/core/adapters/*.ts）把平台自己的接口数据
 * 转成这里的格式，后面的对齐、补税费、比价都只认这套格式。
 */

export type PlatformId = 'ctrip' | 'ly' | 'trip';

/** 一次搜索的条件。城市用三字码，比如北京 BJS、上海 SHA。 */
export interface SearchQuery {
  from: string;
  to: string;
  /** YYYY-MM-DD */
  date: string;
}

export type CabinClass = 'economy' | 'business' | 'first';

/** 一段航班。直飞只有一段，中转有多段。 */
export interface Segment {
  /** 售卖用的航班号（营销航班号），比如 MU5186 */
  flightNo: string;
  airlineCode: string;
  airlineName?: string;
  /** 共享航班时，实际执飞的航班号，比如 3U5124 实际是 MU5100 */
  operatingFlightNo?: string;
  operatingAirlineCode?: string;
  /** 出发、到达机场三字码，比如 PKX、PVG */
  depAirport: string;
  arrAirport: string;
  depAirportName?: string;
  arrAirportName?: string;
  depTerminal?: string;
  arrTerminal?: string;
  /** 当地时间，格式 YYYY-MM-DD HH:mm */
  depTime: string;
  arrTime: string;
  aircraft?: string;
  /** 经停次数（不是中转） */
  stops?: number;
}

/** 一个报价。同一个航班在一个平台上通常有好几个报价。 */
export interface Fare {
  cabin: CabinClass;
  /** 票价，不含机建燃油 */
  basePrice: number;
  /** 机建 + 燃油。undefined 表示平台在列表里没给 */
  tax?: number;
  /** tax 是从哪来的：平台直接给的 / 从别的平台同一航班借来的 / 按同航线估算的 */
  taxSource?: 'platform' | 'matched' | 'estimated';
  /** 购买限制，比如"55岁及以上乘客""至少3人"。空数组表示谁都能买 */
  restrictions: string[];
  /** 强制搭售的附加产品，比如携程的"服务包" */
  bundle?: { name: string; price: number };
  /** 其他说明，比如"专享价""剩 3 张" */
  notes: string[];
  /** 平台给的产品名或舱位描述 */
  label?: string;
}

/** 某个平台上的一个航班（或一组中转航班）及其全部报价 */
export interface FlightOffer {
  platform: PlatformId;
  /** 跨平台对齐用的键，见 flightKey() */
  key: string;
  segments: Segment[];
  fares: Fare[];
}

/** 适配器解析一次接口返回的结果 */
export interface ParseResult {
  offers: FlightOffer[];
  /** 平台告诉我们的登录状态；不知道就是 undefined */
  loggedIn?: boolean;
  /** 平台要求做验证（比如滑块） */
  needsVerification?: boolean;
  /** 平台表示这次搜索的数据已经全部返回 */
  complete?: boolean;
  /** 出错或异常时给人看的说明 */
  message?: string;
}

/** 同一航班跨平台对齐用的键：各段航班号 + 首段起飞时间 */
export function flightKey(segments: Segment[]): string {
  const nos = segments.map((s) => s.flightNo.toUpperCase()).join('+');
  return `${nos}@${segments[0]?.depTime ?? ''}`;
}

/** 一个报价最终要付的钱（含税 + 搭售）。税费未知时返回 undefined */
export function farePayable(fare: Fare): number | undefined {
  if (fare.tax === undefined) return undefined;
  return fare.basePrice + fare.tax + (fare.bundle?.price ?? 0);
}
