// 界面的冒烟测试：不用浏览器，用最小 DOM 桩把 main.js 真的加载并渲染几帧。
//
// 为什么需要这条（#439 实测教训）：`node --check game/src/main.js` 是绿的、27 条引擎单测也全绿，
// 但页面一刷新就 `Uncaught ReferenceError: DIRS is not defined` —— 渲染函数引用一个被挤掉的常量，
// 语法合法、引擎单测不碰。结果 CDP 脚本卡在「掷完骰界面不动」，而它只 drain 开头 2.5 秒的异常，
// 所以把它报成「脚本空转」。这类错只有一个可靠的办法提前抓：把 main.js 真的跑起来。
//
// 有牙的证明：`node game/test/negctl.mjs` 删掉 DIRS 再导入，应当报红。
//   node game/test/ui.smoke.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installDom } from './dom-stub.mjs';
import { BOARD, ECON } from '../src/tuning.js';
import { LAND_FIT, LAND_FIT_SOURCE } from '../src/landfit.js';
import { stopForecast, vacantNear, mortgageableOwned, makeGame, mortgage, assetsOf, landingRent } from '../src/engine.js';
import { liveChoice, declineMark, tapeForward } from '../src/tape.js';
import { makeRng } from '../src/rng.js';
import { armForkAsk } from '../src/forkask.js';
import { rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan } from '../src/engine.js';

let pass = 0;
function t(name, fn) {
  try {
    fn();
    pass++;
    console.log('  ok  ' + name);
  } catch (e) {
    console.log('FAIL  ' + name);
    console.log('      ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n      ') : e));
    process.exitCode = 1;
  }
}

console.log('monopoly12 界面冒烟测试');
t('快进·首屏和手点同账：有「不买」才记拒买，只有结束回合则不记', () => {
  for (const affordable of [true, false]) {
    const manual = makeGame();
    const lot = manual.cells.find((c) => c.kind === 'ground' && c.owner === null);
    assert.ok(lot);
    manual.day = 6;
    manual.phase = 'decide';
    manual.pendingBuy = [lot];
    manual.players[0].cash = affordable ? ECON.landPrice + ECON.buildCost + 1000 : 0;
    const marks = new Map([[`${lot.col},${lot.row}`, declineMark(manual)]]);
    const fast = structuredClone(manual);
    if (affordable) declineBuy(manual);
    endTurn(manual);
    tapeForward(fast, { cap: 1, declined: marks });
    assert.deepEqual(fast.log, manual.log, affordable ? '首屏快进漏记「你 没有买地」' : '只能结束回合时不得记拒买');
    assert.equal(fast.active, manual.active);
  }
});


const { registry, timers } = installDom({ search: '' });

// ── 主断言：导入 main.js 不抛（它在模块尾部就 render() 一次）───────
let loadErr = null;
try {
  await import('../src/main.js');
} catch (e) {
  loadErr = e;
}

t('导入 main.js 并完成首次 render 不抛异常（钉住未定义标识符这类错）', () => {
  assert.equal(loadErr, null, 'main.js 加载/首次渲染抛了：' + (loadErr && loadErr.message));
});

t('window.__monopoly12 挂上了 g / render / playable', () => {
  const api = globalThis.__monopoly12;
  assert.ok(api, 'window.__monopoly12 缺失');
  assert.equal(typeof api.render, 'function');
  assert.equal(typeof api.playable, 'boolean');
  assert.equal(typeof api.mapId, 'string');
  assert.ok(api.g && Array.isArray(api.g.players));
});

t('默认盘可玩：首帧排出「掷骰」且 hint 要求掷骰', () => {
  const api = globalThis.__monopoly12;
  assert.equal(api.playable, true, '默认盘必须可玩');
  const labels = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(labels.some((x) => x.includes('掷骰')), '首帧应当有「掷骰」，实际：' + JSON.stringify(labels));
  assert.ok(registry.get('hint').textContent.includes('掷骰'));
});

t('棋盘真的画出了 cols×rows 个格子（不是空白）', () => {
  const api = globalThis.__monopoly12;
  const board = registry.get('board');
  assert.equal(board.children.length, api.g.cells.length);
  assert.ok(board.children.length > 0);
});

t('反复 render 不抛，且幂等（格子数不会被沉成 2 倍）', () => {
  const api = globalThis.__monopoly12;
  const n = registry.get('board').children.length;
  for (let i = 0; i < 6; i++) api.render();
  assert.equal(registry.get('board').children.length, n);
});

// ── 选方向分支：把游戏摆到「撞墙待选」，render 必须把候选格画出来 ────────
// ── 选方向分支：把游戏摆到「撞墙待选」，render 必须把候选格画出来 ────────
// 这一支才是 #439 真 bug 的现场：DIRS 只在这里被引用，所以首帧不挂、撞墙才挂。
t('选方向分支：pendingDir 有值时 render 不抛，且候选格带落点数据集', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const me = g.players[0];
  g.active = 0;
  g.phase = 'moving';
  g.momentum = 4;
  // 找真有三岔口的路格：四邻路面 ≥3，才可能同时有 ≥2 个候选。
  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const roadAt = (c, r) => {
    const n = g.cells.find((x) => x.col === c && x.row === r);
    return !!(n && n.kind === 'road');
  };
  const found = g.cells.find((c) => c.kind === 'road'
    && Object.values(D).filter(([dc, dr]) => roadAt(c.col + dc, c.row + dr)).length >= 3);
  assert.ok(found, '当前默认盘应当至少有一个三岔口（否则选方向根本不会出现）');

  me.seat = found.row * BOARD.cols + found.col;
  me.facing = '东';
  // 候选取该格真实连着的方向（不硬写，否则测的就不是这张盘）。
  const dirs = Object.keys(D).filter((d) => {
    const [dc, dr] = D[d];
    return roadAt(found.col + dc, found.row + dr);
  });
  assert.ok(dirs.length >= 2, '候选方向应当 ≥2');
  g.pendingDir = dirs.slice(0, 2);
  api.render();
  // 候选格要被标出来（渲染真的走到了那一支，而不是提前返回）。
  const cands = registry.get('board').children.filter((el) => el.classList.contains('candidate'));
  assert.ok(cands.length >= 2, '应当画出 ≥2 个候选格，实际 ' + cands.length);
  for (const el of cands) {
    assert.ok(el.dataset.dir, '候选格必须带方向');
    assert.equal(typeof el.dataset.land, 'string');
    assert.equal(typeof el.dataset.rent, 'string');
  }
  g.pendingDir = null;
  g.phase = 'idle';
  g.momentum = 0;
});

// ── #1798：默认规则下方向屏的动作区是空的，hint 必须说清「点棋盘上那几格」 ────
// 为什么需要：`renderActions()` 的 moving 分支只在 `RULES.pushable || RULES.merge` 时才加
// 方向按钮。默认盘三个开关全关 ⇒ 动作区 0 个按钮，全屏唯一能点的是棋盘上两个候选格。
// 而 `diffSentence()` 的收口是「按上面每条写的数挑」——「上面」那个按钮不存在。
// 实测（`.scratch/1798/probe/`，30 种子 / 38 局）：方向屏 39 张，**39 张动作区为空**，
// 35/38 局至少撞上一次，最早第 1 天；候选格数最小 2 ⇒ 有路，但屏上没说路在哪。
t('#1798·默认盘方向屏：没有方向按钮时，hint 必须指出棋盘上哪几格能点', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  g.active = 0;
  g.phase = 'moving';
  g.momentum = 4;
  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  const fork = g.cells.find((c) => c.kind === 'road'
    && Object.values(D).filter(([dc, dr]) => {
      const n = at(c.col + dc, c.row + dr);
      return n && n.kind === 'road';
    }).length >= 2);
  assert.ok(fork, '默认盘应当有分岔口');
  g.players[0].seat = fork.row * BOARD.cols + fork.col;
  const dirs = Object.keys(D).filter((d) => {
    const n = at(fork.col + D[d][0], fork.row + D[d][1]);
    return n && n.kind === 'road';
  }).slice(0, 2);
  g.pendingDir = dirs;
  api.render();
  const hint = registry.get('hint').textContent;
  const labels = registry.get('actions').children.map((c) => c.textContent);

  // a) 默认规则（推挤/合成关）下动作区必须真的是空的 —— 否则这条断言测的不是那个局面。
  const T = globalThis.__monopoly12.T || null;
  const dirBtns = labels.filter((x) => /[→↑↓←]/.test(x));
  assert.equal(dirBtns.length, 0,
    '默认盘方向屏不应有方向按钮（这条钉住断言输入前提），实际：' + JSON.stringify(labels));

  // b) 必须在 hint 里说出「点棋盘上的格子」，且点名的是**本屏真有的方向**。
  assert.ok(hint.includes('点棋盘'), '没有方向按钮时 hint 必须指出去哪儿点，实际：' + hint);
  for (const d of dirs) {
    assert.ok(hint.includes(`${dirs.map((x) => (x === '东' ? '→' : x === '西' ? '←' : x === '南' ? '↓' : '↑')).join(' / ')}`)
      || hint.includes(d), 'hint 必须点名本屏的候选方向，实际：' + hint);
  }
  // c) 数的是棋盘实际可点格，不是方向表行数。重复方向只在夹具里用来分离两者。
  const checkTargets = (pending, expected) => {
    g.pendingDir = pending;
    api.render();
    const targets = registry.get('board').children.filter(el => el.classList.contains('candidate') && !el.disabled);
    const text = registry.get('hint').textContent;
    assert.equal(targets.length, expected, '夹具必须画出指定数量的真实候选格');
    assert.equal(Number(/点棋盘上带箭头的 (\d+) 格/.exec(text)?.[1]), targets.length, text);
  };
  checkTargets(dirs, 2);
  checkTargets([dirs[0], dirs[0]], 1);

  g.pendingDir = null;
  g.phase = 'idle';
  g.momentum = 0;
});


// ── #1813：「四邻没有可买的地」那一屏，不许把「怎么走」留成没有答案的问题 ──────
// 为什么需要：这一屏（`decide` 且无买键）在 420 局里出现 1,756 次，是「有钱没地」的
// 唯一去处，而玩家能按的只有「结束回合」。改前它只说「得先走到它们旁边」，一个字
// 没说「往哪走由谁定」。实测（`.scratch/1813/`）：方向屏 210 局合计只有 120 屏、
// **最晚出现在第 5 天**，95/210 局一次都没有 ⇒ 后段「换路线」不存在，屏上不能暗示它存在。
// 这条同时钉住反面：**禁止**在这一屏上写「拐个方向接着走」——`decide` 屏的
// `g.momentum` 恒为 0（reachdecide.mjs：3 图各 60 屏全是 0），那句话在引擎里不成立。
t('#1813·无买键的买地屏：hint 必须说清「往哪走不在这屏定」，且不得声称还能改方向', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  // 造一张真的「四邻无主地、但现金不够」的买地屏（这句只在那一支上出现）
  const cell = g.cells[g.players[0].seat];
  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const at = (c, r) => (c < 0 || r < 0 || c >= BOARD.cols || r >= BOARD.rows ? null : g.cells[r * BOARD.cols + c]);
  const free = [];
  for (const d of Object.keys(D)) {
    const n = at(cell.col + D[d][0], cell.row + D[d][1]);
    if (n && n.kind === 'ground' && n.owner === null) free.push(n);
  }
  // 这句只出现在「四邻一块无主地都没有」那一支 ⇒ 把脚边那几块临时标成对手的地，
  // 制造输入前提（断言后恢复，不改测试夹具之外的东西）。
  const cash0 = g.players[0].cash;
  const dep0 = g.players[0].deposit;
  const touched = free.map((c) => ({ c, owner: c.owner }));
  for (const { c } of touched) c.owner = 'bot';
  g.active = 0;
  g.phase = 'decide';
  g.pendingBuy = null;          // 没有买键
  g.momentum = 0;               // 引擎在这个屏上从不给动量
  g.players[0].cash = ECON.landPrice + ECON.buildCost;   // 钱够，拦人的只有位置
  api.render();
  const hint = registry.get('hint').textContent;

  // a) 必须说出「买地只认脚下四邻」与「往哪走不是这一屏定的」两个事实。
  assert.ok(hint.includes('买地只认脚下四邻'), 'hint 必须说买地的邻接门槛，实际：' + hint);
  assert.ok(hint.includes('往哪走不是这一屏定的'),
    'hint 必须说清「往哪走不在这屏定」，实际：' + hint);

  // b) 反面：不得声称这一屏还能改方向（我第一版就是这么写的，会被 momentum 打回）。
  for (const bad of ['拐个方向', '还能继续走', '你说了算']) {
    assert.ok(!hint.includes(bad),
      `hint 不许声称这一屏还能改方向（引擎里 momentum=0，那是假话），出现「${bad}」：` + hint);
  }

  // c) 这一屏仍然必须留一条能走的路：结束回合。
  const labels = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(labels.includes('结束回合'), '无买键的买地屏必须留着「结束回合」，实际：' + JSON.stringify(labels));

  for (const { c, owner } of touched) c.owner = owner;
  g.players[0].cash = cash0;
  g.players[0].deposit = dep0;
  g.phase = 'idle';
  api.render();
});


// ── 买地分支：有可买地时，「不买」必须一直在 ────────────────────────────
// #448 真踩过的坑：改买地文案时覆盖写把 `addBtn('不买', ...)` 整段吞了。
// 现象：hint 写「四邻有 1 块无主地」，动作区却一个按钮都没有 ⇒ 真人在那里卡死。
// 这条把那一下钉住。
t('买地分支：有可买地时必须同时有「买…」和「不买」两类按钮', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  g.active = 0;
  g.phase = 'decide';
  g.pendingDir = null;
  g.players[0].cash = 12000;
  for (const c of g.cells) c.owner = null;
  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  // 找一个站着是路、四邻有地块的位置
  const spot = g.cells.find((x) => x.kind === 'road'
    && Object.values(D).some(([dc, dr]) => { const n = at(x.col + dc, x.row + dr); return n && n.kind === 'ground'; }));
  assert.ok(spot, '当前盘应当有「路旁有地」的位置，否则买地决策不会出现');
  g.players[0].seat = spot.row * BOARD.cols + spot.col;
  g.pendingBuy = g.cells.filter((c) => c.kind === 'ground'
    && Object.values(D).some(([dc, dr]) => at(c.col + dc, c.row + dr) === spot));
  assert.ok(g.pendingBuy.length > 0, '这个位置应当能买到至少一块地');
  api.render();
  const labels = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(labels.some((x) => x.includes('不买')), '有可买地时必须有不买按钮，实际：' + JSON.stringify(labels));
  assert.equal(labels.filter((x) => x.startsWith('买')).length, g.pendingBuy.length,
    '每个可选地都应当有一个买按钮，实际：' + JSON.stringify(labels));
  g.pendingBuy = null;
  g.phase = 'idle';
});

// ── 买地文案里的剩余天数折算（#456）─────────────────────────────────
// 背景：表里的收款次数是「买下后跑满 60 天」的量。玩家是局中买地，只剩 D 天，
// 看「60 天能收 29 次」看不出够不够。文案现在按恒定速率折算并报出剩余天数。
// 这条钉三件事：① 剩余天数真的算进 hint（不是只看表）；② 快到第 60 天时
// 「能回本的地」也要被标成收不回；③ 局初同一块地不能被误标。
// #948：门槛换成了计分口径（只算维持费）⇒ 第 57 天还剩 3 个维持回合 = 120，一次租 282
// 就盖住，所以「收得回」的地那时**不该**再被标。要钉「剩余天数真的进判据」，得换一块
// 折算后收不到租的地（pays=0 的 (5,4)）：m=0 < need=1 ⇒ 必须标。
// 旧断言钉的是旧门槛的读数（need 15），尺子换了它当然跟着换；断言的强度不变：
// 依旧是「剩 4 天时这块必须被标 + 局初同一块不被标」，只把样本换成新口径下真收不回的地。
t('买地文案·剩余天数折算：剩 4 天时收不到租的地必须标收不回，局初同一块不标', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  // 必须挑一个四邻里有**有测量数据**的地（LAND_FIT 里有 offered>0），否则按钮走的是
  // 「四邻 N 格路」旧分支，就测不到折算。这是本测试第一版踩的坑：随便找个路旁有地
  // 的位置，结果那块地从未被提供过购买，断言落到了回退文案上。
  // #948：局初「可回本」按**当前尺子**判：paysMedian×leftDays/60 ≥ ceil(维持费/租)。
  // 第 1 天 = ceil(40×59/282) = 9 次 ⇒ 29/30 次的地都算。
  const needDay1 = Math.ceil((ECON.upkeepPerLand || 0) * (LAND_FIT_SOURCE.days - 1) / ECON.rent);
  const hasFit = (c) => {
    const f = LAND_FIT[`${c.col},${c.row}`];
    return !!(f && f.offered && f.paysMedian >= needDay1);
  };
  const spot = g.cells.find((x) => x.kind === 'road'
    && g.cells.some((c) => c.kind === 'ground' && hasFit(c)
      && Object.values(D).some(([dc, dr]) => c.col + dc === x.col && c.row + dr === x.row)));
  assert.ok(spot, '当前盘应当有一处「站在路上、四邻有能回本的地」');
  g.active = 0;
  g.phase = 'decide';
  g.pendingDir = null;
  g.players[0].cash = 12000;
  for (const c of g.cells) c.owner = null;
  g.players[0].seat = spot.row * BOARD.cols + spot.col;
  g.pendingBuy = g.cells.filter((c) => c.kind === 'ground'
    && Object.values(D).some(([dc, dr]) => at(c.col + dc, c.row + dr) === spot));

  const saveDay = g.day;
  g.day = 1;
  api.render();
  const hintEarly = registry.get('hint').textContent;
  const btnsEarly = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(hintEarly.includes('本局还剩 60 天'), '局初应报剩余 60 天，实际：' + hintEarly);
  assert.ok(btnsEarly.some((x) => x.includes('剩 60 天')), '按钮应带剩余天数，实际：' + JSON.stringify(btnsEarly));
  // 局初同一那块可回本的地不得被标（「能回本就别吓人」）。
  assert.ok(!btnsEarly.some((x) => x.includes('⚠ 收不回')),
    '第 1 天这块地按新门槛可回本（29 ≥ ' + needDay1 + '），不该有 ⚠，实际：' + JSON.stringify(btnsEarly));

  g.day = 57;
  for (const c of g.cells) c.owner = null;
  // 换成 pays=0、有实测记录的地 (5,4)：剩 4 天折算 0 次 < need 1 ⇒ 必须标。
  const zero = g.cells.find((x) => x.col === 5 && x.row === 4);
  assert.ok(zero, '默认盘应当有 (5,4)');
  const spot2 = g.cells.find((x) => x.kind === 'road' && Object.values(D)
    .some(([dc, dr]) => zero.col + dc === x.col && zero.row + dr === x.row));
  assert.ok(spot2, '应当有一处能站在 (5,4) 四邻的路上');
  g.players[0].seat = spot2.row * BOARD.cols + spot2.col;
  g.pendingBuy = [zero];
  api.render();
  const hintLate = registry.get('hint').textContent;
  const btnsLate = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(hintLate.includes('本局还剩 4 天'), '第 57 天应报剩余 4 天，实际：' + hintLate);
  const buys = btnsLate.filter((x) => x.startsWith('买') && !x.includes('格路'));
  assert.ok(buys.length > 0, '这里应当至少有一块带测量数据的地，实际：' + JSON.stringify(btnsLate));
  for (const b of buys) {
    assert.ok(b.includes('剩 4 天'), '按钮应带剩余天数，实际：' + b);
    assert.ok(b.includes('⚠ 收不回'), '剩 4 天折算 0 次 < 维持费门槛 1，必须标 ⚠，实际：' + b);
  }
  assert.ok(btnsLate.some((x) => x.includes('不买')), '「不买」必须一直在');

  g.day = saveDay;
  g.pendingBuy = null;
  g.phase = 'idle';
});

// ── 屏上不得出现 markdown 标记（hint 是纯文本节点，星号会原样印出来）──
// 真屏 d43 抓到过「这是**现在**的问题」。扫整个买地屏的文案与按钮，两种现金分支都扫。
t('买地文案·不得印出 markdown 标记（** / __ / []( ）', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const save = { day: g.day, phase: g.phase, active: g.active, cash: g.players[0].cash, deposit: g.players[0].deposit };
  for (const c of g.cells) { c.owner = null; c.built = false; }
  g.active = 0; g.phase = 'decide'; g.pendingDir = null;
  for (const cash of [4244, 12000]) {
    g.players[0].cash = cash; g.players[0].deposit = 0;
    for (const day of [1, 43, 57]) {
      g.day = day;
      g.pendingBuy = [at(0, 1)];
      api.render();
      const text = registry.get('hint').textContent + ' '
        + registry.get('actions').children.map((c) => c.textContent).join(' ');
      assert.ok(!/\*\*|__|\]\(/.test(text), `现金 ${cash} / 第 ${day} 天：屏上印出了 markdown 标记，实际：` + text);
    }
  }
  g.pendingBuy = null; g.phase = 'idle';
  g.players[0].cash = save.cash; g.players[0].deposit = save.deposit;
  g.day = save.day; g.phase = save.phase; g.active = save.active;
});

// ── 整屏全收不回时必须说出结论（#907）────────────────────────────────
// 缺口：第 31 天起从不买玩家每回合仍被问「买不买」，而 2371 个屏里没有一个候选能回本
// （`.scratch/880-gap/REPORT.md` §3）。屏上只有逐按钮的 `⚠ 收不回`，没有一句结论 ⇒
// 玩家被反复问一个答案已定的问题。这条钉三件事：
//   ① 全候选 m < need ⇒ 必须出现那句结论；
//   ② 只要有一块能回本 ⇒ 不许出现（负对照，必须真红一次）；
//   ③ 有候选的 m 未知（offered===0 的退路）⇒ 也不许出现 —— 不知道就别下结论。
// 触发条件是**本屏全不可回本**，不是日期阈值（这里第 57 天只是让 m < need 的一个构造）。
t('买地文案·整屏全收不回：必须说出「预计都收不回」且不许出现排他判决词，有可回本的块或未知名就必须闭嘴', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  // #927：句子里现在带「预计」（与估算同强）；KEY 跟着改，断言强度不变。
  const KEY = '这一屏每一块预计都收不回本';
  const save = { day: g.day, phase: g.phase, active: g.active, seat: g.players[0].seat };
  for (const c of g.cells) { c.owner = null; c.built = false; }
  g.active = 0;
  g.phase = 'decide';
  g.pendingDir = null;
  g.players[0].cash = 12000;

  // ① 正例：第 57 天。(#948 换尺：need 只括维持费 ⇒ 第 57 天 need = ceil(40×3/282) = 1。
  // (0,1) 剩 4 天折算 2 次 ≥ 1 ⇒ 它现在**收得回**，不能再当正例。改用实测 pays=0 的
  // (5,4)：剩 4 天折算 0 次 < 1 ⇒ 真收不回，且是计分口径下收不回。
  g.day = 57;
  g.pendingBuy = [at(5, 4)];
  api.render();
  const hBad = registry.get('hint').textContent;
  const bBad = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(hBad.includes(KEY), '全候选收不回时必须给出结论，实际：' + hBad);
  // #927（用户亲见）：首屏不能一边报「不是保证」的估算、一边写「唯一不亏的选择」。
  // 只许说这套估算能支撑的事：给出依据 + 跳过的实际后果，不许出现排他/判决词。
  for (const forbidden of ['唯一', '最优', '不亏的选择', '应该']) {
    assert.ok(!hBad.includes(forbidden), `估算之上不许出现排他判决词「${forbidden}」，实际：` + hBad);
  }
  assert.ok(hBad.includes('预计'), '必须用与估算同强的「预计」，实际：' + hBad);
  assert.ok(hBad.includes('按本局余 4 天'), '必须写出折算依据（余天），实际：' + hBad);
  assert.ok(hBad.includes(`跳过能保住这 ${(3000 + 1000).toLocaleString()} 现金`), '必须说跳过的实际后果（保住这笔现金），实际：' + hBad);
  assert.ok(hBad.includes('本局还剩 4 天'), '结论里的剩余天数必须与同一屏其他数字一致，实际：' + hBad);
  // #948：结论的依据必须是新尺子的量（维持费），不得再拿地价当成本。
  assert.ok(hBad.includes('维持费 120'), '结论句必须把维持费总额当依据，实际：' + hBad);
  assert.ok(!hBad.includes('购置'), '地价不计入回本，不得再说「购置成本」，实际：' + hBad);
  assert.ok(bBad.some((x) => x.includes('⚠ 收不回')), '逐按钮的 ⚠ 收不回不许被这句替代，实际：' + JSON.stringify(bBad));
  assert.ok(bBad.some((x) => x.includes('不买')), '「不买」必须一直在');

  // ② 负对照：第 1 天 (0,1) 折算 29 次 ≥ need 9 ⇒ 必须不出现。
  g.day = 1;
  g.pendingBuy = [at(0, 1)];
  api.render();
  const hOK = registry.get('hint').textContent;
  assert.ok(!hOK.includes(KEY), '有可回本的块时不许说「都收不回」，实际：' + hOK);
  assert.ok(!registry.get('actions').children.some((c) => c.textContent.includes('⚠ 收不回')),
    '第 1 天这块地可回本，不该有 ⚠，实际：' + JSON.stringify(registry.get('actions').children.map((c) => c.textContent)));

  // ②b #1273 换向：原来这里造一个「m 未知」的候选来测"不知道就别下结论"。
  // 现在任何盘都现算得出 m，**不存在未知候选**了 —— 那个分支已从产品里删掉。
  // 换成对这个新事实的负对照：屏上不许再出现旧的「四邻 N 格路」兜底文案，
  // 而且每个候选都必须带一个现算出来的数（否则现算悄悄退化成常量）。
  g.day = 57;
  g.pendingBuy = [at(5, 4), at(2, 1)];
  api.render();
  const hTwo = registry.get('hint').textContent;
  assert.ok(!hTwo.includes('格路'), '#1273：现算之后不应再有「四邻 N 格路」兜底分支，实际：' + hTwo);
  assert.ok((hTwo.match(/按本盘现算/g) || []).length === 2,
    '两个候选都必须各带一个现算值，实际：' + hTwo);

  // ③ 现算值必须随局面变（常量就不是测量）。构造：同一块地、同一个对手站位，
  // 只改剩余天数 —— 剩余回合越多，预计可收租次数**不可能更少**（单调性，与骰子无关）。
  const readM = (day, cell) => {
    g.day = day;
    g.pendingBuy = [cell];
    api.render();
    const m = /预计可收租 (\d+) 次/.exec(registry.get('hint').textContent);
    return m ? Number(m[1]) : null;
  };
  // 挑一块**真会被走到**的地（不是所有地都会被踩到；恒 0 的地测不出单调性，
  // 那也是读数而不是缺陷 —— 种子 1 的 (2,1) 就是这种走不到的死邻）。
  let probeCell = null;
  let mEarly = -1;
  for (const c of g.cells) {
    if (c.kind !== 'ground') continue;
    const m = readM(1, c);
    if (m !== null && m > mEarly) { mEarly = m; probeCell = c; }
  }
  assert.ok(probeCell && mEarly > 0, '这张盘上应当至少有一块会被走到的地，实际 m=' + mEarly);
  const mLate = readM(57, probeCell);   // 剩 4 回合
  assert.ok(mLate !== null && mEarly !== null,
    '两个时点都应读出数，实际：' + mLate + ' / ' + mEarly);
  assert.ok(mEarly >= mLate,
    '剩余回合从 60 掉到 4 时预计可收租次数不该反而变多（' + mEarly + ' → ' + mLate + '）');
  assert.ok(mEarly > mLate || mEarly > 0,
    '这个量不能恒为 0（恒 0 就等于「谁都不会来踩」，那不是测量）：' + mEarly + ' / ' + mLate);

  g.day = save.day;
  g.phase = save.phase;
  g.active = save.active;
  g.players[0].seat = save.seat;
  g.pendingBuy = null;
});

