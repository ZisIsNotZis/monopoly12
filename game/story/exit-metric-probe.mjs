// 出口口径探针（随源）：与动量结构匹配的分母——按「每次停下」而不是「每回合」。
//   node .scratch/m1final/exitcheck3.mjs
//
// 为什么需要换口径：`balance.md §3.2` 的 E = 真出口 / (n·b·D) 假设一人一回合只停一次；
// 本原型动量按步数算、一回合能停 2–3 次（实测 seed 1：60 回合 115 笔租金行），
// 于是租金总额天然超过 n·b·D，E 恒 > 1。这不是平衡问题，是**分母与结构不匹配**。
//
// 新口径（都只用日志里已有的量，不新增埋点）：
//   S = 一局里「停下」的次数（每个玩家每次 decide 屏算一次）
//   E_stop = 真出口总额 / (S × 单次停下最多可能付的租)   —— 归一化到「每次停下最多付多少」
//   或更直接：E_share = 真出口总额 / (真出口 + 期末两本账合计)  —— 「这一局流出去的钱占总量多少」
// 后者的好处：不依赖 b、不依赖回合数，纯守恒量，且与「钱在桌面上转了几手」直接对应。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan, stopForecast } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;
const D = 60;

function play(seed) {
  const g = makeGame();
  g.rng = makeRng(seed);
  let stops = 0;
  let guard = 0;
  while (g.phase !== 'over' && g.day <= D && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      stops++;                       // 每个玩家每次停下都算
      const p = botPlan(g);
      if (p.type === 'buy' && g.players[g.active].cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  // 真出口：逐块租金行（不数「这一停共付」与「存款 +N」，否则同一笔会数三次）
  let exitSum = 0;
  let exitLines = 0;
  for (const line of g.log) {
    if (!/ 停在 \(/.test(line) || !/四邻 \(/.test(line)) continue;
    const m = line.match(/= (\d+) 租金/);
    if (m) { exitLines++; exitSum += +m[1]; }
  }
  const pot = g.players.reduce((s, p) => s + p.cash + p.deposit, 0);
  const perStopCap = ECON.rent * 4;              // 一次停下最多付 4 块邻地的租（规格 四邻=4）
  return { stops, exitLines, exitSum, pot, days: g.day,
    E_stop: exitSum / Math.max(1, stops * perStopCap),
    E_share: exitSum / Math.max(1, exitSum + pot),
    exitPerStop: exitSum / Math.max(1, stops) };
}

const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const orig = ECON.upkeepPerLand;
console.log('口径：E_stop = 真出口 /(停下次数 × 单次上限 4×rent)；E_share = 真出口 /(真出口 + 期末两本账)\n');
console.log('维持费 | 停下/局 | 真出口/局 | 每次停下付租 | E_stop | E_share');
try {
  for (const up of [40, 80, 120, 200]) {
    ECON.upkeepPerLand = up;
    const runs = SEEDS.map(play);
    console.log(`${String(up).padStart(6)} | ${String(med(runs.map((r) => r.stops))).padStart(7)} `
      + `| ${String(med(runs.map((r) => r.exitSum))).padStart(10)} | ${med(runs.map((r) => r.exitPerStop)).toFixed(0).padStart(11)} `
      + `| ${med(runs.map((r) => r.E_stop)).toFixed(3).padStart(6)} | ${med(runs.map((r) => r.E_share)).toFixed(3).padStart(7)}`);
  }
} finally {
  ECON.upkeepPerLand = orig;
}
