// #4395：决定那一刻屏幕上的数，必须与账本一致 —— 真入口、三种宽度、两条真路线。
//
//   node game/story/ledger-4395-probe.mjs
//   CHROME_BIN=<Chrome for Testing 149 headless shell> node game/story/ledger-4395-probe.mjs
//
// 为什么必须是真浏览器：这一轮改的全是**屏幕**（按钮上的数、报价里的账、结算那句）。
// DOM 桩证明得了字符串，证明不了「这个数在真盘上等于引擎现算的数」「不滚就看得见」。
//
// 两条路线取自 2026-11-30 的两个盲玩（自然的操作，不是为验证挑的）：
//   A. 触摸 360×640 · 经营试玩 · 买地屏：买完付完这一停只剩 478。那位同伴是靠这个数
//      拒绝了一块「估收 19 次」的地，而当时这个数只在一段要内部滚动的正文里。
//   B. 桌面 1280×900 · 经营试玩 · 第 2 天断口 (3,3)：开发 4,500，资产只按 4,000 计回；
//      那位同伴付完才发现少了 500，而同一屏的抵押键副标题写着「≈0 次租」。
//
// 判据（每条都能红）：
//   B3  断口报价写出「资产只按 landValue() 计回，另 (cost−landValue()) 是施工费」
//   B4  报价的「往后约 K 次」== 同一屏抵押键的「押掉后少收≈K 次租」（同一个 stopsAhead）
//   B5  真按一次「开发」：现金 −=cost、资产 −=(cost−landValue())、那一格归你
//   B7  「留断」在底栏是一个真键，且报价「按「…」」引用的就是它
//   A3  买地键上的「手头剩 N」== purchaseFunds − 地价 − landingRent（引擎现算）
//   A4  「不买」键上的「手头 M」== purchaseFunds − landingRent
//   A5  两个键在首屏可视区内（不用滚就能按）—— 这正是那一屏原来的病
//   S6  结算屏不再出现方向建议三件套
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { findChrome } from './chrome-path.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const DIST = path.join(ROOT, 'game', 'dist', 'monopoly12.html');
const OUT = path.join(ROOT, 'game', 'story', 'ledger-4395');
const SHOTS = path.join(OUT, 'shots');
const CHROME = process.env.CHROME_BIN || findChrome();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(SHOTS, { recursive: true });

const results = { probe: 'ledger-4395', artifact: null, checks: [], routes: {} };
const fail = (id, why, extra = {}) => {
  results.checks.push({ id, ok: false, why, ...extra });
  console.error(`FAIL ${id}: ${why}`);
  process.exitCode = 1;
};
const good = (id, why, extra = {}) => {
  results.checks.push({ id, ok: true, why, ...extra });
  console.log(`  ok  ${id}  ${why}`);
};

function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const ready = new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const send = (method, params = {}) => new Promise((res) => {
    const my = ++id; pending.set(my, res); ws.send(JSON.stringify({ id: my, method, params }));
  });
  return { ready, send, close: () => ws.close() };
}

async function withBrowser(fn) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'm12-4395-'));
  const port = 9600 + Math.floor(Math.random() * 300);
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--hide-scrollbars',
    'about:blank'], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    try {
      const j = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = j.find((t) => t.type === 'page');
    } catch { /* 还没起来 */ }
    if (!target) await sleep(150);
  }
  if (!target) throw new Error('Chrome did not come up');
  const c = connect(target.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Network.enable');
  // 只允许 file:// 这一页：任何外发请求都会让「无外部请求」那句变成空话。
  await c.send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  try {
    await fn(c);
  } finally {
    c.close();
    try { chrome.kill('SIGKILL'); } catch { /* noop */ }
    await sleep(300);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* noop */ }
  }
}

async function evaluate(c, expression) {
  const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1200));
  return r.result?.result?.value;
}

async function viewport(c, width, height) {
  await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
}

async function goto(c, query) {
  await c.send('Page.navigate', { url: `file://${DIST}${query}` });
  await sleep(900);
}

async function shot(c, name) {
  const r = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.result.data, 'base64'));
}

/* 屏幕快照：只读玩家真能看到的东西（DOM 文本 + 按钮几何），外加引擎状态。
 * 不读渲染函数的内部变量 —— 否则测的是我的代码，不是玩家看到的那一屏。 */
