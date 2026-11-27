// 首局的「玩家真能做的决定」普查：宽样本版。
//
//   node game/story/choice-census-probe.mjs
//   M12_SEEDS=1200 node game/story/choice-census-probe.mjs      # 更宽
//
// 为什么要有这一支：已有探针只跑 12 个骰序 ⇒ 玩家回合的方向屏只有 12 张、其中 10 张两边
// 读数完全一样。样本这么小，任何「有/没有取舍」的结论都不该下。这一支只做一件事：
// **把玩家回合的每一种决定都数出来，并量它们的后果有多大**，样本宽度自己定。
//
// 计数口径（每条都必须能被重复跑）：
//   方向屏 —— `g.active === 0` 且 `g.pendingDir` 有 ≥2 个候选；统计两候选的
//             (落点付租, 可买块数) 是否相同、以及分叉到终局的极差。
//   买地屏 —— `g.active === 0` 且至少一块**真买得起**；候选之间读数是否相同 + 分叉极差。
//   抵押   —— 玩家回合可抵押的块数（这是另一个「非买地」决定，T22/T23 量过，这里只计数）。
//
// 口径纪律（我这一轮栽过两次）：**只用玩家回合**；金额、位置、距离一律按 `g.active` 取。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan,
  dirCandidates, previewDir, landingRent, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = process.env.M12_SEEDS
  ? Array.from({ length: Number(process.env.M12_SEEDS) }, (_, i) => i + 1)
  : [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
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
  return me.bankrupt ? 0 : assetsOf(g, me);
}

const stats = {
  seeds: SEEDS.length,
  games: 0,
  dirScreens: 0, dirWithDistinctReadings: 0, dirWithConsequence: 0,
  dirSpread: [], dirIdenticalSpread: [],
  buyScreens: 0, buyWithTwoPlus: 0, buyWithConsequence: 0, buySpread: [],
  mortgageOpportunities: 0,
  otherDecisionKinds: {},
};

for (const seed of SEEDS) {
  const g = makeGame();
  g.rng = makeRng(seed);
  stats.games += 1;
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }

    if (g.phase === 'moving' && g.pendingDir) {
      if (g.active === 0) {
        const rows = [];
        for (const d of dirCandidates(g)) {
          const pv = previewDir(g, d);
          if (!pv || pv.unknown || pv.seat === null) continue;
          rows.push({ d, rent: landingRent(g, pv.seat),
            lots: buyableNear(g, { ...g.players[0], seat: pv.seat }).length });
        }
        if (rows.length >= 2) {
          stats.dirScreens += 1;
          const sameReadings = new Set(rows.map((r) => `${r.rent}/${r.lots}`)).size === 1;
          const arms = rows.map((r) => {
            const sim = structuredClone(g);
            chooseDir(sim, r.d);
            advance(sim);
            return playOut(sim);
          });
          const spread = Math.max(...arms) - Math.min(...arms);
          stats.dirSpread.push(spread);
          if (sameReadings) {
            stats.dirIdenticalSpread.push(spread);
            // 读数完全相同时，屏上没有任何量能区分两臂 ⇒ 玩家只能抛硬币。
            // 统计「抛硬币的另一面会更差」的屏占比 —— 这才是「值不值得停下来想」的判据。
            stats.identicalTotal = (stats.identicalTotal || 0) + 1;
            if (spread > 0) stats.identicalNonZero = (stats.identicalNonZero || 0) + 1;
            stats.identicalSpreads = stats.identicalSpreads || [];
            stats.identicalSpreads.push(spread);
          }
          else stats.dirWithDistinctReadings += 1;
          if (spread > 0) stats.dirWithConsequence += 1;
        }
      }
      chooseDir(g, botPlan(g).dir); advance(g); continue;
    }

    if (g.phase === 'decide' && g.active === 0) {
      const opts = (g.pendingBuy || []).filter(() => g.players[0].cash >= COST);
      if (opts.length) {
        stats.buyScreens += 1;
        if (opts.length >= 2) stats.buyWithTwoPlus += 1;
        const arms = opts.map((c) => {
          const sim = structuredClone(g);
          buy(sim, c.col, c.row);
          return playOut(sim);
        });
        { const sim = structuredClone(g); declineBuy(sim); endTurn(sim); arms.push(playOut(sim)); }
        const spread = Math.max(...arms) - Math.min(...arms);
        stats.buySpread.push(spread);
        if (spread > 0) stats.buyWithConsequence += 1;
      }
      stats.mortgageOpportunities += g.cells.filter((c) => c.owner === 'you' && !c.mortgaged).length;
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
}

