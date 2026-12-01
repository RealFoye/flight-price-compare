import type { CabinClass } from '../types';

/* 平台接口的数据结构不受我们控制，这里的小工具都按"字段可能缺失、类型可能不对"来写。 */

export type Json = Record<string, unknown>;

export function obj(v: unknown): Json | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined;
}

export function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function str(v: unknown): string | undefined {
  if (typeof v === 'string') return v.trim() || undefined;
  if (typeof v === 'number') return String(v);
  return undefined;
}

export function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

/** "2026-12-21 07:30:00" / "2026-12-21 07:30" / "2026-12-21T07:30" → "2026-12-21 07:30" */
export function normTime(v: unknown): string | undefined {
  const s = str(v);
  const m = s?.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
  return m ? `${m[1]} ${m[2]}` : undefined;
}

/** 舱位代码（Y / C / F，或带前缀的 @Y-Y）转成舱等 */
export function cabinFromCode(code: unknown): CabinClass {
  const c = str(code)?.replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase();
  if (c === 'F') return 'first';
  if (c === 'C' || c === 'J') return 'business';
  return 'economy';
}

/**
 * 携程集团（携程、Trip.com）的安全系统拦截页，页面上只有一行 "whaleguard blockId: ..."。
 * 无界面浏览器、请求太频繁时容易遇到。
 */
export function detectWhaleguard(doc: Document, name: string): string | undefined {
  const text = doc.body?.innerText ?? '';
  if (/whaleguard\s+blockId/i.test(text)) {
    return `页面被${name}的安全系统拦下了。点"查看"去那个标签页刷新一下；如果一直这样，过一会儿再试`;
  }
  return undefined;
}

/** 按中文描述判断舱等，比如"折扣公务舱" */
export function cabinFromLabel(label: unknown): CabinClass | undefined {
  const s = str(label);
  if (!s) return undefined;
  if (s.includes('头等')) return 'first';
  if (s.includes('公务') || s.includes('商务')) return 'business';
  if (s.includes('经济') || s.includes('折')) return 'economy';
  return undefined;
}