const SNAP = `(() => {
  const api = window.__monopoly12;
  const g = api.g;
  const bar = document.getElementById('actions');
  const btns = [...bar.children];
  return {
    day: g.day, phase: g.phase, active: g.active,
    cash: g.players[0].cash, deposit: g.players[0].deposit,
    assets: api.assetsOf(),
    funds: api.purchaseFunds(), rent: api.landingRent(),
    landValue: api.landValue(), developCost: api.developGapCost(),
    viewport: [window.innerWidth, window.innerHeight], scrollY: Math.round(window.scrollY),
    hint: document.getElementById('hint').textContent,
    actions: btns.map(b => b.textContent),
    actionRects: btns.map(b => { const r = b.getBoundingClientRect();
      return { text: b.textContent, top: Math.round(r.top), bottom: Math.round(r.bottom) }; }),
    topbar: document.getElementById('status').textContent,
  };
})()`;

const snap = (c) => evaluate(c, SNAP);

/* 用真按钮把经营试玩开到「断口贴着我、还没掷骰」那一屏（= 桌面盲玩第 2 天的局面）。
 * 只点底栏与棋盘上带 data-dir 的格子；不碰引擎。 */
const WALK = `(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const g = window.__monopoly12.g;
  const acts = () => [...document.getElementById('actions').children];
  const click = (re) => { const b = acts().find(x => re.test(x.textContent)); if (b) b.click(); return b ? b.textContent : null; };
  for (let guard = 0; guard < 60; guard++) {
    if (g.phase === 'over') return { err: 'over' };
    if (g.active !== 0) { await sleep(450); continue; }
    const hint = document.getElementById('hint').textContent;
    if (g.phase === 'idle') {
      if (/怎么用断口/.test(hint)) return { ok: true, day: g.day, hint };
      if (!click(/留断/) && !click(/^掷骰$/)) return { err: 'no idle button' };
      await sleep(320); continue;
    }
    if (g.phase === 'moving') {
      const cells = [...document.querySelectorAll('#board [data-dir]')];
      const pick = cells.find(el => el.dataset.dir === '南') || cells[0];
      if (!pick) return { err: 'no direction cell' };
      pick.click(); await sleep(320); continue;
    }
    if (g.phase === 'decide') {
      if (click(/^继续移动$/)) { await sleep(320); continue; }
      if (!click(/^不买/) && !click(/留断/) && !click(/^结束回合/)) return { err: 'stuck on decide' };
      await sleep(320); continue;
    }
    await sleep(200);
  }
  return { err: 'never reached the gap screen' };
})()`;

/* 走一条真实路线：第 1 天起一路「留断 / 不买 / 结束回合」，方向总选第一个候选格，
 * 直到遇上一张**这一停真的要先付租**（landingRent > 0）的买地屏 —— 那就是 2026-11-30
 * 360 那位同伴卡住的那类屏（#4395 要把它上面的数搬到按键上）。 */
const WALK_TO_BUY = `(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const api = window.__monopoly12, g = api.g;
  const acts = () => [...document.getElementById('actions').children];
  const click = (re) => { const b = acts().find(x => re.test(x.textContent)); if (b) b.click(); return b ? b.textContent : null; };
  for (let guard = 0; guard < 400; guard++) {
    if (g.phase === 'over') return { err: 'over', day: g.day };
    if (g.active !== 0) { await sleep(420); continue; }
    const buys = acts().filter(b => b.textContent.startsWith('买 ('));
    if (g.phase === 'decide' && buys.length && api.landingRent() > 0) {
      return { ok: true, day: g.day, rent: api.landingRent() };
    }
    if (g.phase === 'idle') { click(/留断/) || click(/^掷骰$/); await sleep(300); continue; }
    if (g.phase === 'moving') {
      const cells = [...document.querySelectorAll('#board [data-dir]')];
      const pick = cells.find(el => el.dataset.dir === '南') || cells[0];
      if (!pick) return { err: 'no direction cell at day ' + g.day };
      pick.click(); await sleep(300); continue;
    }
    if (g.phase === 'decide') {
      if (click(/^继续移动$/)) { await sleep(300); continue; }
      if (!click(/^不买/) && !click(/留断/) && !click(/^结束回合/)) return { err: 'stuck at day ' + g.day };
      await sleep(300); continue;
    }
    await sleep(180);
  }
  return { err: 'guard exhausted' };
})()`;

const money = (s) => Number(String(s).replace(/[^\d-]/g, ''));

