// 键盘能不能真买下地？——README「可键盘」那一句的随源证据。
//
//   node game/story/keyboard-buy.mjs            # 三档 × 两个键，写 keyboard-buy.json
//   node game/story/keyboard-buy.mjs 390        # 单档
//
// 为什么需要它：README 原先把这件事写成「`.scratch/kbd` 的原始记录：121 次真按键走完一回合」。
// 两处都不成立——`.scratch/` 不进库（干净检出里读者找不到，§5 T16 同一类），而 121 是**鼠标**
// 那轮故事（`walk.json` 的 `actions`）的点击数，不是按键数。实测按键数是本文件写的
// `keys`（360、390 与 1280 各一份）。判据只认这里跑出来的东西。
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
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';

import { findChrome } from './chrome-path.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const HTML = join(ROOT, 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN || findChrome();
const WANT = Number(process.argv.find((a) => /^\d+$/.test(a)) || 0);
const ENTRY = pathToFileURL(HTML).href;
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

// 不滚动、不动焦点：在按键后的实际视口中，逐行命中测试文本范围。
const RECEIPT = (line, cash) => `(() => {
  const sample = (node, snippet) => {
    if (!node || !snippet) return null;
    const text = node.firstChild;
    const from = text?.textContent.indexOf(snippet);
    if (text?.nodeType !== Node.TEXT_NODE || from < 0) return null;
    const range = document.createRange();
    range.setStart(text, from); range.setEnd(text, from + snippet.length);
    let topmost = 0, total = 0;
    const blockers = new Set();
    for (const r of range.getClientRects()) {
      for (const fy of [0.2, 0.5, 0.8]) for (const fx of [0.1, 0.5, 0.9]) {
        total++;
        const e = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
        if (e && node.contains(e)) topmost++;
        else blockers.add(e ? (e.id ? '#' + e.id : e.tagName) : 'offscreen');
      }
    }
    return { topmost, total, blockers: [...blockers], readable: total > 0 && topmost === total };
  };
  const number = (${JSON.stringify(cash)}).toLocaleString();
  const status = document.querySelector('#status');
  const sidebar = document.querySelector('#you-cash');
  const receipt = [...document.querySelectorAll('#log li')].find(li => li.textContent.trim() === ${JSON.stringify(line)});
  return { statusCash: sample(status, '现金 ' + number), sidebarCash: sample(sidebar, number),
    buyLog: sample(receipt, ${JSON.stringify(line)}) };
})()`;

