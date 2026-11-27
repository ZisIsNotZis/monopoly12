// 对照回执的可复跑入口：种子 25 那一岔，两支各打一局，输出与主人回执同一形状的读数。
//
//   TMPDIR=$(mktemp -d) node game/story/contrast-replay.mjs
//   M12_OUT=game/story/contrast-replay.json node game/story/contrast-replay.mjs
//
// 为什么要有这一支：主人那份 `contrast-receipt/operator-play.mjs` 是**归档原稿** ——
// 它写着本机另一个项目的 Playwright 与浏览器绝对路径，还去找根目录不存在的 `game.html`，
// 在干净副本里跑不起来。这一支用**随源的离线单页**（`game/dist/monopoly12.html`）+ 与其它探针
// 相同的 Chrome 解析方式（`CHROME_BIN`，默认 puppeteer 缓存），因此可以照文档从干净副本复跑。
//
// 注意：这不是「重放主人的手指」。它用同一份产物、同一个种子、同一条后续买地规则，
// 走同一岔口，复现**两支都能走完、且结局不同**这件事；回执里的数字仍以主人那份为准。
import { spawn } from 'node:child_process';


import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { findChrome } from './chrome-path.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const DIST = path.join(ROOT, 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN || findChrome();
const SEED = Number(process.env.M12_SEED || 25);
const BUDGET_MS = Number(process.env.M12_BUDGET_MS || 60000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function playArm(dir) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'm12cr-'));
  // 端口不要自己抽：19000+random(700) 在两个并发运行相撞时（约 0.14%/对）会让第二个浏览器
  // 连到**第一个**的调试端口上，读到的却是另一局 —— 那种红更难查。
  // --remote-debugging-port=0 让 Chrome 自己分配，再从 DevToolsActivePort 读回来。
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', 'about:blank'], { stdio: 'ignore' });
  try {
    let page = null;
    for (let i = 0; i < 90 && !page; i++) {
      try {
        const portFile = path.join(profile, 'DevToolsActivePort');
        const port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
        const j = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        page = j.find((t) => t.type === 'page');
      } catch { /* not up yet */ }
      if (!page) await sleep(150);
    }
    if (!page) throw new Error('chrome did not start');
    const c = connect(page.webSocketDebuggerUrl);
    await c.ready;
    await c.send('Page.enable');
    await c.send('Runtime.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await c.send('Page.navigate', { url: `file://${DIST}?seed=${SEED}` });
    // 等**游戏对象**出现，而不是等一个固定毫秒数：机器忙的时候 1600ms 不够，
    // 下面的 ev() 就会读到 null 并报「no direction screen」——那种红看不出原因。
    {
      let up = false;
      for (let i = 0; i < 200 && !up; i++) {
        const r = await c.send('Runtime.evaluate', {
          expression: '!!(window.__monopoly12 && window.__monopoly12.g)', returnByValue: true });
        up = r.result?.result?.value === true;
        if (!up) await sleep(100);
      }
      if (!up) throw new Error('游戏对象在 20 秒内没出现（页面没起来）');
    }

    const ev = async (expr) => {
      const r = await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      // 这里的 `send()` 返回的是**整个 CDP 回包**（见上面的 connect：pending 拿到的是 m），
      // 所以 result / exceptionDetails 都在 r.result 下面 —— 与 steps.mjs、
      // short-fork-browser.mjs 不同：那两个的 send() 已经解到 m.result，才写成顶层 destructure。
      // 我曾按那两个的写法把这里改成 r.exceptionDetails：**改错了**，真正的页面错误
      // 反而读不到（主人用会抛错的本地页面反测指出）。保持 r.result.exceptionDetails。
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description
          || r.result.exceptionDetails.text);
      }
      return r.result?.result?.value;
    };

    // 找第一张方向屏（就是回执里的那一岔），记录屏面原文
    const fork = await ev(`(async () => {
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      for (let i = 0; i < 300; i++) {
        const g = window.__monopoly12?.g;
        if (!g) { await sleep(80); continue; }
        if (g.active === 0 && g.phase === 'moving' && g.pendingDir && g.pendingDir.length >= 2) {
          return { ok: true, day: g.day, dirs: g.pendingDir.slice(),
            hint: document.getElementById('hint').textContent };
        }
        if (g.active !== 0) { await sleep(80); continue; }
        if (g.phase === 'idle') {
          const b = [...document.querySelectorAll('#actions button')].find(x => /掷骰/.test(x.textContent));
          if (b) b.click(); else await sleep(100);
          await sleep(100); continue;
        }
        if (g.phase === 'moving' && g.pendingDir) {
          const el = [...document.querySelectorAll('#board .cell.candidate')].find(x => !x.disabled);
          if (el) el.click(); else await sleep(100);
          await sleep(100); continue;
        }
        if (g.phase === 'decide') {
          const b = [...document.querySelectorAll('#actions button')].find(x => /不买/.test(x.textContent));
          if (b) b.click(); else await sleep(100);
          await sleep(100); continue;
        }
        await sleep(80);
      }
      return { err: 'no direction screen' };
    })()`);
    if (!fork?.ok) return { dir, err: fork, elapsedMs: 0 };

    // 走这一支
    const took = await ev(`(async () => {
      const el = [...document.querySelectorAll('#board .cell.candidate')].find(x => x.dataset.dir === ${JSON.stringify(dir)});
      if (!el) return { err: 'candidate missing' };
      el.click();
      await new Promise(r => setTimeout(r, 300));
      return { ok: true };
    })()`);
    if (!took?.ok) return { dir, err: took, elapsedMs: 0 };

    // 一路到终局（买地按「有钱就买」这一条统一规则）
    const t0 = Date.now();
    // 预算传进页面里，卡住时自己收尾并报 timeout，而不是无限等（BUDGET_MS 先前声明了却没用上）。
    const end = await ev(`(async () => {
      const DEADLINE = Date.now() + ${BUDGET_MS};
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      let buttons = 0, firstBuy = null;
      let timedOut = false;
      for (let i = 0; i < 80000; i++) {
        if (Date.now() > DEADLINE) { timedOut = true; break; }
        const g = window.__monopoly12.g;
        if (g.phase === 'over') break;
        if (g.active !== 0) { await sleep(20); continue; }
        if (g.phase === 'idle') {
          const b = [...document.querySelectorAll('#actions button')].find(x => /掷骰/.test(x.textContent));
          if (b) { b.click(); buttons++; } else await sleep(20);
          continue;
        }
        if (g.phase === 'moving' && g.pendingDir) {
          const el = [...document.querySelectorAll('#board .cell.candidate')].find(x => !x.disabled);
          if (el) { el.click(); buttons++; } else await sleep(20);
          continue;
        }
        if (g.phase === 'decide') {
          const btns = [...document.querySelectorAll('#actions button')];
          const buyBtn = btns.find(x => /^买 /.test(x.textContent.trim()));
          if (buyBtn) {
            if (!firstBuy) firstBuy = { day: g.day, label: buyBtn.textContent.trim() };
            buyBtn.click();
          } else {
            const no = btns.find(x => /不买|结束回合/.test(x.textContent));
            if (no) no.click();
            else await sleep(20);
          }
          buttons++;
          continue;
        }
        await sleep(20);
      }
      const g = window.__monopoly12.g;
      const you = g.players[0];
      const lands = g.cells.filter(c => c.owner === 'you').length;
      return {
        timedOut,
        buttons, firstBuy, day: g.day, phase: g.phase,
        cash: you.cash, deposit: you.deposit, lands,
        // 页面没有把 assetsOf 暴露出来，所以资产从**状态栏**读 —— 那与回执里看到的同一个来源。
        assets: (() => {
          const st = document.getElementById('status').textContent;
          // 进行中的顶栏是「资产 你 12,642」，终局屏也是同一种写法，只是前面多了日期；
          // 两种都用同一个模式匹配：资产 你 <数字>，取第一个。
          // 注意：这段是**字符串**，会被送进页面执行 ⇒ 正则里的 \d 必须写成 \\d，
          // 否则模板字符串会把它吃掉、变成 [d,]，永远匹配不到数字（实测两支 assets 全 null）。
          const m = st.match(/资产 你 ([\\d,]+)/);
          return m ? Number(m[1].replace(/,/g, '')) : null;
        })(),
        status: document.getElementById('status').textContent,
        hint: document.getElementById('hint').textContent,
      };
    })()`);
    return { dir, fork: { day: fork.day, dirs: fork.dirs, hint: fork.hint }, ...end,
      elapsedMs: Date.now() - t0 };
  } finally {
    // 先温和地关，等它真的退出再删 profile：SIGKILL 之后立刻 rm 会在机器忙时删到一半失败，
    // 留下 /tmp 里的半截 profile（并发跑时更常见）。
    try { chrome.kill('SIGTERM'); } catch { /* noop */ }
    for (let i = 0; i < 40 && chrome.exitCode === null && chrome.signalCode === null; i++) await sleep(100);
    if (chrome.exitCode === null && chrome.signalCode === null) {
      try { chrome.kill('SIGKILL'); } catch { /* noop */ }
      await sleep(300);
    }
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 }); }
    catch { /* 删不掉也不算失败：这里不是清场判据 */ }
  }
}