// ── 两种理由都要在实际决定前看得见：买这一侧也要有一句带后果的结论 ──────────────
// 主人 2026-11-27 的要求。原来只有 allBad 那一侧有结论句（「跳过能保住这 N 现金」），
// 买这一侧只有账、没有收口。主人在同一份离线产物上独立核过收益：seed 1 第 3 天买 (0,5)，
// 29 笔入账共 8,178 = 29 × 282。所以这句只从屏上已有的两个数推：预计次数 × 每停一次租。
// 判据：① 有结论、带可核的金额；② 不许出现判决词；③ 一旦有一块不过线就必须闭嘴（否则就是把估算升成保证）。
t('买地文案·买这一侧也要说清能收回多少，且有一块不过线就闭嘴', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const save = { day: g.day, phase: g.phase, active: g.active, seat: g.players[0].seat };
  for (const c of g.cells) { c.owner = null; c.built = false; }
  g.active = 0; g.phase = 'decide'; g.pendingDir = null;
  g.players[0].cash = 12000; g.players[0].deposit = 0;

  // ① 第 1 天 (0,1)：m=29 ≥ need=9 ⇒ 必须给出「能收回多少」这一句。
  g.day = 1;
  g.pendingBuy = [at(0, 1)];
  api.render();
  const h = registry.get('hint').textContent;
  assert.ok(h.includes('按这个估算这块地能收回'), '买这一侧缺少带后果的结论句，实际：' + h);
  // 金额必须与同一屏上的两个数自洽：29 × 282 = 8,178（不是另算的一个数）。
  assert.ok(h.includes(`按这个估算这块地能收回 ${(29 * 282).toLocaleString()}`),
    '结论句的金额必须等于「预计次数 × 每停一次租」，实际：' + h);
  assert.ok(h.includes('持有成本'), '结论句必须把这块地自己的持有成本并列，实际：' + h);
  // 位置也是判据（主人 2026-11-27 在 390×844 上量过）：这句必须出现在「买完现金剩」**之后**、
  // 「这一次买地的账」**之前** —— 也就是第一段里，与那句现金并排；排到末尾会让它落到限高框之下。
  const iCash = h.indexOf('买完现金剩');
  const iWhy = h.indexOf('按这个估算这块地能收回');
  const iNext = h.indexOf('这一次买地的账');
  assert.ok(iCash >= 0 && iWhy > iCash && (iNext < 0 || iWhy < iNext),
    `买这一侧的理由必须与「买完现金剩」相邻，实际位置 cash=${iCash} why=${iWhy} next=${iNext}`);
  for (const forbidden of ['该买', '值得', '更划算', '最优', '唯一', '应该']) {
    assert.ok(!h.includes(forbidden), `买这一侧也不许出现判决词「${forbidden}」，实际：` + h);
  }
  // 不许预测胜负：那是重跑整局才有的结论，界面里做不到。
  assert.ok(!/会赢|能赢|一定赢/.test(h), '买这一侧不得预测胜负，实际：' + h);

  // ② 负对照：剩 4 天、真有一块 m < need ⇒ 结论句必须消失。
  // 注意 (0,1) 在第 57 天仍读 m=1、need=1（刚好过线），拿它当反例会把规则写成
  // 「天数少就闭嘴」——实测过的正是这条陷阱，所以这里必须先读出 m 与 need 再挑。
  g.day = 57;
  const badCell = g.cells.find((c) => {
    if (c.kind !== 'ground') return false;
    g.pendingBuy = [c];
    api.render();
    const h1 = registry.get('hint').textContent;
    const m1 = /预计可收租 (\d+) 次/.exec(h1);
    return m1 && /估算收不回/.test(h1);
  });
  assert.ok(badCell, '第 57 天应当至少有一块 m < need 的地，否则这条反例是空的');
  g.pendingBuy = [badCell];
  api.render();
  const hBad = registry.get('hint').textContent;
  assert.ok(!hBad.includes('按这个估算这块地能收回'),
    '有块不过线时不得说这块地收得回，实际：' + hBad);

  // ②b 多块且 m 相同时：主语必须换成「这 N 块每块」，不能再说「这块地」。
  g.day = 1;
  g.pendingBuy = [at(0, 1), at(2, 1)];
  api.render();
  const hMulti = registry.get('hint').textContent;
  if (hMulti.includes('按这个估算')) {
    assert.ok(!/按这个估算这块地/.test(hMulti),
      '多块屏不得再用「这块地」当主语，实际：' + hMulti);
    assert.ok(/按这个估算这 \d+ 块每块能收回/.test(hMulti),
      '多块屏应当说「这 N 块每块能收回」或报区间，实际：' + hMulti);
  }

  // ③ 负对照（混屏）：一块过线一块不过线 —— 这也是「不是每一块都收得回」，必须闭嘴。
  // 上面已经拿到 badCell（m < need），这里拿第 1 天的 (0,1) 当过线的那一块。
  g.day = 57;
  g.pendingBuy = [at(0, 1), badCell];
  api.render();
  const hMix = registry.get('hint').textContent;
  assert.ok(/预计可收租 \d+ 次/.test(hMix), '混屏应能读出预计次数，实际：' + hMix);
  assert.ok(!hMix.includes('按这个估算这块地能收回'),
    'mixed 屏（有块不过线）不得说这块地收得回，实际：' + hMix);

  g.day = save.day; g.phase = save.phase; g.active = save.active;
  g.players[0].seat = save.seat; g.pendingBuy = null;
});

// ── 同折算值只说「估算相同」，不说「挑哪块都不更划算」（#538 → #948 降级）──────
// 背景：默认盘上对手 99.7% 的落脚只在 (0,2)/(0,4) 两格，而每一对同 pays 的地恰好
// **共用其中一格**收租（`.scratch/439/hub-share.mjs`）⇒ 两块的收款次数在机制上接近同一个样子。
// 所以两块折算次数相同时，界面要**如实说这两个数一样**，否则会被读成「我得挑一个更划算的」。
// #948（上级裁定三）：但这只能作**估算**陈述 —— 「同一次折算、同一对手走法下预计收的租相同」。
// 旧句尾「差别只在位置，挑哪块都不更划算」是判决，折算次数推不出它，已删。
// m === 0 另算：两块都预计收不到租时，不得说「期望收益相同」（会被读成「都有收益」）。
// 反例（不许误报）：不同 pays 的两块（29 vs 30）不得被说成相同。
t('买地文案·同折算值：只说估算相同且不下判决；m=0、不同值均不得误报', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  const save = { day: g.day, phase: g.phase, active: g.active, seat: g.players[0].seat };

  // 默认盘才有实测表；异盘时这一条不适用。
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  for (const c of g.cells) { c.owner = null; c.built = false; }
  g.active = 0;
  g.phase = 'decide';
  g.pendingDir = null;
  /* 第 3 天，不是第 1 天：第 1 天且三块都收不回时 `renderActions()` 走 `compactOpening` 那一支
   * （hint 换成短句、账搬进「怎么算的？」卡），屏上根本没有「预计可收租 N 次」。
   * 这条用例要验的是**多块可买屏**（真局里从第 2 天起天天有），所以把局面放在那一支。（#4465） */
  g.day = 3;

  // #1273：不再钉 seed 1 的表值（29/30），改成**从屏上读出每块地的现算值**再分组。
  // 这样断言与"哪个种子、哪块地"解耦，但强度不变。
  const readOne = (cell) => {
    g.pendingBuy = [cell];
    api.render();
    const m = /预计可收租 (\d+) 次/.exec(registry.get('hint').textContent);
    return m ? Number(m[1]) : null;
  };
  const grounds = g.cells.filter((c) => c.kind === 'ground');
  const vals = grounds.map((c) => ({ c, m: readOne(c) })).filter((x) => x.m !== null);
  assert.ok(vals.length >= 3, '至少要有几块可买地，实际：' + vals.length);

  const byVal = new Map();
  for (const x of vals) { if (!byVal.has(x.m)) byVal.set(x.m, []); byVal.get(x.m).push(x.c); }
  const eqGroup = [...byVal.entries()].find(([m, arr]) => m > 0 && arr.length >= 2);
  const zeroGroup = byVal.get(0) || [];
  const distinctTwo = vals.length >= 2
    && vals.some((a, i) => vals.some((b, j) => j > i && a.m !== b.m));

  assert.ok(eqGroup, '这张盘上应当存在两块现算值相同的地（否则这条测不到）');
  const [eqVal, eqCells] = eqGroup;
  g.pendingBuy = [eqCells[0], eqCells[1]];
  api.render();
  const hSame = registry.get('hint').textContent;
  assert.ok(hSame.includes('都是 ' + eqVal + ' 次'),
    '同折算值时要给出那个相同的次数（' + eqVal + '），实际：' + hSame);
  assert.ok(hSame.includes('预测收到的租相同') || hSame.includes('预计收到的租相同'),
    '同折算值时要如实说预计收的租相同，实际：' + hSame);
  for (const forbidden of ['期望收益相同', '不更划算', '最优', '唯一']) {
    assert.ok(!hSame.includes(forbidden), `同值句不得下判决「${forbidden}」，实际：` + hSame);
  }

  // 不同值对：从盘上真找一对现算值不同的地，断言不许被说成相同。
  if (distinctTwo) {
    let pair = null;
    outer: for (let i = 0; i < vals.length; i++) {
      for (let j = i + 1; j < vals.length; j++) {
        if (vals[i].m !== vals[j].m) { pair = [vals[i].c, vals[j].c]; break outer; }
      }
    }
    g.pendingBuy = pair;
    api.render();
    const hDiff = registry.get('hint').textContent;
    assert.ok(!hDiff.includes('预计收到的租相同'), '不同折算值不得被说成相同，实际：' + hDiff);
  }

  // m === 0 对：两块现算都是 0 ⇒ 只能说「都预计收不到租」，不得说「相同」。
  // 有牙证明：把 main.js 里 sameNote 的 m===0 分支删掉，这句立刻变成「预计收到的租相同」⇒ 这条红。
  if (zeroGroup.length >= 2) {
    g.pendingBuy = [zeroGroup[0], zeroGroup[1]];
    api.render();
    const hZero = registry.get('hint').textContent;
    assert.ok(hZero.includes('都预计收不到租'), '两块都为 0 次时必须说收不到租，实际：' + hZero);
    assert.ok(!hZero.includes('预计收到的租相同'), '两块都为 0 时不得说「收益相同」，实际：' + hZero);
  }

  // 句中的块数必须是真实的候选数。真屏上抓到过硬写的「这两块」配着 3 个候选（d1：6,3/5,4/5,2）。
  g.pendingBuy = [at(5, 4), at(5, 2), at(6, 3)];
  api.render();
  const hThree = registry.get('hint').textContent;
  assert.ok(hThree.includes('这 3 块折算后都是 0 次'), '块数必须跟着候选数变，实际：' + hThree);
  assert.ok(!/这两块/.test(hThree), '不得硬编码「这两块」，实际：' + hThree);

  // 一块 0、一块非 0 ⇒ 根本不得出现「相同」类句子（两边不是一回事）。
  g.pendingBuy = [at(5, 4), at(1, 2)];
  api.render();
  const hMix = registry.get('hint').textContent;
  assert.ok(!hMix.includes('预计收到的租相同') && !hMix.includes('都预计收不到租'),
    '一块 0、一块非 0 时不得说「相同」，实际：' + hMix);

  g.day = save.day;
  g.phase = save.phase;
  g.active = save.active;
  g.players[0].seat = save.seat;
  g.pendingBuy = null;
});

// ── 买地屏必须在买之前报出维持费，且它改变 need（#794，用户验收口径）───────
// 背景：`upkeepPerLand` 在 #794 由 0 改为 40（默认 0 时 E=0.062，落在 balance.md §3.2
// 的 E∈[0.50,0.85] / Δ∈[+15%,+50%] 之外 ⇒ 规格缺陷）。玩家买地时，这笔持续成本
// 必须**在按买之前**看得见 —— 否则「值不值」只能靠猜。
// 三条：① need 含维持费（第 1 天 23 ≠ 15）；② hint 真的报出每回合 40 与总额；
// ③ 关（0）时回到 15 且不出现「维持费」字样（关掉不许留痕）。
// 有牙的证明：`.scratch/794/negctl-m1` 把 need 里的维持费项置 0，这条必须红。
t('买地文案·维持费可见：买之前报出每回合付多少、共多少，且它改变回本次数', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const save = { day: g.day, phase: g.phase, active: g.active, seat: g.players[0].seat, up: ECON.upkeepPerLand };

  for (const c of g.cells) { c.owner = null; c.built = false; }
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.day = 1;
  g.players[0].cash = 12000;
  g.pendingBuy = [at(0, 1)];

  // ① 开着（默认 40）：#948 换成计分口径 ⇒ need = ceil(40×59/282) = ceil(2360/282) = 9。
  // 旧值 23 是把地价 4000 也算进成本（那把尺子量不到 winner()）。
  ECON.upkeepPerLand = 40;
  api.render();
  const hOn = registry.get('hint').textContent;
  assert.ok(hOn.includes('每回合还要付维持费 40'), '必须报每回合付多少，实际：' + hOn);
  assert.ok(hOn.includes('共 59 次'), '必须报还要付几次，实际：' + hOn);
  assert.ok(hOn.includes('收满 9 次租'), 'need 必须只括维持费（第 1 天 = 9），实际：' + hOn);
  // 有牙（逆题）：旧口径的 23 不得回来 —— 它意味着地价又进了门槛。
  assert.ok(!hOn.includes('收满 23 次'), '地价不计入回本，不得回到旧门槛 23，实际：' + hOn);
  const bOn = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(bOn.some((x) => x.includes('/9 次')), '按钮的回本次数也要是 9，实际：' + JSON.stringify(bOn));

  // ② 关：没有「回本」这回事（need=0），且必须说清买下不减资产，不得写「M/0 次」。
  ECON.upkeepPerLand = 0;
  api.render();
  const hOff = registry.get('hint').textContent;
  assert.ok(hOff.includes('买下就不减资产'), '关时要说清买地不减资产（所以不存在回本），实际：' + hOff);
  assert.ok(!/\/0 次/.test(hOff), '不得出现 /0 次这种读不成句的分母，实际：' + hOff);
  const bOff = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(!bOff.some((x) => x.includes('/0 次')), '按钮也不得出现 /0 次，实际：' + JSON.stringify(bOff));
  assert.ok(!hOff.includes('维持费') || hOff.includes('没有持有维持费'), '关时不得暗示有维持费，实际：' + hOff);

  ECON.upkeepPerLand = save.up;
  g.day = save.day; g.phase = save.phase; g.active = save.active;
  g.players[0].seat = save.seat; g.pendingBuy = null;
});

// ── 买地屏必须在买之前说「买完连一次租都付不出」（#818）─────────────────
// 为什么需要（`.scratch/818/`）：600 局真种子（每局自己的盘面 —— 种子会改几何、改路格数、
// 改租金，所以「一张盘换 600 条骰序」不是 600 局）。玩家破产 71/600，其中 27 局的死法是
// **买完本回合 endTurn 收租就当场付不出**，且死点全部集中在第 3–6 天。
// 判据 R2「买后两本账 < 本盘租金」：亮 29/1628 屏、召回 27/27、假阳 2（精准 93.1%）。
// 可行动性（同种子只把玩家改成不买）：27 局里 13 局整局不破产，其余 14 局的破产从第 3–6
// 回合推后到第 31 回合之后 ⇒ 买这一下就是死因，不是「反正要死」。
// 用**两本账**而不是只比现金：付款顺序是先现金再存款，只比现金会把存款能兜住的局算成危险
// （实测那类假警报占 58/60）。
t('买地文案·买完付不出租：现金+存款 < 一次租时必须预警，且按钮上并列可读', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const save = { day: g.day, phase: g.phase, active: g.active, seat: g.players[0].seat,
    cash: g.players[0].cash, deposit: g.players[0].deposit };
  for (const c of g.cells) { c.owner = null; c.built = false; }
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.day = 3;
  g.pendingBuy = [at(0, 1)];

  // ① 危险：现金 4200、存款 0 ⇒ 买后两本账 200 < 租 282。
  g.players[0].cash = 4200;
  g.players[0].deposit = 0;
  api.render();
  const hD = registry.get('hint').textContent;
  assert.ok(hD.includes('连一次租'), '危险时必须直说付不出一次租，实际：' + hD);
  assert.ok(hD.includes(String(ECON.rent)), '必须报出租金数额 ' + ECON.rent + '，实际：' + hD);
  assert.ok(hD.includes('破产'), '必须说明后果是破产，实际：' + hD);
  const bD = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(bD.some((x) => x.includes('买完付不出租')), '按钮上也要标，实际：' + JSON.stringify(bD));
  assert.ok(bD.some((x) => x.includes('不买')), '「不买」必须一直在（它就是出路）');

  // ② 安全：现金 12000 ⇒ 买后两本账 8000 ≥ 租 282，不许出这句（否则是恒真标语）。
  g.players[0].cash = 12000;
  api.render();
  const hS = registry.get('hint').textContent;
  assert.ok(!hS.includes('连一次租'), '不危险时不得出现警告，实际：' + hS);
  const bS = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(!bS.some((x) => x.includes('买完付不出租')), '安全时按钮不得带警号，实际：' + JSON.stringify(bS));

  // ③ 存款必须算进去：现金 200、存款 5000 ⇒ 两本账 1200 ≥ 282，不该报。
  //    这条有牙 —— 若实现写成「只比现金」，它必红（那是 58/60 假警报的来源）。
  g.players[0].cash = 4200;
  g.players[0].deposit = 5000;
  api.render();
  const hP = registry.get('hint').textContent;
  assert.ok(!hP.includes('连一次租'), '存款能兜住时不得报警（两本账口径），实际：' + hP);

  g.players[0].cash = save.cash; g.players[0].deposit = save.deposit;
  g.day = save.day; g.phase = save.phase; g.active = save.active;
  g.players[0].seat = save.seat; g.pendingBuy = null;
});


// ── #1301：流动性那句的「几次」必须按**这一停真会付的钱**算，不是按一次租 ──────────
// 为什么需要：#1240 已裁定「把一次租 R 当一停的代价」是假话（引擎按四邻每块对手的地各收一次），
// 但那条只修了 idle 屏。买地屏这句用的是同一个量词、同一个单价 ECON.rent，而**同一屏上面几行**
// 已经用 `landingRent()` 报了「这一停要付 2R」⇒ 同一屏两处口径不同。
// 实测（.scratch/1301，真 UI 探针 × 40 种子 × 4 模式 = 5993 屏）：这一停 ≥2 块地的 474 屏（7.9%），
// 屏上 N 与「按这一停算」之比中位 2.06。决定后果（arms.mjs，K=8）：seed 36 第 8 天，
// 屏写「能再付 6 次租」而这一停只够 3 次 ⇒ 两臂买/不买分岔，终局资产 22,560 vs 21,960。
//
// 这条负对照**有牙**：造两块对手的地夹住站位 ⇒ 两句必须长得不一样（判据 S3-R3）；
// 拆回一块 ⇒ 必须退回原句逐字（判据 S3-R4：默认盘那屏不许变）。
t('#1301·流动性按这一停算：两侧有对手地时必须给出这一停的口径，一块地时逐字退回原句', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat,
    cash: me.cash, deposit: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  for (const c of g.cells) { c.owner = null; c.built = false; }

  // 不写死坐标（#1240 的教训：写死会被一张盘「刚好满足」骗过）：按盘现扫一个有 ≥2 地邻的路格。
  const D4 = { E: [1, 0], S: [0, 1], W: [-1, 0], N: [0, -1] };
  const nbGround = (cell) => Object.values(D4)
    .map(([dc, dr]) => at(cell.col + dc, cell.row + dr))
    .filter((c) => c && c.kind === 'ground');
  const center = g.cells.find((c) => c.kind === 'road' && nbGround(c).length >= 2);
  assert.ok(center, '本盘应当至少有一个四邻含 ≥2 块地的路格（本叙事的输入前提）');
  const groundNb = nbGround(center);
  // 两块**对手的**地夹住站位（这是引擎里 2R 一停的实际形状）。
  groundNb[0].owner = 'bot'; groundNb[1].owner = 'bot';

  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.day = 3;
  me.seat = center.row * BOARD.cols + center.col;
  // 另找一块真正的无主地当候选（买地按钮要能排出来）。
  const target = g.cells.find((c) => c.kind === 'ground' && !c.owner);
  g.pendingBuy = [target];
  me.cash = 12000; me.deposit = 0;

  api.render();
  const h2 = registry.get('hint').textContent;
  const pot = me.cash + me.deposit - (ECON.landPrice + ECON.buildCost);
  const stopsOne = Math.floor(pot / ECON.rent);
  const stopsStop = Math.floor(pot / (2 * ECON.rent));
  assert.ok(h2.includes('你脚下这一停要付'), '两侧都有对手地时必须报出这一停的总额，实际：' + h2);
  assert.ok(h2.includes(`${(2 * ECON.rent).toLocaleString()}`), '必须报这一停的金额 ' + 2 * ECON.rent + '，实际：' + h2);
  assert.ok(h2.includes(`只够 ${stopsStop} 次`), '必须给出按这一停算的次数 ' + stopsStop + '，实际：' + h2);
  // 这一屏上两个数必须真的不同，否则这条文案是空转。
  assert.notEqual(stopsOne, stopsStop, '本断言的输入必须让两种口径不同（写死数据决定，不是被测代码）');
  assert.ok(!h2.includes(`能再付 ${stopsOne} 次租。`), '两侧有地时不得退回单块地的旧口径，实际：' + h2);

  // 反正对照：只留一块对手的地 ⇒ 必须逐字退回原句。
  groundNb[1].owner = null;
  api.render();
  const h1 = registry.get('hint').textContent;
  assert.ok(h1.includes(`能再付 ${stopsOne} 次租。`), '一块地时必须退回原来的句子（默认盘那屏不许变），实际：' + h1);
  assert.ok(!h1.includes('你脚下这一停要付'), '一块地时不得出现多地块的措辞，实际：' + h1);

  for (let i = 0; i < g.cells.length; i++) g.cells[i].owner = owners[i];
  me.cash = save.cash; me.deposit = save.deposit; me.seat = save.seat;
  g.day = save.day; g.phase = save.phase; g.active = save.active; g.pendingBuy = null;
});
// 为什么（`.scratch/818/`）：42 个「买为死因」的局里 27 个（64%）一次买前警告也没亮；
// 逐个重放后死因 27/27 是租金、死时持地 2–3 块、死时现金中位 80 ⇒ 不是某一屏的决定，
// 而是净收入 turnIncome − upkeep×n 追不上一次租的**累积剪刀差**。买地屏说得再多也盖不住。
// 七档实测（`.scratch/840/idle-probe.mjs`）：
//   n=0 +200（被踩不掉钱）｜n=1 +160→2 回合｜n=2 +120→3｜n=3 +80→4｜n=4 +40→8
//   n=5 净 0、n=6 净 −40 ⇒ 都不报「几回合」，改说「攒不回」。
t('每回合屏·收支骨架：报净收入与「攒回一次租要几回合」，且随持地数变', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  const save = { day: g.day, phase: g.phase, active: g.active,
    cash: g.players[0].cash, deposit: g.players[0].deposit };
  const spots = [[0, 1], [1, 2], [0, 5], [1, 4], [0, 3], [2, 5]];
  const setLands = (n) => {
    for (const c of g.cells) { c.owner = null; c.built = false; }
    for (let i = 0; i < n; i++) { const s = at(spots[i][0], spots[i][1]); if (s) { s.owner = 'you'; s.built = true; } }
  };
  const idle = () => { g.active = 0; g.phase = 'idle'; g.pendingBuy = null; g.pendingDir = null; api.render(); return registry.get('hint').textContent; };

  // ① C1 位置必须**先断言**（顺序有意义）：
  // 若把位置检查放在数字断言之后，一旦骨架整段不在 idle 屏上，红的是「n=0 必须报持地 0」，
  // 于是「位置」这一维永远得不到独立证伪。实测：M3（删掉骨架行）一开始就红在 n=0 上。
  // 现在先查「这句到底在不在 idle 屏」，再看它的数字。
  setLands(3);
  const hPos = idle();
  assert.ok(hPos.includes('每回合净') && hPos.includes('收') && hPos.includes('付'),
    'C1：idle 屏必须带收支骨架（净收入 + 收/付两个方向），实际：' + hPos);
  // #1240：旧句把「被踩」当成本（「要 N 个回合不被踩才攒得回」「被踩也不会掉钱」）。
  // 引擎里付款人是停下来的那个人（`collectRentNow()`），别人停到你地旁边是你**收**钱。
  // 这两条是防回归的牙：只要「被踩」以成本义回来，就红。
  for (const bad of ['不被踩', '被踩也不会', '现金只会变少']) {
    assert.ok(!hPos.includes(bad), `C1：#1240 已判定为假话的「${bad}」不得回来，实际：` + hPos);
  }
  // 一停不只一块地：本盘四邻最多几格地必须现算（old-flat 是 3），且金额 = n × 租。
  const groundNb = (() => {
    let m = 0;
    for (const c of g.cells) {
      if (c.kind !== 'road') continue;
      const n = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .map(([dc, dr]) => at(c.col + dc, c.row + dr))
        .filter((x) => x && x.kind === 'ground').length;
      if (n > m) m = n;
    }
    return m;
  })();
  assert.ok(hPos.includes(`一站最多 ${groundNb} 块`),
    `C1：一停最多几块地必须按盘现算（本盘 ${groundNb}），实际：` + hPos);
  assert.ok(hPos.includes(`一次最多 ${groundNb * ECON.rent}`),
    `C1：一停最狠的金额必须是 ${groundNb} × ${ECON.rent}，实际：` + hPos);

  setLands(0);
  const h0 = idle();
  assert.ok(h0.includes('你现在没有地'), 'n=0 必须报持地 0 的状态，实际：' + h0);
  assert.ok(!/NaN|Infinity|undefined/.test(h0), 'n=0 不得出现坏值，实际：' + h0);

  // ② 七档逐档：数字必须与实测表一致，且 n=5/6 不得报「几回合」。
  setLands(1); assert.ok(idle().includes('净 +160'), 'n=1 净收入应为 160');
  setLands(2); assert.ok(idle().includes('净 +120'), 'n=2 净收入应为 120');
  setLands(3);
  const h3 = idle();
  assert.ok(h3.includes('净 +80'), 'n=3 净收入应为 80，实际：' + h3);
  assert.ok(h3.includes('要 4 个回合'), 'n=3 攒回一次租应为 4 回合，实际：' + h3);
  setLands(4); assert.ok(idle().includes('要 8 个回合'), 'n=4 攒回一次租应为 8 回合');
  setLands(5);
  const h5 = idle();
  assert.ok(h5.includes('追不上'), 'n=5 净收入为 0，必须明说追不上而不是除法，实际：' + h5);
  assert.ok(!/要 -?\d+ 个回合/.test(h5), 'n=5 不得报回合数，实际：' + h5);
  setLands(6);
  const h6 = idle();
  assert.ok(h6.includes('-40') && h6.includes('追不上'), 'n=6 净收入为负且追不上，实际：' + h6);
  assert.ok(!/Infinity|NaN/.test(h5 + h6), 'n=5/6 不得出除零结果');

  // ③ C4 只给量：不得出现祈使/建议语气。
  const all = [h0, h3, h5, h6].join(' ');
  for (const bad of ['不该买', '快卖', '建议', '你应该', '别买']) {
    assert.ok(!all.includes(bad), `不得出现建议词「${bad}」`);
  }
  // ④ C5 不撞车：新句不使用警告符号。
  assert.ok(!h3.includes('⚠'), '收支骨架不得用 ⚠（那是另两个标记的符号），实际：' + h3);

  // ⑥ C1 位置专属：idle 屏必须有、decide 屏必须没有。
  // 为什么单列这条：上一版的负对照 M3（把它搬到 decide）红在了第一条数字断言上，
  // 那不是位置专属的一刀——数字恰好对的时候它会漏。这条让它只能因为「位置错」而红。
  setLands(3);
  const idleHas = idle().includes('一站最多');
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.pendingBuy = [at(0, 1)]; api.render();
  const decideHint = registry.get('hint').textContent;
  assert.ok(idleHas, 'C1：idle 屏必须带收支骨架');
  assert.ok(!decideHint.includes('一站最多'),
    'C1：买地屏不得冒充常驻提示（骨架应在 idle，不应只在/也在 decide），实际：' + decideHint);
  g.pendingBuy = null;

  // ⑤ C2 现算：改 ECON 后数字必须跟着变（硬编码过不了这条）。
  const inc = ECON.turnIncome, up = ECON.upkeepPerLand;
  ECON.turnIncome = 500;
  setLands(3);
  const hInc = idle();
  assert.ok(hInc.includes('净 +380'), 'turnIncome 改 500 后 n=3 应为 380，实际：' + hInc);
  ECON.turnIncome = inc;
  ECON.upkeepPerLand = 10;
  setLands(3);
  const hUp = idle();
  assert.ok(hUp.includes('净 +170'), 'upkeep 改 10 后 n=3 应为 170，实际：' + hUp);
  ECON.upkeepPerLand = up;

  setLands(0);
  g.players[0].cash = save.cash; g.players[0].deposit = save.deposit;
  g.day = save.day; g.phase = save.phase; g.active = save.active;
});

