// 普通开局的第一张方向屏上，**屏上印的数**能不能指对更好的那一边？
//
//   node game/story/fork-readability.mjs            # 写 game/story/fork-readability.json
//   M12_EXPECT=game/story/fork-readability.json node game/story/fork-readability.mjs
//
// 「有取舍」与「看得懂」是两件事（`?seed=777` 就是反例：两臂屏上印着完全相同的数，十个回合后
// 实收却差 1,128）。`first-fork-census.mjs` 数的是前者；这一支问后者：把两臂都跑完，
// 再用屏上**已经印着**的每一个量去选，选出来的那一支是不是实收租金更多的那一支。
//
// 三把尺（都是屏上现成的字）：
//   · rent  —— 落点要付的租（越低越好）
//   · hits  —— 最高那块地的「预计可收 N 次」（越多越好）
//   · count —— 可买块数（越多越好）
// 口径与 census 一致：窗口 10 个自己回合、两臂同一条后续打法（买得起就买第一块）、
// 只看**第一张**方向屏。相等（分不开）算「指不出来」，不算指对。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AS_CHILD = process.env.M12_SEED !== undefined;
const SEEDS = process.env.M12_SEEDS
  ? process.env.M12_SEEDS.split(',').map(Number).filter(Number.isFinite)
  : null;   // null ⇒ 用 census 里那 20 个

if (!AS_CHILD) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const here = path.dirname(fileURLToPath(import.meta.url));
  const census = JSON.parse(fs.readFileSync(path.join(here, 'first-fork-census.json'), 'utf8'));
  // 用**全部分辨得出**的岔口（census.separable，135 个），不只是 20 个真取舍：
  // 20 个的样本里恰好全是「估收只差 1」，据此得出「估收最准」是抽样假象。
  const seeds = SEEDS || [...new Set(census.separable.map((p) => p.seed))].sort((a, b) => a - b);

  const rows = [];
  for (const s of seeds) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) {
      // 安静地跳过会让整份报告变成「0 个岔口」——那种零看起来像结论，其实是坏管道。
      console.error(`seed ${s} FAILED rc=${r.status}: ${(r.stderr || '').trim().slice(-300)}`);
      process.exit(1);
    }
    rows.push(JSON.parse(r.stdout));
  }

  const verdict = (row, key, higherBetter) => {
    const vals = row.arms.map((a) => ({ dir: a.dir, v: a.screenQ ? a.screenQ[key] : null }));
    if (vals.some((x) => x.v === null || x.v === undefined)) return null;   // 屏上没这个数
    const sorted = [...vals].sort((a, b) => (higherBetter ? b.v - a.v : a.v - b.v));
    if (sorted[0].v === sorted[1].v) return false;                          // 分不开
    const best = row.arms.reduce((x, y) => (y.rentIn > x.rentIn ? y : x));
    return sorted[0].dir === best.dir;
  };

  // 三把尺各自：只在「两边这个数真的不同」时才算分得开；相等算「分不开」，不算指对。
  // 另外**排除两臂租金相同的岔口**：那时根本不存在「更好的一边」，把它算成指对是假绿
  // （这一版之前的统计就是这么虚高的）。
  const judge = (row, key, higherBetter) => {
    const vals = row.arms.map((a) => ({ dir: a.dir, v: a.screenQ ? a.screenQ[key] : null }));
    if (vals.some((x) => x.v === null || x.v === undefined)) return { v: 'unprinted' };
    if (row.arms[0].rentIn === row.arms[1].rentIn) return { v: 'no-better-arm' };
    const sorted = [...vals].sort((a, b) => (higherBetter ? b.v - a.v : a.v - b.v));
    if (sorted[0].v === sorted[1].v) return { v: 'tie' };
    const best = row.arms.reduce((x, y) => (y.rentIn > x.rentIn ? y : x));
    return { v: sorted[0].dir === best.dir ? 'right' : 'wrong', delta: Math.abs(sorted[0].v - sorted[1].v) };
  };

  const per = {};
  const buckets = {};
  for (const row of rows) {
    let anyOk = false;
    for (const [key, higher] of [['rent', false], ['hits', true], ['count', true]]) {
      const r = judge(row, key, higher);
      per[key] = per[key] || { right: 0, wrong: 0, tie: 0, unprinted: 0, 'no-better-arm': 0 };
      per[key][r.v] += 1;
      if (r.v === 'right') anyOk = true;
      if (r.v === 'right' || r.v === 'wrong') {
        const b = r.delta <= 1 ? 'delta<=1' : 'delta>=2';
        buckets[key] = buckets[key] || {};
        buckets[key][b] = buckets[key][b] || { right: 0, wrong: 0 };
        buckets[key][b][r.v] += 1;
      }
    }
    row._anyOk = anyOk;
  }
  const usable = rows.filter((r) => r.arms[0].rentIn !== r.arms[1].rentIn).length;
  const readable = rows.filter((r) => r._anyOk).length;
  const out = {
    seeds: seeds.length,
    forks: rows.length,
    usableForks: usable,
    readable,
    readablePctOfUsable: usable ? Number((100 * readable / usable).toFixed(1)) : null,
    perQuantity: per,
    byDelta: buckets,
    rows: rows.map((r) => ({ seed: r.seed, day: r.day, rents: r.arms.map((a) => a.rentIn),
      any: !!r._anyOk })),
  };

  if (process.env.M12_EXPECT) {
    const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
    const bad = [];
    for (const k of ['forks', 'usableForks', 'readable']) {
      if (out[k] !== want[k]) bad.push(`${k}: ${out[k]} vs ${want[k]}`);
    }
    for (const k of Object.keys(want.perQuantity)) {
      for (const f of ['right', 'wrong', 'tie', 'unprinted', 'no-better-arm']) {
        if ((out.perQuantity[k] || {})[f] !== want.perQuantity[k][f]) {
          bad.push(`perQuantity.${k}.${f}: ${(out.perQuantity[k] || {})[f]} vs ${want.perQuantity[k][f]}`);
        }
      }
    }
    if (bad.length) {
      console.error('FORK-READABILITY DRIFT（与已提交证据不一致）:');
      for (const b of bad) console.error('  · ' + b);
      process.exit(1);
    }
    console.log(`FORK-READABILITY: 与已提交证据一致（${out.forks} 个可分辨岔口 / 可用 ${out.usableForks} / `
      + `任一把尺指对 ${out.readable}）`);
  } else {
    console.log(JSON.stringify(out, null, 1));
  }
  process.exit(0);
}

// ── 子进程：先定种子，再 import ────────────────────────────────────────────
const SEED = Number(process.env.M12_SEED);
globalThis.location = { search: `?seed=${SEED}` };

const { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  buyableNear, landingRent, stopForecast, previewDir } = await import('../src/engine.js');
const { ECON } = await import('../src/tuning.js');
const { LAND_FIT_SOURCE } = await import('../src/landfit.js');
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
  let rentIn = 0;
  for (const ln of g.log.slice(from)) {
    const m = RENT_IN.exec(ln);
    if (m) rentIn += Number(m[1].replace(/,/g, ''));
  }
  return { rentIn, ownTurns: own };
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
        const w = windowOf(c);
        arms.push({ dir: d, ...w, screenQ: screen.find((s) => s.dir === d) || null });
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
if (!out) { console.error(`seed ${SEED}: no two-candidate direction screen`); process.exit(1); }
console.log(JSON.stringify(out));
