// 键盘焦点可见性探针：Tab 到买地屏的那一刻，盘面格上真的画得出来吗？
//
//   node game/story/focus-visibility.mjs            # 三档，判词 + rc
//   node game/story/focus-visibility.mjs 390        # 单档
//   node game/story/focus-visibility.mjs 390 --control   # 合成遮挡负对照（不改产物）
//
// 为什么需要它：`docs/IMPLEMENTATION.md` H4 判据③ 只要求「焦点的计算样式有非 none 的轮廓」，
// 而 390×844 上这条**为真却看不见**——`#pane-head` 在 ≤860px 是 `position: sticky`，限高后的
// `#hint` 又让它高 306.4 px；浏览器把格滚进视野时不知道上面盖着一层，滚完格完全落在头下面。
// 度量用的是 elementFromPoint 采样（25 点），不是几何，所以「被别的东西盖住」会掉分。
//
// 不改产物、不重建。输入是 `Input.dispatchKeyEvent`，鼠标事件 0 个。
// 只写一个文件：本目录的 `focus-visibility.json`（README 的键盘那一句核它）。

import { spawn } from 'node:child_process';


import { mkdtemp, open as openFile, readFile, rm, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';

import { findChrome } from './chrome-path.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const HTML = join(ROOT, 'game', 'dist', 'monopoly12.html');
const ENTRY = pathToFileURL(HTML).href;
const CHROME = process.env.CHROME_BIN || findChrome();
const CONTROL = process.argv.includes('--control');
const WANT = Number(process.argv.find((a) => /^\d+$/.test(a)) || 0);

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const distBuf = await readFile(HTML);
const distSha = createHash('sha256').update(distBuf).digest('hex');
const distBytes = distBuf.length;

const LOOK = `(() => {
  const cell = document.activeElement;
  const r = cell.getBoundingClientRect();
  const headEl = document.getElementById('pane-head');
  const head = headEl.getBoundingClientRect();
  const se = document.scrollingElement;
  let top = 0, vis = 0, tot = 0; const els = [];
  for (let i = 1; i <= 5; i++) for (let j = 1; j <= 5; j++) {
    tot++;
    const x = r.left + r.width * i / 6, y = r.top + r.height * j / 6;
    if (x < 0 || x >= innerWidth || y < 0 || y >= innerHeight) { els.push('offscreen'); continue; }
    vis++;
    const e = document.elementFromPoint(x, y);
    if (e === cell) top++;
    els.push(e ? (e.id ? '#' + e.id : e.tagName + '.' + String(e.className || '').split(' ')[0]) : 'null');
  }
  const cs = getComputedStyle(cell);
  return {
    cell: cell.tagName === 'BUTTON' && cell.classList.contains('cell')
      ? cell.dataset.col + ',' + cell.dataset.row + '|' + cell.className : 'not-a-cell',
    topmost: top, inViewport: vis, total: tot,
    blockers: Array.from(new Set(els.filter((x) => x !== 'offscreen'))).slice(0, 3),
    outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor + ' offset ' + cs.outlineOffset,
    focusVisible: cell.matches(':focus-visible'),
    scrollY: se.scrollTop, scrollMax: se.scrollHeight - innerHeight,
    headPos: getComputedStyle(headEl).position, headHeight: +head.height.toFixed(1), headBottom: +head.bottom.toFixed(1),
    cellTop: +r.top.toFixed(1), cellBottom: +r.bottom.toFixed(1),
  };
})()`;

async function open(W, H) {
  const profile = await mkdtemp(join(tmpdir(), 'm12-focus-'));
  // `stdio` 必须**不接管道**：这台宿主机上 Chrome 一启动就往 stderr 写大段 GPU 崩溃栈，
  // 管道缓冲（64 KB）被填满而这里从不读它 ⇒ Chrome 阻塞在写 stderr 上，永远不会写
  // `DevToolsActivePort`，探针报「no devtools port」（2026-11-29 实测：手工把同样的命令
  // 重定向到文件就能起来。这是探针的死锁，不是浏览器起不来）。所以写两份文件，不接管道。
  const logOut = await openFile(join(profile, 'chrome.out'), 'w');
  const logErr = await openFile(join(profile, 'chrome.err'), 'w');
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--disable-dev-shm-usage', '--disable-background-networking',
    '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=' + W + ',' + H, 'about:blank'], { stdio: ['ignore', logOut.fd, logErr.fd] });
  let port = null;
  for (let i = 0; i < 200 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  // 这两份文件句柄与子进程无关（子进程已经 dup 了它们），探针自己得关掉，
  // 否则 Node 会在 GC 时提示「关闭了未显式 close 的 fd」。
  await logOut.close();
  await logErr.close();
  if (!port) throw Error('no devtools port from ' + CHROME);
  const [tab] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await once(socket, 'open');
  let id = 0; const pending = new Map(); const ext = [];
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
      : { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 };
    await send('Input.dispatchKeyEvent', { ...m, modifiers: 0 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: m.key, code: m.code,
      windowsVirtualKeyCode: m.windowsVirtualKeyCode, nativeVirtualKeyCode: m.nativeVirtualKeyCode, modifiers: 0 });
    await delay(90);
  };
  return { W, H, ev, press, ext, send, close: async () => {
    try { socket.close(); } catch {}
    if (child.exitCode === null) { child.kill('SIGTERM'); await Promise.race([once(child, 'exit'), delay(3000)]); }
    if (child.exitCode === null) child.kill('SIGKILL');
    const removed = await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 }).then(() => true, () => false);
    const gone = await readdir(profile).then(() => false, () => true);
    let alive = false; try { process.kill(child.pid, 0); alive = true; } catch {}
    // pid 只印在终端，**不进 JSON**：它是每次运行都变的过程量，写进随源提交的证据会让
    // 「重跑一遍、git status 应该干净」（README:235）变成假话。清场判据是下面两项。
    return { aliveAfterKill0: alive, profileGone: gone, removed };
  } };
}

