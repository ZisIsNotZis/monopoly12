// 短而复跑的**种子入口**：`M12_SEED` 就是这一局的种子，不是贴在回执上的标签。
//
// 先按项目 README 设置仓库内的 TMPDIR。
//   M12_SEED=9 node game/story/seed-replay.mjs                       # 玩到第 4 天，约 5 s
//   M12_SEED=9 M12_DAYS=60 M12_OUT="$TMPDIR/one.json" node game/story/seed-replay.mjs
//   M12_SEED=1 M12_WIDTH=1280 M12_HEIGHT=900 node game/story/seed-replay.mjs
//
// 为什么单独一支：`forkask-browser.mjs` 只把 `M12_SEED` 写进**回执的标签**，六次
// `Page.navigate` 的地址都是 `file://…monopoly12.html`（没有 `?seed=`）⇒ 传 `M12_SEED=9`
// 与不传跑的是同一局（实测两次，岔口屏状态逐字相同、都是 seed 1），回执却写着 `"seed": 9`。
// 那不只是标签错：它让「按我给的种子复跑」变成一件做不到的事。
//
// 这一支的三条纪律：
//   ① **标记 = 种子**：地址里带 `?seed=`，然后把**页里的盘面几何**与**第一掷的骰子**
//      跟 node 侧离线算出的期望值比。期望值不是从页面读回来的（那就成了自证），
//      是在本文件里用 `board.js` / `rng.js` 由同一个种子算的。任一处不符就判红。
//   ② **一定有回执**：失败、超时、浏览器起不来，都打印一份带原因的 JSON 并退出非 0。
//      「受限实跑没等到回执」比「红了」更糟：红的能修，没回执只能猜。
//   ③ **视口决定指针**：`M12_WIDTH<=420` 走触摸事件，否则走鼠标。手机与桌面是两条编码路径。
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoard } from '../src/board.js';
import { makeRng, nextDie } from '../src/rng.js';
import { DEFAULT_MAP } from '../src/tuning.js';
import { findChrome } from './chrome-path.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const HTML = join(ROOT, 'game', 'dist', 'monopoly12.html');

const SEED = Number(process.env.M12_SEED ?? 1);
const DAYS = Number(process.env.M12_DAYS ?? 4);
const W = Number(process.env.M12_WIDTH ?? 360);
const Hp = Number(process.env.M12_HEIGHT ?? 640);
const MOBILE = W <= 420;
const BUDGET_MS = Number(process.env.M12_BUDGET_MS ?? 240000);
// 负对照：故意**不把种子放进地址**（这正是 forkask-browser 原来的行为）。
// `M12_SEED=9 M12_DROP_SEED=1` 必须判红 —— 否则「标记 = 种子」这条断言就是空的：
// 一个永远不会红的检查，与没有检查在证据上没有区别。
const DROP_SEED = process.env.M12_DROP_SEED === '1';
// 抵押臂开关：默认关（普通玩家的默认打法是不押）。开了才把「晚期现金管理」量进同一份回执。
const MORTGAGE = process.env.M12_MORTGAGE === '1';
// 账本对照：两臂都只在前五天做一次留有余钱的投资，区别仅在是否用快进。
const TAPE_PARITY = process.env.M12_TAPE_PARITY;
if (TAPE_PARITY && !['fast', 'fast-end', 'manual'].includes(TAPE_PARITY)) {
  throw new Error('M12_TAPE_PARITY must be fast, fast-end or manual');
}
// 同一种子、同一条手点路线，只改一次买地决定。格式为「天:列,行」。
const BUY_ON = process.env.M12_BUY_ON?.match(/^(\d+):(\d+,\d+)$/);
if (process.env.M12_BUY_ON && (!BUY_ON || TAPE_PARITY !== 'manual')) {
  throw new Error('M12_BUY_ON requires manual parity mode and DAY:COL,ROW');
}
// 默认写到临时目录：裸跑一次不该在仓库里留下 `game/story/*-shots/`（那会让 `git status`
// 变脏，而脏树的证据文件很容易在下一次提交里被一起带进去）。
const SHOTS = process.env.M12_SHOTS || join(tmpdir(), `m12-seed-shots-${SEED}`);

const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();
const dead = () => Date.now() - started > BUDGET_MS;

/** node 侧由种子算出来的期望值。种子只在这里进一次；之后页面必须与它一致。 */
function expectation(seed) {
  const b = buildBoard(DEFAULT_MAP, seed);
  const rng = makeRng(seed);
  const dice = [nextDie(rng), nextDie(rng)];
  const cells = [];
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.cols; c++) {
      cells.push(`${c},${r}:${b.layout[r][c] === '#' ? 'ground' : 'road'}`);
    }
  }
  return {
    mapId: b.id,
    // `col,row:kind` 行优先、单字符 `|` 连接 —— 与页面 `g.cells` 的同一串法。
    geometryKey: cells.join('|'),
    roadCount: cells.filter((x) => x.endsWith(':road')).length,
    // 只比**点数**：屏上那行还带「= N 步」的尾，尾长按规则变（求和 / 取大）。
    diceKey: dice.join('+'),
  };
}

