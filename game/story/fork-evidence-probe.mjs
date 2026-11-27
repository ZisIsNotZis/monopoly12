// 同一岔路，除了「两支结果不同」，还能给玩家什么**同长度可比**的证据？
//
//   node game/story/fork-evidence-probe.mjs
//   M12_SEEDS=600 M12_OUT=game/story/fork-evidence-probe.json node game/story/fork-evidence-probe.mjs
//
// 起因（主人 2026-11-27）：我那版把「南 57 / 北 4 次结束回合」当成买卖机会的证据是错的 ——
// 两局长度差 52 天，这个差值主要由长度决定。所以他要求找**同长度可比**的量。
//
// 这一支在**完全相同的后续打法**下，对每一臂算一批「同一把尺」的候选证据，
// 并对每个候选量做两件事：
//   ① 它在这张屏上**分成两边了吗**（两臂取值不同）；
//   ② 它指向的那一边，是不是**终局资产更高**的那一边（判对率）。
// 只有「分得开 + 判得对」两件事都成立，它才配写进屏（T36 的教训）。
//
// 候选量（都截止到分叉后第 N 个自己的回合，与整局长度无关）：
//   firstBuyWithin5   分叉后 5 个自己回合内买下的块数
//   stops5            分叉后 5 个自己回合内的停下次数（同长度，不是整局）
//   rentPaid10        分叉后 10 个自己回合内**付出去**的租金
//   rentTaken10       分叉后 10 个自己回合内**收进来**的租金
//   cashAt10          第 10 个自己回合结束时的现金
//   assetsAt10        第 10 个自己回合结束时的资产
// 这些量都在同一个窗口里算，所以两支可直接比。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan,
  dirCandidates, previewDir, landingRent, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = process.env.M12_SEEDS
  ? Array.from({ length: Number(process.env.M12_SEEDS) }, (_, i) => i + 1)
  : [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;
const WINDOW = 10;   // 自己回合数

/** 从分叉后走满局；同时记录前 WINDOW 个自己回合的窗口量。 */
function playArm(g) {
  let mine = 0;
  let stops = 0, stops5 = 0, bought5 = 0;
  let rentPaid = 0, rentTaken = 0;
  let cashAt = null, assetsAt = null;
  let guard = 0;
  let logSeen = g.log.length;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      if (g.active === 0) {
        stops += 1;
        if (mine < 5) stops5 += 1;
      }
      const p = botPlan(g);
      const actor = g.players[g.active];
      const target = p.cell || null;
      const wants = p.type === 'buy' && target && actor.cash >= COST;
      if (wants) {
        buy(g, target.col, target.row);
        if (g.active === 0 && mine < 5) bought5 += 1;
      } else declineBuy(g);
      // 从日志里读租金流向（同一把尺，两个方向都算）。
      // 两处修正：① 日志原文是「付 现金 282 = 282 租金（进 对手 存款）」，
      //    第一版正则 /付 ?现金 (数字).*租金/ 取到的是**现金那一半**，且很多行匹配不到 ⇒ 两臂恒为 0；
      //    改成直接取「= N 租金」里的 N。
      // ② 只在**窗口内**累计：第一版漏了这个判断，数量累到整局，与注释里「前 10 回合」不符。
      for (const ln of (mine < WINDOW ? g.log.slice(logSeen) : [])) {
        const m = ln.match(/= ([0-9,]+) 租金/);
        if (m) {
          const v = Number(m[1].replace(/,/g, ''));
          if (ln.startsWith('你 ')) rentPaid += v; else rentTaken += v;
        }
      }
      logSeen = g.log.length;
      endTurn(g);
      if (g.active === 0) mine += 1;
      if (mine === WINDOW && cashAt === null) {
        cashAt = g.players[0].cash;
        assetsAt = g.players[0].bankrupt ? 0 : assetsOf(g, g.players[0]);
      }
      continue;
    }
    break;
  }
  const me = g.players[0];
  return {
    assets: me.bankrupt ? 0 : assetsOf(g, me),
    bankrupt: !!me.bankrupt,
    day: g.day,
    stops, stops5, bought5, rentPaid, rentTaken,
    cashAt10: cashAt, assetsAt10: assetsAt,
  };
}

