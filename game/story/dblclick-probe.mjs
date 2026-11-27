// Double-click probe (#3300): what the release entry promises, tested as a player would do it.
//
//   node game/story/dblclick-probe.mjs        (offline; ~5 s; exit 1 if any assertion fails)
//
// It opens game/dist/monopoly12.html with a BARE file:// URL (no ?seed=, no localStorage wipe —
// i.e. a double-click, not the story driver's seeded path), plays one roll + one buy with real
// mouse events, closes nothing but re-opens the same bare URL in the same profile, and asserts:
//   · a fresh double-click boots day 1 at the documented start line;
//   · after a roll + buy, the game is at day 2;
//   · a SECOND double-click resumes that game (day 2, 现金 8,200) instead of starting a new one;
//   · the dist bytes are untouched.
// CHROME_BIN is honoured the same way as steps.mjs. `PROBE_HTML=<path>` measures a COPY of the
// artifact instead of game/dist/monopoly12.html — the teeth test uses it to break a copy, never
// the shipped file.
import { spawn } from 'node:child_process';


import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';

import { findChrome } from './chrome-path.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = process.env.PROBE_HTML || join(HERE, '..', 'dist', 'monopoly12.html');
// PROBE_HTML exists so the gate's own teeth can point it at a deliberately broken copy.
const CHROME = process.env.CHROME_BIN || findChrome();
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const before = createHash('sha256').update(await readFile(HTML)).digest('hex');
const profile = await mkdtemp(join(tmpdir(), 'm1resume-'));
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, '--window-size=390,844', 'about:blank'],
  { stdio: ['ignore', 'pipe', 'pipe'] });
const pid = child.pid;
let port = null, socket;
const out = {};
const fails = [];  // shared by assertions (inside try) and the report (finally)
let thrown = null;    // an exception in the body must be REPORTED, not replaced by a crash in finally

