// 撞墙岔口「该问就问、不该问就不问」的用例。
//
// 为什么用构造局面而不是只跑整局：整局只能证明「至少有一次会问」，而这条规则的核心是**否**
// ——两边一样时不许停。所以这里直接摆出两种局面：
//   ① 一边能买的地和另一边不同 ⇒ 必须问（`advance()` 返回 'fork'，两个读数由引擎算）。
//   ② 两边能买的地一模一样      ⇒ 必须不问（与改前逐字节同一条路：自动转 + 同一句日志）。
//
// 局面几何（`?seed=` 之外改不了 BOARD，所以在当前盘上把用不上的格子全改成地块）：
//   一条横走廊 (0,1)–(4,1)，玩家在 (1,1) 朝东、动量 6。
//   走到 (4,1) 撞墙 ⇒ 东/北/南都不是路，只有回头（西）能走 —— 这正是「撞墙后只剩一格」
//   在真盘上唯一可能的形状（`dirCandidates()` 的回头方向只在三个方向都走不通时才出现）。
//   留在这里 = 停在 (4,1)；往前走 = 沿走廊退回 (1,1)（动量正好用完，不再撞第二次墙）。
import { test } from 'node:test';
import assert from 'node:assert/strict';

// `?forkask=ask` 必须在 import 之前进地址栏（forkask.js 的 FORK_ON 是 import 时常量）。
if (typeof globalThis.location === 'undefined') globalThis.location = { search: '?forkask=ask' };

const { makeGame, advance, rollDice, chooseDir, endTurn, buy, declineBuy, buyableNear,
  forkReading, forkAskDue, canStopAtFork } = await import('../src/engine.js');
const { BOARD } = await import('../src/tuning.js');
const { forkScreen, forkOpen, forkLines, stayAtFork, goAtFork, playOut, cloneGame, armForkAsk } =
  await import('../src/forkask.js');

const COLS = BOARD.cols;
const idx = (c, r) => r * COLS + c;
const ROAD = [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1]];

/** 走廊局面。`free` = 留给玩家买的无主地块（其余地面全部归对手 ⇒ 读数只由它们决定）。 */
function corridor({ free = [], cash = 12_000 } = {}) {
  const g = makeGame();
  for (const cell of g.cells) { cell.kind = 'ground'; cell.owner = 'bot'; cell.built = false; }
  for (const [c, r] of ROAD) g.cells[idx(c, r)].kind = 'road';
  for (const [c, r] of free) g.cells[idx(c, r)].owner = null;
  g.players[0].seat = idx(1, 1);
  g.players[0].facing = '东';
  g.players[0].cash = cash;
  g.players[1].seat = idx(0, 1);
  g.players[1].facing = '西';
  g.players[1].cash = cash;
  return g;
}

/** 掷好的动量摆在移动中，然后交给真 `advance()` 走到下一个要人的地方。 */
function stepIntoFork(g, momentum = 6, arm = true, day = 5) {
  // 规则只在第 3 天起问（`FORK_FROM_DAY`）⇒ 构造局面默认摆在中段。
  g.day = day;
  g.phase = 'moving';
  g.active = 0;
  g.lastRoll = [3, 3];
  g.momentum = momentum;
  g.forkAsk = arm;
  g.forkAsked = false;
  return advance(g);
}

test('撞墙岔口：两边能买的地不同 ⇒ 停下来问一次，读数由引擎算', () => {
  // 留在 (4,1) 买不到；退到 (1,1) 能买 (1,0)。⇒ 该问。
  const g = corridor({ free: [[1, 0]] });
  assert.equal(stepIntoFork(g), 'fork', '应当停在岔口屏');
  const r = forkReading(g);
  assert.equal(r.differs, true);
  assert.equal(r.stay.col, 4); assert.equal(r.stay.row, 1);
  assert.equal(r.stay.lots, 0);
  assert.equal(r.turn.d, '西');
  assert.equal(r.turn.col, 1); assert.equal(r.turn.row, 1);
  assert.equal(r.turn.lots, 1);
  assert.equal(r.turn.steps, 3);
  // 屏上两行与读数同一份（不另算）
  const lines = forkLines(r);
  // 句子里的金额/块数一律用引擎读数拼，不写死（这一盘的租金由 BOARD.roadCells 现算）。
  // 句子里的金额/地号一律用引擎读数拼，不写死（这一盘的租金由 BOARD.roadCells 现算）。
  assert.equal(lines.stay, `留 (4,1)：这一停付租 ${r.stay.rent}，无地可买`);
  assert.equal(lines.turn, `往西 走 3 步到 (1,1)：付租 ${r.turn.rent}，可买 1 块 (1,0)`);
  assert.ok(forkOpen(g));
  assert.equal(forkScreen(g).differs, true);
});