async function routeGap(c) {
  await viewport(c, 1280, 900);
  await goto(c, '?trial=road-collapse&seed=5');
  const reached = await evaluate(c, WALK);
  if (!reached?.ok) { fail('B0', '没走到断口那一屏：' + JSON.stringify(reached)); return; }
  const s = await snap(c);
  await shot(c, 'B1-desktop-gap-offer.png');
  results.routes.desktopGap = { day: s.day, hint: s.hint, actions: s.actions };

  /* B8：4,500 那两个数必须在**按键紧贴着的报价里**，而且两个宽度都不滚就能看到。
   * 同时固定一个几何事实：报价每多一行，360×640 的棋盘就下沉一行，把玩家脚下那格推到
   * 固定底栏底下（实测 134px → 153px 时 cell2Bottom 481 → 500，而底栏顶在 488）。
   * 所以这里同时量「报价高度」与「那格还在不在栏上方」，两个都必须在。
   * 为什么数字不塞进按键：360 下两个键并排，多一行就会把底栏抬高，效果相同。 */
  const devBtnDesktop = s.actions.find((a) => a.startsWith('开发 (3,3)'));
  const assetLine = `资产记 ${s.landValue.toLocaleString()}，${(s.developCost - s.landValue).toLocaleString()} 施工费`;
  if (devBtnDesktop && devBtnDesktop === `开发 (3,3) · 付 ${s.developCost.toLocaleString()}`
    && s.hint.includes(assetLine)) {
    good('B8a', '桌面：开发键一行只写价，紧贴的报价里写着资产口径与往后次数', { button: devBtnDesktop });
  } else {
    fail('B8a', '开发键或资产口径不符', { button: devBtnDesktop, hintHas: s.hint.includes(assetLine) });
  }
  await viewport(c, 360, 640);
  await goto(c, '?trial=road-collapse&seed=5');
  const narrowReach = await evaluate(c, WALK);
  if (!narrowReach?.ok) fail('B8b', '360×640 没走到断口那一屏：' + JSON.stringify(narrowReach));
  else {
    const n = await snap(c);
    await shot(c, 'B3-narrow-gap-offer.png');
    results.routes.narrowGap = { day: n.day, hint: n.hint, actions: n.actions, actionRects: n.actionRects };
    const devBtn = n.actions.find((a) => a.startsWith('开发 (3,3)'));
    const devRect = n.actionRects.find((r) => r.text.startsWith('开发 (3,3)'));
    const inView = devRect && devRect.top >= 0 && devRect.bottom <= 640;
    // 报价是否完整可见：它就在底栏正上方，所以量那段「资产只按…」的下沿。
    const noteBottom = await evaluate(c, `(() => {
      const h = document.getElementById('hint');
      const p = [...h.querySelectorAll('p, span')].find(e => /资产记/.test(e.textContent));
      const target = p || h;
      const r = target.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), found: !!p };
    })()`);
    const oneLine = devBtn === `开发 (3,3) · 付 ${n.developCost.toLocaleString()}`;
    const noteVisible = noteBottom.found && noteBottom.bottom <= 640;
    if (oneLine && inView && noteVisible && n.hint.includes(`资产记 ${n.landValue.toLocaleString()}，${(n.developCost - n.landValue).toLocaleString()} 施工费`)) {
      good('B8b', `360×640：开发键一行（y ${devRect.top}–${devRect.bottom}），资产口径那段完整可见（下沿 ${noteBottom.bottom} < 640）`);
    } else {
      fail('B8b', '360×640 开发键或报价不符', { devBtn, devRect, noteBottom, height: 640 });
    }
    // 窄屏上四条键（挖通 / 开发 / 留断 / 退出）必须都能点到；否则「选择」是假的。
    const keys = ['挖通 (3,3) · 付 500', '开发 (3,3)', '留断 · 不花钱，掷骰'];
    const missing = keys.filter((k) => !n.actionRects.some((r) => r.text.startsWith(k)));
    if (!missing.length) good('B8c', '360×640 三个选项都在底栏里（挖通 / 开发 / 留断）');
    else fail('B8c', '360×640 有选项没渲染', { missing, actions: n.actions });
    // 报价不得把玩家脚下那格（断口 (3,3) 与它两侧的路面）推到固定底栏底下。
    const geom = await evaluate(c, `(() => {
      const bar = document.getElementById('actions').getBoundingClientRect();
      const note = document.querySelector('.road-response-note').getBoundingClientRect();
      const pick = (x, y) => { const el = document.querySelector('.cell[data-col="' + x + '"][data-row="' + y + '"]');
        const r = el.getBoundingClientRect();
        return { x, y, top: Math.round(r.top), bottom: Math.round(r.bottom), clear: r.bottom <= bar.top }; };
      return { barTop: Math.round(bar.top), noteH: Math.round(note.height),
               cells: [pick(3, 2), pick(3, 3), pick(3, 4)] };
    })()`);
    results.routes.narrowGap.geometry = geom;
    if (geom.cells.every((x) => x.clear)) {
      good('B8d', `360×640 报价 ${geom.noteH}px，断口两侧三格都在底栏（顶 ${geom.barTop}）之上`, { geom });
    } else {
      fail('B8d', '360×640 报价把棋盘格顶到了底栏下面', { geom });
    }
  }
  await viewport(c, 1280, 900);
  await goto(c, '?trial=road-collapse&seed=5');
  const back = await evaluate(c, WALK);
  if (!back?.ok) { fail('B0b', '回到桌面后又没走到断口：' + JSON.stringify(back)); return; }

  // B3：资产口径写在报价里，且与引擎两个函数逐位一致（资产记 landValue，另 500 是施工费）
  const want = `资产记 ${s.landValue.toLocaleString()}，${(s.developCost - s.landValue).toLocaleString()} 施工费`;
  if (s.hint.includes(want)) good('B3', '报价写出资产口径：' + want);
  else fail('B3', '报价缺资产口径', { want, hint: s.hint });

  /* B4：报价的「往后约 K 次」必须是**引擎现算的那个数**（不是同一屏有没有别的键）。
   * 为什么不再拿抵押键当参照：第 2 天这一屏上根本没有抵押键（那时玩家没有可押的地），
   * 拿它当判据的话这条会「因为参照物不在」而红 —— 那是量具的错，不是屏的错。
   * 真正要守的是：屏上那个数 == `stopsAhead()` 在**这一局、这一格、这个窗口**上算出的数。
   * 抵押键若同屏存在，再额外要求两边相等（同一把尺不许分两处算）。 */
  const kDev = Number((s.hint.match(/四邻 282，往后≈(\d+) 次/) || [])[1]);
  const kEngine = await evaluate(c, `(() => {
    const api = window.__monopoly12, g = api.g;
    const cell = g.cells.find(c => c.col === 3 && c.row === 3);
    return { hits: api.stopsAhead(cell), window: api.forecastWindow() };
  })()`);
  const mort = s.actions.find((a) => a.startsWith('抵押'));
  const kMort = mort ? Number((mort.match(/押掉后少收≈(\d+) 次租/) || [])[1]) : null;
  if (Number.isFinite(kDev) && kDev === kEngine.hits && (mort ? kMort === kDev : true)) {
    good('B4', `报价的「往后约 ${kDev} 次」== 引擎 stopsAhead（窗口 ${kEngine.window} 天）`
      + (mort ? `，也 == 同屏抵押键` : '；这一屏没有抵押键，不拿它当参照'),
    { kDev, kEngine, mortgage: mort || null });
  } else {
    fail('B4', '报价的次数与引擎现算不符', { kDev, kEngine, kMort, mortgage: mort || null });
  }

  /* B7：留断 必须同时是「报价里一句可读的定义」与「底栏里一个真能按的键」。
   * 定义句点名了按哪儿（底栏那颗键），键本身写着「留断 · 不花钱，掷骰」。 */
  const defined = /留断 = 两项都不做，付 0，按底栏那颗键/.test(s.hint);
  const leaveKey = s.actions.find((a) => a.startsWith('留断 · 不花钱，'));
  if (defined && leaveKey) good('B7', `留断 有动作定义，且底栏真键是「${leaveKey}」`, { leaveKey });
  else fail('B7', '留断 没有可读定义或底栏没有对应的键', { defined, leaveKey, actions: s.actions });

  // B5：真按一次「开发」，账与按下前算的一致
  const press = await evaluate(c, `(() => {
    const api = window.__monopoly12, g = api.g;
    const b = [...document.getElementById('actions').children].find(x => /^开发 \\(3,3\\)/.test(x.textContent));
    if (!b) return { err: 'no develop button' };
    const before = { cash: g.players[0].cash, assets: api.assetsOf() };
    b.click();
    const cell = g.cells.find(c => c.col === 3 && c.row === 3);
    return { before, after: { cash: g.players[0].cash, assets: api.assetsOf(), owner: cell.owner, kind: cell.kind } };
  })()`);
  if (press.err) fail('B5', press.err);
  else {
    const dCash = press.after.cash - press.before.cash;
    const dAssets = press.after.assets - press.before.assets;
    const okCash = dCash === -s.developCost;
    const okAssets = dAssets === -(s.developCost - s.landValue);
    if (okCash && okAssets && press.after.owner === 'you') {
      good('B5', `按下开发：现金 ${dCash}、资产 ${dAssets}、那一格归你`, { dCash, dAssets });
    } else {
      fail('B5', '按下开发的账与按钮/资产式不符',
        { dCash, dAssets, expectCash: -s.developCost, expectAssets: -(s.developCost - s.landValue), after: press.after });
    }
  }
  const afterGap = await snap(c);
  results.routes.desktopGap.afterDevelop = { cash: afterGap.cash, assets: afterGap.assets, hint: afterGap.hint, actions: afterGap.actions };
  await shot(c, 'B2-desktop-after-develop-4500.png');

  /* C1：留断支**真的不产生租也不花钱**。同一局、同一个断口、**不按开发也不按挖通**，
   * 直接走完这一回合再掷到第 3 天：现金不该因为断口少一分，租金收入也不该 +282。
   * 这条是对「留断 = 0 元空白」的反面证据：它必须是一个没有代价的选项，而不是一个隐形花费。 */
  await goto(c, '?trial=road-collapse&seed=5');
  const left = await evaluate(c, `(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const api = window.__monopoly12, g = api.g;
    const acts = () => [...document.getElementById('actions').children];
    const click = (re) => { const b = acts().find(x => re.test(x.textContent)); if (b) b.click(); return b ? b.textContent : null; };
    const toGap = async () => {
      for (let i = 0; i < 60; i++) {
        if (g.phase === 'over') return false;
        if (g.active !== 0) { await sleep(420); continue; }
        if (g.phase === 'idle' && /怎么用断口/.test(document.getElementById('hint').textContent)) return true;
        if (g.phase === 'idle') { click(/留断/) || click(/^掷骰$/); await sleep(300); continue; }
        if (g.phase === 'moving') {
          const cells = [...document.querySelectorAll('#board [data-dir]')];
          const pick = cells.find(el => el.dataset.dir === '南') || cells[0];
          if (!pick) return false; pick.click(); await sleep(300); continue;
        }
        if (g.phase === 'decide') {
          if (click(/^继续移动$/)) { await sleep(300); continue; }
          if (!click(/^不买/) && !click(/留断/) && !click(/^结束回合/)) return false;
          await sleep(300); continue;
        }
        await sleep(150);
      }
      return false;
    };
    if (!(await toGap())) return { err: 'no gap screen' };
    const atGap = { day: g.day, cash: g.players[0].cash, deposit: g.players[0].deposit,
                    assets: api.assetsOf(), owners: g.cells.filter(c => c.owner === 'you').length,
                    logLen: g.log.length };
    const label = click(/^留断/);
    if (!label) return { err: 'no 留断 button' };
    await sleep(400);
    // 对手回合跑完，回到我掷骰前那一屏
    for (let i = 0; i < 20 && g.active !== 0; i++) await sleep(300);
    const after = { day: g.day, cash: g.players[0].cash, deposit: g.players[0].deposit,
                    assets: api.assetsOf(), owners: g.cells.filter(c => c.owner === 'you').length,
                    phase: g.phase };
    const newLines = g.log.slice(atGap.logLen);
    return { atGap, after, label, newLines,
             rentsInNewLines: newLines.filter(l => /租金/.test(l)),
             deltaCash: after.cash - atGap.cash, deltaDeposit: after.deposit - atGap.deposit,
             deltaOwners: after.owners - atGap.owners };
  })()`);
  results.routes.leaveGap = left;
  if (left?.err) fail('C1', '留断支没跑成：' + left.err);
  else {
    /* 留断 = 不挖通也不开发。它必须是一个**零代价**选项：
     *   · 不买地（地块数不变、存款不变）；
     *   · 不产生租（日志里没有新的「租金」行）；
     *   · 现金变化只可能来自回合收入 200 的整数倍（`ECON.turnIncome`），断口不收钱也不扣钱。
     * 三个条件任一破了，就说明「留断」在暗地里花了钱或收了钱。 */
    const incomeOk = left.deltaCash % 200 === 0;
    if (left.deltaOwners === 0 && left.deltaDeposit === 0 && left.rentsInNewLines.length === 0 && incomeOk) {
      good('C1', `留断零代价：现金 +${left.deltaCash}（只有回合收入 200 的倍数）、存款 0、地块 0、租金行 0`,
        { atGap: left.atGap, after: left.after, newLines: left.newLines });
    } else {
      fail('C1', '留断支产生了额外变化', {
        deltaOwners: left.deltaOwners, deltaDeposit: left.deltaDeposit,
        deltaCash: left.deltaCash, rents: left.rentsInNewLines, newLines: left.newLines });
    }
  }
}

