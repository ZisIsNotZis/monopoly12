// 引擎的不变量测试。不靠浏览器，不靠随机：骰子被临时固定。
//   node game/test/engine.test.mjs
import assert from 'node:assert/strict';
import { makeGame, rollDice, advance, declineBuy, endTurn, buy, collectRentNow, assetsOf, cellAt, buyableNear, winner, straightRun, roadNeighbors, chooseDir, canStopAtFork, stopAtFork, botPlan, previewDir, pushForecast, autoAdvance, explainLine, mortgage, unmortgageCost, upkeepDue, payForced, vacantNear, mortgageableOwned, displayDay, LAST_DAY } from '../src/engine.js';
import { makeRng, nextDie } from '../src/rng.js';
import * as save from '../src/save.js';
import { readdirSync } from 'node:fs';
import { ECON, RULES, BOARD, DEFAULT_MAP } from '../src/tuning.js';


/** 从日志文本拿行 id —— 与界面同一条路径（渲染时就是 log[i] ↔ logIds[i]）。
 * 测试里直接调 explainLine(g, line, idOfLog(g, line)) 不带 id 会让它走「事实分辨不出」那条路；
 * 那不是缺陷，是**调用方式**和产品不一致。 */
function idOfLog(g, line) {
  const i = g.log.indexOf(line);
  return i >= 0 && Array.isArray(g.logIds) ? g.logIds[i] : undefined;
}

let pass = 0;
function t(name, fn) {
  try {
    fn();
    pass++;
    console.log('  ok  ' + name);
  } catch (e) {
    console.log('FAIL  ' + name);
    console.log('      ' + e.message);
    process.exitCode = 1;
  }
}

// 固定骰子（#G13 改）：原来是「把 Math.random 换成 0.5」，那条路径现在不存在了 ——
// 骰子只从 g.rng 这条以种子初始化的流取（IMPLEMENTATION.md §3.2）。
// 新办法更直接也更强：**把流的状态钉到一个前两掷都是 4 的值**。
// mulberry32 下 state=11 的前两掷实测都是 4（`.scratch/g13-seed/dice-states.txt`），
// 所以 walkDice=2 时动量 = 8，与旧断言的预期逐字相同。沿用原名，调用点一个字不用改。
const DIE4_STATE = 11;
function withFixedDice(fn, g) {
  const target = g || null;
  const orig = target ? target.rng.state : null;
  if (target) target.rng.state = DIE4_STATE;
  try {
    return fn();
  } finally {
    if (target) target.rng.state = orig;
  }
}

console.log('monopoly12 引擎测试');

t('留步：只在已走过的真人岔口开放，停后买地与结租仍分两步', () => {
  const g = makeGame();
  const [you, bot] = g.players;
  const here = g.cells.find((c, seat) => c.kind === 'road' && roadNeighbors(g, c) >= 2 && vacantNear(g, { seat }).length);
  assert.ok(here, '测试盘需要临地的路口');
  you.seat = g.cells.indexOf(here);
  Object.assign(g, { phase: 'moving', pendingDir: ['北', '南'], lastRoll: [3, 3] });
  const rolled = RULES.momentumIsSum ? 6 : 3;
  g.momentum = rolled;
  assert.equal(canStopAtFork(g), false, '原地撞墙不能再留');
  assert.equal(stopAtFork(g), false);
  g.momentum = rolled - 1;
  g.active = 1;
  assert.equal(stopAtFork(g), false, '不改变对手指令');
  g.active = 0;
  const land = vacantNear(g, you)[0];
  land.owner = bot.id;
  const before = { seat: you.seat, facing: you.facing, cash: you.cash, deposit: bot.deposit, rng: g.rng.state };
  assert.equal(stopAtFork(g), true);
  assert.deepEqual([g.phase, g.momentum, g.pendingDir], ['decide', 0, null]);
  assert.deepEqual(g.pendingBuy || [], vacantNear(g, you));
  assert.deepEqual({ seat: you.seat, facing: you.facing, cash: you.cash, deposit: bot.deposit, rng: g.rng.state }, before);
  assert.match(g.log.at(-1), /你留在 .*放弃剩余 \d+ 步/);
  assert.equal(stopAtFork(g), false, '同一指令不能重放');
  endTurn(g);
  assert.equal(you.cash, before.cash - ECON.rent);
  assert.equal(bot.deposit, before.deposit + ECON.rent);
});

t('初始状态：现金 = C0、无地、无存款', () => {
  const g = makeGame();
  for (const p of g.players) {
    assert.equal(p.cash, ECON.startCash);
    assert.equal(p.deposit, 0);
  }
  assert.equal(g.cells.filter((c) => c.owner).length, 0);
  assert.equal(g.cells.length, BOARD.cols * BOARD.rows);
});

t('落位合法性：每个角色都站在路面格上，且不是站在地块里', () => {
  // 这条是回归测试：手摆布局时最容易犯的错就是把起点放在地块上。
  const g = makeGame();
  for (const p of g.players) {
    const cell = g.cells[p.seat];
    assert.equal(cell.kind, 'road', `${p.name} 的落位 (${cell.col},${cell.row}) 不是路面`);
  }
});

t('动量 = 骰子点数之和，且等于 walkDice × 固定面值', () => {
  const g = makeGame();
  const m = withFixedDice(() => rollDice(g), g);
  assert.equal(m, 4 * RULES.walkDice);
  assert.deepEqual(g.lastRoll, Array(RULES.walkDice).fill(4));
});

t('回合基本收入只发一次（自己回合开始）', () => {
  const g = makeGame();
  const before = g.players[0].cash;
  withFixedDice(() => rollDice(g), g);
  assert.equal(g.players[0].cash, before + ECON.turnIncome);
});

t('换手不给下一位白发钱（防双重收入回归）', () => {
  const g = makeGame();
  withFixedDice(() => {
    rollDice(g);
    advance(g);
  }, g);
  declineBuy(g);
  const botBefore = g.players[1].cash;
  endTurn(g);
  assert.equal(g.players[1].cash, botBefore, '换手时不应改动下一位的现金');
});

t('一天 = 座位表跑完一圈，天数才 +1', () => {
  const g = makeGame();
  const day0 = g.day;
  g.players.forEach(() => endTurn(g));
  assert.equal(g.day, day0 + 1);
});

t('买地：现金减 地价+建造费，地块归自己', () => {
  const g = makeGame();
  // 直接把棋子放到一块地的四邻上，找一个确定的格。
  const ground = g.cells.find((c) => c.kind === 'ground');
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols; // 它下方那格
  const opts = buyableNear(g, g.players[0]);
  assert.ok(opts.length > 0, '这个位置应当至少有 1 块可买地');
  const target = opts[0];
  g.pendingBuy = opts;
  const before = g.players[0].cash;
  assert.equal(buy(g, target.col, target.row), true);
  assert.equal(g.players[0].cash, before - (ECON.landPrice + ECON.buildCost));
  assert.equal(target.owner, 'you');
});

// 2026-11 回归：这条原先断言的是反方向（地主付、过路人收），所以 10/10 一直是绿的，
// 而实际游戏里「买地」是纯亏损。方向按 engine.md §3.2 收租行：付款者是停在四邻的人。
t('收租：我停在对手的建筑四邻 ⇒ 我付、他进存款（§3.2 方向）', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  ground.built = true;
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  const me = g.players[0];
  const bot = g.players[1];
  const meCash = me.cash, meDep = me.deposit, botCash = bot.cash, botDep = bot.deposit;
  const totalBefore = meCash + meDep + botCash + botDep;
  collectRentNow(g);
  assert.equal(me.cash, meCash - ECON.rent, '付租从我的现金出');
  assert.equal(me.deposit, meDep, '我的存款不动');
  assert.equal(bot.deposit, botDep + ECON.rent, '租金进地主存款');
  assert.equal(bot.cash, botCash, '地主现金不动');
  assert.equal(meCash + meDep + botCash + botDep - ECON.rent + ECON.rent, totalBefore, '总额守恒');
  assert.equal(me.cash + me.deposit + bot.cash + bot.deposit, totalBefore, '钱只在座位间转移');
});

t('撞墙第 2 次动量清零（engine.md §4.4）', () => {
  const g = makeGame();
  const corner = cellAt(g, BOARD.cols - 1, 0); // 右上角，朝东就是墙
  g.players[0].seat = corner.row * BOARD.cols + corner.col;
  g.players[0].facing = '东';
  g.active = 0;
  withFixedDice(() => rollDice(g), g);
  const m0 = g.momentum;
  advance(g);
  // 第一次撞墙剩动量；转了向之后若再撞一次就清零。无论如何不应超过 m0。
  assert.ok(g.momentum < m0, '撞墙后动量应当被消耗或清零');
  assert.ok(g.momentum >= 0);
});

t('胜负（§5.4 判第 3 行）：资产高者胜', () => {
  const g = makeGame();
  g.players[0].cash = 15000;
  g.players[1].cash = 1000;
  const v = winner(g);
  assert.equal(v.tied, false);
  assert.deepEqual(v.winners.map((w) => w.id), ['you']);
});

t('胜负：资产相同比现金，现金也相同则并列第一', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  // 对手有一块 4,000 的地，但现金少 4,000 ⇒ 资产相同
  ground.owner = 'bot';
  ground.built = true;
  g.players[0].cash = ECON.startCash;
  g.players[1].cash = ECON.startCash - (ECON.landPrice + ECON.buildCost);
  let v = winner(g);
  assert.equal(v.tied, false, '资产并列时应当用现金分胜负');
  assert.deepEqual(v.winners.map((w) => w.id), ['you'], '现金多的那个胜');
  // 真并列：两人各持一块同价的地、现金也相同
  const ground2 = g.cells.filter((c) => c.kind === 'ground')[1];
  ground2.owner = 'you';
  ground2.built = true;
  g.players[0].cash = ECON.startCash - (ECON.landPrice + ECON.buildCost);
  g.players[1].cash = ECON.startCash - (ECON.landPrice + ECON.buildCost);
  v = winner(g);
  assert.equal(v.ranked[0].assets, v.ranked[1].assets);
  assert.equal(v.tied, true, '资产与现金都相同应当是并列第一');
  assert.equal(v.winners.length, 2);
});