test('负对照：两边能买的地一模一样 ⇒ 不许停，照旧自动转过去', () => {
  // 两边都没有可买的地 ⇒ `differs` 必须为 false，`advance()` 不能返回 'fork'。
  const g = corridor({ free: [] });
  const mark = g.log.length;
  const ph = stepIntoFork(g);
  assert.notEqual(ph, 'fork', '两边一样时不许停');
  assert.ok(g.log.slice(mark).some((l) => l.includes('只有一条路可走，自动转西')),
    '应当留下与改前逐字相同的自动转日志');
  assert.equal(g.pendingDir, null);
  assert.equal(forkScreen(g), null);
});

test('负对照：同一批无主地、只差付租 ⇒ 也不问（付多少不是选择）', () => {
  // 两边四邻都没有无主地 ⇒ 可拿到的地集合相同，只有租金可能不同 ⇒ 不问。
  const g = corridor({ free: [] });
  assert.notEqual(stepIntoFork(g), 'fork', 'no ask');
});

test('负对照：第 3 天之前不问（开局两天不拿几何运气当选择）', () => {
  const g = corridor({ free: [[1, 0]] });
  assert.notEqual(stepIntoFork(g, 6, true, 2), 'fork', '第 2 天不许问');
  const g3 = corridor({ free: [[1, 0]] });
  assert.equal(stepIntoFork(g3, 6, true, 3), 'fork', '第 3 天该问');
});

test('负对照：两边印出来一模一样（都无地可买、付租相同）⇒ 不许问', () => {
  // 2026-11-29 复核从 200 种子的真盘里抓到的反例（seed 128 第 4 天）的走廊版：
  // 留 (4,1) 与走 (1,1) 各自的无主地是 (4,0) / (1,0)，**都不在买得起的范围内**（现金 1,000）
  // ⇒ 屏上两行都是「付租 846，无地可买」，逐字一样。这种局面不许停：玩家读不出差别。
  const g = corridor({ free: [[4, 0], [1, 0]], cash: 1_000 });
  // 摆到「撞墙那一刻」：人在 (4,1) 朝东、还剩 3 步、唯一可走的是西。
  // （同一读数也能从 (1,1) 掷 6 步自动走出去得到 —— 见下面的 `stepIntoFork` 一臂。）
  g.day = 5; g.phase = 'moving'; g.active = 0; g.lastRoll = [3, 3];
  g.momentum = 3; g.forkAsk = true; g.forkAsked = false; g.forkAsks = 0;
  g.players[0].seat = idx(4, 1);
  g.pendingDir = ['西'];
  const r0 = forkReading(g);
  assert.ok(r0, '这一停应当算得出读数');
  assert.equal(r0.sameSet, false, 'vacant 集合确实不同（这正是旧判据会问的原因）');
  assert.equal(r0.differs, false, '但屏上印出来一样 ⇒ 不构成真取舍');
  const lines = forkLines(r0);
  // 两行前面各自点名动作（「留 …」/「往西 走 N 步到 …」），后面那半才是**这一停的后果**。
  // 这条反例的要点是后果那半逐字一样：付租一样、两边都「无地可买」。
  const consequence = (s) => s.slice(s.indexOf('：') + 1).replace('这一停', '');
  assert.equal(consequence(lines.stay), `付租 ${r0.stay.rent}，无地可买`);
  assert.equal(consequence(lines.turn), `付租 ${r0.turn.rent}，无地可买`);
  assert.equal(r0.stay.rent, r0.turn.rent, '两边付租也一样');
  assert.equal(r0.stay.lots, 0); assert.equal(r0.turn.lots, 0);
  assert.ok(lines.stay.endsWith('无地可买') && lines.turn.endsWith('无地可买'), '两边都无地可买');
  assert.equal(r0.stay.rent, r0.turn.rent, '两边付租也一样');
  assert.equal(forkAskDue(g), false, '屏上读不出差别 ⇒ 引擎不许问');
  // 真 `advance()` 一臂：从 (1,1) 掷 6 步，自动走到 (4,1) 撞墙 —— 旧判据会在这里停。
  const g2 = corridor({ free: [[4, 0], [1, 0]], cash: 1_000 });
  assert.notEqual(stepIntoFork(g2, 6), 'fork', '屏上读不出差别 ⇒ 不许停');
  assert.equal(forkScreen(g2), null);
  assert.ok(g2.log.some((l) => l.includes('只有一条路可走，自动转西')), '应当照旧自动转过去');
});

