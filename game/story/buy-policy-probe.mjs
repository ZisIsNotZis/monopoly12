// 买地策略对比探针（随源）：照着屏上的警告做会不会更好？
//   node .scratch/m1final/obey.mjs
// 三个策略，同一批种子：
//   always  —— 见地就买（现状 bot）
//   heed    —— 若买完现金 < 一次租金（ECON.rent），就不买
//   reserve —— 要求买完现金 ≥ 两倍租金才买（更保守）
// 判据：如果 heed / reserve 明显优于 always，那说明「信息已经在屏上、只是没人照做」，
// 下一步是把警告做得更醒目；如果反而不差或更差，那说明警告本身没指向真问题。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan, buyableNear, winner } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

function play(seed, policy) {
  const g = makeGame();
  g.rng = makeRng(seed);
  let heeded = 0;
  let bought = 0;
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const me = g.players[0];
      let pick = null;
      const p = botPlan(g);
      const wantCell = p.type === 'buy' ? p.cell : null;
      if (wantCell) {
        const left = me.cash - COST;
        const ok = policy === 'always' ? true
          : policy === 'heed' ? left >= ECON.rent
            : left >= 2 * ECON.rent;
        if (ok) { pick = wantCell; bought++; } else if (g.active === 0 && policy !== 'always') heeded++;
      }
      if (g.active !== 0 && wantCell) pick = wantCell;   // 对手照常买
      if (pick) buy(g, pick.col, pick.row); else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  const w = winner(g);
  const rank = w.ranked.slice().sort((a, b) => b.assets - a.assets).findIndex((r) => r.id === 'you') + 1;
  return { assets: assetsOf(g, g.players[0]), win: w.winners.some((x) => x.id === 'you'), rank,
    lands: g.cells.filter((c) => c.owner === 'you').length, day: g.day,
    bankrupt: !!g.players[0].bankrupt, bought, heeded };
}

const rows = SEEDS.map((s) => {
  const a = play(s, 'always');
  const h = play(s, 'heed');
  const r = play(s, 'reserve');
  return { seed: s, a, h, r };
});
const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const sum = (f) => rows.reduce((s, r) => s + f(r), 0);

console.log('seed |  always 资产/名次/破产 |  heed 资产/名次/破产 · 忍住次数 |  reserve 资产/名次/破产');
for (const r of rows) {
  console.log(`${String(r.seed).padStart(4)} | ${String(r.a.assets).padStart(7)} ${r.a.rank} ${r.a.bankrupt ? '破产' : '  - '} | `
    + `${String(r.h.assets).padStart(7)} ${r.h.rank} ${r.h.bankrupt ? '破产' : '  - '} · ${String(r.h.heeded).padStart(2)} | `
    + `${String(r.r.assets).padStart(7)} ${r.r.rank} ${r.r.bankrupt ? '破产' : '  - '}`);
}
console.log(`\n资产中位：always ${med(rows.map((r) => r.a.assets))} · heed ${med(rows.map((r) => r.h.assets))} · reserve ${med(rows.map((r) => r.r.assets))}`);
console.log(`破产局数：always ${rows.filter((r) => r.a.bankrupt).length} · heed ${rows.filter((r) => r.h.bankrupt).length} · reserve ${rows.filter((r) => r.r.bankrupt).length} （共 ${rows.length}）`);
console.log(`名次中位：always ${med(rows.map((r) => r.a.rank))} · heed ${med(rows.map((r) => r.h.rank))} · reserve ${med(rows.map((r) => r.r.rank))}`);
console.log(`heed 总共忍住 ${sum((r) => r.h.heeded)} 次；reserve 的买入总数 ${sum((r) => r.r.bought)} vs always ${sum((r) => r.a.bought)}`);