t('天数上限收束会真的走到 over（60 天 = 120 回合）', () => {
  const g = makeGame();
  for (let i = 0; i < 200 && g.phase !== 'over'; i++) endTurn(g);
  assert.equal(g.phase, 'over');
  assert.equal(g.day, 61);
});

/* #4501 B 回归：日志尾行不许印出一天不会发生的「第 61 天」。
 * 出错形态：`endTurn()` 绕回第 0 位就先 `g.day += 1` 并印天头，**之后**才判 `g.day > 60` 进 over
 * ⇒ 屏上出现「—— 第 61 天 ——」，而顶栏夹成 60、结算句减一回 60：同一个计数器三种写法。
 * 盲读者原话「我读不出第 61 天有没有发生什么」—— 确实什么也没发生，那是印出来的。
 * 有牙：把 `if (g.day <= LAST_DAY)` 去掉（无条件印）这条立刻红。 */
t('#4501 B·日志天头永不印出上限之外的那一天', () => {
  const g = makeGame();
  for (let i = 0; i < 400 && g.phase !== 'over'; i++) endTurn(g);
  assert.equal(g.phase, 'over', '这局必须真的走到收束，否则尾行无从谈起');
  assert.ok(g.day > LAST_DAY, `前置：计数器应当越过上限，实际 ${g.day}`);
  const headers = g.log.filter((ln) => /^—— 第 \d+ 天 ——$/.test(ln));
  assert.ok(headers.length > 0, '日志里必须有天头（否则这条断言是空转）');
  const printed = headers.map((ln) => Number(ln.replace(/\D/g, '')));
  assert.ok(!printed.includes(LAST_DAY + 1),
    `天头不得出现第 ${LAST_DAY + 1} 天，实际印了：${headers.slice(-3).join(' / ')}`);
  assert.equal(Math.max(...printed), LAST_DAY, `最后一天头应当是第 ${LAST_DAY} 天，实际 ${Math.max(...printed)}`);
});

/* #4501 B 回归（第二节）：屏上「第几天」只有一个派生值。
 * 顶栏、结算原因句、日志天头原来各写一套（`Math.min(g.day,60)` / `g.day - 1` / 不封顶）。
 * 有牙：把 `displayDay()` 改回 `return g.day`，天数收束那一支立刻红。 */
t('#4501 B·结算日与日志天头同源（天数收束 / 破产收束两种）', () => {
  // ① 天数走完：计数器 61，而屏上必须是第 60 天。
  //    注意这条路的 `byLine` 是 `'assets'`（两人都还站着，是天数到顶），不是 `'survival'`；
  //    分辩依据是**计数器越过上限**，不是 `winner()` 的行号。
  const a = makeGame();
  for (let i = 0; i < 400 && a.phase !== 'over'; i++) endTurn(a);
  assert.equal(a.phase, 'over');
  assert.equal(a.day, LAST_DAY + 1, `前置：天数收束的计数器应当是 ${LAST_DAY + 1}，实际 ${a.day}`);
  assert.equal(displayDay(a), LAST_DAY, '天数收束：屏上第 60 天，不是计数器 61');
  const lastHeader = Number([...a.log].reverse()
    .find((ln) => /^—— 第 \d+ 天 ——$/.test(ln)).replace(/\D/g, ''));
  assert.equal(lastHeader, displayDay(a), '日志最后一天头必须等于屏上那个天数');

  // ② 破产收束：这一天**已经开始了**（天头早印出去了），计数器停在它上面 ⇒ 屏上就是这一天。
  //    我的第一版对破产也减了一，真浏览器立刻打出反证：破产收在计数器 55、
  //    日志尾行「—— 第 55 天 ——」、而顶栏写第 54 天。减一才是新错。
  const b = makeGame();
  b.phase = 'over';
  b.day = 7;
  b.players[1].bankrupt = true;
  assert.equal(winner(b).byLine, 'survival', '前置：只剩一个存活座位必须走判定链第 1 行');
  assert.equal(displayDay(b), 7, `破产收束：计数器 7、屏上也是第 7 天，实际 ${displayDay(b)}`);
  b.day = LAST_DAY;
  assert.equal(displayDay(b), LAST_DAY, '破产发生在第 60 天时不许夹成 59');

  // ③ 进行中：计数器就是屏上那一天（这条防「为了修结算把进行中也改了」）。
  const c = makeGame();
  assert.equal(displayDay(c), c.day);
  c.day = 7;
  assert.equal(displayDay(c), 7);
});

t('资产 = 现金 + 存款 + 地产估值', () => {
  const g = makeGame();
  const p = g.players[0];
  p.cash = 1000;
  p.deposit = 500;
  g.cells[0].owner = p.id;
  const expected = 1000 + 500 + (ECON.landPrice + ECON.buildCost);
  assert.equal(assetsOf(g, p), expected);
});

// ── 破产（engine.md §5.4 / J10 / §5.5）───────────────────────────────

// 把玩家放到一块对手建筑的四邻，且两本账不够付租。
function setupBroke(g) {
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  ground.built = true;
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  g.players[0].cash = 0;
  g.players[0].deposit = 0;
  g.active = 0;
  return ground;
}

t('破产触发：两本账不够付租 ⇒ 宣布破产、缺口不追（J10）', () => {
  const g = makeGame();
  setupBroke(g);
  const me = g.players[0];
  const bot = g.players[1];
  const botDep = bot.deposit;
  collectRentNow(g);
  assert.equal(me.bankrupt, true, '付不出租金应当破产');
  assert.equal(me.cash, 0, '现金不被截断到负值');
  assert.equal(me.deposit, 0);
  assert.equal(bot.deposit, botDep, '付不出就没有钱进债主存款');
  // 缺口不欠不追：账上不出现负数
  assert.ok(me.cash >= 0 && me.deposit >= 0);
});

t('破产清算：地产归属清空、退出后资产记 0（§5.4 + §5.5）', () => {
  const g = makeGame();
  const mine = g.cells.filter((c) => c.kind === 'ground')[1];
  mine.owner = 'you';
  mine.built = true;
  const ground = setupBroke(g);
  assert.ok(assetsOf(g, g.players[0]) > 0, '破产前资产大于 0');
  collectRentNow(g);
  assert.equal(g.players[0].bankrupt, true);
  assert.equal(mine.owner, null, '破产者的地产归属清空');
  assert.equal(assetsOf(g, g.players[0]), 0, '退出者资产记 0');
  assert.ok(ground.owner === 'bot', '债主的地不受影响');
});

t('付得起时不会误判破产，且现金先于存款扣（§3.2 付款顺序）', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  ground.built = true;
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  const me = g.players[0];
  me.cash = 100;
  me.deposit = ECON.rent;
  g.active = 0;
  collectRentNow(g);
  assert.equal(me.bankrupt, false, '两本账合计够就不破产');
  assert.equal(me.cash, 0, '现金先被扣光');
  assert.equal(me.deposit, ECON.rent - (ECON.rent - 100), '差额从存款出');
});

t('破产后轮到它时直接跳过，且只剩一组 ⇒ 收束（§5.5）', () => {
  const g = makeGame();
  g.players[0].bankrupt = true;
  g.active = 0;
  endTurn(g);
  assert.equal(g.active, 1, '应当跳过已破产的座位');
  assert.equal(g.phase, 'over', '只剩一组存活 ⇒ 立即收束');
});

t('两条路互斥：破产走判定链第 1 行，天数走第 3 行', () => {
  const a = makeGame();
  a.players[0].bankrupt = true;
  const va = winner(a);
  assert.equal(va.byLine, 'survival');
  assert.deepEqual(va.winners.map((w) => w.id), ['bot']);
  const b = makeGame();
  b.players[0].cash = 99999;
  const vb = winner(b);
  assert.equal(vb.byLine, 'assets');
  assert.deepEqual(vb.winners.map((w) => w.id), ['you']);
});

t('全员破产 ⇒ 无胜者、平局（§2.4 第三行）', () => {
  const g = makeGame();
  g.players.forEach((p) => { p.bankrupt = true; });
  const v = winner(g);
  assert.equal(v.winners.length, 0);
  assert.equal(v.byLine, 'none');
});

// ── 决策读数（两个决策点要能被人拿来比较；engine.md §3.2 收租行给的是「停四邻」）─────
// ── 决策读数（两个决策点要能被人拿来比较；engine.md §3.2 收租行给的是「停四邻」）─────

// 2026-11 改：这四条原来钉在**手摆 7×7 的具体坐标**上（「第 3 行整行是路」「(1,1) 是地块」）。
// 盘面改成由 maps.yaml 真字段 + 种子生成之后，那些坐标不再存在，它们也不该存在——
// 钉具体坐标的断言一旦换盘就红，并不证明读数错，只证明盘面变了。
// 现在改成钉**对任何地图都成立的性质**：读的是引擎函数与当前 BOARD 的自洽性，
// 不断言地图长什么样（地图形状由下方单独的「地图驱动」四条钉）。

t('决策读数·直行格数：从当前格沿任一方向数到底，必须与逐格数出来的路格数相同', () => {
  const g = makeGame();
  for (const dir of ['东', '南', '西', '北']) {
    for (const cell of g.cells) {
      const got = straightRun(g, cell, dir);
      // 独立数一遍：从 cell 沿 dir 一步步走，数到第一格不是路为止。
      const dc = dir === '东' ? 1 : dir === '西' ? -1 : 0;
      const dr = dir === '南' ? 1 : dir === '北' ? -1 : 0;
      let want = 0;
      if (cell.kind === 'road') {
        let c = cell.col + dc;
        let r = cell.row + dr;
        while (c >= 0 && r >= 0 && c < BOARD.cols && r < BOARD.rows) {
          const nx = cellAt(g, c, r);
          if (!nx || nx.kind !== 'road') break;
          want++;
          c += dc;
          r += dr;
        }
      }
      assert.equal(got, want, `(${cell.col},${cell.row}) 往${dir}`);
    }
  }
});

