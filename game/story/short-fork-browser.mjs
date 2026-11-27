// 短窗取舍的**真浏览器**复核：seed 777 第 2 天那一拐，两条路都在十个自己回合内兑现。
//
//   TMPDIR=$(mktemp -d) node game/story/short-fork-browser.mjs
//
// 为什么单独一支：`short-fork-probe.mjs` 是在 node 里跑引擎（快、可扫很多种子），但主人要的是
// 「**直接试玩**一局，五分钟内遇到分得开、也讲得清的两条路」。所以这一支走的是一模一样的
// 真入口 `file://…?seed=777`（390×844、离线、真鼠标、清 localStorage），只做三件事：
//   ① 走到那一拐，把屏上给的原话与两个候选**逐字**记下来（这就是「讲得清」的那一半）；
//   ② 两条分支各点一次棋盘上的候选格（这是唯一的分歧动作，其余都由同一个只看状态的策略决定）；
//   ③ 往后走十个自己的回合，数**日志里真进账**的租金，而不是预测值。
//
// 纪律（与 fork-single-probe 同源）：分叉前逐字段断言两臂局面相同；分叉动作必须**断言落地**
// （站点变了）；两臂后续用同一个 state→action 函数，它不读分支名。
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome } from './chrome-path.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const HTML = join(ROOT, 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN || findChrome();
// 默认 = README 指的那一个。第一版默认 777，所以「照指南跑那条命令」跑的是另一局：
// 验收命令的默认值必须就是被文档引用的那一局，否则不跑参数的人拿到的不是例子。
const SEED = Number(process.env.M12_SEED || 26);
const DAY = Number(process.env.M12_DAY || 2);
const H = Number(process.env.M12_TURNS || 10);
const OUT = process.env.M12_OUT || join(HERE, 'short-fork-shots');
await mkdir(OUT, { recursive: true });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 390, Hp = 844;

async function openBrowser() {
  const profile = await mkdtemp(join(tmpdir(), 'm12-sfb-'));
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=' + W + ',' + Hp, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let port = null;
  for (let i = 0; i < 200 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  if (!port) throw Error('no devtools port');
  const [tab] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await once(ws, 'open');
  let id = 0; const pend = new Map(); const ext = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Network.requestWillBeSent' && !/^(file|data|blob):/.test(m.params.request.url)) ext.push(m.params.request.url);
    if (!pend.has(m.id)) return;
    const { ok, no } = pend.get(m.id); pend.delete(m.id);
    m.error ? no(Error(m.error.message)) : ok(m.result);
  });
  const send = (method, params = {}) => new Promise((ok, no) => {
    const n = ++id; pend.set(n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async (x) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: Hp, deviceScaleFactor: 1, mobile: false });
  const clickAt = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await delay(190);
  };
  // 点之前必须证明「那个点上最上层就是它」。**存在 ≠ 可点**：390×844 上动作条是钉底的，
  // 把按钮滚到中间之后它仍可能被条盖住，鼠标事件落在条上、按钮毫无反应 —— 第一版就这样
  // 静默空转（seed 189 停在第 5 天，看上去像「这一局提前结束了」）。实测被盖住就再滚一点，
  // 三次都不行就返回 'occluded'，让调用方失败，而不是当作点过。
  const clickSel = async (sel, textPrefix) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      // 滚动与测量分成两次 evaluate：把一段 JS 表达式拼进模板字符串里太容易出错，
      // 而这里只需要「先滚过去、再问那个点上最上层是谁」。
      const found = await ev(`(() => {
        const list = [...document.querySelectorAll(${JSON.stringify(sel)})];
        const e = ${textPrefix ? `list.find((x) => (x.textContent||'').trim().startsWith(${JSON.stringify(textPrefix)}))` : 'list[0]'};
        if (!e) return false;
        e.scrollIntoView({ block: ${JSON.stringify("__BLOCK__")} });
        return true; })()`.replace('"__BLOCK__"', JSON.stringify(attempt === 0 ? 'center' : 'nearest')));
      if (!found) return 'missing';
      const b = await ev(`(() => {
        const list = [...document.querySelectorAll(${JSON.stringify(sel)})];
        const e = ${textPrefix ? `list.find((x) => (x.textContent||'').trim().startsWith(${JSON.stringify(textPrefix)}))` : 'list[0]'};
        if (!e) return { missing: true };
        const r = e.getBoundingClientRect();
        const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
        const top = document.elementFromPoint(x, y);
        return { x, y, ok: !!top && (top === e || e.contains(top) || top.contains(e)),
          covering: top ? (top.id || top.className || top.tagName) : null }; })()`);
      if (b.missing) return 'missing';
      if (b.ok) { await clickAt(b.x, b.y); return true; }
      await delay(120);
    }
    return 'occluded';
  };
  // 方向屏的候选是棋盘上的格子，按 title 里的「往D」点名 —— 与玩家看到的是同一个标记。
  const clickCandidateTo = async (dir) => {
    const b = await ev(`(() => {
      const list = [...document.querySelectorAll('#board .cell.candidate')];
      const e = list.find((x) => (x.title || '').startsWith('往${dir}'));
      if (!e) return null; e.scrollIntoView({block:'center'});
      const r = e.getBoundingClientRect();
      return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), title: e.title}; })()`);
    if (!b) return false;
    await clickAt(b.x, b.y);
    return true;
  };
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(OUT, name), Buffer.from(data, 'base64'));
  };
  const close = async () => {
    ws.close();
    if (child.exitCode === null) { child.kill('SIGTERM'); await Promise.race([once(child, 'exit'), delay(3000)]); }
    if (child.exitCode === null) child.kill('SIGKILL');
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 });
  };
  return { ev, clickSel, clickCandidateTo, shot, send, close, ext };
}