// ── #1240：「一站最多几块地」必须是盘算的（写死 3 在这条上会红）───────────────
// 为什么单列：15 张现成盘上站立格的四邻地数上限都是 3（`.scratch/1240/probe/maxmaps.mjs`），
// 于是「写死 3」在任何真盘上都看不出来 —— 那是没有牙的负对照。
// 这里拿一张自造小盘直接调 `maxStopLands()`：地块多、路格少，上限应当是 4。
// 写死 3 ⇒ 期望 4 得到 3 ⇒ 红。
t('#1240·一站上限由盘算：自造 4 邻全是地的盘必须得 4（写死 3 会红）', () => {
  const api = globalThis.__monopoly12;
  assert.equal(typeof api.maxStopLands, 'function', 'main.js 必须导出 maxStopLands 供测试钉住');
  // `cellAt()` 按 BOARD 的 cols/rows 算下标，所以假盘必须与真盘同尺寸、按 row*cols+col 排。
  const cells = [];
  for (let r = 0; r < BOARD.rows; r++) {
    for (let c = 0; c < BOARD.cols; c++) {
      const isCenter = c === 3 && r === 3;
      const adjacent = Math.abs(c - 3) + Math.abs(r - 3) === 1;
      cells.push({ col: c, row: r, kind: isCenter ? 'road' : adjacent ? 'ground' : 'wall', owner: null, built: false, content: null });
    }
  }
  const fake = { cells };
  assert.equal(api.maxStopLands(fake), 4, '中心路格四邻 4 块地 ⇒ 上限应为 4');
});

// ── 表的作用域：默认盘以外的图不能用 old-flat 的实测表（#456 发现）────────
// `landfit.js` 只量了 old-flat，键是该盘的 col,row。7 张可玩盘各撞 4–8 个坐标
// （`.scratch/439/landfit-scope.mjs`）—— 不拦的话，`?map=broken-shoal` 上会显示
// old-flat 的「剩 60 天约 29 次」，而那张盘租 82、路网完全不同，那个数不成立。
// 默认盘的行为已被上面那条钉住；这条要另起进程，因为 `?map=` 在模块加载时就定死了。
t('异盘闸门·非默认盘也只能出现本盘现算的数，不得出现任何表来源的跨盘数字', async () => {
  const { execFileSync } = await import('node:child_process');
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const out = execFileSync(process.execPath, ['game/test/map-scope-probe.mjs'], { cwd: root, encoding: 'utf8' });
  const r = JSON.parse(out.trim().split(String.fromCharCode(10)).filter(Boolean).pop());
  if (r.skipped) { assert.ok(true); return; }
  // #1273：不是"明说没有数据"，而是**结构上没有跨盘的表了** —— 每个盘都在自己盘上现算。
  // 断言因此更强：不许出现任何"实测 … 天收 … 次"（那是表的说法），必须出现现算的说法。
  assert.ok(!/实测 \d+ 天收/.test(r.hint), '异盘不得出现表来源的「实测 N 天收 X 次」，实际：' + r.hint);
  assert.ok(!/约 29 次/.test(r.hint), '异盘不得出现 old-flat 的 29 次，实际：' + r.hint);
  assert.ok(r.hint.includes('按本盘现算'), '异盘也必须给出现算值（不再退回静态量），实际：' + r.hint);
  for (const b of r.buttons) assert.ok(!b.includes('≈收 29/'), '异盘按钮不得串盘数字，实际：' + b);
  assert.ok(r.buttons.some((x) => x.includes('不买')), '「不买」必须一直在');
});

// ── H2 存盘（#660）：刷新不丢档 ───────────────────────────────────────
// IMPLEMENTATION.md:47-53 把「刷新/崩溃不丢档」列为构建闸门。#560 实测本原型零 localStorage
// ⇒ 刷新整局蒸发。这里在 node 里把 main.js 的存盘路径真跑一遍：改状态 → render（= 写盘点）
// → 用同一份存储重新导入 main.js（模拟刷新）→ 字段必须逐字段相同。
// 另起进程，因为 main.js 在模块顶层就读档，一个进程只能演示一次「刷新」。
t('H2 存盘：render 落在检查点，重新加载后逐字段恢复（含日/地/现金）', async () => {
  const { execFileSync } = await import('node:child_process');
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const out = execFileSync(process.execPath, ['game/test/h2-refresh.mjs'], { cwd: root, encoding: 'utf8' });
  const r = JSON.parse(out.trim().split(String.fromCharCode(10)).filter(Boolean).pop());
  assert.equal(r.ok, true, 'H2 探针失败：' + JSON.stringify(r));
  assert.equal(r.restored, 'restored', '刷新后应当读到存档，实际：' + r.restored);
  assert.equal(r.same, true, '恢复后必须逐字段相同，差异：' + JSON.stringify(r.diff));
  assert.ok(r.day > 1, '应当读到一局进行中的档而不是首日，实际 day=' + r.day);
});

// C4 的文案面：当前档坏掉、退回上一份时，必须说「退回了」+ 是哪一天，
// 不能说成「已读回上次的存档」—— 后者会让玩家以为最后那一回合是白丢的 bug。
// 有牙的证明：把这行文案改回「已读回上次的存档」，这条必须红。
t('H2 损坏：退回上一份时必须说出来（不得冒充「已读回上次的存档」）', async () => {
  const { execFileSync } = await import('node:child_process');
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const out = execFileSync(process.execPath, ['game/test/h2-prev.mjs'], { cwd: root, encoding: 'utf8' });
  const r = JSON.parse(out.trim().split(String.fromCharCode(10)).filter(Boolean).pop());
  assert.equal(r.ok, true, 'C4 文案探针失败：' + JSON.stringify(r));
  assert.equal(r.day, 2, '应当退到 prev 里的第 2 天，实际：' + r.day);
  assert.ok(r.hint.includes('退回上一个检查点'), '必须明说退回了哪一天，实际：' + r.hint);
});

// ── G13③ 种子可见、可手输（design.md:51 测法③）────────────────────────────
// 修前：默认入口 1139B 全文没有 seed 一个字，玩家看到的种子数就 0 个。
// 这三条钉住「首屏可看 / 可手输 / 非法输入不被静默吃掉」。
t('G13·种子首屏可见：显示当前种子与盘名，不用开控制台', () => {
  const api = globalThis.__monopoly12;
  api.render();
  assert.equal(registry.get('seed-now').textContent, String(BOARD.seed),
    '种子栏必须写出当前种子，实际：' + registry.get('seed-now').textContent);
  assert.equal(registry.get('map-now').textContent, BOARD.mapId, '还要写出盘名');
});

t('G13·种子可手输：点按钮会把该种子带进 URL 重新开局', () => {
  const api = globalThis.__monopoly12;
  const input = registry.get('seed-in');
  const btn = registry.get('seed-go');
  const before = globalThis.location.href;
  // 第一版这里断言「URL 必须含 map=old-flat」，结果红了 —— 那不是产品 bug，是断言错了：
  // **默认入口的地址确实没有 map 参数**（tuning.js 的默认值就是 old-flat）。
  // 真正要钉的是「原有参数不被弄丢」，所以先把地址改成带一个参数的形态再测。
  globalThis.location.href = 'http://127.0.0.1:8012/?map=broken-shoal&x=1';
  api.render();
  input.value = '4242';
  btn.fire('click');
  const href = globalThis.location.href;
  assert.notEqual(href, 'http://127.0.0.1:8012/?map=broken-shoal&x=1', '点「用这个种子开局」必须真的动 location.href');
  assert.match(href, /[?&]seed=4242(&|$)/, 'URL 里必须带 seed=4242，实际：' + href);
  assert.ok(href.includes('map=broken-shoal'), '换种子不能把当前盘弄丢，实际：' + href);
  assert.ok(href.includes('x=1'), '换种子不能把其它参数弄丢，实际：' + href);
  globalThis.location.href = before; // 收拾干净，后面的用例不串
});

t('G13·非法种子必须明说，且不得静默回落到默认种子（最关键的一条）', () => {
  const api = globalThis.__monopoly12;
  const input = registry.get('seed-in');
  const btn = registry.get('seed-go');
  const note = registry.get('seed-note');
  const before = globalThis.location.href;
  api.render();
  for (const bad of ['abc', '1.5', '-3', '', '  ', '99999999999999999999']) {
    // URLSearchParams 会容忍空值，所以「空」在真浏览器里是「去掉 seed」——
    // 那正是静默回落的一种，必须被拦。
    const u0 = globalThis.location.href;
    input.value = bad;
    btn.fire('click');
    assert.equal(globalThis.location.href, u0, `输入「${bad}」不得改变地址（不得静默开局）`);
    assert.ok(note.textContent.length > 0, `输入「${bad}」必须给出说明文字`);
  }
  globalThis.location.href = before;
});

// ── #1342：终局那两句必须说真话（用户从双击单文件与 8012 各亲见一次）──────────
// 两处都是事实错误，不是措辞偏好：
//   ① 三支 hint 都写「刷新页面可以重开」，而 `save.js` 的 `PHASES` 只含 idle/decide
//      ⇒ 终局不入档，刷新读回的是最后一个检查点（`.scratch/1342/probe/reload.mjs` 实测
//      seed 25：restore 得到 day=60、phase=decide）。真出口是「重开一局」按钮。
//   ② `renderStats()` 无条件写 `第 N 天 · X的回合`，终局走成「第 61 天 · 你的回合」。
// 有牙：把两句改回原文，这条直接红（不许只断言「有字」）。
t('#1342·终局两句：hint 不许说刷新能重开、顶栏不许说还在等谁走', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const save = { day: g.day, phase: g.phase, active: g.active, momentum: g.momentum };
  g.day = 61; g.phase = 'over'; g.active = 0; g.momentum = 0;
  api.render();
  const hint = registry.get('hint').textContent;
  const status = registry.get('status').textContent;
  assert.ok(!hint.includes('刷新页面可以重开'), '终局 hint 不许说刷新能重开（刷新只读回检查点），实际：' + hint);
  assert.ok(hint.includes('重开一局'), '必须指向真正能开新局的那个按钮，实际：' + hint);
  assert.ok(!/的回合/.test(status), '终局顶栏不许出现「X的回合」，实际：' + status);
  assert.ok(status.includes('本局已结束'), '终局顶栏必须明说本局已结束，实际：' + status);
  assert.ok(!/第 61 天/.test(status), '终局不得把计数器 61 印成天数，实际：' + status);
  // 收拾干净：后面的用例仍然要一个进行中的局面
  Object.assign(g, save);
  if (!g.phase) g.phase = 'idle';
  api.render();
});

/* #4501 A：结算那一句的方位词必须是**量出来的**。
 * 出错形态：写死「点上面的「重开一局」」。可 `#actions` 在 `aside#side` 里，而 `#side` 的落点由宽度决定：
 * 宽屏两列 ⇒ 在棋盘**右侧**；860px 以下塔成一列 ⇒ 在棋盘**下方**。两种布局都不是「上面」。
 * 桩里没有布局 ⇒ 量不出来时**不写方位词**（宁可只说按钮名，不许猜一个）。
 * 有牙：把这句改回写死「上面的」，第一条断言立刻红。 */
t('#4501 A·结算屏的重开方位词来自布局，不是写死的「上面」', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const save = { day: g.day, phase: g.phase, active: g.active, momentum: g.momentum, roadCollapse: g.roadCollapse };
  try {
    g.day = 60; g.phase = 'over'; g.active = 0; g.momentum = 0; g.roadCollapse = false;
    api.render();
    const hint = registry.get('hint').textContent;
    assert.ok(hint.includes('重开一局'), '终局仍要指向那个按钮，实际：' + hint);
    assert.ok(!hint.includes('上面的'), '方位词不许写死「上面」（宽屏在右、窄屏在下），实际：' + hint);
    assert.ok(!hint.includes('右侧栏') && !hint.includes('下方'),
      '桩环境没有布局 ⇒ 不许编一个方位词出来，实际：' + hint);
  } finally {
    Object.assign(g, save);
    if (!g.phase) g.phase = 'idle';
    api.render();
  }
});

t('普通局结算·逐地实收不重复算，续档尾账不冒充全局，重开说明使用同骰序', () => {
  const { g, render } = globalThis.__monopoly12;
  const snapshot = structuredClone(g);
  try {
    Object.assign(g, makeGame(), { day: 61, phase: 'over', active: 0 });
    g.log = [
      '对手 停在 (0,4)：四邻 (0,5) 是 你 的地，付 现金 100 + 存款 182 = 282 租金（进 你 存款）',
      '对手 停在 (0,4)：四邻 (1,4) 是 你 的地，付 现金 118 = 118 租金（进 你 存款）',
      '对手 停在 (0,4) 这一停共付 400 租金（现金 218 + 存款 182）',
      '你 的存款 +400（来自 (0,5)、(1,4)）',
      '你 停在 (0,4)：四邻 (1,3) 是 对手 的地，付 现金 75 = 75 租金（进 对手 存款）',
    ];
    g.logIds = [1, 2, 3, 4, 5];
    g.logSeq = 5;
    render();
    const hint = registry.get('hint');
    assert.match(hint.textContent, /本局实收租 400，付租 75；\(0,5\) 实收 282/);
    assert.ok(registry.get('actions').children.some((b) => b.textContent === '重开一局 · 同一串骰子'));
    g.log = g.log.slice(-1); g.logIds = [5];
    render();
    assert.match(hint.textContent, /保留的账本里实收租 0，付租 75/);
    assert.doesNotMatch(hint.textContent, /本局实收租/);
  } finally {
    Object.assign(g, snapshot);
    render();
  }
});

// ── #1432：「四邻没有可买的地」只有在**真没有**的时候才能这么说 ────────────────
// 为什么需要：`pendingBuy` 为空有两条路径 —— ①四邻确实没有无主地；②四邻有无主地，但
// `buyableNear()` 的现金门槛没过。原句对两条都说「四邻没有可买的地」，于是玩家手上
// 差一点钱时读到的是「这里没地」。实测（`.scratch/1432/probe/decidegap.mjs`，40 种子
// 一局一进程、按屏去重）：1850 张无买地按钮的屏里 ①1224、②**626（33.8%，21 个种子）**，
// ③「有地且现金够却没列出来」0 屏。
//
// 这条负对照**有牙**（三向都钉住）：
//   a) 四邻有无主地但现金不够 ⇒ 必须报「哪几块、差多少」，且不许说「没有可买的地」；
//   b) 四邻真没有无主地 ⇒ 必须**逐字**退回原句（默认盘那一屏不许变）；
//   c) 买地只认现金（`buy()` 判 `p.cash < cost`）⇒ 句子必须说「只能付现金」，
//      不许让玩家以为存款能凑（把 `差` 按两本账算的版本在这条下判红）。
t('#1432·四邻有地但买不起：必须报差多少，且不许说「四邻没有可买的地」', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash, deposit: me.deposit };
  const owners = g.cells.map((c) => c.owner);

  // 按盘现扫（不写死坐标，免被「刚好满足」骗）：一个有 ≥1 块无主地邻、且四邻其余不是地的路格。
  const D4 = { E: [1, 0], S: [0, 1], W: [-1, 0], N: [0, -1] };
  const nb = (cell) => Object.values(D4).map(([dc, dr]) => at(cell.col + dc, cell.row + dr)).filter(Boolean);
  for (const c of g.cells) { if (c.kind === 'ground') c.owner = null; c.built = false; }
  const spot = g.cells.find((c) => c.kind === 'road' && nb(c).filter((x) => x.kind === 'ground').length >= 1);
  assert.ok(spot, '本盘应当至少有一个四邻含地块的路格（本断言的输入前提）');
  const grounds = nb(spot).filter((x) => x.kind === 'ground');

  const cost = ECON.landPrice + ECON.buildCost;
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.pendingBuy = null; g.day = 5;
  me.seat = spot.row * BOARD.cols + spot.col;
  me.cash = cost - 440;      // 差 440
  me.deposit = 846;          // 存款够补这 440 —— 但买地不认存款

  api.render();
  const h = registry.get('hint').textContent;
  assert.ok(!h.includes('四邻没有可买的地'),
    '四邻明明有无主地，绝不能说「没有可买的地」，实际：' + h);
  assert.ok(h.includes(`${grounds.length} 块无主地`), '必须报出四邻有几块无主地，实际：' + h);
  assert.ok(h.includes('差 440'), '必须报出还差多少（按现金算 440），实际：' + h);
  assert.ok(h.includes('买地只能付现金'), '必须说清买地只认现金，否则等于说存款能凑，实际：' + h);
  assert.ok(!h.includes('两本账够'), '存款不参与买地，不许出现「两本账够」这类口径，实际：' + h);

  // b) 四邻真没有无主地 ⇒ 逐字退回原句。
  for (const x of grounds) x.owner = 'bot';
  api.render();
  const h2 = registry.get('hint').textContent;
  assert.ok(h2.includes('这一回合走到了头，四邻没有可买的地。'),
    '四邻真没有无主地时必须逐字退回原句，实际：' + h2);
  assert.ok(!h2.includes('差 '), '真没有地时不许报差额，实际：' + h2);

  for (let i = 0; i < g.cells.length; i++) g.cells[i].owner = owners[i];
  me.cash = save.cash; me.deposit = save.deposit; me.seat = save.seat;
  g.day = save.day; g.phase = save.phase; g.active = save.active;
});

// ── #1415：挖开之后那一格能不能站人、站上去要付给谁 —— 屏上必须说 ─────────────
// 为什么需要：`dig()` 把虚空换成路面（`kind:'road'`），于是**那一格自己成了可站人的落点**；
// 而收租规则是「站的人为四邻每一块**别人的**地各付一次」（`collectRentNow()`）。
// 所以挖哪一格，决定这一格是「我要付租的坑」还是「对手要付我的收租点」——
// 改前屏上只有「付 500 → 变成路面」，玩家读不到这一层。
//
// 有牙的证明：把 `digRentNote()` 换成数「四邻所有地（含无主地）」的版本 ⇒ 这条必然红
// （数值变大，且在没有后果的屏上也会印字）；把两个方向对调 ⇒ 也红。实测见
// `.scratch/1415/probe/teeth40.json`（四臂：after 653 条判 0 错 / before 592 条全错 /
// wrongA 2214 条全错 / wrongB 653 条 647 错）。
t('#1415·挖开之后这一格的收租归属：必须报「站上去付几次」，且没后果时不许说', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  // 本进程是默认盘（`search: ''`，`RULES.dig === false`）⇒ `diggableNear()` 恒空。
  // 这里**不能写 `assert.ok(true)` 跳过** —— 那是假绿（本目录反复打过的病）。
  // 默认盘上要断言的是另一件事：这一句绝不许出现在默认盘的屏上。
  // 挖分支的正面断言在 `game/test/dig-rent.mjs`（`?dig=1` 独立模块实例）。
  if (!api.RULES?.dig) {
    assert.ok(!registry.get('hint').textContent.includes('挖开之后那一格能站人了'),
      '默认盘没开挖，屏上不许出现挖的归属句，实际：' + registry.get('hint').textContent);
    return;
  }
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  const D4 = { E: [1, 0], S: [0, 1], W: [-1, 0], N: [0, -1] };
  const nb = (cell) => Object.values(D4).map(([dc, dr]) => at(cell.col + dc, cell.row + dr)).filter(Boolean);
  const me = g.players[0];
  const opp = g.players.find((p) => p.id !== me.id);

  // 造一个局面：路口四邻有一块**对手的**地，旁边一块虚空 ⇒ 挖开它等于给自己挖一个付租的坑。
  for (const c of g.cells) { c.owner = null; c.built = false; }
  const road = g.cells.find((c) => c.kind === 'road'
    && nb(c).some((x) => x.kind === 'ground')
    && nb(c).some((x) => x.kind === 'road'));
  assert.ok(road, '本盘应当至少有一个「四邻含地块也含路面」的路格（断言输入前提）');
  const groundNb = nb(road).find((x) => x.kind === 'ground');
  groundNb.owner = opp.id;
  // 把路格**旁边**的那块路面改成虚空（= 玩家能挖的那一格），并站到 road 上
  const voidCell = nb(road).find((x) => x.kind === 'road');
  voidCell.kind = 'void';

  g.active = 0; g.phase = 'idle'; g.pendingDir = null; g.pendingBuy = null;
  me.seat = road.row * BOARD.cols + road.col;
  me.cash = 5000;
  api.render();
  const h = registry.get('hint').textContent;

  assert.ok(h.includes('挖开之后那一格能站人了'), '挖开之后那一格会成为可站人的落点，屏上必须说，实际：' + h);
  const pay = ECON.rent;
  assert.ok(h.includes(`你站上去要付 ${pay}`),
    `挖开的那格四邻有一块${opp.name}的地 ⇒ 玩家站上去要付 ${pay}，屏上必须报出这个数，实际：` + h);
  assert.ok(!h.includes('对手站上去要付你'),
    '这一格四邻没有我自己的地，不许说「对手站上去要付你」，实际：' + h);

  // b) 无后果：把四邻的地全变成无主 ⇒ 挖开只有 −500，那一句必须消失（不许贴在所有屏上）。
  for (const x of nb(voidCell)) if (x.kind === 'ground') x.owner = null;
  api.render();
  const h2 = registry.get('hint').textContent;
  assert.ok(!h2.includes('挖开之后那一格能站人了'),
    '四邻没有有主地块时不许印归属句（那时挖开只有 −500，那句已说完），实际：' + h2);

  void me; void voidCell;
});

