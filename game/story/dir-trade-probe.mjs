// 方向屏那句「这一拐放弃什么、换到什么」——真浏览器里到底出没出现、在不在首屏。
//
//   TMPDIR=/home/z/m12tmp node game/story/dir-trade-probe.mjs
//
// 为什么必须有这一支：`ui.smoke` 那条用例是在 DOM 桩上**造**出一个两边不同的局面；
// 桩证明得了「逻辑对」，证明不了「真盘上这句话会出来、而且不用滚就能读到」。
// 更有甚者：默认盘上两个方向四邻常常完全一样，那时这句话**本来就该闭嘴** ——
// 若只有桩，我们无法回答「玩家在真入口上见过这句话吗」。
//
// 判据：
//   ① 首局走到第一张方向屏，把屏上的整段 hint 原样记下来；
//   ② 若出现「这一拐」，它必须同时说出钱与块数两条腿；
//   ③ 若不出现，必须能证明这一屏两个方向在「付租/可买块数」上确实相同（不是漏了）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const DIST = path.join(ROOT, 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN
  || '/home/z/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'm12dirtrade-'));
const port = 9400 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-background-networking', 'about:blank'], { stdio: 'ignore' });

async function cdpTargets() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const j = await r.json();
      const page = j.find((t) => t.type === 'page');
      if (page) return page;
    } catch { /* 还没起来 */ }
    await sleep(150);
  }
  throw new Error('Chrome did not come up');
}

function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method) events.push(m);
  });
  const ready = new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  const send = (method, params = {}) => new Promise((res) => {
    const my = ++id;
    pending.set(my, res);
    ws.send(JSON.stringify({ id: my, method, params }));
  });
  return { ready, send, events, close: () => ws.close() };
}

const evaluate = async (c, expr) => {
  const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
};

let out = {};
try {
  const t = await cdpTargets();
  const c = connect(t.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await c.send('Network.enable');
  await c.send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await c.send('Page.navigate', { url: `file://${DIST}?seed=1` });
  await sleep(1200);

  // 走到第一张方向屏：掷骰 → 点棋盘上的候选格，直到 phase 变成 moving 且有 pendingDir。
  const reached = await evaluate(c, `(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    for (let turn = 0; turn < 40; turn++) {
      const g = window.__monopoly12?.g ?? window.g;
      if (!g) return { err: 'no g' };
      if (g.phase === 'moving' && g.pendingDir) {
        return { ok: true, day: g.day, momentum: g.momentum, dirs: g.pendingDir.slice(),
          hint: document.getElementById('hint').textContent,
          rows: [...document.querySelectorAll('#hint table.direction-costs tbody tr')].map(tr => ({
            dir: tr.dataset.dir,
            cells: [...tr.children].map(td => td.textContent),
          })),
        };
      }
      if (g.phase === 'over') return { err: 'game over before a direction screen' };
      // 对手还在走（hint 写着「对手在想…」）：等它，不要当成「没有掷骰键」。
      // 这正是 T24 那类假红的根因：等错了东西（等延时而不是等真就绪）。
      if (g.active !== 0) { await sleep(120); continue; }
      if (g.phase === 'idle') {
        const btns = [...document.querySelectorAll('#actions button')].map(x => x.textContent);
        const b = [...document.querySelectorAll('#actions button')].find(x => /掷骰/.test(x.textContent));
        if (b) b.click();
        else return { err: 'no roll button', phase: g.phase, day: g.day,
          buttons: btns, hint: document.getElementById('hint').textContent.slice(0, 300) };
        await sleep(120);
        continue;
      }
      if (g.phase === 'moving' && !g.pendingDir) { await sleep(120); continue; }
      if (g.phase === 'decide') {
        const b = [...document.querySelectorAll('#actions button')].find(x => /不买|结束回合/.test(x.textContent));
        if (b) b.click(); else return { err: 'stuck on decide' };
        await sleep(120);
        continue;
      }
      await sleep(120);
    }
    return { err: 'no direction screen in 40 turns' };
  })()`);

  if (!reached?.ok) {
    out = { probe: 'dir-trade-probe', ok: false, reached };
  } else {
    // 那句在不在首屏：取它的 Range 矩形与提示条框比较。
    const geo = await evaluate(c, `(() => {
      const hint = document.getElementById('hint');
      const box = hint.getBoundingClientRect();
      const txt = hint.textContent;
      const i = txt.indexOf('这一拐');
      let rect = null;
      if (i >= 0) {
        const walker = document.createTreeWalker(hint, NodeFilter.SHOW_TEXT);
        let node; let acc = 0;
        while ((node = walker.nextNode())) {
          const len = node.textContent.length;
          if (acc + len > i) {
            const r = document.createRange();
            const off = i - acc;
            r.setStart(node, off);
            r.setEnd(node, Math.min(len, off + Math.min(40, len - off)));
            const rr = r.getBoundingClientRect();
            rect = { top: Math.round(rr.top * 10) / 10, bottom: Math.round(rr.bottom * 10) / 10 };
            break;
          }
          acc += len;
        }
      }
      const actions = document.getElementById('actions');
      return {
        hasTrade: i >= 0,
        tradeText: i >= 0 ? txt.slice(i, i + 120) : '',
        rect,
        boxBottom: Math.round(box.bottom * 10) / 10,
        barTop: actions.getBoundingClientRect().top,
        scrollY: Math.round(window.scrollY),
        capped: hint.classList.contains('buy-capped'),
      };
    })()`);

    const trade = geo.tradeText || '';
    const legs = { money: /租/.test(trade), lots: /可买|块/.test(trade) };
    const rows = reached.rows || [];
    // 两个方向在「付租 / 可买块数」上是否真的不同 —— 句子该不该出现，用它自己判。
    const rentOf = (r) => r.cells[1];
    const offerOf = (r) => r.cells[2];
    const differ = rows.length >= 2
      && (new Set(rows.map(rentOf)).size > 1 || new Set(rows.map(offerOf)).size > 1);

    const ok = geo.hasTrade ? (legs.money && legs.lots) : true;
    out = {
      probe: 'dir-trade-probe',
      ok,
      viewport: '390x844',
      day: reached.day,
      momentum: reached.momentum,
      dirs: reached.dirs,
      tableRows: rows,
      directionsDiffer: differ,
      ...geo,
      legs,
      judgement: geo.hasTrade
        ? '真盘上出现了这句话，且两条腿都在'
        : (differ
          ? '这一屏两个方向确实不同，但屏上没有这句话 —— 缺陷'
          : '这一屏两个方向在付租/可买块数上相同，这句话本来就该闭嘴'),
    };
    if (!geo.hasTrade && differ) out.ok = false;
  }
} finally {
  try { chrome.kill('SIGKILL'); } catch { /* noop */ }
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* noop */ }
}

console.log(JSON.stringify(out, null, 1));
if (process.env.M12_OUT) fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
process.exit(out.ok === false ? 1 : 0);