// 浏览器会话在 main() 里建、在 finally 里关 —— 模块级持有，失败路径也能关掉。
let b = null;
// 我的 Chrome 子进程与临时 profile 也放在模块级：watchdog / 信号 / openBrowser 半途失败
// 都必须在退出前把它们清掉。不清的代价实测过 —— 每次失败留一套 chrome 进程，
// 下一次连 `Page.enable` 都会超时（`devtools timeout: Page.enable`），于是后面的测量全废。
let chromeChild = null;
let chromeProfile = null;
function killChrome() {
  try { if (chromeChild && chromeChild.exitCode === null) chromeChild.kill('SIGKILL'); } catch { /* 已退 */ }
  try {
    if (chromeProfile) rmSync(chromeProfile, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
  } catch { /* 清不掉就算了，下次 profile 名字不同 */ }
  chromeChild = null;
  chromeProfile = null;
}
// 回执写入只有一处：`finish()`。为什么不用 try/finally 里直接写：
// 实测过「跑了很久、回执一个字节也没有」的情形（受限实跑、被信号杀掉、死等一个 await）。
// 那比红更糟 —— 红的能修，没回执只能猜。所以：
//   · 正常与异常都走 finish()；
//   · watchdog 到点直接以「超时」出回执并非 0 退出；
//   · SIGINT/SIGTERM 也出回执。
let finishing = false;
function finish(reason) {
  if (finishing) return;
  finishing = true;
  if (reason && !receipt.error) receipt.error = reason;
  // 先收浏览器再写回执：回执里要能写「浏览器已清」，而留着僵尸进程会毁掉下一次测量。
  killChrome();
  receipt.chromeCleaned = chromeChild === null;
  receipt.elapsedMs = Date.now() - started;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = process.env.M12_OUT || join(SHOTS, `receipt-seed${SEED}-${stamp}.json`);
  receipt.receiptPath = out;
  const checks = Array.isArray(receipt.checks) ? receipt.checks : [];
  const allDone = checks.length > 0 && checks.every((c) => c.done === true);
  receipt.ok = allDone && !receipt.error && !receipt.receiptWriteError;
  const end = receipt.steps.find((x) => x.act === 'end');
  console.log(`SEED ${SEED} · ${W}x${Hp}${MOBILE ? ' 触摸' : ' 鼠标'} · ${receipt.elapsedMs} ms · ${receipt.ok ? 'PASS' : 'FAIL'}`);
  console.log(`  页面种子卡「${receipt.proof.pageSeedText}」一致=${receipt.proof.pageSeedMatches}`
    + ` · 盘面逐格一致=${receipt.proof.boardMatches}（${receipt.proof.roadCountPage}/${receipt.proof.roadCountExpected} 块路）`
    + ` · 第一掷 期望「${receipt.proof.diceExpected}」实读「${receipt.proof.diceSeen}」一致=${receipt.proof.diceMatches}`);
  // 引擎结束时可能已经递增到 61，结算日以玩家看到的顶栏为准。
  const progress = receipt.outcome
    ? `结算屏「${receipt.outcome.status}」`
    : `走到第 ${end ? end.day : '?'} 天`;
  console.log(`  ${progress} · 岔口屏 ${receipt.forks ? receipt.forks.length : '?'} 张`
    + ` · 动作 ${receipt.counts ? receipt.counts.actions : '?'} 次 · 外部请求 ${receipt.externalRequests}`);
  for (const c of checks) {
    console.log(`  [${c.done ? 'ok' : 'FAIL'}] ${c.why}${c.detail ? ' —— ' + c.detail : ''}`);
  }
  if (!receipt.ok) {
    receipt.failures = checks.filter((c) => !c.done).map((c) => c.why);
    if (receipt.error) receipt.failures.push(receipt.error);
    if (receipt.receiptWriteError) receipt.failures.push('回执写不出：' + receipt.receiptWriteError);
    console.log(`  为什么红：${receipt.failures.join('；')}`);
  }
  console.log(`  回执：${out}`);
  if (receipt.shots.length) console.log(`  截图：${receipt.shots.join(' ')}`);
  try { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(receipt, null, 1)); }
  catch (e) { receipt.receiptWriteError = String(e && e.message ? e.message : e); console.log(`  回执写不出：${receipt.receiptWriteError}`); receipt.ok = false; }
  process.exit(receipt.ok ? 0 : 1);
}
// watchdog：比时间预算晚 30 s，保证「循环卡死」也留下回执（字节比循环里的 dead() 更硬）。
const WATCHDOG = setTimeout(() => finish(`watchdog 到点（${BUDGET_MS + 30000} ms），进程没有自行结束`), BUDGET_MS + 30000);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => finish(`收到 ${sig}`));
}
const receipt = {
  entry: 'seed-replay',
  seed: SEED, days: DAYS, viewport: `${W}x${Hp}`, touch: MOBILE,
  distBytes: null, url: null,
  proof: { pageSeedText: null, pageMapText: null, pageSeedMatches: null, boardMatches: null,
    roadCountExpected: null, roadCountPage: null, diceExpected: null, diceSeen: null, diceRaw: null, diceMatches: null },
  screens: [], steps: [], forks: [], fork: null, outcome: null, shots: [], externalRequests: null,
  ok: false, error: null, elapsedMs: null, receiptPath: null,
};

