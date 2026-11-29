// 日志窗的两条行为，一个真实浏览器情境里同时验：
//   A. 默认跟随：读者没动过 ⇒ 每次重绘后最新一行都在窗底、可见。
//   B. 回看保位：读者往上翻到某一行动手追查 ⇒ **再来若干次重绘**（对手回合、自己掷骰），
//      窗的位置不许变，而且他正在看的那一行还不许被新行挤走。
//
//   node game/story/log-view.mjs            # 两档，写 log-view.json
//   node game/story/log-view.mjs 390        # 单档
//
// 判据只认「实测的 scrollTop 与可见行」，不认实现方式：开关、阈值、聊天窗规则都随便换，
// 这两条必须同时成立。零外部请求，只读 dist。

import { spawn } from 'node:child_process';


import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
const OUT = join(HERE, 'log-view.json');

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
// 本机 /tmp 是 7.7G 的 tmpfs，实测会满 ⇒ 允许把浏览器 profile 挪到别处（`M12_TMP`）。
if (process.env.M12_TMP) process.env.TMPDIR = process.env.M12_TMP;
const distBuf = await readFile(HTML);
const distSha = createHash('sha256').update(distBuf).digest('hex');
console.log(`entry=${HTML}\nsha=${distSha} bytes=${distBuf.length}`);

const PROBE = `(() => {
  const ol = document.getElementById('log');
  const r = ol.getBoundingClientRect();
  const li = [...ol.querySelectorAll('li')];
  const max = Math.max(0, ol.scrollHeight - ol.clientHeight);
  // 窗里画得出来的行：它自己的矩形落在窗矩形内，并且那一点 elementFromPoint 命中的是它。
  const painted = [];
  for (const el of li) {
    const b = el.getBoundingClientRect();
    if (b.bottom < r.top || b.top > r.bottom) continue;
    const y = Math.max(r.top + 1, Math.min(r.bottom - 1, b.top + b.height / 2));
    const e = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(y));
    if (e === el) painted.push(el.textContent);
  }
  return {rows: li.length, scrollTop: ol.scrollTop, max, fits: max === 0,
    firstPainted: painted[0] ?? null, lastPainted: painted[painted.length - 1] ?? null,
    newest: li.length ? li[li.length - 1].textContent : null,
    paintedCount: painted.length};
})()`;

