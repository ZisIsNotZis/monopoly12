// 一个走得完的对照：同一个方向屏，两条路服务**不同的打算**，而且后来真的分岔。
//
//   node game/story/contrast-probe.mjs
//   M12_SEEDS=600 M12_OUT=game/story/contrast-probe.json node game/story/contrast-probe.mjs
//
// 主人要的是：「同一个可玩场景里，两条路能服务不同打算，我会因为打算不同而愿意换边，
// 并能看出来后来为什么有差别。」（2026-11-27）
//
// 前几轮已经量清楚的几件事决定了这一支怎么写：
//   · 方向屏那一拐**本身**几乎不带后果（T37：只有 6.4% 的屏直接体现为地块数不同）；
//     后果是它**改变了后面买哪块地/什么时候买**才传下去的。
//   · 所以「后来为什么有差别」必须用**后续的真实动作**说出来，不能只报终局数字。
//
// 这一支因此记录两臂的**分岔点**：第一次在哪一天买了不同的地、第一次现金分岔、终局差多少。
// 判据（缺一条就不算对照）：
//   ① 两臂终局差 > 0（真有差别）；
//   ② 至少一处**买入不同**（差别来自打算，不是运气）；
//   ③ 两臂都走到第 60 天且没破产（走得完）。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan,
  dirCandidates, previewDir, landingRent, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = process.env.M12_SEEDS
  ? Array.from({ length: Number(process.env.M12_SEEDS) }, (_, i) => i + 1)
  : [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

/** 走完一局，记录每一步「买/不买」的动作；用于找出两臂第一次做出不同决定的日子。 */
function playOut(g) {
  const buys = [];
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      const actor = g.players[g.active];
      const target = p.cell || null;
      const wants = p.type === 'buy' && target && actor.cash >= COST;
      if (g.active === 0) {
        buys.push(wants ? `D${g.day}+(${target.col},${target.row})` : `D${g.day}·不买`);
      }
      if (wants) buy(g, target.col, target.row); else declineBuy(g);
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
    lands: g.cells.filter((c) => c.owner === 'you').length,
    // 分清楚：`stops` 是决策屏数，`bought` 是真的买下次数。
    // 第一版把 stops 当成了「买了 N 次」（显示 59），那是读数错误，不是游戏行为。
    stops: buys.length,
    bought: buys.filter((x) => x.includes('+(')).length,
    buys,
  };
}

const cases = [];
for (const seed of SEEDS) {
  const g = makeGame();
  g.rng = makeRng(seed);
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      if (g.active === 0) {
        const rows = [];
        for (const d of dirCandidates(g)) {
          const pv = previewDir(g, d);
          if (!pv || pv.unknown || pv.seat === null) continue;
          rows.push({ d, pv, rent: landingRent(g, pv.seat),
            lots: buyableNear(g, { ...g.players[0], seat: pv.seat }).length });
        }
        if (rows.length >= 2) {
          const arms = rows.map((r) => {
            const sim = structuredClone(g);
            chooseDir(sim, r.d);
            advance(sim);
            return { d: r.d, rent: r.rent, lots: r.lots, ...playOut(sim) };
          });
          const spread = Math.max(...arms.map((a) => a.assets)) - Math.min(...arms.map((a) => a.assets));
          const allFinished = arms.every((a) => !a.bankrupt && a.day >= 60);
          // ② 至少一处买入不同：比较两臂「买了什么」的序列
          const buysDiffer = new Set(arms.map((a) => a.buys.join('|'))).size > 1;
          // 第一次分岔的动作
          let firstDiff = null;
          const [A, B] = arms;
          for (let i = 0; i < Math.min(A.buys.length, B.buys.length); i++) {
            if (A.buys[i] !== B.buys[i]) {
              firstDiff = { index: i, a: A.buys[i], b: B.buys[i] };
              break;
            }
          }
          if (spread > 0 && buysDiffer && allFinished) {
            cases.push({
              seed, day: g.day,
              dirs: rows.map((r) => ({ d: r.d, rent: r.rent, lots: r.lots })),
              arms: arms.map((a) => ({ d: a.d, assets: a.assets, lands: a.lands,
                stops: a.stops, bought: a.bought, firstBuys: a.buys.slice(0, 4) })),
              spread, firstDiff,
              url: `game/dist/monopoly12.html?seed=${seed}`,
            });
          }
        }
      }
      chooseDir(g, botPlan(g).dir); advance(g); continue;
    }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      const actor = g.players[g.active];
      const target = p.cell || null;
      if (p.type === 'buy' && target && actor.cash >= COST) buy(g, target.col, target.row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
}

cases.sort((a, b) => b.spread - a.spread);
const top = cases.slice(0, 5);

console.log(`满足「走得完 + 两臂买入不同 + 终局有差」的对照：${cases.length} 个（骰序 ${SEEDS.length} 个）`);
console.log('');
for (const c of top) {
  console.log(`种子 ${c.seed} 第 ${c.day} 天：${c.dirs.map((x) => `${x.d}(租${x.rent}/可买${x.lots})`).join(' vs ')}`);
  for (const a of c.arms) console.log(`   走${a.d} → 资产 ${a.assets}、${a.lands} 块地、决策 ${a.stops} 次其中买下 ${a.bought} 次；开头 ${a.firstBuys.join(' ')}`);
  if (c.firstDiff) console.log(`   第一次不同的决定：第 ${c.firstDiff.index + 1} 次买入 → ${c.firstDiff.a} vs ${c.firstDiff.b}`);
  console.log(`   差 ${c.spread}；可复现：${c.url}`);
  console.log('');
}

const out = { probe: 'contrast-probe', seeds: SEEDS.length, cases: cases.length, top,
  note: '只统计玩家回合、≥2 候选、两臂都走到第 60 天且没破产、且两臂买入序列不同的屏。' };
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}

if (process.env.M12_EXPECT) {
  const fs = await import('node:fs');
  const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
  const bad = [];
  if (out.seeds !== want.seeds) bad.push(`seeds: ${out.seeds} vs ${want.seeds}`);
  if (out.cases !== want.cases) bad.push(`cases: ${out.cases} vs ${want.cases}`);
  const topA = JSON.stringify(out.top[0] || null);
  const topB = JSON.stringify(want.top[0] || null);
  if (topA !== topB) bad.push('top[0] 变了');
  if (bad.length) {
    console.error('CONTRAST DRIFT（与已提交证据不一致）:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  console.log('CONTRAST: 与已提交证据逐条一致');
}
