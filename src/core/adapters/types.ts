import type { ParseResult, PlatformId, SearchQuery } from '../types';

/**
 * 平台适配器。接入一个新平台，就是新写一个实现这个接口的文件，
 * 再在 ./index.ts 里登记一下。
 */
export interface PlatformAdapter {
  id: PlatformId;
  /** 显示名，比如"携程" */
  name: string;
  /** 官网首页，用户在这里登录 */
  homeUrl: string;
  /** 页面拦截脚本要注入的网址（manifest 的 matches 格式） */
  matches: string[];
  /** 属于这个平台的域名；子域名也算 */
  hostnames: string[];
  /** 拼出这个平台的搜索结果页网址 */
  buildSearchUrl(query: SearchQuery): string;
  /** 这个请求是不是返回航班列表的那个 */
  isSearchResponse(url: string): boolean;
  /** 把接口返回的 JSON 转成统一格式。数据结构对不上时返回空结果，不要抛错 */
  parse(data: unknown): ParseResult;
  /**
   * 可选：有的平台把第一批航班直接写在网页里（服务端渲染），不走接口。
   * 页面加载完（DOMContentLoaded）时会调用它，返回值同样交给 parse()。
   */
  readInitialData?(win: Window): unknown;
  /** 可选：判断页面是不是被平台的安全系统拦下了，是的话返回给用户看的说明 */
  detectBlocked?(doc: Document): string | undefined;
}
