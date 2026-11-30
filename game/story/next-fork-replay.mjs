// Standalone CDP replay. Copy next to chrome-path.mjs in game/story/.
// node game/story/next-fork-replay.mjs --seed N --direction 南 --compare-manual --out "$TMPDIR/m12.json"
// Old artifact: --arm baseline --html /path/to/monopoly12.html
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { findChrome } from './chrome-path.mjs';

const help = `Usage: node next-fork-replay.mjs [--seed 5] [--width 390] [--height 844]
  [--html ../dist/monopoly12.html] [--arm both|direction|stay|baseline]
  [--direction 北] [--day N] [--occurrence 1] [--stay-label 留在]
  [--follow 2:北|policy] [--record-days 1,2,13] [--direction-only]
  [--max-buys N] [--manual | --compare-manual] [--out .tmp/replay.json]
Default: fork at the first screen offering movement and 留在, select the first
printed direction unless --direction is set, and prefer 结束并掷骰. --day filters
eligible screens, then --occurrence selects among those. With --arm both the
pre-choice states must match and the immediate results must differ.
--follow fixes the direction on the specified subsequent day(s), when asked;
--follow policy prefers current facing, then left, right, back (botPlan order).
--record-days captures settlement and the next player screen. --direction-only
lets the single direction arm target a screen without an offered stay action.
--max-buys N (default unlimited) counts real buy-button clicks, not offers.
--compare-manual replays the direction arm with two separate clicks; compare
terminal state and action accounting on the same HTML. --arm baseline is the
explicit no-fork, manual-only control for an older HTML. JSON goes to stdout
unless --out is provided. Optional screenshots: --shots /existing/directory.`;
const opts = Object.create(null);
const flags = new Set(['manual', 'compare-manual', 'direction-only']);
const values = new Set(['seed', 'width', 'height', 'html', 'arm', 'direction', 'day', 'occurrence', 'stay-label', 'out', 'shots', 'follow', 'record-days', 'max-buys']);
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg === '--help') { console.log(help); process.exit(0); }
  const k = arg.startsWith('--') && arg.slice(2);
  if (flags.has(k)) opts[k] = true;
  else if (values.has(k) && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')) opts[k] = process.argv[++i];
  else throw Error(`Unknown/incomplete option: ${arg}\n${help}`);
}
function integer(k, d, min, max) {
  const n = Number(opts[k] ?? d);
  assert(Number.isInteger(n) && n >= min && n <= max, `--${k} must be an integer ${min}–${max}`);
  return n;
}
const seed = integer('seed', 5, 1, 0xffffffff);
const maxBuys = opts['max-buys'] === undefined ? Infinity : integer('max-buys', null, 0, 1000);
const width = integer('width', 390, 320, 3000);
const height = integer('height', width <= 860 ? 844 : 900, 480, 3000);
const day = opts.day ? integer('day', null, 1, 60) : null;
const occurrence = integer('occurrence', 1, 1, 100);
const armMode = opts.arm ?? 'both';
assert(['both', 'direction', 'stay', 'baseline'].includes(armMode), help);
assert(!opts['compare-manual'] || (!opts.manual && ['both', 'direction'].includes(armMode)), '--compare-manual requires auto direction/both');
const html = opts.html ? resolve(opts.html) : fileURLToPath(new URL('../dist/monopoly12.html', import.meta.url));
const url = pathToFileURL(html);
url.searchParams.set('seed', seed);
const stayLabel = opts['stay-label'] ?? '留在';
const follow = new Map((opts.follow ?? '').split(',').filter(x => x && x !== 'policy').map(x => {
  const m = x.match(/^(\d+):([东西南北])$/);
  assert(m && +m[1] >= 1 && +m[1] <= 60, '--follow expects policy or day:方向, separated by commas');
  return [+m[1], m[2]];
}));
const followPolicy = (opts.follow ?? '').split(',').includes('policy');
const LEFT = { 东: '北', 北: '西', 西: '南', 南: '东' };
const RIGHT = { 东: '南', 南: '西', 西: '北', 北: '东' };
const BACK = { 东: '西', 南: '北', 西: '东', 北: '南' };
const recordDays = new Set((opts['record-days'] ?? '').split(',').filter(Boolean).map(x => {
  assert(/^\d+$/.test(x) && +x >= 1 && +x <= 60, '--record-days expects days 1–60 separated by commas');
  return +x;
}));
assert(!opts['direction-only'] || armMode === 'direction', '--direction-only is only valid for --arm direction');
const chrome = findChrome();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const artifact = await readFile(html);
const delay = ms => new Promise(r => setTimeout(r, ms));
const digest = state => ({ phase: state.phase, day: state.day, active: state.active, turn: state.turn,
  momentum: state.momentum, lastRoll: state.lastRoll, rng: state.rng, players: state.players,
  owned: state.owned, logSeq: state.logSeq, log: state.log });

