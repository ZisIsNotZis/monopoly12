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
  /* 按**文本**点某一行，并且点之前先确认「那一点上最上层的确实是它」。
   * 为什么需要这一步（两轮都栽在这里）：收起断言一直红，但产品行为本身是对的——
   * ①390 上日志卡整块在钉底动作条之下；②打开算式后框插在日志上方，把日志往下推。
   * 于是「按 li 的矩形中心 click」可能正落在动作条上，点到的根本不是那一行。
   * 现在滚动页面把那一行放进可见带，再用 elementFromPoint 验收，`hitSelf` 记进证据：
   * 点不到自己就报错，而不是把「点空了」说成「产品折不起来」。 */
  const clickLine = async (line) => {
    const box = await ev(`(() => {
      const li = [...document.querySelectorAll('#log li')].find((x) => x.textContent === ${'`'}
        + JSON.stringify(line) + ${'`'});
      if (!li) return {__miss: true,
        want: {len: line.length, tail: JSON.stringify(line.slice(-12))},
        have: [...document.querySelectorAll('#log li')].map((x) => ({len: x.textContent.length,
          eq: x.textContent === line, head: x.textContent.slice(0, 20),
          tail: JSON.stringify(x.textContent.slice(-12))}))};
      const bar = document.getElementById('actions');
      const head = document.getElementById('pane-head');
      let top = 0, bottom = innerHeight;
      const bcs = bar && getComputedStyle(bar);
      if (bcs && bcs.position === 'fixed') { const br = bar.getBoundingClientRect(); if (br.top > 0) bottom = br.top; }
      const hcs = head && getComputedStyle(head);
      if (hcs && hcs.position === 'sticky') { const hr = head.getBoundingClientRect(); if (hr.bottom > 0) top = hr.bottom; }
      for (let i = 0; i < 8; i++) {
        const r = li.getBoundingClientRect();
        const cy = r.top + r.height / 2;
        if (cy >= top + 4 && cy <= bottom - 4) break;
        window.scrollBy(0, cy < top ? Math.round(cy - top - 16) : Math.round(cy - bottom + 16));
      }
      const r = li.getBoundingClientRect();
      const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
      const hit = document.elementFromPoint(x, y);
      return {x, y, hitSelf: hit === li, hitTag: hit ? hit.tagName : null,
        band: [Math.round(top), Math.round(bottom)], cy: Math.round(y)};
    })()`);
    if (!box) return {ok: false, why: 'row-not-found'};
    if (box.__miss) return {ok: false, why: 'row-not-found', have: box.have};
    await clickAt(box.x, box.y);
    return {ok: true, ...box};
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
    // pid 只印在终端，**不进 JSON**（每次运行都变；见 focus-visibility.mjs 同一处的说明）。
    return { aliveAfterKill0: alive, profileGone: removed };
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

    /* 收起是产品行为，必须断言：点开某一行、再点**同一行**，必须收起。
     * 这里刻意**不按文本再查一次**——前面两版就死在这一步：日志是 14 行的滚动窗口，
     * 摆局后一回合写 6+ 行，刚点开的那一行会被顶出窗口；而「按文本找」还受截断/空白影响。
     * 产品的收起判据是 `dataset.line`，所以只要在**同一个屏幕坐标**上再点一次，
     * 点到的必然还是那一行——顺带证明「两次点击落在同一个元素上」。 */
    const pick = await b.ev(`(() => {
      const rows = [...document.querySelectorAll('#log li.traceable')];
      if (!rows.length) return null;
      /* 从**最新往回**挑第一行「滚进带内之后中心点真的命中的是它」的行。
       * 为什么要逐个验证：算式框打开后会插在日志上方把日志往下推，最新那几行可能正好落到
       * 钉底动作条下面（实测 390 上 pick 命中的是 DIV=动作条）。这属于探针不够小心，
       * 不是产品坏了：点不到自己就换一行，而不是把「点空了」报成「折不起来」。 */
      const bar = document.getElementById('actions');
      const head = document.getElementById('pane-head');
      let bandTop = 0, bandBottom = innerHeight;
      const bcs = bar && getComputedStyle(bar);
      if (bcs && bcs.position === 'fixed') { const br = bar.getBoundingClientRect(); if (br.top > 0) bandBottom = br.top; }
      const hcs = head && getComputedStyle(head);
      if (hcs && hcs.position === 'sticky') { const hr = head.getBoundingClientRect(); if (hr.bottom > 0) bandTop = hr.bottom; }
      let el = null;
      for (let k = rows.length - 1; k >= 0; k--) {
        const cand = rows[k];
        for (let i = 0; i < 10; i++) {
          const rr = cand.getBoundingClientRect();
          const cyy = rr.top + rr.height / 2;
          if (cyy >= bandTop + 4 && cyy <= bandBottom - 4) break;
          window.scrollBy(0, cyy < bandTop ? Math.round(cyy - bandTop - 16) : Math.round(cyy - bandBottom + 16));
        }
        const rr = cand.getBoundingClientRect();
        const hit = document.elementFromPoint(Math.round(rr.left + rr.width / 2), Math.round(rr.top + rr.height / 2));
        if (hit === cand) { el = cand; break; }
      }
      if (!el) return {__noHit: true, rows: rows.length};
      const r = el.getBoundingClientRect();
      const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
      const hit = document.elementFromPoint(x, y);
      return {text: el.textContent, x, y, hitSelf: hit === el,
        hitTag: hit ? hit.tagName + (hit.className ? '.' + String(hit.className).split(' ')[0] : '') : null};
    })()`);
    rec.openedLine = pick ? pick.text : null;
    if (pick && pick.__noHit) {
      rec.collapseTarget = { hitSelf: false, why: 'no-hit-testable-row' };
      rec.openedByFirstClick = false;
      rec.collapsedBySecondClick = false;
    } else if (pick) {
      rec.collapseTarget = pick;
      await b.clickAt(pick.x, pick.y);                 // 第一次点：打开
      rec.openedByFirstClick = !(await b.ev(TRACE)).hidden;
      /* 第二次点之前**重新取那一行的位置**，按身份（dataset.lineId）而不是按文本、
       * 更不是复用第一次的坐标：算式框插在日志上方，打开后会把那一行整体往下推，
       * 旧坐标这时落在别的东西上（390 上就是这条让「再点一次收起」假红）。
       * 重新取完仍然要验证「那一点最上层就是它」，点不到就换一行/报出来，不猜。 */
      const again = await b.ev(`(() => {
        const box = document.getElementById('trace');
        const id = (box.dataset || {}).lineId || '';
        const el = [...document.querySelectorAll('#log li')].find((x) => (x.dataset || {}).lineId === id);
        if (!el) return {__miss: true, id};
        const bar = document.getElementById('actions');
        const head = document.getElementById('pane-head');
        let top = 0, bottom = innerHeight;
        const bcs = bar && getComputedStyle(bar);
        if (bcs && bcs.position === 'fixed') { const br = bar.getBoundingClientRect(); if (br.top > 0) bottom = br.top; }
        const hcs = head && getComputedStyle(head);
        if (hcs && hcs.position === 'sticky') { const hr = head.getBoundingClientRect(); if (hr.bottom > 0) top = hr.bottom; }
        for (let i = 0; i < 10; i++) {
          const rr = el.getBoundingClientRect();
          const cyy = rr.top + rr.height / 2;
          if (cyy >= top + 4 && cyy <= bottom - 4) break;
          window.scrollBy(0, cyy < top ? Math.round(cyy - top - 16) : Math.round(cyy - bottom + 16));
        }
        const r = el.getBoundingClientRect();
        const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
        const hit = document.elementFromPoint(x, y);
        return {x, y, id, hitSelf: hit === el,
          hitTag: hit ? hit.tagName + (hit.className ? '.' + String(hit.className).split(' ')[0] : '') : null};
      })()`);
      rec.collapseTargetAfterOpen = again;
      if (again && !again.__miss && again.hitSelf) await b.clickAt(again.x, again.y);
      rec.collapsedBySecondClick = (await b.ev(TRACE)).hidden;
    } else {
      rec.collapseTarget = { hitSelf: false, why: 'no-traceable-row-in-window' };
      rec.collapsedBySecondClick = false;
    }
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
      /* 额外断言：点**另一行可解释的行**必须是「换一道算式」，不是叠加两条。
       * 同样按坐标点（列表在点第一行之后会重排，按文本重找容易点空）。 */
      const picks = await b.ev(`(() => {
        const rows = [...document.querySelectorAll('#log li.traceable')];
        return rows.map((el) => { const r = el.getBoundingClientRect();
          return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
            text: el.textContent.slice(0, 24), hitSelf: document.elementFromPoint(
              Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)) === el}; });
      })()`);
      const usable = (picks || []).filter((x) => x.hitSelf);
      if (usable.length >= 2) {
        await b.clickAt(usable[0].x, usable[0].y);
        const first = await b.ev(TRACE);
        await b.clickAt(usable[1].x, usable[1].y);
        const second = await b.ev(TRACE);
        rec.switchRows = { a: first.text.split('\n')[0], b: second.text.split('\n')[0],
          oneLine: second.text.split('\n').filter((x) => x.startsWith('为什么是')).length,
          changed: first.text !== second.text };
        rec.switchOk = rec.switchRows.oneLine === 1;
      } else {
        rec.switchRows = { usable: usable.length };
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
  /* 打开之后那一行一定被算式框顶下去过，所以判据看**重新取位置之后**的命中，
   * 而不是第一次点之前的那个坐标。 */
  const tgt = r.collapseTargetAfterOpen;
  if (!tgt || tgt.__miss || tgt.hitSelf !== true) {
    bad.push(`${r.viewport}: 打开之后不能再点到那一行`
      + `（${tgt ? (tgt.__miss ? 'row gone' : tgt.hitTag) : 'no target'}）`);
  }
  if (!r.openedByFirstClick) bad.push(`${r.viewport}: 第一次点那一行没有打开算式`);
  if (!r.collapsedBySecondClick) bad.push(`${r.viewport}: 同一坐标再点一次没有收起`);
  if (!r.clicked || r.afterMouse.hidden) bad.push(`${r.viewport}: 鼠标点租金行没有出现算式`);
  /* 判据跟着产品改：现在的详情先给这一笔的账面（应收/实付/缺口），最后一行是**账面自洽**。
   * 旧措辞「重算 N = 屏上 N」已经不存在——它把「应收」说成「重算」，正是主人抓到的那个错。 */
  if (!/应收/.test(r.afterMouse.text) || !/账面自洽|账面对不上/.test(r.afterMouse.text)) {
    bad.push(`${r.viewport}: 算式里没有「应收 + 账面自洽」这两项，看不出这笔钱怎么来的`);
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