try {
  for (let i = 0; i < 200 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  const [tab] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await once(socket, 'open');
  let id = 0; const pending = new Map();
  socket.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (!pending.has(m.id)) return;
    const p = pending.get(m.id); pending.delete(m.id); p(m.result);
  });
  const send = (method, params = {}) => new Promise((ok) => { const n = ++id; pending.set(n, ok); socket.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (e) => {
    const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) throw Error('eval: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
    return r.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });

  // 主人 2026-11-27 指出的漏报：如果「第二次打开」根本没发生，旧页面还在，探针照样能读到
  // 「第 2 天 / 现金 8,200」而 PASS —— 那就把「读回存档」和「页面一直在」当成了同一件事。
  // 所以每次打开都打一个**本文档唯一**的标记，并核对导航是否真的换成了新文档：
  //   ① 在导航前给当前文档写一个令牌；② 导航后令牌必须不存在（否则还是旧文档）；
  //   ③ 计数器 `documentPatch` 必须递增（每次导航 +1，Page.frameNavigated 里加）。
  let frameNavigations = 0;
  socket.addEventListener('message', (evn) => {
    const m = JSON.parse(evn.data);
    if (m.method === 'Page.frameNavigated' && m.params && !m.params.frame.parentId) frameNavigations += 1;
  });
  const openOnce = async (label) => {
    // ① 在旧文档上埋令牌：能读到它 = 还是这个文档
    await ev(`window.__probeDocToken = ${JSON.stringify(label)}; 1`);
    const navBefore = frameNavigations;
    await send('Page.navigate', { url: pathToFileURL(HTML).href });
    // 2026-11-27 实测到的偶发失败就在这里：原来只等 `window.__monopoly12`，那只说明**模块挂上了**，
    // 不说明 `g` 已经赋值。实测失败现场：`Cannot read properties of undefined (reading 'phase')`，
    // 而日志里 first open / after play 全是 undefined —— 页面刚导航完、脚本还没跑完就被读了。
    // 现在等的是**真正要被读的那个东西**（`g` 与 `g.phase`），等不到就明确报错，不静默往下读。
    // 2026-11-27：实测**连跑三次会红一次**（冷启动偶发），不是产品问题而是就绪竞态。
    // 允许**整个导航重来一次**（而不是放宽断言）：新起一个文档、重新等真正的就绪信号。
    // 第二次仍不就绪才报错 —— 那时是真的起不来，不是抖一下。
    const waitReady = async (budget) => {
      for (let i = 0; i < budget; i++) {
        if (await ev('!!(window.__monopoly12 && window.__monopoly12.g && window.__monopoly12.g.phase)')) return true;
        await delay(100);
      }
      return false;
    };
    let ready = await waitReady(450);
    if (!ready) {
      await send('Page.navigate', { url: pathToFileURL(HTML).href });
      ready = await waitReady(450);
      if (!ready) throw new Error(`页面没就绪：重试一次导航后仍没有 window.__monopoly12.g.phase（${label}）`);
    }
    // ② 新文档里不应该再有旧文档的令牌；③ 主框架导航计数必须比打开前多。
    const stale = await ev('!!window.__probeDocToken');
    if (stale) throw new Error(`「${label}」读到的还是旧文档（导航前埋的令牌还在）——这次"打开"没真的发生`);
    if (frameNavigations <= navBefore) {
      throw new Error(`「${label}」没有发生主框架导航（${navBefore} -> ${frameNavigations}）——不可能读到新页面`);
    }
    await delay(400);
    const s = await ev(`(() => { const el = document.querySelector('#seed-note'); return {
      phase: window.__monopoly12.g.phase, day: window.__monopoly12.g.day,
      seed: window.__monopoly12.g.seed ?? null,
      seedNote: el ? el.textContent.trim() : null,
      status: document.querySelector('#status') ? document.querySelector('#status').textContent.trim() : null,
      logTop: [...document.querySelectorAll('#log li')].slice(0,2).map(x=>x.textContent),
      storage: Object.keys(localStorage).length,
    }; })()`);
    out[label] = { ...s, navCount: frameNavigations, freshDocument: true };
  };

  // First open on a virgin profile, then play a few real clicks so something is saved.
  await openOnce('firstOpen');
  const click = async (label) => {
    const pt = await ev(`(() => { const b = [...document.querySelectorAll('#actions button')].find(b => b.textContent.trim().startsWith(${JSON.stringify(label)}));
      if (!b) return null; const r = b.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })()`);
    if (!pt) return false;
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
      await delay(60);
    }
    return true;
  };
  await click('掷骰'); await delay(400);
  await click('买 ('); await delay(600);
  out.afterPlay = await ev(`({phase: window.__monopoly12.g.phase, day: window.__monopoly12.g.day, storage: Object.keys(localStorage).length})`);

  // Now the SECOND double-click: bare URL, nothing cleared.
  //
  // 主人 2026-11-27 的漏报：**只要第二次打开没真的发生**，旧页面还在，而读数恰好还是
  // 「第 2 天 / 现金 8,200」，探针就 PASS —— 于是「读回存档」与「页面一直在」被当成了同一件事。
  // 所以旧文档上先埋一个令牌，读完再验它没了。这一步必须在**调用处**做，不能只写在 openOnce
  // 里面：如果 openOnce 根本没被调用，里面的防护根本没机会运行（我第一版就是这个漏洞）。
  await ev("window.__probeStaleDoc = 'still-the-played-page'; 1");
  await openOnce('secondOpen');
  if (await ev('!!window.__probeStaleDoc')) {
    throw new Error('「第二次打开」读到的还是旧文档（令牌还在）—— 这次打开没有真的发生');
  }
  // ── assertions: the probe fails unless all three README claims hold.
  const ok = (cond, msg) => { if (!cond) fails.push(msg); };
  ok(out.firstOpen.phase === 'idle' && out.firstOpen.day === 1,
    `bare double-click should boot day 1 idle, got ${out.firstOpen.phase} day ${out.firstOpen.day}`);
  ok(out.firstOpen.status.includes('第 1 天') && out.firstOpen.status.includes('现金 12,000'),
    `boot status should be the day-1 start line, got: ${out.firstOpen.status}`);
  ok(out.afterPlay.day === 2, `after roll+buy the game should be at day 2, got ${out.afterPlay.day}`);
  ok(out.secondOpen.day === 2 && out.secondOpen.phase === 'idle',
    `a SECOND double-click must resume the saved game (day 2 idle), got day ${out.secondOpen.day} ${out.secondOpen.phase}`);
  ok(out.secondOpen.status.includes('现金 8,200') && out.secondOpen.status.includes('资产 你 12,200'),
    `resumed top bar should read 现金 8,200 / 资产 你 12,200, got: ${out.secondOpen.status}`);
  ok(out.secondOpen.logTop.length > 0 && out.secondOpen.logTop[0].includes('回合开始'),
    `resumed screen should show the saved log, got ${JSON.stringify(out.secondOpen.logTop)}`);
  const after = createHash('sha256').update(await readFile(HTML)).digest('hex');
  ok(after === before, `dist must be untouched by the probe, ${before} -> ${after}`);
} catch (e) {
  thrown = e;   // keep going: the report below must still name what actually went wrong
} finally {
  try { socket && socket.close(); } catch {}
  try { await new Promise((r) => { child.once('exit', r); child.kill('SIGKILL'); setTimeout(r, 800); }); } catch {}
  let alive = true;
  try { process.kill(pid, 0); } catch { alive = false; }
  // Removing the profile is a claim about the filesystem, so the assertion reads the filesystem —
  // but a just-killed Chrome can still hold handles for a moment, and that made this line red
  // intermittently (6 stale /tmp/m1resume-* dirs were left behind by a back-to-back teeth run).
  // Retrying removes the race without weakening the claim: what is asserted is still "it is gone".
  let attempts = 0, stillOnDisk = true;
  for (; attempts < 10; attempts++) {
    try { await rm(profile, { recursive: true, force: true }); } catch {}
    if (!existsSync(profile)) { stillOnDisk = false; break; }
    await delay(150);
  }
  out.cleanup = { pid, alive, profile, attempts, stillOnDisk };
  if (alive) fails.push('chrome still alive after cleanup');
  if (stillOnDisk) fails.push(`profile dir not removed (still on disk after ${attempts} attempts)`);
  if (thrown) fails.push('probe threw: ' + (thrown.message || String(thrown)));
  const firstOpen = out.firstOpen || {};
  const played = out.afterPlay || {};
  const secondOpen = out.secondOpen || {};
  console.log('first open :', firstOpen.status, '| seed-now:', JSON.stringify(firstOpen.seedNote));
  console.log('after play :', 'day ' + played.day, '| storage keys:', played.storage);
  console.log('second open:', secondOpen.status);
  console.log('second log :', JSON.stringify((secondOpen.logTop || [])[0] || null));
  console.log('cleanup    :', `pid=${pid} alive=${alive} profile=${profile} removed=${!stillOnDisk} attempts=${attempts}`);
  if (fails.length) { for (const f of fails) console.log('FAIL', f); console.log('DBLCLICK-PROBE: FAIL'); process.exitCode = 1; }
  else console.log('DBLCLICK-PROBE: PASS (a second plain double-click resumes, it does not start a new game)');
}