// The game bridge is used only for reads and accounting. All decisions are
// selected from the rendered DOM; no engine calls, storage changes, or hooks.
const snap = page => page(() => {
  const g = window.__monopoly12?.g;
  if (!g) return null;
  const coord = seat => [g.cells[seat]?.col, g.cells[seat]?.row];
  const describe = (el, selector, index) => ({ selector, index, label: el.textContent.trim(), title: el.title || '',
    disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true',
    dir: el.dataset.dir || null, land: el.dataset.land || null, rent: el.dataset.rent || null,
    xy: el.dataset.col == null || el.dataset.row == null ? null : [Number(el.dataset.col), Number(el.dataset.row)] });
  const items = selector => Array.from(document.querySelectorAll(selector), (el, i) => describe(el, selector, i));
  return { seed: document.querySelector('#seed-now')?.textContent.trim(), map: document.querySelector('#map-now')?.textContent.trim(),
    status: document.querySelector('#status')?.textContent.trim(), hint: document.querySelector('#hint')?.textContent.trim(),
    phase: g.phase, day: g.day, active: g.active, turn: g.turn, momentum: g.momentum,
    lastRoll: g.lastRoll ?? null, rng: g.rng, logSeq: g.logSeq, log: g.log,
    printedLog: Array.from(document.querySelectorAll('#log li'), el => el.textContent.trim()),
    players: g.players.map(p => ({ xy: coord(p.seat), facing: p.facing, cash: p.cash, deposit: p.deposit, bankrupt: p.bankrupt })),
    owned: g.cells.filter(c => c.owner).map(c => ({ xy: [c.col, c.row], owner: c.owner, mortgaged: !!c.mortgaged })),
    directions: items('#board .cell.candidate[data-dir]'), buttons: items('#actions button') };
});

function buttons(s, prefix) {
  return s.buttons.filter(b => !b.disabled && b.label.startsWith(prefix));
}
function buyButton(s) {
  return s.buttons.find(b => {
    const m = b.label.match(/^买\s*\((\d+)\s*,\s*(\d+)\)\s*[—–-]\s*([\d,]+)/);
    return m && !b.disabled && Number(m[3].replaceAll(',', '')) <= s.players[0].cash;
  });
}

