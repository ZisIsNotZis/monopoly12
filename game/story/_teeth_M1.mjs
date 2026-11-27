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

const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = process.env.PROBE_HTML || join(HERE, '..', 'dist', 'monopoly12.html');
// PROBE_HTML exists so the gate's own teeth can point it at a deliberately broken copy.
const CHROME = process.env.CHROME_BIN || '/home/z/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome';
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

  const openOnce = async (label) => {
    await send('Page.navigate', { url: pathToFileURL(HTML).href });
    for (let i = 0; i < 80; i++) { if (await ev('!!window.__monopoly12')) break; await delay(100); }
    await delay(400);
    const s = await ev(`(() => { const el = document.querySelector('#seed-note'); return {
      phase: window.__monopoly12.g.phase, day: window.__monopoly12.g.day,
      seed: window.__monopoly12.g.seed ?? null,
      seedNote: el ? el.textContent.trim() : null,
      status: document.querySelector('#status') ? document.querySelector('#status').textContent.trim() : null,
      logTop: [...document.querySelectorAll('#log li')].slice(0,2).map(x=>x.textContent),
      storage: Object.keys(localStorage).length,
    }; })()`);
    out[label] = s;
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
  await ev('localStorage.clear(); 1');
  await openOnce('secondOpen');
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
