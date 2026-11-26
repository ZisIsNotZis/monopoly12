// 持有维持费（G05f/G05g）的单测。`upkeepPerLand` 默认值在 #794 由 0 改为 40，
// 所以下面每条都自己显式开关，不依赖默认值。
// 跑：node --test game/test/upkeep.test.mjs
//
// 来历：这五条在落地前是草稿，当时用「未打补丁时 2 过 3 红」证明它们真的看着那个字段
// （字段 undefined、应扣 10 实扣 0、没有维持费日志）。落地后转绿。
import assert from 'node:assert/strict';
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan, assetsOf } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('FAIL  ' + name); console.log('      ' + e.message); process.exitCode = 1; }
}

const SEEDS = [1, 5, 9, 13, 17];
// 默认值必须在**任何测试改它之前**读出来：下面的用例会来回改 ECON.upkeepPerLand。
const DEFAULT_UP = ECON.upkeepPerLand;
function replay(seed, cap = 400) {
  const g = makeGame(); g.rng = makeRng(seed);
  const trace = [];
  let guard = 0;
  while (g.phase !== 'over' && g.turn < cap && guard++ < 300000) {
    if (g.phase !== 'idle') { advance(g); continue; }
    rollDice(g);
    if (g.players[g.active].bankrupt) { endTurn(g); continue; }
    let ph = advance(g);
    while (ph === 'dir') { chooseDir(g, botPlan(g).dir); ph = advance(g); }
    if (g.phase === 'decide') { const p = botPlan(g); if (p.type === 'buy') buy(g, p.cell.col, p.cell.row); declineBuy(g); }
    endTurn(g);
    if (g.log.length > 400) g.log = g.log.slice(-60);
    trace.push([g.turn, g.day, g.active, g.phase, g.momentum, g.rng.state,
      ...g.players.map((p) => [p.cash, p.deposit, p.seat, p.facing, !!p.bankrupt]),
      ...g.cells.map((c) => [c.owner, !!c.built])]);
  }
  return { trace, log: g.log.join('\n'), assets: assetsOf(g, g.players[0]), day: g.day };
}

console.log('持有维持费（G05g；#794 起默认 40）');

t('字段存在且默认 40（#794：默认 0 时 E=0.062 落在 balance.md §3.2 之外）', () => {
  assert.equal(typeof ECON.upkeepPerLand, 'number', 'tuning.js 应有 upkeepPerLand');
  assert.equal(ECON.upkeepPerLand, 40, '默认必须是 40，否则 E/Δ 出规格');
});

t('开关关：同种子重放两次逐字段相同（含 rng.state 与日志）', () => {
  for (const s of SEEDS) {
    const a = replay(s), b = replay(s);
    assert.deepEqual(a.trace, b.trace, `seed=${s} 轨迹不同`);
    assert.equal(a.log, b.log, `seed=${s} 日志不同`);
  }
});

// 精确记账：不用整局，直接造一个**受控局面**——玩家白拿 n 块地，只掷一次骰。
// 这样能算出「现金变化 = 回合收入 − n×单价」的精确值，而不是只看“好像变了”。
t('开关开：一次回合开始恰好扣 持有地数 × 单价', () => {
  for (const n of [0, 1, 3]) {
    for (const up of [10, 25]) {
      ECON.upkeepPerLand = up;
      const g = makeGame();
      g.rng = makeRng(1);
      g.rng.state = 11; // 固定骰面（与 engine.test 同法）
      const me = g.players[0];
      g.active = 0;
      // 白拿 n 块地（直接改 cells，不走 buy，避免地价影响现金）
      const grounds = g.cells.filter((c) => c.kind === 'ground').slice(0, n);
      for (const c of grounds) c.owner = me.id;
      assert.equal(grounds.length, n, `盘上地块不够 ${n} 块`);
      const before = me.cash;
      rollDice(g);
      const spent = before + ECON.turnIncome - me.cash;
      assert.equal(spent, n * up, `n=${n} up=${up}：应扣 ${n * up}，实扣 ${spent}`);
    }
  }
  ECON.upkeepPerLand = 0;
});

t('开关关：同样局面一分不扣（且回合同样发收入）', () => {
  ECON.upkeepPerLand = 0;
  const g = makeGame();
  g.rng = makeRng(1); g.rng.state = 11; g.active = 0;
  const me = g.players[0];
  for (const c of g.cells.filter((c) => c.kind === 'ground').slice(0, 3)) c.owner = me.id;
  const before = me.cash;
  rollDice(g);
  assert.equal(me.cash - before, ECON.turnIncome, '关时只应有回合收入这一笔');
});