const med = (a) => (a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—');

console.log(`骰序 ${stats.seeds} 个 · 完整 ${stats.games} 局（每局到第 60 天）`);
console.log('');
console.log(`方向屏（玩家回合、≥2 候选）：${stats.dirScreens} 张`);
console.log(`  两候选读数完全相同：${stats.dirScreens - stats.dirWithDistinctReadings} 张 · 不同：${stats.dirWithDistinctReadings} 张`);
console.log(`  分叉后有后果（极差 > 0）：${stats.dirWithConsequence} 张（${pct(stats.dirWithConsequence, stats.dirScreens)}）`);
console.log(`  极差 中位 ${med(stats.dirSpread)}、最大 ${stats.dirSpread.length ? Math.max(...stats.dirSpread) : null}`);
console.log(`  读数完全相同的那些屏里，极差 中位 ${med(stats.dirIdenticalSpread)}、>0 的 `
  + `${stats.dirIdenticalSpread.filter((x) => x > 0).length}/${stats.dirIdenticalSpread.length}`);
const idSpread = stats.identicalSpreads || [];
const idNZ = idSpread.filter((x) => x > 0);
console.log(`  ⇒ 其中「两臂结局真的不同」的有 ${idNZ.length}/${idSpread.length} 张`
  + `（非零极差 中位 ${med(idNZ)}、最大 ${idNZ.length ? Math.max(...idNZ) : null}）`);
console.log('    也就是说：这些屏上屏面数字一模一样，但选错一边真的会少钱 —— '
  + '这是「需要停下来想、而屏上没给依据」的直接计数。');
console.log('');
console.log(`买地屏（玩家回合、且真买得起）：${stats.buyScreens} 张 · 其中 ≥2 块可买：${stats.buyWithTwoPlus} 张`);
console.log(`  分叉后有后果（极差 > 0）：${stats.buyWithConsequence} 张（${pct(stats.buyWithConsequence, stats.buyScreens)}）`);
console.log(`  极差 中位 ${med(stats.buySpread)}、最大 ${stats.buySpread.length ? Math.max(...stats.buySpread) : null}`);
console.log('');
console.log(`玩家回合里「有地可抵押」的格次：${stats.mortgageOpportunities}`);

const out = {
  probe: 'choice-census-probe',
  what: '玩家回合的每种决定有多少、其中有后果的多少；屏面读数相同时两边是否仍真有差别',
  seeds: stats.seeds,
  games: stats.games,
  dir: {
    screens: stats.dirScreens,
    identicalReadings: stats.dirScreens - stats.dirWithDistinctReadings,
    distinctReadings: stats.dirWithDistinctReadings,
    withConsequence: stats.dirWithConsequence,
    spreadMedian: med(stats.dirSpread),
    spreadMax: stats.dirSpread.length ? Math.max(...stats.dirSpread) : null,
    identicalButConsequential: (stats.identicalSpreads || []).filter((x) => x > 0).length,
    identicalTotal: (stats.identicalSpreads || []).length,
  },
  buy: {
    screens: stats.buyScreens,
    twoPlus: stats.buyWithTwoPlus,
    withConsequence: stats.buyWithConsequence,
    spreadMedian: med(stats.buySpread),
    spreadMax: stats.buySpread.length ? Math.max(...stats.buySpread) : null,
  },
  mortgageCellTurns: stats.mortgageOpportunities,
  note: '只有玩家回合（g.active===0）；金额/位置一律按行动者取。默认 12 个骰序，M12_SEEDS 可放宽。',
};
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}
// M12_EXPECT：与已提交的 JSON 逐条比。门禁用它 —— 否则「跑了一遍」什么都不证明。
if (process.env.M12_EXPECT) {
  const fs = await import('node:fs');
  const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
  const bad = [];
  const cmp = (path, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(`${path}: 现在 ${JSON.stringify(a)}，已提交 ${JSON.stringify(b)}`); };
  cmp('seeds', out.seeds, want.seeds);
  for (const k of ['screens', 'identicalReadings', 'distinctReadings', 'withConsequence',
    'spreadMedian', 'spreadMax', 'identicalButConsequential', 'identicalTotal']) {
    cmp(`dir.${k}`, out.dir[k], want.dir[k]);
  }
  for (const k of ['screens', 'twoPlus', 'withConsequence', 'spreadMedian', 'spreadMax']) {
    cmp(`buy.${k}`, out.buy[k], want.buy[k]);
  }
  cmp('mortgageCellTurns', out.mortgageCellTurns, want.mortgageCellTurns);
  if (bad.length) {
    console.error('CENSUS DRIFT（普查结果与已提交的证据不一致，文档里的数已经过期）:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  console.log('CENSUS: 与已提交证据逐条一致');
}