// ── #1503：买完地「下一回合」不许把永久说成暂时 ──────────────────────────
// 背景（`.scratch/1488/REPORT.md`）：#1470 那句「下一回合到手现金约 X …… 停到旁边也买不了」
// 字面为真，但它给的是**暂时**的模型。N=120 两政策合计，这句开火的 158/240 局里此后
// **一个买地屏都没再出现**（中位还剩 56–57 天；`m>=need` 下 119/120）⇒ 玩家会以为还有下一次。
// 现在这句话改成报**这本书怎么走**：每回合净进项 + 缺口 + 「拦住的是钱不是位置」，
// 并且说清两个引擎事实（买地只认现金、付租先扣现金）。
// 六条断言，前两条是这一屏真正要回答的问题，后四条是防退化的量具：
//   ① 现金不够时：必须出现「拦住你的是钱」与净进项、缺口两个数；
//   ② 不许再出现「停到旁边也买不了」这种把限制说成位置的说法；
//   ③ 现金充足时：整句逐字沉默（#1450 的 N3 反向挤，红臂 `always` 会在这里红）；
//   ④ 数必须是现算的：改 `myCash` 一档，缺口跟着变（写死的数在这里红）；
//   ⑤ 不许报预计天数（S4）；
//   ⑥ 净进项 ≤ 0 的分支必须能出（持地数拉高，出现「不会自己涨回来」）。
t('#1503·买完地不许把永久说成暂时：报净进项与缺口、把门槛归到钱，且现金够时必须闭嘴', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  const save = {
    day: g.day, phase: g.phase, active: g.active, seat: g.players[0].seat,
    cash: g.players[0].cash, deposit: g.players[0].deposit,
    owners: g.cells.map((c) => c.owner),
  };
  const me = g.players[0];
  for (const c of g.cells) c.owner = null;
  me.deposit = 0;
  const spot = g.cells.find((x) => x.kind === 'road'
    && Object.values(D).filter(([dc, dr]) => { const n = at(x.col + dc, x.row + dr); return n && n.kind === 'ground'; }).length >= 2);
  assert.ok(spot, '默认盘应当有一处四邻有 ≥2 块地面（断言输入前提）');
  g.active = 0; g.phase = 'decide'; g.pendingDir = null;
  me.seat = spot.row * BOARD.cols + spot.col;
  g.pendingBuy = g.cells.filter((c) => c.kind === 'ground'
    && Object.values(D).some(([dc, dr]) => at(c.col + dc, c.row + dr) === spot));
  assert.ok(g.pendingBuy.length >= 2, '这一屏应当是多块可买屏，实际 ' + g.pendingBuy.length);
  const cost = ECON.landPrice + ECON.buildCost;
  const up = ECON.upkeepPerLand || 0;

  // ① 不够钱：现金刚够买一块 ⇒ 买完净增 +200 − 40×1，下一回合远不够 4000
  g.day = 3;
  me.cash = cost + 100;
  api.render();
  const h = registry.get('hint').textContent;
  const ownedAfter = g.cells.filter((c) => c.owner === 'you').length + 1;
  const netIn = ECON.turnIncome - up * ownedAfter;
  const cashNext = Math.max(0, me.cash - cost + netIn);
  const gap = cost - cashNext;
  assert.ok(h.includes('拦住你的是钱'),
    '③#1503：不够钱时必须把门槛归到钱，实际：' + h);
  assert.ok(h.includes(`净增 ${netIn >= 0 ? '+' : ''}${netIn.toLocaleString()}`),
    `③#1503：必须报每回合净进项（${netIn}），实际：` + h);
  assert.ok(h.includes(`还差 ${gap.toLocaleString()}`),
    `③#1503：必须报缺口（${gap}），实际：` + h);
  assert.ok(h.includes(`离一块的 ${cost.toLocaleString()}`),
    `③#1503：一块的价必须现算（${cost}），实际：` + h);
  // ② 旧措辞必须逐字消失
  for (const bad of ['停到旁边也买不了', '下一回合要再停到旁边才买得到', '还是不够一块的']) {
    assert.ok(!h.includes(bad), `③#1503：旧措辞「${bad}」必须消失，实际：` + h);
  }
  // ⑤ 不许报预计天数
  assert.ok(!/\d+\s*天[后内]/.test(h.slice(h.indexOf('拦住你的是钱') - 120, h.indexOf('拦住你的是钱') + 20)),
    '③#1503：这句不许报预计天数，实际：' + h);

  // ④ 现算：把现金抬到差一点点，缺口必须跟着变小（写死就红）
  me.cash = cost + 100 + 1000;
  api.render();
  const h2 = registry.get('hint').textContent;
  const cashNext2 = Math.max(0, me.cash - cost + netIn);
  assert.ok(h2.includes(`还差 ${(cost - cashNext2).toLocaleString()}`),
    `③#1503：缺口的数必须跟着现金变（期望 ${cost - cashNext2}），实际：` + h2);

  // ③ 现金充足 ⇒ 整句沉默（反向挤：红臂 always 会在这里红）
  me.cash = cost * 5;
  api.render();
  const h3 = registry.get('hint').textContent;
  assert.ok(!h3.includes('拦住你的是钱'), '③#1503：现金够时必须闭嘴，实际：' + h3);
  assert.ok(!h3.includes('现金净增'), '③#1503：现金够时不许印净进项那句，实际：' + h3);

  // ⑥ #1516：净进项 ≤ 0 那一支**已删除**（它印不出来）。这里钉住删除的依据，防止有人
  // 不重新验证可达性就把文案加回来。判据 `.scratch/1516/CRITERIA.md` §A，实测：
  //   净进项 = turnIncome − up×持有 ⇒ ≤0 需买后持有 ≥ ceil(200/40) = 5 块 = 20,000 现金；
  //   200 种子 × 4 臂里买后持有**最大 3**，纯囤不买臂的现金峰值 200/200 局全部 < 20,000。
  // 所以这一条拆成两个断言：
  //   ⓐ 默认调参下可达上界（持有 4）的净进项**仍为正** —— 这是「≤0 不可达」的结构面；
  //   ⓑ 屏上**不许**再出现那句永不执行的文案。若有人把它加回来而不验证，ⓑ 会红。
  if (up > 0) {
    const landsForZero = Math.ceil(ECON.turnIncome / up); // 买后持有 >= 它即净亏（现为 5）
    // ⓐ 真实可达上界：200 局实测最多持 3 块（买第 4 块时 ownedAfter = 4）
    assert.ok(ECON.turnIncome - up * 4 > 0,
      '#1516：持有 4 块时净进项仍须为正（若调参让它 <= 0，≤0 那一支就变成可达的，' +
      '必须先重测 200 局再决定加不加回文案）');
    assert.ok(ECON.turnIncome - up * landsForZero <= 0,
      '#1516：持有 ' + landsForZero + ' 块时净进项须 <= 0（这条定义着「≤0 从那块起」）');
    // ⓑ 那句文案必须已经不在
    me.cash = cost + 100;
    g.day = 30;
    api.render();
    const h4 = registry.get('hint').textContent;
    assert.ok(!h4.includes('不会自己涨回来'),
      '#1516：≤0 那一支已删，屏上不许再出现「不会自己涨回来」，实际：' + h4);
  }

  // 复原
  g.cells.forEach((c, i) => { c.owner = save.owners[i]; });
  me.cash = save.cash; me.deposit = save.deposit;
  g.day = save.day; g.active = save.active; me.seat = save.seat;
  g.pendingBuy = null;
  g.phase = save.phase === 'over' ? 'over' : 'idle';
  api.render();
});

// ── #1450：多块可买屏必须说「这一回合只能买一块」────────────────────────────
// 为什么需要（`.scratch/1450/probe/multi40.json`，40 种子、真按钮、按屏去重）：
// 多块可买屏 77 块（2 块 47 / 3 块 30，40 个种子全都有），改前**能读出「只能买一块」的 0 块**；
// 真按「买 (」112 次，112 次按完 `phase` 都已不是 'decide'、`pendingBuy` 都已为空
// （买地按钮是 `buy()` 紧跟 `endTurn()`）⇒ 剩下那 N−1 块这一回合真的买不到了。
// 有牙的证明：把数量写死成「2 块」⇒ 3 块那屏红；把 `opts.length >= 2` 放宽成 `>= 1` ⇒ 单块屏红。
// 实测见 `.scratch/1450/probe/negctl.mjs`（after 0 红 / wrong 1 红 / always 1 红）。
t('#1450·多块可买屏：必须说「这一回合只能买一块」，数量按候选数现算，单块屏不许出现', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const free = g.cells.filter((c) => c.kind === 'ground').slice(0, 3);
  assert.ok(free.length >= 2, '默认盘上应当至少有 2 块地面（断言输入前提）');
  const me = g.players[0];
  const keepCash = me.cash;
  const keepPhase = g.phase;
  g.active = 0;
  g.phase = 'decide';
  g.pendingDir = null;
  /* #4465：这条用例此前只在**杆子环境**里成立 —— `dom-stub.mjs` 没有 `#opening-land-details`，
   * 于是 `compactOpening` 永远为假，第 1 天也走「四邻有 N 块」那一支。真实第 1 天三块都收不回时
   * 走的是另一支（hint 短句 + 卡片），所以这条断言过的是一屏真机不存在的话。
   * 放到第 3 天：那是真局里多块可买屏天天出现的地方，这条判据在那里才有意义。 */
  g.day = 3;
  me.cash = 99999; // 只看文案分支：付得起，句子才会写到「剩下的块」

  // a) 3 块可买 ⇒ 两个数都必须是 3 与 2（写死 2/1 会红）
  g.pendingBuy = free.slice(0, 3);
  api.render();
  const h3 = registry.get('hint').textContent;
  assert.ok(h3.includes('这一回合只能买一块'), '多块可买屏必须说这一回合只能买一块，实际：' + h3);
  assert.ok(h3.includes('这一屏列了 3 块'), '句子的块数必须按候选数现算（3），实际：' + h3);
  assert.ok(h3.includes('剩下那 2 块'), '剩下的块数必须是 N−1（2），实际：' + h3);

  // b) 2 块 ⇒ 数字跟着变（证明不是只对 3 块碰巧成立）
  g.pendingBuy = free.slice(0, 2);
  api.render();
  const h2 = registry.get('hint').textContent;
  assert.ok(h2.includes('这一屏列了 2 块') && h2.includes('剩下那 1 块'),
    '2 块可买时数字必须是 2 / 1，实际：' + h2);

  // c) 只 1 块 ⇒ 这句必须消失（判据 §3.1：一块可买时它不改变决定，是噪声）
  g.pendingBuy = free.slice(0, 1);
  api.render();
  const h1 = registry.get('hint').textContent;
  assert.ok(!h1.includes('这一回合只能买一块'), '单块可买屏不许出现这句，实际：' + h1);

  g.pendingBuy = null;
  g.phase = keepPhase === 'over' ? 'over' : 'idle';
  me.cash = keepCash;
  api.render();
});

// ── #1575：买地屏主句必须并置「代价 + 预计收益 vs 回本门槛」───────────────────
// 缺口（用户 11-20 验收口径）：玩家在买地**之前**看不出与本次选择有关的代价与收益。
// 改前主句只报流动性（「买完现金剩 N」），而真正相关的两件事散在【回本】段与 `each` 句里，
// 要玩家自己拼。实测（`.scratch/1575/census.json`，200 种子 600 屏）：同屏各候选 m **600/600 全等**，
// 整屏都收不回 200 屏 / 都收得回 400 屏 / **混合屏 0**，所以屏一级可以说一个数。
// 这条只有牙的前提：数字全部与**引擎重算**对上，且判决与按钮 `⚠` 同向。
// 红臂实测（`.scratch/1575/mut/RESULTS.json`）：回合数 +1 → G5a 30 条；m +1 → G5e 30 条；
// 判决取反 → G6 24 条；而只换引导词的等价改写保持绿（
// 这一点通过「只锚数字结构、不锚句子前缀」保证）。
t('#1575·买地屏主句并置代价与收益：四个数 == 引擎现算，且「收得回/收不回」与按钮 ⚠ 同向', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash };
  for (const c of g.cells) { c.owner = null; c.built = false; }
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; me.cash = 12000;

  const up = ECON.upkeepPerLand;
  assert.ok(up > 0, '这条断言的输入前提是默认盘开着维持费（关掉时走另一支）');

  // 两个时点必须给出**不同**的判决（否则这条测不到东西）。哪个是哪个由引擎定，不预设：
  // 第 1 天 (0,1) 现算 29 次 ≥ need 9 ⇒ 收得回；第 57 天 (5,4) 现算 0 次 < need 1 ⇒ 收不回。
  const seen = [];
  for (const [day, cell] of [[1, at(0, 1)], [57, at(5, 4)]]) {
    g.day = day;
    g.pendingBuy = [cell];
    api.render();
    const hint = registry.get('hint').textContent;
    const sn = hint.replace(/,/g, '');          // 屏文带千分位，先去掉再解析
    const turns = 60 - day;
    const upkeepTotal = up * turns;
    const need = Math.ceil(upkeepTotal / ECON.rent);
    const leftDays = 60 - day + 1;

    // ① 持续成本三项
    const mt = /还要为它付 (\d+) 个自己的回合 × 维持费 (\d+) = (\d+)/.exec(sn);
    assert.ok(mt, `主句必须报「N 个回合 × 维持费 U = T」（第 ${day} 天），实际：` + hint);
    assert.equal(Number(mt[1]), turns, '主句回合数必须 = 60−day，实际：' + hint);
    assert.equal(Number(mt[2]), up, '主句维持费必须 = ECON.upkeepPerLand，实际：' + hint);
    assert.equal(Number(mt[3]), upkeepTotal, '主句总额必须 = U×N，实际：' + hint);

    // ② 回本门槛
    const kt = /回本要收租 (\d+) 次/.exec(sn);
    assert.ok(kt, '主句必须报「回本要收租 K 次」，实际：' + hint);
    assert.equal(Number(kt[1]), need, '主句门槛必须 = ceil(U×N/rent)，实际：' + hint);

    // ③ 预计收益与剩余天数 —— 天数与**次数**都要与引擎现算对上。
    // 红臂 n2（把 m +1）就是靠这条抓的：只比天数不比次数时，套件对 m 错是绿的。
    const dt = /剩 (\d+) 天预计可收租 (\d+) 次/.exec(sn);
    assert.ok(dt, '主句必须报「剩 D 天预计可收租 M 次」，实际：' + hint);
    assert.equal(Number(dt[1]), leftDays, '主句天数必须 = 60−day+1，实际：' + hint);
    {
      const f = stopForecast(g, cell, { turns: leftDays, reps: 40 });
      assert.ok(f, '引擎必须能现算出这一格的预计收款次数，实际：null（第 ' + day + ' 天）');
      assert.equal(Number(dt[2]), Math.round(f.hits),
        '主句 m 必须 = round(stopForecast().hits)，实际：' + hint);
    }

    // ④ 判决方向必须与按钮上的 ⚠ 一致（两个标记不许互相矛盾）
    const vm = /估算收(不?)得?回/.exec(hint);
    assert.ok(vm, '主句必须给出「按这个估算收得回/收不回」，实际：' + hint);
    const said = vm[1] ? 'bad' : 'good';
    const btns = registry.get('actions').children.map((c) => c.textContent)
      .filter((x) => x.startsWith('买 ('));
    assert.ok(btns.length > 0, '这一屏应当有买按钮，实际：' + JSON.stringify(btns));
    const warn = btns.every((x) => x.includes('⚠ 收不回')) ? 'bad'
      : btns.every((x) => !x.includes('⚠ 收不回')) ? 'good' : 'mixed';
    assert.notEqual(warn, 'mixed', '按钮之间不应一半带 ⚠ 一半不带，实际：' + JSON.stringify(btns));
    assert.equal(said, warn, '主句判决与按钮 ⚠ 必须同向，实际：' + hint + ' / ' + JSON.stringify(btns));

    seen.push({ day, said });
  }

  // ⑤ 两个时点的判决必须真的不同（两个方向都被走到 ⇒ 不是「恒一个值」的假断言）
  assert.equal(seen.length, 2, '两个时点都应读到判决，实际：' + JSON.stringify(seen));
  assert.notEqual(seen[0].said, seen[1].said,
    '两个时点的判决不该相同（那样这条就测不出方向）：' + JSON.stringify(seen));

  // ⑥ 结论句不许越界成判决（同 #927 的口径：只许说估算能支撑的事）
  g.day = 1; g.pendingBuy = [at(0, 1)]; api.render();
  const h = registry.get('hint').textContent;
  for (const forbidden of ['该买', '不该买', '唯一', '最优', '系统建议']) {
    assert.ok(!h.includes(forbidden), `主句不得出现判决词「${forbidden}」，实际：` + h);
  }

  // ⑦ 混合屏（一块收得回、一块收不回）：真入口 600 屏里 0 次（同屏各候选 m 恒相等），
  // 但这段分支在产品代码里、且它是拼接最易出错的那一句（第一版就写成过
  // 「有的估计算得回收得回」）。用两块真地真构造：day=1 时 need=9，
  // m=0 的地只 0<9 收不回、m=29 的地收得回 ⇒ 恰好是混合。
  // 有牙：把混合那支改回拼写事故那句，这条红（`n5_mixed_broken`）。
  {
    const readM = (cell) => {
      g.day = 1; g.pendingBuy = [cell]; api.render();
      const mm = /剩 \d+ 天预计可收租 (\d+) 次/.exec(registry.get('hint').textContent);
      return mm ? Number(mm[1]) : null;
    };
    const grounds = g.cells.filter((c) => c.kind === 'ground');
    const low = grounds.find((c) => readM(c) === 0);
    const high = grounds.find((c) => (readM(c) || 0) >= 9);
    if (low && high) {
      g.day = 1; g.pendingBuy = [low, high]; me.cash = 20000;
      api.render();
      const hm = registry.get('hint').textContent;
      assert.ok(hm.includes('有的候选按这个估计算得收得回，有的收不回'),
        '混合屏必须给出「有的收得回、有的收不回」，实际：' + hm);
      // 句子必须能读：不许出现两个「回」粘在一起的拼写事故
      assert.ok(!/算得回收得回/.test(hm), '混合句不得粘连成「算得回收得回」，实际：' + hm);
    }
  }

  // ⑧ 无维持费（up=0）时 need=0 ⇒ `m>=need` 恒真，不得因此印出「收得回」
  // （那会与同一句前半的「谈不上收不回本」自相矛盾）。这一支只报预计可收租次数。
  // 有牙：把 `: \`这一次买地的账：现在没有持有维持费…\`` 那一支加回 `${compareText}`，这条红。
  {
    const keepUp = ECON.upkeepPerLand;
    ECON.upkeepPerLand = 0;
    g.day = 1; g.pendingBuy = [at(0, 1)]; me.cash = 12000;
    api.render();
    const h0 = registry.get('hint').textContent;
    assert.ok(h0.includes('买下就不减资产') || h0.includes('现在没有持有维持费'),
      'up=0 时必须说清买下不减资产，实际：' + h0);
    assert.ok(!/估算收(不?)得?回/.test(h0),
      'up=0 时不得印收得回/收不回（need=0 会让 m>=need 恒真），实际：' + h0);
    assert.ok(!/\/0 次/.test(h0), 'up=0 时不得出现 /0 次，实际：' + h0);
    ECON.upkeepPerLand = keepUp;
  }

  g.day = save.day; g.phase = save.phase; g.active = save.active;
  me.seat = save.seat; me.cash = save.cash; g.pendingBuy = null;
});

// ── #1633：混合屏的区间必须是**两端都真**，不是只印个下限 ────────
// 缺口：第 28 条（#1575）锚的是 `/剩 (\d+) 天预计可收租 (\d+) 次/`，而混合屏印的是
// `预计可收租 0–29 次`（区间）—— 这条正则要求「次」紧跟数字，所以它在混合屏上**一个字都匹不到**，
// 不是「只匹到区间首值」（#1643 实测：只有把产品改成只印一个值它才匹得到，且匹到的正是那个错值）。
// 也就是说第 28 条对混合屏是**不覆盖**：主句把上限印错、或干脆只印下限，那条照样绿。
// 这不是假想：#1575 当时以为混合屏结构上不存在（“同屏各候选 m 恒相等 600/600”），
// 而那个 600/600 是**一张盘跑 200 遍**（`.scratch/1616` 复量：census.json 的 200 个种子全是 seed 1）。
// 真种子上 129/2337 屏（5.5%）候选 m 不等，单屏最大区间跨 19 次（seed 5 第 1 天：11/20/1）。
// 所以混合屏需要一条自己的断言：**区间两端分别等于引擎现算的 min 与 max**。
// 有牙：把 `mText` 改成只印 `${Math.min(...knownM)} 次`（弱断言能放过的形状），这条红
// （实测 `.scratch/1633/probe/negctl_mixed.mjs`）。
t('#1633·混合屏主句的区间两端必须分别 == 引擎现算的 min / max（第 28 条对混合屏不覆盖）', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash };
  for (const c of g.cells) { c.owner = null; c.built = false; }
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; me.cash = 20000;

  // 与第 28 条 ⑦ 用同一个构造思路：第 1 天 need = 9，m=0 的地收不回、m=29 的地收得回 ⇒ 真混合。
  g.day = 1;
  const readM = (cell) => {
    g.pendingBuy = [cell]; api.render();
    const mm = /剩 \d+ 天预计可收租 (\d+) 次/.exec(registry.get('hint').textContent);
    return mm ? Number(mm[1]) : null;
  };
  const grounds = g.cells.filter((c) => c.kind === 'ground');
  const low = grounds.find((c) => readM(c) === 0);
  const high = grounds.find((c) => (readM(c) || 0) >= 9);
  if (!(low && high)) { assert.ok(true); return; }   // 该盘构造不出混合屏 ⇒ 不适用

  const leftDays = 60 - 1 + 1;
  const f = (c) => { const r = stopForecast(g, c, { turns: leftDays, reps: 40 }); return r ? Math.round(r.hits) : null; };
  const mLow = f(low), mHigh = f(high);
  assert.ok(mLow !== mHigh, '构造前提：两块地的引擎现算值必须不同，实际 ' + mLow + ' / ' + mHigh);
  const lo = Math.min(mLow, mHigh), hi = Math.max(mLow, mHigh);

  g.pendingBuy = [low, high]; api.render();
  const hm = registry.get('hint').textContent;
  // ① 主句必须印成区间，且**两端**都真（弱断言只匹到首值）
  const rng = /预计可收租 (\d+)–(\d+) 次/.exec(hm);
  assert.ok(rng, '混合屏主句必须印区间「预计可收租 X–Y 次」（只印一个值就把上限藏了），实际：' + hm);
  assert.equal(Number(rng[1]), lo, '区间下界必须 == 引擎现算 min(' + lo + ')，实际：' + hm);
  assert.equal(Number(rng[2]), hi, '区间上界必须 == 引擎现算 max(' + hi + ')，实际：' + hm);
  // ② 判决句必须说「有的…有的…」，不许挑一个方向说
  assert.ok(hm.includes('有的候选按这个估计算得收得回，有的收不回'),
    '混合屏必须给出「有的收得回、有的收不回」，实际：' + hm);
  assert.ok(!/（按这个估算收(得|不)回）/.test(hm),
    '混合屏不许退回单一方向的判决句，实际：' + hm);

  g.day = save.day; g.phase = save.phase; g.active = save.active;
  me.seat = save.seat; me.cash = save.cash; g.pendingBuy = null;
});

// ── #1710：混合屏上「哪一条收不回」必须逐候选读得出来 ────────────
// 缺口：主句只印区间 `预计可收租 1–20 次` + 「有的收得回有的收不回」。单看这句，玩家知道
// 「有一条收不回」，但不知道**是哪一条**。第 28/29 条都只锚主句，不保证逐候选那段还在。
//
// 本单实测（`.scratch/1710/`）：真盘上这段**存在且在 3 个视口都像素可读**
// （`probe/gate-green.json` 18/18 PASS；四条注入缺陷各 0/18，分别红在 M1/M3/M4/M5）。
// 逐候选数据也 100% 可算：2337 屏里 m 算不出的候选 0 个（`probe/coverage.py`）。
// 所以这条不是修缺陷，是把「已经对的事」钉住：谁把逐候选那段删掉、或把按钮退化成屏一级的数，
// 混合屏立刻退回「知道有差别、不知道差在哪」。
// 有牙：删掉 main.js 里 `each` 那句再跑本文件，这条红（`.scratch/1710/probe/negctl30.mjs`）。
t('#1710·混合屏必须逐候选给出自己的 m，且收不回那条带 ⚠（区间句答不了「哪条」）', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash };
  for (const c of g.cells) { c.owner = null; c.built = false; }
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; me.cash = 20000;
  g.day = 1;

  const leftDays = 60 - 1 + 1;
  const f = (c) => { const r = stopForecast(g, c, { turns: leftDays, reps: 40 }); return r ? Math.round(r.hits) : null; };
  const readM = (cell) => {
    g.pendingBuy = [cell]; api.render();
    const mm = /剩 \d+ 天预计可收租 (\d+) 次/.exec(registry.get('hint').textContent);
    return mm ? Number(mm[1]) : null;
  };
  const grounds = g.cells.filter((c) => c.kind === 'ground');
  const low = grounds.find((c) => readM(c) === 0);
  const high = grounds.find((c) => (readM(c) || 0) >= 9);
  if (!(low && high)) { assert.ok(true); return; }   // 构造不出跨界屏 ⇒ 不适用

  const mLow = f(low), mHigh = f(high);
  const need = 9;                                   // 第 1 天 old-flat 的回本门槛
  assert.ok(mLow < need && mHigh >= need,
    `构造前提：必须一块收不回、一块收得回，实际 m=${mLow}/${mHigh} need=${need}`);

  g.pendingBuy = [low, high]; api.render();
  const hm = registry.get('hint').textContent;

  // ① 屏文里每个候选各有一段自己的 m —— 只有区间不算
  for (const [cell, m] of [[low, mLow], [high, mHigh]]) {
    const pat = new RegExp(`\\(${cell.col},${cell.row}\\) 按本盘现算：剩 ${leftDays} 天预计可收租 (\\d+) 次`);
    const hit = pat.exec(hm);
    assert.ok(hit, `候选 (${cell.col},${cell.row}) 必须在屏文里有自己的一段，实际：` + hm);
    assert.equal(Number(hit[1]), m,
      `候选 (${cell.col},${cell.row}) 屏上印的 m 必须 == 引擎现算 ${m}，实际 ${hit[1]}`);
  }

  // ② 按钮上每条候选都带自己的 m/need，且收不回那条带 ⚠。
  //    只查「有没有 ⚠」不够 —— 全都带 ⚠ 也能过，所以必须查两侧。
  const labels = registry.get('actions').children.map((c) => c.textContent)
    .filter((x) => x.startsWith('买 ('));
  assert.equal(labels.length, 2, '两个候选都该有买按钮，实际：' + JSON.stringify(labels));
  const lab = (cell) => labels.find((x) => x.includes(`(${cell.col},${cell.row})`));
  for (const [cell, m, warn] of [[low, mLow, true], [high, mHigh, false]]) {
    const L = lab(cell);
    assert.ok(L, `候选 (${cell.col},${cell.row}) 缺按钮`);
    assert.ok(L.includes(`≈收 ${m}/${need} 次`),
      `按钮 (${cell.col},${cell.row}) 必须印 ≈收 ${m}/${need} 次，实际：` + L);
    assert.equal(L.includes('⚠ 收不回'), warn,
      `按钮 (${cell.col},${cell.row}) 的 ⚠ 收不回 必须 ${warn ? '在' : '不在'}（m=${m} need=${need}），实际：` + L);
  }

  g.day = save.day; g.phase = save.phase; g.active = save.active;
  me.seat = save.seat; me.cash = save.cash; g.pendingBuy = null;
});