/* ── 浏览器 ─────────────────────────────────────────────────────────────── */
async function connectBrowserOnce() {
  const chrome = process.env.CHROME_BIN || findChrome();
  let profile = null, child = null, port = null, err = '';
  // 一旦建了就把引用挂到模块级，任何退出路径都能清。
  for (let attempt = 0; attempt < 3 && !port; attempt++) {
    profile = await mkdtemp(join(tmpdir(), 'm12-seed-'));
    // `--disable-dev-shm-usage` 是必需的，不是调优：/dev/shm 与 /tmp 同在这台机的 RAM 里，
    // 而 /tmp 常有别的智能体占到 89%。那时 Chrome 连线程都建不出来，日志是
    // `pthread_create: Resource temporarily unavailable`，端口文件却已经写出来了 ——
    // 看上去像「浏览器起来了但连不上」。实测加这个参数后能稳定起来。
    child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-dev-shm-usage',
      '--remote-debugging-port=0', '--user-data-dir=' + profile,
      '--window-size=' + W + ',' + Hp, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
    chromeChild = child;
    chromeProfile = profile;
    err = '';
    child.stderr.on('data', (d) => { err += String(d); });
    for (let i = 0; i < 240 && !port; i++) {
      try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
      catch { await delay(50); }
    }
    if (port) {
      try {
        const probe = await fetch('http://127.0.0.1:' + port + '/json/list');
        if (!probe.ok) throw Error('list ' + probe.status);
        await probe.json();
      } catch (e) { err += `\n[list failed: ${e.message}]`; port = null; }
    }
    if (!port) {
      killChrome();
      await delay(1500);
    }
  }
  if (!port) throw Error('no devtools port（Chrome 没起来，3 次）\n' + err.slice(-800));

  const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const tab = tabs.find((t) => t.type === 'page') || tabs[0];
  if (!tab) throw Error('no page target');
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await once(ws, 'open');
  let id = 0;
  const pend = new Map();
  const external = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Network.requestWillBeSent' && !/^(file|data|blob):/.test(m.params.request.url)) external.push(m.params.request.url);
    if (!pend.has(m.id)) return;
    const { ok, no } = pend.get(m.id);
    pend.delete(m.id);
    m.error ? no(Error(m.error.message)) : ok(m.result);
  });
  // socket 一关就把挂着的调用拒掉：否则 Chrome 中途退出会留下永不 settle 的 await。
  ws.addEventListener('close', () => {
    for (const [, { no }] of pend) no(Error('devtools socket closed'));
    pend.clear();
  });
  const send = (method, params = {}) => new Promise((ok, no) => {
    const n = ++id;
    const timer = setTimeout(() => {
      if (!pend.has(n)) return;
      pend.delete(n);
      no(Error(`devtools timeout: ${method}`));
    }, 30000);
    pend.set(n, { ok: (v) => { clearTimeout(timer); ok(v); }, no: (e) => { clearTimeout(timer); no(e); } });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async (x) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };

  // 握手也重试。为什么：这台机是共享的，别的智能体同时开着十几个 chrome，负载一高
  // `Page.enable` 就会 30 s 超时 —— 而那与我的页面、我的种子毫无关系。
  // 改前一次失败就直接判红，看上去像「种子证明不成立」，实际只是没抢到线程。
  // 重试放在**外层**（见 openBrowser）：握手卡住多半是这台机没线程了，换 profile 重开
  // 比在同一个进程上再等更有效 —— 实测同一个卡住的 chrome 再等 3 次也还是超时。
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: Hp, deviceScaleFactor: 1, mobile: MOBILE });
  if (MOBILE) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  async function tap(x, y) {
    const px = Math.round(x), py = Math.round(y);
    if (MOBILE) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 1 });
    }
    await delay(180);
  }
  /** 按文案前缀点按钮；点之前证明那个点上最上层就是它（存在 ≠ 可点）。 */
  async function clickButton(prefix, scope = '#actions') {
    const at = await ev(`(() => {
      const list = [...document.querySelectorAll(${JSON.stringify(scope + ' button')})];
      const e = list.find((x) => (x.textContent || '').trim().startsWith(${JSON.stringify(prefix)}));
      if (!e) return null;
      e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      return { x, y, hit: top === e || e.contains(top), text: (e.textContent || '').trim() }; })()`);
    if (!at) return 'missing';
    if (!at.hit) return 'occluded';
    await tap(at.x, at.y);
    return at.text;
  }
  async function shot(name) {
    await mkdir(SHOTS, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    const p = join(SHOTS, `${W}x${Hp}-seed${SEED}-${name}.png`);
    await writeFile(p, Buffer.from(data, 'base64'));
    receipt.shots.push(p);
    return p;
  }
  const close = async () => {
    try { ws.close(); } catch { /* 关掉就好 */ }
    // 与 finish() 共用同一个清理函数：两条路各写一份，必有一条漏（实测漏的是失败那条）。
    killChrome();
    await delay(120);
  };
  return { ev, send, clickButton, tap, shot, close, external };
}