async function run(arm, manual) {
  const profile = await mkdtemp(join(tmpdir(), 'm12-next-'));
  const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--disable-background-networking',
    '--disable-component-update', '--no-first-run', '--no-default-browser-check',
    '--proxy-server=http://127.0.0.1:1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore'] });
  let spawnError;
  proc.on('error', err => { spawnError = err; });
  let ws, result;
  let seq = 0;
  const pending = new Map(), ext = new Set();
  let blockFailure;
  const send = (method, params = {}) => new Promise((ok, fail) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); fail(Error(`CDP timeout: ${method}`)); }, 8000);
    pending.set(id, m => { clearTimeout(timer); m.error ? fail(Error(`${method}: ${m.error.message}`)) : ok(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  try {
    let port;
    for (let i = 0; i < 200 && !port; i++) {
      if (spawnError || proc.exitCode !== null) throw spawnError || Error(`Chrome exited: ${proc.exitCode}`);
      port = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').then(s => Number(s.split('\n')[0]), () => null);
      if (!port) await delay(50);
    }
    assert(port, 'Chrome devtools port missing');
    const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
    ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
    await once(ws, 'open', { signal: AbortSignal.timeout(5000) });
    const local = /^(file|data|blob):/;
    ws.onmessage = ({data}) => {
      const m = JSON.parse(data);
      if (m.method === 'Network.requestWillBeSent' && !local.test(m.params.request.url)) ext.add(m.params.request.url);
      if (m.method === 'Fetch.requestPaused') {
        const { requestId, request } = m.params;
        const allow = local.test(request.url);
        if (!allow) ext.add(request.url);
        (allow ? send('Fetch.continueRequest', { requestId })
          : send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })).catch(e => { blockFailure = e; });
      }
      if (pending.has(m.id)) { const cb = pending.get(m.id); pending.delete(m.id); cb(m); }
    };
    const page = async (fn, ...args) => {
      const expression = `(${fn.toString()})(...${JSON.stringify(args)})`;
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      if (blockFailure) throw blockFailure;
      return r.result.value;
    };
    const click = async ({ x, y }) => {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      }
    };
    await send('Page.enable');
    await send('Network.enable');
    await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);
    const nav = await send('Page.navigate', { url: url.href });
    assert(!nav.errorText, nav.errorText);
    let launch;
    while (!launch && elapsed() < 12000) {
      launch = await page(() => {
        const el = document.getElementById('launch-normal');
        if (!el || el.disabled || !el.getClientRects().length) return null;
        const box = el.getBoundingClientRect();
        const x = Math.round(box.left + box.width / 2), y = Math.round(box.top + box.height / 2);
        return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
      });
      if (!launch) await delay(50);
    }
    assert(launch, 'ordinary-game button was not visible after navigation');
    await click(launch);
    let state;
    while (elapsed() < 12000) {
      state = await snap(page);
      if (state?.seed === String(seed)) break;
      await delay(50);
    }
    assert.equal(state?.seed, String(seed), 'seed did not boot');
    assert.equal(state?.day, 1, 'not a fresh game');
    const boot = state, readyMs = elapsed(), clicks = [];
    let seen = 0, fork = null, lastScroll = null;
    const windows = [], capturedNext = new Set();
    const capture = async mark => {
      if (!opts.shots) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(join(opts.shots, `${arm}-${manual ? 'manual' : 'auto'}-${mark}.png`), Buffer.from(data, 'base64'));
    };
    while (state.phase !== 'over' && elapsed() < 150000 && clicks.length < 350) {
      if (state.active !== 0) { await delay(40); state = await snap(page); continue; }
      if (recordDays.has(state.day - 1) && !capturedNext.has(state.day - 1)) {
        capturedNext.add(state.day - 1);
        windows.push({ day: state.day - 1, mark: 'next-player-screen', afterClick: clicks.length, state });
        await capture(`day${state.day - 1}-next-player-screen`);
      }
      let target, kind, chooseFork = false;
      if (state.phase === 'idle') { target = buttons(state, '掷骰')[0]; kind = 'roll'; }
      else if (state.phase === 'moving') {
        const stays = buttons(state, stayLabel);
        if (arm !== 'baseline' && !fork && (stays.length || opts['direction-only']) && state.directions.length && (day === null || state.day === day)) {
          seen++;
          chooseFork = seen === occurrence;
        }
        const policy = followPolicy && state.directions.length
          ? [state.players[0].facing, LEFT[state.players[0].facing], RIGHT[state.players[0].facing], BACK[state.players[0].facing]]
            .map(d => state.directions.find(x => x.dir === d)).find(Boolean) : null;
        const wanted = (chooseFork ? opts.direction : null) ?? follow.get(state.day) ?? policy?.dir;
        const dir = wanted ? state.directions.find(d => d.dir === wanted) : state.directions[0];
        if (chooseFork) {
          assert(dir, `指定方向 ${wanted} 不在岔口: ${state.directions.map(d => d.dir).join(',')}`);
          assert(opts['direction-only'] || stays.length === 1, 'missing or ambiguous stay control');
          fork = { atClick: clicks.length + 1, before: state, alternatives: { direction: dir, stay: stays[0] ?? null } };
          await capture('before');
        }
        const stay = chooseFork && arm === 'stay';
        if (!stay && wanted) assert(dir, `第 ${state.day} 天指定方向 ${wanted} 不在岔口: ${state.directions.map(d => d.dir).join(',')}`);
        target = stay ? stays[0] : dir;
        kind = stay ? 'stay' : 'direction';
      } else if (state.phase === 'decide') {
        const buy = buyButton(state);
        const canBuy = clicks.filter(c => c.kind === 'buy').length < maxBuys;
        const queue = !manual && buttons(state, '结束并掷骰')[0];
        const no = buttons(state, '不买')[0];
        if (buy && canBuy) { target = buy; kind = 'buy'; }
        else if (queue) { target = queue; kind = 'continue'; }
        else if (no) { target = no; kind = 'decline'; }
        else { target = buttons(state, '结束回合')[0]; kind = 'end'; }
      }
      assert(target, `no clickable ${kind || ''} at ${state.day}/${state.phase}: ${state.buttons.map(b => b.label).join(' / ')}`);
      // Scroll only a real DOM element into view (no game-state write). Recheck
      // semantic identity and the *rounded* point Chromium is sent.
      const hit = await page(t => {
        const el = document.querySelectorAll(t.selector)[t.index];
        if (!el || el.textContent.trim() !== t.label || (el.dataset.dir || null) !== t.dir) return null;
        const pt = () => {
          const r = el.getBoundingClientRect(), x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2);
          const top = document.elementFromPoint(x, y);
          return { x, y, ok: !!top && el.contains(top), top: top?.id || top?.className || top?.tagName || null, scrollY };
        };
        const before = pt();
        if (before.ok) return before;
        el.scrollIntoView({behavior: 'instant', block: 'center', inline: 'nearest'});
        return pt();
      }, target);
      lastScroll = hit?.scrollY ?? lastScroll;
      assert(hit?.ok, `covered click ${kind} ${target.label}: ${JSON.stringify(hit)}`);
      const atMs = elapsed();
      await click(hit);
      const after = await snap(page);
      assert.notDeepEqual(digest(after), digest(state), `click had no game effect: ${kind} ${target.label}`);
      const delta = after.logSeq - state.logSeq;
      const added = Number.isFinite(delta) ? after.log.slice(Math.max(0, after.log.length - delta)) : after.log.filter(line => !state.log.includes(line));
      if (kind === 'buy') {
        const xy = target.label.match(/\(\d+,\d+\)/)?.[0];
        assert(xy && added.some(line => line.startsWith(`你 买下 ${xy}，`)), `buy input did not purchase ${target.label}`);
      }
      clicks.push({ index: clicks.length + 1, atMs, afterMs: elapsed(), kind,
        target, point: { x: hit.x, y: hit.y, scrollY: hit.scrollY },
        before: { day: state.day, phase: state.phase, players: state.players },
        after: { day: after.day, phase: after.phase, active: after.active, players: after.players, logAdded: added } });
      if (chooseFork) { fork.after = after; fork.logAdded = added; await capture('after'); }
      if (recordDays.has(state.day) && ['buy', 'continue', 'decline', 'end'].includes(kind)) {
        windows.push({ day: state.day, mark: 'settlement', click: clicks.length, kind, target, before: state, after, logAdded: added });
        await capture(`day${state.day}-settlement`);
      }
      state = after;
    }
    assert.equal(state.phase, 'over', `unfinished: ${state.day}/${state.phase}, ${clicks.length} clicks, ${elapsed()}ms, scroll=${lastScroll}`);
    assert(arm === 'baseline' || fork, `未走到指定岔口：day=${day ?? '*'} occurrence=${occurrence} 已遇到=${seen}`);
    if (opts['compare-manual'] && arm === 'direction' && !manual) {
      assert(clicks.some(c => c.kind === 'continue'), '自动比较臂未使用任何「结束并掷骰」；不能量简化点击');
    }
    const endMs = elapsed();
    await capture('end');
    assert.deepEqual([...ext], [], 'unexpected external requests');
    const finalBytes = await readFile(html);
    assert.equal(sha(finalBytes), sha(artifact), 'HTML changed during replay');
    const counts = clicks.reduce((c, item) => ((c[item.kind] = (c[item.kind] || 0) + 1), c), {});
    assert((counts.buy ?? 0) <= maxBuys, `bought ${counts.buy ?? 0} lots, --max-buys ${maxBuys}`);
    result = { arm, manual, timingMs: { pageToReady: readyMs, pageToOver: endMs, firstClickToOver: endMs - clicks[0].atMs },
      ext: [...ext], shaAfter: sha(finalBytes), clickCount: clicks.length, counts, boot, fork, windows, end: state, clicks };
  } finally {
    ws?.close();
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) {
      const closed = once(proc, 'exit');
      proc.kill('SIGTERM');
      await Promise.race([closed, delay(1200)]);
      if (proc.exitCode === null && proc.signalCode === null) { proc.kill('SIGKILL'); await closed; }
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
  console.error(`[${arm}/${manual ? 'manual' : 'auto'}] ${result.clickCount} clicks, ${result.timingMs.firstClickToOver}ms first click→over, day ${result.end.day}, ext=${result.ext.length}`);
  return result;
}

