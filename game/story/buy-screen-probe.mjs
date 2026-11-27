// 买地屏到底给了什么信息？（随源探针）逐次打印每次真实决策的候选/价/预估/代价。
//   node .scratch/m1final/buyinfo.mjs
// 逐次打印：候选数、每块的价、玩家现金、这块地能收多少（forecast）、以及代价（维持费/锁定）。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan, buyableNear, stopForecast, assetsOf } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';
import { LAND_FIT_SOURCE } from '../src/landfit.js';

const g = makeGame();
g.rng = makeRng(1);
const COST = ECON.landPrice + ECON.buildCost;
let guard = 0;
let shown = 0;
console.log('day | 停点 | 现金 | 候选 | 每块：价/预估收租次数/回本所需次数 | 买下后每回合代价');
while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
  if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
  if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
  if (g.phase === 'decide') {
    const me = g.players[0];
    if (g.active === 0) {
      const opts = buyableNear(g, { ...me, seat: me.seat });
      if (opts.length) {
        shown++;
        const left = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
        const need = Math.ceil((ECON.upkeepPerLand || 0) * Math.max(0, left - 1) / ECON.rent);
        const cells = opts.map((c) => {
          const fc = stopForecast(g, c, { turns: left, reps: 40 });
          return `(${c.col},${c.row}) ${COST} / 收${Math.round(fc.hits)} / 需${need}`;
        });
        const owned = g.cells.filter((c) => c.owner === me.id).length;
        console.log(`${String(g.day).padStart(3)} | (${g.cells[me.seat].col},${g.cells[me.seat].row}) | ${String(me.cash).padStart(6)} `
          + `| ${opts.length} | ${cells.join('   ')} | 维持费 ${ECON.upkeepPerLand}/块 × ${owned} 块 = ${ECON.upkeepPerLand * owned}，剩 ${left} 天`);
      }
    }
    if (botPlan(g).type === 'buy' && g.players[g.active].cash >= COST) {
      const c = botPlan(g).cell;
      buy(g, c.col, c.row);
    } else declineBuy(g);
    endTurn(g);
    continue;
  }
  break;
}
console.log(`\n一局里出现「有选项的买地屏」${shown} 次`);
console.log(`终局：资产 ${assetsOf(g, g.players[0])} · 地 ${g.cells.filter((c) => c.owner === 'you').length} 块 · 第 ${g.day} 天`);
