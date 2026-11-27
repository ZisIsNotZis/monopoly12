// T35 的「315/316 有后果」稳健吗？——换个后续打法再量一次。
//
//   node game/story/blind-sensitivity-probe.mjs
//
// 为什么要做这件事：T35 的「有后果」是用 `botPlan()` 一路打到终局算出来的。可是主人自己教过我
// （见 T20 的记录）：**同一个决定的杠杆取决于你打算怎么接着打**。如果这 315 张只在 botPlan 下成立，
// 那「必须停下来想」就要加限定语；如果在几种后续打法下都成立，这条才站得住。
//
// 三臂后续打法（分叉之后、两边**一视同仁**，只看标签之外的东西）：
//   bot     —— 现有 botPlan()（基线，与 T35 相同）
//   never   —— 一分叉完就再也不买地
//   always  —— 见地就买（只要钱够）
//
// 另外拆一个更细的问题：这些屏的后果是**这一拐本身**造成的，还是它**改变了后面买哪块地**？
// 做法：对比「两臂终局的地块数是否不同」——不同就说明差别是通过买地决策传下去的。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan,
  dirCandidates, previewDir, landingRent, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = process.env.M12_SEEDS
  ? Array.from({ length: Number(process.env.M12_SEEDS) }, (_, i) => i + 1)
  : [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

function playOut(g, policy) {
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      const actor = g.players[g.active];
      const wants = p.type === 'buy' && actor.cash >= COST;
      // `p.type === 'buy'` 不保证有 `p.cell`（botPlan 的另一支也带 type）⇒ 必须同时判 cell。
      const target = p.cell || null;
      const doBuy = policy === 'never' ? (g.active !== 0 ? (wants && target) : false)
        : policy === 'always' ? (!!target && actor.cash >= COST)
          : (wants && target);
      if (doBuy) buy(g, target.col, target.row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  const me = g.players[0];
  return {
    assets: me.bankrupt ? 0 : assetsOf(g, me),
    lands: g.cells.filter((c) => c.owner === 'you').length,
  };
}

const POLICIES = ['bot', 'never', 'always'];
const tally = { bot: 0, never: 0, always: 0, allThree: 0 };
const allThree = { bot: 0, never: 0, always: 0 };
let blind = 0;
let viaBuy = 0;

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
          rows.push({ d, rent: landingRent(g, pv.seat),
            lots: buyableNear(g, { ...g.players[0], seat: pv.seat }).length });
        }
        if (rows.length >= 2
            && new Set(rows.map((r) => `${r.rent}/${r.lots}`)).size === 1) {
          blind += 1;
          const cons = {};
          for (const policy of POLICIES) {
            const arms = rows.map((r) => {
              const sim = structuredClone(g);
              chooseDir(sim, r.d);
              advance(sim);
              return { d: r.d, ...playOut(sim, policy) };
            });
            const spread = Math.max(...arms.map((a) => a.assets)) - Math.min(...arms.map((a) => a.assets));
            cons[policy] = { spread, arms };
            if (spread > 0) tally[policy] += 1;
          }
          if (POLICIES.every((p) => cons[p].spread > 0)) {
            tally.allThree += 1;
            for (const p of POLICIES) allThree[p] += 1;
          }
          // 差别是不是通过「买哪块地」传下去的：两臂终局地块数不同
          const lands = new Set(cons.bot.arms.map((a) => a.lands));
          if (lands.size > 1) viaBuy += 1;
        }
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
}

console.log(`两行读数完全相同的方向屏：${blind} 张（骰序 ${SEEDS.length} 个）`);
console.log('');
console.log('换后续打法后，「两臂终局资产不同」的屏数：');
for (const p of POLICIES) {
  console.log(`  ${p.padEnd(7)} ${String(tally[p]).padStart(3)}/${blind}`
    + `（${((tally[p] / blind) * 100).toFixed(1)}%）`);
}
console.log(`  三种打法**都**不同：${tally.allThree}/${blind}`);
console.log('');
console.log(`其中两臂终局「地块数不同」的：${viaBuy}/${blind}`
  + `（${((viaBuy / blind) * 100).toFixed(1)}%）—— 这些屏的差别是通过「后面买哪块地」传下去的`);

const out = {
  probe: 'blind-sensitivity-probe',
  what: '盲屏的「有后果」在不同后续打法下还成立吗',
  seeds: SEEDS.length,
  blindScreens: blind,
  byPolicy: { bot: tally.bot, never: tally.never, always: tally.always, allThree: tally.allThree },
  landsDiffer: viaBuy,
  note: '只统计玩家回合、两行读数完全相同的方向屏；分叉后两边一视同仁。',
};
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}
if (process.env.M12_EXPECT) {
  const fs = await import('node:fs');
  const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
  const bad = [];
  for (const k of ['seeds', 'blindScreens', 'landsDiffer']) {
    if (out[k] !== want[k]) bad.push(`${k}: 现在 ${out[k]}，已提交 ${want[k]}`);
  }
  if (JSON.stringify(out.byPolicy) !== JSON.stringify(want.byPolicy)) bad.push('byPolicy 变了');
  if (bad.length) {
    console.error('BLIND-SENSITIVITY DRIFT（与已提交证据不一致）:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  console.log('BLIND-SENSITIVITY: 与已提交证据逐条一致');
}