test('一局只问一次：第二回同样的局面不再问', () => {
  const g = corridor({ free: [[1, 0]] });
  assert.equal(stepIntoFork(g), 'fork');
  assert.equal(g.forkAsks, 1);
  goAtFork(g);
  advance(g);
  // 把同一局摆回同一个局面（只剩两格路、玩家还在 (1,1) 朝东），再撞一次同样的墙。
  assert.notEqual(stepIntoFork(g), 'fork', '一局的上限是 1 次');
  assert.equal(g.forkAsks, 1, '计数不因被拒而增加');
});

test('负对照：没有上膛（?forkask=never / 实验盘）⇒ 一次都不问', () => {
  const g = corridor({ free: [[1, 0]] });
  const ph = stepIntoFork(g, 6, false);
  assert.notEqual(ph, 'fork');
  assert.equal(forkScreen(g), null);
});

test('一次闩：同一回合最多问一次，掷下一把骰才重新上膛', () => {
  const g = corridor({ free: [[1, 0]] });
  assert.equal(stepIntoFork(g), 'fork');
  goAtFork(g);
  assert.notEqual(advance(g), 'fork', '同一回合不许再问一次');
  assert.equal(g.phase, 'decide');
  g.forkAsked = true;
  rollDice(g);
  assert.equal(g.forkAsked, false, '新的一掷要重新上膛');
});

test('留在这里：放弃剩余步数、停在原地、买地窗口按脚下四邻开', () => {
  // 站在 (4,1) 时四邻里 (4,0) 无主 ⇒ 留在这里能买它。
  const g = corridor({ free: [[4, 0]] });
  assert.equal(stepIntoFork(g), 'fork');
  const seat = g.players[0].seat;
  assert.ok(stayAtFork(g));
  assert.equal(g.players[0].seat, seat, '角色没有移动');
  assert.equal(g.momentum, 0);
  assert.equal(g.phase, 'decide');
  assert.deepEqual((g.pendingBuy || []).map((c) => `${c.col},${c.row}`), ['4,0']);
  assert.ok(g.log.includes('你留在 (4,1)，放弃剩余 3 步，朝东不变'));
});

test('往前走：真的转向唯一可走的方向，落点与屏上读数是同一格', () => {
  const g = corridor({ free: [[1, 0]] });
  assert.equal(stepIntoFork(g), 'fork');
  const r = forkReading(g);
  assert.ok(goAtFork(g));
  assert.equal(g.players[0].facing, '西', '必须真的转向（不清朝向会再撞一次墙）');
  assert.equal(advance(g), 'decide');
  assert.equal(g.players[0].seat, idx(r.turn.col, r.turn.row),
    '实际落点必须与屏上那个读数同一格');
  assert.deepEqual((g.pendingBuy || []).map((c) => `${c.col},${c.row}`), ['1,0'],
    '往前走之后能买的正是那一块');
});