t('决策读数·直行格数不穿墙：地块起为 0，且末格之后必定不是路', () => {
  const g = makeGame();
  for (const cell of g.cells) {
    if (cell.kind !== 'road') {
      for (const dir of ['东', '南', '西', '北']) assert.equal(straightRun(g, cell, dir), 0);
    }
    const n = straightRun(g, cell, '东');
    if (n > 0) {
      // n 格 = cell.col+1 .. cell.col+n，所以第 n 格本身是路，再往后一格才不是。
      assert.equal(cellAt(g, cell.col + n, cell.row).kind, 'road', '直行最后一格必须是路');
      const after = cellAt(g, cell.col + n + 1, cell.row);
      assert.ok(!after || after.kind !== 'road', '直行终点之后不该还是路');
    }
  }
  assert.equal(straightRun(g, null, '东'), 0);
});

t('决策读数·四邻可走格数：等于四邻中路面格的个数（0–4）', () => {
  const g = makeGame();
  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  for (const cell of g.cells) {
    let want = 0;
    for (const [dc, dr] of Object.values(D)) {
      const n = cellAt(g, cell.col + dc, cell.row + dr);
      if (n && n.kind === 'road') want++;
    }
    const got = roadNeighbors(g, cell);
    assert.equal(got, want, `(${cell.col},${cell.row})`);
    assert.ok(got >= 0 && got <= 4);
  }
  assert.equal(roadNeighbors(g, null), 0);
});

t('决策读数·买地接触面 = 该地块四邻的路格数（收租付款者是停四邻的人）', () => {
  const g = makeGame();
  const grounds = g.cells.filter((c) => c.kind === 'ground');
  assert.ok(grounds.length > 0, '当前地图至少得有一块可买地，否则买地决策点永远不出现');
  for (const c of grounds) assert.equal(roadNeighbors(g, c), roadNeighbors(g, cellAt(g, c.col, c.row)));
});

// ── 地图驱动（#276）：盘面来自 maps.yaml 的真字段，不是手摆常量 ─────────────
import { MAPS, MAPS_BY_ID, MAP_SOURCE } from '../src/maps.js';
import { buildBoard, MAP_IDS } from '../src/board.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

t('地图来源：maps.js 是从 docs/REQUIREMENT/content/maps.yaml 生成的，15 张图都在', () => {
  assert.equal(MAPS.length, 15);
  const raw = readFileSync(new URL('../../docs/REQUIREMENT/content/maps.yaml', import.meta.url));
  const sha = createHash('sha256').update(raw).digest('hex');
  assert.equal(MAP_SOURCE.size, raw.length, 'maps.js 记录的源文件字节数必须等于实文件');
  assert.equal(MAP_SOURCE.sha256, sha, 'maps.js 记录的源文件 sha256 必须等于实文件');
  assert.deepEqual(new Set(MAPS.map((m) => m.slot)).size, 15);
  for (const m of MAPS) {
    // 带格数守恒（world.md §2.1 性质 4）。
    assert.equal(m.bandCells.reduce((a, b) => a + b, 0), m.cols * m.rows, `${m.id} 带格数守恒`);
    const [c, r] = m.start;
    assert.ok(c >= 0 && c < m.cols && r >= 0 && r < m.rows, `${m.id} 起始格在盘内`);
    assert.ok(m.presets.length > 0, `${m.id} 预置不能为空`);
  }
  assert.equal(MAPS_BY_ID['old-flat'].cols, 7);
  assert.equal(MAPS_BY_ID['high-terrace'].cols, 8);
  assert.equal(MAPS_BY_ID['old-harbor'].cols, 12);
});

t('地图驱动：换地图 ⇒ 格数、尺寸、路格数都跟着变（不是手摆常量）', () => {
  const a = buildBoard('high-terrace', 1);
  const b = buildBoard('broken-shoal', 1);
  assert.equal(a.cols * a.rows, 8 * 6);
  assert.equal(b.cols * b.rows, 9 * 9);
  assert.notEqual(a.cols * a.rows, b.cols * b.rows);
  assert.notEqual(a.roadCells, b.roadCells);
  // 默认开局就是 old-flat（7×7），与旧手摆常量同尺寸但布局不同。
  assert.equal(BOARD.cols, 7);
  assert.equal(BOARD.rows, 7);
  assert.equal(BOARD.mapId, 'old-flat');
});

t('地图驱动：同 seed 两次逐格相同，换 seed 必不同（15 张图全部）', () => {
  for (const id of MAP_IDS) {
    const a = buildBoard(id, 1);
    const again = buildBoard(id, 1);
    const other = buildBoard(id, 2);
    assert.deepEqual(a.layout, again.layout, `${id} 同 seed 必须可复现`);
    assert.notDeepEqual(a.layout, other.layout, `${id} 换 seed 必须不同`);
  }
});

t('地图驱动：生成的路网连通、起点与对手都在路上、朝向那一步也是路', () => {
  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  for (const id of MAP_IDS) {
    const b = buildBoard(id, 1);
    const road = new Set();
    for (let r = 0; r < b.rows; r++) {
      for (let c = 0; c < b.cols; c++) if (b.layout[r][c] === '.') road.add(r * b.cols + c);
    }
    const from = b.start.row * b.cols + b.start.col;
    assert.ok(road.has(from), `${id} 起始格必须在路上`);
    // BFS：所有路格必须从起始格可达（不留飞地）。
    const seen = new Set([from]);
    const q = [from];
    while (q.length) {
      const cur = q.pop();
      const c = cur % b.cols, r = Math.floor(cur / b.cols);
      for (const [dc, dr] of Object.values(D)) {
        const nc = c + dc, nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= b.cols || nr >= b.rows) continue;
        const nx = nr * b.cols + nc;
        if (road.has(nx) && !seen.has(nx)) { seen.add(nx); q.push(nx); }
      }
    }
    assert.equal(seen.size, road.size, `${id} 路网必须连通（${seen.size}/${road.size}）`);
    const [dc, dr] = D[b.start.facing];
    const nc = b.start.col + dc, nr = b.start.row + dr;
    assert.ok(nc >= 0 && nr >= 0 && nc < b.cols && nr < b.rows, `${id} 朝向那一步不能出界`);
    assert.ok(road.has(nr * b.cols + nc), `${id} 朝向那一步必须是路（不能起步就撞墙）`);
    assert.ok(road.has(b.startBot.row * b.cols + b.startBot.col), `${id} 对手落位必须在路上`);
  }
});

// ── 布局合格闸门（#439）────────────────────────────────────────────────
// 背景：`?map=<id>` 从地址栏就能换图，而 15 张里 8 张的生成布局撑不起两处决策。
// 界面现在会拦住它们；这四条钉住「拦住谁、默认盘合格、理由不是空的」。
import { MAP_FIT, FIT_SOURCE } from '../src/mapfit.js';

t('闸门·每个地图 id 都在测量表里（没有默认放行的）', () => {
  for (const id of MAP_IDS) assert.ok(MAP_FIT[id], `${id} 不在 MAP_FIT 里`);
  assert.equal(Object.keys(MAP_FIT).length, MAP_IDS.length);
});

t('闸门·默认盘 old-flat 合格，且它用的 step 与旧几何推导同值（用户验收过的那张盘不变）', () => {
  assert.equal(DEFAULT_MAP, 'old-flat');
  assert.equal(MAP_FIT[DEFAULT_MAP].usable, true, '默认盘必须合格，否则打开就是死路');
  const spec = MAPS_BY_ID[DEFAULT_MAP];
  const oldStep = Math.max(1, Math.round(spec.maxR / Math.max(1, Math.ceil(spec.maxR / 2))));
  assert.equal(MAP_FIT[DEFAULT_MAP].step, oldStep, '默认盘的 step 不该被这单改动');
});

t('闸门·不合格图必须有名有姓的理由（不能只是 false）', () => {
  const bad = MAP_IDS.filter((id) => !MAP_FIT[id].usable);
  assert.ok(bad.length > 0, '当前应当至少有一张图不合格（否则这张表就没在起作用）');
  for (const id of bad) {
    const f = MAP_FIT[id];
    assert.ok(Array.isArray(f.failedOn) && f.failedOn.length > 0, `${id} 缺 failedOn`);
    for (const k of f.failedOn) assert.ok(['dir', 'opts', 'bank', 'days'].includes(k), `${id} 的 ${k} 不是已知判据`);
    // 实测「最优档」都得贴出来，否则没法复核它为什么被判不合格。
    assert.equal(typeof f.bestStep, 'number');
    assert.ok(f.roadCells > 0 && f.bankruptPct >= 0);
  }
});

t('闸门·表来源可核（FIT_SOURCE 记录的局数与 sha256 是 64 位十六进制）', () => {
  assert.ok(FIT_SOURCE.gamesPerStep >= 80, '样本太小会过拟合单次抽样');
  assert.match(FIT_SOURCE.sha256, /^[0-9a-f]{64}$/);
});

// ── 买地回本期表（#448）────────────────────────────────────────────────
// 买地提示不再用「四邻有几格路」作收益依据（已实测代理不住），改用这张表里的实测收款次数。
// 这几条钉住：表在、键与当前盘对得上、判据自洽。
import { LAND_FIT, LAND_FIT_SOURCE } from '../src/landfit.js';

t('landfit·表与当前盘逐格对得上（每个地块都有条目，键格式 col,row）', () => {
  const grounds = [];
  for (let r = 0; r < BOARD.rows; r++) {
    for (let c = 0; c < BOARD.cols; c++) if (BOARD.layout[r][c] === '#') grounds.push(`${c},${r}`);
  }
  assert.deepEqual(Object.keys(LAND_FIT).sort(), grounds.sort(), '表里的地块集合必须等于当前盘的地块集合');
  for (const k of Object.keys(LAND_FIT)) assert.ok(/^[0-9]+,[0-9]+$/.test(k), `键格式不对：${k}`);
});

