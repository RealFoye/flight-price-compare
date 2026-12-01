import { getAdapter } from '@/core/adapters';
import type { HelloResponse, RuntimeMessage } from '@/core/messages';
import type { FlightOffer, PlatformId, SearchQuery } from '@/core/types';

/** 单个平台最多等多久 */
const TIMEOUT_MS = 40_000;
/** 平台说数据齐了以后，再等一会儿看有没有补充数据，然后关掉标签页 */
const SETTLE_MS = 1_500;

export type RunStatus = 'loading' | 'done' | 'timeout' | 'verify' | 'closed' | 'error';

export interface PlatformRun {
  platform: PlatformId;
  tabId?: number;
  status: RunStatus;
  offers: Map<string, FlightOffer>;
  loggedIn?: boolean;
  message?: string;
}

/**
 * 一次比价：给每个平台开一个后台标签页，打开搜索结果页，
 * 等页面里的拦截脚本把航班数据送回来，收齐后关掉标签页。
 *
 * 调度放在比价页面里而不是后台 service worker，因为比价页面一直开着，
 * 不会被浏览器中途休眠。
 */
export class CompareSession {
  readonly runs = new Map<PlatformId, PlatformRun>();
  private readonly tabToPlatform = new Map<number, PlatformId>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;

  constructor(
    readonly query: SearchQuery,
    platforms: PlatformId[],
    private readonly onChange: () => void,
  ) {
    for (const p of platforms) this.runs.set(p, { platform: p, status: 'loading', offers: new Map() });
    browser.runtime.onMessage.addListener(this.handleMessage);
    browser.tabs.onRemoved.addListener(this.handleTabRemoved);
  }

  async start() {
    for (const run of this.runs.values()) {
      try {
        // 先开空白页拿到标签页 id，再跳转。这样页面里的脚本来问的时候，我们一定已经认得这个标签页
        const tab = await browser.tabs.create({ url: 'about:blank', active: false });
        if (tab.id === undefined) throw new Error('没拿到标签页');
        run.tabId = tab.id;
        this.tabToPlatform.set(tab.id, run.platform);
        await browser.tabs.update(tab.id, { url: getAdapter(run.platform).buildSearchUrl(this.query) });
      } catch (e) {
        run.status = 'error';
        run.message = `打开标签页失败：${String(e)}`;
      }
      this.later(TIMEOUT_MS, () => {
        if (run.status === 'loading') {
          run.status = 'timeout';
          run.message = run.offers.size
            ? '数据可能没收全'
            : '没等到航班数据，可能是网页要求验证或者需要登录，点"查看"去那个标签页看看';
          this.onChange();
        }
      });
    }
    this.onChange();
  }

  get offers(): FlightOffer[] {
    return [...this.runs.values()].flatMap((r) => [...r.offers.values()]);
  }

  get finished(): boolean {
    return [...this.runs.values()].every((r) => r.status !== 'loading');
  }

  /** 切到某个平台的标签页，比如去完成验证 */
  async focus(platform: PlatformId) {
    const tabId = this.runs.get(platform)?.tabId;
    if (tabId === undefined) return;
    const tab = await browser.tabs.update(tabId, { active: true });
    if (tab?.windowId !== undefined) await browser.windows.update(tab.windowId, { focused: true });
  }

  /** 结束：关掉还开着的标签页，停止监听 */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    browser.runtime.onMessage.removeListener(this.handleMessage);
    browser.tabs.onRemoved.removeListener(this.handleTabRemoved);
    for (const t of this.timers) clearTimeout(t);
    for (const tabId of this.tabToPlatform.keys()) browser.tabs.remove(tabId).catch(() => {});
    this.tabToPlatform.clear();
  }

  private later(ms: number, fn: () => void) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(t);
  }

  private closeTab(run: PlatformRun) {
    if (run.tabId === undefined) return;
    this.tabToPlatform.delete(run.tabId);
    browser.tabs.remove(run.tabId).catch(() => {});
    run.tabId = undefined;
  }

  private handleMessage = (
    message: unknown,
    sender: { tab?: { id?: number } },
    sendResponse: (response: HelloResponse) => void,
  ): undefined => {
    const msg = message as RuntimeMessage;
    const tabId = sender.tab?.id;
    const platform = tabId === undefined ? undefined : this.tabToPlatform.get(tabId);
    // 不是我们开的标签页：不回答，让别的比价页面（如果有）回答
    if (!platform || this.disposed) return;

    if (msg?.type === 'fpc:hello') {
      sendResponse({ active: true });
      return;
    }
    if (msg?.type !== 'fpc:result' || msg.platform !== platform) return;

    const run = this.runs.get(platform)!;
    const { result } = msg;
    if (result.loggedIn !== undefined) run.loggedIn = result.loggedIn;
    // 只收这次查询那一天出发的航班，防止页面上别的搜索混进来
    for (const o of result.offers) {
      if (o.segments[0]?.depTime.startsWith(this.query.date)) run.offers.set(o.key, o);
    }

    if (result.needsVerification && run.offers.size === 0) {
      run.status = 'verify';
      run.message = result.message ?? '网页要求验证，点"查看"去完成验证，完成后会自动继续';
    } else if (result.complete && run.status !== 'done') {
      run.status = 'done';
      run.message = result.message;
      this.later(SETTLE_MS, () => {
        this.closeTab(run);
        this.onChange();
      });
    } else if (result.message && run.offers.size === 0) {
      run.message = result.message;
    }
    this.onChange();
    return;
  };

  private handleTabRemoved = (tabId: number) => {
    const platform = this.tabToPlatform.get(tabId);
    if (!platform) return;
    this.tabToPlatform.delete(tabId);
    const run = this.runs.get(platform)!;
    run.tabId = undefined;
    if (run.status === 'loading' || run.status === 'verify' || run.status === 'timeout') {
      run.status = 'closed';
      run.message = '标签页被关掉了';
    }
    this.onChange();
  };
}
