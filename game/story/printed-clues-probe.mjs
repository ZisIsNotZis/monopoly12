// 屏上已经印着的四项，够不够让玩家选？
//
//   node game/story/printed-clues-probe.mjs
//   M12_SEEDS=600 M12_OUT=game/story/printed-clues-probe.json node game/story/printed-clues-probe.mjs
//
// 起因（主人 2026-11-27 指出的我的错）：T35/T36 把「两行读数完全相同」定义成**只比租金与可买块数**，
// 可屏上的表还印着两列 —— **每块预计收租几次**（`收 N/需 M`）与**几块能覆盖持有费**。
// 那两列一直在屏上，我没把它们算进「相同」的判定里，所以「屏面数字完全相同」这句话本身是错的。
//
// 这一支复算三件事：
//   ① 租金+块数相同的屏有多少张（T35 的口径）；
//   ② 把它们再加上「覆盖块数 / 最高估计收租次数」后有 **多少张还能分开两边**；
//   ③ 用主人的规则（先比覆盖块数，再比最高估收）去选，选中资产更高那一边的有多少张。
// 口径：只统计玩家回合、≥2 候选；两臂都用 botPlan() 一路打到终局（**这条是共享后续打法的样本**，
// 换打法结论会变，见 T37）。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan,
  dirCandidates, previewDir, landingRent, buyableNear, stopForecast } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';
import { LAND_FIT_SOURCE } from '../src/landfit.js';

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

/** 屏上读一次方向屏的那几列：与 main.js 的 readDirectionCosts() 同一口径。 */
function screenRow(g, d) {
  const pv = previewDir(g, d);
  if (!pv || pv.unknown || pv.seat === null) return null;
  const rent = landingRent(g, pv.seat);
  const options = buyableNear(g, { ...g.players[0], seat: pv.seat });
  const left = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
  const need = Math.ceil((ECON.upkeepPerLand || 0) * Math.max(0, left - 1) / ECON.rent);
  const hits = options.length
    ? options.map((c) => Math.round(stopForecast(g, c, { turns: left, reps: 40 }).hits))
    : [];
  const viable = hits.filter((h) => h >= need).length;
  return { d, rent, lots: options.length, need, viable,
    best: hits.length ? Math.max(...hits) : null };
}

const stat = {
  seeds: SEEDS.length,
  dirScreens: 0,
  sameRentLots: 0,          // T35 口径的「盲屏」
  stillSeparable: 0,        // 加上覆盖块数/估收次数后仍能分开
  separableAndConsequential: 0,
  ruleJudged: 0, ruleRight: 0,   // 主人的规则：先比覆盖块数，再比最高估收
};

for (const seed of SEEDS) {
  const g = makeGame();
  g.rng = makeRng(seed);
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      if (g.active === 0) {
        const rows = dirCandidates(g).map((d) => screenRow(g, d)).filter(Boolean);
        if (rows.length >= 2) {
          stat.dirScreens += 1;
          if (new Set(rows.map((r) => `${r.rent}/${r.lots}`)).size === 1) {
            stat.sameRentLots += 1;
            // 主人指出的两列：覆盖块数、最高预计收租
            const key = `${rows[0].viable}/${rows[0].best}`;
            const separable = new Set(rows.map((r) => `${r.viable}/${r.best ?? '-'}`)).size > 1;
            const arms = rows.map((r) => {
              const sim = structuredClone(g);
              chooseDir(sim, r.d);
              advance(sim);
              return { d: r.d, assets: playOut(sim) };
            });
            const bestAssets = Math.max(...arms.map((a) => a.assets));
            const worstAssets = Math.min(...arms.map((a) => a.assets));
            if (separable) {
              stat.stillSeparable += 1;
              if (bestAssets > worstAssets) stat.separableAndConsequential += 1;
              // 主人给的优先序：先比覆盖块数，再比最高估收
              const pick = rows.slice().sort((a, b) =>
                b.viable - a.viable || (b.best ?? -1) - (a.best ?? -1))[0];
              const pickArm = arms.find((a) => a.d === pick.d);
              // 主人指正：两臂终局**相同**时，「选中资产更高那一边」这句话没有意义
              // （两边一样高）。把它们从分母里剔除，并单独计数。
              if (bestAssets === worstAssets) {
                stat.ruleTies = (stat.ruleTies || 0) + 1;
              } else {
                stat.ruleJudged += 1;
                if (pickArm.assets === bestAssets) stat.ruleRight += 1;
              }
            }
            void key;
          }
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

const pct = (n, d) => (d ? `${((n / d) * 100).toFixed(1)}%` : '—');
console.log(`骰序 ${stat.seeds} 个 · 玩家回合方向屏 ${stat.dirScreens} 张`);
console.log(`① 租金+可买块数相同（T35 口径的「盲屏」）：${stat.sameRentLots} 张`);
console.log(`② 再加上「覆盖持有费块数 / 最高预计收租次数」后仍能分开两边：${stat.stillSeparable} 张`
  + `（${pct(stat.stillSeparable, stat.sameRentLots)}）`);
console.log(`③ 其中两臂终局真的不同：${stat.separableAndConsequential} 张`);
console.log(`④ 用「先比覆盖块数、再比最高估收」去选，选中**资产更高**那一边：`
  + `${stat.ruleRight}/${stat.ruleJudged}（${pct(stat.ruleRight, stat.ruleJudged)}）`
  + `；另有 ${stat.ruleTies || 0} 张两臂终局相同，已剔除（「更高」对它们没有意义）`);

const out = { probe: 'printed-clues-probe', ...stat,
  note: '只统计玩家回合；两臂都用 botPlan() 打到终局（共享后续打法，换打法结论会变，见 T37）。'
    + '「盲屏」严格指租金与可买块数相同，不是「屏面数字完全相同」——屏上还印着覆盖块数与预计收租。' };
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}

if (process.env.M12_EXPECT) {
  const fs = await import('node:fs');
  const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
  const bad = [];
  for (const k of ['seeds', 'dirScreens', 'sameRentLots', 'stillSeparable',
    'separableAndConsequential', 'ruleJudged', 'ruleRight']) {
    if (out[k] !== want[k]) bad.push(`${k}: 现在 ${out[k]}，已提交 ${want[k]}`);
  }
  if (bad.length) {
    console.error('PRINTED-CLUES DRIFT（与已提交证据不一致）:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  console.log('PRINTED-CLUES: 与已提交证据逐条一致');
}