/** 起一个可用的会话；握手失败就清掉重开（最多 3 次）。
 *  为什么必须重开而不是重试：这台机共享，别的智能体开着十几个 chrome 时，
 *  一个卡住的 chrome 再等也还是卡；换一个 profile 往往就好了。*/
async function openBrowser() {
  let last = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await connectBrowserOnce();
    } catch (e) {
      last = e;
      killChrome();
      if (attempt < 3) await delay(1200 * attempt);
    }
  }
  throw Error(`连不上浏览器（3 次都失败，最后一次：${last && last.message}）—— 多半是机器负载，不是种子的问题`);
}

/* ── 只读的屏面状态 ──────────────────────────────────────────────────── */
const STATE = `(() => {
  const g = window.__monopoly12 && window.__monopoly12.g;
  if (!g) return null;
  const txt = (id) => (document.getElementById(id) || {}).textContent || '';
  const btns = [...document.querySelectorAll('#actions button')].map((x) => (x.textContent || '').trim());
  const cand = [...document.querySelectorAll('#board .candidate')].filter((x) => !x.disabled);
  const doc = document.documentElement, body = document.body;
  return {
    phase: g.phase, active: g.active, day: g.day, momentum: g.momentum,
    seat: (() => { const c = g.cells[g.players[0].seat]; return c ? c.col + ',' + c.row : null; })(),
    cash: g.players[0].cash, deposit: g.players[0].deposit,
    botCash: g.players[1] ? g.players[1].cash : null,
    lands: g.cells.filter((c) => c.owner === 'you').length,
    botLands: g.cells.filter((c) => c.owner === 'bot').length,
    logLen: (g.log || []).length,
    buttons: btns,
    candidates: cand.map((c) => ({ dir: c.dataset.dir || null, land: c.dataset.land || null, rent: c.dataset.rent || null })),
    overflowX: Math.max(doc.scrollWidth, body.scrollWidth) - doc.clientWidth,
    status: txt('status'), hint: txt('hint'),
    over: g.phase === 'over',
  }; })()`;

/** 一条策略，一局到底，不读分支名也不看种子：钱够就买第一块，岔口取屏幕给的第一个候选。
 *  换成人的打法只会改变走到哪，不改变种子证明。 */