const arms = [];
for (const d of ['南', '北']) arms.push(await playArm(d));

const byDir = Object.fromEntries(arms.map((a) => [a.dir, a]));
const out = {
  probe: 'contrast-replay',
  seed: SEED,
  url: `game/dist/monopoly12.html?seed=${SEED}`,
  viewport: '390x844 mobile:true',
  note: '这一支复现「同一岔口、两支都走得完且结局不同」。它不是重放主人那次手指；'
    + '回执里的具体数字以 game/story/contrast-receipt/operator-seed25-receipt.json 为准。',
  arms: byDir,
  checks: {
    '两支都到终局': arms.every((a) => a.phase === 'over' && !a.timedOut),
    '两支首买不同': byDir['南']?.firstBuy?.label !== byDir['北']?.firstBuy?.label,
    // 结局不同：资产不同，或者一支里有人破产而另一支没有 —— 两种都算「结局不同」。
    // 失败闭合：资产是这一支的主读数，读不到就不许通过（先前 null !== null 为 false，
    // 却因为另一条判据成立而整体 OK，把读数失败当成了证据）。
    '两支资产都读到了': typeof byDir['南']?.assets === 'number' && typeof byDir['北']?.assets === 'number',
    '两支结局不同': (byDir['南']?.assets !== byDir['北']?.assets)
      || (/破产/.test(byDir['南']?.hint || '') !== /破产/.test(byDir['北']?.hint || '')),
  },
};
out.ok = Object.values(out.checks).every(Boolean);
console.log(JSON.stringify(out, null, 1));
if (process.env.M12_OUT) fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
process.exit(out.ok ? 0 : 1);
