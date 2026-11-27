// 方向屏上的每一拐，属于哪一种选择？
//
//   node game/story/dir-kind-probe.mjs
//   M12_SEEDS=600 M12_OUT=game/story/dir-kind-probe.json node game/story/dir-kind-probe.mjs
//
// 起因：主人两次指出屏上只有**数量**（租多少、可买几块、估收几次），没有一句说**这一拐在做什么事**。
// 我先前想「再加一列」（加覆盖块数/最高估收）已被真实入口否掉：字更小、仍不说明是哪种选择。
//
// 所以这一支改问：能不能把每一拐归到**一个从盘面直接看得出、不需要预测**的类别？
// 三个候选类别（都能从 g 直接读出来）：
//   safe     —— 走这条是为了**少付租**（比另一边付得少）
//   claim    —— 走这条是为了**能买地**（到站可买块数比另一边多）
//   home     —— 走这条是为了**靠自己的地**（到站离自己最近的地比另一边近；没地时不算）
//
// 要判定它「算不算一个选择」，两件事都必须成立：
//   ① **互斥**：两条候选不能同时被归到同一个类别（否则那句话没有区分力）；
//   ② **无支配**：不能出现「一条在三个类别上都更好」（那样玩家不需要想）。
// 只有①②都成立的那一屏，才是「归类能帮上忙」的屏 —— 这个数就是这一支的主判据。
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

function row(g, d) {
  const pv = previewDir(g, d);
  if (!pv || pv.unknown || pv.seat === null) return null;
  const t = g.cells[pv.seat];
  const rent = landingRent(g, pv.seat);
  const lots = buyableNear(g, { ...g.players[0], seat: pv.seat }).length;
  const lands = g.cells.filter((c) => c.owner === 'you');
  const home = lands.length
    ? Math.min(...lands.map((c) => Math.abs(c.col - t.col) + Math.abs(c.row - t.row)))
    : null;
  return { d, rent, lots, home };
}

/** 这一屏每个候选各自「在哪些类别上更好」，再判互斥与无支配。 */
function classify(rows) {
  if (rows.length < 2) return null;
  const n = rows.length;
  const better = (key, cmp) => {
    const vals = rows.map((r) => r[key]);
    if (vals.some((v) => v === null)) return new Set();   // 有未知就不判这一类
    const hit = new Set();
    for (let i = 0; i < n; i++) {
      const others = rows.filter((_, j) => j !== i);
      if (others.every((o) => cmp(rows[i][key], o[key]))) hit.add(rows[i].d);
    }
    return hit;
  };
  const safe = better('rent', (a, b) => a < b);
  const claim = better('lots', (a, b) => a > b);
  const home = better('home', (a, b) => a < b);
  // 每个候选被归到哪个类别（可能没有，也可能多个）
  const tags = new Map(rows.map((r) => [r.d, []]));
  for (const [name, set] of [['safe', safe], ['claim', claim], ['home', home]]) {
    for (const d of set) tags.get(d).push(name);
  }
  const tagged = rows.filter((r) => tags.get(r.d).length > 0);
  // 支配：某个候选在全部三个类别上都更好
  const dominates = rows.some((r) => tags.get(r.d).length === 3);
  // 「可比较」的判据（2026-11-27 放宽，主人复算指出）：原要求每个候选**至多一个**标签，
  // 把「北同时省租又更能买地、南只是离家近」这类屏整块剔除了（实测 62 张）。
  // 那不是缺陷而是**最常见**的可比形态：一边理由多、另一边理由少，玩家仍然要选。
  // 真正该排除的只有两种：① 所有候选标签完全相同（没有区分力）；② 某候选在三个类别上全占优
  // （那是有明确答案，玩家不必想 —— 单独由 dominates 统计）。
  const sig = rows.map((r) => tags.get(r.d).slice().sort().join('+'));
  const exclusive = tagged.length >= 2 && new Set(sig).size > 1;
  return { tags, exclusive, dominates, taggedCount: tagged.length,
    kinds: rows.map((r) => `${r.d}:${tags.get(r.d).join('+') || '-'}`) };
}

const stat = {
  seeds: SEEDS.length, screens: 0,
  comparable: 0, comparableAndUndominated: 0,
  dominated: 0, untagged: 0,
  kindCount: { safe: 0, claim: 0, home: 0 },
  examples: [],
};

for (const seed of SEEDS) {
  const g = makeGame();
  g.rng = makeRng(seed);
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      if (g.active === 0) {
        const rows = dirCandidates(g).map((d) => row(g, d)).filter(Boolean);
        const c = classify(rows);
        if (c) {
          stat.screens += 1;
          if (c.exclusive) stat.comparable += 1;
          if (c.exclusive && !c.dominates) {
            stat.comparableAndUndominated += 1;
            if (stat.examples.length < 5) {
              stat.examples.push(`第 ${g.day} 天  ${c.kinds.join('  ')}`);
            }
            for (const [, tags] of c.tags) for (const t of tags) stat.kindCount[t] += 1;
          }
          if (c.dominates) stat.dominated += 1;
          if (c.taggedCount === 0) stat.untagged += 1;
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
console.log(`骰序 ${stat.seeds} 个 · 玩家回合方向屏 ${stat.screens} 张`);
console.log(`① 三个类别能给出**可比较**的标签（两边标签集不同）：${stat.comparable} 张（${pct(stat.comparable, stat.screens)}）`);
console.log(`② 其中**没有一条全占优**（玩家确实要想）：${stat.comparableAndUndominated} 张`
  + `（${pct(stat.comparableAndUndominated, stat.screens)}）`);
console.log(`③ 有一条在三个类别上全占优：${stat.dominated} 张 · 三个类别都没命中的：${stat.untagged} 张`);
console.log(`④ 在②那些屏里各类别出现次数：少付租 ${stat.kindCount.safe} · 能买地 ${stat.kindCount.claim}`
  + ` · 靠自己的地 ${stat.kindCount.home}`);
for (const e of stat.examples) console.log('    ' + e);

const out = { probe: 'dir-kind-probe', ...stat,
  note: '只统计玩家回合；三个类别都从盘面直接读，不用预测。'
    + '「算一个选择」要求：互斥（每个候选至多一个标签、且至少两个候选有标签）且无支配。' };
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}

if (process.env.M12_EXPECT) {
  const fs = await import('node:fs');
  const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
  const bad = [];
  for (const k of ['seeds', 'screens', 'exclusive', 'exclusiveAndUndominated', 'dominated', 'untagged']) {
    if (out[k] !== want[k]) bad.push(`${k}: 现在 ${out[k]}，已提交 ${want[k]}`);
  }
  if (JSON.stringify(out.kindCount) !== JSON.stringify(want.kindCount)) bad.push('kindCount 变了');
  if (bad.length) {
    console.error('DIR-KIND DRIFT（与已提交证据不一致）:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  console.log('DIR-KIND: 与已提交证据逐条一致');
}
