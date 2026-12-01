import { useEffect, useMemo, useRef, useState } from 'react';
import { adapters, getAdapter } from '@/core/adapters';
import { cities, cityName, resolveCity } from '@/core/cities';
import { buildRows, defaultCompareOptions, sortRows, type Cell, type CompareOptions, type CompareRow, type SortBy } from '@/core/compare';
import type { PlatformId, SearchQuery, Segment } from '@/core/types';
import { CompareSession, type PlatformRun } from './session';

/* ---------- 本地记住的设置（只是方便，读写失败也不影响使用） ---------- */

interface Saved {
  from: string;
  to: string;
  date: string;
  platforms: PlatformId[];
  options: CompareOptions;
  sortBy: SortBy;
}

function loadSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem('fpc:settings') ?? '{}') as Partial<Saved>;
  } catch {
    return {};
  }
}

function save(s: Saved) {
  try {
    localStorage.setItem('fpc:settings', JSON.stringify(s));
  } catch {
    // 忽略
  }
}

function dateStr(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const today = () => dateStr(new Date());
const tomorrow = () => dateStr(new Date(Date.now() + 86_400_000));

/* ---------- 页面 ---------- */

export function App() {
  const saved = useMemo(loadSaved, []);
  const [from, setFrom] = useState(saved.from ?? '北京');
  const [to, setTo] = useState(saved.to ?? '上海');
  const [date, setDate] = useState(saved.date && saved.date >= today() ? saved.date : tomorrow());
  const [platforms, setPlatforms] = useState<PlatformId[]>(
    saved.platforms?.filter((p) => adapters.some((a) => a.id === p)) ?? adapters.map((a) => a.id),
  );
  const [options, setOptions] = useState<CompareOptions>({ ...defaultCompareOptions, ...saved.options });
  const [sortBy, setSortBy] = useState<SortBy>(saved.sortBy ?? 'price');
  const [error, setError] = useState<string>();

  const sessionRef = useRef<CompareSession | null>(null);
  const [, setTick] = useState(0);
  const session = sessionRef.current;

  useEffect(() => save({ from, to, date, platforms, options, sortBy }), [from, to, date, platforms, options, sortBy]);

  // 关掉比价页面时，顺手关掉还没查完的标签页
  useEffect(() => {
    const onUnload = () => sessionRef.current?.dispose();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      sessionRef.current?.dispose();
    };
  }, []);

  const start = () => {
    const fromCode = resolveCity(from);
    const toCode = resolveCity(to);
    if (!fromCode) return setError(`不认识出发城市"${from}"，可以输入城市名或三字码（比如 BJS）`);
    if (!toCode) return setError(`不认识到达城市"${to}"，可以输入城市名或三字码（比如 SHA）`);
    if (fromCode === toCode) return setError('出发和到达不能是同一个城市');
    if (!date || date < today()) return setError('请选今天或以后的日期');
    if (platforms.length === 0) return setError('至少选一个平台');
    setError(undefined);

    sessionRef.current?.dispose();
    const query: SearchQuery = { from: fromCode, to: toCode, date };
    const s = new CompareSession(query, platforms, () => setTick((t) => t + 1));
    sessionRef.current = s;
    setTick((t) => t + 1);
    void s.start();
  };

  // 几百个航班，每次重新算也很快；session 内部有变化时 tick 会变，触发重新渲染
  const rows = session ? sortRows(buildRows(session.offers, options), sortBy) : [];
  const shownPlatforms = session ? [...session.runs.keys()] : platforms;

  return (
    <div className="page">
      <header className="top">
        <h1>机票比价</h1>
        <p className="sub">用你在各平台的登录状态查价，含机建燃油。数据只留在你的浏览器里。</p>
      </header>

      <section className="search card">
        <div className="fields">
          <label className="field">
            <span>出发</span>
            <input list="fpc-cities" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="城市或三字码" />
          </label>
          <button
            className="swap"
            title="交换出发和到达"
            onClick={() => {
              setFrom(to);
              setTo(from);
            }}
          >
            ⇄
          </button>
          <label className="field">
            <span>到达</span>
            <input list="fpc-cities" value={to} onChange={(e) => setTo(e.target.value)} placeholder="城市或三字码" />
          </label>
          <label className="field">
            <span>日期</span>
            <input type="date" value={date} min={today()} onChange={(e) => setDate(e.target.value)} />
          </label>
          <button className="primary" onClick={start} disabled={!!session && !session.finished}>
            {session && !session.finished ? '比价中…' : '开始比价'}
          </button>
        </div>
        <datalist id="fpc-cities">
          {cities.map((c) => (
            <option key={c.code} value={c.name}>
              {c.code}
            </option>
          ))}
        </datalist>

        <div className="platforms">
          {adapters.map((a) => (
            <span key={a.id} className="platform-pick">
              <label>
                <input
                  type="checkbox"
                  checked={platforms.includes(a.id)}
                  onChange={(e) =>
                    setPlatforms((ps) => (e.target.checked ? [...ps, a.id] : ps.filter((p) => p !== a.id)))
                  }
                />
                {a.name}
              </label>
              <a href={a.homeUrl} target="_blank" rel="noreferrer" title={`在 ${a.name} 官网右上角登录，登录后查到的就是你的会员价`}>
                去登录
              </a>
            </span>
          ))}
        </div>
        {error && <p className="error">{error}</p>}
      </section>

      {session && (
        <section className="status">
          {[...session.runs.values()].map((run) => (
            <RunChip key={run.platform} run={run} onFocus={() => void session.focus(run.platform)} />
          ))}
        </section>
      )}

      {session && (
        <section className="results card">
          <div className="toolbar">
            <span className="route">
              {cityName(session.query.from)} → {cityName(session.query.to)} · {session.query.date}
            </span>
            <span className="spacer" />
            <Toggle label="只看直飞" checked={options.directOnly} onChange={(v) => setOptions({ ...options, directOnly: v })} />
            <Toggle label="隐藏共享航班" checked={options.hideCodeshare} onChange={(v) => setOptions({ ...options, hideCodeshare: v })} />
            <Toggle
              label="包含有限制的低价"
              title="学生、老人、多人同行等才能买的特价"
              checked={options.includeRestricted}
              onChange={(v) => setOptions({ ...options, includeRestricted: v })}
            />
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)}>
              <option value="price">按最低价</option>
              <option value="depTime">按起飞时间</option>
            </select>
          </div>

          <Summary rows={rows} platforms={shownPlatforms} />

          {rows.length === 0 ? (
            <p className="empty">{session.finished ? '没有查到符合条件的航班。' : '正在等各平台返回数据…'}</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>航班</th>
                    <th>起降</th>
                    {shownPlatforms.map((p) => (
                      <th key={p} className="price-col">
                        {getAdapter(p).name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <Row key={row.key} row={row} platforms={shownPlatforms} query={session.query} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <footer className="foot">
        <p>
          价格是各平台搜索结果页上的价格（成人、经济舱），最终以下单页为准。携程列表价不含税，税费取自其他平台同一航班，取不到时按同航线估算，会单独标出。
        </p>
        <p>本工具不收集任何数据，不设服务器，不自动下单。仅供个人学习研究，与各平台无关联。</p>
      </footer>
    </div>
  );
}

/* ---------- 小组件 ---------- */

const statusText: Record<PlatformRun['status'], string> = {
  loading: '查询中…',
  done: '完成',
  timeout: '超时',
  verify: '需要验证',
  closed: '已关闭',
  error: '出错',
};

function RunChip({ run, onFocus }: { run: PlatformRun; onFocus: () => void }) {
  const name = getAdapter(run.platform).name;
  const login = run.loggedIn === true ? '已登录' : run.loggedIn === false ? '未登录' : undefined;
  const canFocus = run.tabId !== undefined && (run.status === 'timeout' || run.status === 'verify' || run.status === 'loading');
  return (
    <div className={`chip chip-${run.status}`} title={run.message}>
      <strong>{name}</strong>
      <span>{statusText[run.status]}</span>
      {run.offers.size > 0 && <span>{run.offers.size} 个航班</span>}
      {login && <span className={run.loggedIn ? 'ok' : 'muted'}>{login}</span>}
      {canFocus && (
        <button className="link" onClick={onFocus}>
          查看
        </button>
      )}
      {run.message && run.status !== 'done' && <span className="chip-msg">{run.message}</span>}
    </div>
  );
}

function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void; title?: string }) {
  return (
    <label className="toggle" title={props.title}>
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      {props.label}
    </label>
  );
}

const yuan = (n: number) => `¥${Math.round(n)}`;
const hhmm = (t: string) => t.slice(11, 16);

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000);
}

function Summary({ rows, platforms }: { rows: CompareRow[]; platforms: PlatformId[] }) {
  if (rows.length === 0) return null;
  const cheapest = rows.reduce<CompareRow | undefined>(
    (best, r) => (r.bestPrice !== undefined && (best?.bestPrice === undefined || r.bestPrice < best.bestPrice) ? r : best),
    undefined,
  );
  const wins = new Map<PlatformId, number>();
  for (const r of rows) for (const p of r.bestPlatforms) wins.set(p, (wins.get(p) ?? 0) + 1);
  return (
    <p className="summary">
      共 {rows.length} 个航班。
      {cheapest?.bestPrice !== undefined && (
        <>
          {' '}
          全场最低 <strong>{yuan(cheapest.bestPrice)}</strong>（{cheapest.segments.map((s) => s.flightNo).join('+')}{' '}
          {hhmm(cheapest.segments[0]!.depTime)}，{cheapest.bestPlatforms.map((p) => getAdapter(p).name).join('、')}）。
        </>
      )}{' '}
      各平台拿到最低价的航班数：
      {platforms.map((p) => `${getAdapter(p).name} ${wins.get(p) ?? 0}`).join('，')}。
    </p>
  );
}

function FlightCell({ segments }: { segments: Segment[] }) {
  return (
    <div className="flight">
      {segments.map((s, i) => (
        <div key={i}>
          <strong>{s.flightNo}</strong> <span className="muted">{s.airlineName ?? s.airlineCode}</span>
          {s.operatingFlightNo && <span className="tag">共享 · 实际 {s.operatingFlightNo}</span>}
          {!!s.stops && <span className="tag">经停</span>}
          {s.aircraft && <div className="muted small">{s.aircraft}</div>}
        </div>
      ))}
      {segments.length > 1 && <span className="tag">中转 {segments.length - 1} 次</span>}
    </div>
  );
}

function TimeCell({ segments }: { segments: Segment[] }) {
  const first = segments[0]!;
  const last = segments[segments.length - 1]!;
  const days = dayDiff(first.depTime, last.arrTime);
  const airport = (code: string, name?: string, terminal?: string) =>
    `${name?.replace(/国际机场|机场/, '') ?? code}${terminal ? ` ${terminal}` : ''}`;
  return (
    <div className="times">
      <div>
        <strong>{hhmm(first.depTime)}</strong> → <strong>{hhmm(last.arrTime)}</strong>
        {days > 0 && <sup>+{days}</sup>}
      </div>
      <div className="muted small">
        {airport(first.depAirport, first.depAirportName, first.depTerminal)} → {airport(last.arrAirport, last.arrAirportName, last.arrTerminal)}
      </div>
    </div>
  );
}

const taxHint: Record<string, string> = {
  matched: '税费取自其他平台同一航班',
  estimated: '税费按同航线估算',
};

function PriceCell({ cell, best, url }: { cell?: Cell; best: boolean; url: string }) {
  if (!cell) return <td className="price-col none">—</td>;
  const { fare, payable } = cell;
  return (
    <td className={`price-col ${best ? 'best' : ''}`}>
      <a href={url} target="_blank" rel="noreferrer" title="打开这个平台的搜索结果页去下单">
        <div className="price">{payable !== undefined ? yuan(payable) : `${yuan(fare.basePrice)} + 税`}</div>
      </a>
      <div className="muted small">
        票价 {yuan(fare.basePrice)}
        {fare.tax !== undefined && (
          <>
            {' '}+ 税 {yuan(fare.tax)}
            {fare.taxSource && taxHint[fare.taxSource] && (
              <span className="mark" title={taxHint[fare.taxSource]}>
                {fare.taxSource === 'estimated' ? '估' : '借'}
              </span>
            )}
          </>
        )}
      </div>
      {fare.bundle && <span className="tag warn">含{fare.bundle.name} {yuan(fare.bundle.price)}</span>}
      {fare.restrictions.map((r) => (
        <span key={r} className="tag warn">
          {r}
        </span>
      ))}
      {fare.notes.map((n) => (
        <span key={n} className="tag">
          {n}
        </span>
      ))}
    </td>
  );
}

function Row({ row, platforms, query }: { row: CompareRow; platforms: PlatformId[]; query: SearchQuery }) {
  return (
    <tr>
      <td>
        <FlightCell segments={row.segments} />
      </td>
      <td>
        <TimeCell segments={row.segments} />
      </td>
      {platforms.map((p) => (
        <PriceCell
          key={p}
          cell={row.cells[p]}
          best={row.bestPlatforms.includes(p) && Object.keys(row.cells).length > 1}
          url={getAdapter(p).buildSearchUrl(query)}
        />
      ))}
    </tr>
  );
}