// #948：`LAND_FIT_SOURCE.need` 现在只是**这张实测表的源记录**（表生成时用的口径），
// 界面上已经不用它了 —— 回本门槛改成计分口径（只算维持费，地价按原价记回资产）。
// 这条只钉「源记录的来历可核」，不再把那个数当回本阈：留着它是为了让下一个人能看出
// 15 是怎么来的，同时下面一条会用**当前尺子**重算一遍，防止把旧常数当成现行规则。
t('landfit·源记录的 need 来历可核（= ceil((地价+建)/租金)，但已不是界面门槛）', () => {
  const cap = ECON.landPrice + ECON.buildCost;
  assert.equal(LAND_FIT_SOURCE.need, Math.ceil(cap / ECON.rent), '源记录应仍是表生成时的口径');
  assert.equal(LAND_FIT_SOURCE.rent, ECON.rent);
  assert.equal(LAND_FIT_SOURCE.days, 60);
  // 有牙：确认它**确实**不等于现行门槛（等于就说明谁把旧常数又搬回了界面）。
  const upTotal = (ECON.upkeepPerLand || 0) * (LAND_FIT_SOURCE.days - 1);
  const needNow = Math.ceil(upTotal / ECON.rent);
  assert.notEqual(LAND_FIT_SOURCE.need, needNow,
    '源记录若与现行门槛相等，这条就失去了「两把尺子已分开」的证明力');
});

t('landfit·确实存在「收不回」的地，且按**当前**尺子判（否则界面那条警告就该撤）', () => {
  const buyable = Object.values(LAND_FIT).filter((v) => v.offered > 0);
  assert.ok(buyable.length > 0, '至少得有实际能被提供购买的地');
  // 当前尺子：整局 60 天能收的租 vs 整局要付的维持费（地价两侧抵消，不算成本）。
  const upTotal = (ECON.upkeepPerLand || 0) * (LAND_FIT_SOURCE.days - 1);
  const bad = buyable.filter((v) => v.paysMedian * ECON.rent < upTotal);
  assert.ok(bad.length > 0, '按计分口径确实存在收不回的地；若哪天不再存在，界面那条警告就该撤');
  // 边界必须两边都有：也要存在**收得回**的地，否则这把尺子是恒真的。
  assert.ok(buyable.some((v) => v.paysMedian * ECON.rent >= upTotal),
    '必须同时存在收得回的地，否则「收不回」不是判定而是常量');
});

t('landfit·能回本的地收款次数不得为负或超过总回合', () => {
  for (const [k, v] of Object.entries(LAND_FIT)) {
    if (!v.offered) continue;
    assert.ok(v.paysMedian >= 0, `${k} 收款次数为负`);
    assert.ok(v.paysMedian <= 60, `${k} 收款次数 ${v.paysMedian} 超过 60 回合上限`);
    assert.ok(v.paysP90 >= v.paysMedian, `${k} p90 应 >= 中位`);
  }
});

// ── G03 可读因果（#712）：每个数值变化都要在日志里点得到源 ──────────
// docs/REQUIREMENT/design.md:59-61 要求「事件 → 来源 → 效果三层」且「随机抽 10 次数值变化都点得到源」。
// 修前实测：60 局 22658 次数值变化里 43% 在日志里一个字都没有（回合收入 200 从来不写），
// 71.3% 能看见金额但点不到来源。这三条把修后的行为钉住。
t('G03·回合基本收入写进日志（修前这一笔 100% 无记录）', () => {
  const g = makeGame();
  const before = g.players[0].cash;
  withFixedDice(() => rollDice(g), g);
  const line = g.log.find((l) => l.includes('回合基本收入'));
  assert.ok(line, '掷骰时必须记一笔回合收入，实际日志：' + JSON.stringify(g.log));
  assert.ok(line.includes(String(ECON.turnIncome)), `日志里必须出现金额 ${ECON.turnIncome}，实际：${line}`);
  assert.equal(g.players[0].cash, before + ECON.turnIncome, '金额必须与现金增量一致');
});

t('G03·收租逐个地块记源：坐标 + 付款人 + 收款人 + 金额', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  ground.built = true;
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  collectRentNow(g);
  const key = `(${ground.col},${ground.row})`;
  const line = g.log.find((l) => l.includes(key) && l.includes(String(ECON.rent)));
  assert.ok(line, `必须有一行点名到那块地 ${key} 与金额 ${ECON.rent}，实际：` + JSON.stringify(g.log));
  assert.ok(line.includes('你') && line.includes('对手'), '三层里「谁触发 / 谁收」都要在，实际：' + line);
});

/* T19：点一行租金，能不能看到它是怎么算出来的。
 * 这条断言的重点**不是**「有解释」，而是「解释是**从牌面重算**出来的」：所以变异测试改的是
 * `ECON.rent`（公式一侧），屏上那句人话（日志一侧）一个字不改——两边必须分家，`agrees` 变假。
 * 如果实现是「把日志里的数读回来再回显」，这条永远绿，也就是没测到任何东西。 */
t('T19·租金行能追到算式，且算式是从牌面重算的（不是回显日志）', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  ground.built = true;
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  collectRentNow(g);
  const line = g.log.find((l) => l.includes(' 停在 (') && l.includes(String(ECON.rent)));
  assert.ok(line, '必须先有一行租金日志，实际：' + JSON.stringify(g.log));
  const why = explainLine(g, line, idOfLog(g, line));
  assert.ok(why, '租金行必须能解释，实际拿到 ' + why);
  assert.equal(why.kind, 'rent');
  assert.equal(why.due, ECON.rent, '这一行的应收必须是当前单价');
  assert.equal(why.paidActual, ECON.rent, '钱够的时候实付 = 应收');
  assert.equal(why.shortfall, 0, '钱够就不该有缺口');
  assert.equal(why.agrees, true, '账面自洽');
  assert.ok(why.formula.includes(String(ECON.rent)), '算式要写出这个具体数，实际：' + why.formula);
  // 非租金行不许编解释。
  assert.equal(explainLine(g, '你 掷出 4+1 = 5 步'), null, '非租金行必须返回 null（不可点），不许编一个');
  /* 买地行现在**可以**解释（T19 续）：地价 + 建造费两步合一，两个数都指得到。 */
  const buyWhy = explainLine(g, '你 买下 (5,2)，付 4000，剩现金 8200');
  assert.ok(buyWhy, '买地行应当能解释');
  assert.equal(buyWhy.kind, 'buy');
  assert.equal(buyWhy.due, ECON.landPrice + ECON.buildCost, '买地的数 = 地价 + 建造费');
  assert.equal(buyWhy.agrees, true, '与当前公式一致');
});

/* 这一条曾经是本切片的「有牙」判据：改 ECON.rent、不动日志，解释必须报「对不上」。
 * 主人复核时推翻了它——不是因为它没牙，而是因为它**在解释错的东西**：实付 200 时它也报
 * 「对不上」，把一次真实的支付说成程序错误。现在口径改了：解释的是**这一笔交易**，
 * 常量变了不改写历史，所以这里钉的是「常量变了，这笔账的结论不变」。 */
/* 这一条曾经是本切片的「有牙」判据：改 ECON.rent、不动日志，解释必须报「对不上」。
 * 主人复核时把它推翻了——不是它没牙，是它**在解释错的东西**：实付 200 时它也报「对不上」，
 * 把一次真实的支付说成程序错误。现在绑的是「常量变了，那笔账的结论不变」。
 * 注意：这里不能直接改 `ECON.rent`——测试里 import 进来的 ECON 是模块的一份快照，
 * 改它只改快照，引擎读的还是它自己那份，于是「改了常量」这件事根本没发生（假绿/假红都可能）。
 * 真正能改常量的是 URL 参数（`?rent=<n>`，tuning.js 的覆盖表），那属于浏览器探针的场景；
 * 单测这一层只钉「解释不读现场常量」：把牌面上的相关地块全部清掉，结论仍须不变。 */
t('T19·破产前只算真正收到钱的那一块（没轮到的不许说成「也在收」）', () => {
  // 主人的局：停在 (1,2)，两块相邻地都「符合收租资格」，但第一笔 282 只付得出 200 ⇒ 当场破产，
  // 循环 break，第二块一分钱没收到。第一版把「有资格」预先记进快照，于是详情说它也在收。
  const g = makeGame();
  const stop = g.cells.find((c) => c.col === 1 && c.row === 2);
  g.players[0].seat = g.cells.indexOf(stop);
  for (const c of g.cells) { if (c.kind === 'ground') { c.owner = g.players[1].id; c.mortgaged = false; } }
  g.players[0].cash = 200; g.players[0].deposit = 0;
  collectRentNow(g);
  const lines = g.log.filter((l) => l.includes(' 停在 (') && l.includes('租金'));
  assert.ok(lines.length >= 1, '必须真的写出了一行租金，实际：' + JSON.stringify(g.log));
  const first = explainLine(g, lines[0], idOfLog(g, lines[0]));
  assert.equal(first.factsKnown, true, '这一行有当时记下的事实');
  assert.equal(first.due, ECON.rent, '应收是单价');
  assert.equal(first.paidActual, 200, '实付 = 他能拿出来的 200');
  assert.equal(first.shortfall, ECON.rent - 200, '缺口要算出来');
  // 关键：记录里「付过钱的地」只能是真正付了的那一块。
  assert.equal(first.paidCells.length, 1,
    '只该记一块：他没付第二块就已破产，实际记录 ' + JSON.stringify(first.paidCells));
  assert.deepEqual(first.alsoPaidCells, [], '「还有谁也在收」必须是空的');
  // 而且日志里也确实只有这一行付租（第二块没有产生任何行）。
  assert.equal(lines.length, 1, '破产后不该再写第二块的行，实际：' + JSON.stringify(lines));
});

