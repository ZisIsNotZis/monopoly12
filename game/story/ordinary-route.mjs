// 普通局那条整局路线的回执 —— 只靠 Chrome，不靠 Playwright。
//
//   node game/story/ordinary-route.mjs [outDir]
//
// 为什么要有这支：`game/story/blind-replay/final/combined.mjs` 是签收时的原稿，它 import 了
// `playwright`。干净检出里没有这个包，于是「普通局这条路一个决定都没变」这句话在 2026-11-30
// 之后就无法重跑 —— 而这一轮恰好动了结算那一句（`试试少买一块，把钱留在手里。` 已删）。
// 回执里带着那句话，所以旧回执必须重新生成一次，而重新生成它的工具必须在库里、能跑。
//
// 纪律（与 `road-response-replay.mjs` 同一套）：
//   · 只用真鼠标事件（`Input.dispatchMouseEvent` 在元素中心按下/抬起），每次点击前用
//     `elementFromPoint` 确认那一点确实是这个控件 —— 量的是「玩家点得到」，不是「脚本调得动」；
//   · 离线：http/https/ws/wss 在 CDP 层直接拦掉，最后要求一个外部请求都没有；
//   · 跑前跑后对 `game/dist/monopoly12.html` 取 sha，必须相同（这条路不许改产物）；
//   · 结果写 `combined.json` + `artifact.sha256`（+ 终局截图），字段与签收原稿一致：
//     `taps`（按下去的每个控件原文）、`receipts`（终局那几行）、`reopenedSameOpening`。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { findChrome } from './chrome-path.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const DIST = path.join(ROOT, 'game', 'dist', 'monopoly12.html');
const OUT = process.argv[2] ? path.resolve(process.argv[2]) : null;
const CHROME = process.env.CHROME_BIN || findChrome();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function connect(url, external) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  /** 页面自己报的未捕获异常也收在这里，最后要求为空。 */
  const errors = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Network.requestWillBeSent' && /^(https?|wss?):/.test(m.params.request.url))
      external.push(m.params.request.url);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params?.exceptionDetails?.exception?.description
        || m.params?.exceptionDetails?.text || 'unknown');
    }
  });
  const ready = new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const send = (method, params = {}) => new Promise((res) => {
    const my = ++id; pending.set(my, res); ws.send(JSON.stringify({ id: my, method, params }));
  });
  return { ready, send, errors, close: () => ws.close() };
}

const evaluate = async (c, expression) => {
  const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
  return r.result?.result?.value;
};

/* 真按一下：找到控件、量中心、确认那一点命中的就是它（没被底栏/头块盖住），再按下 + 抬起。
 * 拿不到位置或点不着就抛 —— 那说明「玩家点不到」，不能算通过。 */
const byText = (re) => `[...document.querySelectorAll('#actions button')]
  .find(b => ${re}.test(b.textContent.trim()))`;
const byId = (id) => `document.getElementById(${JSON.stringify(id)})`;
const candidate = (dir) => `document.querySelector('#board .candidate[data-dir="${dir}"]')`;

/* 等一个控件真出现。为什么要它：对手回合是 420 ms 的定时器，按完「不买」/「快进」后
 * 下一帧底栏是空的（写「对手在想…」）。固定 sleep 在慢机上会抓到空底栏，
 * 于是「找不到控件」被报成缺陷 —— 那是量具在急，不是产品坏了。 */
async function waitFor(c, selector, label, { timeout = 15000 } = {}) {
  const t0 = Date.now();
  for (;;) {
    const ok = await evaluate(c, `(() => { const el = ${selector}; return !!el && el.offsetParent !== null; })()`);
    if (ok) return;
    if (Date.now() - t0 > timeout) throw new Error(`等不到控件：${label}（${timeout} ms）`);
    await sleep(120);
  }
}

async function tap(c, taps, selector, label, { record = true } = {}) {
  await waitFor(c, selector, label);
  const box = await evaluate(c, `(() => {
    const el = ${selector};
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (r.width <= 0 || r.height <= 0) return { text: el.textContent.trim(), x, y, hit: false, why: 'zero-size' };
    const at = document.elementFromPoint(x, y);
    return { text: (el.innerText ?? el.textContent).trim(), x, y,
             hit: !!at && (el === at || el.contains(at) || at.contains(el)),
             why: at ? (at.id || at.className || at.tagName) : 'nothing' };
  })()`);
  if (!box) throw new Error(`找不到控件：${label}`);
  if (!box.hit) throw new Error(`${label} 点不到（中心命中的是 ${box.why}）：${JSON.stringify(box)}`);
  if (record) taps.push(box.text);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await c.send('Input.dispatchMouseEvent', {
      type, x: Math.round(box.x), y: Math.round(box.y), button: 'left', clickCount: 1,
    });
  }
  await sleep(260);
}

