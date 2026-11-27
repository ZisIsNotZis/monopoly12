// 390×844、初始未滚动：买地屏上「买」与「不买」两侧的理由，各自到底看不看得见。
//   TMPDIR=/home/z/m12tmp node game/story/buy-reason-probe.mjs [day]
//
// 为什么需要它：README 引了几个 y 坐标来证明「理由在首屏 / 在滚动区」。那是**几何读数**，会跟着
// 文案长度变 —— 没有这条探针，它们就是又一批「写在页面里、没有任何东西会为它变红」的数字
// （§5 T12/T16/T18 同一类）。
//
// 两天量的不是同一件事，缺一天就有一半的话没法核：
//   第 3 天（该买那张）：买这一侧的理由（`按这个估算这块地能收回 …`）必须与「买完现金剩」同在框内；
//   第 1 天（全 ⚠ 那张）：跳过这一侧的判决（`按这个估算收不回`）在框内，而它的长尾
//     （`跳过能保住这 N 现金`）**在框外、要滚** —— 页面必须按实际可见的内容写，不能把
//     滚动区里的句子写成首屏内容（主人 2026-11-27 提醒）。
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = 'file://' + join(HERE, '..', '..', 'game', 'dist', 'monopoly12.html') + '?seed=1';
const CHROME = process.env.CHROME_BIN || '/home/z/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome';
const DAYS = process.argv[2] ? [Number(process.argv[2])] : [1, 3];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// 每句话在框内/框外的判据：Range 矩形相对 #hint 可见区。`inside` 只说明「不滚就看得到」。
const MEASURE = (phrases) => `(() => {
  const h = document.getElementById('hint');
  const box = h.getBoundingClientRect();
  const cs = getComputedStyle(h);
  const visBottom = box.top + h.clientHeight;
  const find = (needle) => {
    const walk = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const i = n.nodeValue.indexOf(needle);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i); r.setEnd(n, i + needle.length);
      const rr = r.getBoundingClientRect();
      return { top: rr.top, bottom: rr.bottom, inside: rr.bottom <= visBottom + 0.5 };
    }
    return null;
  };
  return { hintTop: box.top, hintBottom: box.bottom, clientHeight: h.clientHeight,
           scrollHeight: h.scrollHeight, scrollTop: h.scrollTop, maxHeight: cs.maxHeight,
           visibleBottom: visBottom,
           items: ${JSON.stringify(phrases)}.map((p) => ({ phrase: p, ...(find(p) || {}) })) };
})()`;

const STATE = `(() => {
  const g = window.__monopoly12 && window.__monopoly12.g;
  const bs = [...document.querySelectorAll('#actions button')].map((b) => b.textContent);
  return { day: g && g.day, phase: g && g.phase,
           buys: bs.filter((t) => t.startsWith('买 ')), hasNo: bs.includes('不买') };
})()`;
const CLICK = (label) => `(() => {
  const b = [...document.querySelectorAll('#actions button')].find((x) => x.textContent === ${JSON.stringify(label)});
  if (!b) return null; b.click(); return b.textContent;
})()`;

async function openBrowser() {
  const profile = await mkdtemp(join(tmpdir(), 'm12-buylen-'));
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=390,844', 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let port = null;
  for (let i = 0; i < 240 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  const [tab] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await once(ws, 'open');
  let id = 0; const pend = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (!pend.has(m.id)) return;
    const { ok, no } = pend.get(m.id); pend.delete(m.id);
    m.error ? no(Error(m.error.message)) : ok(m.result);
  });
  const send = (method, params = {}) => new Promise((ok, no) => {
    const n = ++id; pend.set(n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async (x) => (await send('Runtime.evaluate',
    { expression: x, returnByValue: true, awaitPromise: true })).result.value;
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Page.navigate', { url: HTML });
  await delay(1200);
  return { ev, close: async () => {
    try { ws.close(); } catch {}
    try { child.kill('SIGKILL'); } catch {}
    await delay(300);
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 });
    let alive = false; try { process.kill(child.pid, 0); alive = true; } catch {}
    return { aliveAfterKill0: alive };
  } };
}

