import type { PlatformId } from '../types';
import { ctrip } from './ctrip';
import { ly } from './ly';
import { trip } from './trip';
import type { PlatformAdapter } from './types';

export type { PlatformAdapter } from './types';

/**
 * 已接入的平台。接入新平台：写一个适配器文件，然后加到这个数组里。
 *
 * 暂时没接的平台（原因见 docs/平台摸底.md）：
 * - 去哪儿：电脑版已下线，手机网页版未登录时查不到航班，待复测
 * - 智行、美团：网页上不能订机票
 */
export const adapters: PlatformAdapter[] = [ctrip, ly, trip];

export function getAdapter(id: PlatformId): PlatformAdapter {
  const a = adapters.find((x) => x.id === id);
  if (!a) throw new Error(`未知平台：${id}`);
  return a;
}

/** 根据当前页面域名找到对应平台 */
export function adapterForHostname(hostname: string): PlatformAdapter | undefined {
  return adapters.find((a) => a.hostnames.some((h) => hostname === h || hostname.endsWith(`.${h}`)));
}

/** 所有平台的拦截脚本注入网址，给 manifest 用 */
export const allMatches: string[] = adapters.flatMap((a) => a.matches);