t('开关开时日志里出现「付维持费」，关时不出现', () => {
  ECON.upkeepPerLand = 10;
  const on = replay(1).log;
  ECON.upkeepPerLand = 0;
  const off = replay(1).log;
  assert.ok(off.includes('回合开始'));
  assert.ok(!off.includes('维持费'), '关时不允许出现维持费日志（会破逐字节不变）');
  assert.ok(on.includes('维持费') || on.includes('破产'), '开时应至少出现一次维持费或因此破产');
});

// ── #801：「掷骰时因维持费破产」这一支在默认参数下**算术上不可达** ──────────────
// 为什么值得钉：main.js 的掷骰处理器是 `rollDice(g); advance(g); render();`，里面不判破产。
// 若破产发生在 rollDice 里，玩家会在已出局的状态下被再要一次决策（`.scratch/801/synthetic-rollbk2.mjs`
// 人造局面 40/40 都是这样，hint 还说「这一回合走到了头，四邻没有可买的地」——说的是假话）。
// 它之所以现在不是可交付缺陷，靠的是**算术**而不是代码防线：
//   ① 付不出维持费 ⇔ have + 收入 < 40n ⇔ have < 40n − 200 ⇒ 只有 n ≥ 6 才可能（n=5 门槛 0）。
//   ② 买地只花现金（engine.js buy() 只看 p.cash），现金只来自 12000 + 200(d−1)；
//      租金一律进存款，而**存款没有任何回流现金的路**（engine.js 全文件 cash += 只有回合收入一处）。
//   ③ 6 块要 24000 ⇒ d ≥ 61，而引擎在 g.day > 60 就收束。
// 所以这条测试守的是「参数别动到让 ②③ 失效」：只要有人把 landPrice/startCash/turnIncome/天数上限
// 改到「6 块能在 60 天内买齐」，它就会红 —— 那时掷骰不判破产才变成真缺陷。
t('可达性：默认参数下玩家永远持不到 6 块地 ⇒ 掷骰时不判破产这一支不可达（#801）', () => {
  const COST = ECON.landPrice + ECON.buildCost;
  // ① 维持费要付不出，n 必须 ≥6（n=5 时门槛 = 5×up − 收入 ≤ 0）
  // have + 收入 < up·n  ⇔  have < up·n − 收入。n = floor(收入/up) 时右端 ≤ 0（have≥0 不可能），
  // 所以最小可能破产的持地数 = floor(收入/up) + 1。
  const minN = Math.floor(ECON.turnIncome / DEFAULT_UP) + 1;
  assert.ok(DEFAULT_UP * (minN - 1) <= ECON.turnIncome,
    `n=${minN - 1} 时维持费已能超过回合收入，前提失效`);
  assert.equal(minN, 6, `按 upkeep=${DEFAULT_UP} 收入=${ECON.turnIncome} 算出的门槛 n=${minN}，与 6 不符`);
  // ② 现金上界：买 n 块必须发生在第 ⌈(COST·n − 起步现金)/收入⌉+1 天之后
  const needDay = Math.ceil((COST * minN - ECON.startCash) / ECON.turnIncome) + 1;  // = 61
  assert.ok(needDay > 60,
    `${minN} 块地最早已能在第 ${needDay} 天买齐（≤60）⇒ 支路变可达，掷骰处理器必须补判破产`);
  // ③ 实测护栏：三种策略下逐回合核 4000n ≤ 12000 + 200(d−1)，不得有反例
  for (const policy of ['buyall', 'saver', 'hoard']) {
    for (const seed of SEEDS) {
      const g = makeGame(); g.rng = makeRng(seed);
      let guard = 0;
      while (g.phase !== 'over' && guard++ < 200000) {
        if (g.phase !== 'idle') { advance(g); continue; }
        if (g.active === 0 && !g.players[0].bankrupt) {
          const n = g.cells.filter((c) => c.owner === 'you').length;
          assert.ok(COST * n <= ECON.startCash + ECON.turnIncome * (g.day - 1),
            `${policy} seed=${seed}：第 ${g.day} 天持 ${n} 块，超出「现金只有回合收入」的上界`);
        }
        rollDice(g);
        if (g.phase === 'over') break;
        let ph = advance(g);
        while (ph === 'dir') {
          const p = botPlan(g);
          chooseDir(g, g.pendingDir.includes(p.dir) ? p.dir : g.pendingDir[0]);
          ph = advance(g);
        }
        if (g.phase === 'decide') {
          const opts = g.pendingBuy || [];
          const afford = opts.filter(() => g.players[0].cash >= COST);
          if (afford.length) {
            const take = policy === 'buyall' ? afford[0]
              : policy === 'saver' ? (g.players[0].cash - COST >= 2 * COST ? afford[0] : null)
              : (g.cells.filter((c) => c.owner === 'you').length < minN ? afford[0] : null);
            if (take) buy(g, take.col, take.row);
          }
          declineBuy(g);
        }
        if (g.phase !== 'over') endTurn(g);
      }
    }
  }
});

console.log(`\n${pass} 条通过，${fail} 条失败`);