// rentPaid / rentTaken 已**移出候选集**：我这两个读数有 bug ——
// ① 它们累计了**整局**，而不是注释里说的「前 10 个自己回合」（窗口只对 cashAt10/assetsAt10 生效）；
// ② 实测两臂恒为 0，说明日志匹配没命中，是读数失败而不是「租金没差别」。
// 主人用独立探针对照引擎逐笔实付后得到：实付租在 518 张、实收租在 488 张能分开；
// 实收更多的一边在 468 个可评例里 467 例资产更高（见 T44）。那条证据归他，不归这一支。
const KEYS = ['bought5', 'stops5', 'rentPaid', 'rentTaken', 'cashAt10', 'assetsAt10'];
const stat = { seeds: SEEDS.length, screens: 0, byKey: {}, finalSplits: 0, a10Splits: 0, a10Agrees: 0, a10Judged: 0 };
for (const k of KEYS) stat.byKey[k] = { separates: 0, judged: 0, right: 0 };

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
          stat.screens += 1;
          const arms = rows.map((r) => {
            const sim = structuredClone(g);
            const logBase = sim.log.length;
            chooseDir(sim, r.d);
            advance(sim);
            sim.log.length = logBase;   // 窗口只统计分叉之后
            return { d: r.d, ...playArm(sim) };
          });
          const bestAssets = Math.max(...arms.map((a) => a.assets));
          // 诊断：终局资产在这一屏本身是否就已分开？（若已分开，任何「看第 10 回合」的量
          // 都可能只是提前复述终局，而不是给玩家一个当场的理由。）
          stat.finalSplits = (stat.finalSplits || 0) + (new Set(arms.map((a) => a.assets)).size > 1 ? 1 : 0);
          const a10 = arms.map((a) => a.assetsAt10);
          stat.a10Splits = (stat.a10Splits || 0) + (new Set(a10).size > 1 ? 1 : 0);
          // 排序一致：第 10 回合资产更高的那一臂，是否也是终局更高的那一臂
          if (a10.every((v) => v !== null) && new Set(a10).size > 1 && bestAssets !== Math.min(...arms.map((a) => a.assets))) {
            const hi10 = arms.slice().sort((a, b) => b.assetsAt10 - a.assetsAt10)[0];
            stat.a10Agrees = (stat.a10Agrees || 0) + (hi10.assets === bestAssets ? 1 : 0);
            stat.a10Judged = (stat.a10Judged || 0) + 1;
          }
          const worstAssets = Math.min(...arms.map((a) => a.assets));
          for (const k of KEYS) {
            const vals = arms.map((a) => a[k]);
            if (vals.some((v) => v === null)) continue;
            if (new Set(vals).size === 1) continue;
            stat.byKey[k].separates += 1;
            if (bestAssets === worstAssets) continue;   // 平局不计判对率
            const hi = arms.slice().sort((a, b) => b[k] - a[k])[0];
            stat.byKey[k].judged += 1;
            if (hi.assets === bestAssets) stat.byKey[k].right += 1;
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

const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—');
console.log(`玩家回合方向屏 ${stat.screens} 张（骰序 ${SEEDS.length} 个）`);
console.log('候选证据（都截到分叉后第 10 个自己回合，与整局长度无关）：');
for (const k of KEYS) {
  const s = stat.byKey[k];
  console.log(`  ${k.padEnd(11)} 能分开 ${String(s.separates).padStart(3)} 张 · 分开时判对 ${s.right}/${s.judged}`
    + `（${pct(s.right, s.judged)}）`);
}

console.log('');
console.log(`诊断：终局资产在这 ${stat.screens} 张屏上已分开 ${stat.finalSplits} 张；`
  + `第 10 回合资产分开 ${stat.a10Splits} 张；两者排序一致 ${stat.a10Agrees}/${stat.a10Judged} —— `
  + `一致率越高，说明「第 10 回合资产」越只是**提前复述终局**，不是一个新的理由。`);

const out = { probe: 'fork-evidence-probe', seeds: SEEDS.length, screens: stat.screens, byKey: stat.byKey,
  finalSplits: stat.finalSplits, a10Splits: stat.a10Splits,
  a10Agrees: stat.a10Agrees, a10Judged: stat.a10Judged,
  note: '窗口量都截到分叉后第 10 个自己回合；两臂后续打法相同（botPlan）。'
    + '判据与 T36 相同：必须「分得开」且「判得对」两件事同时成立。' };
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}

if (process.env.M12_EXPECT) {
  const fs = await import('node:fs');
  const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
  const bad = [];
  for (const k of Object.keys(out.byKey)) {
    for (const f of ['separates', 'judged', 'right']) {
      if (out.byKey[k][f] !== want.byKey[k][f]) {
        bad.push(`byKey.${k}.${f}: ${out.byKey[k][f]} vs ${want.byKey[k][f]}`);
      }
    }
  }
  for (const k of ['finalSplits', 'a10Splits', 'a10Agrees', 'a10Judged']) {
    if (out[k] !== want[k]) bad.push(`${k}: ${out[k]} vs ${want[k]}`);
  }
  if (bad.length) {
    console.error('FORK-EVIDENCE DRIFT（与已提交证据不一致）:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  console.log('FORK-EVIDENCE: 与已提交证据逐条一致');
}
