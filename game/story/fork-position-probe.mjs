// 低租那一支赢，还是「第二个候选」赢？——把顺序这个混杂因素拆掉。
//
//   node .rel13/rentvsorder.mjs
//
// 上一轮测到：两臂租金不同的 53 个岔口里，赢家是「第二支」44 次，而第二支恰好 40 次是北。
// 两种解释都能解释它：
//   ① 租金效应：付租少的那支确实更容易赢（北在南侧盘上常常付租 0）；
//   ② 顺序效应：我的打法固定选第一支，所以「第二支赢」只是「我不选它」的同义反复。
// 判据：**按租金分组**看赢家，而不是按位置。若「低租支」在位置打乱后仍然赢，
// 那就是租金效应（可读、可用）；若赢家总跟着位置走而与租金无关，那就是顺序效应（不可读）。
//
// 具体做法：对每个岔口同时算 (a) 赢家是不是低租支、(b) 赢家是不是第一支，两组独立计数。
// 若两者都接近 100%，说明「低租」与「第一支」在这批岔口上高度共线，必须再看反例。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import fs from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(dirname(HERE));
const AS_CHILD = process.env.M12_SEED !== undefined;

if (!AS_CHILD) {
  const census = JSON.parse(fs.readFileSync(join(ROOT, 'game/story/first-fork-census.json'), 'utf8'));
  const seeds = [...new Set(census.separable.map((p) => p.seed))].sort((a, b) => a - b);
  const rows = [];
  for (const s of seeds) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) { console.error(`seed ${s}: ${(r.stderr || '').slice(-250)}`); process.exit(1); }
    rows.push(JSON.parse(r.stdout));
  }

  const out = { rentDiffers: 0, rentTies: 0, cases: [] };
  let lowRentWins = 0, lowRentLoses = 0, tieLiquid = 0;
  let firstWins = 0, secondWins = 0;
  // 关键交叉表：低租支在哪个位置 × 谁赢
  const cross = {};
  for (const r of rows) {
    const rents = r.screen.map((s) => s.rent);
    if (rents[0] === rents[1]) { out.rentTies += 1; continue; }
    out.rentDiffers += 1;
    const [a, b] = r.arms;
    if (a.liquid === b.liquid) { tieLiquid += 1; continue; }
    const winIdx = a.liquid > b.liquid ? 0 : 1;
    const lowIdx = rents[0] < rents[1] ? 0 : 1;
    if (winIdx === lowIdx) lowRentWins += 1; else lowRentLoses += 1;
    if (winIdx === 0) firstWins += 1; else secondWins += 1;
    // 交叉表：低租支的位置 → 赢家位置
    const k = `low=${lowIdx} win=${winIdx}`;
    cross[k] = (cross[k] || 0) + 1;
    out.cases.push({ seed: r.seed, day: r.day,
      screen: r.screen.map((s) => ({ dir: s.dir, rent: s.rent })),
      arms: r.arms.map((x) => ({ dir: x.dir, liquid: x.liquid, rent: x.rent })) });
  }
  const RESULT = {
    rentDiffers: out.rentDiffers,
    rentTies: out.rentTies,
    bothArmsSameLiquid: tieLiquid,
    lowRentWins, lowRentLoses,
    lowRentWinPct: Number((100 * lowRentWins / (lowRentWins + lowRentLoses)).toFixed(1)),
    firstWins, secondWins,
    crossLowRentIndexWinnerIndex: cross,
    // 只有在「低租支不是第一支」的那些里，才能把租金效应和顺序效应分开
    decisiveCases: out.cases.filter((c) => {
      const rents = c.screen.map((s) => s.rent);
      return rents[0] !== rents[1];
    }).length,
  };
  if (process.env.M12_EXPECT) {
    const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
    const bad = [];
    for (const k of ['rentDiffers', 'rentTies', 'lowRentWins', 'lowRentLoses',
      'firstWins', 'secondWins']) {
      if (RESULT[k] !== want[k]) bad.push(`${k}: ${RESULT[k]} vs ${want[k]}`);
    }
    if (JSON.stringify(RESULT.crossLowRentIndexWinnerIndex)
        !== JSON.stringify(want.crossLowRentIndexWinnerIndex)) {
      bad.push('crossLowRentIndexWinnerIndex changed');
    }
    if (bad.length) {
      console.error('FORK-POSITION DRIFT（与已提交证据不一致）:');
      for (const b of bad) console.error('  · ' + b);
      process.exit(1);
    }
    console.log(`FORK-POSITION: 与已提交证据一致（租金不同的 ${RESULT.rentDiffers} 个里，`
      + `低租支赢 ${RESULT.lowRentWins}/${RESULT.lowRentWins + RESULT.lowRentLoses}）`);
  } else {
    console.log(JSON.stringify(RESULT, null, 2));
  }
  process.exit(0);
}

