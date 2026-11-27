// 「离家更近」值不值？—— 主人要的对照。
//
//   node game/story/home-value-probe.mjs
//   M12_SEEDS=600 M12_OUT=game/story/home-value-probe.json node game/story/home-value-probe.mjs
//
// 主人实测（种子 7 第 3 天）：北边省 282 租、还多两块可买，南边离自家更近。他说「我会选北，
// 因为现在看不出靠近自家会带来什么」，并明确要求：**近不近这项先别包装成好处**，
// 先弄清「南边究竟要不要给玩家一个理由」。
//
// 所以这一支只做一件事：在**两边标签不同、且没有一边全占优**的屏上，把每一臂都打到终局，
// 然后看「`home`（离家更近）那一臂」相对另一边到底赢不赢。三种后续打法各算一遍
// （T37 的教训：后果依赖后续打法，不能只报一种）。
//
// 判据很硬：如果 home 那一边在几种打法下都显著更好，它才配得上「一个理由」；
// 如果它一半一半，那就该照实说「这个理由目前不成立」。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan,
  dirCandidates, previewDir, landingRent, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = process.env.M12_SEEDS
  ? Array.from({ length: Number(process.env.M12_SEEDS) }, (_, i) => i + 1)
  : [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;
const POLICIES = ['bot', 'never', 'always'];

function playOut(g, policy) {
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      const actor = g.players[g.active];
      const target = p.cell || null;
      const wants = p.type === 'buy' && target && actor.cash >= COST;
      let doBuy;
      if (policy === 'never') doBuy = g.active !== 0 ? wants : false;
      else if (policy === 'always') doBuy = !!target && actor.cash >= COST;
      else doBuy = wants;
      if (doBuy) buy(g, target.col, target.row); else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  const me = g.players[0];
  return me.bankrupt ? 0 : assetsOf(g, me);
}

function rowsOf(g) {
  const lands = g.cells.filter((c) => c.owner === 'you');
  const out = [];
  for (const d of dirCandidates(g)) {
    const pv = previewDir(g, d);
    if (!pv || pv.unknown || pv.seat === null) continue;
    const t = g.cells[pv.seat];
    out.push({
      d,
      rent: landingRent(g, pv.seat),
      lots: buyableNear(g, { ...g.players[0], seat: pv.seat }).length,
      home: lands.length
        ? Math.min(...lands.map((c) => Math.abs(c.col - t.col) + Math.abs(c.row - t.row)))
        : null,
    });
  }
  return out;
}

const stat = {
  seeds: SEEDS.length, screens: 0,
  byPolicy: {},            // 每种打法下 home 那一边的胜负统计
  examples: [],
};
for (const p of POLICIES) stat.byPolicy[p] = { homeWins: 0, otherWins: 0, ties: 0, judged: 0 };

for (const seed of SEEDS) {
  const g = makeGame();
  g.rng = makeRng(seed);
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      if (g.active === 0) {
        const rows = rowsOf(g);
        if (rows.length >= 2 && rows.every((r) => r.home !== null)) {
          const homes = rows.map((r) => r.home);
          const minHome = Math.min(...homes);
          const nearest = rows.filter((r) => r.home === minHome);
          const others = rows.filter((r) => r.home !== minHome);
          // 只在「离家最近的那一边恰好只有一个」时才算得清
          if (nearest.length === 1 && others.length >= 1) {
            const H = nearest[0];
            // 主人指出的前提：另一边在别的维度上更好（否则这屏没什么可争的）
            const other = others.slice().sort((a, b) =>
              (b.lots - a.lots) || (a.rent - b.rent))[0];
            const contested = H.lots < other.lots || H.rent > other.rent;
            if (contested) {
              stat.screens += 1;
              for (const policy of POLICIES) {
                const sim = structuredClone(g);
                chooseDir(sim, H.d); advance(sim);
                const ha = playOut(sim, policy);
                const sim2 = structuredClone(g);
                chooseDir(sim2, other.d); advance(sim2);
                const oa = playOut(sim2, policy);
                const t = stat.byPolicy[policy];
                if (ha === oa) t.ties += 1;
                else { t.judged += 1; if (ha > oa) t.homeWins += 1; else t.otherWins += 1; }
                if (policy === 'bot' && stat.examples.length < 4) {
                  stat.examples.push(
                    `第 ${g.day} 天  离家近=${H.d}(租${H.rent}/买${H.lots}/距${H.home})`
                    + ` 对 ${other.d}(租${other.rent}/买${other.lots}/距${other.home})`
                    + `  终局 ${ha} vs ${oa}`);
                }
              }
            }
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

console.log(`骰序 ${stat.seeds} 个 · 「离家最近 vs 另一边更能买地/更省租」的屏：${stat.screens} 张`);
for (const p of POLICIES) {
  const t = stat.byPolicy[p];
  const pct = t.judged ? `${((t.homeWins / t.judged) * 100).toFixed(1)}%` : '—';
  console.log(`  ${p.padEnd(7)} 离家近那边赢 ${t.homeWins}/${t.judged}（${pct}）· 另一边赢 ${t.otherWins} · 平 ${t.ties}`);
}
for (const e of stat.examples) console.log('    ' + e);

const out = { probe: 'home-value-probe', ...stat,
  note: '只统计玩家回合；只算「离家最近那一边唯一」且另一边在可买块数或付租上更好的屏。'
    + '三种后续打法各算一遍（后果依赖后续打法，见 T37）。' };
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}

if (process.env.M12_EXPECT) {
  const fs = await import('node:fs');
  const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
  const bad = [];
  if (out.screens !== want.screens) bad.push(`screens: 现在 ${out.screens}，已提交 ${want.screens}`);
  for (const k of Object.keys(out.byPolicy)) {
    for (const f of ['homeWins', 'otherWins', 'ties', 'judged']) {
      if (out.byPolicy[k][f] !== want.byPolicy[k][f]) {
        bad.push(`byPolicy.${k}.${f}: 现在 ${out.byPolicy[k][f]}，已提交 ${want.byPolicy[k][f]}`);
      }
    }
  }
  if (bad.length) {
    console.error('HOME-VALUE DRIFT（与已提交证据不一致）:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  console.log('HOME-VALUE: 与已提交证据逐条一致');
}