// 只读状态 + 屏上读数；策略只看这个对象。
const STATE = `(() => { const g = window.__monopoly12 && window.__monopoly12.g;
  if (!g) return null;
  const head = (document.getElementById('pane-head') || document.body).textContent;
  const hint = (document.getElementById('hint') || {}).textContent || '';
  return { phase: g.phase, active: g.active, day: g.day, momentum: g.momentum,
    seat: (() => { const c = g.cells[g.players[0].seat]; return c ? c.col + ',' + c.row : null; })(),
    facing: g.players[0].facing,
    pendingDir: g.pendingDir ? g.pendingDir.slice() : null,
    pendingBuy: g.pendingBuy ? g.pendingBuy.map((c) => c.col + ',' + c.row) : null,
    cash: g.players[0].cash, deposit: g.players[0].deposit,
    lands: g.cells.filter((c) => c.owner === 'you').length,
    logLen: (g.log || []).length,
    // 屏上**实际渲染**了哪些键。策略必须按这个决定动作，不能按 pendingBuy 猜：
    // 在这个产物上，「四邻有地但一块也买不起」那一支只给 抵押 + 结束回合，
    // **没有**「不买」——上一版照 pendingBuy 去点「不买」，点空、循环空转，
    // 于是两臂的窗口被记成 2 与 3 个自己回合，看上去像「这一局第 4–5 天就结束了」。
    // 那是探针的 bug，不是游戏的结局（主人独立复验指出）。
    btns: [...document.querySelectorAll('#actions button')]
      .map((x) => (x.textContent || '').trim()),
    overText: head.includes('已结束'),
    // 终局裁决：主人要的是「两头兑现」，所以窗口结束时谁赢、资产多少都要记下来。
    assets: (() => { const m = head.match(/资产 你 ([\\d,]+)/); return m ? Number(m[1].replace(/,/g, '')) : null; })(),
    assetsBot: (() => { const m = head.match(/对手 ([\\d,]+)/); return m ? Number(m[1].replace(/,/g, '')) : null; })(),
    hint, }; })()`;

// 只数窗口里的那几行。**分叉之前收到的租不属于这条分支**：整局加起来会把上一回合的账
// 记到这一拐头上（第一版就是这么错的，也正是主人点名的「光说两个方向曾收到租」）。
const RENT_IN = (from) => `(() => { const g = window.__monopoly12 && window.__monopoly12.g;
  if (!g) return 0;
  let s = 0;
  for (const ln of g.log.slice(${from})) {
    const m = /付\\s.*?=\\s*([\\d,]+) 租金（进 你 存款）/.exec(ln);
    if (m) s += Number(m[1].replace(/,/g, ''));
  }
  return s; })()`;

/** 唯一的后续策略：只看状态，不读分支名。 */
function policyAction(s) {
  if (!s) return { act: 'noop' };
  if (s.overText) return { act: 'done' };
  if (s.active !== 0) return { act: 'wait' };
  if (s.phase === 'idle') return { act: 'roll' };
  if (s.phase === 'moving' && s.pendingDir && s.pendingDir.length) return { act: 'dir' };
  if (s.phase === 'decide') {
    // 后续一律「买得起就买第一块」——**两臂同一条规则**，才隔离出第一下。
    // 判据是**屏上真有的键**（`s.btns`），不是 `pendingBuy`：这两个东西在「有地但买不起」
    // 那一支上并不一致（只有 抵押 + 结束回合，没有「不买」）。
    const has = (prefix) => (s.btns || []).some((t) => t.startsWith(prefix));
    if (has('买 (') && s.cash >= 4000) return { act: 'buy' };
    if (has('不买')) return { act: 'decline' };
    if (has('结束回合')) return { act: 'endturn' };
    return { act: 'no-btn' };      // 由调用方判失败：屏上没有我能按的键
  }
  return { act: 'wait-phase' };
}