async function routeBuy(c, width, height, tag) {
  await viewport(c, width, height);
  await goto(c, '?trial=road-collapse&seed=5');
  const reached = await evaluate(c, WALK_TO_BUY);
  if (!reached?.ok) { fail(`${tag}0`, `${width}×${height} 没走到带租的买地屏：` + JSON.stringify(reached)); return; }
  const s = await snap(c);
  await shot(c, `${tag}1-buy-screen.png`);
  results.routes[`buy${width}`] = { day: s.day, hint: s.hint, actions: s.actions, actionRects: s.actionRects };

  const buy = s.actions.find((a) => a.startsWith('买 ('));
  const skip = s.actions.find((a) => a.startsWith('不买 · 手头'));
  if (!buy || !skip) { fail(`${tag}1`, '买地屏缺键', { actions: s.actions }); return; }

  const wantBuy = s.funds - s.landValue - s.rent;
  const wantSkip = s.funds - s.rent;
  const gotBuy = money((buy.match(/手头剩 ([\d,-]+)/) || [])[1]);
  const gotSkip = money((skip.match(/手头 ([\d,]+)/) || [])[1]);
  if (gotBuy === wantBuy) good(`${tag}3`, `买键「手头剩 ${gotBuy}」== 可用 ${s.funds} − 地价 ${s.landValue} − 本停租 ${s.rent}`);
  else fail(`${tag}3`, '买键上的手头与引擎不符', { gotBuy, wantBuy, buy, funds: s.funds, rent: s.rent });
  if (gotSkip === wantSkip) good(`${tag}4`, `不买键「手头 ${gotSkip}」== 可用 ${s.funds} − 本停租 ${s.rent}`);
  else fail(`${tag}4`, '不买键上的手头与引擎不符', { gotSkip, wantSkip, skip });

  const both = s.actionRects.filter((r) => r.text.startsWith('买 (') || r.text.startsWith('不买 · 手头'));
  const inView = both.length > 0 && both.every((r) => r.top >= 0 && r.bottom <= height);
  const buyRect = both.find((r) => r.text.startsWith('买 ('));
  if (inView) good(`${tag}5`, `首屏内可点（买键 y ${buyRect.top}–${buyRect.bottom} / 视口 0–${height}，scrollY ${s.scrollY}）`);
  else fail(`${tag}5`, '买/不买键不在首屏', { actionRects: s.actionRects, height });

  /* A6：真按一下那个买键，账面必须就是按钮上写的那个数。
   * 这一条是「屏幕上的数 == 账本」的最后一环 —— 前三条只证明字面相等，
   * 这条证明引擎照着同一套规则扣钱：现金 + 存款一起扣地价，再结这一停的租。
   * 只在 1280 那一次跑（三次跑同一个子，会重复把这一局往前推，没必要）。 */
  if (tag !== 'A1280') return;
  const press = await evaluate(c, `(() => {
    const api = window.__monopoly12, g = api.g;
    const b = [...document.getElementById('actions').children].find(x => x.textContent.startsWith('买 ('));
    if (!b) return { err: 'no buy button' };
    const before = { cash: g.players[0].cash, deposit: g.players[0].deposit, assets: api.assetsOf(), day: g.day };
    b.click();
    const bought = g.cells.filter(c => c.owner === 'you').length;
    return { before, day: g.day, bought,
             afterBuy: { cash: g.players[0].cash, deposit: g.players[0].deposit, assets: api.assetsOf() } };
  })()`);
  if (press.err) { fail(`${tag}6`, press.err); return; }
  // 结算在同一个按钮里紧接着发生（`finishPlayerTurn`），所以拿「按完之后」的现金与存款去对
  // 「按下前 − 地价 − 本停租」；它必须与按钮上那个数逐位相等。
  const cashOut = press.before.cash + press.before.deposit - press.afterBuy.cash - press.afterBuy.deposit;
  const want = s.landValue + s.rent;
  if (cashOut === want && press.bought === 1) {
    good(`${tag}6`, `真按买：两本账共付出 ${cashOut}（地价 ${s.landValue} + 本停租 ${s.rent}），买下 1 块`,
      { before: press.before, afterBuy: press.afterBuy });
  } else {
    fail(`${tag}6`, '按下买之后的两本账与按钮不符', { cashOut, want, press });
  }
}

