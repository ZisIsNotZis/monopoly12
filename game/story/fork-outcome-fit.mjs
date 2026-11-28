// 屏上印的数，预测哪个结果更准？
//
//   node .rel9/outcomes.mjs
//
// 上一支 `fork-readability.mjs` 只问「选中**实收租金**更多的那一支了吗」，结论是三个数都只
// 略好于抛硬币（74.5 / 75.6 / 64.0）。但那可能是我选错了「更好」的定义：玩家在方向屏上
// 真正在意的是**十个回合后手里有什么**，不一定是这十回合收了多少租。
// 所以这里对同一批岔口同时算三个结果量，看数字指对哪一个：
//   · rent   —— 十回合实收租金（上一版的量）
//   · assets —— 十回合后按引擎计分口径的资产（现金 + 存款 + 地 − 抵押债）
//   · liquid —— 十回合后现金 + 存款（能不能继续买地）
// 如果某个结果量下正确率明显更高，那说明**屏不是不informative，是我上一版问错了问题**。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import fs from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const AS_CHILD = process.env.M12_SEED !== undefined;

if (!AS_CHILD) {
  const census = JSON.parse(fs.readFileSync(
    join(ROOT, 'game/story/first-fork-census.json'), 'utf8'));
  const seeds = [...new Set(census.separable.map((p) => p.seed))].sort((a, b) => a - b);

  const rows = [];
  for (const s of seeds) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) {
      console.error(`seed ${s} FAILED rc=${r.status}: ${(r.stderr || '').slice(-300)}`);
      process.exit(1);
    }
    rows.push(JSON.parse(r.stdout));
  }

  // 每个结果量分别问：用屏上的数选，选中的是「这个量更大」的那支吗？
  const outcomes = ['rent', 'assets', 'liquid'];
  const quantities = [['rent', false], ['hits', true], ['count', true]];
  const res = {};
  for (const o of outcomes) res[o] = {};
  for (const o of outcomes) {
    for (const [q] of quantities) res[o][q] = { right: 0, wrong: 0, tie: 0, excluded: 0 };
  }
  let usable = 0;
  for (const row of rows) {
    const vals = row.arms.map((a) => a[`${'o'}`] ?? a);
    // 两臂在某个结果量上完全相等 ⇒ 那个量没有「更好的一边」，剔除
    for (const o of outcomes) {
      const [a, b] = row.arms.map((x) => x[o]);
      const equal = a === b;
      if (!equal) { /* counted below */ }
      const sc = Object.fromEntries(row.screen.map((s) => [s.dir, s]));
      for (const [q, higher] of quantities) {
        const qv = row.arms.map((x) => ({ dir: x.dir, v: sc[x.dir] ? sc[x.dir][q] : null }));
        if (qv.some((x) => x.v === null || x.v === undefined)) continue;
        if (equal) { res[o][q].excluded += 1; continue; }
        const sorted = [...qv].sort((x, y) => (higher ? y.v - x.v : x.v - y.v));
        if (sorted[0].v === sorted[1].v) { res[o][q].tie += 1; continue; }
        const bestArm = row.arms.reduce((x, y) => (y[o] > x[o] ? y : x));
        if (sorted[0].dir === bestArm.dir) res[o][q].right += 1;
        else res[o][q].wrong += 1;
      }
    }
    usable += 1;
  }
  const out = { seeds: seeds.length, forks: rows.length, usable, byOutcome: res };
  for (const o of outcomes) {
    for (const [q] of quantities) {
      const r = res[o][q];
      const d = r.right + r.wrong;
      r.accuracy = d ? Number((100 * r.right / d).toFixed(1)) : null;
    }
  }
  if (process.env.M12_EXPECT) {
    const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
    const bad = [];
    if (out.forks !== want.forks) bad.push(`forks: ${out.forks} vs ${want.forks}`);
    for (const o of Object.keys(want.byOutcome)) {
      for (const q of Object.keys(want.byOutcome[o])) {
        const a = (out.byOutcome[o] || {})[q] || {};
        const b = want.byOutcome[o][q];
        for (const f of ['right', 'wrong', 'tie', 'excluded']) {
          if (a[f] !== b[f]) bad.push(`${o}.${q}.${f}: ${a[f]} vs ${b[f]}`);
        }
      }
    }
    if (bad.length) {
      console.error('FORK-OUTCOME DRIFT（与已提交证据不一致）:');
      for (const x of bad) console.error('  · ' + x);
      process.exit(1);
    }
    console.log(`FORK-OUTCOME: 与已提交证据逐格一致（${out.forks} 个岔口 × 3 个结局量 × 3 个数）`);
  } else {
    console.log(JSON.stringify(out, null, 1));
  }
  process.exit(0);
}

// ── 子进程 ────────────────────────────────────────────────────────────────
const SEED = Number(process.env.M12_SEED);
globalThis.location = { search: `?seed=${SEED}` };
const { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  buyableNear, landingRent, stopForecast, previewDir, assetsOf } = await import(`${ROOT}/game/src/engine.js`);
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
  for (const ln of g.log.slice(from)) {
    const m = RENT_IN.exec(ln);
    if (m) rent += Number(m[1].replace(/,/g, ''));
  }
  const p = g.players[0];
  return { rent, assets: assetsOf(g, p), liquid: p.cash + p.deposit };
}

const g = makeGame();
let guard = 0;
let out = null;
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
if (!out) { console.error(`seed ${SEED}: no two-candidate screen`); process.exit(1); }
console.log(JSON.stringify(out));