async function doAction(b, a) {
  switch (a.act) {
    case 'roll': return await b.clickSel('#actions button', '掷骰');
    case 'dir': return await b.clickSel('#board .cell.candidate');
    case 'decline': return await b.clickSel('#actions button', '不买');
    case 'buy': return await b.clickSel('#actions button.act.buy', '买 (');
    case 'endturn': return await b.clickSel('#actions button', '结束回合');
    case 'no-btn': return 'no-btn';
    default: await delay(120); return true;
  }
}

async function runBranch(dir) {
  const b = await openBrowser();
  const trace = [];
  try {
    await b.send('Page.navigate', { url: 'file://' + HTML + '?seed=' + SEED });
    await delay(900);
    await b.ev('localStorage.clear()');
    await b.send('Page.navigate', { url: 'file://' + HTML + '?seed=' + SEED });
    await delay(1500);

    // 走到目标那一拐：第 DAY 天、自己回合、两个候选。
    let fork = null;
    for (let i = 0; i < 800; i++) {
      const s = await b.ev(STATE);
      if (!s) { await delay(120); continue; }
      if (s.overText) break;
      if (s.active === 0 && s.phase === 'moving' && s.pendingDir && s.pendingDir.length >= 2
          && s.day === DAY) { fork = s; break; }
      await doAction(b, policyAction(s));
      if (trace.length < 400) trace.push(`${s.day}|${s.phase}|${s.active}|${s.seat}|${s.cash}`);
    }
    if (!fork) return { dir, fork: null, trace };

    // 屏上给的原话 + 两个候选格的 title（这就是「讲得清」的证据）
    const screen = await b.ev(`(() => [...document.querySelectorAll('#board .cell.candidate')]
      .map((x) => ({ title: x.title, text: (x.textContent || '').trim() })))()`);
    await b.shot(`seed${SEED}-${dir}-00-fork.png`);

    const before = fork;
    const landed = await b.clickCandidateTo(dir);
    await delay(350);
    const after = await b.ev(STATE);
    await b.shot(`seed${SEED}-${dir}-01-after-choice.png`);
    trace.push(`FORK-${dir}|day${before.day}|seat${before.seat}|cash${before.cash}|landed=${landed}`);

    // 窗口：H 个自己的回合。
    // **连续若干次点击没有推进就判失败**，不要把「卡住」写成「这一局提前结束了」——
    // seed 189 上一版就是这样：动作区被钉底条盖住、点击静默落空，循环空转到 guard 用尽，
    // 结果被记成「窗口被游戏截断」。那不是读数，那是探针自己的 bug。
    let own = 0;
    let guard = 0;
    let stagnant = 0;
    let lastKey = '';
    // 同一个「自己的回合」只计一次：同一天的 idle 会被读到很多遍，按相位计数会把它数成多次。
    // 判据用「上一次计数时的 day」而不是相位出现次数。
    let countedDay = -1;
    let endReason = 'window-full';       // window-full | game-over | guard-exhausted
    const logFrom = after.logLen;
    const GUARD = Number(process.env.M12_GUARD || 1200);
    while (guard++ < GUARD && own < H) {
      const s = await b.ev(STATE);
      if (!s) { await delay(120); continue; }
      if (s.overText) { endReason = 'game-over'; break; }
      const key = `${s.day}|${s.phase}|${s.active}|${s.cash}|${s.logLen}`;
      if (key === lastKey) {
        if (++stagnant >= 12) {
          throw Error(`探针卡住：连续 12 次点击没有改变局面（day=${s.day} phase=${s.phase} `
            + `active=${s.active} cash=${s.cash}）。这是探针的问题，不是这一局提前结束。`);
        }
      } else { stagnant = 0; lastKey = key; }
      if (s.active === 0 && s.phase === 'idle' && s.day !== countedDay) {
        countedDay = s.day;
        own += 1;
      }
      const act = policyAction(s);
      const res = await doAction(b, act);
      if (res === 'no-btn') {
        throw Error(`屏上没有任何我能按的键（day=${s.day} phase=${s.phase} `
          + `active=${s.active} btns=${JSON.stringify(s.btns)}）。这是探针的问题，不是结局。`);
      }
      if (res === 'occluded') {
        throw Error(`按钮被挡住点不到（act=${act.act}）：这不是「没有这一步」，是版式遮挡，`
          + '按它算出来的窗口不可信。');
      }
      if (trace.length < 1600) trace.push(`${s.day}|${s.phase}|${s.active}|${s.seat}|${s.cash}`);
    }
    // 步数用尽**不等于**游戏结束：这两件事必须分开，否则「探针没走完」会被写成
    // 「这一局提前结束了」。只有真正读到终局才算 game-over，其余一律失败。
    if (endReason === 'window-full' && own < H) endReason = 'guard-exhausted';
    if (endReason === 'guard-exhausted') {
      throw Error(`探针把守卫步数用完了，只走到 ${own}/${H} 个自己的回合，而游戏并没有显示终局。`
        + '这是探针的问题，不是「这一局提前结束」—— 按它算出来的窗口不可信。');
    }
    const end = await b.ev(STATE);
    const rentIn = await b.ev(RENT_IN(logFrom));
    // 窗口里我这一侧真的收过租的那几行（原话，给读者看兑现）
    const rentLines = await b.ev(`(() => { const g = window.__monopoly12.g;
      return g.log.slice(${logFrom}).filter((ln) => /付\\s.*?=\\s*[\\d,]+ 租金（进 你 存款）/.test(ln)); })()`);
    await b.shot(`seed${SEED}-${dir}-02-window-end.png`);
    // 分叉之前已经收到的租必须单独报，否则「窗口内实收」会被读成「这一拐挣来的」。
    const rentBefore = (await b.ev(RENT_IN(0))) - rentIn;
    return { dir, fork: before, screen, after, landed, end, rentIn, rentBefore, rentLines, ownTurns: own,
      endReason, trace,
      ext: b.ext };
  } finally { await b.close(); }
}