const SEED = Number(process.env.M12_SEED);
globalThis.location = { search: `?seed=${SEED}` };
const { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  buyableNear, landingRent, stopForecast, previewDir } = await import(`${ROOT}/game/src/engine.js`);
const { ECON } = await import(`${ROOT}/game/src/tuning.js`);
const { LAND_FIT_SOURCE } = await import(`${ROOT}/game/src/landfit.js`);
const COST = ECON.landPrice + ECON.buildCost;

function clone(g) {
  const c = makeGame();
  c.cells = g.cells.map((x) => ({ ...x }));
  c.players = g.players.map((x) => ({ ...x }));
  c.rng = { ...g.rng };
  for (const k of ['day', 'turn', 'active', 'phase', 'momentum', 'lastRoll']) {
    c[k] = g[k] === undefined ? undefined : JSON.parse(JSON.stringify(g[k]));
  }
  c.pendingDir = g.pendingDir ? g.pendingDir.slice() : null;
  c.pendingBuy = g.pendingBuy ? g.pendingBuy.map((x) => c.cells.find((y) => y.col === x.col && y.row === x.row)) : null;
  c.log = g.log.slice(); c.logIds = (g.logIds || []).slice(); c.logSeq = g.logSeq || 0;
  c.rentTrace = Object.create(null);
  return c;
}
const RENT_IN = /付\s.*?=\s*([\d,]+) 租金（进 你 存款）/;
function windowOf(g0) {
  const g = g0;
  let own = 0, guard = 0;
  const from = g.log.length;
  while (g.phase !== 'over' && g.day <= 60 && own < 10 && guard++ < 20000) {
    if (g.phase === 'idle') { if (g.active === 0) own += 1; rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      if (p.type === 'buy' && g.players[g.active].cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  let rent = 0;
  for (const ln of g.log.slice(from)) { const m = RENT_IN.exec(ln); if (m) rent += Number(m[1].replace(/,/g, '')); }
  const p = g.players[0];
  return { rent, liquid: p.cash + p.deposit };
}

const g = makeGame();
let guard = 0, out = null;
while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
  if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
  if (g.phase === 'moving' && g.pendingDir) {
    if (g.active === 0 && g.pendingDir.length >= 2) {
      const left = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
      const screen = g.pendingDir.map((d) => {
        const pv = previewDir(g, d);
        const opts = buyableNear(g, { ...g.players[0], seat: pv.seat });
        const hits = opts.length
          ? Math.max(...opts.map((c) => Math.round(stopForecast(g, c, { turns: left, reps: 40 }).hits)))
          : null;
        return { dir: d, rent: landingRent(g, pv.seat), count: opts.length, hits };
      });
      const arms = [];
      for (const d of g.pendingDir) {
        const c = clone(g);
        chooseDir(c, d); advance(c);
        arms.push({ dir: d, ...windowOf(c) });
      }
      out = { seed: SEED, day: g.day, screen, arms };
      break;
    }
    chooseDir(g, botPlan(g).dir); advance(g); continue;
  }
  if (g.phase === 'decide') {
    const p = botPlan(g);
    if (p.type === 'buy' && g.players[g.active].cash >= COST) buy(g, p.cell.col, p.cell.row);
    else declineBuy(g);
    endTurn(g); continue;
  }
  break;
}
if (!out) { console.error('no screen'); process.exit(1); }
console.log(JSON.stringify(out));
