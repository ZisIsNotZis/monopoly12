// 普通开局普查：一个「随手开一局」的玩家，在**第一张方向屏**上会不会遇到真正的取舍？
//
//   TMPDIR=$(mktemp -d) node game/story/first-fork-census.mjs
//
// 为什么单独一支：`short-fork-probe.mjs` 扫的是**所有**岔口（一局可能有多个，而且货比货地
// 取最宽的），回答的是「这种局面存不存在」。主人这一轮问的是另一个问题：
// 「更多**普通开局**里，能不能当场看见有代价的选路」——那是**每局第一屏**的分布，不是总和。
//
// 口径：
//   · 每种子一个子进程重取模块图（BOARD 与骰序都由 ?seed= 决定）；
//   · 只看**第一张**「自己回合、两个候选」的方向屏；
//   · 「屏上分得开」= 两个候选在本屏印的数（付租 / 可买块数 / 最高估收）上至少有一项不同；
//   · 「两头兑现」= 两臂在 10 个自己回合内都真收到租（日志里真进账，不是预测）；
//   · 「真取舍」= 两臂各有赢的一项（租金 / 地数 / 手上现金），谁都不支配谁。
// 三条各自报数，再报「屏上分得开 且 真取舍」这一档 —— 那才是玩家**当场看得见**的取舍。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AS_CHILD = process.env.M12_SEED !== undefined;
const SEEDS = process.env.M12_SEEDS
  ? process.env.M12_SEEDS.split(',').map(Number).filter(Number.isFinite)
  : Array.from({ length: 200 }, (_, i) => i + 1);
const H = 10;

if (!AS_CHILD) {
  const rows = [];
  for (const s of SEEDS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) { console.error(`seed ${s} failed: ${(r.stderr || '').slice(-400)}`); process.exit(1); }
    rows.push(JSON.parse(r.stdout));
  }
  const have = rows.filter((r) => r.found);
  const separable = have.filter((r) => r.separable);
  const both = separable.filter((r) => r.bothCashedOut);
  const contested = both.filter((r) => r.contested);
  const out = {
    seeds: SEEDS.length,
    gamesWithADirectionScreen: have.length,
    separable,
    separableAndBothCashedOut: both.length,
    separableAndContested: contested.length,
    excludedExactTies: both.filter((r) => r.identical).map((r) => ({ seed: r.seed, day: r.day })),
    // 真正「两臂同窗」的那一档：只有这一档才能拿「十回合后的钱/地」比较。
    contestedEqualWindow: contested.filter((r) => r.equalWindow).length,
    endsEarly: contested.filter((r) => !r.equalWindow).map((r) => ({
      seed: r.seed, day: r.day, ownTurns: r.arms.map((a) => a.ownTurns) })),
    playableEqualWindow: contested.filter((r) => r.equalWindow)
      .map((r) => ({ seed: r.seed, day: r.day, arms: r.arms })),
    byDay: Object.fromEntries([...new Set(have.map((r) => r.day))].sort()
      .map((d) => [d, have.filter((r) => r.day === d).length])),
    // 可以直接去玩的种子（屏上分得开 且 十回合内两头都兑现 且 谁都不支配谁）
    // 注意：`playable` 保留全部 19 个（含提前结束的），`playableEqualWindow` 是能用于
    // 「十回合取舍」论证的那 17 个。两者不要混用。
    playable: contested.map((r) => ({ seed: r.seed, day: r.day, arms: r.arms })),
    perSeed: have.map((r) => ({ seed: r.seed, day: r.day, separable: r.separable,
      bothCashedOut: r.bothCashedOut, contested: r.contested })),
  };
  if (process.env.M12_EXPECT) {
    const fs = await import('node:fs');
    const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
    const bad = [];
    if (JSON.stringify(out.seeds) !== JSON.stringify(want.seeds)) {
      console.error('FIRST-FORK: 种子清单不同，要复核请用证据里的清单重跑');
      process.exit(2);
    }
    for (const k of ['gamesWithADirectionScreen', 'separableAndBothCashedOut', 'separableAndContested']) {
      if (out[k] !== want[k]) bad.push(`${k}: ${out[k]} vs ${want[k]}`);
    }
    if (out.separable.length !== want.separable.length) {
      bad.push(`separable: ${out.separable.length} vs ${want.separable.length}`);
    }
    if (bad.length) {
      console.error('FIRST-FORK DRIFT（与已提交证据不一致）:');
      for (const b of bad) console.error('  · ' + b);
      process.exit(1);
    }
    console.log(`FIRST-FORK: 与已提交证据逐条一致（${out.seeds} 局 / ${out.separableAndContested} 个当场可见的真取舍）`);
  } else {
    console.log(JSON.stringify(out, null, 1));
  }
  process.exit(0);
}