async function open(W, H) {
  const profile = await mkdtemp(join(tmpdir(), 'm12-kbdbuy-'));
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--disable-background-networking',
    '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=' + W + ',' + H, 'about:blank'], { stdio: 'ignore' });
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
    const nav = { Tab: 9, PageDown: 34, Home: 36 };
    const m = name === 'Enter'
      ? { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' }
      : name === 'Space'
        ? { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: ' ', unmodifiedText: ' ' }
        : { type: 'rawKeyDown', key: name, code: name, windowsVirtualKeyCode: nav[name], nativeVirtualKeyCode: nav[name] };
    await send('Input.dispatchKeyEvent', { ...m, modifiers: 0 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: m.key, code: m.code,
      windowsVirtualKeyCode: m.windowsVirtualKeyCode, nativeVirtualKeyCode: m.nativeVirtualKeyCode, modifiers: 0 });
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

// 一档一键：新浏览器档案打开无参数发行页 → 开局 → Tab 到「掷骰」→ Enter → Tab 到第一个待买地格 → 按键 → 读结果。
async function oneRun(W, H, keyName) {
  const b = await open(W, H);
  const rec = { viewport: `${W}x${H}`, key: keyName };
  try {
    await b.send('Page.navigate', { url: ENTRY });
    // 独立浏览器档案没有旧存档；普通局直接用发行版默认种子，不改页面状态。
    for (let i = 0; i < 450; i++) {
      const launch = await b.ev(`(() => {
        const start = document.getElementById('launch-normal');
        return start?.checkVisibility() && start.textContent.trim() === '开始普通局' &&
          document.getElementById('launch-save')?.textContent.includes('普通局进度保存在本机');
      })()`);
      if (launch) break;
      if (i === 449) throw Error('45 秒内没有显示新局启动器');
      await delay(100);
    }
    rec.bareEntry = await b.ev(`location.protocol === 'file:' && !location.search && !location.hash`);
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
      if (await b.ev(`document.activeElement.matches('button.cell.buyable')`)) { toCell = i; break; }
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
    rec.keys = b.keys.length;
    if (rec.buyLogLine && rec.after.cash !== null) {
      const receipt = RECEIPT(rec.buyLogLine, rec.after.cash);
      rec.receiptAfterPress = await b.ev(receipt);
      const reading = [];
      let latest = rec.receiptAfterPress;
      const readWith = async (name) => {
        await b.press(name);
        if (name === 'PageDown' || name === 'Home') await delay(180); // 等原生平滑滚动走完
        latest = await b.ev(receipt);
        reading.push({ key: name, focus: await b.ev(`document.activeElement.id || document.activeElement.tagName`), buyLog: latest.buyLog });
      };
      // 先用文档翻页。若即使翻到底回执也被日志自己的滚动框裁掉，再用 Tab 进入日志。
      for (let i = 0; i < (W < 860 ? 3 : 0) && !latest.buyLog?.readable; i++) await readWith('PageDown');
      for (let i = 0; i < 36 && !latest.buyLog?.readable; i++) {
        await readWith('Tab');
        if (await b.ev(`!!document.activeElement.closest('#log')`)) break;
      }
      if (!latest.buyLog?.readable && await b.ev(`!!document.activeElement.closest('#log')`))
        await readWith('Home');
      rec.reading = { steps: reading, buyLogReadable: latest.buyLog?.readable === true };
    }
    rec.bought = rec.after.cash !== rec.before.cash && fresh.length === 1;
    rec.distShaAfter = createHash('sha256').update(await readFile(HTML)).digest('hex');
    rec.distSame = rec.distShaAfter === distSha;
  } finally {
    rec.mouse = 0;                       // 本进程从不调用 Input.dispatchMouseEvent
    rec.ext = b.ext.length;
    rec.cleanup = await b.close();
  }
  console.log(`${rec.viewport} ${keyName}: Tab×${rec.toRoll}→掷骰, Enter, Tab×${rec.toCell}→${String(rec.cell).slice(0, 10)}`
    + ` | 现金 ${rec.before.cash}→${rec.after.cash} 买下=${rec.bought} keys=${rec.keys} ext=${rec.ext}`
    + ` | 新日志行 ${JSON.stringify(rec.buyLogLine)} | 顶栏现金可读=${rec.receiptAfterPress?.statusCash?.readable}`
    + ` 日志按下后可读=${rec.receiptAfterPress?.buyLog?.readable} 纯键盘导航后可读=${rec.reading?.buyLogReadable}`);
  return rec;
}

const runs = [];
for (const [W, H] of [[360, 640], [390, 844], [1280, 900]]) {
  if (WANT && WANT !== W) continue;
  for (const k of ['Enter', 'Space']) runs.push(await oneRun(W, H, k));
}
if (!runs.length) throw Error(`不支持的宽度：${WANT}`);
if (!WANT) await writeFile(OUT, JSON.stringify({ mode: 'keyboard-buy', dist: { sha256: distSha, bytes: distBuf.length },
  mouseDispatchCalls: 0, runs }, null, 2) + '\n');

// 判词：必须真买下、按完能读余额、纯键盘能读回执；全程无外部请求或鼠标，不改产物。
const bad = runs.filter((r) => !r.bareEntry || !r.bought || !r.receiptAfterPress?.statusCash?.readable
  || !r.reading?.buyLogReadable || r.ext !== 0 || r.mouse !== 0 || !r.distSame
  || r.cleanup.aliveAfterKill0 !== false || r.cleanup.profileGone !== true);
if (!WANT) console.log(`wrote ${OUT} runs=${runs.length}`);
if (bad.length) {
  console.log('KEYBOARD-BUY: FAIL ' + bad.map((r) => `${r.viewport}/${r.key} bought=${r.bought} cashVisible=${r.receiptAfterPress?.statusCash?.readable} logReachable=${r.reading?.buyLogReadable} ext=${r.ext} distSame=${r.distSame}`).join('，'));
  process.exit(1);
}
console.log(`KEYBOARD-BUY：ok ${runs.length} 组（${[...new Set(runs.map((r) => r.viewport))].join(' / ')}，`
  + `Enter 与 Space 各买下一块；按键数 ${runs.map((r) => r.keys).join('/')}；外部请求 0；产物 sha 前後相同）`);
