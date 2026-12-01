import { adapterForHostname, allMatches } from '@/core/adapters';
import { PAGE_TAG, isPageMessage, type PageMessage } from '@/core/messages';
import type { ParseResult } from '@/core/types';

/**
 * 运行在平台网页的主环境（MAIN world），在页面脚本之前装好，
 * 包一层 fetch 和 XMLHttpRequest，拿到网页自己请求回来的航班数据。
 *
 * - 只看适配器认定的"航班列表"请求，别的请求一概不碰
 * - 只有比价页面打开的标签页才会被激活（由 relay 告知），否则什么都不做
 * - 不改请求、不改返回值，只是在旁边多读一份
 */
export default defineContentScript({
  matches: allMatches,
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    const adapter = adapterForHostname(location.hostname);
    if (!adapter) return;

    /** undefined：还不知道；true：比价任务的标签页；false：普通浏览，什么都不做 */
    let active: boolean | undefined;
    const pending: { url: string; data: unknown; preset?: ParseResult }[] = [];

    const post = (msg: PageMessage) => window.postMessage(msg, location.origin);

    /** preset：已经得出的结果（比如拦截页提示），不用再解析 */
    const deliver = (url: string, data: unknown, preset?: ParseResult) => {
      try {
        const result = preset ?? adapter.parse(data);
        post({ tag: PAGE_TAG, kind: 'parsed', platform: adapter.id, url, result });
      } catch (e) {
        post({
          tag: PAGE_TAG,
          kind: 'parsed',
          platform: adapter.id,
          url,
          result: { offers: [], message: `解析出错：${String(e)}` },
        });
      }
    };

    const captured = (url: string, data: unknown, preset?: ParseResult) => {
      if (active === true) deliver(url, data, preset);
      else if (active === undefined && pending.length < 5) pending.push({ url, data, preset });
    };

    const parseText = (text: string): unknown => {
      try {
        return JSON.parse(text);
      } catch {
        return undefined;
      }
    };

    const absolute = (url: string) => {
      try {
        return new URL(url, location.href).href;
      } catch {
        return url;
      }
    };

    // fetch
    const originalFetch = window.fetch;
    window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
      const promise = originalFetch.apply(this, args);
      try {
        const input = args[0];
        const url = absolute(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
        if (active !== false && adapter.isSearchResponse(url)) {
          promise
            .then((res) => res.clone().text())
            .then((text) => captured(url, parseText(text)))
            .catch(() => {});
        }
      } catch {
        // 我们这边出任何问题都不能影响网页
      }
      return promise;
    } as typeof fetch;

    // XMLHttpRequest
    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]) {
      try {
        const url = absolute(String(args[1]));
        if (active !== false && adapter.isSearchResponse(url)) {
          this.addEventListener('load', () => {
            try {
              if (this.responseType === 'json') captured(url, this.response);
              else if (this.responseType === '' || this.responseType === 'text') captured(url, parseText(this.responseText));
            } catch {
              // 忽略
            }
          });
        }
      } catch {
        // 忽略
      }
      return (originalOpen as (...a: unknown[]) => void).apply(this, args);
    } as typeof XMLHttpRequest.prototype.open;

    // 页面加载完时：读服务端直接写在网页里的初始数据；顺便看看是不是被拦截页
    const onPageReady = () => {
      try {
        const blocked = adapter.detectBlocked?.(document);
        if (blocked) {
          captured(location.href, undefined, { offers: [], needsVerification: true, message: blocked });
          return;
        }
        const initial = adapter.readInitialData?.(window);
        if (initial !== undefined) captured(`${location.href}#initial`, initial);
      } catch {
        // 忽略
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onPageReady, { once: true });
    else onPageReady();

    window.addEventListener('message', (event) => {
      if (event.source !== window || !isPageMessage(event.data) || event.data.kind !== 'activate') return;
      active = event.data.active;
      const queued = pending.splice(0);
      if (active) for (const p of queued) deliver(p.url, p.data, p.preset);
    });

    post({ tag: PAGE_TAG, kind: 'ready' });
  },
});
