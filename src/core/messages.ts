import type { ParseResult, PlatformId } from './types';

/*
 * 消息流向：
 *
 *   平台网页 ──fetch/XHR──▶ interceptor（页面主环境 MAIN world）
 *        │  window.postMessage（PageMessage）
 *        ▼
 *   relay（扩展的隔离环境 ISOLATED world）
 *        │  runtime.sendMessage（RuntimeMessage）
 *        ▼
 *   比价页面（compare.html）
 *
 * 只有比价页面自己打开的标签页才会被激活；你平时正常浏览这些网站时，
 * interceptor 什么都不读、什么都不发。
 */

export const PAGE_TAG = '__flight_price_compare__';

export type PageMessage =
  | { tag: typeof PAGE_TAG; kind: 'ready' }
  | { tag: typeof PAGE_TAG; kind: 'activate'; active: boolean }
  | { tag: typeof PAGE_TAG; kind: 'parsed'; platform: PlatformId; url: string; result: ParseResult };

export function isPageMessage(data: unknown): data is PageMessage {
  return !!data && typeof data === 'object' && (data as { tag?: unknown }).tag === PAGE_TAG;
}

export type RuntimeMessage =
  /** relay 问：我所在的标签页是不是比价任务开的？ */
  | { type: 'fpc:hello' }
  /** relay 转发解析好的航班数据 */
  | { type: 'fpc:result'; platform: PlatformId; url: string; result: ParseResult };

export interface HelloResponse {
  active: boolean;
}
