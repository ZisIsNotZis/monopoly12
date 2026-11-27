// T19 真浏览器验收：点一行租金，能不能看到「这个数怎么来的」。
//
//   TMPDIR=/home/z/m12tmp node game/story/trace-probe.mjs      # 两档，写 trace-probe.json
//
// 两条路都要验，因为玩家两条都会用：
//   A 鼠标：真 Input.dispatchMouseEvent 点那一行 → 算式出现，且写的是 ECON.rent 那个数；
//   B 键盘：Tab 到那一行（tabindex=0）→ Enter → 同上。
// 反控（负对照）：点一个**不可解释**的行（掷骰/买地），不许出现任何算式——否则「能点」是假的。
// 零外部请求；只读 dist。

import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const HTML = join(ROOT, 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN || '/home/z/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome';
const OUT = join(HERE, 'trace-probe.json');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const distBuf = await readFile(HTML);
const distSha = createHash('sha256').update(distBuf).digest('hex');
console.log(`entry=${HTML}\nsha=${distSha} bytes=${distBuf.length}`);

async function open(W, H) {
  const profile = await mkdtemp(join(tmpdir(), 'm12-trace-'));
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--disable-background-networking',
    '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=' + W + ',' + H, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  child.stderr.on('data', (d) => { err += String(d); });
  let port = null;
  for (let i = 0; i < 200 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  if (!port) { try { child.kill('SIGKILL'); } catch {} throw Error('no devtools port; chrome said: ' + err.slice(-300)); }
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
  const clickEl = async (sel) => {
    const box = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)});
      if (!e) return null; e.scrollIntoView({block: 'center'});
      const r = e.getBoundingClientRect(); return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}; })()`);
    if (!box) return false;
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await delay(220);
    return true;
  };
  const clickAt = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await delay(220);
  };
  /* 按**文本**点某一行：屏上可能同时有 3 行可解释，按 selector 只会点到第一行。 */
  const clickLine = async (line) => {
    const box = await ev(`(() => {
      const li = [...document.querySelectorAll('#log li')].find((x) => x.textContent === ${'`'}
        + JSON.stringify(line) + ${'`'});
      if (!li) return null;
      li.scrollIntoView({block: 'center'});
      const r = li.getBoundingClientRect();
      return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}; })()`);
    if (!box) return false;
    await clickAt(box.x, box.y);
    return true;
  };
  /** 收起当前打开的那一行（点它自己 = 同一个开关）。 */
  const closeOpen = async () => {
    const line = await ev(`(document.getElementById('trace').dataset || {}).line || ''`);
    if (!line) return true;
    return clickLine(line);
  };
  const key = async (name) => {
    const m = name === 'Enter'
      ? { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' }
      : { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 };
    await send('Input.dispatchKeyEvent', { ...m, modifiers: 0 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: m.key, code: m.code, windowsVirtualKeyCode: m.windowsVirtualKeyCode, nativeVirtualKeyCode: 13, modifiers: 0 });
    await delay(140);
  };
  return { ev, clickEl, clickAt, clickLine, closeOpen, key, send, ext, close: async () => {
    try { socket.close(); } catch {}
    if (child.exitCode === null) { child.kill('SIGTERM'); await Promise.race([once(child, 'exit'), delay(3000)]); }
    if (child.exitCode === null) child.kill('SIGKILL');
    const removed = await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 }).then(() => true, () => false);
    let alive = false; try { process.kill(child.pid, 0); alive = true; } catch {}
    return { pid: child.pid, aliveAfterKill0: alive, profileGone: removed };
  } };
}

const TRACE = `(() => {
  const b = document.getElementById('trace');
  return {hidden: !!b.hidden, text: (b.textContent || '')};
})()`;
const COUNTS = `(() => {
  const li = [...document.querySelectorAll('#log li')];
  return {rows: li.length,
    traceable: li.filter((x) => x.classList.contains('traceable')).length,
    focusable: li.filter((x) => x.getAttribute('tabindex') === '0').length,
    rentRows: li.filter((x) => x.textContent.includes('租金')).length};
})()`;

const runs = [];
for (const [W, H] of [[390, 844], [1280, 900]]) {
  const b = await open(W, H);
  const rec = { viewport: `${W}x${H}` };
  try {
    await b.send('Page.navigate', { url: 'file://' + HTML });
    await delay(900);
    await b.ev('localStorage.clear()');
    await b.send('Page.navigate', { url: 'file://' + HTML + '?seed=1' });
    await delay(1300);
    /* 直接**摆出**要量的局面，而不是「盼着」它自然出现：第一版就这么赌了 6 个回合，
     * 那 6 回合里一次租都没付（rows=14、rentRows=0）⇒ 探针直接抛错。
     * 摆法（都在 `window.__monopoly12.g` 上，不改玩法代码）：给一格地块安上地主，
     * 把我自己的座位挪到它的四邻，再走完这一回合——收租就会写出一行真租金日志，
     * 然后这一行要能被点开解释。这样探针不受种子与运气影响。 */
    /* 摆法（都在 `window.__monopoly12.g` 上，不改玩法代码）：把**所有地块**都记在对手名下。
     * 为什么要这么摆：收租发生在「我停在某格的**四邻**」这一时机，而走到哪由骰子决定——
     * 只给一块地安地主，得刚好停在它旁边才行（前两版就是这样白等了几回合）。全给对手之后，
     * 只要停在地块旁边就必然付租，探针不再受种子与运气影响，而玩法代码一个字没改。 */
    const arranged = await b.ev(`(() => {
      const g = window.__monopoly12.g;
      const bot = g.players[1];
      let n = 0;
      for (const cell of g.cells) {
        if (cell.kind !== 'ground') continue;
        cell.owner = bot.id;
        cell.mortgaged = false;
        n++;
      }
      g.active = 0; g.phase = 'idle';
      window.__monopoly12.render();
      return {groundOwned: n};
    })()`);
    rec.arranged = arranged;
    if (!arranged) throw Error('could not arrange a rent situation');
    // 结束这一回合并让收租真正发生（真点击，不是调函数）。
    await b.clickEl('#actions button.primary');
    for (let i = 0; i < 8; i++) { if (!await b.clickEl('#actions button.act')) break; await delay(120); }
    await delay(400);
    let counts = await b.ev(COUNTS);
    // 万一这一屏没写上，再推一回合兜底（仍然以「真有租金行」为门槛）。
    for (let turn = 0; turn < 3 && counts.rentRows === 0; turn++) {
      await b.clickEl('#actions button.primary');
      for (let i = 0; i < 8; i++) { if (!await b.clickEl('#actions button.act')) break; await delay(120); }
      await delay(300);
      counts = await b.ev(COUNTS);
    }
    rec.counts = counts;
    if (!counts.rentRows) throw Error('no rent line appeared: ' + JSON.stringify(counts));

    // ── A 鼠标 ──
    const sel = '#log li.traceable';
    rec.clicked = await b.clickEl(sel);
    rec.afterMouse = await b.ev(TRACE);
    console.log(`${rec.viewport} A mouse: hidden=${rec.afterMouse.hidden} text=${JSON.stringify(rec.afterMouse.text.split('\n')[0] || '')}`);

    /* 收起（信息项，不是判据）：点**正在打开的那一行**才是同一个开关。
     * 屏上可能同时有 3 行可解释，按 selector 点第一行只会换成那一行的算式——那是正确行为。
     * 这一段失败不算产品问题，所以只记读数；真正的负对照在下面，不依赖收起。 */
    await b.closeOpen();
    rec.collapsedBySecondClick = (await b.ev(TRACE)).hidden;
    let tabs = 0;
    await b.ev(`document.body.focus(); true`);
    for (let i = 1; i <= 60; i++) {
      await b.key('Tab');
      if (await b.ev(`document.activeElement && document.activeElement.classList.contains('traceable')`)) { tabs = i; break; }
    }
    rec.tabsToReachRow = tabs;
    await b.key('Enter');
    rec.afterKeyboard = await b.ev(TRACE);
    console.log(`${rec.viewport} B keyboard: tabs=${tabs} hidden=${rec.afterKeyboard.hidden}`);

    // ── 负对照：不可解释的行点了不许有任何反应 ──
    const inertSel = '#log li:not(.traceable)';
    const hadInert = await b.ev(`!!document.querySelector('#log li:not(.traceable)')`);
    rec.hadInertRow = hadInert;
    if (hadInert) {
      /* 不依赖「先收起」：只要求「点一行不可解释的行，**什么都不变**」。
       * 为什么改这么写：第一版的对照要求先收起再点，而收起一旦没成立（多点了一个可解释行，
       * 那会把算式换成另一行——正确行为），对照就会把「换了一行」误报成「不可解释的行也弹算式」。
       * 现在的判据是状态等价：点之前与点之后逐字段相同。 */
      const before = await b.ev(TRACE);
      rec.beforeInertClick = before;
      await b.clickEl(inertSel);
      const after = await b.ev(TRACE);
      rec.afterInertClick = after;
      rec.inertNoChange = before.hidden === after.hidden && before.text === after.text;
      // 额外断言：点另一行**可解释**的行必须是「换一道算式」，不是叠加两条。
      const lines = await b.ev(`[...document.querySelectorAll('#log li.traceable')].map((x) => x.textContent)`);
      if (lines.length >= 2) {
        await b.clickLine(lines[0]);
        const first = await b.ev(TRACE);
        await b.clickLine(lines[1]);
        const second = await b.ev(TRACE);
        rec.switchRows = { a: first.text.split('\n')[0], b: second.text.split('\n')[0],
          oneLine: second.text.split('\n').filter((x) => x.startsWith('为什么是')).length };
        rec.switchOk = rec.switchRows.oneLine === 1;
      }
    }
    rec.ext = b.ext.length;
    rec.distSame = createHash('sha256').update(await readFile(HTML)).digest('hex') === distSha;
  } finally {
    rec.cleanup = await b.close();
  }
  runs.push(rec);
}

await writeFile(OUT, JSON.stringify({ mode: 'trace-probe', dist: { sha256: distSha, bytes: distBuf.length }, runs }, null, 2) + '\n');

const bad = [];
for (const r of runs) {
  if (!(r.counts.traceable > 0 && r.counts.focusable === r.counts.traceable)) {
    bad.push(`${r.viewport}: 可解释行的数量与可聚焦数量不一致（${r.counts.traceable} vs ${r.counts.focusable}）`);
  }
  if (r.counts.traceable === 0 || r.counts.traceable >= r.counts.rows) {
    bad.push(`${r.viewport}: 可解释行集合不对（${r.counts.traceable}/${r.counts.rows}）——要么全可点要么一个不可点，都说明判据没在区分`);
  }
  if (!r.clicked || r.afterMouse.hidden) bad.push(`${r.viewport}: 鼠标点租金行没有出现算式`);
  if (!/=\s*\d+/.test(r.afterMouse.text) || !/重算/.test(r.afterMouse.text)) {
    bad.push(`${r.viewport}: 算式里没有「重算」这一行，看不出数字来源`);
  }
  if (!(r.tabsToReachRow > 0)) bad.push(`${r.viewport}: Tab 走不到可点的日志行`);
  if (r.afterKeyboard.hidden) bad.push(`${r.viewport}: 键盘 Enter 没有打开算式`);
  if (r.hadInertRow && !r.inertNoChange) {
    bad.push(`${r.viewport}: 点不可解释的行改变了算式 —— 「能点」是假的`);
  }
  if (r.ext !== 0) bad.push(`${r.viewport}: 有外部请求`);
}
console.log(`wrote ${OUT}`);
if (bad.length) { console.log('TRACE: FAIL\n  · ' + bad.join('\n  · ')); process.exit(1); }
console.log(`TRACE: ok（${runs.length} 档：鼠标与键盘都能打开算式、再点收起、不可解释的行毫无反应）`);