const armS = await runBranch('南');
const armN = await runBranch('北');

if (!armS.fork || !armN.fork) {
  console.log(`没走到目标那一拐：南=${!!armS.fork} 北=${!!armN.fork}`);
  process.exit(1);
}

// ① 同一局面：逐字段比对
const fields = ['day', 'seat', 'cash', 'momentum', 'facing'];
const mism = fields.filter((f) => JSON.stringify(armS.fork[f]) !== JSON.stringify(armN.fork[f]));
const sameDirs = JSON.stringify(armS.fork.pendingDir) === JSON.stringify(armN.fork.pendingDir);
const sameHint = armS.fork.hint === armN.fork.hint;

console.log(`seed ${SEED} · 第 ${armS.fork.day} 天 · 站在 ${armS.fork.seat} · 现金 ${armS.fork.cash} · 地 ${armS.fork.lands}`);
console.log(`  两臂分叉前局面相同：${mism.length === 0 ? '是' : '否 ' + JSON.stringify(mism)}`);
console.log(`  候选：${JSON.stringify(armS.fork.pendingDir)} · 两臂 hint 逐字相同：${sameHint}`);
console.log(`  屏上给的原话（同一屏，两臂相同）：`);
for (const ln of (armS.fork.hint || '').split(/(?<=。)/)) if (ln.trim()) console.log(`    ${ln.trim()}`);
console.log(`  候选格 title：${JSON.stringify(armS.screen)}`);
console.log(`  南落地=${armS.landed} 站点 ${armS.fork.seat}→${armS.after.seat}`);
console.log(`  北落地=${armN.landed} 站点 ${armN.fork.seat}→${armN.after.seat}`);
console.log(`  **分叉之后**这 ${H} 个自己回合内实收租金：南 ${armS.rentIn} / 北 ${armN.rentIn}（差 ${armS.rentIn - armN.rentIn}）`);
console.log(`  （分叉前已收到的租，不计入上面的数：南 ${armS.rentBefore} / 北 ${armN.rentBefore}）`);
const truncS = armS.ownTurns < H;
const truncN = armN.ownTurns < H;
if (truncS || truncN) {
  // 一臂先结束 ⇒ 两条臂的窗口不等长，实收租金的差**不能**当差价读。
  console.log(`  ⚠ 窗口被游戏提前结束截断：南 ${armS.ownTurns}/${H} · 北 ${armN.ownTurns}/${H}`
    + ' ⇒ 上面的租金差不是同窗口差价，只能当「这一局多快结束」的读数');
}
console.log(`  窗口结束时裁决：南 资产 ${armS.end.assets}（对手 ${armS.end.assetsBot}）· 北 资产 ${armN.end.assets}（对手 ${armN.end.assetsBot}）`);
// 手上能立刻花的钱 = 现金 + 存款（买地只认现金、收租进存款）。少一块地的一边常常在这一项赢，
// 只报租金会读成它全面胜出，所以这一列必须跟着一起报。
console.log(`  窗口末手上现金+存款：南 ${armS.end.cash + armS.end.deposit}（现金 ${armS.end.cash} + 存款 ${armS.end.deposit}）`
  + ` · 北 ${armN.end.cash + armN.end.deposit}（现金 ${armN.end.cash} + 存款 ${armN.end.deposit}）`);
