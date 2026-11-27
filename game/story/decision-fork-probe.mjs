// 决策分叉探针（随源）：每条分支都断言动作真的成交，再各跑到终局量杠杆。
//   node .scratch/m1final/fork.mjs
//
// 上一版把「买」分支当作买成了，实际 `buy()` 在 `pendingBuy` 不含该格时**静默返回 false**
// （engine.js:769），于是「买」与「不买」两边是同一局面、差值恒 0。那 25 个零差作废。
// 这一版的纪律：
//   ① 分支动作必须**断言落地**：买 → `buy()` 返回 true **且** 现金减 4000 **且** 该格 owner 变了；
//      方向 → `chooseDir()` 返回 true **且** active 的 facing 变了。
//   ② 不成交的分叉直接记 `invalid` 并从统计里剔除，不参与「杠杆」计算。
//   ③ 只统计**玩家真能做**的分叉：只在 `active===0` 且该屏确实给出选项时记录。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = [1, 2, 3, 7, 13, 42, 99, 256];
const COST = ECON.landPrice + ECON.buildCost;
const D = 60;

function clone(g) {
  const c = makeGame();
  c.cells = g.cells.map((x) => ({ ...x }));
  c.players = g.players.map((x) => ({ ...x }));
  c.rng = { ...g.rng };
  for (const k of ['day', 'turn', 'active', 'phase', 'momentum', 'lastRoll', 'pushCount', 'pushBlocked']) {
    c[k] = g[k] === undefined ? undefined : JSON.parse(JSON.stringify(g[k]));
  }
  c.pendingDir = g.pendingDir ? g.pendingDir.slice() : null;
  c.pendingBuy = g.pendingBuy ? g.pendingBuy.map((x) => c.cells.find((y) => y.col === x.col && y.row === x.row)) : null;
  c.log = g.log.slice();
  c.logIds = (g.logIds || []).slice();
  c.logSeq = g.logSeq || 0;
  c.rentTrace = g.rentTrace ? JSON.parse(JSON.stringify(g.rentTrace)) : Object.create(null);
  return c;
}

function finish(g) {
  let guard = 0;
  while (g.phase !== 'over' && g.day <= D && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      const p = g.players[g.active];
      chooseDir(g, [p.facing, ...g.pendingDir].find((d) => g.pendingDir.includes(d)) || g.pendingDir[0]);
      advance(g); continue;
    }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      if (p.type === 'buy' && g.players[g.active].cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  return { assets: assetsOf(g, g.players[0]), day: g.day };
}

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
        const branches = [];
        let allLanded = true;
        for (const d of g.pendingDir) {
          const c = clone(g);
          const facingBefore = c.players[0].facing;
          const landed = chooseDir(c, d) === true && c.players[0].facing === d && c.players[0].facing !== facingBefore;
          if (!landed) { allLanded = false; break; }
          advance(c);
          branches.push({ choice: d, ...finish(c) });
        }
        if (allLanded && branches.length) {
          branches.sort((a, b) => b.assets - a.assets);
          forks.push({ kind: 'dir', day: g.day, stop: `${g.cells[p.seat].col},${g.cells[p.seat].row}`,
            options: g.pendingDir.slice(), valid: true,
            spread: branches[0].assets - branches[branches.length - 1].assets,
            best: branches[0].choice, worst: branches[branches.length - 1].choice,
            assetsByChoice: branches.map((r) => `${r.choice}:${r.assets}`) });
        }
      }
      chooseDir(g, [p.facing, ...g.pendingDir].find((d) => g.pendingDir.includes(d)) || g.pendingDir[0]);
      advance(g); continue;
    }
    if (g.phase === 'decide') {
      const me = g.players[0];
      const opts = g.active === 0 ? buyableNear(g, { ...me, seat: me.seat }) : [];
      if (g.active === 0 && opts.length && me.cash >= COST) {
        const cell = opts[0];
        // 买：必须落地（返回 true + 现金减一价 + 归属变了）
        const yes = clone(g);
        const before = yes.players[0].cash;
        const target = yes.cells.find((c) => c.col === cell.col && c.row === cell.row);
        const okBuy = buy(yes, cell.col, cell.row) === true
          && yes.players[0].cash === before - COST && target.owner === yes.players[0].id;
        // 不买：必须也走同一个收尾（否则两边起点不同）
        const no = clone(g);
        const okNo = declineBuy(no) === true && no.players[0].cash === before;
        if (okBuy && okNo) {
          endTurn(yes); const yesEnd = finish(yes);
          endTurn(no); const noEnd = finish(no);
          forks.push({ kind: 'buy', day: g.day, stop: `${g.cells[me.seat].col},${g.cells[me.seat].row}`,
            options: ['买', '不买'], valid: true, cash: before,
            spread: Math.abs(yesEnd.assets - noEnd.assets),
            best: yesEnd.assets >= noEnd.assets ? '买' : '不买',
            assetsByChoice: [`买:${yesEnd.assets}`, `不买:${noEnd.assets}`] });
        } else {
          forks.push({ kind: 'buy', day: g.day, valid: false,
            why: `okBuy=${okBuy} okNo=${okNo}` });
        }
      }
      const p = botPlan(g);
      if (p.type === 'buy' && me.cash >= COST) buy(g, p.cell.col, p.cell.row); else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  return { seed, forks, end: { assets: assetsOf(g, g.players[0]), day: g.day } };
}

const all = SEEDS.map(analyse);
let invalid = 0;
for (const a of all) {
  const valid = a.forks.filter((f) => f.valid);
  invalid += a.forks.length - valid.length;
  console.log(`\n=== seed ${a.seed}：${valid.length} 个**已成交**的分叉点（无效 ${a.forks.length - valid.length}），终局资产 ${a.end.assets}`);
  for (const f of valid.slice().sort((x, y) => y.spread - x.spread).slice(0, 5)) {
    console.log(`  第 ${String(f.day).padStart(2)} 天 ${f.kind} @(${f.stop}) 选项 ${JSON.stringify(f.options)} `
      + `杠杆 ${f.spread} 最好=${f.best} ${f.assetsByChoice.join(' ')}`);
  }
}
const spreads = all.flatMap((a) => a.forks.filter((f) => f.valid).map((f) => f.spread)).sort((x, y) => x - y);
const kinds = all.flatMap((a) => a.forks.filter((f) => f.valid).map((f) => f.kind));
console.log(`\n已成交分叉 ${spreads.length} 个（无效 ${invalid} 个已剔除）`);
console.log(`杠杆：中位 ${spreads.length ? spreads[Math.floor(spreads.length / 2)] : 'n/a'}，`
  + `最大 ${spreads[spreads.length - 1] ?? 'n/a'}，为 0 的 ${spreads.filter((x) => x === 0).length} 个`);
console.log(`类型分布：dir ${kinds.filter((k) => k === 'dir').length} · buy ${kinds.filter((k) => k === 'buy').length}`);