function policy(s) {
  if (!s) return 'noop';
  if (s.over) return 'done';
  if (s.active !== 0) return 'wait';
  const takeTape = TAPE_PARITY === 'fast' || (TAPE_PARITY === 'fast-end'
    && s.phase === 'decide' && !s.buttons.includes('不买') && s.buttons.some((x) => x.startsWith('结束')));
  if (takeTape && s.buttons.some((x) => /^(快进|快速走到)/.test(x))) return 'tape';
  // 盘上给了候选格：点它（这就是「往前/拐向」那一下，两种入口都走这条）。
  if (s.phase === 'moving' && s.candidates.length) return 'dir';
  // 两种「停不停」屏，文案不同，必须都认：
  //   · 同屏选择旧屏：「留在 (c,r) · 放弃 N 步 · …」（main.js 的 stop-at-fork 分支）
  //   · 撞墙岔口新屏：「留 (c,r) · 付租 …」/「往南 走 2 步到 …」（forkask.js）
  // 只按字面前缀 `留 (` 匹配会漏掉前一种，而漏掉的代价是**静默空转到超时** —— 实测踩过。
  if (s.buttons.some((x) => x.startsWith('留在 ('))) return 'fork-stay';
  if (s.buttons.some((x) => x.startsWith('留 ('))) return 'fork-stay';
  if (s.phase === 'decide') {
    if (BUY_ON && s.day === Number(BUY_ON[1]) && s.buttons.some((x) => x.startsWith(`买 (${BUY_ON[2]})`))) return 'buy-on';
    const buyNow = TAPE_PARITY ? s.day <= 5 && s.lands === 0 && s.cash >= 8000 : s.cash >= 4000;
    if (buyNow && s.buttons.some((x) => x.startsWith('买 ('))) return 'buy';
    if (s.buttons.some((x) => x.startsWith('不买'))) return 'decline';
  }
  // 抵押臂（只在 M12_MORTGAGE=1 时上膛）：买不了地、手里又只剩一份租金时押一块。
  // 为什么单独一条手臂而不是默认打法：抵押是**晚期现金管理**那一层的唯一动作，
  // 而默认打法从不押 —— 不量它，就没有任何证据能说「中后段这一层是真的」。
  // 两臂用同一份种子、同一个循环，只差「押不押」，所以差异可归因。
  if (MORTGAGE && s.phase === 'decide' && s.cash < 4000) {
    const m = s.buttons.find((x) => x.startsWith('抵押 ('));
    if (m) return 'mortgage';
  }
  if (s.buttons.some((x) => x.startsWith('掷骰'))) return 'roll';
  if (s.buttons.some((x) => x.startsWith('结束并掷骰'))) return 'roll-end';
  if (s.buttons.some((x) => x.startsWith('结束回合'))) return 'endturn';
  return 'wait';
}

async function doAction(act) {
  switch (act) {
    case 'tape': {
      const hit = await b.clickButton('快进');
      return hit === 'missing' ? await b.clickButton('快速走到') : hit;
    }
    case 'roll': return await b.clickButton('掷骰');
    case 'roll-end': return await b.clickButton('结束并掷骰');
    case 'mortgage': return await b.clickButton('抵押 (');
    case 'fork-stay':
      // 两种文案都试：旧屏「留在 (…」、新屏「留 (…」。按不到就返回原因，由调用方判红。
      for (const p of ['留在 (', '留 (']) {
        const r = await b.clickButton(p);
        if (r !== 'missing') return r;
      }
      return 'missing';
    case 'buy-on': return await b.clickButton(`买 (${BUY_ON[2]})`);
    case 'buy': return await b.clickButton('买 (');
    case 'decline': return await b.clickButton('不买');
    case 'endturn': return await b.clickButton('结束回合');
    case 'dir': {
      // 候选格必须**真的点得到**：这一屏顶部是 sticky 的 `#pane-head`，格子滚进它后面时
      // 触摸会落在头上，局面一动不动 —— 实测就是这样空转（点 12 次，日志 0 行）。
      // 所以取点后先问 `elementFromPoint`，被盖住就往上滚，滚 3 次还不行就报 occluded。
      for (let attempt = 0; attempt < 4; attempt++) {
        const at = await b.ev(`(() => {
          const c = [...document.querySelectorAll('#board .candidate')].find((x) => !x.disabled);
          if (!c) return null;
          if (${attempt} === 0) c.scrollIntoView({ block: 'center' });
          const r = c.getBoundingClientRect();
          const pts = [[0.5, 0.5], [0.5, 0.25], [0.5, 0.75], [0.25, 0.5], [0.75, 0.5]];
          for (const [fx, fy] of pts) {
            const x = r.left + r.width * fx, y = r.top + r.height * fy;
            const top = document.elementFromPoint(x, y);
            if (top === c || c.contains(top)) return { x, y, ok: true, t: (c.textContent || '').trim() };
          }
          // 一个采样点都不可点 ⇒ 把这一格往上滚 60px 再试（头是 sticky，下面才是棋盘）。
          window.scrollBy(0, -60);
          const r2 = c.getBoundingClientRect();
          return { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2, ok: false, t: (c.textContent || '').trim() }; })()`);
        if (!at) return 'missing';
        if (at.ok) { await b.tap(at.x, at.y); return at.t; }
        await delay(120);
      }
      return 'occluded';
    }
    default: await delay(120); return true;
  }
}

/* ── 主流程：证种子 → 从普通入口玩到第 DAYS 天（或结算）────────────────── */
// 失败原因挂在**具名的判据**上：每个 why 一条，重复的只留第一次。
// 这样回执里的 checks 永远是「这次跑到的每一条判据 + 它为什么假」，
// 而不是「抛了个错，其余不知道」。
const failNotes = new Map();
function noteFail(why, detail) {
  if (!failNotes.has(why)) failNotes.set(why, detail);
}