t('T19·旧档打开后继续打一回合：老的缺事实，新的查得到（不许写到 undefined 键）', () => {
  /* 主人复现：删掉旧版没有的 logIds / logSeq / rentTrace，用真实读档函数打开，
   * 再付下一笔租金 —— 此时日志 9 行、ID 只有 4 个，新交易的事实被写到 `undefined` 键，
   * 详情永远查不到。两个要求：① 旧记录的「缺失」状态要保留；② 新记录必须能正常查询。 */
  const g = makeGame();
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let stop = null;
  for (const s of g.cells) {
    if (s.kind !== 'road') continue;
    const n = DIRS4.filter(([dc, dr]) => {
      const nb = g.cells.find((x) => x.col === s.col + dc && x.row === s.row + dr);
      return nb && nb.kind === 'ground';
    }).length;
    if (n >= 1) { stop = s; break; }
  }
  assert.ok(stop);
  for (const c of g.cells) { if (c.kind === 'ground') { c.owner = g.players[1].id; c.mortgaged = false; } }
  g.players[0].seat = g.cells.indexOf(stop);
  g.players[0].cash = 5000; g.players[0].deposit = 0;
  collectRentNow(g);

  // 造出一个「旧版存档」：有 log、没有 logIds/logSeq/rentTrace。
  const s = save.snapshot(g);
  const oldLog = s.log.slice();
  delete s.logIds; delete s.logSeq; delete s.rentTrace;
  const g2 = makeGame();
  save.apply(g2, s);
  assert.equal(g2.logIds.length, 0, '旧档读回来应当没有 id');
  assert.equal(g2.rentTrace && Object.keys(g2.rentTrace).length, 0, '旧档读回来应当没有事实');

  // 旧行：仍然存在、仍然可解释，但必须自报「事实缺失」。
  const oldLine = g2.log.filter((l) => l.includes(' 停在 (') && l.includes('租金'))[0];
  assert.ok(oldLine, '旧档里应当还有那几行租金：' + JSON.stringify(g2.log));
  const oldWhy = explainLine(g2, oldLine, undefined);
  assert.equal(oldWhy.factsKnown, false, '旧记录没有事实，必须如实说缺失');
  assert.equal(oldWhy.due, null, '不许把实付当应收');

  // 新的一笔：走真实写日志路径（pushLog 必须先把两个数组补齐）。
  g2.players[0].cash = 5000; g2.players[0].deposit = 0;
  g2.players[0].seat = g2.cells.findIndex((c) => c.col === stop.col && c.row === stop.row);
  collectRentNow(g2);
  assert.equal(g2.log.length, g2.logIds.length, 'log 与 logIds 必须等长（否则新事实会写到 undefined 键）');
  assert.ok(!Object.prototype.hasOwnProperty.call(g2.rentTrace, 'undefined'),
    '新事实不许写到字符串键 "undefined"，实际键：' + JSON.stringify(Object.keys(g2.rentTrace)));
  /* 必须取**新追加的那几行**（按下标），不能按文本找：旧档里可能有一行文本完全相同，
   * 那时 lastIndexOf 会指到旧行、id 也是旧的，于是「查不到」看起来像产品坏了。
   * 这正是主人报的「两笔同文案」的同一种身份问题，只不过这次出在我的测试里。 */
  const beforeLen = s.log.length;
  const newer = [];
  for (let i = beforeLen; i < g2.log.length; i++) {
    if (g2.log[i].includes(' 停在 (') && g2.log[i].includes('租金') && g2.log[i].includes('四邻')) newer.push(i);
  }
  assert.ok(newer.length >= 1, '继续打这一回合必须写出新的租金行，实际新增 ' + (g2.log.length - beforeLen) + ' 行');
  const newIdx = newer[newer.length - 1];
  const newLine = g2.log[newIdx];
  const newWhy = explainLine(g2, newLine, g2.logIds[newIdx]);
  if (!newWhy) console.log('DEBUG newer', JSON.stringify(newer), 'idx', newIdx,
    'id', g2.logIds[newIdx], 'keys', JSON.stringify(Object.keys(g2.rentTrace)),
    'line', newLine, 'tail', JSON.stringify(g2.log.slice(-5)));
  assert.ok(newWhy, '新的一笔必须能解释（详情查得到）');
  assert.equal(newWhy.factsKnown, true, '新的一笔有事实');
  assert.equal(newWhy.due, ECON.rent, '新的一笔应收 = 单价');
  assert.ok(newWhy.paidCells.length >= 1, '新的一笔应当记下付过哪块地');
});

t('T19·同一停点付了两块：两条日志看到的是同一份事实', () => {
  /* 主人的复现：停在 (1,2)，现金够，先后向 (2,2) 与 (1,1) 各付 282。
   * 回看第一条却说「这一停只有上面这一块真的收到了钱」，第二条才承认两块 ——
   * 同一个停点的事实对两行不一致。判据：属于同一停点的每个行 id，`paidCells` 必须完全相同。 */
  const g = makeGame();
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let stop = null;
  for (const s of g.cells) {
    if (s.kind !== 'road') continue;
    const around = DIRS4.map(([dc, dr]) => g.cells.find((x) => x.col === s.col + dc && x.row === s.row + dr))
      .filter((x) => x && x.kind === 'ground');
    if (around.length >= 2) { stop = s; break; }
  }
  assert.ok(stop, '默认盘上必须找得到两侧都有地块的停点');
  for (const c of g.cells) { if (c.kind === 'ground') { c.owner = g.players[1].id; c.mortgaged = false; } }
  g.players[0].seat = g.cells.indexOf(stop);
  g.players[0].cash = 5000; g.players[0].deposit = 0;   // 现金够 ⇒ 两块都真付
  g.log.length = 0; g.logIds = [];
  collectRentNow(g);
  const rows = [];
  for (let i = 0; i < g.log.length; i++) {
    if (!g.log[i].includes(' 停在 (') || !g.log[i].includes('四邻')) continue;
    rows.push(explainLine(g, g.log[i], g.logIds[i]));
  }
  assert.ok(rows.length >= 2, '这一停应写出至少两行，实际 ' + rows.length);
  const first = JSON.stringify(rows[0].paidCells);
  for (const r of rows) {
    assert.equal(JSON.stringify(r.paidCells), first,
      '同一停点的每一行必须看到同一份「付过哪几块」，实际 ' + rows.map((x) => JSON.stringify(x.paidCells)).join(' vs '));
    assert.equal(r.paidCells.length, rows.length, '付过的地数应与行数一致（每块地一行）');
  }
  // 而且每一行自己的「这一行对应哪块地」仍然各是各的。
  assert.equal(new Set(rows.map((r) => r.land)).size, rows.length, '各行主张的地应当互不相同');
});

t('T19·同文本的两笔交易各有各的详情（后来那笔不许覆盖前一笔）', () => {
  /* 主人的复现：同一个人两次停在同一个点、两次都向同一块地付同样的钱；两次之间**另一块**邻地被抵押。
   * 两条日志文本完全相同——用文本当键时，第二次写入会覆盖第一次的详情，
   * 于是第一条也会说「那一块当时没收」。这里刻意构造「两块邻地」。 */
  const g = makeGame();
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let stop = null;
  let nb = null;
  for (const s of g.cells) {
    if (s.kind !== 'road') continue;
    const around = DIRS4.map(([dc, dr]) => g.cells.find((x) => x.col === s.col + dc && x.row === s.row + dr))
      .filter((x) => x && x.kind === 'ground');
    if (around.length >= 2) { stop = s; nb = around; break; }
  }
  assert.ok(stop, '默认盘上必须找得到一块两侧都是地块的停点');
  for (const c of g.cells) { if (c.kind === 'ground') { c.owner = g.players[1].id; c.mortgaged = false; } }
  g.players[0].seat = g.cells.indexOf(stop);
  g.players[0].cash = 5000; g.players[0].deposit = 0;
  collectRentNow(g);
  const firstLine = g.log.filter((l) => l.includes(' 停在 (') && l.includes('租金') && l.includes('四邻')).pop();
  const firstId = idOfLog(g, firstLine);
  const first = explainLine(g, firstLine, firstId);
  const n0 = first.paidCells.length;
  assert.ok(n0 >= 2, '第一笔至少记两块，实际 ' + JSON.stringify(first.paidCells));

  // 抵押其中一块，再停同一个点、同样有钱：后一笔的详情必须少一块。
  nb[0].mortgaged = true;
  g.log = []; g.logIds = [];
  g.players[0].cash = 5000; g.players[0].deposit = 0;
  collectRentNow(g);
  const secondLine = g.log.filter((l) => l.includes(' 停在 (') && l.includes('租金') && l.includes('四邻')).pop();
  const second = explainLine(g, secondLine, idOfLog(g, secondLine));
  assert.equal(second.paidCells.length, n0 - 1,
    '第二笔应比第一笔少一块，实际 ' + JSON.stringify(second.paidCells));

  // 身份分离：第一笔的详情没有被第二笔覆盖，两笔各有各的 id 与快照。
  assert.equal(first.paidCells.length, n0, '第一笔的详情不许被后一笔改写');
  assert.notEqual(firstId, idOfLog(g, secondLine), '两笔必须各有各的 id');
  /* 每个「停点 × 每块地」各存一条，所以总数不是 2；真正的不变量是：键唯一、两笔不重叠。 */
  const keys = Object.keys(g.rentTrace).map(Number).sort((a, b) => a - b);
  const secondIds = g.logIds.slice();
  const firstKeys = keys.filter((k) => k < Math.min(...secondIds));
  assert.ok(firstKeys.length >= 2, '第一笔至少存下两条，实际 ' + JSON.stringify(keys));
  assert.equal(new Set(keys).size, keys.length, '键必须唯一（不互相覆盖）');
  assert.ok(Math.max(...keys) >= Math.min(...secondIds), '第二笔的键与第一笔不在同一区间');
});

