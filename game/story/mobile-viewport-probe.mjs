// 真手机模式验收：viewport meta 有没有让窄屏断点真正生效。
//
//   TMPDIR=/home/z/m12tmp node game/story/mobile-viewport-probe.mjs
//
// 起因（主人 2026-11-27 真机发现）：离线单页**没有 viewport meta**，于是手机浏览器按
// 980 CSS 像素排版、再缩到约 39.8% 显示 —— 390×844 的真手机看到的是「980 宽的双栏小字」，
// 所有 `max-width: 860px` 的规则**根本不会触发**。而此前所有窄屏量测都是在桌面窗口里把
// 宽度调成 390 做的（那是真的 390 CSS 像素，所以一直没暴露）。
//
// 这一支用 **CDP 的真手机模式**（Emulation.setDeviceMetricsOverride + mobile:true），
// 这一档才会让 `width=device-width` 与 980 回退的差别显现出来。
// 判据：
//   ① 布局宽度 = 设备宽度（390），不是 980；
//   ② 页面上确实生效了窄屏断点（单栏：侧栏在棋盘下方，而不是并排）；
//   ③ 两个候选格的中心点都命中它们自己（能点到）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const DIST = process.env.PROBE_HTML || path.join(ROOT, 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN
  || '/home/z/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'm12vp-'));
const port = 15000 + Math.floor(Math.random() * 900);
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
    } catch { /* not up yet */ }
    if (!page) await sleep(150);
  }
  if (!page) throw new Error('Chrome did not come up');
  const c = connect(page.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  // 真手机：mobile:true 才会启用「窄屏/980 回退」这一套行为
  await c.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 3, mobile: true,
  });
  await c.send('Page.navigate', { url: `file://${DIST}?seed=1` });
  await sleep(1500);

  const ev = async (expr) => {
    const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };

  // 走到第一张方向屏（与 dir-trade-probe 同一条路，但这次要拿真机读数）
  const reached = await ev(`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    for (let turn = 0; turn < 40; turn++) {
      const g = window.__monopoly12?.g;
      if (!g) return { err: 'no g' };
      if (g.phase === 'moving' && g.pendingDir) return { ok: true, day: g.day, dirs: g.pendingDir.slice() };
      if (g.phase === 'over') return { err: 'over' };
      if (g.active !== 0) { await sleep(120); continue; }
      if (g.phase === 'idle') {
        const b = [...document.querySelectorAll('#actions button')].find(x => /掷骰/.test(x.textContent));
        if (b) b.click(); else return { err: 'no roll' };
        await sleep(120); continue;
      }
      if (g.phase === 'decide') {
        const b = [...document.querySelectorAll('#actions button')].find(x => /不买|结束回合/.test(x.textContent));
        if (b) b.click(); else return { err: 'stuck' };
        await sleep(120); continue;
      }
      await sleep(120);
    }
    return { err: 'no dir screen' };
  })()`);

  if (!reached?.ok) {
    out = { probe: 'mobile-viewport-probe', ok: false, reached };
  } else {
    const geo = await ev(`(() => {
      const doc = document.documentElement;
      const board = document.getElementById('board-pane');
      const side = document.getElementById('side');
      const b = board.getBoundingClientRect();
      const s = side.getBoundingClientRect();
      const cands = [...document.querySelectorAll('#board .cell.candidate')].map((el) => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const hit = document.elementFromPoint(cx, cy);
        return { dir: el.dataset.dir, cx: Math.round(cx), cy: Math.round(cy),
          hitSelf: !!(hit && (hit === el || el.contains(hit))), w: Math.round(r.width) };
      });
      return {
        innerWidth: window.innerWidth,
        clientWidth: doc.clientWidth,
        // 单栏 = 侧栏整块落在棋盘下方；双栏 = 并排
        stacked: s.top >= b.bottom - 1,
        boardWidth: Math.round(b.width),
        boardBottom: Math.round(b.bottom),
        sideTop: Math.round(s.top),
        cands,
      };
    })()`);

    const wide = geo.innerWidth > 500;
    const allHit = geo.cands.length >= 2 && geo.cands.every((x) => x.hitSelf);
    out = {
      probe: 'mobile-viewport-probe',
      ok: !wide && geo.stacked && allHit,
      viewport: '390x844 mobile:true dsf=3',
      html: path.basename(DIST),
      day: reached.day,
      dirs: reached.dirs,
      ...geo,
      judgements: {
        '布局宽度是设备宽而不是 980': !wide,
        '窄屏断点生效（单栏：侧栏在棋盘下方）': geo.stacked,
        '两个候选格中心都能点到自己': allHit,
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