// ── 子进程 ────────────────────────────────────────────────────────────────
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
  c.rentTrace = g.rentTrace ? JSON.parse(JSON.stringify(g.rentTrace)) : Object.create(null);
  return c;
}
const RENT_IN = /付\s.*?=\s*([\d,]+) 租金（进 你 存款）/;

function windowOf(g0) {
  const g = g0; let own = 0, guard = 0; const from = g.log.length;
  while (g.phase !== 'over' && g.day <= 60 && own < H && guard++ < 20000) {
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
  for (const ln of g.log.slice(from)) { const m = RENT_IN.exec(ln); if (m) rentIn += Number(m[1].replace(/,/g, '')); }
  const p = g.players[0];
  return { rentIn, lands: g.cells.filter((c) => c.owner === p.id).length,
    liquid: p.cash + p.deposit, ownTurns: own, day: g.day, over: g.phase === 'over' };
}

function dom(a, b) {
  return a.rentIn <= b.rentIn && a.lands <= b.lands && a.liquid <= b.liquid
    && (a.rentIn < b.rentIn || a.lands < b.lands || a.liquid < b.liquid);
}

const g = makeGame();
let guard = 0;
let result = { found: false };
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
      let ok = true;
      for (const d of g.pendingDir) {
        const c = clone(g);
        const f0 = c.players[0].facing;
        if (chooseDir(c, d) !== true || c.players[0].facing !== d || c.players[0].facing === f0) { ok = false; break; }
        advance(c);
        arms.push({ dir: d, ...windowOf(c) });
      }
      if (ok) {
        const separable = screen.some((s, i) => i > 0
          && (s.rent !== screen[0].rent || s.count !== screen[0].count || s.hits !== screen[0].hits));
        const bothCashedOut = arms.every((a) => a.rentIn > 0);
        // 「谁都不支配谁」**不等于**「各有赢的一项」：两臂在三个量上完全相等时，两个 dom() 都为假，
        // 旧写法于是把「打平」也算成 contested（主人复验 seed 118 时抓到：两臂 rent/lands/liquid
        // 全相同，却被报成「各赢一项」）。这里显式排除「三项全等」的情形。
        const identical = arms[0].rentIn === arms[1].rentIn
          && arms[0].lands === arms[1].lands
          && arms[0].liquid === arms[1].liquid;
        const contested = bothCashedOut && !identical
          && !dom(arms[0], arms[1]) && !dom(arms[1], arms[0]);
        // 「某一臂第 N 个自己回合就终局」与「两臂走满同一窗口后谁的钱地更好」是**两种不同的结果**。
        // 之前只记了 rentIn/lands/liquid，把 ownTurns 丢掉了，于是无法区分「取舍」与「提前结束」。
        const equalWindow = arms.every((a) => a.ownTurns >= H && !a.over);
        result = { found: true, seed: SEED, day: g.day, screen, separable, bothCashedOut, contested,
          identical, equalWindow,
          // ownTurns/over 必须跟着走：否则「某臂提前结束」这件事在证据里就看不见了
          // （主人核两臂各走了几个回合时发现读不到）。
          arms: arms.map((a) => ({ dir: a.dir, rentIn: a.rentIn, lands: a.lands, liquid: a.liquid,
            ownTurns: a.ownTurns, over: a.over })) };
      }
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
console.log(JSON.stringify(result));