t('T19·存档读回之后：有事实就一致，没事实就如实说缺失（不许把实付当应收）', () => {
  const g = makeGame();
  /* 找一块「四邻里至少两块他人地块」的路面当停点：这样第一停就会付多笔，才测得出
   * 「一停里付过哪几块」。第一版这段写得很绕（还在循环里改盘面），直接没找到停点。 */
  for (const c of g.cells) { if (c.kind === 'ground') { c.owner = g.players[1].id; c.mortgaged = false; } }
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let picked = null;
  for (const s of g.cells) {
    if (s.kind !== 'road') continue;
    const n = DIRS4.filter(([dc, dr]) => {
      const nb = g.cells.find((x) => x.col === s.col + dc && x.row === s.row + dr);
      return nb && nb.kind === 'ground' && nb.owner;
    }).length;
    if (n >= 2) { picked = s; break; }
  }
  assert.ok(picked, '默认盘上必须找得到一块两侧都有他人地块的停点');
  g.players[0].seat = g.cells.indexOf(picked);
  const stopNo = g.players[0].seat;
  assert.ok(stopNo !== undefined);
  g.players[0].cash = 200; g.players[0].deposit = 0;
  collectRentNow(g);
  const line = g.log.find((l) => l.includes(' 停在 (') && l.includes('租金'));
  assert.ok(line, '需要有租金行：' + JSON.stringify(g.log));
  const before = explainLine(g, line, idOfLog(g, line));

  // 走存档往返：save.snapshot/apply 是产品自己用的两个函数（snapshot 只留 14 行 log）。
  const s = save.snapshot(g);
  const g2 = makeGame();
  save.apply(g2, s);
  const after = explainLine(g2, line, (s.logIds || [])[s.log.indexOf(line)]);
  assert.ok(after, '读回之后那一行仍应可解释（否则它变成点不开的死行）');
  if (before.factsKnown) {
    assert.equal(after.factsKnown, true, '事实应随存档一起回来');
    assert.equal(after.due, before.due, '应收不许变');
    assert.equal(after.paidActual, before.paidActual, '实付不许变');
    assert.deepEqual(after.paidCells, before.paidCells, '当时付过哪几块也不许变');
  } else {
    // 旧档：没有事实 ⇒ 必须自报缺失，而不是把实付冒充成应收。
    assert.equal(after.due, null, '没有事实时应收必须是 null（未知），不许拿实付顶上');
    assert.equal(after.agrees, null, '没有事实时不该声称「对得上」');
    assert.ok(/没有/.test(after.formula), '文案要说「这份记录里没有」，实际：' + after.formula);
  }
});

t('T19·牌面变了（抵押/换主）也不改写已发生的那笔账', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  collectRentNow(g);
  const line = g.log.find((l) => l.includes(' 停在 ('));
  const before = explainLine(g, line, idOfLog(g, line));
  ground.mortgaged = true;
  ground.owner = null;
  const after = explainLine(g, line, idOfLog(g, line));
  assert.equal(after.due, before.due, '应收是当时那笔账的数，不许跟着今天的牌面变');
  assert.equal(after.paidActual, before.paidActual, '实付更不该变');
  assert.equal(after.agrees, true, '账面依旧自洽');
  assert.deepEqual(after.rentingCells, before.rentingCells, '当时收了哪几块也不许变');
});

t('T19·实付少于应收（钱不够）时要解释这笔交易，而不是报「对不上」', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  const me = g.players[0];
  me.cash = 200; me.deposit = 0;
  me.bankrupt = false;
  collectRentNow(g);
  const line = g.log.find((l) => l.includes(' 停在 ('));
  assert.ok(line, '必须有租金行，实际：' + JSON.stringify(g.log));
  const why = explainLine(g, line, idOfLog(g, line));
  assert.ok(why);
  assert.equal(why.due, ECON.rent, '应收 = 单价');
  assert.equal(why.paidActual, 200, '实付 = 他当时有的钱（现金 200，存款 0）');
  assert.equal(why.shortfall, ECON.rent - 200, '缺口要算出来，不是一句对不上');
  assert.equal(why.agrees, true, '账面自洽：实付 + 缺口 = 应收 ⇒ 不该报「对不上」');
  assert.ok(!/对不上/.test(why.formula + JSON.stringify(why.terms)),
    '不许把“钱不够”写成“公式或日志有一处旧了”');
});

t('T19·列出来的收租地块必须是停点的正四邻（不许把斜对角算进去）', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  collectRentNow(g);
  const line = g.log.find((l) => l.includes(' 停在 ('));
  const why = explainLine(g, line, idOfLog(g, line));
  const stop = why.stop.match(/\((\d+),(\d+)\)/);
  const sc = +stop[1], sr = +stop[2];
  for (const c of why.paidCells) {
    const m = c.match(/\((\d+),(\d+)\)/);
    const dc = Math.abs(+m[1] - sc), dr = Math.abs(+m[2] - sr);
    assert.equal(dc + dr, 1, `${c} 不是停点 (${sc},${sr}) 的正四邻（曼哈顿距离 ${dc + dr}）`);
  }
});

t('T19·解释讲的是当时那笔账：之后抵押或换主不许改写它', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  collectRentNow(g);
  const line = g.log.find((l) => l.includes(' 停在 ('));
  const before = explainLine(g, line, idOfLog(g, line));
  ground.mortgaged = true;          // 之后抵押了
  ground.owner = g.players[0].id;   // 之后换主了（id 是 'you'，名字是「你」）
  const after = explainLine(g, line, idOfLog(g, line));
  assert.deepEqual({d: after.due, p: after.paidActual, a: after.agrees},
                   {d: before.due, p: before.paidActual, a: before.agrees},
                   '过去那笔账的结论不许被现在的牌面改写');
  assert.equal(after.paidCells.length, before.paidCells.length,
    '当时收了哪几块也不许变');
  // 但“现在”必须另说，且如实：这块地现在确实抵押了 / 确实换主了。
  assert.equal(after.nowMortgaged, true, '要能说出现在它是抵押中');
  assert.equal(after.nowOwner, g.players[0].name, '要能说出现在归谁（用名字，不是 id）');
  assert.equal(before.nowMortgaged, false, '当时它没抵押');
});

t('G03·两本账都动时各自金额都写出来（现金不够、从存款补）', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  ground.built = true;
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  const me = g.players[0];
  me.cash = 100; // 不够付一份租
  me.deposit = ECON.rent * 3;
  const cashBefore = me.cash, depBefore = me.deposit;
  collectRentNow(g);
  const paidCash = cashBefore - me.cash;
  const paidDep = depBefore - me.deposit;
  assert.ok(paidDep > 0, '这一构造必须真的动到存款，否则这条没测到目标');
  const line = g.log.find((l) => l.includes('存款'));
  assert.ok(line, '从存款补的时候必须在日志里出现「存款」，实际：' + JSON.stringify(g.log));
  assert.ok(line.includes(String(paidCash)) && line.includes(String(paidDep)),
    `现金 ${paidCash} 与存款 ${paidDep} 两个数都要出现，实际：${line}`);
});

// ── G13 随机可复现（design.md:50-51 测法①、IMPLEMENTATION.md §3.2）────────
// 修前实测（.scratch/g13-seed/BASELINE.md）：seed=1 同一进程跑两次，**第 0 回合就分叉**——
// 骰子走的 `Math.random`，种子只进盘面几何。下面五条把它们钉住。
// 固定策略：双方都用 botPlan（不改规则值，只提供一个确定输入序列）。
function playRounds(seed, rounds) {
  const g = makeGame();
  g.rng = makeRng(seed); // 显式：测试不依赖 BOARD.seed
  const snaps = [];
  let guard = 0;
  while (g.phase !== 'over' && snaps.length < rounds && guard < rounds * 6) {
    guard++;
    if (g.phase === 'idle') { rollDice(g); advance(g); }
    else if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); }
    else if (g.phase === 'decide') {
      const p = botPlan(g);
      if (p.type === 'buy') buy(g, p.cell.col, p.cell.row); else declineBuy(g);
      endTurn(g);
      snaps.push(JSON.stringify(g));
    } else break;
  }
  return snaps;
}

t('G13·同种子 + 同输入序列 ⇒ 逐回合完全相同（修前第 0 回合就分叉）', () => {
  for (const seed of [1, 7, 42]) {
    const a = playRounds(seed, 120);
    const b = playRounds(seed, 120);
    assert.ok(a.length > 50, `seed ${seed} 的局太短（${a.length} 回合），这条就没测到什么`);
    assert.equal(a.length, b.length, `seed ${seed} 回合数不同：${a.length} vs ${b.length}`);
    for (let i = 0; i < a.length; i++) {
      assert.equal(a[i], b[i], `seed ${seed} 第 ${i} 回合就不同（同种子必须可复现）`);
    }
  }
});

t('G13·换种子确实改变棋局（不是种子被忽略了的假复现）', () => {
  const a = playRounds(1, 120);
  const b = playRounds(2, 120);
  assert.ok(a.length > 0 && b.length > 0);
  assert.notEqual(a[0], b[0], '换种子后第一回合应当不同（否则种子没进骰子）');
});

