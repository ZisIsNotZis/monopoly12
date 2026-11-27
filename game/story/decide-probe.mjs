// Decide-screen probe: the buy screen's three offers, their board badges, and a real click that buys.
//
//   node game/story/decide-probe.mjs            # both viewports (390x844 then 1280x900)
//   node game/story/decide-probe.mjs 390        # one viewport
//
// Why this file exists next to `steps.mjs`: `steps.mjs` walks a whole game, so it buys through the
// **action bar** button. The #3296 claim README.md makes is narrower and stronger — "on the buy
// screen each of the three offered lots carries a badge on the board, and clicking a badge buys
// that lot through the same `buy()` + `finishPlayerTurn()` path as the button" — and a player who
// only ever reads the action bar never exercises it. So: stop on the first buy screen of seed 1,
// measure it, then click badge ② with a real mouse event.
//
// Every assertion reads a **value off the page**. The single exception is the log line, which is
// the observable output the player reads.
//
// What this probe deliberately does NOT claim (measured, so the docs must not overstate):
//   · badges are NOT in `pendingBuy` order — the badge index carries the order, the DOM is row-major
//     (observed ③(5,2) · ①(6,3) · ②(5,4)); the number is what maps a badge to its offer row;
//   · at 390×844 the whole board fits the visible band; at 1280×900 it does not (587.8 / 678 px);
//   · `#hint` keeps the `buy-capped` class at both widths — the cap is a CSS effect (media query),
//     so the class being present at >860px is correct, not a bug.
//
// Exit code: 0 = all assertions hold, 1 = some failed, 2 = harness trouble.
// Offline: http/https/ws/wss blocked at the CDP layer and counted. Nothing is written outside
// `game/story/`. CHROME_BIN overrides the browser path.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';

