// 维持费扫档探针（随源）：调高持有维持费，谨慎会不会不再严格更差？
//   node .scratch/m1final/upkeepsweep.mjs
// 不动产品、不重建产物：只在内存里改 ECON.upkeepPerLand 再跑真引擎。
// 判据（来自 T20）：存在一个维持费，让「reserve / heed」不再劣于「always」，
// 同时破产率与天数还在可玩范围（破产 ≤ 25%、天数 ≥ 50）。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan, winner } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

function play(seed, policy) {
  const g = makeGame();
  g.rng = makeRng(seed);
  let bought = 0; let heeded = 0; let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const me = g.players[0];
      const p = botPlan(g);
      const want = p.type === 'buy' ? p.cell : null;
      let pick = null;
      if (want) {
        const left = me.cash - COST;
        if (g.active !== 0) pick = want;
        else if (policy === 'always') { pick = want; bought++; }
        else {
          const need = policy === 'heed' ? ECON.rent : 2 * ECON.rent;
          if (left >= need) { pick = want; bought++; } else heeded++;
        }
      }
      if (pick) buy(g, pick.col, pick.row); else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  const w = winner(g);
  const rank = w.ranked.slice().sort((a, b) => b.assets - a.assets).findIndex((r) => r.id === 'you') + 1;
  return { assets: assetsOf(g, g.players[0]), rank, day: g.day, bought, heeded,
    bankrupt: !!g.players[0].bankrupt };
}

const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const orig = ECON.upkeepPerLand;
console.log('维持费 | always 资产/破产 | heed 资产/破产·忍住 | reserve 资产/破产 | 谨慎-激进 资产差');
try {
  for (const up of [40, 80, 120, 200, 300, 400]) {
    ECON.upkeepPerLand = up;
    const A = SEEDS.map((s) => play(s, 'always'));
    const H = SEEDS.map((s) => play(s, 'heed'));
    const R = SEEDS.map((s) => play(s, 'reserve'));
    const aMed = med(A.map((r) => r.assets));
    const hMed = med(H.map((r) => r.assets));
    const rMed = med(R.map((r) => r.assets));
    console.log(`${String(up).padStart(6)} | ${String(aMed).padStart(7)} / ${String(A.filter((r) => r.bankrupt).length).padStart(2)} `
      + `| ${String(hMed).padStart(7)} / ${String(H.filter((r) => r.bankrupt).length).padStart(2)}·${String(H.reduce((s, r) => s + r.heeded, 0)).padStart(3)} `
      + `| ${String(rMed).padStart(7)} / ${String(R.filter((r) => r.bankrupt).length).padStart(2)} `
      + `| heed ${hMed - aMed >= 0 ? '+' : ''}${hMed - aMed} · reserve ${rMed - aMed >= 0 ? '+' : ''}${rMed - aMed}`);
  }
} finally {
  ECON.upkeepPerLand = orig;
}
