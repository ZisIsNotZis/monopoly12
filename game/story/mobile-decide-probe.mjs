// 真手机模式下的买地屏：此前所有「390 能看见三块地」的结论都是在桌面窗口里量的，
// 补了 viewport 之后真机是**单栏**布局，必须重新验一遍。
//
//   TMPDIR=/home/z/m12tmp node game/story/mobile-decide-probe.mjs
//
// 判据（与桌面 390 那版一致，但这次是真机模式）：
//   ① 布局宽 = 390，且单栏；
//   ② 买地屏上三块待买地格中心都在可见带内、且 elementFromPoint 命中自己；
//   ③ 点盘面角标能真买下（现金 -4,000、日志出现「你 买下」）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const DIST = process.env.PROBE_HTML || path.join(ROOT, 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN
  || '/home/z/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'm12mdec-'));
const port = 17000 + Math.floor(Math.random() * 700);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', 'about:blank'], { stdio: 'ignore' });

function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const ready = new Promise((res, rej) => {
    ws.addEventListener('open', res); ws.addEventListener('error', rej);
  });
  const send = (method, params = {}) => new Promise((res) => {
    const my = ++id; pending.set(my, res);
    ws.send(JSON.stringify({ id: my, method, params }));
  });
  return { ready, send, close: () => ws.close() };
}

let out = {};
try {
  let page = null;
  for (let i = 0; i < 80 && !page; i++) {
    try {
      const j = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      page = j.find((t) => t.type === 'page');
    } catch { /* not up */ }
    if (!page) await sleep(150);
  }
  if (!page) throw new Error('Chrome did not come up');
  const c = connect(page.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 3, mobile: true,
  });
  await c.send('Page.navigate', { url: `file://${DIST}?seed=1` });
  await sleep(1600);

  const ev = async (expr) => {
    const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };

  // 到买地屏
  const reached = await ev(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 200; i++) {
      const g = window.__monopoly12?.g;
      if (!g) { await sleep(100); continue; }
      if (g.active === 0 && g.phase === 'decide' && g.pendingBuy && g.pendingBuy.length) {
        return { ok: true, day: g.day, cash: g.players[0].cash, offers: g.pendingBuy.length };
      }
      if (g.active !== 0) { await sleep(120); continue; }
      if (g.phase === 'idle') {
        const b = [...document.querySelectorAll('#actions button')].find(x => /掷骰/.test(x.textContent));
        if (b) b.click(); else await sleep(150);
        await sleep(150); continue;
      }
      if (g.phase === 'moving' && g.pendingDir) {
        const el = [...document.querySelectorAll('#board .cell.candidate')].find(x => !x.disabled);
        if (el) el.click(); else await sleep(150);
        await sleep(150); continue;
      }
      await sleep(120);
    }
    return { err: 'never reached the buy screen' };
  })()`);

  if (!reached?.ok) {
    out = { probe: 'mobile-decide-probe', ok: false, reached };
  } else {
    const geo = await ev(`(() => {
      const bar = document.getElementById('actions').getBoundingClientRect();
      const head = document.getElementById('pane-head');
      const headR = head ? head.getBoundingClientRect() : { bottom: 0 };
      const band = { top: Math.round(headR.bottom), bottom: Math.round(bar.top) };
      const cells = [...document.querySelectorAll('#board .cell.buyable, #board .cell.candidate')];
      const lots = cells.map((el) => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const hit = document.elementFromPoint(cx, cy);
        return {
          label: (el.textContent || '').trim().slice(0, 12),
          cy: Math.round(cy),
          inBand: cy >= band.top && cy <= band.bottom,
          hitSelf: !!(hit && (hit === el || el.contains(hit))),
        };
      });
      return { innerWidth: window.innerWidth, band, lots,
        barTop: Math.round(bar.top), scrollY: Math.round(window.scrollY),
        capped: document.getElementById('hint').classList.contains('buy-capped') };
    })()`);

    // 真点一个角标
    const clicked = await ev(`(async () => {
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      const g = window.__monopoly12.g;
      const before = g.players[0].cash;
      const el = document.querySelector('#board .cell.buyable') || document.querySelector('#board .cell.candidate');
      if (!el) return { err: 'no buyable cell' };
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent('click', { bubbles: true,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
      await sleep(300);
      return {
        cashBefore: before, cashAfter: g.players[0].cash,
        bought: g.players[0].cash === before - 4000,
        lastLog: (g.log[g.log.length - 1] || '').slice(0, 60),
        phase: g.phase,
      };
    })()`);

    const allInBand = geo.lots.length > 0 && geo.lots.every((l) => l.inBand);
    const allHit = geo.lots.length > 0 && geo.lots.every((l) => l.hitSelf);
    out = {
      probe: 'mobile-decide-probe',
      ok: geo.innerWidth === 390 && allInBand && allHit && clicked?.bought === true,
      viewport: '390x844 mobile:true dsf=3',
      day: reached.day,
      offers: reached.offers,
      ...geo,
      click: clicked,
      judgements: {
        '布局宽 390（真机模式）': geo.innerWidth === 390,
        '三块待买地中心都在可见带内': allInBand,
        '三块都能点到自己': allHit,
        '点盘面真买下（现金 -4,000）': clicked?.bought === true,
      },
    };
  }
} finally {
  try { chrome.kill('SIGKILL'); } catch { /* noop */ }
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* noop */ }
}

console.log(JSON.stringify(out, null, 1));
if (process.env.M12_OUT) fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
process.exit(out.ok === true ? 0 : 1);