console.log(`  窗口结束时：南 现金 ${armS.end.cash} 存款 ${armS.end.deposit} 地 ${armS.end.lands}（第 ${armS.end.day} 天，自己回合 ${armS.ownTurns}）`);
console.log(`              北 现金 ${armN.end.cash} 存款 ${armN.end.deposit} 地 ${armN.end.lands}（第 ${armN.end.day} 天，自己回合 ${armN.ownTurns}）`);
console.log(`  南这一侧真进账的日志行 ${armS.rentLines.length} 条，例：${armS.rentLines.slice(0, 2).join(' / ')}`);
console.log(`  北这一侧真进账的日志行 ${armN.rentLines.length} 条，例：${armN.rentLines.slice(0, 2).join(' / ')}`);
console.log(`  外部请求：南 ${armS.ext.length} / 北 ${armN.ext.length}`);

const payload = { seed: SEED, day: DAY, horizonOwnTurns: H,
  samePosition: mism.length === 0 && sameDirs && sameHint, sameHint, screen: armS.screen,
  hint: armS.fork.hint,
  windowTruncated: truncS || truncN,
  // 两臂各自的结束原因：game-over = 读到终局；window-full = 走满 H 个回合。
  // guard-exhausted 已经在上游抛错，不会走到这里。
  endReasons: [armS.endReason, armN.endReason],
  arms: [armS, armN].map((a) => ({ dir: a.dir, landed: a.landed, rentBefore: a.rentBefore,
    seat: [a.fork.seat, a.after.seat], rentIn: a.rentIn, ownTurns: a.ownTurns,
    end: { day: a.end.day, cash: a.end.cash, deposit: a.end.deposit,
      liquid: a.end.cash + a.end.deposit, lands: a.end.lands,
      assets: a.end.assets, assetsBot: a.end.assetsBot, over: a.end.overText },
    rentLines: a.rentLines, ext: a.ext.length })) };
// 断言（否则这支只会「打日志」）：同一局面 + 两臂都落地 + 两臂都真收到租。
// 窗口被提前结束的种子（如 189）只要求「两臂都兑现」，租金差不当结论用。
const fails = [];
if (!(mism.length === 0 && sameDirs && sameHint)) fails.push('两臂分叉前局面不同');
if (!armS.landed || !armN.landed) fails.push('分叉动作没落地');
if (!(armS.rentIn > 0 && armN.rentIn > 0)) fails.push('有一臂在窗口里一次租都没收到');
if (armS.ext.length || armN.ext.length) fails.push('发生了外部请求');
if (fails.length) {
  console.error('SHORT-FORK-BROWSER: FAIL');
  for (const f of fails) console.error('  · ' + f);
  process.exit(1);
}
console.log(`SHORT-FORK-BROWSER: ok（seed ${SEED} 第 ${DAY} 天：两臂同局面、都落地、都兑现${truncS || truncN ? '；窗口被提前结束截断，租金差不用作结论' : ''}）`);

// 只有**跑成功**才写证据。失败（守卫用尽、按钮点不到、断言不过）时写出去，会把这轮
// 失败的读数盖在上一份真读数上 —— 而检查器读的正是这个文件，于是「红」会被悄悄洗绿。
// 前面 set -e 式的 throw 已经把进程带走了，这里再加一道：只有本文件走到末行才落盘。
// 截图走 OUT（可被 M12_OUT 改到临时目录），**证据 JSON 必须留在 game/story/**：
// 检查器读的就是 game/story/short-fork-browser-N.json。第一版把两者都指去 OUT，
// 于是跑完之后「写进了 short-fork-shots/」，而检查器读的旧文件一个字节没变 ——
// 看起来还绿，实际上新读数根本没进闸门。
await writeFile(join(HERE, `short-fork-browser-${SEED}.json`), JSON.stringify(payload, null, 2) + '\n');
console.log(`  截图与 JSON：${OUT}`);
