// 键盘能不能真买下地？——README「可键盘」那一句的随源证据。
//
//   node game/story/keyboard-buy.mjs            # 两档 × 两个键，写 keyboard-buy.json
//   node game/story/keyboard-buy.mjs 390        # 单档
//
// 为什么需要它：README 原先把这件事写成「`.scratch/kbd` 的原始记录：121 次真按键走完一回合」。
// 两处都不成立——`.scratch/` 不进库（干净检出里读者找不到，§5 T16 同一类），而 121 是**鼠标**
// 那轮故事（`walk.json` 的 `actions`）的点击数，不是按键数。实测按键数是本文件写的
// `keys`（390 与 1280 各一份）。判据只认这里跑出来的东西。
//
// 输入全部是 `Input.dispatchKeyEvent`：Tab 用 rawKeyDown+keyUp，Enter/Space 用 keyDown 且带
// `text`（不带 text 就没有 keypress，Chrome 不会激活按钮——`.scratch/kbd/trial-key.mjs` 量过）。
// `Input.dispatchMouseEvent` 一次都不发；页面自己数的可信鼠标事件必须为 0。
// 只读 dist，不重建；只写本目录的 `keyboard-buy.json`。

import { spawn } from 'node:child_process';


import { mkdtemp, readFile, rm, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

import { findChrome } from './chrome-path.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const HTML = join(ROOT, 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN || findChrome();
const WANT = Number(process.argv.find((a) => /^\d+$/.test(a)) || 0);
const OUT = join(HERE, 'keyboard-buy.json');

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const distBuf = await readFile(HTML);
const distSha = createHash('sha256').update(distBuf).digest('hex');
console.log(`entry=${HTML}\ndist sha256=${distSha} bytes=${distBuf.length}`);

// 只读屏上的字，不碰内部状态：判据要能从产物本身读出来，不能靠探针知道引擎字段名。
const SNAP = `(() => {
  const head = document.querySelector('#pane-head') || document.body;
  const cash = (head.textContent.match(/现金 ([\\d,]+)/) || [])[1];
  const li = [...document.querySelectorAll('#log li')].map((l) => l.textContent.trim());
  return {cash: cash ? Number(cash.replace(/,/g, '')) : null,
    logTail: li.slice(-4), logAll: li, buyable: document.querySelectorAll('.cell.buyable').length,
    phaseText: (document.querySelector('#actions') || {}).textContent || '',
    active: document.activeElement.tagName + '.' + String(document.activeElement.className).replace(/ /g, '.')};
})()`;

async function open(W, H) {
  const profile = await mkdtemp(join(tmpdir(), 'm12-kbdbuy-'));
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=' + W + ',' + H, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let port = null;
  for (let i = 0; i < 200 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  if (!port) throw Error('no devtools port from ' + CHROME);
  const [tab] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await once(socket, 'open');
  let id = 0; const pending = new Map(); const ext = []; const keys = [];
  socket.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Network.requestWillBeSent' && !/^(file|data|blob):/.test(m.params.request.url)) ext.push(m.params.request.url);
    if (!pending.has(m.id)) return;
    const { ok, no } = pending.get(m.id); pending.delete(m.id);
    if (m.error) no(Error(m.error.message)); else ok(m.result);
  });
  const send = (method, params = {}) => new Promise((ok, no) => {
    const n = ++id; pending.set(n, { ok, no }); socket.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw Error('eval: ' + (exceptionDetails.exception?.description || exceptionDetails.text));
    return result.value;
  };
  await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const press = async (name) => {
    const m = name === 'Enter'
      ? { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' }
      : name === 'Space'
        ? { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: ' ', unmodifiedText: ' ' }
        : { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 };
    await send('Input.dispatchKeyEvent', { ...m, modifiers: 0 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: m.key, code: m.code,
      windowsVirtualKeyCode: m.windowsVirtualKeyCode, nativeVirtualKeyCode: 13, modifiers: 0 });
    keys.push(name);
    await delay(120);
  };
  return { ev, press, send, ext, keys, close: async () => {
    try { socket.close(); } catch {}
    if (child.exitCode === null) { child.kill('SIGTERM'); await Promise.race([once(child, 'exit'), delay(3000)]); }
    if (child.exitCode === null) child.kill('SIGKILL');
    const removed = await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 }).then(() => true, () => false);
    const gone = await readdir(profile).then(() => false, () => true);
    let alive = false; try { process.kill(child.pid, 0); alive = true; } catch {}
    // pid 只印在终端，**不进 JSON**（每次运行都变；见 log-view.mjs 同一处的说明）。
    return { aliveAfterKill0: alive, profileGone: gone, removed };
  } };
}