async function open(W, H) {
  const profile = await mkdtemp(join(tmpdir(), 'm12-logview-'));
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=' + W + ',' + H, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  // 收住 Chrome 自己的 stderr：它起不来时唯一有用的线索就在里面（本机 /tmp 是 7.7G tmpfs，
  // 满了以后 Chrome 连 DevToolsActivePort 都不写，而只报 'no devtools port' 会把"磁盘满"
  // 读成"探针坏了"）。
  let chromeErr = '';
  child.stderr.on('data', (d) => { chromeErr += String(d); });
  let port = null;
  for (let i = 0; i < 200 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  if (!port) {
    try { child.kill('SIGKILL'); } catch {}
    const tail = chromeErr.trim().split('\n').filter(Boolean).slice(-4).join(' | ');
    throw Error(`no devtools port (profile ${profile}; TMPDIR=${process.env.TMPDIR || 'default'}); `
      + `chrome said: ${tail || '(nothing on stderr)'}`);
  }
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
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  await send('Page.enable'); await send('Network.enable'); await send('Runtime.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const click = async (sel) => {
    const box = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)});
      if (!e) return null; e.scrollIntoView({block: 'center'});
      const r = e.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })()`);
    if (!box) return false;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(box.x), y: Math.round(box.y), button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(box.x), y: Math.round(box.y), button: 'left', clickCount: 1 });
    await delay(200);
    return true;
  };
  /* 把日志卡放进「可见带」再采样。为什么要这一步（第一版又错在这里）：
   * `elementFromPoint` 对**屏幕外**或被别的层盖住的坐标返回 null / 命中别人，于是
   * “不在屏上”会被读成“窗里没画出那一行”——两条结论完全不同。390 上日志卡整块在钉底动作条
   * 之下，就是这个坑。这里只滚**页面**（window.scrollTo），不碰日志窗自己的 scrollTop，
   * 所以测的仍然是窗自己的行为。带 = [0 或 sticky 头底, 钉底条顶或视口底]。 */
  const placeInBand = async () => ev(`(() => {
    const ol = document.getElementById('log');
    const bar = document.getElementById('actions');
    let bandTop = 0, bandBottom = innerHeight;
    const bcs = bar && getComputedStyle(bar);
    if (bcs && bcs.position === 'fixed') {
      const br = bar.getBoundingClientRect();
      if (br.top > 0) bandBottom = Math.min(bandBottom, br.top);
    }
    const head = document.getElementById('pane-head');
    const hcs = head && getComputedStyle(head);
    if (hcs && hcs.position === 'sticky') {
      const hr = head.getBoundingClientRect();
      if (hr.bottom > 0 && hr.bottom < bandBottom) bandTop = hr.bottom;
    }
    const r0 = ol.getBoundingClientRect();
    const h0 = r0.height;
    // 目标：窗顶落在带内、且整窗尽量全在带内（带比窗矮时优先露出窗的下半部＝最新那几行）。
    const wantTop = h0 <= (bandBottom - bandTop) ? bandTop + 4 : Math.max(bandTop, bandBottom - h0 - 4);
    const dy = Math.round(r0.top - wantTop);
    window.scrollTo(0, Math.max(0, scrollY + dy));
    const r = ol.getBoundingClientRect();
    return {bandTop: Math.round(bandTop), bandBottom: Math.round(bandBottom),
      top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(h0),
      inBand: r.top >= bandTop - 1 && r.bottom <= bandBottom + 1};
  })()`);
  // 真滚一下日志窗（真鼠标滚轮事件，不是改 scrollTop）：模拟玩家往上翻。
  const wheelUp = async (delta) => {
    const box = await ev(`(() => { const ol = document.getElementById('log');
      const r = ol.getBoundingClientRect();
      return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: box.x, y: box.y, deltaX: 0, deltaY: -Math.abs(Math.round(delta)) });
    await delay(200);
  };
  return { ev, click, wheelUp, placeInBand, send, ext, close: async () => {
    try { socket.close(); } catch {}
    if (child.exitCode === null) { child.kill('SIGTERM'); await Promise.race([once(child, 'exit'), delay(3000)]); }
    if (child.exitCode === null) child.kill('SIGKILL');
    const removed = await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 }).then(() => true, () => false);
    let alive = false; try { process.kill(child.pid, 0); alive = true; } catch {}
    // pid 只印在终端，**不进 JSON**（每次运行都变；见 focus-visibility.mjs 同一处的说明）。
    return { aliveAfterKill0: alive, profileGone: removed };
  } };
}

// 走旧回放的路径：掷骰后按第一个原有动作；遇到方向选择就停。
// 不让新增的「留在」或「结束并掷骰」改变这里用来测试流水滚动的输入。
async function oneTurn(b) {
  await b.click('#actions button.primary');
  for (let i = 0; i < 8; i++) {
    const acted = await b.click('#actions button.act:not(.stop-at-fork):not(.continue-roll)');
    if (!acted) break;
    await delay(120);
  }
  await delay(250);
}