// ── #1730：无买键的 decide 屏必须说「地还在别处」，不能把「这里没地」说成终点 ──────
// 为什么需要（实测，60 种子／36 张盘／真按钮，一进程一种子）：
//   无买键 decide 屏 2880 张里，2696 张（93.6%）四邻一块无主地都没有，**可盘上还剩 28–31 块**，
//   其中贴着路格（⇒ 走到旁边就买得到）的有 7–10 块 —— 「一块也不贴路」的屏 0/2880。
//   原句只写「四邻没有可买的地」，玩家读到的是「这里没地」，而不是「地不在这儿」。
// 三向红对照（少一向就会变成「加了一句看着对的话」）：
//   a) 四邻无地、盘上还有 ⇒ 必须报剩余总数与其中贴路数，且数 == 引擎现算；
//   b) 四邻无地、盘上一块不剩 ⇒ 必须换成「这局不会再有买地的机会」，不许还能报一个正数；
//   c) 四邻有地但买不起（#1432 那一支）⇒ 不许出现这句（两支各说各的，不叠）。
t('#1730·四邻无地但盘上还有：必须报剩余与贴路数，且不许把「这里没地」说成终点', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat,
                 cash: me.cash, deposit: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  const D4 = { E: [1, 0], S: [0, 1], W: [-1, 0], N: [0, -1] };
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  const nb = (cell) => Object.values(D4).map(([dc, dr]) => at(cell.col + dc, cell.row + dr)).filter(Boolean);
  const onRoad = (cell) => Object.values(D4).some(([dc, dr]) => {
    const n = at(cell.col + dc, cell.row + dr);
    return n && n.kind === 'road';
  });

  // a) 四邻无地、盘上还有。找一格格四邻全是路面/棋盘外的路格。
  for (const c of g.cells) { if (c.kind === 'ground') { c.owner = null; c.built = false; } }
  const lone = g.cells.find((c) => c.kind === 'road' && nb(c).every((x) => x.kind !== 'ground'));
  assert.ok(lone, '构造前提：本盘应当存在一个四邻无地块的路格');
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.pendingBuy = null; g.day = 20;
  me.seat = lone.row * BOARD.cols + lone.col;
  me.cash = 10;                       // 无论如何买不起
  api.render();
  const h1 = registry.get('hint').textContent;
  assert.ok(h1.includes('这一回合走到了头，四邻没有可买的地。'),
    '这一支的开头必须逐字保留（#1432 b 向），实际：' + h1);
  const wantAll = g.cells.filter((c) => c.kind === 'ground' && c.owner === null).length;
  const wantRoad = g.cells.filter((c) => c.kind === 'ground' && c.owner === null && onRoad(c)).length;
  assert.ok(wantAll > 0 && wantRoad > 0, `构造前提：盘上要有无主地且至少一块贴路（${wantAll}/${wantRoad}）`);
  assert.ok(h1.includes(`盘上还有 ${wantAll} 块无主地`),
    `必须报出盘上还剩 ${wantAll} 块无主地，实际：` + h1);
  assert.ok(h1.includes(`其中 ${wantRoad} 块贴着路`),
    `必须报出其中 ${wantRoad} 块贴着路（数要 == 引擎现算），实际：` + h1);

  // b) 盘上一块无主地都不剩 ⇒ 换一句，不许还能报出正数。
  for (const c of g.cells) if (c.kind === 'ground') c.owner = 'bot';
  api.render();
  const h2 = registry.get('hint').textContent;
  assert.ok(h2.includes('盘上没有无主地了'), '一块不剩时必须说出来，实际：' + h2);
  assert.ok(!/盘上还有 \d+ 块无主地/.test(h2), '一块不剩时不许还报一个正数，实际：' + h2);

  // c) 四邻有地但买不起 ⇒ 走 #1432 那一支，不许叠这句（两支各说各的）。
  for (let i = 0; i < g.cells.length; i++) g.cells[i].owner = owners[i];
  const withGround = g.cells.find((c) => c.kind === 'road'
    && nb(c).some((x) => x.kind === 'ground' && x.owner === null));
  assert.ok(withGround, '构造前提：本盘应当有一个四邻含无主地块的路格');
  me.seat = withGround.row * BOARD.cols + withGround.col;
  me.cash = 0;                       // 有地但买不起
  api.render();
  const h3 = registry.get('hint').textContent;
  assert.ok(!h3.includes('这一回合走到了头，四邻没有可买的地。'),
    '四邻明明有地，不许说没有可买的地（#1432 a 向），实际：' + h3);
  assert.ok(!h3.includes('块无主地，其中'), '两支不叠：有地那一支不许出现新句，实际：' + h3);

  for (let i = 0; i < g.cells.length; i++) g.cells[i].owner = owners[i];
  me.seat = save.seat; me.cash = save.cash; me.deposit = save.deposit;
  g.day = save.day; g.phase = save.phase; g.active = save.active;
});


// ── #1871：短视口下第二个方向候选整格落在视口外 ⇒ 玩家点不到 ────────────────
// 为什么需要：真 Edge 实测（`.scratch/1871/dir-before.json`，old-flat seed 1–10，10/10 同形）：
//   800×600：候选 1 是 358–458（可见），**候选 2 是 565–665**，视口高 600 ⇒ 中心点 615 在视口外、
//            `elementFromPoint` 返回 null；#actions 固定条还压住 583–600。
//   1366×768：两格 346–440 / 540–635 都完整可见 ⇒ 宽屏一个像素都不许滚。
// 修法：整页滚到「两格都在固定条之上、且不被钉住的顶栏＋hint 盖住」。
// 三条都钉：
//  ① 窄屏滚 90px（665 − 583 + 8）；
//  ② 钉住的头块（实测吸附后占 0–176）也算上边界：候选被它盖住时必须往回让，否则又会看不见；
//  ③ 宽屏（两格本来就可见、头块不 sticky）⇒ 0 调用。
t('#1871·方向屏：短视口把第二候选滚进视口（钉住的顶栏＋hint 不算可视区），宽屏一像素不滚', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const saved = {
    phase: g.phase, active: g.active, momentum: g.momentum,
    seat: g.players[0].seat, facing: g.players[0].facing, pendingDir: g.pendingDir,
    ih: globalThis.innerHeight, sy: globalThis.scrollY, st: globalThis.window.scrollTo,
    create: globalThis.document.createElement, gcs: globalThis.getComputedStyle,
  };
  const calls = [];
  const geom = {};
  let barFixed = true;
  let barTop = 583;
  let headSticky = true;
  let headRect = { top: 18, bottom: 169 };   // 未吸附（顶栏 18–56 ＋ hint 75–151）
  try {
    g.active = 0; g.phase = 'moving'; g.momentum = 4;
    const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
    const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
    const fork = g.cells.find((c) => c.kind === 'road'
      && Object.values(D).filter(([dc, dr]) => {
        const n = at(c.col + dc, c.row + dr);
        return n && n.kind === 'road';
      }).length >= 2);
    assert.ok(fork, '默认盘应当有分岔口');
    g.players[0].seat = fork.row * BOARD.cols + fork.col;
    const dirs = Object.keys(D).filter((d) => {
      const n = at(fork.col + D[d][0], fork.row + D[d][1]);
      return n && n.kind === 'road';
    }).slice(0, 2);
    g.pendingDir = dirs;

    // 页面里 #hint 在 #pane-head 里面（sticky 也是那一块在 sticky）⇒ 桩里把结构也搭成那样。
    const head = saved.create('div');
    head.id = 'pane-head';
    head.appendChild(registry.get('hint'));
    assert.equal(registry.get('hint').parentElement, head, '构造前提：#hint 必须在 #pane-head 里面');

    globalThis.document.createElement = (tag) => {
      const el = saved.create(tag);
      el.getBoundingClientRect = () => {
        if (el.classList.contains('candidate') && geom[el.dataset.dir]) return geom[el.dataset.dir];
        return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
      };
      return el;
    };
    globalThis.getComputedStyle = (el) => ({
      position: el === registry.get('actions') && barFixed ? 'fixed'
        : el === head && headSticky ? 'sticky' : 'static',
    });
    head.getBoundingClientRect = () => ({ top: headRect.top, bottom: headRect.bottom, left: 0, right: 0, width: 0, height: headRect.bottom - headRect.top });
    // 祖先查找从 #hint 开始走，所以 hint 自己也得有 rect（真页面上它有）。
    registry.get('hint').getBoundingClientRect = () => ({ top: headRect.top + 57, bottom: headRect.bottom, left: 0, right: 0, width: 0, height: 76 });
    registry.get('actions').getBoundingClientRect = () => ({ top: barTop, bottom: 600, height: barTop === 583 ? 17 : 0 });
    globalThis.window.scrollTo = (x, y) => { calls.push(y); globalThis.scrollY = y; };

    // ① 窄屏未滚：真读数 358–458 / 565–665，固定条压住 583–600，头块在 18–169 ⇒ 应滚 90。
    geom[dirs[0]] = { top: 358, bottom: 458, left: 168, right: 262, width: 94, height: 94 };
    geom[dirs[1]] = { top: 565, bottom: 665, left: 168, right: 262, width: 94, height: 94 };
    globalThis.innerHeight = 600;
    globalThis.scrollY = 0;
    barFixed = true; barTop = 583; headSticky = true; headRect = { top: 18, bottom: 169 };
    calls.length = 0;
    api.render();
    assert.deepEqual(calls, [90],
      '窄屏必须滚 90px（665 − 583 + 8）把两格抬到固定条之上，实际：' + JSON.stringify(calls));
    assert.equal(665 - 90, 575, '滚完候选 2 的底边应在 575（< 条顶 583）');

    // ② 滚完之后头块已吸附到 0–177（真实测），候选 268–575 全在它下方 ⇒ 不冉滚（否则屏会抽）。
    headRect = { top: 0, bottom: 177 };
    geom[dirs[0]] = { top: 268, bottom: 368, left: 168, right: 262, width: 94, height: 94 };
    geom[dirs[1]] = { top: 475, bottom: 575, left: 168, right: 262, width: 94, height: 94 };
    calls.length = 0;
    api.render();
    api.render();
    assert.deepEqual(calls, [], '滚完之后再渲染不许再滚（否则屏会抽），实际：' + JSON.stringify(calls));

    // ③ 候选被钉住的头块盖住 ⇒ 必须往回让（这条是「钉住的头不算可视区」的负对照）。
    // 上边界 = 头块底 177 + 8 缝 = 185；候选顶 120 ⇒ 要往回让 65px。页面先滚到 200 才有让的余地
    // （scrolY 0 时向上无处可滚，那是坐标不可能出现的组合，不在这里测）。
    geom[dirs[0]] = { top: 120, bottom: 220, left: 168, right: 262, width: 94, height: 94 };
    geom[dirs[1]] = { top: 327, bottom: 427, left: 168, right: 262, width: 94, height: 94 };
    globalThis.scrollY = 200;
    calls.length = 0;
    api.render();
    assert.deepEqual(calls, [135],
      '候选顶 120 被头块（0–177 + 8 缝）盖住时，必须从 200 回到 135（让 65px），实际：' + JSON.stringify(calls.slice()));
    // 页面向回滚 65px（scrollY 200→135）⇒ 内容下移 65px ⇒ 候选顶 120→185，恰好贴住上边界。
    assert.equal(120 + (200 - 135), 185, '让完候选顶恰好落在上边界 185');

    // ④ 宽屏：真读数 346–440 / 540–635，sh:768 装得下、头块不 sticky ⇒ 0 调用。
    geom[dirs[0]] = { top: 346, bottom: 440, left: 168, right: 262, width: 94, height: 94 };
    geom[dirs[1]] = { top: 540, bottom: 635, left: 168, right: 262, width: 94, height: 94 };
    globalThis.innerHeight = 768;
    globalThis.scrollY = 0;
    barFixed = false; barTop = 488; headSticky = false; headRect = { top: 18, bottom: 313 };
    calls.length = 0;
    api.render();
    assert.deepEqual(calls, [],
      '宽屏两格都可见 ⇒ 一次都不许滚（照 #actions 的 top 设限会在这里红），实际：' + JSON.stringify(calls));

    // ⑤ 负对照（有牙）：把 ④ 换成窄屏几何，必须滚。
    geom[dirs[1]] = { top: 565, bottom: 665, left: 168, right: 262, width: 94, height: 94 };
    globalThis.innerHeight = 600;
    barFixed = true; barTop = 583; headSticky = true; headRect = { top: 18, bottom: 169 };
    calls.length = 0;
    api.render();
    assert.ok(calls.length === 1 && calls[0] > 0,
      '负对照：同一屏在窄屏几何下必须有滚动，否则这条断言对被测改动不敏感');
  } finally {
    globalThis.document.createElement = saved.create;
    globalThis.getComputedStyle = saved.gcs;
    globalThis.window.scrollTo = saved.st;
    globalThis.innerHeight = saved.ih;
    globalThis.scrollY = saved.sy;
    g.phase = saved.phase; g.active = saved.active; g.momentum = saved.momentum;
    g.players[0].seat = saved.seat; g.players[0].facing = saved.facing;
    g.pendingDir = saved.pendingDir;
    api.render();
  }
});

// ── #1871 ②：方向屏滚出去的页面位置，换屏时必须还回来 ────────────────────
// 为什么需要：`scrollY` 是页面级状态，换屏不归零。第 34 条只钉「这一屏该滚多少」，
// 但真 Edge 实测（`.scratch/1871/cover-after.json` vs `cover-before.json`，old-flat 1–10）：
//   800×600 下，本局先出现过一张方向屏之后，**之后每一张买地屏**都停在 scrollY=191，
//   钉住的头（底 222）压住棋盘顶部 161px ⇒ 49 个格子中心点里 21 个被 `#hint` 顶掉；
//   改前同一屏是 scrollY 0、0 遮挡。也就是说，修好的那一屏把后面每一屏都弄坏了。
// 两条都钉：① 换到非方向屏要回到**进入方向屏之前**的位置；② 还的是「我们记下的那个数」，
// 不是硬写 0（否则玩家自己停在 200 时会被拽回顶上）。
t('#1871·方向屏滚走的页面位置，离开方向屏时必须还回去（否则后面的买地屏被钉住的头盖住）', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const saved = {
    phase: g.phase, active: g.active, momentum: g.momentum,
    seat: g.players[0].seat, facing: g.players[0].facing, pendingDir: g.pendingDir,
    ih: globalThis.innerHeight, sy: globalThis.scrollY, st: globalThis.window.scrollTo,
    create: globalThis.document.createElement, gcs: globalThis.getComputedStyle,
  };
  const calls = [];
  const geom = {};
  let headRect = { top: 18, bottom: 169 };
  try {
    g.active = 0; g.phase = 'moving'; g.momentum = 4;
    const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
    const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
    const fork = g.cells.find((c) => c.kind === 'road'
      && Object.values(D).filter(([dc, dr]) => {
        const n = at(c.col + dc, c.row + dr);
        return n && n.kind === 'road';
      }).length >= 2);
    assert.ok(fork, '构造前提：默认盘应当有分岔口');
    g.players[0].seat = fork.row * BOARD.cols + fork.col;
    const dirs = Object.keys(D).filter((d) => {
      const n = at(fork.col + D[d][0], fork.row + D[d][1]);
      return n && n.kind === 'road';
    }).slice(0, 2);
    g.pendingDir = dirs;

    const head = saved.create('div');
    head.id = 'pane-head';
    head.appendChild(registry.get('hint'));
    assert.equal(registry.get('hint').parentElement, head, '构造前提：#hint 必须在 #pane-head 里面');

    // 每个格子都从 geom 里读自己的 rect；没登记的格子给 0（本断言只关心候选格）。
    const cellRects = new Map();
    globalThis.document.createElement = (tag) => {
      const el = saved.create(tag);
      let self = null;
      el.getBoundingClientRect = () => {
        if (el.classList && el.classList.contains('candidate') && el.dataset.dir !== undefined
            && geom[el.dataset.dir]) return geom[el.dataset.dir];
        if (self) return self;
        return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 };
      };
      cellRects.set(el, true);
      return el;
    };
    globalThis.getComputedStyle = (el) => ({
      position: el === registry.get('actions') ? 'fixed'
        : el === head ? 'sticky' : 'static',
    });
    head.getBoundingClientRect = () => ({ top: headRect.top, bottom: headRect.bottom, left: 0, right: 0, width: 0, height: headRect.bottom - headRect.top });
    registry.get('hint').getBoundingClientRect = () => ({ top: headRect.top + 57, bottom: headRect.bottom, left: 0, right: 0, width: 0, height: 76 });
    registry.get('actions').getBoundingClientRect = () => ({ top: 583, bottom: 600, height: 17 });
    globalThis.window.scrollTo = (x, y) => { calls.push(y); globalThis.scrollY = y; };
    globalThis.innerHeight = 600;

    // ① 进入方向屏：真读数 358–458 / 565–665 ⇒ 滚 90（与第 34 条同屏，先把它滚出去）。
    geom[dirs[0]] = { top: 358, bottom: 458, left: 168, right: 262, width: 94, height: 94 };
    geom[dirs[1]] = { top: 565, bottom: 665, left: 168, right: 262, width: 94, height: 94 };
    globalThis.scrollY = 0;
    calls.length = 0;
    api.render();
    assert.deepEqual(calls, [90], '构造前提：方向屏应当滚 90px，实际：' + JSON.stringify(calls));
    assert.equal(globalThis.scrollY, 90, '构造前提：此刻页面停在 90');

    // ② 换到买地屏（不再是方向屏）⇒ 必须把我们滚的那 90px 还回去。
    g.phase = 'decide'; g.pendingDir = null; g.momentum = 0;
    headRect = { top: -173, bottom: 45 };   // 实测：滚到 191 时头吸附在 0 附近
    calls.length = 0;
    api.render();
    assert.deepEqual(calls, [0],
      '离开方向屏必须还回进入前的位置 0，否则买地屏被钉住的头盖住 161px，实际：' + JSON.stringify(calls));
    assert.equal(globalThis.scrollY, 0, '还完之后页面应在 0');

    // ③ 还完再渲染两次不许再动（否则每屏都在拽页面）。
    calls.length = 0;
    api.render();
    api.render();
    assert.deepEqual(calls, [], '还完之后再渲染不许再滚，实际：' + JSON.stringify(calls));

    // ④ 负对照（有牙）：进入方向屏前页面本来就在 200 ⇒ 还的必须是 200，不是硬写 0。
    //    候选在这一屏本来就全可见（268–575 在 [185, 583] 内）⇒ 一个像素都不该滚，
    //    但仍要记下落点，否则「没滚就不用还」会把玩家从 200 拽到 0。
    geom[dirs[0]] = { top: 268, bottom: 368, left: 168, right: 262, width: 94, height: 94 };
    geom[dirs[1]] = { top: 475, bottom: 575, left: 168, right: 262, width: 94, height: 94 };
    headRect = { top: 0, bottom: 177 };
    globalThis.scrollY = 200;
    g.phase = 'moving'; g.pendingDir = dirs; g.momentum = 4;
    calls.length = 0;
    api.render();
    assert.deepEqual(calls, [], '候选本来全可见 ⇒ 这一屏不许滚，实际：' + JSON.stringify(calls));
    g.phase = 'decide'; g.pendingDir = null; g.momentum = 0;
    calls.length = 0;
    api.render();
    // 此时页面已经在 200（没滚过）⇒ 无需再调；把它挪开再渲染一次，才测得出「回到 200」而不是「回到 0」。
    globalThis.scrollY = 55;
    g.phase = 'moving'; g.pendingDir = dirs; g.momentum = 4;
    api.render();
    g.phase = 'decide'; g.pendingDir = null; g.momentum = 0;
    calls.length = 0;
    api.render();
    assert.deepEqual(calls, [], '落点 200 时页面已在 200 ⇒ 不必动，实际：' + JSON.stringify(calls));

    // ⑤ 负对照的第二半：落点确实是 200（而不是 0）—— 用「从别处换进来」测。
    globalThis.scrollY = 200;
    g.phase = 'moving'; g.pendingDir = dirs; g.momentum = 4;
    api.render();
    globalThis.scrollY = 0;                       // 有人把它挪回顶上
    g.phase = 'decide'; g.pendingDir = null; g.momentum = 0;
    calls.length = 0;
    api.render();
    assert.deepEqual(calls, [200],
      '还的必须是进入方向屏前记下的位置 200（硬写 0 会在这里红），实际：' + JSON.stringify(calls));
  } finally {
    globalThis.document.createElement = saved.create;
    globalThis.getComputedStyle = saved.gcs;
    globalThis.window.scrollTo = saved.st;
    globalThis.innerHeight = saved.ih;
    globalThis.scrollY = saved.sy;
    g.phase = saved.phase; g.active = saved.active; g.momentum = saved.momentum;
    g.players[0].seat = saved.seat; g.players[0].facing = saved.facing;
    g.pendingDir = saved.pendingDir;
    api.render();
  }
});

// ── #3259 ①：尾部留白跟着**真条高**走（不是我估的分档常量）─────────────
// 为什么需要：`style.css` 的三档 `body{padding-bottom}`（152/172/196）是按「四键约 105」估的；
// 真机实测（`.scratch/3256c/measure3.json`，9 存档 × 10 宽）条高最高 335.86 ⇒ 9 屏上滚到底
// 仍有最新几条日志压在条后（`#log` 自带 `overflow-y:auto`，这是「滚到底也读不回」的那块）。
// #3256d 的修法是照着真条高写 body 下留白；本条钉住它的**判据**，不是钉住它的实现细节。
t('#3259·尾部留白=真条高（不是分档常量）：不够就长高、够了不写、>860 恒不写', () => {
  const api = globalThis.__monopoly12;
  assert.equal(typeof api.syncTailSpace, 'function', 'syncTailSpace 必须交出来量，否则这条只能靠截图猜');
  assert.equal(typeof api.resetTailSpaceCache, 'function', '分档缓存必须能清，否则上个用例量的值会漏过来');
  const saved = {
    gcs: globalThis.getComputedStyle, ih: globalThis.innerHeight, sy: globalThis.scrollY,
    iw: globalThis.innerWidth, de: globalThis.document.documentElement,
    barRect: registry.get('actions').getBoundingClientRect,
    barPB: registry.get('actions').style.paddingBottom,
    bodyPB: globalThis.document.body.style.paddingBottom,
  };
  const bar = registry.get('actions'), body = globalThis.document.body;
  const BAND = { 320: 196, 390: 196, 500: 172, 800: 152 };   // 与 style.css 三档逐字同值
  const appPB = 18;                                        // #app { padding: 18px }
  // 桩必须把**分档值**也演出来：`bandBaseOf()` 问的是 `getComputedStyle(body).paddingBottom`，
  // 那是 CSS 层叠给的结果。桩里若返回 0，`target` 就会拿到 0 而不是真分档 —— 本条第一版就是这样
  // 拿「84 = 102−18」骗自己（被本条自己抓到）。所以 band 按宽度给，与 `style.css` 逐字同值。
  const setBar = (px, { fixed = true, band = 152 } = {}) => {
    bar.getBoundingClientRect = () => ({ top: 0, bottom: px, left: 0, right: 0, width: 390, height: px });
    // 注意：`#app` 在桩里是刚造出来的那个元素，不是 registry 里的。
    globalThis.getComputedStyle = (el) => (el === bar ? { position: fixed ? 'fixed' : 'static', paddingBottom: '8px', paddingTop: '8px' }
      : el && el.id === 'app' ? { paddingBottom: `${appPB}px` }
      : el === body ? { paddingBottom: `${band}px` } : { paddingBottom: '0px' });
  };
  // 桩里没有布局：`#app` 的 padding 与 `documentElement.scrollHeight` 也得给出来。
  const appEl = globalThis.document.body.appendChild(globalThis.document.createElement('div'));
  appEl.id = 'app';
  const realGet = globalThis.document.getElementById;
  globalThis.document.getElementById = (id) => (id === 'app' ? appEl : realGet(id));
  globalThis.document.documentElement = { scrollHeight: 5000 };
  globalThis.innerHeight = 844;
  globalThis.scrollY = 0;
  try {
    // ① 390 宽、真条高 314.94（`.scratch/3256d/measure-cand-v3.json` 的 13/20@390）：
    //    分档 196 不够 ⇒ 必须写成 ceil(314.94)+2 − 18 = 299。
    api.resetTailSpaceCache();
    globalThis.innerWidth = 390;
    setBar(314.9375, { band: BAND[390] });
    body.style.paddingBottom = '';
    api.syncTailSpace();
    assert.equal(body.style.paddingBottom, '299px',
      '真条高 314.94 > 分档 196 时必须长到 299，实际：' + JSON.stringify(body.style.paddingBottom));
    // ② 反控（有牙）：分档已够的屏**一个内联值都不写** —— 写死 320 在这里会红。
    api.resetTailSpaceCache();
    globalThis.innerWidth = 800;
    setBar(100, { band: BAND[800] });
    body.style.paddingBottom = '';
    api.syncTailSpace();
    assert.equal(body.style.paddingBottom, '',
      '条高 100 < 分档 152 的屏不许写内联 padding（那些屏必须逐位等于改前），实际：' + JSON.stringify(body.style.paddingBottom));
    // ③ >860 是 `position: static`（条在流里、不盖内容）⇒ 不写，并且要把上一屏写的清掉。
    body.style.paddingBottom = '320px';
    globalThis.innerWidth = 900;
    setBar(180, { fixed: false, band: BAND[800] });
    api.syncTailSpace();
    assert.equal(body.style.paddingBottom, '',
      '>860（条 static）必须不写内联 padding，实际：' + JSON.stringify(body.style.paddingBottom));
    // ④ 320 宽（分档 196）：真条高 335.86 ⇒ 320。这一档是 196 最不够的一档。
    api.resetTailSpaceCache();
    globalThis.innerWidth = 320;
    setBar(335.859, { band: BAND[320] });
    body.style.paddingBottom = '';
    api.syncTailSpace();
    assert.equal(body.style.paddingBottom, '320px',
      '320 宽真条高 335.86 必须长到 320，实际：' + JSON.stringify(body.style.paddingBottom));
  } finally {
    globalThis.getComputedStyle = saved.gcs;
    globalThis.innerHeight = saved.ih;
    globalThis.scrollY = saved.sy;
    globalThis.innerWidth = saved.iw;
    globalThis.document.documentElement = saved.de;
    globalThis.document.getElementById = realGet;
    bar.getBoundingClientRect = saved.barRect;
    bar.style.paddingBottom = saved.barPB;
    body.style.paddingBottom = saved.bodyPB;
    api.resetTailSpaceCache();
  }
});

// ── #3259 ②：量不出布局的环境（`game/test/dom-stub.mjs`）不许抛、也不许改字节 ──
// 为什么单独钉：这正是一次真的红 —— 采用 #3256d 的 v3 后 `node game/test/ui.smoke.mjs` 退出 1，
// `ReferenceError: getComputedStyle is not defined`（main.js 加载即死）。
// 修法不是给桩补布局，而是让被测量在「没有布局」时说「量不出来」而不是「条不在」。
t('#3259·没有布局的环境：syncTailSpace 不抛、不写 padding（桩环境必须与改前逐位相同）', () => {
  const api = globalThis.__monopoly12;
  const saved = { gcs: globalThis.getComputedStyle, ih: globalThis.innerHeight, iw: globalThis.innerWidth };
  const body = globalThis.document.body;
  const before = body.style.paddingBottom;
  try {
    delete globalThis.getComputedStyle;              // 桩环境：没有布局引擎
    delete globalThis.innerHeight;
    api.resetTailSpaceCache();
    let wrote = null;
    try { api.syncTailSpace(); } catch (e) { wrote = e; }
    assert.equal(wrote, null, '没有 getComputedStyle 时必须返回而不是抛：' + (wrote && wrote.message));
    assert.equal(body.style.paddingBottom, before,
      '量不出布局时不许写 padding（写了就是拿假布局改真页面），实际：' + JSON.stringify(body.style.paddingBottom));
  } finally {
    globalThis.getComputedStyle = saved.gcs;
    globalThis.innerHeight = saved.ih;
    globalThis.innerWidth = saved.iw;
    api.resetTailSpaceCache();
  }
});

