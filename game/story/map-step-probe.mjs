// 环距扫档探针（随源）：走 buildBoard() 的真实布局，量「方向决策 vs 买地选项」这条前沿。
//   node .scratch/m1final/stepsweep3.mjs
// 上一版我猜错了返回形状；这一版按真实形状走：layout 是字符串数组（'.'=路 '#'=地）。
// makeGame() 用的是冻结的 BOARD 常量，所以这里用 buildBoard 的 layout 直接**重建 cells**
// （kind 由 layout 决定），座位取 start / startBot —— 这与产品在 tuning.js 里做的事同形，
// 且保留了 buildBoard 已经做过的连通性与「删不掉唯一通路」两处校验。
import * as boardMod from '../src/board.js';
import { MAP_FIT } from '../src/mapfit.js';
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const MAP = 'old-flat';
const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

function boardAt(step, seed) {
  const saved = { ...MAP_FIT[MAP] };
  MAP_FIT[MAP].step = step;
  try { return boardMod.buildBoard(MAP, seed); } finally { Object.assign(MAP_FIT[MAP], saved); }
}

function play(step, seed) {
  const b = boardAt(step, seed);
  const g = makeGame();
  const cols = b.cols;
  // 用 layout 重排格子种类；地面块保留引擎给的内容/归属（road 上不挂 owner）
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const isRoad = b.layout[r][c] === '.';
      g.cells[idx].kind = isRoad ? 'road' : 'ground';
      if (isRoad) { g.cells[idx].owner = null; }
    }
  }
  g.players[0].seat = b.start.row * cols + b.start.col;
  g.players[1].seat = b.startBot.row * cols + b.startBot.col;
  g.players[0].facing = b.start.facing;
  g.players[1].facing = b.startBot.facing;
  g.phase = 'idle';
  g.rng = makeRng(seed);

  let dirs = 0, candSum = 0, stops = 0, offerSum = 0, offerStops = 0;
  const visited = new Set();
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      dirs++; candSum += g.pendingDir.length;
      const p = g.players[g.active];
      const order = [p.facing, ...g.pendingDir];
      chooseDir(g, order.find((d) => g.pendingDir.includes(d)) || g.pendingDir[0]);
      advance(g); continue;
    }
    if (g.phase === 'decide') {
      const me = g.players[0];
      if (g.active === 0) {
        stops++; visited.add(`${g.cells[me.seat].col},${g.cells[me.seat].row}`);
        const opts = buyableNear(g, { ...me, seat: me.seat });
        offerSum += opts.length; if (opts.length) offerStops++;
      }
      const p = botPlan(g);
      if (p.type === 'buy' && g.players[g.active].cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  return { dirs, candSum, stops, offerSum, offerStops, cells: visited.size,
    bankrupt: !!g.players[0].bankrupt, day: g.day, roadCells: b.roadCells };
}

console.log('step | 路格 | 方向/局 | 候选/次 | 停下/局 | 买地选项/停 | 有候选的停 | 走过格 | 破产 | 天数');
for (const step of [1, 2, 3, 4, 5, 6]) {
  const runs = SEEDS.map((s) => play(step, s));
  const avg = (f) => runs.reduce((a, r) => a + f(r), 0) / runs.length;
  const candAvg = runs.reduce((a, r) => a + (r.dirs ? r.candSum / r.dirs : 0), 0) / runs.length;
  const optAvg = runs.reduce((a, r) => a + (r.stops ? r.offerSum / r.stops : 0), 0) / runs.length;
  console.log(`${String(step).padStart(4)} | ${String(runs[0].roadCells).padStart(4)} | ${avg((r) => r.dirs).toFixed(2).padStart(7)} | `
    + `${candAvg.toFixed(2).padStart(7)} | ${avg((r) => r.stops).toFixed(0).padStart(7)} | ${optAvg.toFixed(2).padStart(11)} | `
    + `${avg((r) => r.offerStops).toFixed(1).padStart(10)} | ${avg((r) => r.cells).toFixed(1).padStart(6)} | `
    + `${(100 * runs.filter((r) => r.bankrupt).length / runs.length).toFixed(0).padStart(4)}% | ${avg((r) => r.day).toFixed(0).padStart(4)}`);
}
const b2 = boardAt(2, 1);
console.log(`\n当前 step=2 的布局（${b2.roadCells} 路格）：`);
for (const row of b2.layout) console.log('  ' + row);