async function main() {
  const want = expectation(SEED);
  receipt.proof.diceExpected = want.diceKey;
  receipt.proof.roadCountExpected = want.roadCount;

  const dist = await readFile(HTML).catch(() => null);
  if (!dist) throw Error(`找不到产物：${HTML}（先跑 node game/tools/build_onefile.mjs）`);
  receipt.distBytes = dist.length;

  const url = 'file://' + HTML + (DROP_SEED ? '' : '?seed=' + SEED);
  receipt.urlHasSeed = !DROP_SEED;
  receipt.url = url;
  b = await openBrowser();

  // 清存档 ⇒ 两次导航，第二次才是要读的那一帧（与 forkask-browser 同一顺序）。
  await b.send('Page.navigate', { url });
  await delay(900);
  await b.ev('localStorage.clear()');
  await b.send('Page.navigate', { url });
  await delay(1200);

  // ① 种子证明之一：页里真建出来的盘必须与 node 侧同种子的盘逐格一致。
  const page = await b.ev(`(() => { const g = window.__monopoly12 && window.__monopoly12.g;
    if (!g) return null;
    return { mapId: window.__monopoly12.mapId,
      geometryKey: g.cells.slice().sort((x, y) => (x.row - y.row) || (x.col - y.col))
        .map((c) => c.col + ',' + c.row + ':' + c.kind).join('|'),
      roadCount: g.cells.filter((c) => c.kind === 'road').length,
      seedText: (document.getElementById('seed-now') || {}).textContent || null,
      mapText: (document.getElementById('map-now') || {}).textContent || null }; })()`);
  if (!page) throw Error('页面没有 __monopoly12（产物没跑起来）');
  receipt.proof.roadCountPage = page.roadCount;
  receipt.proof.pageMapText = page.mapText;
  receipt.proof.boardMatches = page.geometryKey === want.geometryKey;
  if (!receipt.proof.boardMatches) {
    // 逐格几何不等才是根因；路口数相同也可能不同盘（同图同环数时很常见），所以分开报。
    // **不在这里抛异常**：抛了就没有 checks，红的原因只剩一句自由文本，
    // 而「哪条判据没过」必须能被机器读到（牙齿测试就是靠它判断变异是否只红自己那条）。
    noteFail('盘面逐格 = node 侧同种子',
      `逐格几何不同（页内路口 ${page.roadCount} 块 / 期望 ${want.roadCount} 块）`
      + ` —— 地址里${DROP_SEED ? '（按负对照）没带' : '带的'} ?seed=${SEED} 没有成为这一局的种子`);
  }

  // ② 从普通入口开局（玩家真按的那一下，不是脚本造屏）。
  const entered = await b.clickButton('开始普通局', 'body');
  receipt.steps.push({ act: 'enter', text: entered });
  if (entered === 'missing' || entered === 'occluded') throw Error('开局按钮点不到：' + entered);
  await delay(400);

  // ③ 种子证明之二：种子卡写的就是这个种子。
  receipt.proof.pageSeedText = await b.ev(`(document.getElementById('seed-now') || {}).textContent || null`);
  receipt.proof.pageSeedMatches = String(receipt.proof.pageSeedText) === String(SEED);
  if (!receipt.proof.pageSeedMatches) {
    noteFail('页面种子卡 = 标记', `种子卡写的是「${receipt.proof.pageSeedText}」，标记是 ${SEED}`);
  }

  // ④ 一路玩到第 DAYS 天（给 60 就是一局到底）。
  let s = null, lastDay = null, gotRoll = false, guard = 0;
  const forks = [];
  // 卡屏检测：同一个「屏签名」连续出现太多次 ⇒ 策略点了但游戏没动。
  // 为什么要它：不认某种屏时策略会一直返回 wait，循环就静默空转到时间预算耗尽 ——
  // 那时回执里只有「超时」，看不出停在哪一屏、屏上写着什么。这里直接把那一屏交出来。
  let sameScreen = 0, prevSig = null, lastAct = null;
  const STALL_N = 12;
  while (guard++ < 3000) {
    if (dead()) throw Error(`超出时间预算 ${BUDGET_MS} ms（停在第 ${s ? s.day : '?'} 天）`);
    s = await b.ev(STATE);
    if (!s) { await delay(150); continue; }

    // 第一掷必须与 node 侧同种子的头两骰相同 —— 骰序也由种子决定，不只是盘面。
    if (!gotRoll) {
      const line = await b.ev(`(() => { const g = window.__monopoly12.g;
        const hit = (g.log || []).find((l) => l.includes(' 掷出 '));
        return hit || null; })()`);
      if (line) {
        gotRoll = true;
        const m = /掷出\s*(\d+)\s*\+\s*(\d+)/.exec(String(line));
        receipt.proof.diceRaw = String(line);
        receipt.proof.diceSeen = m ? `${m[1]}+${m[2]}` : null;
        receipt.proof.diceMatches = receipt.proof.diceSeen === want.diceKey;
        if (!receipt.proof.diceMatches) {
          noteFail('第一掷 = node 侧同种子',
            `第一掷读作「${receipt.proof.diceSeen}」，种子 ${SEED} 的期望是「${want.diceKey}」`);
        }
      }
    }

    if (s.overflowX !== 0) noteFail('每个自己回合都无横向溢出', `第 ${s.day} 天横向溢出 ${s.overflowX}px（${W} 宽）`);

    // 每天（自己的回合）记一行：一局怎么走的骨架，也是节奏的依据。
    if (s.active === 0 && s.day !== lastDay) {
      lastDay = s.day;
      receipt.screens.push({ day: s.day, seat: s.seat, cash: s.cash, deposit: s.deposit, lands: s.lands,
        botCash: s.botCash, botLands: s.botLands, overflowX: s.overflowX, logLen: s.logLen });
      if (DAYS <= 4 || s.day % 10 === 0) await b.shot(`day${String(s.day).padStart(2, '0')}`);
      // 注意：这里的 break **不能**先于下面的 `s.over` 判断。
      // 实测踩过：第 61 天结算屏与「超过 DAYS」是同一帧，先 break 就把终局丢了，
      // 回执里 outcome 为 null —— 看上去像「这局没结束」。
      if (s.day > DAYS && !s.over) break;
    }

    // 两类岔口屏都要记，因为它们是**两种不同的决定**：
    //   ① `留/往` 二选一（forkask 新屏，或 main.js 的 `留在 (…)` 旧屏）——「这一步停不停」；
    //   ② 普通方向屏（盘上 2+ 个候选格）——「拐哪边」。
    // 只数 ②、只数某一个字面前缀，都会把真实发生过的选择从证据里抹掉（两种都踩过）。
    if (s.active === 0 && s.phase === 'moving') {
      const stayBtn = s.buttons.find((x) => x.startsWith('留在 (') || x.startsWith('留 ('));
      const kind = stayBtn ? 'stay-go' : s.candidates.length >= 2 ? 'dir' : null;
      if (kind) {
        const key = `${kind}|${s.day}|${s.seat}|${s.candidates.map((c) => c.land).join(',')}|${stayBtn || ''}`;
        if (!forks.some((f) => f.key === key)) {
          forks.push({ key, kind, day: s.day, seat: s.seat, status: s.status, hint: s.hint,
            buttons: s.buttons, candidates: s.candidates, overflowX: s.overflowX });
          if (!receipt.fork) { receipt.fork = forks[forks.length - 1]; await b.shot('fork'); }
        }
      }
    }

    if (s.over) {
      // 结算屏的原话就是「为什么输赢」的全部依据：逐字存下，报告只引用不改写。
      receipt.outcome = { day: s.day, status: s.status, hint: s.hint,
        cash: s.cash, deposit: s.deposit, lands: s.lands, botCash: s.botCash, botLands: s.botLands };
      if (TAPE_PARITY) receipt.finalLog = await b.ev('window.__monopoly12.g.log');
      await b.shot('over');
      break;
    }
    if (s.day > DAYS) break;

    // 卡屏检测（见上面的 STALL_N）：这一屏与上一动作后的那一屏一模一样，就说明刚才那一下没生效。
    const sig = `${s.day}|${s.phase}|${s.active}|${s.seat}|${s.logLen}|${s.buttons.join('/')}`;
    sameScreen = sig === prevSig ? sameScreen + 1 : 0;
    prevSig = sig;
    if (sameScreen >= STALL_N) {
      const why = `卡在第 ${s.day} 天这一屏：动作「${lastAct}」重复 ${STALL_N} 次局面没变`
        + `（阶段 ${s.phase}，按钮 ${s.buttons.map((x) => x.slice(0, 18)).join(' / ')}）`;
      receipt.stalled = { day: s.day, phase: s.phase, seat: s.seat, buttons: s.buttons,
        hint: s.hint.slice(0, 300), candidates: s.candidates, action: lastAct, why };
      await b.shot('stall');
      // 卡屏一定意味着这两条没证据：没走完自己的回合、也没走到岔口。
      // 记成具名判据（不是抛异常）—— 抛了 checks 就没了，红的理由只能从一句话里读。
      noteFail('真的走过了自己的回合', why);
      noteFail('真的遇到过岔口/停不停那一屏', why);
      break;
    }

    lastAct = policy(s);
    receipt.steps.push({ act: lastAct, day: s.day, phase: s.phase, seat: s.seat });
    if (lastAct === 'tape' || lastAct === 'buy-on') {
      const step = receipt.steps.at(-1);
      step.buttons = s.buttons;
      step.status = s.status;
      step.hint = s.hint;
      await b.shot(`${lastAct}-day${s.day}-${s.phase}`);
      step.clicked = await doAction(lastAct);
      if (['missing', 'occluded'].includes(step.clicked)) throw new Error(`${lastAct} 按钮无法点击：${step.clicked}`);
    } else {
      await doAction(lastAct);
    }
  }

  if (TAPE_PARITY?.startsWith('fast') && !receipt.steps.some((step) => step.act === 'tape' && step.clicked)) {
    throw new Error(`没有走到 ${TAPE_PARITY} 要核对的快进入口`);
  }
  if (BUY_ON && !receipt.steps.some((step) => step.act === 'buy-on' && step.clicked)) {
    throw new Error(`没找到第 ${BUY_ON[1]} 天买 (${BUY_ON[2]}) 的按键`);
  }
  receipt.steps.push({ act: 'end', day: s ? s.day : null, phase: s ? s.phase : null });
  // 这一局「有多少次真选择」的计数：报告要用它说节奏，而不是靠印象。
  receipt.forks = forks;
  receipt.counts = {
    forks: forks.length,
    forksByKind: forks.reduce((a, f) => (a[f.kind] = (a[f.kind] || 0) + 1, a), {}),
    buys: receipt.steps.filter((x) => x.act === 'buy' || x.act === 'buy-on').length,
    declines: receipt.steps.filter((x) => x.act === 'decline').length,
    mortgages: receipt.steps.filter((x) => x.act === 'mortgage').length,
    rolls: receipt.steps.filter((x) => x.act === 'roll' || x.act === 'roll-end').length,
    days: receipt.screens.length,
  };
  receipt.externalRequests = b.external.length;
  // 判定：逐条写下来，而不是一个 && 链。
  // 为什么要逐条：一个 && 链红了只给一句「有断言没成立」，读的人得自己猜是哪条 ——
  // 而「没走到岔口」「一个动作也没完成」这种**沉默的失败**恰恰最像通过。
  const acted = receipt.steps.filter((x) => !['enter', 'end', 'wait', 'noop'].includes(x.act)).length;
  // 真正「局面变了」的证据：不同 (day,seat) 的数目 > 1，且日志真的长过。
  const movedScreens = new Set(receipt.screens.map((x) => `${x.day}|${x.seat}`)).size;
  const logGrew = receipt.screens.length < 2
    || receipt.screens[receipt.screens.length - 1].logLen > receipt.screens[0].logLen;
  receipt.counts.actions = acted;
  const checks = [
    ['页面种子卡 = 标记', receipt.proof.pageSeedMatches === true],
    ['盘面逐格 = node 侧同种子', receipt.proof.boardMatches === true],
    ['第一掷 = node 侧同种子', receipt.proof.diceMatches === true],
    // 「走过了自己的回合」必须看**局面真的变了**，不能看「点了按钮」。
    // 实测踩过：`no-actions` 变异（点完不生效）下这一条曾经是绿的 —— 因为 `dir` 键被
    // 点了一次就算「动作完成」，而棋子一步没动。现在用「出现过的不同局面」与日志行数判。
    ['真的走过了自己的回合', movedScreens >= 2 && logGrew],
    ['真的遇到过岔口/停不停那一屏', forks.length > 0],
    ['每个自己回合都无横向溢出', receipt.screens.every((x) => x.overflowX === 0)],
    ['没有外部请求（离线）', b.external.length === 0],
  ];
  // 玩到底的那一档还必须真拿到结算屏，否则「这局没结束」会被当成通过。
  if (DAYS >= 60) checks.push(['走到结算屏', !!receipt.outcome]);
  else checks.push([`至少走到第 ${DAYS + 1} 天`, (s ? s.day : 0) > DAYS || !!receipt.outcome]);
  // noteFail 记下的原因拼到对应判据上：红的每一条都自带一句「为什么」，
  // 而不是只留一个 false。
  receipt.checks = checks.map(([why, done]) => ({
    why, done, ...(failNotes.has(why) ? { detail: failNotes.get(why) } : {}),
  }));
  // 注意：这里**不抛异常**。红就是 checks 里有 false，finish() 会据此退 1。
  // 抛异常会把 checks 留在半成品状态，让「哪条判据没过」只能从一句话里读。
}

try {
  await main();
} catch (e) {
  receipt.error = String(e && e.message ? e.message : e);
}
try { if (b) await b.close(); } catch { /* 关不掉也不影响回执 */ }
clearTimeout(WATCHDOG);
finish(null);