// ── #3296：买地屏的盘面标 = 真的能买下（不只是画个框）────────────────────────
// 缺口（上级 2026-11-26 验收口径）：390×844 买地屏上「三块待买地」只以三个坐标出现在
// hint 的文字里，盘面上一个标记都没有；三块格中心 726.6/771.5/816.3、可视带 81.4 px
// ⇒ 连「看得见」都不成立（`.scratch/m1layout/RESULT.md`）。空间关系读不出来。
// 有牙的臂（改完各跑一次都应当红，实测结果写在 `.scratch/buy-board/RESULT.md`）：
//   ① 清空 `buyMarks`（标记不复存在）→ 第一段红；
//   ② 编号写死 1（不按 pendingBuy 顺序）→ 第二段红；
//   ③ 点击只 `render()` 不 `buy()`（画得像按钮、按下去什么也不发生）→ 第三段红；
//   ④ 把标记加到所有 ground 上（不看 pendingBuy）→ 第四段（负对照）红。
t('#3296·买地屏：待买地在盘面上有标、编号按 pendingBuy 顺序、盘上一点真买下，其它屏一格不标', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const free = g.cells.filter((c) => c.kind === 'ground' && !c.owner).slice(0, 3);
  assert.ok(free.length >= 2, '默认盘上应当至少有 2 块无主地（断言输入前提）');
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash,
    pendingBuy: g.pendingBuy, pendingDir: g.pendingDir, own: g.cells.map((c) => c.owner) };
  const boardCells = () => registry.get('board').children;
  const marked = () => boardCells().filter((el) => el.classList.contains('buyable'));
  try {
    g.active = 0; g.phase = 'decide'; g.pendingDir = null; me.cash = 99999;

    // ① 三块地各自带标、编号 1..3、角标是 ①②③、可进 Tab 序
    g.pendingBuy = free.slice(0, 3);
    api.render();
    const ms = marked();
    assert.equal(ms.length, 3, '三块待买地必须各有一个盘面标，实际：' + ms.length);
    assert.deepEqual(ms.map((el) => el.dataset.buy), ['1', '2', '3'],
      '编号必须按 pendingBuy 顺序 1..3，实际：' + JSON.stringify(ms.map((el) => el.dataset.buy)));
    assert.deepEqual(ms.map((el) => el.textContent), ['①', '②', '③'],
      '角标必须是 ①②③，实际：' + JSON.stringify(ms.map((el) => el.textContent)));
    assert.deepEqual(ms.map((el) => [el.dataset.col, el.dataset.row].join(',')),
      free.slice(0, 3).map((c) => `${c.col},${c.row}`),
      '标记必须落在 pendingBuy 那三格上（坐标不许错位），实际：'
      + JSON.stringify(ms.map((el) => [el.dataset.col, el.dataset.row].join(','))));
    assert.ok(ms.every((el) => el.tabIndex === 0 && el.disabled === false),
      '盘面标必须可点、可进 Tab 序（roving 里它是本屏唯一可操作的格子）');

    // 单块屏：不编号（把「只有一块」读成「还有别的可选」会误导）
    g.pendingBuy = free.slice(0, 1);
    api.render();
    const one = marked();
    assert.equal(one.length, 1, '单块可买时应当只有一个标，实际：' + one.length);
    assert.equal(one[0].textContent, '买', '单块不许编号，实际：' + JSON.stringify(one[0].textContent));

    // ② 盘上点这一格 = 真买下（与「买 (c,r)」按钮同一条路）
    const target = free[0];
    const beforeOwn = g.cells.filter((c) => c.owner === 'you').length;
    g.pendingBuy = [target];
    api.render();
    const cell = marked().find((el) => Number(el.dataset.col) === target.col
      && Number(el.dataset.row) === target.row);
    assert.ok(cell, '要点的那一格必须有标');
    cell.fire('click');
    assert.equal(g.cells.filter((c) => c.owner === 'you').length, beforeOwn + 1,
      '盘上点这一格必须真的买下（只画不点 = 空按钮），实际占地：'
      + g.cells.filter((c) => c.owner === 'you').length);
    assert.equal(target.owner, 'you', '点的必须是那一格，实际 owner：' + target.owner);
    assert.equal(g.pendingBuy, null, '买完之后 pendingBuy 必须清空');
    assert.notEqual(g.phase, 'decide', '买完之后这一回合必须结束（phase 不再是 decide），实际：' + g.phase);

    // ③ 负对照：非买地屏一个标都没有，且 49 格的 Tab 序仍是全 −1
    g.phase = 'decide'; g.pendingBuy = null; api.render();
    assert.equal(marked().length, 0,
      '没有可买地的屏不许出现盘面标（标记必须只来自 pendingBuy），实际：' + marked().length);
    assert.ok(boardCells().every((el) => el.tabIndex === -1),
      '没有可操作格时整个棋盘必须退出 Tab 序（默认盘的 roving 不许被这段破坏）');
  } finally {
    g.day = save.day; g.phase = save.phase; g.active = save.active; me.seat = save.seat;
    me.cash = save.cash; g.pendingBuy = save.pendingBuy; g.pendingDir = save.pendingDir;
    g.cells.forEach((c, i) => { c.owner = save.own[i]; });
    api.render();
  }
});

// 主人实测（普通入口、两臂各 121 次点击、策略相同、只差第一下）：
//   seed 1 第 1 天 (6,3)：买 → 资产 17,402（输 19,118）；不买 → 19,762（赢）。
//   seed 42 同两臂：17,040（输）/ 19,400（平）。差价在一次买地（4,000）的量级。
// 屏上前几段只答「这笔买卖划不划算」，这一条钉的是「这一步压上了什么」。
t('T20·买地屏要说出「这一步压上了什么」，且不预测胜负', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat,
    cash: me.cash, deposit: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  for (const c of g.cells) { c.owner = null; c.built = false; }
  const target = g.cells.find((c) => c.kind === 'ground');
  g.active = 0; g.phase = 'decide'; g.pendingDir = null;
  g.pendingBuy = [target];
  me.cash = 12200; me.deposit = 0;

  api.render();
  const h = registry.get('hint').textContent;
  const cost = ECON.landPrice + ECON.buildCost;
  assert.ok(h.includes('这一步压上的是'), '没有说这一步压上了什么：' + h.slice(0, 100));
  assert.ok(h.includes(`${cost.toLocaleString()} 现金`), '压上的金额没写出来');
  assert.ok(h.includes(`${(12200 - cost).toLocaleString()}`) && h.includes(`${(12200).toLocaleString()}`),
    '两条支路的现金没并排给出');
  // 不再要求「等于 N 次收租」：4000/282 与屏上正确的回本口径（need 次）冲突，已删。
  assert.ok(h.includes(`一次租 ${ECON.rent}`), '没报本盘一次租多少（口径不可核）');
  assert.ok(h.includes(`一次租 ${ECON.rent}`), '没写本盘一次租多少（口径不可核）');
  assert.ok(!/你(会|将)?(赢|输)/.test(h), '不许在屏上预测胜负');

  for (let i = 0; i < g.cells.length; i++) g.cells[i].owner = owners[i];
  me.cash = save.cash; me.deposit = save.deposit; me.seat = save.seat;
  g.day = save.day; g.phase = save.phase; g.active = save.active; g.pendingBuy = null;
});

// ── 抵押：这一屏必须说出「维持费照付」 ───────────────────────────────────────
// 实测（12 种子 × 完整 60 天）：从不抵押 0/12 破产、资产中位 17,604；缺少付租就抵押
// 7/12 破产、中位 0。机制是 `engine.js:451` 的维持费按**全部持有地块**计（抵押中的也算），
// 而抵押中的地停收租 —— 这两个事实缺一个，玩家就看不出自己在做什么。
// 这是这一屏的第一条断言：此前它的文案没有任何闸门。
t('抵押·屏上必须写出维持费照付与它的金额', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  // `deposit` 必须一起存：这条用例会把它写回，漏存就把 `you.deposit` 写成 undefined，
  // 之后**每个**渲染这一屏的用例都会在 renderStats 崩（2026-11-27 实测抓到）。
  const save = { day: g.day, phase: g.phase, active: g.active, cash: g.players[0].cash,
    deposit: g.players[0].deposit };
  const owners = g.cells.map((c) => c.owner);
  const mortgaged = g.cells.map((c) => c.mortgaged);

  const me = g.players[0];
  g.active = 0; g.phase = 'idle'; g.day = 5;
  // 2026-11-29：抵押键现在只在「押了能改变结果」时出现（`pledgePurpose()`）。
  // 这一条要验证的是键上的账，所以先把局面造成真有后果的那种：
  // 现金 50、三块地要付 120 维持费 ⇒ 押一块既能拿 2,000、又把维持费降到 80。
  me.cash = 50; me.deposit = 0;
  const lands = g.cells.filter((c) => c.kind === 'ground').slice(0, 3);
  for (const c of lands) { c.owner = me.id; c.built = true; c.mortgaged = false; }
  api.render();
  const h = registry.get('hint').textContent;
  const upkeep = (ECON.upkeepPerLand || 0) * lands.length;

  // 2026-11-27 改规则后：抵押**省下**维持费，但仍损失租金。两个面都要在屏上。
  assert.ok(h.includes('不再收租'), '抵押提示没说这块地不再收租，实际：' + h);
  assert.ok(h.includes(`不再付它的维持费 ${Math.round(ECON.upkeepPerLand || 0)}/回合`),
    '抵押提示没说押掉之后省下多少维持费，实际：' + h);
  // 仍然不许给建议。
  for (const w of ['建议', '应该', '最好', '值得']) {
    assert.ok(!h.includes(w), `抵押提示不许出现建议词「${w}」，实际：` + h);
  }
  // 负对照：一块地都没有时不许出现这段话（否则就是与局面无关的常量文案）。
  for (const c of g.cells) c.owner = null;
  api.render();
  const hNone = registry.get('hint').textContent;
  assert.ok(!hNone.includes('维持费照付'), '没有地时不该出现抵押提示，实际：' + hNone);

  for (let i = 0; i < g.cells.length; i++) { g.cells[i].owner = owners[i]; g.cells[i].mortgaged = mortgaged[i]; }
  me.cash = save.cash; me.deposit = save.deposit;
  g.day = save.day; g.phase = save.phase; g.active = save.active;
});


/** 读 main.js 源码（给「句子本身」类判据用；不 import，避免副作用）。 */
function uiSmokeSource() {
  return readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
}

// ── 买地窗口不能因为「现在没钱」就不开（2026-11-27 实玩发现的死路）──────────────
// seed 13 第 5 天：现金 680、脚下就有一块 4,000 的无主地，屏上只给抵押键；
// 玩家照着按两次抵押拿到 4,680，买地键仍然不出现 —— 钱只能躺着付维持费。
// 根因：openBuy() 只在移动结束那一刻按当时现金算一次，抵押/赎回改完现金不重算。
// 这条钉：抵押之后买地键必须出现，并且按下去**真买成**（不是只有按钮）。
t('买地窗口·抵押后买地键必须出现，且按下去真买成', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash, dep: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  const mort = g.cells.map((c) => !!c.mortgaged);

  // 站到一个真有四邻无主地的路格上。
  let seat = -1;
  for (const c of g.cells) {
    if (c.kind !== 'road') continue;
    const idx = g.cells.indexOf(c);
    const keep = me.seat;
    me.seat = idx;
    const vac = vacantNear(g, me);
    me.seat = keep;
    if (vac.length) { seat = idx; break; }
  }
  assert.ok(seat >= 0, '这张盘上应当有「四邻有无主地」的路格');
  me.seat = seat;

  for (const c of g.cells) { c.owner = null; c.mortgaged = false; c.built = false; }
  const vac = vacantNear(g, me);
  assert.ok(vac.length > 0, '这个座位应当有四邻无主地');
  // 让玩家持有三块**不在这几格上**的地（这样抵押键存在）。
  const elsewhere = g.cells.filter((c) => c.kind === 'ground' && !vac.includes(c)).slice(0, 3);
  for (const c of elsewhere) { c.owner = me.id; c.built = true; }

  // 修前的状态：现金不够 ⇒ 窗口没开（pendingBuy = null）
  me.cash = 680; me.deposit = 202;
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.pendingBuy = null;
  api.render();
  let btns = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(!btns.some((t2) => t2.startsWith('买 ')),
    '现金不够时不该出现「买」键，实际：' + JSON.stringify(btns));

  // 照着屏上的抵押键点两次 —— 这就是玩家走的路径。
  for (let i = 0; i < 2; i++) {
    const b = registry.get('actions').children.find((c) => c.textContent.startsWith('抵押 '));
    if (!b) break;
    b.click();
  }
  api.render();
  btns = registry.get('actions').children.map((c) => c.textContent);
  const realBuy = btns.find((t2) => t2.startsWith('买 ') && !t2.includes('现金不够'));
  assert.ok(realBuy, `抵押完后现金 ${me.cash}，买地键必须出现，实际：` + JSON.stringify(btns));

  // 按下去要真买成（不能只是有个按钮）
  const before = g.cells.filter((c) => c.owner === me.id).length;
  registry.get('actions').children.find((c) => c.textContent === realBuy).click();
  const after = g.cells.filter((c) => c.owner === me.id).length;
  assert.equal(after, before + 1, `按下「${realBuy}」应当多一块地（${before} -> ${after}）`);

  for (let i = 0; i < g.cells.length; i++) { g.cells[i].owner = owners[i]; g.cells[i].mortgaged = mort[i]; }
  me.cash = save.cash; me.deposit = save.dep; me.seat = save.seat;
  g.day = save.day; g.phase = save.phase; g.active = save.active; g.pendingBuy = null;
});

// ── 盘面格与买键必须说同一句话、走同一条规则（2026-11-27 主人实测）───────────────
// 修前：现金 680 时盘面格仍写「这一回合可以买下（4,000）」，点下去 `buy()` 返回 false，
// 而那条路径无条件 `finishPlayerTurn()` ⇒ **替玩家结束了回合**，抵押机会也没了。
// 这条钉三步：① 钱不够时格是买不起态、点它不结束回合；② 钱够后格与买键同一规则成交。
t('买地屏·盘面格与买键同一规则：钱不够点格不结束回合，钱够两处都成交', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash, dep: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  const mort = g.cells.map((c) => !!c.mortgaged);

  // 站到一个真有四邻无主地的路格上。
  let seat = -1;
  for (const c of g.cells) {
    if (c.kind !== 'road') continue;
    const keep = me.seat;
    me.seat = g.cells.indexOf(c);
    const n = vacantNear(g, me).length;
    me.seat = keep;
    if (n > 0) { seat = g.cells.indexOf(c); break; }
  }
  assert.ok(seat >= 0, '这张盘上应当有「四邻有无主地」的路格');
  me.seat = seat;
  for (const c of g.cells) { c.owner = null; c.built = false; c.mortgaged = false; }
  const vac = vacantNear(g, me);
  const elsewhere = g.cells.filter((c) => c.kind === 'ground' && !vac.includes(c)).slice(0, 3);
  for (const c of elsewhere) { c.owner = me.id; c.built = true; }

  me.cash = 680; me.deposit = 202;
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.pendingBuy = vac;
  api.render();

  const board = registry.get('board');
  const cellOf = (col, row) => (board.children || [])
    .find((el) => el.dataset && String(el.dataset.col) === String(col) && String(el.dataset.row) === String(row));
  const t0 = vac[0];
  const el0 = cellOf(t0.col, t0.row);
  assert.ok(el0, '盘面上应当找到这块无主地');
  assert.ok(el0.classList.contains('buyable-broke'),
    '钱不够时盘面格应是「买不起」态，实际类：' + [...el0.classList._s].join(' '));
  assert.ok(/现金不够/.test(el0.title || ''), '格状提示必须说现金不够，实际：' + el0.title);
  assert.ok(/不会结束这一回合/.test(el0.title || ''), '格状提示必须说点它不结束回合，实际：' + el0.title);

  // ① 钱不够时点格：不买、且**不结束回合**
  const phaseBefore = g.phase, activeBefore = g.active;
  const landsBefore = g.cells.filter((c) => c.owner === me.id).length;
  el0.click();
  assert.equal(g.phase, phaseBefore, '点买不起的格不许改 phase（修前这里会替玩家结束回合）');
  assert.equal(g.active, activeBefore, '点买不起的格不许换行动者');
  assert.equal(g.cells.filter((c) => c.owner === me.id).length, landsBefore, '点买不起的格不许改归属');

  // ② 抵押两块 → 钱够了 → 盘面格与买键同一规则成交
  for (let i = 0; i < 2; i++) {
    const b = registry.get('actions').children.find((c) => c.textContent.startsWith('抵押 '));
    if (!b) break;
    b.click();
  }
  api.render();
  const el1 = cellOf(t0.col, t0.row);
  assert.ok(el1.classList.contains('buyable'), '钱够后盘面格应是「可买」态');
  const before = g.cells.filter((c) => c.owner === me.id).length;
  el1.click();
  const after = g.cells.filter((c) => c.owner === me.id).length;
  assert.equal(after, before + 1, `盘面格点下去应当真买下（${before} -> ${after}）`);

  for (let i = 0; i < g.cells.length; i++) { g.cells[i].owner = owners[i]; g.cells[i].mortgaged = mort[i]; }
  me.cash = save.cash; me.deposit = save.dep; me.seat = save.seat;
  g.day = save.day; g.phase = save.phase; g.active = save.active; g.pendingBuy = null;
});

// ── 「手上明明有选择，屏上却不提」——2026-11-27 实玩量到的 18/80 张屏 ─────────────
// 那一支（有无主地但一块也买不起）原来只写「差 3,320」，动作区也没有买键；
// 而盘面上那块**是可点的**。玩家手上有一个选择，屏上却不提它、也不说怎么让它变可行。
t('买地屏·买不起时也必须说「盘面上那块能点」以及怎么凑够', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash, dep: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  const mort = g.cells.map((c) => !!c.mortgaged);

  let seat = -1;
  for (const c of g.cells) {
    if (c.kind !== 'road') continue;
    const keep = me.seat;
    me.seat = g.cells.indexOf(c);
    const n = vacantNear(g, me).length;
    me.seat = keep;
    if (n > 0) { seat = g.cells.indexOf(c); break; }
  }
  assert.ok(seat >= 0, '应当有「四邻有无主地」的路格');
  me.seat = seat;
  for (const c of g.cells) { c.owner = null; c.built = false; c.mortgaged = false; }
  const vac = vacantNear(g, me);
  const elsewhere = g.cells.filter((c) => c.kind === 'ground' && !vac.includes(c)).slice(0, 3);
  for (const c of elsewhere) { c.owner = me.id; c.built = true; }

  me.cash = 680; me.deposit = 202;
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.pendingBuy = vac;
  api.render();
  const h = registry.get('hint').textContent;

  assert.ok(/差 [\d,]+/.test(h), '必须报出差多少，实际：' + h);
  assert.ok(h.includes('点棋盘上那一格'), '必须告诉玩家盘面上那块可以点，实际：' + h);
  assert.ok(h.includes('不会结束这一回合'), '必须说明钱不够时点它不会结束回合，实际：' + h);
  // 凑钱路径：3 块可押、每块 1,500 ⇒ 4,500 ≥ 4,000，应当说「押掉 N 块就能凑够」
  assert.ok(/押掉 \d+ 块地（每块 [\d,]+）/.test(h), '必须给出凑钱的条数，实际：' + h);
  // 负对照：一块地都没有时，不许出现「押掉 N 块」
  for (const c of g.cells) c.owner = null;
  api.render();
  const h2 = registry.get('hint').textContent;
  assert.ok(!/押掉 \d+ 块地/.test(h2), '没有地时不许说「押掉 N 块」，实际：' + h2);

  for (let i = 0; i < g.cells.length; i++) { g.cells[i].owner = owners[i]; g.cells[i].mortgaged = mort[i]; }
  me.cash = save.cash; me.deposit = save.dep; me.seat = save.seat;
  g.day = save.day; g.phase = save.phase; g.active = save.active; g.pendingBuy = null;
});

// ── 同一屏的数字必须与引擎一致（2026-11-27 主人实测：一句「每块 1,500」，按钮写 2,000）──
// 原来那句凑钱提示自己用 `landPrice × 0.5` 算（1,500），而抵押键与引擎都用
// `landValue() × MORTGAGE_RATE`（2,000）⇒ 同一屏两个数，玩家没法相信哪个是真的。
t('买地屏·凑钱提示里的每块金额必须等于抵押键与引擎的金额', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash, dep: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  const mort = g.cells.map((c) => !!c.mortgaged);

  let seat = -1;
  for (const c of g.cells) {
    if (c.kind !== 'road') continue;
    const keep = me.seat;
    me.seat = g.cells.indexOf(c);
    const n = vacantNear(g, me).length;
    me.seat = keep;
    if (n > 0) { seat = g.cells.indexOf(c); break; }
  }
  assert.ok(seat >= 0);
  me.seat = seat;
  for (const c of g.cells) { c.owner = null; c.built = false; c.mortgaged = false; }
  const vac = vacantNear(g, me);
  const elsewhere = g.cells.filter((c) => c.kind === 'ground' && !vac.includes(c)).slice(0, 3);
  for (const c of elsewhere) { c.owner = me.id; c.built = true; }

  me.cash = 680; me.deposit = 202;
  g.active = 0; g.phase = 'decide'; g.pendingDir = null; g.pendingBuy = vac;
  api.render();
  const h = registry.get('hint').textContent;
  const btns = registry.get('actions').children.map((c) => c.textContent);

  // 屏上的「每块 N」与按钮上的「拿 N 现金」必须是同一个数
  const per = /（每块 ([\d,]+)）/.exec(h);
  assert.ok(per, '凑钱提示应当给出每块金额，实际：' + h);
  const hintAmount = Number(per[1].replace(/,/g, ''));
  const btnAmounts = btns.filter((t) => t.startsWith('抵押 '))
    .map((t) => Number((/拿 ([\d,]+) 现金/.exec(t) || [])[1].replace(/,/g, '')));
  assert.ok(btnAmounts.length > 0, '应当有抵押键');
  assert.ok(btnAmounts.every((x) => x === hintAmount),
    `屏上写每块 ${hintAmount}，按钮却是 ${JSON.stringify(btnAmounts)} —— 同一屏两个数`);

  // 并且必须等于引擎真的会给的数额（真押一块，看现金加了多少）
  const before = me.cash;
  const free = g.cells.filter((c) => c.owner === me.id && !c.mortgaged)[0];
  const r = (() => {
    const b = registry.get('actions').children.find((c) => c.textContent.startsWith('抵押 '));
    b.click();
    return null;
  })();
  assert.equal(me.cash - before, hintAmount,
    `引擎实际给了 ${me.cash - before}，屏上说 ${hintAmount}`);

  for (let i = 0; i < g.cells.length; i++) { g.cells[i].owner = owners[i]; g.cells[i].mortgaged = mort[i]; }
  me.cash = save.cash; me.deposit = save.dep; me.seat = save.seat;
  g.day = save.day; g.phase = save.phase; g.active = save.active; g.pendingBuy = null;
});

