// 「照着表走」的那三条：从分叉到读数，玩家每一步该点什么，读到的钱是不是表里的数。
//
//   node game/story/playable-recipe.mjs                     # 打印 JSON
//   env M12_EXPECT=game/story/playable-recipe.json node game/story/playable-recipe.mjs   # 与已提交证据对账
//
// 为什么需要它：README 给的是「你自己五分钟能走到」的清单。只写「照常掷骰」不够 ——
// 主人对着页面走过一次，问的是「其余怎么选方向、怎么买地」。这份证据把那三行的每一步钉住：
//   · 分叉之前玩家需要做决定的**方向屏有几张**（实测 0 张：第一张就是这条岔口）；
//   · 分叉之后每个回合点哪颗键（买第一颗买键 / 不买 / 结束回合）、共几次掷骰；
//   · 读数那一刻的现金与存款（表里的数是两者之和，不是现金）；
//   · seed 144 按下结束回合时到底进了什么账（**这一停的租**，不是维持费）。
//
// 窗口语义与 fork-playable-list.mjs 的 windowOf() 完全一致：
//   分叉当天选完方向 → 照常做当天的买地/不买 → 之后自己的每个回合「掷骰 → 买地/不买」，
//   共十次掷骰；**第十次掷完就停手**，不做那一次买地/不买决定，读现金 + 存款。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import fs from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(dirname(HERE));
const SEEDS = [12, 143, 144];
const AS_CHILD = process.env.M12_SEED !== undefined;

if (!AS_CHILD) {
  const rows = [];
  for (const s of SEEDS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) {
      // 一个种子炸掉就整体失败：绝不输出「看起来完整」的一半清单。
      console.error(`seed ${s}: ${(r.stderr || '').slice(-400)}`);
      process.exit(1);
    }
    rows.push(JSON.parse(r.stdout));
  }
  const bad = [];
  for (const r of rows) {
    if (r.preForkDirScreens !== 0) bad.push(`seed ${r.seed}: the fork should be the first direction screen`);
    for (const [dir, a] of Object.entries(r.arms)) {
      if (a.liquid !== a.cash + a.deposit) bad.push(`seed ${r.seed} ${dir}: liquid != cash + deposit`);
      if (a.rolls !== 10) bad.push(`seed ${r.seed} ${dir}: ${a.rolls} rolls, expected 10`);
    }
  }
  // seed 144 南侧那一笔：结束回合结的是**这一停的租**，且 现金 80 + 存款 122 = 202。
  const s144 = rows.find((r) => r.seed === 144);
  const south = s144 && s144.arms['南'];
  if (!south || !south.endTurnRentLine) {
    bad.push('seed 144 南: the end-turn log line is missing');
  } else {
    if (/维持费/.test(south.endTurnRentLine)) bad.push('seed 144 南: the end-turn charge is reported as upkeep');
    const m = south.endTurnRentLine.match(/现金 (\d+) \+ 存款 (\d+) = (\d+) 租金/);
    if (!m) bad.push('seed 144 南: the rent line does not show the cash/deposit split');
    else if (+m[1] + +m[2] !== +m[3]) bad.push('seed 144 南: rent split does not add up');
  }
  if (bad.length) {
    console.error('PLAYABLE-RECIPE FAILED:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  const RESULT = {
    windowNote: 'each arm stops right after its 10th own turn ROLLED, before that turn buy/end-turn '
      + 'decision; the printed number is CASH + DEPOSIT',
    seeds: rows,
  };
  if (process.env.M12_EXPECT) {
    const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
    if (JSON.stringify(want) !== JSON.stringify(RESULT)) {
      console.error('PLAYABLE-RECIPE DRIFT（与已提交证据不一致）');
      process.exit(1);
    }
    console.log('PLAYABLE-RECIPE: 与已提交证据一致（'
      + rows.length + ' 个种子，分叉前方向屏 0 张，十次掷骰后读数）');
  } else {
    console.log(JSON.stringify(RESULT, null, 2));
  }
  process.exit(0);
}