test('两臂真的走出不同结果：同局面克隆，各自打完', () => {
  const g = corridor({ free: [[1, 0], [4, 0]] });
  assert.equal(stepIntoFork(g), 'fork');
  const stay = cloneGame(g);
  const turn = cloneGame(g);
  assert.ok(stayAtFork(stay));
  assert.ok(goAtFork(turn));
  advance(turn);
  // 即时后果不同：留下的在 (4,1) 只能买 (4,0)；往前走的在 (1,1) 只能买 (1,0)。
  assert.equal(stay.players[0].seat, idx(4, 1));
  assert.equal(turn.players[0].seat, idx(1, 1));
  assert.deepEqual((stay.pendingBuy || []).map((c) => `${c.col},${c.row}`), ['4,0']);
  assert.deepEqual((turn.pendingBuy || []).map((c) => `${c.col},${c.row}`), ['1,0']);
  // 两支都能真打完（这条断言只要求「不抛、能收束」；终局是否不同由下面那条真盘用例证明）。
  const a = playOut(stay);
  const b = playOut(turn);
  assert.ok(a.day >= 1 && b.day >= 1);
  assert.ok(Number.isFinite(a.assets) && Number.isFinite(b.assets));
});

test('两个「原地不动」的口子不打架：岔口屏与留步互斥，≥2 候选的方向屏与发布版一致', () => {
  // ① 岔口屏上（pendingDir 只有 1 个）`canStopAtFork()` 永远是 false ——
  //    它要求 `pendingDir.length >= 2`，所以屏上不可能同时出现「留步」与「留在这里」。
  const g = corridor({ free: [[1, 0]] });
  assert.equal(stepIntoFork(g), 'fork');
  assert.ok(forkOpen(g));
  assert.equal(canStopAtFork(g), false, '岔口屏不许同时开「留步」');
  // ② 反过来：≥2 候选的方向屏上 `forkOpen()` 永远是 null（这条规则只认 1 个候选），
  //    所以那张屏的行为与发布版逐字相同。用真盘找一张这样的屏验。
  const r = makeGame();
  let guard = 0;
  let sawMulti = false;
  while (r.phase !== 'over' && r.day <= 30 && guard++ < 50000) {
    if (r.phase === 'idle') { rollDice(r); armForkAsk(r); advance(r); continue; }
    if (r.phase === 'moving' && r.pendingDir) {
      if (r.active === 0 && r.pendingDir.length >= 2) {
        sawMulti = true;
        assert.equal(forkScreen(r), null, '≥2 候选的方向屏不属于这条规则');
        assert.equal(forkOpen(r), null);
        assert.equal(r.forkAsked, false, '也不该置上岔口闩');
      }
      chooseDir(r, r.pendingDir[0]);
      advance(r);
      continue;
    }
    if (r.phase === 'decide') {
      const a = r.players[r.active];
      const o = buyableNear(r, a);
      if (o.length && a.cash >= 4000) buy(r, o[0].col, o[0].row); else declineBuy(r);
      endTurn(r);
      continue;
    }
    break;
  }
  assert.ok(sawMulti, '这 30 天里应当出现过至少一张 ≥2 候选的方向屏');
});

test('真盘（默认种子）：普通局里会问，且同局面两支打到终局结果不同', () => {
  const COST = 4000;
  const g = makeGame();
  let first = null;
  let asks = 0;
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 100000) {
    if (g.phase === 'idle') {
      rollDice(g);
      armForkAsk(g);
      if (advance(g) === 'fork') {
        asks += 1;
        if (!first) first = cloneGame(g);
        goAtFork(g);
        advance(g);
      }
      continue;
    }
    if (g.phase === 'moving' && g.pendingDir) {
      chooseDir(g, g.pendingDir[0]);
      advance(g);
      continue;
    }
    if (g.phase === 'decide') {
      const actor = g.players[g.active];
      const opts = buyableNear(g, actor);
      if (opts.length && actor.cash >= COST) buy(g, opts[0].col, opts[0].row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  assert.ok(asks >= 1, '默认种子的普通局里应当至少问一次');
  assert.ok(first, '应当留下第一个岔口的局面');
  const a = cloneGame(first);
  const b = cloneGame(first);
  assert.ok(stayAtFork(a));
  assert.ok(goAtFork(b));
  advance(b);
  const ra = playOut(a);
  const rb = playOut(b);
  assert.notEqual(`${ra.assets}/${ra.bankrupt}`, `${rb.assets}/${rb.bankrupt}`,
    '同一套打法下两支的终局必须不同（否则这条切片没有可玩差别）');
});
