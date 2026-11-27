// 「省租 × 少走远路」这个取舍，走远真的付代价吗？
//
//   node game/story/dir-distance-probe.mjs
//   M12_OUT=game/story/dir-distance-probe.json node game/story/dir-distance-probe.mjs
//
// 为什么必须先量这一条：T32 量出「换机会口径」造不出取舍，而「离家远近」能造出 8/24。
// 但**能造出差异 ≠ 那差异有意义**。如果走得远本身没有任何代价（步数反正要花掉、
// 盘是环形的、停哪儿都一样收租），那在屏上写「少付租但要走远」就是**假取舍**——
// 让玩家在两个其实等价的选项间犹豫，比什么都不写更糟。
//
// 所以这一支只回答两个问题：
//   ① 走远的那条路，终局资产是不是真的更差（真代价）？
//   ② 在 8 张「真取舍」屏上，两臂的终局差有多大 —— 这个取舍值不值得写进屏？
//
// 口径（与既有探针一致）：BOARD 钉死 DEFAULT_SEED，只换骰序；分叉后两边都按 botPlan()
// 真买地；破产记 0。**第一版这类探针踩过的坑**：续局里对手不买地会把后果压平
// （见 T31），这里两边一律按行动者行动。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  dirCandidates, previewDir, landingRent, assetsOf } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

function playOut(g) {
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      const actor = g.players[g.active];
      if (p.type === 'buy' && actor.cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  const me = g.players[0];
  return {
    assets: me.bankrupt ? 0 : assetsOf(g, me),
    bankrupt: !!me.bankrupt,
    day: g.day,
    // 走了多少步：这盘上「走得远」的直接代理量。
    lands: g.cells.filter((c) => c.owner === 'you').length,
  };
}

function walk(seed) {
  const g = makeGame();
  g.rng = makeRng(seed);
  const screens = [];
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      // 距离必须按**行动者**算。第一版这里写死 `players[0]`，而方向屏也会在对手回合出现
      // ⇒ 拿对手的候选去和玩家的位置比距离，那个数没有意义（上级复核实测：8 次结果全在对手回合）。
      const here = g.cells[g.players[g.active].seat];
      const rows = [];
      for (const d of dirCandidates(g)) {
        const pv = previewDir(g, d);
        if (!pv || pv.unknown || pv.seat === null) continue;
        const t = g.cells[pv.seat];
        rows.push({
          d,
          rent: landingRent(g, pv.seat),
          dist: Math.abs(t.col - here.col) + Math.abs(t.row - here.row),
          steps: pv.steps,
          seat: pv.seat,
        });
      }
      if (rows.length >= 2) {
        // 每个候选分叉到终局（两边都按真实规则）
        const arms = [];
        for (const r of rows) {
          const sim = structuredClone(g);
          chooseDir(sim, r.d);
          advance(sim);
          arms.push({ d: r.d, ...playOut(sim) });
        }
        // 只统计**玩家**真的要做的决定；对手回合的方向屏不是玩家能选的东西。
        if (g.active === 0) screens.push({ seed, day: g.day, rows, arms });
      }
      chooseDir(g, botPlan(g).dir); advance(g); continue;
    }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      const actor = g.players[g.active];
      if (p.type === 'buy' && actor.cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  return screens;
}

const all = SEEDS.flatMap(walk);

// 去重：同一局面（天 + 位置 + 各候选读数 + 各臂结局）只算一次
const seen = new Set();
const uniq = [];
for (const s of all) {
  const k = JSON.stringify([s.day,
    s.rows.map((r) => [r.d, r.rent, r.dist, r.steps]),
    s.arms.map((a) => [a.d, a.assets])]);
  if (!seen.has(k)) { seen.add(k); uniq.push(s); }
}

// —— ① 走远有没有代价：把每张屏的候选按距离分「近 / 远」，看终局资产 ——
let nearWins = 0, farWins = 0, ties = 0;
const pairs = [];
for (const s of uniq) {
  const near = s.rows.slice().sort((a, b) => a.dist - b.dist)[0];
  const far = s.rows.slice().sort((a, b) => b.dist - a.dist)[0];
  if (near.dist === far.dist) continue;
  const na = s.arms.find((x) => x.d === near.d)?.assets ?? 0;
  const fa = s.arms.find((x) => x.d === far.d)?.assets ?? 0;
  pairs.push({ day: s.day, nearDist: near.dist, farDist: far.dist, nearAssets: na, farAssets: fa,
    nearRent: near.rent, farRent: far.rent });
  if (na > fa) nearWins += 1;
  else if (fa > na) farWins += 1;
  else ties += 1;
}

// —— ② 那 8 张「真取舍」屏（便宜但更远）上，两臂差多少 ——
const tradeoffs = [];
for (const s of uniq) {
  const lo = s.rows.slice().sort((a, b) => a.rent - b.rent || b.dist - a.dist)[0];
  const hi = s.rows.slice().sort((a, b) => b.rent - a.rent || a.dist - b.dist)[0];
  if (!(lo.rent < hi.rent && lo.dist > hi.dist)) continue;
  const la = s.arms.find((x) => x.d === lo.d)?.assets ?? 0;
  const ha = s.arms.find((x) => x.d === hi.d)?.assets ?? 0;
  tradeoffs.push({ day: s.day,
    cheapButFar: `${lo.d} 租${lo.rent}/离家${lo.dist}=${la}`,
    dearButNear: `${hi.d} 租${hi.rent}/离家${hi.dist}=${ha}`,
    spread: Math.abs(la - ha),
    winner: la === ha ? '平' : (la > ha ? '省租那支' : '近那支') });
}

const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);

console.log(`方向屏 ${all.length} 张 → 去重 ${uniq.length} 个局面`);
console.log('');
console.log('① 走远的那条路，终局资产更好还是更差（只看两候选距离不同的屏）：');
console.log(`   近的那支赢 ${nearWins} · 远的那支赢 ${farWins} · 平 ${ties}  （共 ${pairs.length} 张）`);
console.log('');
console.log('② 8 张「省租但更远」的真取舍屏，两臂差多少：');
for (const t of tradeoffs) {
  console.log(`   第 ${String(t.day).padStart(2)} 天  ${t.cheapButFar}  vs  ${t.dearButNear}  差 ${t.spread} 赢=${t.winner}`);
}
const spreads = tradeoffs.map((t) => t.spread);
console.log(`   差中位 ${med(spreads)}、最大 ${spreads.length ? Math.max(...spreads) : null}`);
const cheapWins = tradeoffs.filter((t) => t.winner === '省租那支').length;
const nearOnes = tradeoffs.filter((t) => t.winner === '近那支').length;
console.log(`   省租那支赢 ${cheapWins} · 近那支赢 ${nearOnes} · 平 ${tradeoffs.length - cheapWins - nearOnes}`);

const out = {
  probe: 'dir-distance-probe',
  what: '走远有没有代价；「省租但更远」这个取舍在终局上值多少',
  seeds: SEEDS,
  screens: all.length,
  distinctScreens: uniq.length,
  note: 'BOARD 钉死 DEFAULT_SEED，只换骰序；分叉后两边都按 botPlan() 真买地；破产记 0。',
  nearVsFar: { nearWins, farWins, ties, pairs: pairs.length },
  tradeoffs: { list: tradeoffs, medianSpread: med(spreads),
    maxSpread: spreads.length ? Math.max(...spreads) : null,
    cheapWins, nearWins: nearOnes },
};
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}
