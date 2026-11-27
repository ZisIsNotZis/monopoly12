// 决策分叉探针（随源）：把每个真决策点分叉、各跑到终局，量「这一刻的杠杆」。
//   node .scratch/m1final/fork.mjs [seed]
//
// 做法：按一条「参照走法」走到终局，途中每遇到一次**真决策**（方向 / 买地）就记下
// 「这一刻 + 这一刻的两个选项」。然后再从这一刻的**存档副本**出发，分别按 A、B 走到底
// （之后一律用参照策略），得到两个终局资产。两者之差 = **这一刻的真实杠杆**。
// 判据：杠杆大的那几刻才是「值得犹豫」的时刻；若全都接近 0，说明这局没有这种时刻。
//
// 注意口径：这里的每个分叉点都是真的「二选一」，而不是「停下」——自动直行与自动转不算。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = [1, 2, 3, 7, 13, 42, 99, 256];
const COST = ECON.landPrice + ECON.buildCost;
const D = 60;

/** 深拷贝一个局（自带 rng 状态），用于分叉。 */
function clone(g) {
  const c = makeGame();
  c.cells = g.cells.map((x) => ({ ...x }));
  c.players = g.players.map((x) => ({ ...x }));
  c.rng = { ...g.rng };
  for (const k of ['day', 'turn', 'active', 'phase', 'momentum', 'pendingDir', 'pendingBuy',
    'lastRoll', 'pushCount', 'pushBlocked']) {
    c[k] = g[k] === undefined ? undefined : JSON.parse(JSON.stringify(g[k]));
  }
  c.log = g.log.slice();
  c.logIds = (g.logIds || []).slice();
  c.logSeq = g.logSeq || 0;
  c.rentTrace = g.rentTrace ? JSON.parse(JSON.stringify(g.rentTrace)) : Object.create(null);
  return c;
}

/** 从当前局面按 policy 打到终局；返回玩家 0 的终局资产。 */
function finish(g, policy) {
  let guard = 0;
  while (g.phase !== 'over' && g.day <= D && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      const p = g.players[g.active];
      let dir;
      if (g.active !== 0) dir = botPlan(g).dir;
      else if (policy.dir) dir = policy.dir(g, p);
      else dir = [p.facing, ...g.pendingDir].find((d) => g.pendingDir.includes(d)) || g.pendingDir[0];
      chooseDir(g, dir); advance(g); continue;
    }
    if (g.phase === 'decide') {
      const me = g.players[g.active];
      const p = botPlan(g);
      let pick = null;
      if (p.type === 'buy') {
        if (g.active !== 0) pick = p.cell;
        else if (policy.buy) pick = policy.buy(g, me) ? p.cell : null;
        else pick = me.cash >= COST ? p.cell : null;
      }
      if (pick) buy(g, pick.col, pick.row); else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  return { assets: assetsOf(g, g.players[0]), day: g.day, over: g.phase === 'over' };
}

const basePolicy = { dir: null, buy: null };   // 参照走法：直行优先 + 现金够就买

function analyse(seed) {
  const g = makeGame();
  g.rng = makeRng(seed);
  const forks = [];
  let guard = 0;
  while (g.phase !== 'over' && g.day <= D && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      const p = g.players[g.active];
      if (g.active === 0 && g.pendingDir.length >= 2) {
        // 方向分叉：每个候选各跑一条
        const results = g.pendingDir.map((d) => {
          const c = clone(g);
          chooseDir(c, d); advance(c);
          return { choice: d, ...finish(c, basePolicy) };
        });
        results.sort((a, b) => b.assets - a.assets);
        forks.push({ kind: 'dir', day: g.day, stop: `${g.cells[p.seat].col},${g.cells[p.seat].row}`,
          options: g.pendingDir.slice(), spread: results[0].assets - results[results.length - 1].assets,
          best: results[0].choice, worst: results[results.length - 1].choice,
          assetsByChoice: results.map((r) => `${r.choice}:${r.assets}`) });
      }
      const dir = [p.facing, ...g.pendingDir].find((d) => g.pendingDir.includes(d)) || g.pendingDir[0];
      chooseDir(g, dir); advance(g); continue;
    }
    if (g.phase === 'decide') {
      const me = g.players[0];
      const opts = g.active === 0 ? buyableNear(g, { ...me, seat: me.seat }) : [];
      if (g.active === 0 && opts.length && me.cash >= COST) {
        // 买地分叉：买 vs 不买
        const yes = clone(g);
        const pCell = opts[0];
        buy(yes, pCell.col, pCell.row); endTurn(yes);
        const yesEnd = finish(yes, basePolicy);
        const no = clone(g);
        declineBuy(no); endTurn(no);
        const noEnd = finish(no, basePolicy);
        forks.push({ kind: 'buy', day: g.day, stop: `${g.cells[me.seat].col},${g.cells[me.seat].row}`,
          options: ['买', '不买'], spread: Math.abs(yesEnd.assets - noEnd.assets),
          best: yesEnd.assets >= noEnd.assets ? '买' : '不买',
          assetsByChoice: [`买:${yesEnd.assets}`, `不买:${noEnd.assets}`], cash: me.cash });
      }
      const p = botPlan(g);
      if (p.type === 'buy' && me.cash >= COST) buy(g, p.cell.col, p.cell.row); else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  const end = { assets: assetsOf(g, g.players[0]), day: g.day };
  return { seed, forks, end };
}

const all = SEEDS.map(analyse);
for (const a of all) {
  const big = a.forks.slice().sort((x, y) => y.spread - x.spread);
  console.log(`\n=== seed ${a.seed}：${a.forks.length} 个真分叉点，终局资产 ${a.end.assets}（第 ${a.end.day} 天）`);
  for (const f of big.slice(0, 6)) {
    console.log(`  第 ${String(f.day).padStart(2)} 天 ${f.kind} @(${f.stop}) 选项 ${JSON.stringify(f.options)} `
      + `杠杆 ${f.spread} 最好=${f.best} 明细 ${f.assetsByChoice.join(' ')}`);
  }
  if (!big.length) console.log('  （这一局没有任何真分叉点）');
}
const spreads = all.flatMap((a) => a.forks.map((f) => f.spread)).sort((x, y) => x - y);
const med = spreads.length ? spreads[Math.floor(spreads.length / 2)] : 0;
console.log(`\n全部 ${spreads.length} 个真分叉点：杠杆中位 ${med}，最大 ${spreads[spreads.length - 1] ?? 0}，`
  + `杠杆为 0 的点 ${spreads.filter((x) => x === 0).length} 个`);
console.log(`分叉点类型：${JSON.stringify(all.flatMap((a) => a.forks.reduce((m, f) => (m[f.kind] = (m[f.kind] || 0) + 1, m), {})))}`);
