// 端到端验证：用一个临时的 Chrome 配置（不碰你自己的 Chrome 数据）加载扩展，真的跑一次比价。
//
// 用法：npm run e2e -- [出发] [到达] [日期]
//   例：npm run e2e -- 北京 上海 2026-12-21
//
// 说明：
// - 会弹出一个 Chrome 窗口，跑完自动关闭。不用无界面模式，是因为携程、Trip.com
//   会直接拦截无界面浏览器（页面只剩一行 whaleguard blockId）。
// - 需要 Chrome 126 以上。Chrome 不在默认位置时，用环境变量 CHROME_PATH 指定。
// - 结果截图保存在 .output/e2e/screenshot.png。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [from = '北京', to = '上海', date = defaultDate()] = process.argv.slice(2);
const extPath = resolve('.output/chrome-mv3');
const outDir = resolve('.output/e2e');

function defaultDate() {
  const d = new Date(Date.now() + 14 * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ];
  return candidates.find((p) => p && existsSync(p));
}

const chromePath = findChrome();
if (!chromePath) {
  console.error('找不到 Chrome，请用环境变量 CHROME_PATH 指定');
  process.exit(1);
}
if (!existsSync(join(extPath, 'manifest.json'))) {
  console.error('还没构建扩展，先运行 npm run build');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'fpc-e2e-'));

// 通过管道和 Chrome 调试协议通信（加载未打包扩展必须用管道模式）
const chrome = spawn(
  chromePath,
  [
    '--remote-debugging-pipe',
    '--enable-unsafe-extension-debugging',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1400,1000',
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
);
const toChrome = chrome.stdio[3];
const fromChrome = chrome.stdio[4];

let nextId = 1;
const waiting = new Map();
let buf = Buffer.alloc(0);
fromChrome.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  let i;
  while ((i = buf.indexOf(0)) !== -1) {
    const msg = JSON.parse(buf.subarray(0, i).toString('utf8'));
    buf = buf.subarray(i + 1);
    const w = msg.id && waiting.get(msg.id);
    if (w) {
      waiting.delete(msg.id);
      msg.error ? w.reject(new Error(JSON.stringify(msg.error))) : w.resolve(msg.result);
    }
  }
});

function send(method, params = {}, sessionId) {
  const id = nextId++;
  toChrome.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
  return new Promise((res, rej) => waiting.set(id, { resolve: res, reject: rej }));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function evaluate(sessionId, expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
}

try {
  const { id: extId } = await send('Extensions.loadUnpacked', { path: extPath });
  const { targetId } = await send('Target.createTarget', { url: `chrome-extension://${extId}/compare.html` });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await sleep(1500);

  // 通过比价页面记住的设置填好搜索条件，再点"开始比价"
  const settings = {
    from,
    to,
    date,
    platforms: ['ctrip', 'ly', 'trip'],
    options: { cabin: 'economy', includeRestricted: false, directOnly: true, hideCodeshare: true },
    sortBy: 'price',
  };
  await evaluate(sessionId, `localStorage.setItem('fpc:settings', ${JSON.stringify(JSON.stringify(settings))}); location.reload(); true`);
  await sleep(1500);
  await evaluate(sessionId, `document.querySelector('button.primary').click(); true`);
  console.log(`开始比价：${from} → ${to} ${date}`);

  const started = Date.now();
  let state;
  while (Date.now() - started < 60_000) {
    await sleep(2000);
    state = await evaluate(
      sessionId,
      `({ button: document.querySelector('button.primary')?.textContent,
          error: document.querySelector('.error')?.textContent,
          chips: [...document.querySelectorAll('.chip')].map(c => c.innerText.replace(/\\n/g, ' ')),
          rows: document.querySelectorAll('tbody tr').length })`,
    );
    if (state.error || state.button === '开始比价') break;
  }

  const summary = await evaluate(sessionId, `document.querySelector('.summary')?.innerText ?? ''`);
  await send('Emulation.setDeviceMetricsOverride', { width: 1300, height: 1400, deviceScaleFactor: 1, mobile: false }, sessionId);
  await sleep(500);
  const shot = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
  writeFileSync(join(outDir, 'screenshot.png'), Buffer.from(shot.data, 'base64'));

  if (state?.error) console.log('页面报错：', state.error);
  for (const c of state?.chips ?? []) console.log('  ' + c);
  console.log(summary);
  console.log(`截图：${join(outDir, 'screenshot.png')}`);

  const ok = state?.chips?.length && state.chips.every((c) => c.includes('完成'));
  if (!ok) process.exitCode = 1;
} catch (e) {
  console.error('端到端测试失败：', e);
  process.exitCode = 1;
} finally {
  await Promise.race([send('Browser.close').catch(() => {}), sleep(3000)]);
  chrome.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}