const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = join(HERE, '..', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN || '/home/z/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome';
const WANT = process.argv[2] ? [Number(process.argv[2])] : [390, 1280];
const SEED = '1';
const BUDGET_MS = 120000; // per viewport; the wait loops below check it
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

const buf0 = await readFile(HTML);
const distBefore = { sha256: sha256(buf0), bytes: buf0.length };

// The page-side snapshot: one expression, so every field is read in the same frame.
const SNAP = `(() => {
  const g = window.__monopoly12.g;
  const n1 = (x) => Math.round(x * 10) / 10;
  const r = (el) => {
    const b = el.getBoundingClientRect();
    return {top: n1(b.top), bottom: n1(b.bottom), height: n1(b.height), width: n1(b.width), left: n1(b.left), right: n1(b.right)};
  };
  const vh = window.innerHeight;
  const barEl = document.querySelector('#actions');
  const barPos = getComputedStyle(barEl).position;
  const bar = r(barEl);
  const bandBottom = barPos === 'fixed' && bar.top > 0 ? Math.min(vh, bar.top) : vh;

  const cells = [...document.querySelectorAll('#board .cell')];
  const badges = cells.filter((c) => c.classList.contains('buyable')).map((c) => ({
    col: Number(c.dataset.col), row: Number(c.dataset.row), idx: Number(c.dataset.buy),
    badge: c.textContent.trim(), tabIndex: c.tabIndex, title: c.title || '',
  }));
  const tabStops = cells.filter((c) => c.tabIndex === 0).length;

  const offers = (g.pendingBuy || []).map((p) => {
    const c = cells.find((x) => Number(x.dataset.col) === p.col && Number(x.dataset.row) === p.row);
    const b = c ? r(c) : null;
    const cy = b ? n1((b.top + b.bottom) / 2) : null;
    return { col: p.col, row: p.row, cy, inBand: b ? (b.top + b.bottom) / 2 <= bandBottom : false };
  });

  const boardEl = document.querySelector('#board');
  const board = r(boardEl);
  const boardVisiblePx = n1(Math.max(0, Math.min(board.bottom, bandBottom) - Math.max(board.top, 0)));

  const hintEl = document.querySelector('#hint');
  hintEl.scrollTop = 0;
  const cs = getComputedStyle(hintEl);
  const hb = hintEl.getBoundingClientRect();
  const nodes = [];
  const tw = document.createTreeWalker(hintEl, NodeFilter.SHOW_TEXT);
  while (tw.nextNode()) nodes.push(tw.currentNode);
  const at = (needle) => {
    for (const n of nodes) {
      const i = n.data.indexOf(needle);
      if (i >= 0) {
        const range = document.createRange();
        range.setStart(n, i); range.setEnd(n, i + needle.length);
        const b = range.getBoundingClientRect();
        return { needle, top: n1(b.top - hb.top), bottom: n1(b.bottom - hb.top), inBox: n1(b.bottom - hb.top) <= hintEl.clientHeight };
      }
    }
    return { needle, missing: true };
  };

  return {
    phase: g.phase, day: g.day, cash: g.players[0].cash, myId: g.players[0].id,
    pendingBuy: (g.pendingBuy || []).map((p) => ({ col: p.col, row: p.row })),
    actionLabels: [...document.querySelectorAll('#actions button')].map((b) => b.textContent.trim()),
    badges, tabStops, offers, boardVisiblePx, boardRect: board, bandBottom: n1(bandBottom), barPos, bar,
    hint: {
      hasCapClass: hintEl.classList.contains('buy-capped'),
      maxHeight: cs.maxHeight, overflowY: cs.overflowY,
      clientHeight: hintEl.clientHeight, scrollHeight: hintEl.scrollHeight,
      needScrollPx: Math.max(0, hintEl.scrollHeight - hintEl.clientHeight),
      sentences: ['这一次买地的账', '这一屏列了 3 块', '【流动性】', '【回本】', '（「预计可收租 N 次」'].map(at),
    },
    logLines: [...document.querySelectorAll('#log li')].map((li) => li.textContent),
  };
})()`;

const AFTER = (col, row) => `(() => {
  const g = window.__monopoly12.g;
  const c = g.cells.find((x) => x.col === ${col} && x.row === ${row});
  return {
    phase: g.phase, cash: g.players[0].cash, myId: g.players[0].id,
    ownerIsMine: c ? c.owner === g.players[0].id : null, owner: c ? c.owner : null,
    pendingBuy: Array.isArray(g.pendingBuy) ? g.pendingBuy.length : null,
    buyableCount: document.querySelectorAll('#board .cell.buyable').length,
    hintCapped: document.querySelector('#hint').classList.contains('buy-capped'),
    logLines: [...document.querySelectorAll('#log li')].map((li) => li.textContent),
  };
})()`;

// The page-side expressions live inside template strings, so `node --check` cannot see a bracket
// error in them — the first version of this file shipped one and paid for a browser before failing.
// Compile them here: a syntax error then costs nothing and starts no browser.
for (const [name, src] of [['SNAP', SNAP], ['AFTER', AFTER(5, 4)]]) {
  try {
    new Function('window', 'document', 'NodeFilter', 'return ' + src);
  } catch (e) {
    console.error(`${name} does not compile (page-side expression); no browser was started:\n  ${e.message}`);
    process.exit(2);
  }
}

async function probe(W) {
  const H = W === 390 ? 844 : 900;
  const t0 = Date.now();
  const profile = await mkdtemp(join(tmpdir(), 'm12decide-'));
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    `--window-size=${W},${H}`, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const pid = child.pid;
  let port = null;
  let socket = null;
  const ext = [];
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  let run = null;
  let cleanup = null;
  try {
    for (let i = 0; i < 200 && !port; i++) {
      try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
      catch { await delay(50); }
    }
    if (!port) throw Error('no devtools port');
    const [tab] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(tab.webSocketDebuggerUrl);
    await once(socket, 'open');
    let id = 0;
    const pending = new Map();
    socket.addEventListener('message', (msg) => {
      const m = JSON.parse(msg.data);
      if (m.method === 'Network.requestWillBeSent' && !/^(file|data|blob):/.test(m.params.request.url)) ext.push(m.params.request.url);
      if (!pending.has(m.id)) return;
      const { ok, no } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) no(Error(m.error.message)); else ok(m.result);
    });
    const send = (method, params = {}) => new Promise((ok, no) => {
      const n = ++id;
      pending.set(n, { ok, no });
      socket.send(JSON.stringify({ id: n, method, params }));
    });
    const ev = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw Error('eval: ' + (exceptionDetails.exception?.description || exceptionDetails.text));
      return result.value;
    };
    const mouse = async (pt, what) => {
      if (!pt || pt.err) throw Error(`click ${what}: ${pt ? pt.err : 'not found'}`);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x: Math.round(pt.x), y: Math.round(pt.y), button: 'left', clickCount: 1 });
      }
    };

    await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');
    await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });

    // Double-click semantics for a new player: wipe the save, then open at the seed.
    await send('Page.navigate', { url: pathToFileURL(HTML).href });
    await delay(500);
    await ev('localStorage.clear(); 1');
    await send('Page.navigate', { url: pathToFileURL(HTML).href + '?seed=' + SEED });
    // 等的是真正要被读的东西（`g.phase`），不是只等模块挂上：2026-11-27 在 dblclick-probe 上
    // 实测到过「模块已挂、`g` 还没赋值」的瞬间，读 `g.phase` 就抛 undefined。
    for (let i = 0; i < 120; i++) { if (await ev('!!(window.__monopoly12 && window.__monopoly12.g && window.__monopoly12.g.phase)')) break; await delay(100); }
    await delay(300);

    // Reach the buy screen the way a player does: press `掷骰` with a real mouse event.
    const rollPt = await ev(`(() => {
      const b = [...document.querySelectorAll('#actions button')].find((x) => x.textContent.trim().startsWith('掷骰'));
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return {x: r.left + r.width / 2, y: r.top + r.height / 2};
    })()`);
    await mouse(rollPt, '掷骰');
    for (let i = 0; i < 100; i++) {
      const s = await ev('({phase: window.__monopoly12.g.phase, active: window.__monopoly12.g.active})');
      if (s.active === 0 && s.phase === 'decide') break;
      if (Date.now() - t0 > BUDGET_MS) throw Error('budget: never reached the buy screen (phase=' + s.phase + ')');
      await delay(100);
    }
    await delay(150);

    const before = await ev(SNAP);
    const capExpected = W <= 860;

    check('reached the buy screen with three offers',
      before.phase === 'decide' && before.pendingBuy.length === 3,
      { phase: before.phase, pendingBuy: before.pendingBuy.map((p) => `${p.col},${p.row}`) });

    // Badges are DOM order (row-major), not `pendingBuy` order. What must hold is the *set*: every
    // offered lot is marked and nothing else is.
    const badgeKeys = before.badges.map((b) => `${b.col},${b.row}`).sort();
    const offerKeys = before.pendingBuy.map((p) => `${p.col},${p.row}`).sort();
    check('exactly the offered lots carry a badge (set equality, any DOM order)',
      JSON.stringify(badgeKeys) === JSON.stringify(offerKeys),
      { badges: badgeKeys, offers: offerKeys });
    check('each badge number maps to the offer row with that number',
      before.badges.every((b) => {
        const p = before.pendingBuy[b.idx - 1];
        return !!p && b.col === p.col && b.row === p.row;
      }),
      before.badges.map((b) => `${b.badge}(${b.col},${b.row})=offer#${b.idx}`));
    check('badge glyphs are ①②③ in number order (not bare dots)',
      JSON.stringify([...before.badges].sort((a, b) => a.idx - b.idx).map((b) => b.badge)) === JSON.stringify(['①', '②', '③']),
      before.badges.map((b) => b.badge));
    check('the badge cells are the only Tab stops on the board',
      before.tabStops === before.badges.length && before.badges.every((b) => b.tabIndex === 0),
      { tabStops: before.tabStops, badges: before.badges.length });
    check('all three offers fall inside the visible band',
      before.offers.every((o) => o.inBand),
      { offers: before.offers.map((o) => `${o.col},${o.row}@${o.cy}`), bandBottom: before.bandBottom });

    // Board coverage differs by width, and both readings are honest facts the docs must reflect.
    check(capExpected
      ? 'at 390×844 the whole board is in the visible band'
      : 'at 1280×900 the board runs past the fold (and the docs say so)',
      capExpected
        ? before.boardVisiblePx >= before.boardRect.height - 0.1
        : before.boardVisiblePx < before.boardRect.height,
      { visiblePx: before.boardVisiblePx, height: before.boardRect.height, top: before.boardRect.top, bottom: before.boardRect.bottom });

    // The `buy-capped` class is added on every buy screen; its *effect* is inside a media query,
    // so at >860px the class is present while max-height stays none. Assert the effect.
    check('the hint cap takes effect only below 860px',
      capExpected
        ? (before.hint.hasCapClass && before.hint.maxHeight === '240px'
           && before.hint.overflowY === 'auto' && before.hint.clientHeight <= 240)
        : (before.hint.maxHeight === 'none' && before.hint.overflowY === 'visible'),
      { hasCapClass: before.hint.hasCapClass, maxHeight: before.hint.maxHeight, overflowY: before.hint.overflowY, clientHeight: before.hint.clientHeight });

    const loadBearing = ['这一次买地的账', '这一屏列了 3 块', '【流动性】', '【回本】'];
    if (capExpected) {
      check('those four sentences are readable at scrollTop=0 inside the capped box',
        before.hint.sentences.filter((s) => loadBearing.includes(s.needle)).every((s) => s.inBox === true),
        before.hint.sentences.map((s) => `${s.needle}@${s.top}${s.inBox ? '' : '(needs scroll)'}`));
      const footnote = before.hint.sentences.find((s) => s.needle === '（「预计可收租 N 次」');
      check('the footnote is honestly below the box (the docs say it needs a scroll)',
        !!footnote && footnote.inBox === false,
        { footnoteTop: footnote ? footnote.top : null, boxHeight: before.hint.clientHeight, needScrollPx: before.hint.needScrollPx });
    } else {
      check('at >860px nothing is clipped: every sentence is in view without scrolling',
        before.hint.sentences.every((s) => s.inBox === true),
        before.hint.sentences.map((s) => `${s.needle}@${s.top}`));
    }

    // The claim itself: a real mouse click on badge ② buys that lot.
    const target = before.badges.find((b) => b.idx === 2);
    const pt = await ev(`(() => {
      const c = document.querySelector('.cell.buyable[data-buy="2"]');
      if (!c) return null;
      const r = c.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || (hit !== c && !c.contains(hit))) return {err: 'badge covered at its centre by ' + (hit ? (hit.id || hit.className) : 'null')};
      return {x, y};
    })()`);
    await mouse(pt, 'badge ②');
    await delay(250);

    const after = await ev(AFTER(target.col, target.row));
    const newLines = after.logLines.filter((l) => !before.logLines.includes(l));
    const bought = newLines.find((l) => l.includes(`你 买下 (${target.col},${target.row})`));
    // The engine logs raw digits (`engine.js` buy(): `付 ${cost}，剩现金 ${p.cash}`), so the
    // expectation must not add thousands separators — that is the product's format, not a nicety.
    const cashLeft = String(before.cash - 4000);
    check('clicking badge ② buys that lot (the log names the cell, the price and the cash left)',
      !!bought && bought.includes('付 4000') && bought.includes(cashLeft),
      bought || newLines.slice(-3));
    check('…and it is the same buy path: cash drops by 4,000 and the lot becomes yours',
      after.cash === before.cash - 4000 && after.ownerIsMine === true,
      { cashBefore: before.cash, cashAfter: after.cash, owner: after.owner, myId: after.myId });
    check('…and the screen leaves the buy phase with badges cleared',
      after.phase !== 'decide' && after.pendingBuy === null && after.buyableCount === 0,
      { phase: after.phase, pendingBuy: after.pendingBuy, buyableCount: after.buyableCount });

    const buf1 = await readFile(HTML);
    await writeFile(join(HERE, `decide-probe-${W}x${H}.json`), JSON.stringify({
      entry: 'game/dist/monopoly12.html (file://, offline; http/https/ws/wss blocked)',
      seed: Number(SEED), viewport: [W, H],
      dist_before: distBefore, dist_after: { sha256: sha256(buf1), bytes: buf1.length },
      external_requests: ext, before, after, checks,
    }, null, 2) + '\n');
    run = { W, H, checks, ext };
  } finally {
    // Cleanup is proven, not assumed: an exit code is not evidence (the CDP socket can be gone
    // while the browser process is still alive).
    try { socket?.close(); } catch { /* already closed */ }
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
    await delay(400);
    let alive = true;
    try { process.kill(pid, 0); } catch { alive = false; }
    if (alive) { try { child.kill('SIGKILL'); } catch { /* raced */ } await delay(200); }
    let removed = true;
    try { await rm(profile, { recursive: true, force: true }); } catch { removed = false; }
    cleanup = { pid, alive, profile, removed };
    console.log(`cleanup: pid=${pid} alive=${alive} profile=${profile} removed=${removed}`);
  }
  return { run, cleanup };
}

const results = [];
for (const W of WANT) results.push(await probe(W));

let bad = 0;
for (const { run, cleanup } of results) {
  console.log(`\n== ${run.W}x${run.H}  external requests: ${run.ext.length}  cleanup pid=${cleanup.pid} alive=${cleanup.alive} profileRemoved=${cleanup.removed}`);
  for (const c of run.checks) {
    if (!c.ok) bad++;
    console.log(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name}${c.ok ? '' : '  ' + JSON.stringify(c.detail).slice(0, 300)}`);
  }
}

const bufAfter = await readFile(HTML);
const same = sha256(bufAfter) === distBefore.sha256 && bufAfter.length === distBefore.bytes;
console.log(`\ndist ${same ? 'unchanged' : 'CHANGED'} by the probe: ${bufAfter.length} B / ${sha256(bufAfter).slice(0, 12)}…`);
if (!same) bad++;
console.log(`\n${bad === 0 ? 'DECIDE-PROBE: PASS' : `DECIDE-PROBE: FAIL (${bad})`}  (${results.reduce((a, r) => a + r.run.checks.length, 0)} assertions; JSON beside this script)`);
process.exit(bad === 0 ? 0 : 1);
