// 买地屏：屏上给的那些量，能不能挑出更好的那一手？
//
//   TMPDIR=/home/z/m12tmp node game/story/buy-fork-probe.mjs
//   M12_OUT=game/story/buy-fork-probe.json node game/story/buy-fork-probe.mjs
//
// 与 `dir-fork-probe.mjs` 同一把尺，用在后果大得多的那一类选择上：走到每一张真实的买地屏，
// 把每个候选（以及「不买」）**真的分叉到终局**，后续打法两臂共用同一个函数、不看标签，
// 于是「只差这一手」的后果是量出来的，不是推出来的。
//
// 判据三条，与方向屏那支一一对应：
//   ① 这一手有后果吗 —— 各臂终局资产的极差。
//   ② 屏上的量指得对吗 —— 用屏上真印出来的键排序，能不能挑到极差里更好的那条。
//   ③ 屏上的量够解释吗 —— 后果的量级 vs 屏上印的那些数（回本次数、买完现金）。
//
// 口径提醒（与既有探针一致，别重犯）：
//   · `BOARD` 在 import 时钉死 `DEFAULT_SEED` ⇒ 换的只是骰序，盘面始终是正式入口那张。
//   · 分叉臂里「不买」= `declineBuy()` 然后 `endTurn()`，与玩家按「不买」同一条路。
//   · 破产记 0（不另外编数）。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan,
  buyableNear, stopForecast, cellAt } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';
import { LAND_FIT_SOURCE } from '../src/landfit.js';

const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

/** 屏上真正印出来的那几个量（与 main.js 的买地分支同一口径，见 README §2）。 */
function screenNumbers(g, cell) {
  const left = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
  const need = Math.ceil((ECON.upkeepPerLand || 0) * Math.max(0, left - 1) / ECON.rent);
  const hits = Math.round(stopForecast(g, cell, { turns: left, reps: 40 }).hits);
  const cashLeft = g.players[0].cash - COST;
  return { col: cell.col, row: cell.row, hits, need,
    payback: hits >= need, cashLeft,
    // 「回本还要收几次」的反面：差几次
    shortBy: need - hits };
}

