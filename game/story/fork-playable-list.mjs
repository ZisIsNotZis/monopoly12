// 「便宜那侧赢」到底赢的是哪个量？seed 12 看起来是反例（租金低的一支现金反而少 2,445）。
//
//   node .rel17/signs.mjs
//
// 必须在把「租金低者胜」交给主人之前查清楚：赢的是 liquid（现金+存款）还是 assets（计分资产）。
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
  const usable = rows.filter((r) => r.rentA !== r.rentB && r.ownA >= 10 && r.ownB >= 10);
  const liq = { more: 0, less: 0, same: 0 };
  const ast = { more: 0, less: 0, same: 0 };
  const counter = [];
  for (const r of usable) {
    const cheapFirst = r.rentA < r.rentB;
    const cheapLiquid = cheapFirst ? r.liquidA : r.liquidB;
    const otherLiquid = cheapFirst ? r.liquidB : r.liquidA;
    const cheapAssets = cheapFirst ? r.assetsA : r.assetsB;
    const otherAssets = cheapFirst ? r.assetsB : r.assetsA;
    if (cheapLiquid > otherLiquid) liq.more += 1;
    else if (cheapLiquid < otherLiquid) liq.less += 1;
    else liq.same += 1;
    if (cheapAssets > otherAssets) ast.more += 1;
    else if (cheapAssets < otherAssets) ast.less += 1;
    else ast.same += 1;
    if (cheapLiquid < otherLiquid) {
      counter.push({ seed: r.seed, day: r.day, rentA: r.rentA, rentB: r.rentB,
        liquidA: r.liquidA, liquidB: r.liquidB });
    }
  }
  const RESULT = { usableForks: usable.length,
    cheapSideLiquid: liq, cheapSideAssets: ast, liquidCounterexamples: counter };
  if (process.env.M12_EXPECT) {
    const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
    const bad = [];
    if (RESULT.usableForks !== want.usableForks) {
      bad.push(`usableForks: ${RESULT.usableForks} vs ${want.usableForks}`);
    }
    for (const k of ['more', 'less', 'same']) {
      if (RESULT.cheapSideLiquid[k] !== want.cheapSideLiquid[k]) {
        bad.push(`cheapSideLiquid.${k}: ${RESULT.cheapSideLiquid[k]} vs ${want.cheapSideLiquid[k]}`);
      }
      if (RESULT.cheapSideAssets[k] !== want.cheapSideAssets[k]) {
        bad.push(`cheapSideAssets.${k}: ${RESULT.cheapSideAssets[k]} vs ${want.cheapSideAssets[k]}`);
      }
    }
    if (bad.length) {
      console.error('FORK-PLAYABLE DRIFT（与已提交证据不一致）:');
      for (const b of bad) console.error('  · ' + b);
      process.exit(1);
    }
    console.log(`FORK-PLAYABLE: 与已提交证据一致（${RESULT.usableForks} 个可玩岔口里，`
      + `便宜那侧现金更多 ${RESULT.cheapSideLiquid.more} 次、更少 ${RESULT.cheapSideLiquid.less} 次）`);
  } else {
    console.log(JSON.stringify(RESULT, null, 2));
  }
  process.exit(0);
}

const SEED = Number(process.env.M12_SEED);
globalThis.location = { search: `?seed=${SEED}` };
const { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  landingRent, previewDir, assetsOf } = await import(`${ROOT}/game/src/engine.js`);
const { ECON } = await import(`${ROOT}/game/src/tuning.js`);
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
function windowOf(g0) {
  const g = g0;
  let own = 0, guard = 0;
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
  const p = g.players[0];
  return { liquid: p.cash + p.deposit, own, assets: assetsOf(g, p) };
}

const g = makeGame();
let guard = 0, out = null;
while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
  if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
  if (g.phase === 'moving' && g.pendingDir) {
    if (g.active === 0 && g.pendingDir.length >= 2) {
      const rents = g.pendingDir.map((d) => {
        const pv = previewDir(g, d);
        return landingRent(g, pv.seat);
      });
      const arms = g.pendingDir.map((d) => {
        const c = clone(g);
        chooseDir(c, d); advance(c);
        return windowOf(c);
      });
      out = { seed: SEED, day: g.day, rentA: rents[0], rentB: rents[1],
        liquidA: arms[0].liquid, liquidB: arms[1].liquid,
        assetsA: arms[0].assets, assetsB: arms[1].assets,
        ownA: arms[0].own, ownB: arms[1].own };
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
if (!out) { console.error(`seed ${SEED}: no screen`); process.exit(1); }
console.log(JSON.stringify(out));
