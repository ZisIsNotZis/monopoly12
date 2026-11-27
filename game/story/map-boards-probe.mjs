// 别的盘能不能撑起「有岔口 + 有地可买」？默认盘 7×7 已被证明两头不可兼得。
//   node game/story/map-step-probe.mjs --boards
// 输出每张盘的尺寸/环距/适用性，以及（可用盘）当前档下的方向决策与买地选项。
import * as boardMod from '../src/board.js';
import { MAP_FIT } from '../src/mapfit.js';
import { MAPS } from '../src/maps.js';
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13];
const COST = ECON.landPrice + ECON.buildCost;

function boardAt(mapId, step, seed) {
  const saved = { ...MAP_FIT[mapId] };
  MAP_FIT[mapId].step = step;
  try { return boardMod.buildBoard(mapId, seed); } finally { Object.assign(MAP_FIT[mapId], saved); }
}

function play(mapId, step, seed) {
  const b = boardAt(mapId, step, seed);
  const g = makeGame();
  const cols = b.cols;
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (idx >= g.cells.length) continue;
      const isRoad = b.layout[r][c] === '.';
      g.cells[idx].kind = isRoad ? 'road' : 'ground';
      if (isRoad) g.cells[idx].owner = null;
    }
  }
  g.players[0].seat = b.start.row * cols + b.start.col;
  g.players[1].seat = b.startBot.row * cols + b.startBot.col;
  g.phase = 'idle';
  g.rng = makeRng(seed);
  let dirs = 0, candSum = 0, stops = 0, offerSum = 0, offerStops = 0;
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
        stops++;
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
  return { dirs, candSum, stops, offerSum, offerStops, day: g.day, bankrupt: !!g.players[0].bankrupt };
}

const rows = [];
for (const m of MAPS) {
  const fit = MAP_FIT[m.id] || {};
  const step = fit.usable ? fit.step : (fit.bestStep || 1);
  const b = boardAt(m.id, step, 1);
  let stats = null;
  /* 只有与默认盘同尺寸（7×7）的盘能用 makeGame() 起局：makeGame 用的是冻结的 BOARD 常量，
   * 别的尺寸会让座位下标越界（实测 `neighbor()` 拿到 undefined 直接抛）。
   * 这是探针的边界，不是产品缺陷 —— 产品里换盘走 `?map=`，BOARD 会按那张盘重建。 */
  const sameShape = (m.cols === 7 && m.rows === 7);
  if (fit.usable && sameShape) {
    const runs = SEEDS.map((s) => play(m.id, step, s));
    const avg = (f) => runs.reduce((a, r) => a + f(r), 0) / runs.length;
    stats = {
      dirs: avg((r) => r.dirs),
      cand: runs.reduce((a, r) => a + (r.dirs ? r.candSum / r.dirs : 0), 0) / runs.length,
      offers: runs.reduce((a, r) => a + (r.stops ? r.offerSum / r.stops : 0), 0) / runs.length,
      offerStops: avg((r) => r.offerStops),
      days: avg((r) => r.day),
      bank: 100 * runs.filter((r) => r.bankrupt).length / runs.length,
    };
  }
  rows.push({ id: m.id, size: `${m.cols}x${m.rows}`, maxR: m.maxR, usable: !!fit.usable, step,
    roadCells: b.roadCells, rent: fit.rent, stats });
}

console.log('盘 / 尺寸 / maxR / 可用 / 档 / 路格 / 方向局 / 候选 · 买地选项/停 / 有候选的停 / 破产% / 天数');
rows.sort((a, b) => (b.stats ? b.stats.dirs : -1) - (a.stats ? a.stats.dirs : -1));
for (const r of rows) {
  const s = r.stats;
  console.log(`${r.id.padEnd(16)} ${r.size.padEnd(6)} ${String(r.maxR).padStart(2)} ${r.usable ? ' 可 ' : ' 否 '} `
    + `${String(r.step).padStart(2)} ${String(r.roadCells).padStart(4)} `
    + (s ? `${s.dirs.toFixed(2).padStart(6)} ${s.cand.toFixed(2).padStart(5)} · ${s.offers.toFixed(2).padStart(5)} `
      + `${String(s.offerStops.toFixed(1)).padStart(10)} ${String(s.bank.toFixed(0)).padStart(5)}% ${String(s.days.toFixed(0)).padStart(5)}`
      : '（不可用）'));
}
const good = rows.filter((r) => r.stats && r.stats.dirs >= 8 && r.stats.offers >= 1.45);
console.log(`\n同时满足「方向决策 ≥8 次/局」且「买地选项 ≥1.45/停」的盘：${good.length ? good.map((r) => r.id).join(', ') : '一张都没有'}`);