// 锚词要与措辞无关：单块时屏上写「这块地能收回」，多块时写「这 N 块每块能收回」。
// 第一版把整句当锚，改完措辞就假红了一次 —— 量的是位置，不该被措辞绑住。
const PHRASES = ['买完现金剩', '能收回', '收不回',
                 '跳过能保住这', '这一次买地的账', '这一步压上的是'];

const perDay = [];
const fails = [];
for (const WANT_DAY of DAYS) {
  const b = await openBrowser();
  let measured = null;
  for (let step = 0; step < 900; step++) {
    const st = await b.ev(STATE);
    if (st.phase === 'over') break;
    if (st.buys.length && st.hasNo) {
      if (st.day === WANT_DAY) { measured = await b.ev(MEASURE(PHRASES)); break; }
      // 量到就停：目标屏之后还要走 60 天才到终局，而本探针只回答「首屏看不看得见」。
      // 主人 2026-11-27 报过：两天连着走完超了 45 秒上限，而目标屏本身几秒就能复验。
      const want = st.buys.find((t) => !t.includes('⚠')) || null;
      const clicked = await b.ev(want ? CLICK(want) : CLICK('不买'));
      if (!clicked) { fails.push(`第 ${WANT_DAY} 天：买地屏上没有一个能点的按钮`); break; }
      await delay(120);
      continue;
    }
    const acted = await b.ev(CLICK('掷骰'))
      || await b.ev(CLICK('结束回合'))
      || await b.ev(`(() => { const c = document.querySelector('.cell.candidate'); if (!c) return null; c.click(); return 'candidate'; })()`);
    if (!acted) await delay(220);
    else await delay(90);
  }
  const cleanup = await b.close();
  perDay.push({ day: WANT_DAY, viewport: '390x844', measured, cleanup });

  const m = measured || {};
  const at = (p) => (m.items || []).find((x) => x.phrase === p) || {};
  if (!measured) { fails.push(`第 ${WANT_DAY} 天：没走到买地屏，什么都没量到`); continue; }
  const cash = at('买完现金剩'), good = at('能收回'),
        bad = at('收不回'), skip = at('跳过能保住这'), next = at('这一次买地的账');
  if (!cash.inside) fails.push(`第 ${WANT_DAY} 天：「买完现金剩」不在首屏（top=${cash.top}）`);
  if (WANT_DAY === 3) {
    if (!good.inside) fails.push('买这一侧的理由不在首屏（它又被排到框下了）');
    if (!(cash.top <= good.top)) fails.push('理由应当排在「买完现金剩」之后（同一段里）');
    if (next.top && !(good.top <= next.top)) fails.push('理由应当排在「这一次买地的账」之前');
  }
  if (WANT_DAY === 1) {
    // 这一天的判据是**两个方向**：判决句可见，而长尾句不可见（要滚）。把后者写成前者就是
    // 主人这次提醒的那种错 —— 页面不许把滚动区里的句子说成首屏内容。
    if (!bad.inside) fails.push('跳过这一侧的判决句「按这个估算收不回」不在首屏');
    if (skip.inside) fails.push('长尾句「跳过能保住这 N 现金」进了首屏 —— 页面的表述要跟着改');
  }
  if (cleanup.aliveAfterKill0 !== false) fails.push(`第 ${WANT_DAY} 天：浏览器没清干净`);
}

const out = { mode: 'buy-reason-probe', viewport: '390x844', days: perDay, fails };
await writeFile(join(HERE, 'buy-reason-probe.json'), JSON.stringify(out, null, 2) + '\n');
if (fails.length) { console.log('BUY-REASON: FAIL\n  · ' + fails.join('\n  · ')); process.exitCode = 1; }
else {
  const d3 = perDay.find((x) => x.day === 3) || perDay[0];
  const at = (p) => (d3.measured.items.find((x) => x.phrase === p) || {});
  console.log(`BUY-REASON: ok（390×844 首屏：现金 ${at('买完现金剩').top?.toFixed(1)} / `
    + `买这一侧的理由 ${at('能收回').top?.toFixed(1)}，框底 ${d3.measured.visibleBottom?.toFixed(1)}；`
    + `第 1 天跳过侧判决在框内、长尾句在框外）`);
}