const SEED = Number(process.env.M12_SEED);
globalThis.location = { search: `?seed=${SEED}` };
const { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  landingRent, previewDir } = await import(`${ROOT}/game/src/engine.js`);
const { ECON } = await import(`${ROOT}/game/src/tuning.js`);
const PRICE = ECON.landPrice + ECON.buildCost;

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

// 买地屏这一刻该点哪颗键。只用屏幕上的判据：第一颗买键能不能按得动（现金 ≥ 4,000）。
function screenAction(g) {
  const offers = (g.pendingBuy || []).map((c) => [c.col, c.row]);
  const cash = g.players[0].cash;
  const i = offers.findIndex(() => cash >= PRICE);
  if (offers.length && i >= 0) return { what: `买 (${offers[0]})`, buy: offers[0], marker: 1, offers };
  if (offers.length) return { what: '不买（这一屏的买键都标着现金不够）', offers, cash };
  return { what: '结束回合', offers, cash };
}

function armOf(g0, dir) {
  const g = clone(g0);
  chooseDir(g, dir);
  advance(g);
  const steps = [];
  let rolls = 0, guard = 0;
  let endTurnRentLine = null;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 4000) {
    if (g.phase === 'over') break;
    // 第十次掷完就停手：不做那一次的买地/不买决定（与 windowOf 同一时点）。
    if (rolls === 10) break;
    if (g.phase === 'decide' && g.active === 0) {
      const a = screenAction(g);
      steps.push({ day: g.day, afterRoll: rolls, what: a.what });
      if (a.buy) buy(g, a.buy[0], a.buy[1]);
      else declineBuy(g);
      endTurn(g); // 买下与不买都会结束回合（main.js 的 finishPlayerTurn）
      continue;
    }
    if (g.phase === 'idle' && g.active === 0) {
      rolls += 1;
      steps.push({ day: g.day, afterRoll: rolls, what: '掷骰' });
      rollDice(g); advance(g);
      continue;
    }
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      if (p.type === 'buy' && g.players[g.active].cash >= PRICE) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  const p = g.players[0];
  const read = { cash: p.cash, deposit: p.deposit, liquid: p.cash + p.deposit, readDay: g.day, phase: g.phase };
  // 若玩家这时再按一次「结束回合」，会进什么账。这不是表里的数，是为了说清 144 那 202 是什么。
  if (g.phase === 'decide' || g.phase === 'idle') {
    const before = g.log.length;
    endTurn(g);
    const q = g.players[0];
    read.afterEndTurn = { cash: q.cash, deposit: q.deposit, liquid: q.cash + q.deposit,
      log: g.log.slice(before) };
    endTurnRentLine = read.afterEndTurn.log.find((l) => /租金/.test(l)) || null;
  }
  return { ...read, rolls, steps, endTurnRentLine };
}

const g = makeGame();
let guard = 0, out = null, preForkDirScreens = 0;
while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
  if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
  if (g.phase === 'moving' && g.pendingDir) {
    if (g.active === 0 && g.pendingDir.length >= 2) {
      out = { seed: SEED, forkDay: g.day, preForkDirScreens,
        here: [g.cells[0].col, g.cells[0].row],
        cands: g.pendingDir.map((d) => {
          const pv = previewDir(g, d);
          const land = pv.seat !== null ? g.cells[pv.seat] : null;
          return { d, land: land ? [land.col, land.row] : null, rent: landingRent(g, pv.seat) };
        }), arms: {} };
      for (const d of g.pendingDir) out.arms[d] = armOf(g, d);
      break;
    }
    if (g.active === 0) preForkDirScreens += 1;
    chooseDir(g, botPlan(g).dir); advance(g); continue;
  }
  if (g.phase === 'decide') {
    const p = botPlan(g);
    if (p.type === 'buy' && g.players[g.active].cash >= PRICE) buy(g, p.cell.col, p.cell.row);
    else declineBuy(g);
    endTurn(g); continue;
  }
  break;
}
if (!out) { console.error(`seed ${SEED}: no fork screen`); process.exit(1); }
console.log(JSON.stringify(out));