async function routeSettlement(c) {
  await viewport(c, 1280, 900);
  await goto(c, '?seed=1');
  // 默认入口先停在「玩法选择」页（普通局 / 经营试玩 两张卡）。
  // 结算那句建议只在普通局里有，所以必须真按一下「开始普通局」。
  await evaluate(c, `(() => { const b = document.getElementById('launch-normal'); if (b && !document.getElementById('launch').hidden) b.click(); return true; })()`);
  await sleep(700);
  const played = await evaluate(c, `(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const g = window.__monopoly12.g;
    const acts = () => [...document.getElementById('actions').children];
    const click = (re) => { const b = acts().find(x => re.test(x.textContent)); if (b) b.click(); return !!b; };
    for (let guard = 0; guard < 400; guard++) {
      if (g.phase === 'over') return { ok: true, day: g.day };
      if (g.active !== 0) { await sleep(400); continue; }
      if (g.phase === 'idle') { if (!click(/快进/) && !click(/^掷骰$/)) { await sleep(300); } await sleep(240); continue; }
      if (g.phase === 'moving') {
        const cells = [...document.querySelectorAll('#board [data-dir]')];
        if (cells.length) cells[0].click();
        await sleep(240); continue;
      }
      if (g.phase === 'decide') {
        if (click(/^继续移动$/)) { await sleep(240); continue; }
        if (!click(/^不买/) && !click(/^结束回合/) && !click(/快进/)) return { err: 'stuck', day: g.day };
        await sleep(240); continue;
      }
      await sleep(180);
    }
    return { err: 'guard exhausted', day: g.day };
  })()`);
  const s = await snap(c);
  await shot(c, 'S1-settlement.png');
  results.routes.settlement = { played, hint: s.hint, actions: s.actions, topbar: s.topbar };
  if (!played?.ok) { fail('S0', '没走到结算：' + JSON.stringify(played)); return; }
  const banned = ['试试走一条少付租的路', '试试少买一块', '试试选一条有地可买的路'];
  const hit = banned.filter((b) => s.hint.includes(b));
  if (!hit.length) good('S6', '结算屏不再给出没有依据的方向建议');
  else fail('S6', '结算屏仍有方向建议', { hit, hint: s.hint });
  if (s.hint.includes('重开一局 · 同一串骰子')) good('S7', '结算屏仍然指出真正能重开的那个键');
  else fail('S7', '结算屏没指向重开键', { hint: s.hint });
}