const report = { seed, viewport: [width, height], html, bytes: artifact.length, sha: sha(artifact),
  policy: { armMode, maxBuys: Number.isFinite(maxBuys) ? maxBuys : null, day, occurrence, direction: opts.direction ?? null, follow: opts.follow ?? null },
  runs: [], comparisons: {} };
try {
  for (const arm of armMode === 'both' ? ['direction', 'stay'] : [armMode]) {
    report.runs.push(await run(arm, !!opts.manual || arm === 'baseline'));
  }
  const [a, b] = report.runs;
  if (armMode === 'both') {
    assert.deepEqual(a.fork.before, b.fork.before, '两臂不是同一岔口');
    assert.equal(a.fork.atClick, b.fork.atClick, '到岔口点击数不同');
    const consequence = x => ({ phase: x.phase, momentum: x.momentum, players: x.players, log: x.log });
    assert.notDeepEqual(consequence(a.fork.after), consequence(b.fork.after), '两臂没有直接可测差异');
    report.comparisons.fork = { sameBefore: true, differentImmediate: true, endDiff: b.clickCount - a.clickCount };
  }
  if (opts['compare-manual']) {
    const manual = await run('direction', true);
    report.runs.push(manual);
    assert.deepEqual(a.fork.before, manual.fork.before, '手动比较没有到同一岔口');
    assert.deepEqual(digest(a.end), digest(manual.end), '手动与快捷链改变了终局或流水');
    assert.equal(a.counts.continue, manual.clickCount - a.clickCount, '并掷骰没有逐次省下一次点击');
    assert.equal((a.counts.roll ?? 0) + a.counts.continue, manual.counts.roll, '合并点击没有保留掷骰总数');
    report.comparisons.manual = { sameEndAndLog: true, savedClicks: manual.clickCount - a.clickCount,
      rolls: manual.counts.roll, manualMinusAutoMs: manual.timingMs.firstClickToOver - a.timingMs.firstClickToOver };
  }
  report.pass = true;
} catch (e) {
  report.pass = false;
  report.error = String(e.stack || e);
  console.error(report.error);
  process.exitCode = 1;
}
const output = JSON.stringify(report, null, 2) + '\n';
if (opts.out) await writeFile(opts.out, output); else process.stdout.write(output);