t('G13·源码里只有一条随机流：game/src 的**代码**不得出现 Math.random（注释里可以提）', () => {
  const dir = new URL('../src/', import.meta.url);
  const hits = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.js')) continue;
    // #1411：这不是产品代码的缺陷，是**测试之间**的竞态。`test/negctl.mjs` 会在并行运行期间
    // 往 `game/src/` 写一个 `main.__negctl.js` 再用 unlink 删掉；本循环先 readdir 再 readFile，
    // 正好卡在那个窗口里 ⇒ ENOENT。实测：单独跑 `node --test test/engine.test.mjs` 44/44 全绿，
    // 整套 `node --test` 里偶发红（我这轮连中两次）。两处都改：跳过临时文件、并容忍瞬间消失。
    if (f.includes('__')) continue;
    let code;
    try {
      code = readFileSync(new URL(f, dir), 'utf8');
    } catch (e) {
      if (e && e.code === 'ENOENT') continue; // 并行瞬态文件，不属于 game/src 的源码
      throw e;
    }
    // 先去掉注释再判：注释里写「这里原来用 Math.random」是解释，不是用法。
    // 第一版没去注释，四个文件全被当成违例（连「本文件不用 Math.random」的自述也算）——
    // 检查器的第一版假红，记在这里。
    const noBlock = code.replace(/\/\*[\s\S]*?\*\//g, '');
    const bare = noBlock.replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    if (/Math\.random/.test(bare)) hits.push(f);
  }
  assert.deepEqual(hits, [], `这些文件还在用不可注入的随机源：${hits.join(', ')}`);
});

t('G13·同一流状态同一次取用给同一面（流本身是纯的）', () => {
  const a = makeRng(9);
  const b = makeRng(9);
  const da = [];
  const db = [];
  for (let i = 0; i < 20; i++) { da.push(nextDie(a)); db.push(nextDie(b)); }
  assert.deepEqual(da, db);
  assert.ok(da.every((d) => d >= 1 && d <= 6), '骰面必须落在 1–6');
  assert.ok(new Set(da).size > 1, '20 掷全一样就说明流没在推进');
});

// ── #1116：预判落点必须与真结算一致，推挤拒推这条路上也一样 ────────────
// 背景：`previewDir()` 原来是一份**手抄的 `runStraight()`**，只建模「撞墙」，没建模
// `step()` 里的推挤拒推。于是推挤模式下屏上写「←西 停 (2,4)，付租 0」，按下去角色根本没动，
// 停在原地付了 564 租。实测 40 局 694 条方向句里 250 条（36.0%）错，合并模式 0/78
// （`.scratch/1116/probe/sweep2.mjs`）。
// 这条钉住的是形状而不是数字：**只要是「推不动」，预判落点就必须等于原地**。
// 负对照：同一段断言拿去跑改动前的引擎副本 67/67 报红（`.scratch/1116/probe/regress.mjs`）。
t('决策读数·推不动时预判落点必须等于原地（预判与真结算同一段代码）', () => {
  const saved = [RULES.pushable, RULES.merge, RULES.contentSeed];
  // 必须先开开关再 makeGame()：撒块发生在 makeGame() 里（第一版我把顺序写反了，
  // 于是盘上一块都没有、一个「推不动」都走不到，测试自己报「等于没跑」——
  // 这是断言写对、量具漏路径的第三次学费）。
  RULES.pushable = true; RULES.merge = true; RULES.contentSeed = true;
  try {
    const g = makeGame();
    // 不依赖种子：直接造一个「前方有货、身后也放不下」的局面 ——
    // 这正是 `step()` 拒推、而旧 `previewDir()` 说会挪位置的那一种。
    const DIRV = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
    const BACKV = { 东: '西', 西: '东', 南: '北', 北: '南' };
    let built = null;
    for (const cand of ['东', '南', '西', '北']) {
      const here = g.players[0].seat;
      const h = g.cells[here];
      const [dc, dr] = DIRV[cand];
      const tgt = cellAt(g, h.col + dc, h.row + dr);
      const [bc, br] = DIRV[BACKV[cand]];
      const back = cellAt(g, h.col + bc, h.row + br);
      // 身后必须是路且空（能让它「原本以为能推」），前方必须是路且有货。
      if (!tgt || tgt.kind !== 'road' || !back || back.kind !== 'road') continue;
      for (const c of g.cells) c.content = null;
      tgt.content = '货';
      back.content = '木'; // 身后已有块 ⇒ 拒推
      g.players[0].facing = cand;
      g.active = 0;
      g.phase = 'moving';
      g.momentum = 3;
      g.pendingDir = [cand];
      if (pushForecast(g, cand).kind !== 'blocked') continue;
      built = { cand, here, h };
      break;
    }
    assert.ok(built, '造不出「推不动」的局面：盘上没有前后都是路的格子');
    const pv = previewDir(g, built.cand);
    assert.ok(pv && !pv.unknown, '推不动时落点是确定的（就是原地），不该报「不确定」');
    assert.equal(pv.seat, built.here, '推不动 ⇒ 预判落点必须是原地');
    const gc = structuredClone(g);
    chooseDir(gc, built.cand);
    advance(gc);
    assert.equal(gc.players[0].seat, built.here, '推不动 ⇒ 真结算后仍在原地');
    assert.equal(pv.seat, gc.players[0].seat, '预判必须与真结算一致');
  } finally {
    [RULES.pushable, RULES.merge, RULES.contentSeed] = saved;
  }
});