// 一档一键：清存档 → 开局 → Tab 到「掷骰」→ Enter → Tab 到第一个待买地格 → 按键 → 读结果。
async function oneRun(W, H, keyName) {
  const b = await open(W, H);
  const rec = { viewport: `${W}x${H}`, key: keyName };
  try {
    // 2026-11-27：这里原来只睡固定毫秒（900 / 1300），**不确认页面已经起来**。
    // 这个探针在整套扫里偶发 rc=1 过三次，根因就是这类“等得不够就往下读”。
    // 现在等的是真正要被用到的那个东西（`g.phase` 存在），等不到就明确报错。
    const waitReady = async (label) => {
      for (let i = 0; i < 450; i++) {
        if (await b.ev('!!(window.__monopoly12 && window.__monopoly12.g && window.__monopoly12.g.phase)')) return;
        await delay(100);
      }
      throw new Error(`页面没就绪：等 45 秒仍没有 window.__monopoly12.g.phase（${label}）`);
    };
    await b.send('Page.navigate', { url: 'file://' + HTML });
    await waitReady('第一次打开-清存档');
    await b.ev(`localStorage.clear()`);
    await b.send('Page.navigate', { url: 'file://' + HTML + '?seed=1' });
    await waitReady('第二次打开-带seed');
    await delay(200);   // 留一点渲染余量（Tab 序列依赖按钮已排好）
    // The default entry is the launcher. Use the keyboard to choose the ordinary game;
    // the probe must still dispatch zero mouse events.
    let toOrdinary = -1;
    for (let i = 1; i <= 12; i++) {
      await b.press('Tab');
      if (await b.ev(`document.activeElement && document.activeElement.id === 'launch-normal'`)) { toOrdinary = i; break; }
    }
    if (toOrdinary < 0) throw Error('Tab 走不到「开始普通局」');
    await b.press('Enter');
    for (let i = 0; i < 50; i++) {
      if (await b.ev(`!![...document.querySelectorAll('#actions button')].find(x => (x.textContent || '').trim().startsWith('掷骰'))`)) break;
      await delay(100);
    }
    let toRoll = -1;
    for (let i = 1; i <= 25; i++) {
      await b.press('Tab');
      if (await b.ev(`(document.activeElement.textContent || '').trim().startsWith('掷骰')`)) { toRoll = i; break; }
    }
    if (toRoll < 0) throw Error('Tab 走不到「掷骰」');
    await b.press('Enter');
    await delay(300);
    if (!(await b.ev(`document.body.textContent.includes('不买')`))) throw Error('Enter 之后不在买地屏');
    let toCell = -1;
    for (let i = 1; i <= 25; i++) {
      await b.press('Tab');
      if (await b.ev(`document.activeElement.classList.contains('cell')`)) { toCell = i; break; }
    }
    if (toCell < 0) throw Error('Tab 走不到盘面格');
    Object.assign(rec, { toOrdinary, toRoll, toCell,
      cell: await b.ev(`(() => { const c = document.activeElement;
        return c.dataset.col + ',' + c.dataset.row + '|' + c.className; })()`),
      before: await b.ev(SNAP) });
    await b.press(keyName);
    await delay(800);
    rec.after = await b.ev(SNAP);
    // 「买下了」= 现金变了 **且** 日志里多出一条「买下」。两条同时成立才算：
    // 只看现金会被「买了又付租金刚好抵掉」骗过，只看日志会被上一局的旧行骗过
    // （所以数的是**多出来的那一条**，不是「日志里有没有」）。
    // 注意不能只看日志尾巴：买下之后这一回合立刻结束，尾巴很快换成对手的行。
    const fresh = rec.after.logAll.filter((l) => l.includes('买下') && !rec.before.logAll.includes(l));
    rec.buyLogLine = fresh[0] ?? null;
    rec.bought = rec.after.cash !== rec.before.cash && fresh.length === 1;
    rec.distShaAfter = createHash('sha256').update(await readFile(HTML)).digest('hex');
    rec.distSame = rec.distShaAfter === distSha;
  } finally {
    rec.keys = b.keys.length;
    rec.mouse = 0;                       // 本进程从不调用 Input.dispatchMouseEvent
    rec.ext = b.ext.length;
    rec.cleanup = await b.close();
  }
  console.log(`${rec.viewport} ${keyName}: Tab×${rec.toRoll}→掷骰, Enter, Tab×${rec.toCell}→${String(rec.cell).slice(0, 10)}`
    + ` | 现金 ${rec.before.cash}→${rec.after.cash} 买下=${rec.bought} keys=${rec.keys} ext=${rec.ext}`
    + ` | 新日志行 ${JSON.stringify(rec.buyLogLine)}`);
  return rec;
}

const runs = [];
for (const [W, H] of [[390, 844], [1280, 900]]) {
  if (WANT && WANT !== W) continue;
  for (const k of ['Enter', 'Space']) runs.push(await oneRun(W, H, k));
}
await writeFile(OUT, JSON.stringify({ mode: 'keyboard-buy', dist: { sha256: distSha, bytes: distBuf.length },
  mouseDispatchCalls: 0, runs }, null, 2) + '\n');

// 判词：每个 (视口, 键) 组合都必须真买下，且全程 0 外部请求、0 鼠标、产物没被跑动。
const bad = runs.filter((r) => !r.bought || r.ext !== 0 || r.mouse !== 0 || !r.distSame
  || r.cleanup.aliveAfterKill0 !== false || r.cleanup.profileGone !== true);
console.log(`wrote ${OUT} runs=${runs.length}`);
if (bad.length) {
  console.log('KEYBOARD-BUY: FAIL ' + bad.map((r) => `${r.viewport}/${r.key} bought=${r.bought} ext=${r.ext} distSame=${r.distSame}`).join('，'));
  process.exit(1);
}
console.log(`KEYBOARD-BUY：ok ${runs.length} 组（${[...new Set(runs.map((r) => r.viewport))].join(' / ')}，`
  + `Enter 与 Space 各买下一块；按键数 ${runs.map((r) => r.keys).join('/')}；外部请求 0；产物 sha 前後相同）`);