async function run(W, H) {
  const b = await open(W, H);
  const rec = { viewport: `${W}x${H}`, steps: [] };
  try {
    await b.send('Page.navigate', { url: 'file://' + HTML });
    await delay(900);
    await b.ev('localStorage.clear()');
    await b.send('Page.navigate', { url: 'file://' + HTML + '?seed=1' });
    await delay(1300);
    // 现在的入口把 `#app` 藏在启动屏后面（「开始普通局」），不按这一下页面里没有一行日志：
    // 旧探针直接读，于是 rows=0 → `mid`/`grew` 永远红，而 `held`/`rowKept` 空真地「通过」。
    // 这不是保位坏了，是探针还在用旧入口（`d6ef77f` 与本版在启动屏上都是 0 行；
    // 按下去之后两版都能读到新行、回滚后都保住同一行 —— 主人真实浏览器实测）。
    if (!(await b.click('#launch-normal'))) {
      rec.steps.push({ phase: 'entry', ok: false });
      throw new Error('入口按钮「开始普通局」点不到：这一版没有启动屏？');
    }
    await delay(600);
    rec.steps.push({ phase: 'entry', ok: true });

    // ── A. 默认跟随：不碰窗，每回合后最新一行都必须在窗里。
    // 采样前先把卡放进可见带（只滚页面），否则 390 上窗整块在钉底条之下、采样全落空。
    for (let t = 0; t < 3; t++) {
      await oneTurn(b);
      const band = await b.placeInBand();
      const p = await b.ev(PROBE);
      rec.steps.push({ phase: 'follow', turn: t, band, ...p,
        ok: p.fits || p.lastPainted === p.newest });
      console.log(`A follow turn${t}: rows=${p.rows} top=${p.scrollTop}/${p.max} `
        + `band=${band.inBand ? 'in' : 'OUT'} newestVisible=${p.lastPainted === p.newest}`);
    }

    /* ── B. 回看保位。三个必要的细节：
     *   ① 翻到**窗中间**，不是翻到 0：停在 0 的话，「还原」「不还原」两种实现都读到 0，
     *      测不出区别（第一版就翻了 4 格滚轮 → 停在 0 → 看起来 held=true，其实是假绿）。
     *   ② 「位置守住」不能只看 scrollTop：新行从底部挤进来时，同一位置对应的**内容**会变。
     *      所以要同时钉「他正在看的那一行还是那一行」。
     *   ③ 必须确认这一段真的写了新行，否则「守住」可能只是没发生重绘。 */
    const bandB = await b.placeInBand();
    const b0 = await b.ev(PROBE);
    await b.wheelUp(Math.round(b0.max / 2));          // 往上翻半窗
    const before = await b.ev(PROBE);
    rec.steps.push({ phase: 'read-back-before', band: bandB, ...before });
    console.log(`B before: top=${before.scrollTop}/${before.max} midWindow=${before.scrollTop > 4 && before.scrollTop < before.max - 4}`);

    // 制造重绘：掷骰（会写新行，并触发多次 render）。
    await oneTurn(b);
    await b.placeInBand();
    const after = await b.ev(PROBE);
    rec.steps.push({ phase: 'read-back-after', ...after });
    const held = Math.abs(after.scrollTop - before.scrollTop) <= 2;
    const rowKept = after.firstPainted === before.firstPainted;
    const grew = after.newest !== before.newest || after.rows !== before.rows;
    const mid = before.scrollTop > 4 && before.scrollTop < before.max - 4;
    rec.steps.push({ phase: 'read-back-verdict', held, rowKept, grew, mid });
    console.log(`B after:  top=${after.scrollTop}/${after.max} held=${held} `
      + `rowKept=${rowKept} newLinesArrived=${grew} midWindow=${mid}`);

    rec.ext = b.ext.length;
    rec.distSame = createHash('sha256').update(await readFile(HTML)).digest('hex') === distSha;
  } finally {
    rec.cleanup = await b.close();
  }
  return rec;
}

const runs = [];
for (const [W, H] of [[390, 844], [1280, 900]]) {
  if (WANT && WANT !== W) continue;
  runs.push(await run(W, H));
}
const record = JSON.stringify({ mode: 'log-view', dist: { sha256: distSha, bytes: distBuf.length },
  runs }, null, 2) + '\n';

const bad = [];
for (const r of runs) {
  const follow = r.steps.filter((s) => s.phase === 'follow');
  const after = r.steps.find((s) => s.phase === 'read-back-after');
  const v = r.steps.find((s) => s.phase === 'read-back-verdict');
  if (follow.some((s) => !s.ok)) bad.push(`${r.viewport}: 默认跟随时最新一行没有出现在窗里`);
  // 「翻到中间」是前提：停在 0 或底部时，还原与不还原都读同一个数，会假绿。
  if (!v.mid) bad.push(`${r.viewport}: 回看没有停在窗中间，保位没被测到（假绿）`);
  if (!v.held) bad.push(`${r.viewport}: 回看时位置被弹走（${after.scrollTop} vs 原地）`);
  if (!v.rowKept) bad.push(`${r.viewport}: 回看时他正在看的那一行被换掉了`);
  if (!v.grew) bad.push(`${r.viewport}: 这一段没有新行进来，回看保位没被测到（假绿）`);
  if (r.ext !== 0) bad.push(`${r.viewport}: 有外部请求`);
}
// 只有**通过**才落盘。这个文件同时是 `verify-readme.py` 的输入：一次失败运行若把它盖上，
// 红读数就会变成「基线」被下一轮当真（`.scratch/gates73/order-flip.sh` 实测：同一份 dist，
// 先跑本探针一遍，`verify-readme` 就从 PASS 翻成「no new lines arrived」）。
// 失败时只打印，盘上的证据保持上一份真读数 —— 与 `short-fork-browser.mjs` 同一道守卫。
if (bad.length) {
  console.log('LOG-VIEW: FAIL（证据文件未改写）\n  · ' + bad.join('\n  · '));
  process.exit(1);
}
await writeFile(OUT, record);
console.log(`wrote ${OUT}`);
console.log(`LOG-VIEW: ok（${runs.length} 档：默认跟随新消息；回看停在窗中间时，位置与他正在看的那一行都守住；新行确实进来过）`);
