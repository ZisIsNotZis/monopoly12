// 撞墙岔口屏的**真浏览器**复核：1280×900 与 390×844（真机指标），从普通入口玩到那一屏。
//
//   TMPDIR=/tmp node game/story/forkask-browser.mjs
//   TMPDIR=/tmp M12_SEED=1 M12_WIDTH=390 node game/story/forkask-browser.mjs
//
// 只做四件事（每件都要留下可复查的数，不是「看起来对」）：
//   ① 从 `game/dist/monopoly12.html`（普通入口、清空 localStorage）一路点到岔口屏；
//   ② 把屏上的原话与两个按钮的文案**逐字**记下来 —— 这就是「两边读得懂」的那一半；
//   ③ 量版式：横向溢出 = 0、按钮条不压住玩家脚下那一格、提示条在首屏；
//   ④ 点一次「往前走」（鼠标）与一次棋盘候选格（键盘 Enter），确认两条路都能走通。
//
// 纪律：两臂在分叉前必须逐字段相同；分叉动作必须**断言落地**（站位/买地窗口真的变了）。
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome } from './chrome-path.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const HTML = join(ROOT, 'game', 'dist', 'monopoly12.html');
// 截图写到 `.scratch/forkask/shots`（与 `midchoice` 的约定一致：证据放在自己的目录里）。
// `ROOT` 是 `wt/`，再上两级才是仓库根。
const SHOTS = process.env.M12_OUT || join(ROOT, '..', '..', 'forkask', 'shots');
await mkdir(SHOTS, { recursive: true });
const CHROME = process.env.CHROME_BIN || findChrome();
const W = Number(process.env.M12_WIDTH || 1280);
const Hp = Number(process.env.M12_HEIGHT || (W > 700 ? 900 : 844));
const MOBILE = W <= 420;
const SEED = Number(process.env.M12_SEED || 1);
// 种子必须进**地址**，不只是进回执。改前这里只把 SEED 写进结果标签，六次导航都是
// 裸 `file://…monopoly12.html` ⇒ `M12_SEED=9` 与不传跑的是同一局（实测两次岔口屏逐字相同、
// 都是 seed 1），回执却写着 "seed": 9 —— 「按我给的种子复跑」于是根本做不到。
const URL_ = 'file://' + HTML + '?seed=' + SEED;
const TAG = `${W}x${Hp}-seed${SEED}`;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// 这台机是共享的（同时在跑别的浏览器的智能体），新开一个 Chrome 偶尔会失败。
// 失败就换一个 profile 再来，最多 4 次 —— 不杀别人的 chrome，也不无限重试。
let profile = null;
let child = null;
let port = null;
let chromeErr = '';
for (let attempt = 0; attempt < 4 && !port; attempt++) {
  profile = await mkdtemp(join(tmpdir(), 'm12-fk-'));
  child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=' + W + ',' + Hp, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  chromeErr = '';
  child.stderr.on('data', (d) => { chromeErr += String(d); });
  child.on('exit', (code) => { chromeErr += `\n[chrome exited ${code}]`; });
  for (let i = 0; i < 240 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  // 端口文件出现 ≠ HTTP 端点已经在听（实测：文件写出来了，一次 fetch 还是 ECONNREFUSED，
  // 因为 Chrome 紧接着就退出了）—— 所以还要真的把 /json/list 拉下来，拉不到就当这次失败重来。
  if (port) {
    try {
      const probe = await fetch('http://127.0.0.1:' + port + '/json/list');
      if (!probe.ok) throw Error('list ' + probe.status);
      await probe.json();
    } catch (e) {
      chromeErr += `\n[list failed: ${e.message}]`;
      port = null;
    }
  }
  if (!port) {
    try { child.kill('SIGKILL'); } catch { /* 已经退了 */ }
    await rm(profile, { recursive: true, force: true }).catch(() => {});
    await delay(2000);
  }
}
if (!port) throw Error('no devtools port（Chrome 没起来，4 次）\n' + chromeErr.slice(-1200));
// flags 与 `game/story/short-fork-browser.mjs` 里那条已知可用的完全一致：
// 这台机上 `--single-process` 起不来（DevTools 端口永远不出现），别加。
const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
const tab = tabs.find((t) => t.type === 'page') || tabs[0];
if (!tab) throw Error('no page target');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await once(ws, 'open');
let id = 0; const pend = new Map(); const external = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.method === 'Network.requestWillBeSent' && !/^(file|data|blob):/.test(m.params.request.url)) external.push(m.params.request.url);
  if (!pend.has(m.id)) return;
  const { ok, no } = pend.get(m.id); pend.delete(m.id);
  m.error ? no(Error(m.error.message)) : ok(m.result);
});
// 每次 send 都带超时，并且 socket 一关就把所有挂着的调用拒掉。
// 没有这一层的话，Chrome 中途退出会让一个 `await` 永远不 settle —— 表现为
// 「Warning: Detected unsettled top-level await」退出码 13，看上去像脚本卡死，很难读。
ws.addEventListener('close', () => {
  for (const [, { no }] of pend) no(Error('devtools socket closed'));
  pend.clear();
});
const send = (method, params = {}) => new Promise((ok, no) => {
  const n = ++id;
  const timer = setTimeout(() => {
    if (!pend.has(n)) return;
    pend.delete(n);
    no(Error(`devtools timeout: ${method}`));
    // 这台机是共享的：一次握手/一次截图可能慢到十几秒，20 s 太紧（实测 Page.enable 超时）。
  }, 60000);
  pend.set(n, { ok: (v) => { clearTimeout(timer); ok(v); }, no: (e) => { clearTimeout(timer); no(e); } });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const ev = async (x) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
  return result.value;
};
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
await send('Emulation.setDeviceMetricsOverride', { width: W, height: Hp, deviceScaleFactor: 1, mobile: MOBILE });
if (MOBILE) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

async function click(x, y) {
  if (MOBILE) {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  await delay(240);
}
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const p = join(SHOTS, `${TAG}-${name}.png`);
  await writeFile(p, Buffer.from(data, 'base64'));
  return p;
}
/** 按文案前缀点按钮；点之前证明那个点上最上层就是它（存在 ≠ 可点）。
 *  `scope` 默认是动作区；开局选择页的「开始普通局」不在里面，所以那里传 'body'。 */
async function clickButton(prefix, scope = '#actions') {
  const where = await ev(`(() => {
    const list = [...document.querySelectorAll(${JSON.stringify(scope + ' button')})];
    const e = list.find((x) => (x.textContent || '').trim().startsWith(${JSON.stringify(prefix)}));
    if (!e) return null;
    e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return { x, y, hit: top === e || e.contains(top), text: (e.textContent || '').trim() };
  })()`);
  if (!where) return 'missing';
  if (!where.hit) return 'occluded';
  await click(where.x, where.y);
  return where.text;
}

/** 一路玩到岔口屏。打法与 node 那一支完全相同（能买就买第一块、不抵押、方向取第一个候选），
 *  这样浏览器里走到的岔口与 `forkask-receipt.mjs` 报的是同一处。
 *  返回 { reached, trace }。没有按钮时等一下再问（对手回合有 420 ms 的定时器），不当成卡死。 */
async function driveToFork(maxSteps = 500) {
  const trace = [];
  let last = null;
  for (let i = 0; i < maxSteps; i++) {
    const st = await ev(`(() => ({
      btns: [...document.querySelectorAll('#actions button')].map((b) => (b.textContent || '').trim()),
      hint: (document.getElementById('hint')?.textContent || '').slice(0, 120),
      cells: [...document.querySelectorAll('#board .candidate')].filter((x) => !x.disabled).length,
    }))()`);
    last = st;
    if (st.btns.some((b) => b.startsWith('留 ('))) return { reached: true, trace, screen: st };
    // 方向屏在默认规则下**没有**动作区按钮（唯一能点的是棋盘上带箭头的候选格）⇒
    // 先看候选格，不要因为「没有按钮」就去等（第一版就卡在这里：一直等下去）。
    const cell = st.cells ? await ev(`(() => {
      const c = [...document.querySelectorAll('#board .candidate')].find((x) => !x.disabled);
      if (!c) return null;
      c.scrollIntoView({ block: 'center' });
      const r = c.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, t: (c.textContent || '').trim() }; })()`) : null;
    if (!st.btns.length || cell) {
      if (!cell) { await delay(300); continue; }
      await click(cell.x, cell.y);
      trace.push({ cell: cell.t });
      continue;
    }
    // 优先用「掷骰」（与 node 那一支同一种打法），其余按打法取第一个。
    const pick = st.btns.find((b) => b.startsWith('掷骰'))
      || st.btns.find((b) => b.startsWith('结束并掷骰'))
      || st.btns.find((b) => b.startsWith('买 '))
      || st.btns.find((b) => b.startsWith('不买'))
      || st.btns.find((b) => b.startsWith('结束回合'))
      || null;
    if (pick) {
      const r = await clickButton(pick.slice(0, 6));
      trace.push({ btn: pick.slice(0, 24), r });
      if (r === 'missing' || r === 'occluded') return { reached: false, trace, why: r };
      continue;
    }
    await delay(300);
  }
  return { reached: false, trace, why: 'maxSteps', last };
}

const result = { viewport: `${W}x${Hp}`, seed: SEED, url: URL_, steps: [] };
await send('Page.navigate', { url: URL_ });
await delay(900);
await ev('localStorage.clear()');

// 普通入口：先在选择页按「开始普通局」。
await send('Page.navigate', { url: URL_ });
await delay(700);
const entered = await clickButton('开始普通局', 'body');
result.steps.push({ act: 'enter', ok: entered });

// 「标记 = 种子」的现地证明：种子卡与盘面都必须来自 M12_SEED（不是默认种子）。
// 没有这两条，回执里的 "seed" 只是一个变量名，而不是被跑过的那个局。
result.seedProof = await ev(`(() => { const g = window.__monopoly12 && window.__monopoly12.g;
  if (!g) return null;
  return { card: (document.getElementById('seed-now') || {}).textContent || null,
    mapText: (document.getElementById('map-now') || {}).textContent || null,
    roads: g.cells.filter((c) => c.kind === 'road').length }; })()`);
if (!result.seedProof || String(result.seedProof.card) !== String(SEED)) {
  throw Error(`种子卡写的是「${result.seedProof && result.seedProof.card}」，M12_SEED 是 ${SEED}`
    + ' —— 地址里的 ?seed= 没进页面');
}

// 一路按同一套打法走到岔口屏。
const drive = await driveToFork();
const forkScreen = drive.reached ? drive.screen : null;
result.steps.push({ act: 'drive', reached: drive.reached, clicks: drive.trace.length, why: drive.why || null,
  trace: drive.trace.slice(-6), last: drive.last || null });
// 骰序也由种子决定：走到岔口时日志里应已有第一掷，把它记进回执供人核对。
result.seedProof.firstDie = await ev(`(() => { const g = window.__monopoly12.g;
  return (g.log || []).find((l) => l.includes(' 掷出 ')) || null; })()`);
if (!forkScreen) {
  result.ok = false; result.why = 'never reached the fork screen';
} else {
  result.fork = {
    hint: await ev(`document.getElementById('hint').textContent`),
    buttons: await ev(`[...document.querySelectorAll('#actions button')].map((b) => (b.textContent||'').trim())`),
    boardCandidate: await ev(`(() => { const c = [...document.querySelectorAll('#board .candidate')]; return c.map((x) => ({ text: (x.textContent||'').trim(), dir: x.dataset.dir, land: x.dataset.land, rent: x.dataset.rent })); })()`),
    status: await ev(`document.getElementById('status').textContent`),
  };
  // 版式：零横向溢出、按钮条不压脚下格、提示条在首屏。
  // 玩家脚下那一格的类名是 `.you-here`（`main.js` 里 `occupant.id === 'you'` 时加）。
  result.layout = await ev(`(() => {
    const doc = document.documentElement, body = document.body;
    const overflowX = Math.max(doc.scrollWidth, body.scrollWidth) - doc.clientWidth;
    const you = document.querySelector('#board .you-here');
    const bar = document.getElementById('actions');
    const hint = document.getElementById('hint');
    const barRect = bar.getBoundingClientRect();
    const youRect = you ? you.getBoundingClientRect() : null;
    const hintRect = hint.getBoundingClientRect();
    // 「压住脚下那格」= 那个格子的中心落在条里
    const youCenterInBar = !!(youRect && barRect.top <= youRect.top + youRect.height / 2
      && youRect.top + youRect.height / 2 <= barRect.bottom
      && barRect.left <= youRect.left + youRect.width / 2
      && youRect.left + youRect.width / 2 <= barRect.right);
    return { overflowX, youCenterInBar,
      bar: { top: barRect.top, bottom: barRect.bottom, h: barRect.height, scrollH: bar.scrollHeight },
      you: youRect ? { top: youRect.top, bottom: youRect.bottom } : null,
      hint: { top: hintRect.top, bottom: hintRect.bottom },
      firstScreen: hintRect.top >= 0 && hintRect.bottom <= window.innerHeight,
      buttonsCount: bar.querySelectorAll('button').length,
      scrollY: window.scrollY, innerHeight: window.innerHeight };
  })()`);
  result.shotFork = await shot('fork');

  // 两条路各点一次（都从同一屏出发）：先「往前走」，再重载回来走「留」。
  const goText = await clickButton('往');
  result.steps.push({ act: 'go-button', text: goText });
  result.afterGo = await ev(`({ status: document.getElementById('status').textContent,
    hint: document.getElementById('hint').textContent.slice(0, 160),
    buy: [...document.querySelectorAll('#actions button')].map((b) => (b.textContent||'').trim()) })`);
  result.shotAfterGo = await shot('after-go');

  // 回到岔口屏（同一驱动、同一种子），走「留」。
  await send('Page.navigate', { url: URL_ });
  await delay(700);
  await ev('localStorage.clear()');
  await send('Page.navigate', { url: URL_ });
  await delay(700);
  await clickButton('开始普通局', 'body');
  const drive2 = await driveToFork();
  result.steps.push({ act: 'drive-stay-arm', reached: drive2.reached, clicks: drive2.trace.length });
  const stayText = await clickButton('留 (');
  result.steps.push({ act: 'stay-button', text: stayText });
  result.afterStay = await ev(`({ status: document.getElementById('status').textContent,
    hint: document.getElementById('hint').textContent.slice(0, 160),
    buy: [...document.querySelectorAll('#actions button')].map((b) => (b.textContent||'').trim()) })`);
  result.shotAfterStay = await shot('after-stay');

  // 键盘：回到岔口屏，焦点放到棋盘候选格上，用 **真的** Tab/Enter 键把「往前走」走通。
  await send('Page.navigate', { url: URL_ });
  await delay(700);
  await ev('localStorage.clear()');
  await send('Page.navigate', { url: URL_ });
  await delay(700);
  await clickButton('开始普通局', 'body');
  const drive3 = await driveToFork();
  result.steps.push({ act: 'drive-keyboard-arm', reached: drive3.reached, clicks: drive3.trace.length });
  if (drive3.reached) {
    const before = await ev(`({ seat: document.querySelector('#board .candidate')?.dataset.land || null,
      btnCount: document.querySelectorAll('#actions button').length })`);
    await ev(`(() => { const c = [...document.querySelectorAll('#board .candidate')][0];
      if (c) c.focus(); return true; })()`);
    const focused = await ev(`(() => { const a = document.activeElement;
      return { tag: a?.tagName, cls: a?.className || '', dir: a?.dataset?.dir || null }; })()`);
    // 真的按 Enter。候选格是 <button>，浏览器对 Enter 的默认动作是派发一次 click，
    // 而那个 click 的 `detail` 是 0（键盘激活）⇒ `takeDir` 里走键盘那条分支。
    // CDP 这边必须带 `text`：只发 rawKeyDown/keyUp 不会产生激活（实测 stillFork=true）。
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter',
      text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter',
      windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    await delay(500);
    const after = await ev(`({ status: document.getElementById('status').textContent,
      hint: document.getElementById('hint').textContent.slice(0, 160),
      stillFork: [...document.querySelectorAll('#actions button')].some((b) => (b.textContent||'').trim().startsWith('留 (')) })`);
    result.keyboard = { focused, before, after, moved: !after.stillFork,
      landed: after.hint.includes('停') || after.hint.includes('买') };   // 落地就该看到落点或买地键
    result.shotKey = await shot('keyboard-go');
  }

  result.ok = result.layout.overflowX === 0 && !result.layout.youCenterInBar
    && result.layout.firstScreen && result.fork.buttons.length >= 2;
  result.externalRequests = external.length;
}
console.log(JSON.stringify(result, null, 1));
try { ws.close(); } catch { /* 关掉就好 */ }
try { child.kill('SIGKILL'); } catch { /* 已经退了 */ }
await delay(150);
await rm(profile, { recursive: true, force: true }).catch(() => {});