// 一档：开局 -> Tab 到「掷骰」-> Enter -> Tab 继续到第一个盘面格，读它在不在最上层。
async function measure(b) {
  await b.send('Page.navigate', { url: ENTRY });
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
  const bareEntry = await b.ev(`location.protocol === 'file:' && !location.search && !location.hash`);
  if (!bareEntry) throw Error('没有打开无参数的 file:// 入口');
  // The real entry is the launch picker, not a bare board. Activate the ordinary game first
  // with the keyboard (the probe's premise is "no mouse events"), then tab to the roll.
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
  await delay(250);
  const decide = await b.ev(`document.body.textContent.includes('不买')`);
  if (!decide) throw Error('Enter 之后不在买地屏');
  let toCell = -1;
  for (let i = 1; i <= 25; i++) {
    await b.press('Tab');
    if (await b.ev(`document.activeElement.matches('button.cell.buyable')`)) { toCell = i; break; }
  }
  if (toCell < 0) throw Error('Tab 走不到盘面格');
  if (CONTROL) {
    // 合成负对照：保留真实焦点与样式，在格上叠一层来检验命中测试能看穿「轮廓有算出」的假象。
    // 现版首站格无需滚动即可露出，单独把历史 --head-h 归零已不会重现旧遮挡。
    await b.ev(`(() => {
      const r = document.activeElement.getBoundingClientRect();
      const overlay = document.createElement('div');
      overlay.id = 'focus-control-overlay';
      Object.assign(overlay.style, {position: 'fixed', zIndex: '2147483647', pointerEvents: 'auto',
        background: 'white', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px'});
      document.body.append(overlay);
    })()`);
  }
  const look = await b.ev(LOOK);
  return { bareEntry, toOrdinary, toRoll, toCell, decide, look };
}

const visible_ = (r) => r.look.topmost === r.look.total && r.look.focusVisible
  && r.look.outline === 'solid 3px rgb(27, 110, 168) offset 1px'
  && (r.look.headPos !== 'sticky' || r.look.cellTop > r.look.headBottom);