function playOut(g) {
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      chooseDir(g, botPlan(g).dir); advance(g); continue;
    }
    if (g.phase === 'decide') {
      // 两边都按 botPlan 走。第一版这里对 `active !== 0` 也调了 `declineBuy()` ⇒
      // **对手从不买地**，玩家因此少付很多租，两臂终局都被抬高到约 2 倍
      // （seed 1 第 1 天读数 34,608 vs 页面印的 17,402）。这是探针的错，不是产品的错。
      const p = botPlan(g);
      const actor = g.players[g.active];
      if (p.type === 'buy' && actor.cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  const bankrupt = !!g.players[0].bankrupt;
  return { assets: bankrupt ? 0 : assetsOf(g, g.players[0]), bankrupt, day: g.day,
    lands: g.cells.filter(c => c.owner === 'you').length };
}

function walk(seed) {
  const g = makeGame();
  g.rng = makeRng(seed);
  const found = [];
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      chooseDir(g, botPlan(g).dir); advance(g); continue;
    }
    if (g.phase === 'decide') {
      // 只在「真买得起至少一块」时才算一张买地屏：买不起的那些屏玩家唯一的动作就是
      // 不买，拿它们统计「买 vs 不买」会把结论稀释成「大多数时候没得选」。
      const affordable = g.active === 0 && g.pendingBuy && g.pendingBuy.length
        && g.pendingBuy.some((c) => g.players[0].cash >= ECON.landPrice + ECON.buildCost);
      if (affordable) {
        const opts = g.pendingBuy.map(c => cellAt(g, c.col, c.row));
        const nums = opts.map(c => screenNumbers(g, c));
        const arms = [];
        for (const c of opts) {
          const sim = structuredClone(g);
          const ok = buy(sim, c.col, c.row);
          const out = playOut(sim);
          arms.push({ kind: 'buy', col: c.col, row: c.row, bought: ok, ...out });
        }
        // 保真度自检：买得起却买不下 = 探针错。这样的屏不许进统计。
        if (!arms.every((a) => a.bought)) { declineBuy(g); endTurn(g); continue; }
        {
          const sim = structuredClone(g);
          declineBuy(sim); endTurn(sim);
          arms.push({ kind: 'decline', ...playOut(sim) });
        }
        found.push({ seed, day: g.day, cash: g.players[0].cash, momentum: g.momentum,
          cands: nums, arms });
      }
      // 主线：与 botPlan 同一条路（对手也照常买），好走到下一张买地屏。
      const p = botPlan(g);
      const actor = g.players[g.active];
      if (p.type === 'buy' && actor.cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  return found;
}

const screens = SEEDS.flatMap(walk);
const rows = screens.map(s => {
  const best = s.arms.slice().sort((a, b) => b.assets - a.assets);
  return { ...s, spread: best[0].assets - best[best.length - 1].assets,
    bestAssets: best[0].assets, worstAssets: best[best.length - 1].assets,
    bestArms: best.filter(a => a.assets === best[0].assets).map(a => a.kind === 'decline' ? '不买' : `(${a.col},${a.row})`) };
});

// —— 去重：同一「屏上信息 + 结局」组合只算一次 ——
const dedupe = (a) => {
  const seen = new Map();
  for (const r of a) {
    const k = JSON.stringify([r.day, r.cash,
      r.cands.map(c => [c.col, c.row, c.hits, c.need, c.cashLeft]),
      r.arms.map(x => [x.kind, x.col ?? null, x.row ?? null, x.assets])]);
    if (!seen.has(k)) seen.set(k, r);
  }
  return [...seen.values()];
};
const uniq = dedupe(rows);

const med = (a) => a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null;
const spreads = uniq.map(r => r.spread);

console.log(`买地屏（玩家真能动手）：${rows.length} 张，去重后 ${uniq.length} 个不同局面，来自 ${new Set(rows.map(r => r.seed)).size} 个骰序`);
console.log(`种子：${SEEDS.join(', ')}（盘面始终是正式入口那张）`);
console.log('');
console.log('day 现金  屏上印的候选（收/需）                各臂终局资产                差    最好的是');
for (const r of uniq) {
  const candTxt = r.cands.map(c => `(${c.col},${c.row}) ${c.hits}/${c.need}${c.payback ? '' : '⚠'}`).join('  ');
  const armTxt = r.arms.map(a => `${a.kind === 'decline' ? '不买' : `(${a.col},${a.row})`}:${a.assets}`).join(' ');
  console.log(`${String(r.day).padStart(3)} ${String(r.cash).padStart(5)}  ${candTxt.padEnd(40)} ${armTxt.padEnd(34)} ${String(r.spread).padStart(5)}  ${r.bestArms.join('/')}`);
}

// —— 屏上可排序的键 ——
const KEYS = {
  '估收高者优先': (a, b) => b.hits - a.hits,
  '估收低者优先': (a, b) => a.hits - b.hits,
  '回本差小者优先（收−需 大）': (a, b) => (b.hits - b.need) - (a.hits - a.need),
  '买完现金多者优先': (a, b) => b.cashLeft - a.cashLeft,
  '买完现金少者优先': (a, b) => a.cashLeft - b.cashLeft,
};
const keyScores = {};
for (const [name, cmp] of Object.entries(KEYS)) {
  let ok = 0, n = 0;
  for (const r of uniq) {
    if (r.cands.length < 2) continue;          // 只有一个候选项时，键没有比较对象
    const pick = r.cands.slice().sort(cmp)[0];
    const arm = r.arms.find(a => a.kind === 'buy' && a.col === pick.col && a.row === pick.row);
    if (!arm) continue;
    n += 1;
    if (arm.assets === r.bestAssets) ok += 1;
  }
  keyScores[name] = { ok, n };
}

// —— 「不买」这一侧：屏上对「不买」说了什么，它指得对吗 ——
// 屏上的判决句是按 `allBad`/`allGood` 分支给的；这里按同一口径分组，看它指得对不对。
let declineWasBest = 0, declineJudged = 0;
const allBad = [], allGood = [], mixed = [];
for (const r of uniq) {
  const bad = r.cands.every(c => !c.payback);
  const good = r.cands.every(c => c.payback);
  (bad ? allBad : good ? allGood : mixed).push(r);
  const d = r.arms.find(a => a.kind === 'decline');
  if (d) { declineJudged += 1; if (d.assets === r.bestAssets) declineWasBest += 1; }
}

console.log('');
console.log('屏上可用作排序的键（只在有 ≥2 个候选的屏上算）：');
for (const [name, s] of Object.entries(keyScores)) console.log(`  ${name.padEnd(26)} ${s.ok}/${s.n}`);
console.log('');
console.log('① 这一手有后果吗：资产极差 中位 ' + med(spreads) + '、最大 ' + Math.max(...spreads)
  + '、为 0 的 ' + spreads.filter(x => x === 0).length + '/' + spreads.length + ' 张');
console.log(`② 「不买」是不是最好的一手：${declineWasBest}/${declineJudged} 张`);
console.log(`③ 屏上那几个数的分布：每张候选收/需 —— 全部收不回 ${allBad.length} 张、全部收得回 ${allGood.length} 张、混合 ${mixed.length} 张`);

const out = {
  probe: 'buy-fork-probe',
  what: '同一张买地屏，每个候选与「不买」各分叉到终局（后续打法固定 botPlan），看屏上的量能否挑出更好的那一手',
  seeds: SEEDS,
  note: 'BOARD 钉死在 DEFAULT_SEED(=1)：换的只是骰序，盘面始终是正式入口那一张。',
  econ: { rent: ECON.rent, cost: COST, upkeepPerLand: ECON.upkeepPerLand, days: LAND_FIT_SOURCE.days },
  summary: {
    screens: rows.length,
    distinctStates: uniq.length,
    seedsWithAScreen: [...new Set(rows.map(r => r.seed))].length,
    spreadMedian: med(spreads),
    spreadMax: spreads.length ? Math.max(...spreads) : null,
    zeroSpread: spreads.filter(x => x === 0).length,
    declineBest: declineWasBest,
    declineJudged,
    keyScores,
    byScreen: { allBad: allBad.length, allGood: allGood.length, mixed: mixed.length },
  },
  screens: uniq,
};
console.log('\nJSON ' + JSON.stringify(out, null, 1).length + ' bytes');
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}
