// Story driver: walk the real entry (game/dist/monopoly12.html) in a real browser, offline.
//
// One run = one viewport: 7 screens, one complete game (seed 1, script policy), PNGs + JSON.
// Two runs + compare.mjs = the evidence `walk.json` that README.md quotes.
//
//   node game/story/steps.mjs 390 1
//   node game/story/steps.mjs 1280 1
//   node game/story/compare.mjs
//
// Offline: http/https/ws/wss are blocked at the CDP layer and counted (`ext`).
// Every input is a mouse click or a simulated Chromium touch, hit-tested by the page,
// so this measures what a player can click, not what a script can call.
// CHROME_BIN overrides the browser path; anything else is read from the repo, nothing is written
// outside game/story/.
import { spawn } from 'node:child_process';


import { mkdtemp, writeFile, readFile, rm, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';

import { findChrome } from './chrome-path.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const W = Number(process.argv[2] ?? 390);
const SEED = String(process.argv[3] ?? 1);
const H = W === 390 ? 844 : 900;
const TAG = `${W}x${H}-seed${SEED}`;
const HTML = join(HERE, '..', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN || findChrome();
const OUT = join(HERE, 'shots');
await mkdir(OUT, { recursive: true });
const buf = await readFile(HTML);
const sha = createHash('sha256').update(buf).digest('hex');
console.log(`entry=${HTML}`);
console.log(`dist sha256=${sha} bytes=${buf.length}`);

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = await mkdtemp(join(tmpdir(), 'm1story-'));
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--disable-background-networking',
  '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile,
  `--window-size=${W},${H}`, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
const pid = child.pid;
let port = null, socket;
const ext = [];
try {
  for (let i = 0; i < 200 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  if (!port) throw Error('no devtools port');
  const [tab] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await once(socket, 'open');
  let id = 0; const pending = new Map();
  socket.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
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
  const touch = W === 390;
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: touch });
  if (touch) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });

  // Double-click semantics for a brand-new player: wipe localStorage first, then open at the seed.
  await send('Page.navigate', { url: pathToFileURL(HTML).href });
  await delay(500);
  await ev('localStorage.clear(); 1');
  await send('Page.navigate', { url: pathToFileURL(HTML).href + '?seed=' + SEED });
  // 等的是真正要被读的东西（`g.phase`），不是只等模块挂上：2026-11-27 在 dblclick-probe 上
    // 实测到过「模块已挂、`g` 还没赋值」的瞬间，读 `g.phase` 就抛 undefined。
    for (let i = 0; i < 120; i++) { if (await ev('!!(window.__monopoly12 && window.__monopoly12.g && window.__monopoly12.g.phase)')) break; await delay(100); }
  await delay(300);

  const SNAP = `(() => {
    const g = window.__monopoly12.g;
    const btns = [...document.querySelectorAll('#actions button')].map(b => ({label: b.textContent.trim(), title: b.title || ''}));
    const log = [...document.querySelectorAll('#log li')].map(li => li.textContent);
    // ── 版式（#3290）：把「按钮可点」与「棋盘可读」分开量。scrollY=0 只说明页面没被滚过，
    // 不说明屏上的东西读得到。可见带 = 视口顶 → 动作条顶；条在流里（>860px）时整屏都是可见带。
    const r1 = (el) => {
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      const b = el.getBoundingClientRect();
      const n = (x) => Math.round(x * 10) / 10;
      return {top: n(b.top), bottom: n(b.bottom), height: n(b.height), width: n(b.width), left: n(b.left), right: n(b.right)};
    };
    const vw = window.innerWidth, vh = window.innerHeight;
    const barEl = document.querySelector('#actions');
    const barPos = barEl && typeof getComputedStyle === 'function' ? getComputedStyle(barEl).position : null;
    const bar = r1(barEl);
    const bandBottom = barPos === 'fixed' && bar && bar.top > 0 ? Math.min(vh, bar.top) : vh;
    const boardEl = document.querySelector('#board');
    const board = r1(boardEl);
    const overlapH = (a, b) => (a && b ? Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) : 0);
    const boardVisPx = board ? Math.max(0, Math.min(board.bottom, bandBottom) - Math.max(board.top, 0)) : 0;
    const barCoverPx = barPos === 'fixed' ? overlapH(board, bar) : 0;
    const belowViewportPx = board ? Math.max(0, board.bottom - Math.max(vh, bandBottom)) : 0;
    // 顶栏＋hint：<=860px 是 position:sticky。scrollY=0 时它在流里、不盖棋盘；滚过才盖。
    // 量而不是假设：这条给「屏幕顶上那一段是不是压着棋盘」一个数。
    let head = null;
    const hintEl = document.querySelector('#hint');
    if (hintEl && typeof getComputedStyle === 'function') {
      for (let n = hintEl; n && n !== document.documentElement; n = n.parentElement) {
        const cs = getComputedStyle(n);
        const pos = cs && cs.position;
        if (pos === 'sticky' || pos === 'fixed') {
          const r = r1(n);
          head = {id: n.id || n.className || n.tagName.toLowerCase(), position: pos, rect: r,
            overBoardPx: Math.round(overlapH(r, board) * 10) / 10};
          break;
        }
      }
    }
    // 格子在不在带内，而不是棋盘矩形在不在：棋盘可以「矩形露 26%」却一格都读不到。
    const cells = [...document.querySelectorAll('#board .cell')];
    const cellGeom = cells.map((c) => ({row: c.dataset.row, col: c.dataset.col, r: r1(c)}));
    const centreIn = (r) => !!r && (r.top + r.height / 2) >= 0 && (r.top + r.height / 2) <= bandBottom;
    const inBandCells = cellGeom.filter((c) => centreIn(c.r));
    const rowsTotal = [...new Set(cellGeom.map((c) => c.row))];
    const rowsInBand = [...new Set(inBandCells.map((c) => c.row))];
    const btnRects = [...document.querySelectorAll('#actions button')].map((b) => ({label: b.textContent.trim(), r: r1(b)}));
    // 买地屏：盘面上没有 candidate 标记（那只给方向屏），hint 只用文字点名 (col,row)。
    // 所以「三块地能不能从首屏对照」要逐块量，不能拿棋盘矩形当答案。
    const offers = (g.phase === 'decide' && Array.isArray(g.pendingBuy) ? g.pendingBuy : []).map((o) => {
      const el = boardEl ? boardEl.querySelector('.cell[data-col="' + o.col + '"][data-row="' + o.row + '"]') : null;
      const r = r1(el);
      const cy = r ? Math.round((r.top + r.height / 2) * 10) / 10 : null;
      return {col: o.col, row: o.row, cy, inBand: cy !== null && cy >= 0 && cy <= bandBottom};
    });
    const btnOk = (b) => !!b.r && b.r.top >= 0 && b.r.bottom <= vh && b.r.left >= 0 && b.r.right <= vw;
    const candGeom = [...document.querySelectorAll('#board .cell.candidate')].map((c) => {
      const r = r1(c);
      const cy = r ? Math.round((r.top + r.height / 2) * 10) / 10 : null;
      const cx = r ? Math.round((r.left + r.width / 2) * 10) / 10 : null;
      return {dir: c.dataset.dir, cx, cy,
        inBand: cy !== null && cy >= 0 && cy <= bandBottom,
        inViewport: cy !== null && cy >= 0 && cy <= vh && cx >= 0 && cx <= vw,
        dyBarTop: bar && cy !== null ? Math.round((cy - bar.top) * 10) / 10 : null};
    });
    const logEl = document.querySelector('#log');
    const logR = r1(logEl);
    const lis = [...document.querySelectorAll('#log li')];
    const lastLi = lis.length ? r1(lis[lis.length - 1]) : null;
    // 日志窗口自己也会裁：getBoundingClientRect 对内层 li 返回的是**未裁**位置，所以
    // 「几何在带内」不等于「读得到」。滚动容器的滚动口是它的 padding box（高 clientHeight）。
    // 不加这一条，1280 的 dir 屏会被记成 in-band —— 那一行其实在窗口可视区之下（实测 159 px）。
    const logBorderTop = (logEl && typeof getComputedStyle === 'function')
      ? (parseFloat(getComputedStyle(logEl).borderTopWidth) || 0) : 0;
    const winTop = logR ? Math.round((logR.top + logBorderTop) * 10) / 10 : null;
    const winBottom = (logEl && winTop !== null) ? Math.round((winTop + logEl.clientHeight) * 10) / 10 : null;
    const win = logEl ? {
      top: winTop, bottom: winBottom,
      clientHeight: logEl.clientHeight, scrollHeight: logEl.scrollHeight,
      scrollTop: Math.round(logEl.scrollTop * 10) / 10,
      scrollMax: Math.max(0, logEl.scrollHeight - logEl.clientHeight),
      fits: logEl.scrollHeight <= logEl.clientHeight,
    } : null;
    const inWindow = (lastLi && winTop !== null && winBottom !== null)
      ? (lastLi.bottom > winTop && lastLi.top < winBottom) : null;
    const geoInBand = lastLi ? (lastLi.top >= 0 && lastLi.bottom <= bandBottom) : null;
    // 坏法要分开，因为修法不同：below-band / above-band 是整条日志卡在折线外（布局问题，滚日志窗口救不了）；
    // out-of-window / clipped-by-window 是窗口没滚到底，最新一行在自己窗口的可视区之外
    // （renderLog() 只在「新推挤 / 合并」时钉底，见 main.js:824-827）。只看 inBand 会把 1280 的 dir 屏报成好屏。
    const logMode = lastLi ? (geoInBand === false ? (lastLi.top < 0 ? 'above-band' : 'below-band')
        : (inWindow === true ? 'in-band' : (lastLi.top > winBottom ? 'clipped-by-window' : 'out-of-window'))
    ) : 'no-log';
    const layout = {
      viewport: {innerWidth: vw, innerHeight: vh},
      bar: bar ? {top: bar.top, bottom: bar.bottom, height: bar.height, position: barPos} : null,
      board,
      visibleBand: {top: 0, bottom: bandBottom},
      boardVisible: board ? {
        visiblePx: Math.round(boardVisPx * 10) / 10,
        ratio: board.height ? Math.round((boardVisPx / board.height) * 1000) / 1000 : 0,
        coveredByBarPx: Math.round(barCoverPx * 10) / 10,
        belowViewportPx: Math.round(belowViewportPx * 10) / 10,
        top: board.top, bottom: board.bottom,
      } : null,
      head,
      offers: {total: offers.length, inBandCount: offers.filter(o => o.inBand).length, cells: offers},
      boardCells: {total: cellGeom.length, centreInBand: inBandCells.length,
        rowsTotal: rowsTotal.length, rowsInBand: rowsInBand.length, rowsInBandList: rowsInBand},
      buttonsClear: {total: btnRects.length, fullCount: btnRects.filter(btnOk).length,
        failingLabels: btnRects.filter((b) => !btnOk(b)).map((b) => b.label + ' [' + (b.r ? b.r.top + '..' + b.r.bottom : 'null') + ']')},
      candidatesClear: {total: candGeom.length, inBandCount: candGeom.filter((c) => c.inBand && c.inViewport).length,
        failingDirs: candGeom.filter((c) => !(c.inBand && c.inViewport)).map((c) => c.dir + ' (cy=' + c.cy + ', cy-barTop=' + c.dyBarTop + ')'),
        cells: candGeom},
      logs: {top: logR ? logR.top : null, bottom: logR ? logR.bottom : null, count: lis.length,
        window: win,
        latest: lastLi ? {top: lastLi.top, bottom: lastLi.bottom, inBand: geoInBand,
          inWindow, visible: geoInBand === true && inWindow === true, mode: logMode} : null},
    };
    const cand = [...document.querySelectorAll('#board .cell.candidate')].map(c => ({dir: c.dataset.dir, text: c.textContent.trim(), title: c.title, land: c.dataset.land, rent: c.dataset.rent}));
    return {
      status: document.querySelector('#status').textContent.trim(),
      hint: document.querySelector('#hint').textContent.trim(),
      seedNote: document.querySelector('#seed-note').textContent.trim(),
      seedNow: document.querySelector('#seed-now').textContent.trim(),
      mapNow: document.querySelector('#map-now').textContent.trim(),
      buttons: btns,
      logLines: log,
      scrollY: Math.round(window.scrollY),
      scrollMax: document.documentElement.scrollHeight - innerHeight,
      layout,
      phase: g.phase, day: g.day, active: g.active, momentum: g.momentum,
      you: {cash: g.players[0].cash, deposit: g.players[0].deposit, seat: g.players[0].seat},
      bot: {cash: g.players[1].cash, deposit: g.players[1].deposit, seat: g.players[1].seat},
      logTotal: g.log.length, candidates: cand,
      owned: g.cells.filter(c => c.owner).map(c => ({col: c.col, row: c.row, owner: c.owner, mortgaged: !!c.mortgaged,
        title: (document.querySelector('.cell[data-col="' + c.col + '"][data-row="' + c.row + '"]') || {}).title || ''})),
      youSeatXY: [g.cells[g.players[0].seat].col, g.cells[g.players[0].seat].row],
    };
  })()`;
  const waitIdleMyTurn = async () => {
    for (let i = 0; i < 120; i++) {
      if (await ev('window.__monopoly12.g.phase === "idle" && window.__monopoly12.g.active === 0')) return true;
      await delay(100);
    }
    return false;
  };
  const steps = [];
  const take = async (step, note) => {
    await ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))');
    const s = await ev(SNAP);
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const file = `${TAG}-${String(steps.length + 1).padStart(2, '0')}-${step}.png`;
    await writeFile(join(OUT, file), Buffer.from(shot.data, 'base64'));
    steps.push({ step, screenshot: file, ...s, note });
    console.log(`[${TAG}] ${step} ${file} phase=${s.phase} day=${s.day} scrollY=${s.scrollY}/${s.scrollMax} btns=${s.buttons.length} | ${s.hint.slice(0, 60)}`);
    return s;
  };
  const mouse = async (pt, what) => {
    if (!pt || pt.err) throw Error(`click ${what}: ${pt ? pt.err : 'not found'}`);
    if (touch) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(pt.x), y: Math.round(pt.y) }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      return;
    }
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: Math.round(pt.x), y: Math.round(pt.y), button: 'left', clickCount: 1 });
    }
  };
  const clickBtn = async (needle) => {
    const pt = await ev(`(() => {
      const b = [...document.querySelectorAll('#actions button')].find(x => x.textContent.trim().includes(${JSON.stringify(needle)}));
      if (!b) return null;
      b.scrollIntoView({block:'nearest'});
      const r = b.getBoundingClientRect(); const x = r.left + r.width/2, y = r.top + r.height/2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || (hit !== b && !b.contains(hit))) return {err: 'covered at centre by ' + (hit ? (hit.id || hit.className) : 'null')};
      return {x, y, label: b.textContent.trim()};
    })()`);
    await mouse(pt, needle);
    return pt.label;
  };
  const clickCell = async (dir) => {
    const pt = await ev(`(() => {
      const c = document.querySelector('#board .cell.candidate[data-dir="' + ${JSON.stringify(dir)} + '"]');
      if (!c) return null;
      const r = c.getBoundingClientRect(); const x = r.left + r.width/2, y = r.top + r.height/2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || (hit !== c && !c.contains(hit))) return {err: 'candidate covered at centre by ' + (hit ? (hit.id || hit.className) : 'null')};
      return {x, y, text: c.textContent.trim(), title: c.title};
    })()`);
    await mouse(pt, 'cell ' + dir);
    return pt;
  };

  const actions = [];
  // #3884: the release opens on the mode choice. A first player must pick the
  // ordinary game there, so the driver does the same instead of hunting for a
  // roll button that is behind the hidden app.
  const launchPoint = await ev(`(() => {
    const button = document.getElementById('launch-normal');
    if (!button || document.getElementById('launch').hidden) return {err: 'mode choice is not visible'};
    const r = button.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
    if (document.elementFromPoint(x, y) !== button) return {err: 'ordinary mode button centre is not reachable'};
    return {x, y, label: button.textContent.trim()};
  })()`);
  if (launchPoint.label !== '开始普通局') throw Error(`expected fresh ordinary entry: ${JSON.stringify(launchPoint)}`);
  await mouse(launchPoint, launchPoint.label);
  actions.push('click ' + launchPoint.label);
  await delay(150);
  let needDir = true;
  let needDecide = true;
  let needDay2 = true;
  let pendingRent = false;
  const done = new Set();

  const boot = await take('boot', 'ordinary day 1 after choosing the mode');
  console.log('boot status:', boot.status, '| seed-now:', boot.seedNow, '| map-now:', boot.mapNow);

  await waitIdleMyTurn();
  actions.push('click ' + await clickBtn('掷骰'));
  await delay(150);
  await take('roll', 'after clicking the roll button: momentum on screen');
  if ((await ev('window.__monopoly12.g.phase')) === 'moving') { await take('dir', 'direction screen'); needDir = false; }

  let n = 0;
  const t0 = Date.now();
  while (n++ < 300 && Date.now() - t0 < 480000) {
    // Wait only during the opponent's turn (420ms per tick); act at once on my own turn.
    if (await ev('window.__monopoly12.g.active !== 0 && window.__monopoly12.g.phase !== "over"')) {
      await waitIdleMyTurn();
    }
    let s = await ev(SNAP);
    if (s.phase === 'over') break;
    if (s.phase === 'idle' && s.active === 0) {
      if (s.day >= 2 && needDay2) { await take('day2', 'a turn ended: day 2 top bar, my buttons back'); needDay2 = false; }
      if (pendingRent) { await take('rent', 'rent line names the cell, owner and amount'); pendingRent = false; }
      actions.push('click ' + await clickBtn('掷骰'));
      await delay(150); continue;
    }
    if (s.phase === 'idle') { await delay(200); continue; }
    if (s.phase === 'moving') {
      // One turn can demand several corners: keep clicking the first candidate until the phase changes.
      for (let k = 0; k < 12; k++) {
        if (s.phase !== 'moving' || s.active !== 0) break;
        if (needDir) { await take('dir', 'direction screen'); needDir = false; }
        const d0 = s.candidates[0];
        if (!d0) throw Error('moving without candidates');
        const got0 = await clickCell(d0.dir);
        actions.push(`click cell ${d0.dir} [${got0.text}] title=${got0.title}`);
        await delay(120);
        s = await ev(SNAP);
      }
      if (s.phase === 'decide' && needDecide) { await take('decide', 'stop screen: buy or not'); needDecide = false; }
      continue;
    }
    if (s.phase === 'decide') {
      if (needDecide) { await take('decide', 'stop screen: buy or not'); needDecide = false; }
      const buy = s.buttons.find((b) => b.label.startsWith('买 ('));
      const end = s.buttons.find((b) => b.label.startsWith('结束回合'));
      const label = buy ? await clickBtn('买 (') : end ? await clickBtn('结束回合') : await clickBtn('不买');
      actions.push('click ' + label);
      await delay(150);
      const after = await ev(SNAP);
      if (after.phase === 'over') break;
      const fresh = after.logLines.filter((l) => !s.logLines.includes(l));
      if (!done.has('rent') && fresh.some((l) => l.includes('租金') || l.includes('的存款 +'))) {
        pendingRent = true; done.add('rent');
      }
      continue;
    }
    await delay(150);
  }
  const last = await take('last', 'last screen reached');
  if (last.phase !== 'over' || last.day !== 61) throw Error(`expected end of 60 days, got ${last.phase} on day ${last.day}`);
  if (ext.length) throw Error(`unexpected external requests: ${JSON.stringify(ext)}`);
  // 跑完再核一次产物：驱动只读 dist，但「只读」要靠这条读数证明，不能靠注释。
  const buf2 = await readFile(HTML);
  const shaAfter = createHash('sha256').update(buf2).digest('hex');
  const distSame = shaAfter === sha && buf2.length === buf.length;
  await writeFile(join(HERE, `${TAG}.json`), JSON.stringify({ sha, shaAfter, distSame, distBytes: buf.length, viewport: [W, H], seed: SEED, ext, actions, steps }, null, 2) + '\n');
  console.log(`ext requests (non file:) = ${ext.length} ${JSON.stringify(ext.slice(0, 5))}`);
  const fin = await ev('({phase: window.__monopoly12.g.phase, day: window.__monopoly12.g.day})');
  console.log(`steps=${steps.length} actions=${actions.length} end phase=${fin.phase} day=${fin.day}`);
  console.log(`dist after run sha256=${shaAfter} bytes=${buf2.length} unchanged=${distSame}`);
} finally {
  try { socket?.close(); } catch {}
  if (child.exitCode === null) { child.kill('SIGTERM'); await Promise.race([once(child, 'exit'), delay(3000)]); }
  if (child.exitCode === null) child.kill('SIGKILL');
  const removed = await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 }).then(() => true, () => false);
  let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
  console.log(`cleanup: pid=${pid} alive=${alive} port=${port} profile=${profile} removed=${removed} exitCode=${child.exitCode}`);
}
