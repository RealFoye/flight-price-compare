import { farePayable, type CabinClass, type Fare, type FlightOffer, type PlatformId, type Segment } from './types';

export interface CompareOptions {
  cabin: CabinClass;
  /** 是否把有购买限制的报价（学生、老人、多人同行等）也算进最低价 */
  includeRestricted: boolean;
  /** 只看直飞（不含中转；经停算直飞） */
  directOnly: boolean;
  /** 隐藏共享航班 */
  hideCodeshare: boolean;
}

export const defaultCompareOptions: CompareOptions = {
  cabin: 'economy',
  includeRestricted: false,
  directOnly: true,
  hideCodeshare: true,
};

/** 某个平台上，某个航班选出来参与比价的报价 */
export interface Cell {
  platform: PlatformId;
  fare: Fare;
  /** 要付的钱（含税 + 搭售）；税费未知时为 undefined */
  payable?: number;
}

export interface CompareRow {
  key: string;
  segments: Segment[];
  cells: Partial<Record<PlatformId, Cell>>;
  bestPrice?: number;
  bestPlatforms: PlatformId[];
  /** 最贵和最便宜平台的差价 */
  spread?: number;
}

/** 同一架飞机的键：共享航班用实际承运的航班号，这样能从实际承运航班那里借税费 */
function physicalKey(segments: Segment[]): string {
  const nos = segments.map((s) => (s.operatingFlightNo ?? s.flightNo).toUpperCase()).join('+');
  return `${nos}@${segments[0]?.depTime ?? ''}`;
}

function median(xs: number[]): number | undefined {
  if (xs.length === 0) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * 补税费。携程的列表价不含机建燃油，又不给税费字段，所以：
 * 1. 先找别的平台上同一架飞机给出的税费（国内航线机建燃油各平台都一样）
 * 2. 找不到，就用同一次搜索里直飞航班税费的中位数估算，并标记为"估算"
 */
export function fillTaxes(offers: FlightOffer[]): FlightOffer[] {
  const taxByFlight = new Map<string, number>();
  const directTaxes: number[] = [];
  for (const o of offers) {
    for (const f of o.fares) {
      if (f.tax === undefined || f.taxSource !== 'platform') continue;
      const pk = physicalKey(o.segments);
      if (!taxByFlight.has(pk)) taxByFlight.set(pk, f.tax);
      if (o.segments.length === 1) directTaxes.push(f.tax);
    }
  }
  const estimate = median(directTaxes);

  return offers.map((o) => {
    if (o.fares.every((f) => f.tax !== undefined)) return o;
    const matched = taxByFlight.get(physicalKey(o.segments));
    return {
      ...o,
      fares: o.fares.map((f): Fare => {
        if (f.tax !== undefined) return f;
        if (matched !== undefined) return { ...f, tax: matched, taxSource: 'matched' };
        if (o.segments.length === 1 && estimate !== undefined) return { ...f, tax: estimate, taxSource: 'estimated' };
        return f;
      }),
    };
  });
}

/** 从一个航班的所有报价里，挑出参与比价的那一个：指定舱等里最便宜的 */
export function pickFare(offer: FlightOffer, opts: CompareOptions): Fare | undefined {
  let best: Fare | undefined;
  let bestPrice = Infinity;
  for (const f of offer.fares) {
    if (f.cabin !== opts.cabin) continue;
    if (!opts.includeRestricted && f.restrictions.length > 0) continue;
    // 同一航班的税费相同，税费未知时比较票价 + 搭售也一样
    const price = farePayable(f) ?? f.basePrice + (f.bundle?.price ?? 0);
    if (price < bestPrice) {
      best = f;
      bestPrice = price;
    }
  }
  return best;
}

const CJK = /[一-鿿]/;

/** 合并多个平台对同一航班的描述：优先用中文名称，航站楼取第一个非空的 */
function mergeSegments(list: Segment[][]): Segment[] {
  const base = list[0] ?? [];
  return base.map((seg, i) => {
    const all = list.map((segs) => segs[i]).filter((s): s is Segment => !!s);
    const prefer = (pick: (s: Segment) => string | undefined) =>
      all.map(pick).find((v) => v && CJK.test(v)) ?? all.map(pick).find((v) => !!v);
    return {
      ...seg,
      airlineName: prefer((s) => s.airlineName),
      depAirportName: prefer((s) => s.depAirportName),
      arrAirportName: prefer((s) => s.arrAirportName),
      depTerminal: prefer((s) => s.depTerminal),
      arrTerminal: prefer((s) => s.arrTerminal),
      aircraft: prefer((s) => s.aircraft),
      operatingFlightNo: prefer((s) => s.operatingFlightNo),
      operatingAirlineCode: prefer((s) => s.operatingAirlineCode),
    };
  });
}

/** 把各平台的航班按同一航班对齐成一行一行，算出每行最便宜的平台 */
export function buildRows(offers: FlightOffer[], opts: CompareOptions): CompareRow[] {
  const filled = fillTaxes(offers);
  const groups = new Map<string, { segments: Segment[][]; cells: Partial<Record<PlatformId, Cell>> }>();

  for (const o of filled) {
    if (opts.directOnly && o.segments.length > 1) continue;
    if (opts.hideCodeshare && o.segments.some((s) => s.operatingFlightNo)) continue;
    const fare = pickFare(o, opts);
    if (!fare) continue;

    let g = groups.get(o.key);
    if (!g) {
      g = { segments: [], cells: {} };
      groups.set(o.key, g);
    }
    g.segments.push(o.segments);
    const cell: Cell = { platform: o.platform, fare, payable: farePayable(fare) };
    const prev = g.cells[o.platform];
    // 同一平台对同一航班返回了多次，留便宜的
    if (!prev || (cell.payable ?? Infinity) < (prev.payable ?? Infinity)) g.cells[o.platform] = cell;
  }

  const rows: CompareRow[] = [];
  for (const [key, g] of groups) {
    const prices = Object.values(g.cells)
      .map((c) => c?.payable)
      .filter((p): p is number => p !== undefined);
    const bestPrice = prices.length ? Math.min(...prices) : undefined;
    const worst = prices.length ? Math.max(...prices) : undefined;
    rows.push({
      key,
      segments: mergeSegments(g.segments),
      cells: g.cells,
      bestPrice,
      bestPlatforms: Object.values(g.cells)
        .filter((c): c is Cell => !!c && c.payable !== undefined && c.payable === bestPrice)
        .map((c) => c.platform),
      spread: prices.length >= 2 && bestPrice !== undefined && worst !== undefined ? worst - bestPrice : undefined,
    });
  }
  return rows;
}

export type SortBy = 'price' | 'depTime';

export function sortRows(rows: CompareRow[], by: SortBy): CompareRow[] {
  const dep = (r: CompareRow) => r.segments[0]?.depTime ?? '';
  return [...rows].sort((a, b) => {
    if (by === 'price') {
      const pa = a.bestPrice ?? Infinity;
      const pb = b.bestPrice ?? Infinity;
      if (pa !== pb) return pa - pb;
    }
    return dep(a).localeCompare(dep(b));
  });
}
