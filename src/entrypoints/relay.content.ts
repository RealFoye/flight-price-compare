import { allMatches } from '@/core/adapters';
import { PAGE_TAG, isPageMessage, type HelloResponse, type PageMessage, type RuntimeMessage } from '@/core/messages';

/**
 * 运行在扩展的隔离环境（ISOLATED world），负责两件事：
 * 1. 问比价页面"这个标签页是不是你开的"，把答案告诉 interceptor
 * 2. 把 interceptor 解析好的航班数据转给比价页面
 */
export default defineContentScript({
  matches: allMatches,
  runAt: 'document_start',
  async main() {
    let active: boolean | undefined;

    const tellInterceptor = () => {
      if (active === undefined) return;
      const msg: PageMessage = { tag: PAGE_TAG, kind: 'activate', active };
      window.postMessage(msg, location.origin);
    };

    window.addEventListener('message', (event) => {
      if (event.source !== window || !isPageMessage(event.data)) return;
      const data = event.data;
      if (data.kind === 'ready') {
        tellInterceptor();
      } else if (data.kind === 'parsed' && active) {
        const msg: RuntimeMessage = { type: 'fpc:result', platform: data.platform, url: data.url, result: data.result };
        browser.runtime.sendMessage(msg).catch(() => {});
      }
    });

    try {
      const hello: RuntimeMessage = { type: 'fpc:hello' };
      const res = (await browser.runtime.sendMessage(hello)) as HelloResponse | undefined;
      active = res?.active === true;
    } catch {
      // 没有比价页面在等（比如你只是正常打开了携程）
      active = false;
    }
    tellInterceptor();
  },
});