const results = [];
const OUT = join(HERE, 'focus-visibility.json');
for (const [W, H] of [[360, 640], [390, 844], [1280, 900]]) {
  if (WANT && WANT !== W) continue;
  const b = await open(W, H);
  try {
    const r = await measure(b);
    results.push({ viewport: W + 'x' + H, ...r, ext: b.ext.length });
    const l = r.look;
    console.log(`${W}x${H}: Tab×${r.toRoll}→掷骰, Enter, Tab×${r.toCell}→格 ${l.cell.substring(0, 12)}`
      + ` | 最上层 ${l.topmost}/${l.total} 点、视口内 ${l.inViewport}/${l.total}`
      + ` | outline=${l.outline} :focus-visible=${l.focusVisible}`
      + ` | scrollY=${l.scrollY}/${l.scrollMax} head=${l.headPos} h=${l.headHeight} bottom=${l.headBottom}`
      + ` cell top=${l.cellTop} bottom=${l.cellBottom} 盖它的是 ${l.blockers.join(',')} | ext=${b.ext.length}`);
  } finally {
    const c = await b.close();
    // 早退（浏览器没起来 / 页面没就绪）时 results 还是空的，这里原来直接取 at(-1).cleanup，
    // 于是 finally 抛 TypeError 把**真正的失败原因盖掉**，只剩一个看不出所以然的栈。
    // 清场信息照样打印，但不能因此替换掉原始异常。
    if (results.at(-1)?.viewport === `${W}x${H}`) results.at(-1).cleanup = c;
    console.log(`cleanup: alive=${c.aliveAfterKill0} profileGone=${c.profileGone}`);
  }
}

// 判词。原样须可见；合成负对照只检验探针是否能发现遮挡，不证明历史 CSS 修法的因果。
const BASELINE = { '360x640': null, '390x844': null, '1280x900': null };   // null = 期望「看得见」
const healthy = (r) => r.ext === 0 && !r.cleanup.aliveAfterKill0 && r.cleanup.profileGone;
if (!results.length) throw Error(`不支持的宽度：${WANT}`);
if (createHash('sha256').update(await readFile(HTML)).digest('hex') !== distSha) throw Error('发行文件在运行中变化');
for (const r of results) {
  const l = r.look;
  const visible = visible_(r);
  const ok = CONTROL
    ? l.topmost === 0 && l.focusVisible && l.blockers.includes('#focus-control-overlay')
    : visible;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${r.viewport} ${CONTROL ? '对照' : '原样'}：焦点格在最上层 ${l.topmost}/${l.total}`
    + (visible ? '' : `（命中: ${l.blockers.join(',')}；scrollY=${l.scrollY}，头 ${l.headPos} 高 ${l.headHeight}）`));
}
if (CONTROL) {
  const allOccluded = results.every((r) => healthy(r) && r.look.topmost === 0 && r.look.focusVisible
    && r.look.blockers.includes('#focus-control-overlay'));
  console.log(allOccluded
    ? 'FOCUS-PROBE：合成负对照成立：焦点环仍有计算样式，覆盖层使最上层点数变成 0/25'
    : 'FOCUS-PROBE：合成负对照失败');
  process.exit(allOccluded ? 0 : 1);
}
if (!WANT) await writeFile(OUT, JSON.stringify({ mode: 'baseline', dist: { sha256: distSha, bytes: distBytes },
  baseline: BASELINE, runs: results }, null, 2) + '\n');
const offBase = results.filter((r) => !visible_(r) || !healthy(r));
if (offBase.length) {
  console.log(`FOCUS-PROBE: 与「看得见」不符（${offBase.map((r) => r.viewport + ' 最上层 ' + r.look.topmost + '/' + r.look.total
    + '，盖它的是 ' + r.look.blockers.join(',')).join('；')}）`
    + '——要么变坏了（看 blockers 与 head 高度），要么是又一次修好/变坏之后基线该改');
  process.exit(1);
}
console.log('FOCUS-PROBE: 聚焦格看得见（已测各档均 25/25 最上层）');
process.exit(0);
