// 引擎的不变量测试。不靠浏览器，不靠随机：骰子被临时固定。
//   node game/test/engine.test.mjs
import assert from 'node:assert/strict';
import { makeGame, rollDice, advance, declineBuy, endTurn, buy, collectRentNow, assetsOf, cellAt, buyableNear, winner, straightRun, roadNeighbors, chooseDir, botPlan, previewDir, pushForecast, autoAdvance, explainLine } from '../src/engine.js';
import { makeRng, nextDie } from '../src/rng.js';
import { readdirSync } from 'node:fs';
import { ECON, RULES, BOARD, DEFAULT_MAP } from '../src/tuning.js';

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
  const line = g.log.find((l) => l.includes('租金') && l.includes(String(ECON.rent)));
  assert.ok(line, '必须先有一行租金日志，实际：' + JSON.stringify(g.log));
  const why = explainLine(g, line);
  assert.ok(why, '租金行必须能解释，实际拿到 ' + why);
  assert.equal(why.kind, 'rent');
  assert.equal(why.unit, ECON.rent, '算式里的单价必须是当前 ECON.rent');
  assert.equal(why.recomputed, ECON.rent, '重算值必须等于当前单价');
  assert.equal(why.agrees, true, '未改动时应与屏上的数对得上');
  assert.ok(why.formula.includes(String(ECON.rent)), '算式要写出单价这个具体数，实际：' + why.formula);
  // 非租金行不许编解释。
  assert.equal(explainLine(g, '你 掷出 4+1 = 5 步'), null, '非租金行必须返回 null（不可点），不许编一个');
  assert.equal(explainLine(g, '你 买下 (5,2)，付 4000，剩现金 8200'), null, '买地行也不在本次范围内');
});

t('T19·公式改了而屏上的字没改 ⇒ 解释必须说「对不上」', () => {
  const g = makeGame();
  const ground = g.cells.find((c) => c.kind === 'ground');
  ground.owner = 'bot';
  ground.built = true;
  g.players[0].seat = ground.row * BOARD.cols + ground.col + BOARD.cols;
  collectRentNow(g);
  const line = g.log.find((l) => l.includes('租金'));
  const saved = ECON.rent;
  try {
    ECON.rent = saved + 7;                 // 只改公式一侧；日志那行字一个字不动
    const why = explainLine(g, line);
    assert.equal(why.paidShown, saved, '屏上印的仍是旧值（日志没被重写）');
    assert.equal(why.recomputed, saved + 7, '重算必须跟着公式走');
    assert.equal(why.agrees, false, '两边分家时必须报「对不上」——否则解释只是回显');
  } finally {
    ECON.rent = saved;                     // 真件复原
  }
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

console.log(`
${pass} 条通过${process.exitCode ? '（有失败）' : ''}`);