/* D：普通局前五天的屏幕必须**逐字未变**。
 * 这一轮只动经营试玩的两屏与结算那句；普通局前五天一个像素都不该挪。
 * 做法：用同一串固定操作把 seed=1 的普通局推到第 5 天，每一屏的 hint + 按钮文本 + 顶栏
 * 收集成一个数组，存下来；与上一版（`git show <base>:game/dist/...`）同一套操作跑出来的数组
 * 逐项相等。旧产物从 git 里现取，不靠本地副本，所以这条件是重跑得出来的。 */
const ORDINARY_RUN = `(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const g = window.__monopoly12.g;
  const acts = () => [...document.getElementById('actions').children];
  const click = (re) => { const b = acts().find(x => re.test(x.textContent)); if (b) b.click(); return b ? b.textContent : null; };
  const screens = [];
  const grab = () => screens.push({
    day: g.day, phase: g.phase,
    hint: document.getElementById('hint').textContent,
    actions: acts().map(b => b.textContent),
    status: document.getElementById('status').textContent,
  });
  const start = document.getElementById('launch');
  if (start && !start.hidden) { document.getElementById('launch-normal').click(); await sleep(500); }
  for (let guard = 0; guard < 120; guard++) {
    if (g.day > 5) break;
    if (g.phase === 'over') break;
    if (g.active !== 0) { await sleep(380); continue; }
    grab();
    if (g.phase === 'idle') { click(/^掷骰$/); await sleep(240); continue; }
    if (g.phase === 'moving') {
      const cells = [...document.querySelectorAll('#board [data-dir]')];
      const pick = cells.find(el => el.dataset.dir === '南') || cells[0];
      if (!pick) break;
      pick.click(); await sleep(240); continue;
    }
    if (g.phase === 'decide') {
      if (click(/^继续移动$/)) { await sleep(240); continue; }
      if (!click(/^不买/) && !click(/^结束回合/)) break;
      await sleep(240); continue;
    }
    await sleep(160);
  }
  return screens;
})()`;