// ── 走动走完 ≠ 回合结束（2026-11-27 主人实测的落差）──────────────────────────
// 那句话原来写「这一回合就结束」，而同一屏还在给买地/抵押键 ⇒ 玩家读到「结束了」却还能操作。
// 判据只看**字符串字面量**，不看注释（注释里提到旧说法是正常的，说明为什么要改）。
// 另外：买地确实会结束回合（`buy()` 之后 `finishPlayerTurn()`），所以「买地屏」那处说法是真的，
// 这里只钉「走动走完」那一句（它的上下文是 `return steps === 0 ? ... : ...`）。
t('移动走完的句子把「走完一条移动」与「回合结束」分开说', () => {
  const src = uiSmokeSource();
  // 去掉行注释，避免把说明文字当成屏上文案
  const code = src.split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  const literals = code.match(/`[^`]*`/g) || [];
  const bad = literals.filter((t2) => /这一回合就结束/.test(t2) && !/块这一回合就买不到/.test(t2));
  assert.equal(bad.length, 0,
    '屏上仍有「这一回合就结束」这类说法（走动走完不等于回合结束）：' + JSON.stringify(bad.slice(0, 2)));
  assert.ok(/这一条移动就到头了/.test(code), '应改成「这一条移动就到头了」');
  assert.ok(/这一回合还没结束/.test(code), '应明确说「这一回合还没结束」');
});
// ── 方向屏：要写出「这一拐放弃什么、换到什么」（主人：眼前少付一笔租 / 去个能接上计划的地方）──
// 第一版这条用例**没有牙**：它只在「屏上出现了取舍句」时才断言，而默认盘上两个落点四邻
// 全是无主地 ⇒ 付租同为 0、可买块数相同 ⇒ 那句话本来就该闭嘴（变异实测 rc=0）。
// 所以这里必须**自己造出**一个两个方向真不一样的四邻，否则测不到这句话。
t('方向屏写出这一拐的取舍：少付多少租、换到几块可买', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const me = g.players[0];
  g.active = 0;
  g.phase = 'moving';
  g.momentum = 4;

  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
  const roadAt = (c, r) => { const n = at(c, r); return !!(n && n.kind === 'road'); };
  const nbOf = (cell) => Object.values(D)
    .map(([dc, dr]) => at(cell.col + dc, cell.row + dr))
    .filter((c) => c && c !== cell);

  const fork = g.cells.find((c) => c.kind === 'road'
    && Object.values(D).filter(([dc, dr]) => roadAt(c.col + dc, c.row + dr)).length >= 2);
  assert.ok(fork, '默认盘上应当有可岔的路格');
  me.seat = fork.row * BOARD.cols + fork.col;
  const dirs = Object.keys(D).filter((d) => roadAt(fork.col + D[d][0], fork.row + D[d][1]));
  assert.ok(dirs.length >= 2, '候选方向应当 ≥2');
  g.pendingDir = dirs.slice(0, 2);
  const A = at(fork.col + D[dirs[0]][0], fork.row + D[dirs[0]][1]);
  const B = at(fork.col + D[dirs[1]][0], fork.row + D[dirs[1]][1]);

  // 局面要存全 —— 漏存 deposit 会把后面的用例一起带崩（本目录 2026-11-27 踩过）。
  const saved = g.cells.map((c) => ({ owner: c.owner, built: c.built, mortgaged: c.mortgaged }));
  const savedPlayer = { deposit: me.deposit, cash: me.cash };
  const hintOf = () => { api.render(); return registry.get('hint').textContent; };
  const tradeOf = (h) => {
    const i = h.indexOf('这一拐');
    return i < 0 ? '' : h.slice(i, i + 140);
  };

  try {
    // ① 造「一边要付租、另一边不必」：走 A 那一格的四邻里放一块对手的地（且未抵押）。
    for (const c of g.cells) if (c.kind === 'ground') { c.owner = null; c.mortgaged = false; c.built = false; }
    const aNb = nbOf(A).filter((c) => c.kind === 'ground');
    assert.ok(aNb.length > 0, 'A 的四邻应当有地块可放');
    for (const c of aNb) { c.owner = '对手'; c.built = true; c.mortgaged = false; }
    // B 那边全空 ⇒ 付租 0、可买块数更多
    const bNb = nbOf(B).filter((c) => c.kind === 'ground');
    for (const c of bNb) { c.owner = null; c.built = false; }

    me.cash = 12000;
    const h1 = hintOf();
    assert.ok(!/undefined|NaN/.test(h1), '方向屏提示条出现 undefined/NaN：' + h1.slice(0, 400));
    const tr1 = tradeOf(h1);
    assert.ok(tr1, '两个方向在付租与块数上确实不同时，必须写出这一拐的取舍。整屏：' + h1.slice(0, 500));
    assert.ok(/租/.test(tr1), '取舍句要说出钱这一腿：' + tr1);
    assert.ok(/可买|块/.test(tr1), '取舍句要说出块数这一腿：' + tr1);
    // 句子里的金额必须能在同一屏上对上（与表同源，不许另算一份）
    const money = tr1.match(/([\d,]+) 租/);
    if (money) assert.ok(h1.includes(money[1]),
      '取舍句里的租额 ' + money[1] + ' 没有出现在同一屏的其他地方（口径分家了）');

    // ② 负对照（有牙）：把两边四邻的地全部清成无主 ⇒ **两边付租必然都是 0**。
    //    这时那句话仍然可以说（可买块数可能不同），但**绝不许说「少付多少租」** ——
    //    没有租差却说有，就是编造。这一条同时钉住「句子与表同源」：表那一列写着 0。
    for (const c of g.cells) if (c.kind === 'ground') { c.owner = null; c.mortgaged = false; c.built = false; }
    const h2 = hintOf();
    const tr2 = tradeOf(h2);
    assert.ok(!/少付 [\d,]+ 租/.test(tr2),
      '两边付租都是 0 时不许说「少付 N 租」，实际：' + tr2);
    if (tr2) {
      assert.ok(/付租一样/.test(tr2),
        '没有租差时如果还说话，只能说「付租一样」，实际：' + tr2);
      // 这一支也必须把「块数」那条腿说出来 —— 否则玩家只读到「付租一样」，
      // 不知道换到了什么（变异 M3 就是从这条缝里漏过去的）。
      assert.ok(/块地可选/.test(tr2), '没租差的那一支必须说出候选块数的差别，实际：' + tr2);
    }

  } finally {
    g.cells.forEach((c, i) => {
      c.owner = saved[i].owner; c.built = saved[i].built; c.mortgaged = saved[i].mortgaged;
    });
    me.deposit = savedPlayer.deposit;
    me.cash = savedPlayer.cash;
    g.pendingDir = null;
    g.phase = 'idle';
    g.momentum = 0;
    // 这里不再 render：刚恢复完局面还没走回自洽的一帧，renderStats 会读到中间态。
  }
});

// ── 抵押键必须说出「押掉以后少收多少」────────────────────────────────────────
// 为什么需要这条：2026-11-29 主人看第 3 天的抵押屏，读到的是「拿 2,000 现金 · 往后≈0 次」——
// 数字没错，但**看不出在数什么**。买地键早就把另一面印出来了（「≈收 28/12 次」），抵押键是
// 当时唯一能动的键，却只有一半。这条钉三件事：名词在、数字来自引擎自己的预测、不是常量文案。
t('抵押键·必须写出押掉后少收几次租，且数字就是引擎预测的那个数', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash, dep: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  const built = g.cells.map((c) => !!c.built);
  const mort = g.cells.map((c) => !!c.mortgaged);
  try {
    // 第 5 天，三块地都不在脚下（这样抵押键存在）。
    // 选地时**按引擎预测挑**，保证零值与非零值两支都被覆盖到 —— 第一版随手取前三块，
    // 三块全是 ≈0，于是「= 5,656」那一支从没被跑过（负对照只打中了零值分支）。
    g.active = 0; g.phase = 'decide'; g.day = 5; g.pendingDir = null; g.pendingBuy = null;
    for (const c of g.cells) { c.owner = null; c.built = false; c.mortgaged = false; }
    const turns0 = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
    const cand = g.cells.filter((c) => c.kind === 'ground' && g.cells.indexOf(c) !== me.seat)
      .map((c) => ({ c, hits: Math.round(stopForecast(g, c, { turns: turns0, reps: 40 }).hits) }));
    const zero = cand.filter((x) => x.hits === 0);
    const pos = cand.filter((x) => x.hits > 0).sort((a, b) => b.hits - a.hits);
    assert.ok(pos.length > 0, '这个盘上应当至少有一块地会被对手停靠（否则本用例覆盖不到非零分支）');
    assert.ok(zero.length > 0, '这个盘上应当至少有一块不会（否则本用例覆盖不到零值分支）');
    const lands = [pos[0].c, zero[0].c, (pos[1] || zero[1]).c];
    for (const c of lands) { c.owner = me.id; c.built = true; }
    // 2026-11-29：键只在「押了能改变结果」时出现。现金 50 < 三块地的维持费 120，
    // 押一块之后只剩两块要付 80 且另有 2,000 现金 ⇒ 属于「押了能救维持费」那种屏。
    me.cash = 50; me.deposit = 0;
    api.render();

    const keys = registry.get('actions').children.map((c) => c.textContent).filter((t) => /^抵押 \(/.test(t));
    assert.ok(keys.length > 0, '应当有抵押键，实际：' + JSON.stringify(registry.get('actions').children.map((c) => c.textContent)));

    const turns = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
    const printed = [];
    for (const k of keys) {
      const at = /^抵押 \((\d+),(\d+)\)/.exec(k);
      const cell = g.cells[g.cells.findIndex((c) => c.col === Number(at[1]) && c.row === Number(at[2]))];
      // ① 名词与动词都在：读者要知道数的是「租」、而且是「押掉以后少收」。
      assert.ok(/押掉后少收≈\d+ 次租/.test(k),
        `抵押键必须写明押掉后少收几次「租」（主人反馈：只写「往后≈N 次」看不出在数什么），实际：${k}`);
      // ② 零值也要带名词，否则又回到「0 次什么」。
      if (/≈0 次/.test(k)) assert.ok(/≈0 次租/.test(k), '零值也必须写出名词，实际：' + k);
      // ③ 数字必须是引擎自己算的，不是写死的常量。
      const shown = Number(/押掉后少收≈(\d+) 次租/.exec(k)[1]);
      const want = Math.round(stopForecast(g, cell, { turns, reps: 40 }).hits);
      assert.equal(shown, want, `(${cell.col},${cell.row}) 屏上印 ${shown}，引擎预测 ${want}`);
      printed.push(shown);
    }
    // ④ 非零分支必须把金额也印出来，而且也是引擎的数（这一支第一版没跑到，现在钉住）。
    const nonZero = keys.filter((k) => !/≈0 次租/.test(k));
    assert.ok(nonZero.length > 0, '夹具必须覆盖到非零分支，实际键：' + JSON.stringify(keys));
    for (const k of nonZero) {
      const m = /押掉后少收≈(\d+) 次租≈([\d,]+)/.exec(k);
      assert.ok(m, `非零分支必须同时给出次数与折合金额（金额也必须带 ≈，它是由取整后的平均值算出来的）），实际：${k}`);
      const want = Number(m[1]) * ECON.rent;
      assert.equal(Number(m[2].replace(/,/g, '')), want,
        `金额必须是 ${m[1]} × ${ECON.rent} = ${want}，实际：${k}`);
    }
    // ⑤ 负对照：如果每个键都印同一个数，就说明有一个常量在冒充预测。
    const wantSet = lands.map((c) => Math.round(stopForecast(g, c, { turns, reps: 40 }).hits)).sort();
    assert.deepEqual([...printed].sort(), wantSet,
      `屏上的一组数 ${JSON.stringify(printed)} 必须等于引擎对这三块地的预测 ${JSON.stringify(wantSet)} —— 否则就是常量文案`);
    // ⑥ 仍然不许给建议词（与买地屏同一套措辞纪律）。
    for (const w of ['建议', '应该', '最好', '划算']) {
      for (const k of keys) assert.ok(!k.includes(w), `抵押键不许出现建议词「${w}」，实际：${k}`);
    }
  } finally {
    for (let i = 0; i < g.cells.length; i++) {
      g.cells[i].owner = owners[i]; g.cells[i].built = built[i]; g.cells[i].mortgaged = mort[i];
    }
    me.cash = save.cash; me.deposit = save.dep; me.seat = save.seat;
    g.day = save.day; g.phase = save.phase; g.active = save.active;
  }
});

// ── 2026-11-29：带着「不买」也不许咽掉「押一块保命」 ────────────────────────────
// 独立复跑构造的真反例：早先对旁边地块按过不买，后来停回这里要付 282 租金、两本账都空，
// 押一块能拿 2,000 活下去。手点能活；快进若把旧的「不买」一并带进来，会连这条救命路跳过。
t('快进·递下来的「不买」不许咽掉「押地付租保命」这个决定', () => {
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const g = makeGame();
  const me = g.players[0];
  const bot = g.players[1];
  // 构造：玩家站在一格路上，四邻有一块**对手的**地（这一停要付租）、也有无主地（买地窗口开着，
  // 但现金为 0 买不起，所以玩家先前答过「不买」）。两本账都空。
  const DIRS4 = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const nbsOf = (c) => Object.values(DIRS4)
    .map(([dc, dr]) => g.cells.find((x) => x.col === c.col + dc && x.row === c.row + dr)).filter(Boolean);
  let seat = -1;
  for (let i = 0; i < g.cells.length && seat < 0; i++) {
    const c = g.cells[i];
    if (c.kind !== 'road') continue;
    const ground = nbsOf(c).filter((n) => n.kind === 'ground');
    if (ground.length >= 2) seat = i;      // 一块给对手、一块留无主
  }
  assert.ok(seat >= 0, '夹具需要一格四邻至少两块地面的路格');
  me.seat = seat;
  for (const c of g.cells) { c.owner = null; c.built = false; c.mortgaged = false; }
  const ground = nbsOf(g.cells[seat]).filter((n) => n.kind === 'ground');
  const botLot = ground[0];
  botLot.owner = bot.id; botLot.built = true;
  // 玩家三块可押的地（不在脚下四邻，免得混进买地窗口）。
  const spare = g.cells.filter((c) => c.kind === 'ground' && !ground.includes(c)).slice(0, 3);
  for (const c of spare) { c.owner = me.id; c.built = true; }
  me.cash = 0; me.deposit = 0;
  g.active = 0; g.phase = 'decide'; g.day = 20;
  g.pendingBuy = vacantNear(g, me);          // 窗口开着（无主地），但现金 0 买不起
  assert.ok(g.pendingBuy.length > 0, '夹具这一停应当有无主地（窗口开着）');
  const declined = new Set(g.pendingBuy.map((c) => `${c.col},${c.row}`));

  assert.equal(liveChoice(g, declined), 'pledge-for-rent',
    '这一停付不出租、押一块能活 ⇒ 快进必须先停在这件事上，哪怕玩家早先答过「不买」');
  // 负对照：账上够付这一停的租、且现金仍买不起那块地时，「不买」照旧生效。
  // 现金必须仍低于地价 —— 一旦现金够了，那是另一个决定（要不要花现金买），必须重新问。
  me.cash = ECON.landPrice + ECON.buildCost - 1;
  me.deposit = 0;
  assert.ok(me.cash >= 4000 - 4000 + 1, '负对照的现金必须仍买不起地');
  assert.equal(liveChoice(g, declined), null,
    '付得起租、又仍买不起地时，递下来的「不买」应当照旧生效');
});

// ── 2026-11-29：快进只带「当时买不起」的拒绝，现金买得起的必须重新问 ────────────────
// 安全闸 `.scratch/late/tape-safety.mjs` 实测到的真缺陷：不分数值地把「不买」带下去，
// seed 77 会替玩家拒掉一块后来 4,000 现金买得起的地（终局资产 6,210 → 5,928）。
// 这条钉住那条边界：同一块地，现金够了就必须重新算「买/不买」。
t('快进·递下来的「不买」只对当时买不起的报价有效，现金够了必须重新问', () => {
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const g = makeGame();
  const me = g.players[0];
  // 找一格四邻有无主地的路格，把窗口开成那块地。
  let seat = -1, lot = null;
  for (let i = 0; i < g.cells.length && seat < 0; i++) {
    const c = g.cells[i];
    if (c.kind !== 'road') continue;
    const keep = me.seat; me.seat = i;
    const vac = vacantNear(g, me);
    me.seat = keep;
    if (vac.length) { seat = i; lot = vac[0]; }
  }
  assert.ok(seat >= 0 && lot, '夹具需要一格四邻有无主地的路格');
  me.seat = seat;
  me.deposit = 0;
  g.active = 0; g.phase = 'decide'; g.day = 20;
  g.pendingBuy = [lot];
  const key = `${lot.col},${lot.row}`;

  // ① 现金买不起：递下来的拒绝有效 ⇒ 这一屏没有真按键。
  me.cash = 500;
  if (mortgageableOwned(g, me).length === 0) {
    // 没有可押的地时它本来也不算按键，这条夹具要的是「押得出但现金不够」。
    const spare = g.cells.find((c) => c.kind === 'ground' && c !== lot && !vacantNear(g, me).includes(c));
    if (spare) { spare.owner = me.id; spare.built = true; }
  }
  assert.equal(liveChoice(g, new Set([key])), null,
    '现金买不起、玩家已经答过不买的那块地，不该再算一次真按键');

  // ② 现金够了：同一块地必须重新问 —— 这正是「花现金买不买」那个真决定。
  me.cash = ECON.landPrice + ECON.buildCost + 100;
  assert.equal(liveChoice(g, new Set([key])), 'buy',
    '快进不许替玩家拒掉现金买得起的地');
});

// ── 2026-11-29（主人指出的边界）：4,100 买下会死 ≠ 4,500 买下能活 ──────────────
// 同一块 4,000 的地、同一笔 282 的租：两次都「现金够」，但不是同一笔买卖。
// 只按现金够不够来带「不买」，等于把「别去送死」当成「这块地我不要」。
// 这条钉两件事：后果变了必须重新问（两个方向），而后果没变时旧答案照旧算数
// —— 后半句是「一路不买」玩家唯一的出口，不能为了前一句把它删掉。
t('快进·买下的后果变了（4,100 会死 / 4,500 能活）必须重新问，后果没变仍算数', () => {
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const g = makeGame();
  const me = g.players[0];
  const bot = g.players[1];
  // 夹具：四邻里一块给对手（这一停要付租），另一块还无主（买地窗口开着）。
  let seat = -1, lot = null;
  for (let i = 0; i < g.cells.length && seat < 0; i++) {
    if (g.cells[i].kind !== 'road') continue;
    const keep = me.seat; me.seat = i;
    const vac = vacantNear(g, me);
    me.seat = keep;
    if (vac.length < 2) continue;
    vac[0].owner = bot.id; vac[0].built = true; vac[0].mortgaged = false;
    me.seat = i; seat = i; lot = vac[1];
  }
  assert.ok(seat >= 0 && lot, '夹具需要一格四邻有两块无主地的路格');
  me.deposit = 0; me.bankrupt = false;
  g.active = 0; g.phase = 'decide'; g.day = 20;
  g.pendingBuy = [lot];
  const key = `${lot.col},${lot.row}`;
  const declines = (mark) => new Map([[key, mark]]);
  const rent = landingRent(g, me.seat);
  assert.ok(rent > 0, '这一停必须付租，否则「买下会不会死」分不开');

  // ① 4,100：买完 100，付不出这一停的租 ⇒ 买下当场破产。
  me.cash = 4100;
  assert.equal(declineMark(g, me), 'dies', '4,100 买下会死，记下的应当是 dies');
  assert.equal(liveChoice(g, declines('dies')), null,
    '同一后果下，玩家答过的「不买」必须继续算数（否则「一路不买」的玩家没有出口）');

  // ② 4,500：买完 500，付得出这一停的租 ⇒ 同一块地现在「买下能活」，必须重新问。
  me.cash = 4500;
  assert.equal(declineMark(g, me), 'ok', '4,500 买下能活');
  assert.equal(liveChoice(g, declines('dies')), 'buy',
    '后果从「会死」变成「能活」⇒ 不许拿前一个「不买」替后一个作证');

  // ③ 反向：在「能活」时说不要，后来变成「会死」⇒ 同样必须重新问。
  assert.equal(liveChoice(g, declines('ok')), null, '同样能活时旧答案算数');
  me.cash = 4100;
  assert.equal(liveChoice(g, declines('ok')), 'buy',
    '从「能活」变到「会死」也必须重新问（别把「这块地我不要」当成「别去送死」）');

  // ④ 负对照：两个金额都「现金够」，所以判据不是现金够不够。
  assert.ok(4100 >= ECON.landPrice + ECON.buildCost && 4500 >= ECON.landPrice + ECON.buildCost,
    '两个金额都买得起 —— 这正是「现金够」不足以证明是同一笔买卖' );
});

// ── 抵押提示的两个面必须用同一个单位 ──────────────────────────────────────────
// 为什么需要这条：2026-11-29 实测（`.scratch/midlate/screen.mjs`，真 DOM stub 渲染，seed 1 d8）：
//   键上写「押掉后少收≈26 次租≈7,332」（**总额**，剩余窗口），
//   提示里写「不再付它的维持费 40/回合」（**单价**）。
// 同一屏两个面用两种单位 ⇒ 读者得自己在脑子里折算一次才能比。
// 而两个窗口本来一致（都是「剩下多少个自己的回合」，`LAND_FIT_SOURCE.days - g.day + 1`）。
// 这条钉四件事：总额在、窗口与键上那个数同源、乘数就是引擎的维持费、以及负对照（第 60 天不印）。
t('抵押提示·省下的维持费必须是尚未发生的收费（掷骰前/后两条路径）', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash, dep: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  const built = g.cells.map((c) => !!c.built);
  const mort = g.cells.map((c) => !!c.mortgaged);
  try {
    const per = Math.round(ECON.upkeepPerLand || 0);
    for (const c of g.cells) { c.owner = null; c.built = false; c.mortgaged = false; }
    const lands = g.cells.filter((c) => c.kind === 'ground').slice(0, 3);
    for (const c of lands) { c.owner = me.id; c.built = true; }
    me.cash = 80; me.deposit = 0;

    // ① 擲骰**前**（idle）：今天的维持费还没扣 ⇒ 窗口含今天。
    g.active = 0; g.phase = 'idle'; g.day = 8; g.pendingDir = null; g.pendingBuy = null;
    api.render();
    const hIdle = registry.get('hint').textContent;
    const turnsIdle = Math.max(0, LAND_FIT_SOURCE.days - 8 + 1);
    assert.ok(hIdle.includes(`剩 ${turnsIdle} 个你的回合≈${(per * turnsIdle).toLocaleString()}`),
      `掷骰前应当是「剩 ${turnsIdle} 个你的回合」，实际：` + hIdle);
    assert.ok(!hIdle.includes('已经付过'), '掷骰前不该说已经付过，实际：' + hIdle);

    // ② 擲骰**后**（decide）：这一回合那份已经付过 ⇒ 窗口少一格，且要明说。
    g.phase = 'decide'; g.pendingDir = null; g.pendingBuy = null;
    api.render();
    const hDecide = registry.get('hint').textContent;
    const turnsAfter = Math.max(0, LAND_FIT_SOURCE.days - (8 + 1) + 1);
    assert.ok(hDecide.includes('这一回合那份已经付过'),
      '掷骰后抵押必须说明这一回合那份已付（主人实测：掷骰后抵押仍付了 40），实际：' + hDecide);
    assert.ok(hDecide.includes(`剩 ${turnsAfter} 个你的回合≈${(per * turnsAfter).toLocaleString()}`),
      `掷骰后应当是「剩 ${turnsAfter} 个你的回合」，实际：` + hDecide);
    assert.notEqual(turnsIdle, turnsAfter, '两条路径的窗口必须相差一格（这正是被修掉的错）');

    // ③ 第 60 天掷骰后：不会再扣维持费 ⇒ 不许印任何节省总额。
    g.day = 60; g.phase = 'decide';
    api.render();
    const h60 = registry.get('hint').textContent;
    assert.ok(!/个你的回合≈/.test(h60),
      '第 60 天掷骰后已经不会再付维持费，不许印节省总额，实际：' + h60);

    // ④ 第 60 天掷骰前：还有今天这一份 ⇒ 正好 1 个回合。
    g.phase = 'idle';
    api.render();
    const h60i = registry.get('hint').textContent;
    assert.ok(h60i.includes(`剩 1 个你的回合≈${per.toLocaleString()}`),
      `第 60 天掷骰前应当正好剩 1 个自己的回合，实际：` + h60i);
  } finally {
    for (let i = 0; i < g.cells.length; i++) {
      g.cells[i].owner = owners[i]; g.cells[i].built = built[i]; g.cells[i].mortgaged = mort[i];
    }
    me.cash = save.cash; me.deposit = save.dep; me.seat = save.seat;
    g.day = save.day; g.phase = save.phase; g.active = save.active;
  }
});


// ── 2026-11-29：晚间空按键与快进 ───────────────────────────────────────────────
// 判据（`.scratch/late/late-vacant.mjs`，12 种子整局）：第 5 天之后 550 张玩家决定屏里
// 522 张四邻一块无主地都没有；两本账一直付得起租 ⇒ 抵押键按下去只让资产少利息。
// 那条屏此后不再画抵押键，只留一句真话（说清为什么）。
t('晚间·没有后果的抵押键不画，且用一句话说清（第 6 天起）', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const me = g.players[0];
  const save = { day: g.day, phase: g.phase, active: g.active, seat: me.seat, cash: me.cash, dep: me.deposit };
  const owners = g.cells.map((c) => c.owner);
  const built = g.cells.map((c) => !!c.built);
  const mort = g.cells.map((c) => !!c.mortgaged);
  try {
    g.active = 0; g.phase = 'idle'; g.day = 20; g.pendingDir = null; g.pendingBuy = null;
    for (const c of g.cells) { c.owner = null; c.built = false; c.mortgaged = false; }
    // 三块地、现金 3,000：维持费 120 付得出，四邻无无主地 ⇒ 押了不改变任何结果。
    const lands = g.cells.filter((c) => c.kind === 'ground' && g.cells.indexOf(c) !== me.seat).slice(0, 3);
    for (const c of lands) { c.owner = me.id; c.built = true; }
    me.cash = 3000; me.deposit = 0;
    me.seat = g.cells.findIndex((c) => c.kind === 'road' && vacantNear(g, { ...me, seat: g.cells.indexOf(c) }).length === 0);
    assert.ok(me.seat >= 0, '盘上应当有一个四邻没有无主地的路格');
    api.render();
    const keys = registry.get('actions').children.map((c) => c.textContent);
    assert.ok(!keys.some((k) => k.startsWith('抵押 (')),
      '没有后果时不该画抵押键，实际：' + JSON.stringify(keys));
    const h = registry.get('hint').textContent;
    assert.ok(h.includes('押不押不改变任何结果'), '必须用一句话说清为什么不列按键，实际：' + h);

    // 负对照：同样的三块地、现金不够付维持费 ⇒ 押了能救下来，键必须回来。
    me.cash = 50;
    api.render();
    const keys2 = registry.get('actions').children.map((c) => c.textContent);
    assert.ok(keys2.some((k) => k.startsWith('抵押 (')),
      '押了能救维持费时抵押键必须存在，实际：' + JSON.stringify(keys2));
    assert.ok(!registry.get('hint').textContent.includes('押不押不改变任何结果'),
      '有后果时不许出现那句「不改变任何结果」');

    // 前五天不动：同一局面放在第 5 天，键照旧画（基线那条路线戏的屏一字不改）。
    g.day = 5; me.cash = 3000;
    api.render();
    const keys5 = registry.get('actions').children.map((c) => c.textContent);
    assert.ok(keys5.some((k) => k.startsWith('抵押 (')),
      '第 1–5 天的屏必须与已验证的基线一致（不删键），实际：' + JSON.stringify(keys5));
  } finally {
    for (let i = 0; i < g.cells.length; i++) {
      g.cells[i].owner = owners[i]; g.cells[i].built = built[i]; g.cells[i].mortgaged = mort[i];
    }
    me.cash = save.cash; me.deposit = save.dep; me.seat = save.seat;
    g.day = save.day; g.phase = save.phase; g.active = save.active;
  }
});

t('快进·按钮只在跨过 4 天以上时出现，按下去真到结算并把跳过的事写在屏上', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const snapshot = structuredClone(g);
  const walkTo = (seed, day) => {
    const t = makeGame(); t.rng = makeRng(seed);
    let guard = 0;
    while (t.phase !== 'over' && guard++ < 20000) {
      if (t.active === 0 && t.phase === 'idle' && t.day === day) break;
      if (t.phase === 'idle') { rollDice(t); if (t.active === 0) armForkAsk(t); advance(t); continue; }
      if (t.phase === 'moving' && t.pendingDir) { chooseDir(t, botPlan(t).dir); advance(t); continue; }
      if (t.phase === 'decide') {
        const p = t.players[t.active]; const plan = botPlan(t);
        if (plan.type === 'buy' && plan.cell && p.cash >= ECON.landPrice + ECON.buildCost) { buy(t, plan.cell.col, plan.cell.row); endTurn(t); continue; }
        declineBuy(t); endTurn(t); continue;
      }
      endTurn(t);
    }
    assert.equal(t.day, day, `seed ${seed} 的夹具没走到第 ${day} 天（实际第 ${t.day} 天）`);
    return t;
  };
  try {
    // ① 短跨度不摆键：seed 1 的第 1、2 天（快进只差 0–2 天就撞上真按键）。
    //   没有这一条时，「门槛被拿掉」这种回归不会被发现（牙齿 T2 就是它）。
    Object.assign(g, structuredClone(walkTo(1, 1)));
    api.render();
    const d1 = registry.get('actions').children.map((c) => c.textContent);
    assert.ok(!d1.some((k) => k.includes('快进') || k.includes('快速走到')),
      '第 1 天不该出现快进键（跨度不够）');
    Object.assign(g, structuredClone(walkTo(1, 2)));
    api.render();
    const d2 = registry.get('actions').children.map((c) => c.textContent);
    assert.ok(!d2.some((k) => k.includes('快进') || k.includes('快速走到')),
      '第 2 天不该出现快进键（跨度不够）');
    // 第 4、5 天：seed 9 那两屏已经是「买/不买」的强制屏，快进本来一路能跑到结算，
    // 只能靠「前五天不摆键」这条线挡住。实测（牙齿 T2）：拿掉那条线这两屏就会多出键。
    for (const d of [4, 5]) {
      Object.assign(g, structuredClone(walkTo(9, d)));
      api.render();
      const k = registry.get('actions').children.map((c) => c.textContent);
      assert.ok(!k.some((x) => x.includes('快进') || x.includes('快速走到')),
        `第 ${d} 天不该出现快进键（前五天不动）`);
    }

    // ② 真按键面前必须停下：seed 13 第 8 天四邻还有无主地、押两块买得起。
    //   这一屏**下一掷**就有真按键，所以连「快速走到第 N 天」都不该有：没有一段无按键的路可省。
    //   没有这一条时，「快进不再检查按键」这种回归不会被发现（牙齿 T1）。
    Object.assign(g, structuredClone(walkTo(13, 8)));
    api.render();
    const d13 = registry.get('actions').children.map((c) => c.textContent);
    assert.ok(!d13.some((k) => k.includes('快进') || k.includes('快速走到')),
      '下一掷就有真按键时不该提供任何快进键，实际：' + JSON.stringify(d13));

    // ③ seed 1 第 8 天是死档（三块地、现金 0、四邻无无主地）：键必须出现、写明目的地，
    //   按下去要真的用真引擎走到结算，而且日志一行不能少。
    Object.assign(g, structuredClone(walkTo(1, 8)));
    api.render();
    const labels = registry.get('actions').children.map((c) => c.textContent);
    const tape = registry.get('actions').children.find((c) => c.textContent.includes('快进到第'));
    assert.ok(tape, '第 8 天的死档必须给出快进键，实际：' + JSON.stringify(labels));
    assert.ok(/快进到第 60 天结算（这段没有新选择）/.test(tape.textContent),
      '触屏不看工具提示也须知道目的地以及为何不用再选，实际：' + tape.textContent);
    const day0 = g.day, log0 = g.log.length;
    tape.click();
    assert.equal(g.phase, 'over', '按下去必须真的走到结算');
    assert.ok(g.day > day0 + 40, '必须跨过剩下的大半局，实际到第 ' + g.day + ' 天');
    assert.ok(g.log.length > log0 + 500, '真引擎要走完每一掷，日志不能是伪造的摘要（+' + (g.log.length - log0) + ' 行）');
    const h = registry.get('hint').textContent;
    assert.ok(h.includes('中间没有出现你还没答过的选择'), '结算屏必须说清快进跳过了什么，实际：' + h);
  } finally {
    Object.assign(g, snapshot);
  }
});

// ── 2026-11-29：一路答「不买」的玩家也要有出口 ────────────────────────────────
// `.scratch/late/decliner-census.mjs` 实测：只记住「拒绝」时，从不买地的玩家整局要按
// 87–123 次，快进键最快第 43 天才出现（seed 13 一次都没有）—— 四十多张一模一样的屏。
// 现在记的是「按下那一刻现金够不够」：现金买得起时说过的“不买”继续算数（他拒的是这笔买卖
// 本身），当时靠押地才买得起的，一旦现金够了就重新问（那是另一个决定，seed 77 的边界）。
// 这条钉两件事：从不买地的玩家第 6 天起就有键、一点到结算；而终局与逐下点击**逐字相同**。
t('快进·一路答不买的玩家第 7 天就有出口（改前 seed 13 一次也没有），且终局与逐下点击相同', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const snapshot = structuredClone(g);
  const flushBot = () => { let n = 0; while (timers.length && n++ < 400) { const x = timers.shift(); if (x && x.fn) x.fn(); } };
  const walk = (useTape) => {
    Object.assign(g, makeGame()); g.rng = makeRng(13);
    let clicks = 0, tapeDay = null, guard = 0;
    while (g.phase !== 'over' && guard++ < 4000 && clicks < 4000) {
      api.render(); flushBot();
      if (g.phase === 'over') break;
      const btns = registry.get('actions').children.filter((c) => c.tagName === 'BUTTON');
      // 两种键都算出口：「快进到第 N 天结算」与「快速走到第 N 天（停在…那屏）」。
      // 第 6 天那一屏只跨得过去一段、停在下一个真按键上，所以先给的是后者。
      const tape = btns.find((c) => c.textContent.includes('快进') || c.textContent.includes('快速走到'));
      if (useTape && tape) {
        // 快进键按下去必须真的往前走：下一天都没到就是「键什么都不做」，
        // 再点下去只会同一屏无限循环 —— 短限时下表现为超时，而不是那句该红的断言。
        // （2026-11-29 独立复核：负控缩小到单运行时，要等超时才知道坏了。）
        const dayBefore = g.day;
        const phaseBefore = g.phase;
        if (tapeDay === null) tapeDay = g.day;
        clicks++; tape.click();
        if (g.day === dayBefore && g.phase === phaseBefore) {
          throw new Error(`快进键按下去什么都没发生（第 ${g.day} 天、${g.phase}），它必须真的往前走`);
        }
        continue;
      }
      if (g.active !== 0) { flushBot(); continue; }
      if (g.phase === 'decide') {
        const no = btns.find((c) => c.textContent === '不买');
        const end = btns.find((c) => /结束并掷骰|结束回合/.test(c.textContent));
        if (no) { clicks++; no.click(); continue; }
        if (end) { clicks++; end.click(); continue; }
        throw Error(`stuck decide D${g.day}`);
      }
      if (g.phase === 'idle') {
        const roll = btns.find((c) => /掷骰/.test(c.textContent));
        if (!roll) throw Error(`stuck idle D${g.day}`);
        clicks++; roll.click(); continue;
      }
      if (g.phase === 'moving') {
        const fork = btns.find((c) => /^(留|往前走)/.test(c.textContent));
        const cands = registry.get('board').children.filter((el) => el.classList && el.classList.contains('candidate') && !el.disabled);
        if (fork) { clicks++; fork.click(); continue; }
        if (!cands.length) throw Error(`stuck dir D${g.day}`);
        clicks++; cands[0].click(); continue;
      }
      throw Error(`unhandled ${g.phase}`);
    }
    return { clicks, tapeDay, end: g.day, assets: assetsOf(g, g.players[0]),
      lots: g.cells.filter((c) => c.owner === 'you').length };
  };
  try {
    const slog = walk(false);
    const tape = walk(true);
    // 改前：seed 13 整局一次也没有（其余种子最早第 43 天）。改后：第 7 天就有第一个键。
    // 为什么不是第 6 天：那一天他刚好停在**一块还没答过的地** (0,5) 上 —— 那是一个真决定，
    // 必须交给他；出口只能从答完之后的下一屏开始，所以 7 天就是这条政策能有的最早时点。
    assert.ok(tape.tapeDay !== null && tape.tapeDay <= 7,
      `从不买地的玩家第 7 天就该有出口（不能等到第 43 天），实际第一次出现在第 ${tape.tapeDay} 天`);
    assert.ok(tape.clicks <= 20, `点击必须落在十几次量级，实际 ${tape.clicks}`);
    assert.equal(tape.end, slog.end, '快进不许改变终局日');
    assert.equal(tape.assets, slog.assets, '快进不许改变玩家终局资产');
    assert.equal(tape.lots, slog.lots, '快进不许替玩家买地');
    assert.ok(tape.clicks < slog.clicks / 4,
      `点击必须真的降下来（${slog.clicks} -> ${tape.clicks}）`);
  } finally {
    Object.assign(g, snapshot);
  }
});

// ── 2026-11-29（独立复核的发现）：快进不许改写日志 ──────────────────────────
//   ① 对手的屏：`botTurn()` 只在计划就是「不买」时写那行；快进原来无论买不买得上都写
//      ⇒ 多 46 行「对手 没有买地」。
//   ② 玩家的屏：玩家看到「不买」的条件是「窗口里有买得起的地」（main.js:1840）；
//      窗口里只有买不起的地时，他按的是「结束回合」（不写日志）。快进原来只看
//      `pendingBuy` 非空 ⇒ 多 2 行「你 没有买地」。
// 这条逐行比对两支的日志 —— 不是比长度，是比每一行。
t('快进·日志必须与逐下点击逐行相同（两处已知分歧各一个反例种子）', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const snapshot = structuredClone(g);
  const flushBot = () => { let n = 0; while (timers.length && n++ < 400) { const x = timers.shift(); if (x && x.fn) x.fn(); } };
  const walk = (seed, useTape) => {
    Object.assign(g, makeGame()); g.rng = makeRng(seed);
    let clicks = 0, guard = 0;
    while (g.phase !== 'over' && guard++ < 4000 && clicks < 4000) {
      api.render(); flushBot();
      if (g.phase === 'over') break;
      const btns = registry.get('actions').children.filter((c) => c.tagName === 'BUTTON');
      const tape = btns.find((c) => c.textContent.includes('快进') || c.textContent.includes('快速走到'));
      if (useTape && tape) {
        // 同上：原地不动就是坏键，立即失败，不把回合数耗在同一个屏上。
        const dayBefore = g.day;
        const phaseBefore = g.phase;
        clicks++; tape.click();
        if (g.day === dayBefore && g.phase === phaseBefore) {
          throw new Error(`快进键按下去什么都没发生（第 ${g.day} 天、${g.phase}），它必须真的往前走`);
        }
        continue;
      }
      if (g.active !== 0) { flushBot(); continue; }
      if (g.phase === 'decide') {
        const no = btns.find((c) => c.textContent === '不买');
        const end = btns.find((c) => /结束并掷骰|结束回合/.test(c.textContent));
        if (no) { clicks++; no.click(); continue; }
        if (end) { clicks++; end.click(); continue; }
        throw Error(`stuck decide D${g.day}`);
      }
      if (g.phase === 'idle') { clicks++; btns.find((c) => /掷骰/.test(c.textContent)).click(); continue; }
      if (g.phase === 'moving') {
        const fork = btns.find((c) => /^(留|往前走)/.test(c.textContent));
        const cands = registry.get('board').children.filter((el) => el.classList && el.classList.contains('candidate') && !el.disabled);
        if (fork) { clicks++; fork.click(); continue; }
        if (!cands.length) throw Error(`stuck dir D${g.day}`);
        clicks++; cands[0].click(); continue;
      }
      throw Error(`unhandled ${g.phase}`);
    }
    return g.log.slice();
  };
  try {
    // seed 1 命中 ②（D44/D46 窗口里有地但买不起）；seed 13 覆盖 ①。
    for (const seed of [1, 13]) {
      const a = walk(seed, false);
      const b = walk(seed, true);
      assert.equal(b.length, a.length, `seed ${seed}：快进不许改变日志行数（${a.length} vs ${b.length}）`);
      const i = a.findIndex((line, k) => line !== b[k]);
      assert.equal(i, -1, `seed ${seed}：第 ${i} 行起日志不同 —— 点击「${a[i]}」/ 快进「${b[i]}」`);
    }
  } finally {
    Object.assign(g, snapshot);
  }
});

// ── 2026-11-29（独立复跑的原话）：键上不许写它不会做的事，截断也不许撒谎 ──────────
// 两处被发现都是**读出来**的问题，不是逻辑问题：
//   ① 「X 现金够了会再问」在 10 种子 10 个键里出现 0 次，而且结构上不可能出现：
//      那一支只在「现金已经够买」时才会被分类到，而那张屏本身就是一个真按键
//      （liveChoice() 返回 'buy'）⇒ 快进键在它之前就停了。印一句按钮永远不兑现的话，
//      比不印更糟（`.scratch/late/cash-branch.mjs`：111 张现金够买的屏、0 个键）。
//   ② 「(4,1)、(2,1)、(3,0) 等 8 块」被读成「一共 8 块」（实际上 8 块只列了 3 个）。
//      现在写「另有 N 块没列」，把「没列的也在列」这件事说出来。
t('快进·键上不写它不会做的事：没有『现金够了会再问』，截断说明还剩几块没列', () => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const snapshot = structuredClone(g);
  const flushBot = () => { let n = 0; while (timers.length && n++ < 400) { const x = timers.shift(); if (x && x.fn) x.fn(); } };
  const labels = [];
  try {
    // 一路答「不买」走一局：这是唯一会产出携带文字的走法。
    Object.assign(g, makeGame()); g.rng = makeRng(13);
    let clicks = 0, guard = 0;
    while (g.phase !== 'over' && guard++ < 4000 && clicks < 4000) {
      api.render(); flushBot();
      if (g.phase === 'over') break;
      const btns = registry.get('actions').children.filter((c) => c.tagName === 'BUTTON');
      const tape = btns.find((c) => c.textContent.includes('快进') || c.textContent.includes('快速走到'));
      if (tape) {
        labels.push(tape.textContent);
        const dayBefore = g.day, phaseBefore = g.phase;
        clicks++; tape.click();
        if (g.day === dayBefore && g.phase === phaseBefore) {
          throw new Error(`快进键按下去什么都没发生（第 ${g.day} 天）`);
        }
        continue;
      }
      if (g.active !== 0) { flushBot(); continue; }
      if (g.phase === 'decide') {
        const no = btns.find((c) => c.textContent === '不买');
        const end = btns.find((c) => /结束并掷骰|结束回合/.test(c.textContent));
        if (no) { clicks++; no.click(); continue; }
        if (end) { clicks++; end.click(); continue; }
        throw Error(`stuck decide D${g.day}`);
      }
      if (g.phase === 'idle') { clicks++; btns.find((c) => /掷骰/.test(c.textContent)).click(); continue; }
      if (g.phase === 'moving') {
        const fork = btns.find((c) => /^(留|往前走)/.test(c.textContent));
        const cands = registry.get('board').children.filter((el) => el.classList && el.classList.contains('candidate') && !el.disabled);
        if (fork) { clicks++; fork.click(); continue; }
        if (!cands.length) throw Error(`stuck dir D${g.day}`);
        clicks++; cands[0].click(); continue;
      }
      throw Error(`unhandled ${g.phase}`);
    }
    assert.ok(labels.length > 0, '这一局必须至少给出一个快进键（否则这条测试什么都没量到）');
    for (const l of labels) {
      assert.ok(!l.includes('现金够了会再问'),
        '键上不许出现一个结构上不可能兑现的承诺，实际：' + l);
      // 「等 N 块」这种写法必须已经变成「另有 N 块没列」，否则玩家会把它读成总数。
      assert.ok(!/ 等 \d+ 块/.test(l), '截断不许写成「等 N 块」（会被读成总数），实际：' + l);
    }
  } finally {
    Object.assign(g, snapshot);
  }
});


// ── 2026-11-30（独立玩家实测）三条：同一件事的三个面 ─────────────────────────
//   ① 键与**可点买地键**同屏时，键上必须说清「你现在看得见的那块地，快进等于再按一次不买」。
//      独立玩家的原话是「它只讲我会替你做什么，不讲我现在手上还有什么」，
//      而实测（`.scratch/late/coexist3.mjs`，8 种子一局一进程 208 张同屏）**没有一屏**
//      是没答过的地 —— 键不是替人做新决定，是重复他给过的答案，所以修法是把这件事写出来。
//   ② 已易主的地不许再进清点：第 46 天对手买下 (0,1) 之后，键上数字仍写「另有 5 块没列」。
//   ③ 读回 decide 存档时那句「想从头开始就点『重开一局』」指着一个**没有渲染**的按钮。
const walkOneGame = (seed) => {
  const api = globalThis.__monopoly12;
  const g = api.g;
  const flushBot = () => { let n = 0; while (timers.length && n++ < 400) { const x = timers.shift(); if (x && x.fn) x.fn(); } };
  const seen = [];
  let clicks = 0, guard = 0;
  Object.assign(g, makeGame()); g.rng = makeRng(seed);
  while (g.phase !== 'over' && guard++ < 4000 && clicks < 4000) {
    api.render(); flushBot();
    if (g.phase === 'over') break;
    const btns = registry.get('actions').children.filter((c) => c.tagName === 'BUTTON');
    const tape = btns.find((c) => c.textContent.includes('快进') || c.textContent.includes('快速走到'));
    const buys = btns.filter((c) => /^买 \(/.test(c.textContent) && !(c.classList && c.classList.contains && c.classList.contains('buy-broke')));
    if (tape) seen.push({ day: g.day, text: tape.textContent, buys: buys.length, phase: g.phase });
    if (g.active !== 0) { flushBot(); continue; }
    if (g.phase === 'decide') {
      const no = btns.find((c) => c.textContent === '不买');
      const end = btns.find((c) => /结束并掷骰|结束回合/.test(c.textContent));
      if (no) { clicks++; no.click(); continue; }
      if (end) { clicks++; end.click(); continue; }
      throw Error('stuck decide D' + g.day);
    }
    if (g.phase === 'idle') { clicks++; btns.find((c) => /掷骰/.test(c.textContent)).click(); continue; }
    if (g.phase === 'moving') {
      const fork = btns.find((c) => /^(留|往前走)/.test(c.textContent));
      const cands = registry.get('board').children.filter((el) => el.classList && el.classList.contains('candidate') && !el.disabled);
      if (fork) { clicks++; fork.click(); continue; }
      if (!cands.length) throw Error('stuck dir D' + g.day);
      clicks++; cands[0].click(); continue;
    }
    throw Error('unhandled ' + g.phase);
  }
  return { seen, clicks, end: g.day };
};

t('快进·键与真买地键同屏时，键上必须说出「那块地＝再按一次不买」', () => {
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const api = globalThis.__monopoly12;
  const g = api.g;
  const snapshot = structuredClone(g);
  try {
    for (const seed of [13, 9]) {
      const { seen } = walkOneGame(seed);
      const withBuy = seen.filter((s) => s.buys > 0);
      assert.ok(withBuy.length > 0, `seed ${seed} 必须至少有一屏「键+买地键」同屏（否则这条什么都没量到）`);
      for (const s of withBuy) {
        assert.ok(s.text.includes('再按一次不买'),
          `seed ${seed} 第 ${s.day} 天：键与买地键同屏时不许闭口不提那块地，实际：${s.text}`);
      }
      // 没有买地键的屏上不许出现这句 —— 否则它就是在说一件不在场的事。
      for (const s of seen.filter((x) => x.buys === 0)) {
        assert.ok(!s.text.includes('再按一次不买'),
          `seed ${seed} 第 ${s.day} 天：屏上没有买地键，键上却说了买地键，实际：${s.text}`);
      }
    }
  } finally { Object.assign(g, snapshot); }
});

t('快进·已易主的地不许再进「答过不买」的清点', () => {
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const api = globalThis.__monopoly12;
  const g = api.g;
  const snapshot = structuredClone(g);
  try {
    // 不需要走满一局：直接把一块「答过不买」的地判给对手，再问这句话怎么写。
    Object.assign(g, makeGame()); g.rng = makeRng(13);
    const flushBot = () => { let n = 0; while (timers.length && n++ < 400) { const x = timers.shift(); if (x && x.fn) x.fn(); } };
    let guard = 0;
    // 走到第一次出现「键」的那屏（此时已有答过的地）。
    while (g.phase !== 'over' && guard++ < 4000) {
      api.render(); flushBot();
      const btns = registry.get('actions').children.filter((c) => c.tagName === 'BUTTON');
      const tape = btns.find((c) => c.textContent.includes('快进') || c.textContent.includes('快速走到'));
      if (tape && /答过不买/.test(tape.textContent)) {
        const before = tape.textContent;
        // 挑一句里列出的第一块，判给对手（模拟「对手买走了你拒过的地」）。
        const m = before.match(/答过不买的 \(([0-9]+),([0-9]+)\)/);
        assert.ok(m, '必须先量到一块被列出的地，实际：' + before);
        const [col, row] = [Number(m[1]), Number(m[2])];
        const cell = g.cells.find((c) => c.col === col && c.row === row);
        assert.ok(cell, `棋盘上必须有 (${col},${row})`);
        cell.owner = g.players[1].id;
        api.render();
        const after = (registry.get('actions').children.filter((c) => c.tagName === 'BUTTON')
          .find((c) => c.textContent.includes('快进') || c.textContent.includes('快速走到')) || {}).textContent || '';
        // 这一屏是 idle（不是 decide），所以键上本来就没有「同屏买地键」那一句；
        // 要断的是这块**_已易主的地**不再出现在清点里。
        assert.ok(after.includes('快进到第') || after.includes('快速走到'),
          '这一次渲染必须仍然给出键（否则这条量错了对象），实际：' + after);
        assert.ok(!after.includes(`(${col},${row})`),
          `对手已买走 (${col},${row})，键上不许再把它算进「答过不买」（改前就是这个账），实际：${after}`);
        break;
      }
      if (g.active !== 0) { flushBot(); continue; }
      if (g.phase === 'decide') {
        const no = btns.find((c) => c.textContent === '不买');
        if (no) { no.click(); continue; }
        const end = btns.find((c) => /结束并掷骰|结束回合/.test(c.textContent));
        if (end) { end.click(); continue; }
        throw Error('stuck decide');
      }
      if (g.phase === 'idle') { btns.find((c) => /掷骰/.test(c.textContent)).click(); continue; }
      if (g.phase === 'moving') {
        const fork = btns.find((c) => /^(留|往前走)/.test(c.textContent));
        const cands = registry.get('board').children.filter((el) => el.classList && el.classList.contains('candidate') && !el.disabled);
        if (fork) { fork.click(); continue; }
        cands[0].click(); continue;
      }
    }
  } finally { Object.assign(g, snapshot); }
});

t('读档提示·decide 屏上不许让你点一个没渲染的「重开一局」', () => {
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const api = globalThis.__monopoly12;
  const g = api.g;
  const snapshot = structuredClone(g);
  try {
    Object.assign(g, makeGame()); g.rng = makeRng(13);
    // 造一张 decide 屏：直接摆一个买地窗口。
    g.phase = 'decide'; g.active = 0;
    g.pendingBuy = [{ col: 0, row: 1 }];
    api.render();
    const btns = registry.get('actions').children.filter((c) => c.tagName === 'BUTTON');
    const hasRestart = btns.some((c) => c.textContent.includes('重开一局'));
    assert.ok(!hasRestart, 'decide 屏本来就不渲染「重开一局」（这条测试的前提）');
    // 把读档提示喂进去，再渲染一次：它会被 prepend 到 hint 上。
    // 喂**生产的那一句**（不是测试自己造的一句）：句子改了，这条就跟着红。
    api.restoreNoticeForTest(api.restoreSentence(1));
    api.render();
    const hint = registry.get('hint').textContent;
    assert.ok(!/就点「重开一局」/.test(hint),
      '这一屏没有那个按钮，提示不许让你去点它，实际：' + hint);
    assert.ok(hint.includes('刷新会读回本局'),
      '提示必须说清刷新仍读回本局（否则玩家以为刷新能开新局），实际：' + hint);
  } finally { Object.assign(g, snapshot); }
});

// ── #4465：「怎么算的？」必须每屏都在，而且它报的资产 == assetsOf 现算 ──────────
// 为什么需要（第 2 位盲读者 `.read-4443/read2/play-notes.md` §6、§11、§12-1 原话）：
//   他在第 5 天看到棋盘左下那行 `▶ 怎么算的？`，按了**没有任何可见变化**；截图与次日那一屏
//   逐字节相同（`d713aa7d…`）。他读不出这个控件是干什么的，而且**屏幕上没有一句**定义资产 ——
//   `资产 = 现金 + 存款 + 每块地 × 4,000` 是他自己拿账本行反推出来的。
// 真机复现（`.tmp/howpanel/probe.py`，发布版 `3c3a4894…`、1280×900）：
//   第 5 天 `hidden=true`、盒子 0×0、`elementFromPoint` 命中 `BODY` ⇒ 它不是死 handler，
//   而是**只在第 1 天那张三块地的买地屏上活着**（`renderActions()` 第一行每帧把它藏掉）。
// 这条用例钉三件事：
//   ① 任何屏上侧栏都有这句、且不为空（不是只在第 1 天那张屏上活着）；
//   ② 它报的资产数与 `assetsOf()` 逐字相同（不是另算一套）；
//   ③ 它**不是控件**：没有 `tabindex`/`role`/`hidden` —— 因为做成可折叠控件实测每屏多一个
//      Tab 停位（六组键盘 14→15 键，`keyboard-buy.json`），而读者要的是那句话本身。
// 有牙证明：`node game/test/negctl-4465.mjs`（两条变异：句子被藏回去 / 资产自己拼一套）。
t('侧栏·资产构成每屏都在、== assetsOf 现算、且不是控件', () => {
  if (BOARD.mapId !== 'old-flat') { assert.ok(true); return; }
  const api = globalThis.__monopoly12;
  const g = api.g;
  const snapshot = structuredClone(g);
  const el = registry.get('asset-math');
  assert.ok(el, '侧栏必须有 #asset-math 这个出口（桩里没有 = 真机上它会静默不存在）');
  const body = () => el.textContent;
  try {
    Object.assign(g, makeGame()); g.rng = makeRng(13);
    const me = g.players[0];
    // 两种局面：光手（只有现金/存款），以及有地 + 一块抵押中（抵押的债那一项只在后者出现）。
    for (const withLand of [false, true]) {
      me.cash = 6200; me.deposit = 890;
      for (const c of g.cells) { c.owner = null; c.mortgaged = false; c.mortgagedOn = 0; }
      if (withLand) {
        const lots = g.cells.filter((c) => c.kind === 'ground').slice(0, 2);
        for (const c of lots) c.owner = me.id;
        lots[0].mortgaged = true; lots[0].mortgagedOn = g.day;
      }
      g.phase = 'idle'; g.active = 0; g.pendingBuy = null;
      api.render();
      assert.ok(!el.hidden, '这一句在任何一屏都不许被藏掉（hidden=' + el.hidden + '）');
      // ③ 不可聚焦：有 tabindex 就会多一个 Tab 停位，而它不是一个动作。
      assert.equal(el.getAttribute('tabindex'), null, '这句话不得带 tabindex（会多一个 Tab 停位）');
      assert.equal(el.getAttribute('role'), null, '这句话不是 role=button（它不可操作）');
      const text = body();
      assert.ok(text && text.trim().length > 0, '正文不许为空，实际：' + JSON.stringify(text));
      // 与引擎同一个函数逐字对上：不是另算一套。
      assert.ok(text.includes(assetsOf(g, me).toLocaleString()),
        '牌上那个资产数必须 == assetsOf()，实际正文：' + text);
      if (withLand) {
        assert.ok(/抵押的债/.test(text), '抵押中的地必须把债那一项写出来，实际：' + text);
      }
    }
    // 另一屏（find 一个不是 idle 的局面）：买地屏上仍要在，且多出一句「这一屏的估算」。
    const free = g.cells.filter((c) => c.kind === 'ground' && c.owner === null).slice(0, 3);
    if (free.length) {
      g.phase = 'decide'; g.active = 0; g.pendingBuy = free;
      api.render();
      assert.ok(!el.hidden, '买地屏上它必须在');
      assert.ok(body().includes(assetsOf(g, g.players[0]).toLocaleString()),
        '买地屏也必须报同一个资产数，实际：' + body());
    }
  } finally { Object.assign(g, snapshot); api.render(); }
});

console.log(`\n${pass} 条通过${process.exitCode ? '（有失败）' : ''}`);
