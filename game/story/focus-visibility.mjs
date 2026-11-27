// 键盘焦点可见性探针：Tab 到买地屏的那一刻，盘面格上真的画得出来吗？
//
//   node game/story/focus-visibility.mjs            # 两档，判词 + rc
//   node game/story/focus-visibility.mjs 390        # 单档
//   node game/story/focus-visibility.mjs 390 --control   # 注入候选修法，必须转绿（牙齿）
//
// 为什么需要它：`docs/IMPLEMENTATION.md` H4 判据③ 只要求「焦点的计算样式有非 none 的轮廓」，
// 而 390×844 上这条**为真却看不见**——`#pane-head` 在 ≤860px 是 `position: sticky`，限高后的
// `#hint` 又让它高 306.4 px；浏览器把格滚进视野时不知道上面盖着一层，滚完格完全落在头下面。
// 度量用的是 elementFromPoint 采样（25 点），不是几何，所以「被别的东西盖住」会掉分。
//
// 不改产物、不重建。输入是 `Input.dispatchKeyEvent`，鼠标事件 0 个。
// 只写一个文件：本目录的 `focus-visibility.json`（README 的键盘那一句核它）。

import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const HTML = join(ROOT, 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN || '/home/z/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome';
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
    if (y < 0 || y > innerHeight) { els.push('offscreen'); continue; }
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
      windowsVirtualKeyCode: m.windowsVirtualKeyCode, nativeVirtualKeyCode: 13, modifiers: 0 });
    await delay(90);
  };
  return { W, H, ev, press, ext, send, close: async () => {
    try { socket.close(); } catch {}
    if (child.exitCode === null) { child.kill('SIGTERM'); await Promise.race([once(child, 'exit'), delay(3000)]); }
    if (child.exitCode === null) child.kill('SIGKILL');
    const removed = await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 }).then(() => true, () => false);
    const gone = await readdir(profile).then(() => false, () => true);
    let alive = false; try { process.kill(child.pid, 0); alive = true; } catch {}
    return { pid: child.pid, aliveAfterKill0: alive, profileGone: gone, removed };
  } };
}

// 一档：开局 -> Tab 到「掷骰」-> Enter -> Tab 继续到第一个盘面格，读它在不在最上层。
async function measure(b) {
  await b.send('Page.navigate', { url: 'file://' + HTML + '?seed=1' });
  await delay(1200);
  if (CONTROL) {
    await b.ev(`(() => { const s = document.createElement('style'); s.id = '__smt';
      s.textContent = '@media (max-width:860px){ .cell { scroll-margin-top: 340px } }';
      document.head.append(s); return true; })()`);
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
    if (await b.ev(`document.activeElement.classList.contains('cell')`)) { toCell = i; break; }
  }
  if (toCell < 0) throw Error('Tab 走不到盘面格');
  const look = await b.ev(LOOK);
  return { toRoll, toCell, decide, look };
}

const visible_ = (r) => r.look.topmost === r.look.total && r.look.focusVisible;
const results = [];
const OUT = join(HERE, 'focus-visibility.json');
for (const [W, H] of [[390, 844], [1280, 900]]) {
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
    results.at(-1).cleanup = c;
    console.log(`cleanup: pid=${c.pid} process.kill(pid,0) alive=${c.aliveAfterKill0} profileGone=${c.profileGone}`);
  }
}

// 判词。
// 这是一条**已知欠债的绊线**，不是一条会自己变绿的验收：T17 还开着，所以基线是
// 「390 看不见、1280 看得见」。它 rc=0 当且仅当实测与基线逐项相同；一旦变了就 rc=1：
//   · 修好了 → 结清 T17、把 BASELINE 改成新的实测值，别让绊线挡住修好的东西；
//   · 更坏了 → 1280 也掉了，或者 390 从「被 #hint 盖住」变成别的原因。
// 牙齿在 --control：同一条 Tab 路径，只加一条 CSS，390 必须转成 25/25。
const BASELINE = { '390x844': null, '1280x900': null };   // null = 期望「看得见」；数字 = 已知看得见几个点
BASELINE['390x844'] = 0;
const shown = (r) => r.look.topmost;
for (const r of results) {
  const l = r.look;
  const want = BASELINE[r.viewport];
  const visible = l.topmost === l.total && l.focusVisible;
  const ok = CONTROL ? visible : (want === null ? visible : (l.topmost === want && l.focusVisible));
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${r.viewport} ${CONTROL ? '对照' : '原样'}：焦点格在最上层 ${l.topmost}/${l.total}`
    + (visible ? '' : `（被 ${l.blockers.join(',')} 盖住；scrollY=${l.scrollY}，头 ${l.headPos} 高 ${l.headHeight}）`)
    + (want === null ? '' : `，T17 基线 ${want}/${l.total}`));
}
if (CONTROL) {
  const allGreen = results.every((r) => visible_(r));
  console.log(allGreen
    ? 'FOCUS-PROBE：对照成立（同一产物、同一条 Tab 路径，只加 `scroll-margin-top:340px` ⇒ 390 也 25/25）'
    : 'FOCUS-PROBE：对照**不**成立——候选规则没解决问题，别拿它当修法');
  process.exit(allGreen ? 0 : 1);
}
await writeFile(OUT, JSON.stringify({ mode: 'baseline', dist: { sha256: distSha, bytes: distBytes },
  baseline: BASELINE, runs: results }, null, 2) + '\n');
const offBase = results.filter((r) => BASELINE[r.viewport] !== null && !(r.look.topmost === BASELINE[r.viewport] && r.look.focusVisible));
if (offBase.length) {
  console.log(`FOCUS-PROBE: 基线与实测不符（${offBase.map((r) => r.viewport + ' ' + r.look.topmost + '/' + r.look.total).join('，')}）`
    + '——要么 T17 修好了（那就结清那一行、改本文件顶部的 BASELINE），要么更坏了（看 blockers 与 head 高度）');
  process.exit(1);
}
console.log('FOCUS-PROBE: 与 T17 基线一致（390x844 焦点格被 sticky 头完全盖住、1280x900 看得见）；'
  + '`--control` 证明加一条 CSS 就能转绿');
process.exit(0);