/* 普通局会把进度写进 localStorage，而本探针在同一个 profile 里连开了好几局。
 * D 要的是「从第 1 天开始的前五天」，所以每次跑之前先把这份档清干、重新加载 ——
 * 否则第二次加载会恢复上一次玩到第 60 天的检查点，`day > 5` 立刻跳出，屏数会是 0。
 * （这就是第一版 D1 拿到 `n: 0` 的原因，写在这里免得下次又踩。） */
async function freshOrdinary(c, url) {
  await c.send('Page.navigate', { url });
  await sleep(700);
  await evaluate(c, `(() => { try { localStorage.clear(); } catch {} return true; })()`);
  await c.send('Page.reload', { ignoreCache: true });
  await sleep(1000);
}

async function routeOrdinaryUnchanged(c) {
  await viewport(c, 1280, 900);
  await freshOrdinary(c, `file://${DIST}?seed=1`);
  const now = await evaluate(c, ORDINARY_RUN);
  results.routes.ordinaryFirstFive = { screens: now.length, sample: now.slice(0, 3) };
  // 旧产物：从 git 取同一条 base 的 dist，写到临时文件，再在同一个浏览器里跑同一套操作。
  const { execFileSync } = await import('node:child_process');
  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'm12-4395-base-'));
  const legacy = path.join(legacyDir, 'monopoly12.html');
  fs.writeFileSync(legacy, execFileSync('git', ['show', `${results.base}:game/dist/monopoly12.html`],
    { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }));
  await freshOrdinary(c, `file://${legacy}?seed=1`);
  const before = await evaluate(c, ORDINARY_RUN);
  results.routes.ordinaryFirstFiveBase = { screens: before.length, sample: before.slice(0, 3) };
  // 只比前 5 天（普通局的第 1–5 天）；旧版与新版都在这里停下。
  const n = Math.min(now.length, before.length);
  const diffs = [];
  for (let i = 0; i < n; i++) {
    if (JSON.stringify(now[i]) !== JSON.stringify(before[i])) diffs.push({ i, now: now[i], before: before[i] });
  }
  if (!diffs.length && n > 0) {
    good('D1', `普通局前五天的 ${n} 张屏逐字未变（对比 ${results.base}）`);
  } else {
    fail('D1', '普通局前五天有屏幕变化', { n, diffs: diffs.slice(0, 2) });
  }
  fs.rmSync(legacyDir, { recursive: true, force: true });
}

await withBrowser(async (c) => {
  const buf = fs.readFileSync(DIST);
  results.artifact = { bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') };
  // 本轮从哪个提交出发（D1 的对比基准；改成别的提交就是另一轮）。
  results.base = '292c1f1';
  console.log(`artifact ${results.artifact.bytes} B  ${results.artifact.sha256}`);
  await routeGap(c);
  await routeBuy(c, 1280, 900, 'A1280');
  await routeBuy(c, 390, 844, 'A390');
  await routeBuy(c, 360, 640, 'A360');
  await routeOrdinaryUnchanged(c);
  await routeSettlement(c);
});

fs.writeFileSync(path.join(OUT, 'ledger-4395-probe.json'), JSON.stringify(results, null, 2));
const bad = results.checks.filter((x) => !x.ok);
console.log(`\n${results.checks.length - bad.length}/${results.checks.length} 通过；证据 ${path.relative(ROOT, path.join(OUT, 'ledger-4395-probe.json'))}`);
if (bad.length) process.exitCode = 1;