// ── #1179：掷骰后自动直行的步数 ──────────────────────────────────────────
// 钉两件事：① `autoAdvance().steps` 就是**实际换位次数**；② 它与方向屏用的
// `previewDir().steps` 是同一个量（同一行 `stepTally.n += 1`），不是两份口径。
// 为什么值得钉：买地屏那句「刚才掷出 N 步，走了 k 步」完全靠这个读数，
t('自动直行·步数与停下原因来自引擎本身（不是界面另数一份）', () => {
  const g = makeGame();
  let checked = 0;
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 6 && guard++ < 5000) {
    if (g.phase === 'idle') {
      const seat0 = g.players[g.active].seat;
      const mom = rollDice(g);
      const r = autoAdvance(g);
      assert.ok(r.steps >= 0 && r.steps <= mom, `走了 ${r.steps} 步，掷出 ${mom} 步 —— 步数必须在两者之间`);
      assert.ok(['exhausted', 'wall', 'nopath', null].includes(r.stop), `停下原因只能是三种之一，实际 ${r.stop}`);
      if (r.stop === 'wall') assert.equal(g.momentum, 0, '撞墙清零后动量必须是 0');
      if (r.stop === 'nopath') assert.equal(g.momentum, 0, '无路可走时动量必须清空');
      // 走满且进买地屏 ⇒ 步数必须等于掷出（否则「走满」那句就是假的）。
      if (r.stop === 'exhausted' && r.phase === 'decide') assert.equal(r.steps, mom, '走满时步数必须等于掷出步数');
      void seat0;
      checked++;
      continue;
    }
    if (g.phase === 'moving' && g.pendingDir) {
      // 同一个量：方向屏的 previewDir 与自动直行必须一致。
      const pv = previewDir(g, g.pendingDir[0]);
      if (pv && !pv.unknown) {
        const sim = structuredClone(g);
        chooseDir(sim, g.pendingDir[0]);
        const r2 = autoAdvance(sim);
        assert.equal(pv.steps, r2.steps, '方向屏的步数与自动直行的步数必须来自同一个量');
      }
      chooseDir(g, g.active === 0 ? g.pendingDir[0] : botPlan(g).dir);
      autoAdvance(g);
      continue;
    }
    if (g.phase === 'decide') {
      if (g.pendingBuy) declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  assert.ok(checked > 0, '这一段必须真的跑到掷骰，否则断言是空转');
});

t('T19·一停钱不够时，合计行与收款行也按这一停的账算（不是块数×单价）', () => {
  /* 主人的局：停在 (1,2)，只有 400 现金，先付 282 再付 118。
   * 逐块行的账是对的（第二行写清欠 164），但「这一停共付 400」与「对手存款 +400」
   * 却说「账面对不上」——它们拿「块数 × 单价」（564）去对实付（400），
   * 把「钱不够」又当成了「程序出错」。合计/收款行的判据必须同样是「实付 + 缺口 = 应收」。 */
  const g = makeGame();
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let stop = null;
  for (const s of g.cells) {
    if (s.kind !== 'road') continue;
    const around = DIRS4.map(([dc, dr]) => g.cells.find((x) => x.col === s.col + dc && x.row === s.row + dr))
      .filter((x) => x && x.kind === 'ground');
    if (around.length >= 2) { stop = s; break; }
  }
  assert.ok(stop);
  for (const c of g.cells) { if (c.kind === 'ground') { c.owner = g.players[1].id; c.mortgaged = false; } }
  g.players[0].seat = g.cells.indexOf(stop);
  g.players[0].cash = 400; g.players[0].deposit = 0;
  g.log.length = 0; g.logIds = [];
  collectRentNow(g);

  const rows = [];
  for (let i = 0; i < g.log.length; i++) rows.push({ line: g.log[i], why: explainLine(g, g.log[i], g.logIds[i]) });
  const perCell = rows.filter((r) => r.why && r.why.kind === 'rent');
  const total = rows.find((r) => r.why && r.why.kind === 'stopTotal');
  const credit = rows.find((r) => r.why && r.why.kind === 'credit');
  assert.ok(perCell.length >= 2, '这一停应当至少两行逐块账，实际 ' + perCell.length);
  assert.ok(total, '应当有一行「这一停共付」，实际：' + JSON.stringify(g.log));
  assert.ok(credit, '应当有一行收款人存款');

  const dueExpected = perCell.length * ECON.rent;
  for (const r of [total, credit]) {
    assert.equal(r.why.due, dueExpected, r.why.kind + ': 应收应是 ' + dueExpected);
    assert.equal(r.why.paidActual, 400, r.why.kind + ': 实付应是 400');
    assert.equal(r.why.shortfall, dueExpected - 400, r.why.kind + ': 缺口应是 ' + (dueExpected - 400));
    assert.equal(r.why.agrees, true, r.why.kind + ': 两本账对得上，不许报「对不上」');
  }
  const sumPaid = perCell.reduce((a, r) => a + r.why.paidActual, 0);
  assert.equal(sumPaid, 400, '逐块实付之和应等于 400，实际 ' + sumPaid);
  assert.equal(perCell.reduce((a, r) => a + r.why.due, 0), dueExpected, '逐块应收之和应等于合计应收');
});

t('T19·单价后来改了，整段解释仍读历史单价（不许写「2 块 × 今天的价」）', () => {
  /* 主人的最后一处：按 282/块发生两笔后把当前单价设成 300，回看时逐块仍是 282，
   * 但「合计」「存款」写「应收 564（2 块 × 300）」—— 拿今天的单价解释昨天的账。
   * 这里直接把 `ECON.rent` 改成 300 再读解释：真实覆盖走 `?rent=`，但两条路径改的是同一个量。
   * 判据：任何一条解释里的单价都必须是**这一停记下的那个**；旧档没记就如实说缺失。 */
  const g = makeGame();
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let stop = null;
  for (const s of g.cells) {
    if (s.kind !== 'road') continue;
    const around = DIRS4.map(([dc, dr]) => g.cells.find((x) => x.col === s.col + dc && x.row === s.row + dr))
      .filter((x) => x && x.kind === 'ground');
    if (around.length >= 2) { stop = s; break; }
  }
  assert.ok(stop);
  for (const c of g.cells) { if (c.kind === 'ground') { c.owner = g.players[1].id; c.mortgaged = false; } }
  g.players[0].seat = g.cells.indexOf(stop);
  g.players[0].cash = 5000; g.players[0].deposit = 0;
  g.log.length = 0; g.logIds = [];
  const booked = ECON.rent;                 // 记账时的单价
  collectRentNow(g);
  const ids = g.logIds.slice();
  const lines = g.log.slice();

  // 之后有人改了单价。真实路径是 `?rent=`；这里改同一个量，验证解释**不读**现场常量。
  ECON.rent = booked + 18;                  // 282 -> 300
  try {
    const why = lines.map((l, i) => explainLine(g, l, ids[i])).filter(Boolean);
    assert.ok(why.length >= 3, '至少有逐块、合计、存款三种解释');
    for (const w of why) {
      assert.equal(w.termUnit, booked,
        `${w.kind}: 解释里的单价必须是 ${booked}（记账时），实际 ${w.termUnit}`);
      assert.ok(!String(w.formula).includes(String(booked + 18)),
        `${w.kind}: 公式里出现了今天的单价 ${booked + 18}：${w.formula}`);
      const terms = JSON.stringify(w.terms || []);
      assert.ok(!terms.includes(String(booked + 18)),
        `${w.kind}: 明细里出现了今天的单价 ${booked + 18}：${terms}`);
    }
    // 逐块行的应收也不能动。
    for (const w of why.filter((x) => x.kind === 'rent')) {
      assert.equal(w.due, booked, '逐块应收 = 记账时的单价');
    }
  } finally {
    ECON.rent = booked;
  }
});

// ── 抵押不能是把分数变出来的机器（T23②）───────────────────────────────────────
// 主人 2026-11-27 在 seed 2 走到底实测：最后一回合按抵押键 19,520 赢，不按 17,520 输。
// 病因：assetsOf 把地块按全价计、却不扣抵押债 ⇒ 每押一块凭空 +2,000。
t('T23·押一块不会让计分资产变多', () => {
  const g = makeGame();
  const me = g.players[0];
  const c = g.cells.find((x) => x.kind === 'ground' && x.owner === null);
  c.owner = me.id;
  c.mortgaged = false;
  const before = assetsOf(g, me);
  const r = mortgage(g, c.col, c.row);
  assert.equal(r.ok, true, '这一块应当能抵押');
  const after = assetsOf(g, me);
  assert.equal(after, before, `抵押一次资产从 ${before} 变成 ${after}，不该变`);
  assert.equal(unmortgageCost(g, c), r.amount, '当天赎回价应当等于拿到的钱，否则这条判据不成立');
});

// ── 抵押中的地不付维持费（T23①）────────────────────────────────────────────
t('T23·抵押中的地不计维持费', () => {
  const g = makeGame();
  const me = g.players[0];
  const c = g.cells.find((x) => x.kind === 'ground' && x.owner === null);
  c.owner = me.id;
  c.mortgaged = false;
  me.cash = 10000;
  g.active = 0;
  const pay = () => { const b = me.cash; rollDice(g); return b - me.cash; };
  const withOne = pay();
  mortgage(g, c.col, c.row);
  const mortgaged = pay();
  assert.ok(withOne > mortgaged, `抵押后应当少付维持费（${withOne} -> ${mortgaged}）`);
  assert.equal(withOne - mortgaged, ECON.upkeepPerLand, '差额应当正好是一块的维持费');
});

// ── 维持费只有一个口径：引擎扣的 == upkeepDue() 算的（T23 的收尾）──────────────
t('T23·引擎实际扣的维持费等于 upkeepDue()', () => {
  const g = makeGame();
  const me = g.players[0];
  g.active = 0;
  const lands = g.cells.filter((c) => c.kind === 'ground').slice(0, 3);
  for (const c of lands) { c.owner = me.id; c.mortgaged = false; }
  mortgage(g, lands[0].col, lands[0].row);
  const due = upkeepDue(g, me);
  assert.equal(due, 2 * ECON.upkeepPerLand, '三块地押一块 ⇒ 只该按两块计');
  me.cash = 5000;
  const before = me.cash;
  rollDice(g);
  const spent = before - me.cash;
  assert.equal(spent, due - ECON.turnIncome,
    `掷骰这一步现金变化应当 = 维持费 ${due} − 收入 ${ECON.turnIncome}，实际 ${spent}`);
});

// ── 抵押必须能真救急（T23 的验收判据）───────────────────────────────────────
t('T23·抵押真能救急：同一种局面，不押破产、押了还站着', () => {
  const setup = () => {
    const g = makeGame();
    const me = g.players[0];
    const lands = g.cells.filter((c) => c.kind === 'ground').slice(0, 2);
    for (const c of lands) { c.owner = me.id; c.mortgaged = false; c.built = true; }
    me.cash = 198; me.deposit = 0;
    return { g, me, lands };
  };

  const a = setup();
  payForced(a.g, a.me, a.g.players[1], 202, '这一停的租');
  assert.equal(a.me.bankrupt, true, '两本账 198 付 202，不押应当破产');
  assert.equal(assetsOf(a.g, a.me), 0, '破产者不排名，资产记 0');

  const b = setup();
  const r = mortgage(b.g, b.lands[0].col, b.lands[0].row);
  assert.equal(r.ok, true, '有一块未抵押的地，应当能押');
  assert.equal(b.me.cash, 198 + r.amount, '抵押拿到现金');
  payForced(b.g, b.me, b.g.players[1], 202, '这一停的租');
  assert.equal(b.me.bankrupt, false, '押一块之后应当付得出这 202、活下来');
  assert.ok(assetsOf(b.g, b.me) > 0, '活下来时资产应当大于 0');
});

// ── 买地窗口按「有没有无主地」开，不按「现在买不买得起」（2026-11-27 实玩发现）─────
// 死在 cash 门槛上：窗口只在移动结束算一次，抵押改完现金不重算 ⇒ 玩家拿到钱仍买不了。
t('T26·抵押后买地窗口按新局面重开，买不起的门槛仍在 buy() 里', () => {
  const g = makeGame();
  const me = g.players[0];
  g.active = 0; g.day = 5; g.phase = 'decide';
  // 让 (3,1) 站着、四邻留三块无主地
  me.seat = g.cells.findIndex((c) => c.col === 3 && c.row === 1);
  for (const c of g.cells) { c.owner = null; c.built = false; c.mortgaged = false; }
  const vac = vacantNear(g, me);
  assert.ok(vac.length > 0, '这个座位应当有四邻无主地');
  const elsewhere = g.cells.filter((c) => c.kind === 'ground' && !vac.includes(c)).slice(0, 3);
  for (const c of elsewhere) { c.owner = me.id; c.built = true; }

  // 现金不够时：`buyableNear` 空、`vacantNear` 非空 —— 窗口该按后者开。
  me.cash = 680;
  assert.equal(buyableNear(g, me).length, 0, '现金不够时不应有「买得起」的地');
  assert.ok(vacantNear(g, me).length > 0, '但无主地是存在的');

  // 抵押两块 → 现金过线 → 真买得成。
  for (let i = 0; i < 2; i++) {
    const free = mortgageableOwned(g, me);
    assert.ok(free.length > 0, '应当还有可抵押的地');
    assert.equal(mortgage(g, free[0].col, free[0].row).ok, true);
  }
  assert.ok(me.cash >= ECON.landPrice + ECON.buildCost, `抵押两块后现金 ${me.cash} 应当买得起`);
  const target = vacantNear(g, me)[0];
  g.pendingBuy = vacantNear(g, me);       // UI 现在就是这么开窗的
  assert.equal(buy(g, target.col, target.row), true, '窗口开着且现金够，应当买成');
});

// 反向：窗口开着但现金不够时，`buy()` 必须拒绝（UI 不能借走引擎的门）。
t('T26·窗口开着但没钱，buy() 仍然拒绝', () => {
  const g = makeGame();
  const me = g.players[0];
  g.active = 0;
  for (const c of g.cells) { c.owner = null; c.built = false; c.mortgaged = false; }
  // 默认座位 (0,3) 四邻全是路 ⇒ 先找一个真有无主地邻居的路格。
  let seat = -1;
  for (const c of g.cells) {
    if (c.kind !== 'road') continue;
    const keep = me.seat; me.seat = g.cells.indexOf(c);
    const n = vacantNear(g, me).length;
    me.seat = keep;
    if (n > 0) { seat = g.cells.indexOf(c); break; }
  }
  assert.ok(seat >= 0, '这张盘上应有「四邻有无主地」的路格');
  me.seat = seat;
  const vac = vacantNear(g, me);
  assert.ok(vac.length > 0);
  me.cash = 0;
  g.pendingBuy = vac;                     // 故意开着
  assert.equal(buy(g, vac[0].col, vac[0].row), false, '没钱就不该买成，即使窗口开着');
  assert.equal(g.cells.filter((c) => c.owner === me.id).length, 0, '地也不该易主');
});

console.log(`
${pass} 条通过${process.exitCode ? '（有失败）' : ''}`);