async function main() {
  const artifact = fs.readFileSync(DIST);
  const before = createHash('sha256').update(artifact).digest('hex');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'm12-ordinary-'));
  const port = 9500 + Math.floor(Math.random() * 400);
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--hide-scrollbars',
    'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 100 && !target; i++) {
    try {
      const j = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = j.find((t) => t.type === 'page');
    } catch { /* 还没起来 */ }
    if (!target) await sleep(150);
  }
  if (!target) throw new Error('Chrome did not come up');

  const external = [];
  const c = connect(target.webSocketDebuggerUrl, external);
  await c.ready;
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Network.enable');
  await c.send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await c.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true });

  const taps = [];
  try {
    /* 空档开局：整局必须从第 1 天开始，不能被上一次跑留下的存档接上。
     * （第一次踩到的坑：不清档时 `launch-normal` 写「继续普通局」，读回的是第 60 天那个检查点。） */
    await c.send('Page.navigate', { url: `file://${DIST}?seed=1` });
    await sleep(800);
    await evaluate(c, `(() => { try { localStorage.clear(); } catch {} return true; })()`);
    await c.send('Page.reload', { ignoreCache: true });
    await sleep(1000);

    // 与签收原稿一致：`taps` 只记底栏与棋盘上的动作，不把「开始普通局」这张卡算进去。
    await tap(c, taps, byId('launch-normal'), '开始普通局', { record: false });
    // 点了卡片之后界面要重绘一帧才有底栏键（同一帧里查 `#actions` 会是空的）。
    await sleep(500);
    await tap(c, taps, byText('/^掷骰$/'), '掷骰');
    await tap(c, taps, byText('/^不买/'), '不买');
    await tap(c, taps, byText('/^掷骰$/'), '掷骰');
    await tap(c, taps, byText('/^结束并掷骰/'), '结束并掷骰');
    await tap(c, taps, candidate('北'), '棋盘 ↑北');
    await tap(c, taps, byText('/^买 \\(1,2\\)/'), '买 (1,2)');
    await tap(c, taps, byText('/^掷骰$/'), '掷骰');
    await tap(c, taps, candidate('南'), '棋盘 ↓南');
    const investment = await evaluate(c, 'JSON.stringify(window.__monopoly12.g)');
    await tap(c, taps, byText('/^买 \\(0,5\\)/'), '买 (0,5)');
    await tap(c, taps, byText('/^掷骰$/'), '掷骰');
    await tap(c, taps, byText('/^结束并掷骰/'), '结束并掷骰');
    await tap(c, taps, byText('/^快进到第 60 天结算/'), '快进到第 60 天结算');

    // 终局：把玩家看得到的那几行原样收下来（不裁剪、不改写）。
    const settled = await evaluate(c, `(() => {
      const body = document.body.innerText;
      const receipt = body.split('\\n').filter(l => /19,762|19,118|16,356|16,074|同一串骰子/.test(l)).slice(0, 14);
      const restart = [...document.querySelectorAll('#actions button')]
        .find(b => /^重开一局 · 同一串骰子$/.test(b.textContent.trim()));
      return { receipt, hasRestart: !!restart, text: body };
    })()`);
    for (const amount of ['19,762', '19,118', '16,356', '16,074']) {
      if (!settled.text.includes(amount)) throw new Error('终局少了 ' + amount);
    }
    if (!settled.hasRestart) throw new Error('终局没有「重开一局 · 同一串骰子」');
    const receipts = settled.receipt.slice();
    if (OUT) {
      fs.mkdirSync(OUT, { recursive: true });
      const shot = await c.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, 'final-recap.png'), Buffer.from(shot.result.data, 'base64'));
    }

    // 将重选单独记账，保留原有从开局到重开的固定路线回执。
    const retryTaps = [];
    await tap(c, retryTaps, byText('/^回到第 4 天/'), '重选买地');
    if (await evaluate(c, 'JSON.stringify(window.__monopoly12.g)') !== investment)
      throw new Error('重选没有还原第 4 天买地前的完整局面');
    for (const label of ['不买', '掷骰', '结束并掷骰', '快进到第 60 天结算']) {
      await tap(c, retryTaps, byText(`/^${label}/`), label);
    }
    const summary = await evaluate(c, 'document.querySelector(".retry-summary")?.innerText');
    if (!summary?.includes('资产少了 13,834') || !summary.includes('最终归了对手'))
      throw new Error('重选后的结算对比不符：' + summary);
    if (OUT) fs.writeFileSync(path.join(OUT, 'retry.json'), JSON.stringify({ retryTaps, summary }, null, 2) + '\n');

    await tap(c, taps, byText('/^重开一局 · 同一串骰子$/'), '重开一局 · 同一串骰子');
    await sleep(900);
    await tap(c, taps, byId('launch-normal'), '重开后的开始普通局', { record: false });
    await sleep(500);
    await tap(c, taps, byText('/^掷骰$/'), '重开后掷骰');
    const reopened = await evaluate(c, `(() => {
      const hint = document.getElementById('hint').textContent;
      const has = [...document.querySelectorAll('#actions button')].some(b => b.textContent.trim() === '不买');
      return { hint, hasNotBuy: has, day: window.__monopoly12.g.day };
    })()`);
    if (!/9 次/.test(reopened.hint)) throw new Error('重开后第一屏与签收时不同：' + reopened.hint);
    if (!reopened.hasNotBuy) throw new Error('重开后没回到同一首轮（没有「不买」）');
    if (reopened.day !== 1) throw new Error('重开后不是第 1 天：' + reopened.day);

    const after = createHash('sha256').update(fs.readFileSync(DIST)).digest('hex');
    if (after !== before) throw new Error('这条路改了产物：' + before + ' → ' + after);
    if (c.errors.length) throw new Error('页面异常：' + JSON.stringify(c.errors));
    if (external.length) throw new Error('外部请求：' + JSON.stringify(external));

    const receipt = { taps, receipts, reopenedSameOpening: true };
    if (OUT) {
      fs.writeFileSync(path.join(OUT, 'combined.json'), JSON.stringify(receipt, null, 2) + '\n');
      fs.writeFileSync(path.join(OUT, 'artifact.sha256'),
        `${createHash('sha256').update(artifact).digest('hex')}  game/dist/monopoly12.html\n`);
    }
    console.log(JSON.stringify(receipt, null, 2));
  } finally {
    c.close();
    try { chrome.kill('SIGKILL'); } catch { /* noop */ }
    await sleep(250);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* noop */ }
  }
}

await main();
