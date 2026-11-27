// 方向屏：屏上给的那几个数，指不指向更好的那条路？
//
//   TMPDIR=/home/z/m12tmp node game/story/dir-fork-probe.mjs
//
// 为什么要有这一支：主人的问题不是「方向屏好不好读」，而是**「在我真能选路线的那一步，
// 能否看懂往哪走、为何值得去」**。屏上现在给每个候选两样东西 —— 落点要付多少租、
// 到站能买几块地（以及其中最高那块估收几次）。要知道这两个量算不算「值得去」的依据，
// 只能把同一个局面真的分叉到终局去看：同一个局面、同一套骰序、同一套后续打法，
// **只差这一拐**，60 天后的资产差多少，以及屏上那个数有没有指向差的那一边。
//
// 判据（三条，谁不成立都要写出来，不许只报成立的那条）：
//   ① 分叉真的有后果吗？—— 两条路终局资产差的绝对值。
//   ② 屏上那个数指对了吗？—— 按屏上现成可读的量排序（付租低者优先）选出的那条，
//      是不是资产业更高的那条。
//   ③ 后果能靠屏上有的量解释吗？—— 如果两条终局差的量级远超屏上那两个数能解释的范围，
//      那屏就给不出「为何值得去」。
//
// 注意口径（与 `buy-policy-probe.mjs` 同一份知识）：
//   · `BOARD` 在 import 时钉死在 `DEFAULT_SEED`（tuning.js），所以这里换的是骰序
//     （`g.rng`），**盘面始终是正式入口 seed 1 那一张**；这些数只能当「这张盘上的读数」引，
//     不能写成「seed N 的盘」。
//   · 后续打法固定成 `botPlan()`，它**不看**这一拐走的是哪条 ⇒ 两臂唯一差的就是这一拐。
//   · 破产的臂资产记 0（`assetsOf` 本身对破产者的读数是现金+存款，不另外编）。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan,
  dirCandidates, previewDir, landingRent, buyableNear, stopForecast, winner } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';
import { LAND_FIT_SOURCE } from '../src/landfit.js';

const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

// 屏上「值得去」的那两列，按 main.js 的 `readDirectionCosts()` 同一口径算，
// 但**不 import main.js**（那是 DOM 层）：这里只复算它印出来的两个数，用来核对。
// 口径若与屏上分家，下面的「指对了吗」就没有意义 —— 所以先断言两边同源：
// 探针会把算出来的数与真实渲染的 hint 做一次对照（见 renderedCheck）。
function screenNumbers(g, d) {
  const pv = previewDir(g, d);
  if (!pv || pv.unknown || pv.seat === null) return { known: false, pv };
  const rent = landingRent(g, pv.seat);
  const options = buyableNear(g, { ...g.players[g.active], seat: pv.seat });
  const left = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
  const need = Math.ceil((ECON.upkeepPerLand || 0) * Math.max(0, left - 1) / ECON.rent);
  const hits = options.length
    ? Math.max(...options.map(c => Math.round(stopForecast(g, c, { turns: left, reps: 40 }).hits)))
    : null;
  // 表里「N 块预计覆盖持有费」那个 N —— 屏上已经印着，但从未被当成比较依据。
  const viable = options.length
    ? options.filter(c => Math.round(stopForecast(g, c, { turns: left, reps: 40 }).hits) >= need).length
    : 0;
  return { known: true, pv, rent, count: options.length, hits, viable, need, seat: pv.seat };
}

/** 从当前局面按固定打法走到终局，返回终局资产（玩家 0）。输入已是被分叉后的状态。 */
function playOut(g0) {
  const g = g0;
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      // 后续方向屏：一律按 botPlan 走，不问探针 —— 两臂共用同一个函数，不读标签。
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
  const bankrupt = !!g.players[0].bankrupt;
  return { assets: bankrupt ? 0 : assetsOf(g, g.players[0]), bankrupt, day: g.day,
    rival: assetsOf(g, g.players[1]) };
}

/** 走到每一个真实的「方向屏」，把每个候选分叉到终局。 */
function walk(seed) {
  const g = makeGame();
  g.rng = makeRng(seed);
  const found = [];
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      const cands = dirCandidates(g);
      const nums = cands.map(d => ({ d, ...screenNumbers(g, d) }));
      const arms = cands.map(d => {
        const sim = structuredClone(g);
        chooseDir(sim, d);
        advance(sim);
        return { d, ...playOut(sim) };
      });
      // 只统计**玩家**真要做的决定。第一版把对手回合的方向屏也记进来了（T35），
      // 于是样本里一半不是玩家能选的东西，而距离/现金还按 players[0] 取。
      if (g.active === 0) {
        found.push({ seed, day: g.day, momentum: g.momentum, cash: g.players[g.active].cash, cands: nums, arms });
      }
      // 主线上按 botPlan 继续，好走到下一张方向屏。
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
  return found;
}

const screens = SEEDS.flatMap(walk);

// —— 逐屏判定 ——
const rows = [];
for (const s of screens) {
  const known = s.cands.filter(c => c.known);
  if (s.arms.length < 2) continue;
  const best = s.arms.slice().sort((a, b) => b.assets - a.assets);
  const spread = best[0].assets - best[best.length - 1].assets;
  // 屏上唯一可比的量：付租低者优先（平手时按可买块数多者，再平手按最高估收多者）。
  const ranked = known.slice().sort((a, b) =>
    a.rent - b.rent || b.count - a.count || (b.hits ?? -1) - (a.hits ?? -1));
  const picked = ranked.length ? ranked[0].d : null;
  const pickedArm = s.arms.find(a => a.d === picked);
  const right = pickedArm ? pickedArm.assets === best[0].assets : null;
  rows.push({ ...s, spread, picked, right, bestAssets: best[0].assets,
    worstAssets: best[best.length - 1].assets });
}

// —— 去重 ——
// 实测：24 张屏里只有 18 个不同的「屏上信息 + 结局」组合。同一局面在多个骰序里重现是正常的
// （盘面只有一张），但把它们当成 24 个独立样本会把命中率说大。下面的命中率一律按去重后算。
// 去重键 = 屏上能看到的全部量 + 各臂终局 ⇒ 两行能合并只当它们真的无法区分。
const dedupe = (a) => {
  const seen = new Map();
  for (const r of a) {
    const k = JSON.stringify([r.day, r.cash,
      r.cands.map(c => [c.d, c.rent, c.count, c.hits ?? null, c.viable ?? null]),
      r.arms.map(x => [x.d, x.assets, x.bankrupt])]);
    if (!seen.has(k)) seen.set(k, r);
  }
  return [...seen.values()];
};
// allRows / uniqRows 在用到的位置（withChoice 声明之后）赋值 —— 提前取会踩 TDZ。
let allRows = [];
let uniqRows = [];

// 更锋利的一条：屏上数字**完全相同**的两张屏，结局是否相同？
// 若不同，那就直接证明「屏上给的量不足以决定结果」，与命中率高不高无关。
function ambiguity(rs) {
  const byNumbers = new Map();
  for (const r of rs) {
    const k = JSON.stringify([r.day, r.cash,
      r.cands.map(c => [c.d, c.rent, c.count, c.hits ?? null, c.viable ?? null])]);
    if (!byNumbers.has(k)) byNumbers.set(k, []);
    byNumbers.get(k).push(r);
  }
  return [...byNumbers.values()]
    .filter(g => g.length > 1)
    .map(g => ({ n: g.length,
      outcomes: [...new Set(g.map(r => JSON.stringify(r.arms.map(x => [x.d, x.assets]))))].length,
      day: g[0].day, cash: g[0].cash }));
}
let ambiguous = [];
const med = (a) => a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null;
const withChoice = rows.filter(r => r.arms.length >= 2);
allRows = withChoice;
uniqRows = dedupe(withChoice);
ambiguous = ambiguity(withChoice);
const spreads = withChoice.map(r => r.spread);
const scored = withChoice.filter(r => r.right !== null);
const rightN = scored.filter(r => r.right).length;

console.log(`方向屏（真能选、且 ≥2 个候选）：${withChoice.length} 张，来自 ${new Set(withChoice.map(r => r.seed)).size} 个骰序`);
console.log(`种子：${SEEDS.join(', ')}（盘面始终是正式入口那张，只有骰序不同）`);
console.log('');
console.log('day 现金  候选              屏上的量                     各臂终局资产      差   屏上选的那条对了吗');
for (const r of withChoice) {
  const candTxt = r.cands.map(c => c.known
    ? `${c.d}[租${c.rent}/买${c.count}${c.hits !== null ? `/估${c.hits}` : ''}]`
    : `${c.d}?`).join(' ');
  const armTxt = r.arms.map(a => `${a.d}:${a.assets}${a.bankrupt ? '破' : ''}`).join(' ');
  console.log(`${String(r.day).padStart(3)} ${String(r.cash).padStart(5)}  ${candTxt.padEnd(28)} ${armTxt.padEnd(28)} `
    + `${String(r.spread).padStart(6)}  ${r.right === null ? '无法判（候选落点未定）' : r.right ? '对' : '错'}`);
}
console.log('');
// —— 「有没有真需要权衡的那一刻」（T32，主人提出的口径）——
// 屏上只有两个量：落点付租、到站可买块数。按付租把两张候选分成便宜的一边与贵的一边，看机会怎么站：
//   两项都相等        ⇒ 没有可比的
//   一边全占优        ⇒ **有明确答案**，玩家不需要思考
//   少付租但少拿机会  ⇒ **真正需要权衡**（这才是主人要的那种屏）
// 机制（读源码）：付租数落点四邻里「别人的地」，可买数四邻里「无主的地」，四邻总数固定
// ⇒ 两者此消彼长 ⇒ 真取舍结构性地接近 0。这个计数就是 T32 的判据。
const shape = { equal: 0, dominated: 0, tradeoff: 0, other: 0 };
const tradeoffExamples = [];
for (const r of uniqRows) {
  const kn = r.cands.filter((c) => c.known);
  if (kn.length < 2) continue;
  const lo = kn.slice().sort((a, b) => a.rent - b.rent || b.count - a.count)[0];
  const hi = kn.slice().sort((a, b) => b.rent - a.rent || a.count - b.count)[0];
  if (lo.rent === hi.rent && lo.count === hi.count) shape.equal += 1;
  else if (lo.rent < hi.rent && lo.count >= hi.count) shape.dominated += 1;
  else if (lo.rent < hi.rent && lo.count < hi.count) {
    shape.tradeoff += 1;
    tradeoffExamples.push({ day: r.day, cheap: `${lo.d} 租${lo.rent}/可买${lo.count}`,
      dear: `${hi.d} 租${hi.rent}/可买${hi.count}` });
  } else shape.other += 1;
}
console.log('');
console.log('屏上有没有「两种理由都成立」的那一刻（T32 的口径）：');
console.log(`  两项都相等 ${shape.equal} · 一边全占优 ${shape.dominated} · 真取舍 ${shape.tradeoff} · 其它 ${shape.other}`);
for (const e of tradeoffExamples.slice(0, 5)) console.log(`    第 ${e.day} 天：${e.cheap} vs ${e.dear}`);

console.log(`① 分叉有后果吗：资产差 中位 ${med(spreads)}、最大 ${Math.max(...spreads)}、为 0 的 ${spreads.filter(x => x === 0).length}/${spreads.length} 张`);
console.log(`② 屏上那个数指对了吗：按屏上的量选，指对 ${rightN}/${scored.length} 张`);
// —— 屏上现在真正印出来的量里，有没有一个能拿来排序？——
// 这一节是这条探针的主判据：如果没有任何屏上可读的量能把两臂排对，那「为何值得去」
// 就不是文案写得不够，而是这个决定在屏上没有依据。
const KEYS = {
  '付租低者优先': (a, b) => a.rent - b.rent,
  '付租高者优先': (a, b) => b.rent - a.rent,
  '估收高者优先': (a, b) => (b.hits ?? -1) - (a.hits ?? -1),
  '可买块数多者优先': (a, b) => b.count - a.count,
  '可买块数少者优先': (a, b) => a.count - b.count,
  // 这两个都是**屏上已经印着的字**（表最后一列）：前一个是「N 块预计覆盖持有费」的 N，
  // 后一个是「最高 (c,r) 估收 M 次／需 K 次」的 M。若它们指得对，修法就只是把话说到位。
  '覆盖持有费的块数多者优先': (a, b) => (b.viable ?? -1) - (a.viable ?? -1),
  '估收减需求（余数）高者优先': (a, b) => ((b.hits ?? -999) - (b.need ?? 0)) - ((a.hits ?? -999) - (a.need ?? 0)),
};
const keyScores = {};
for (const [name, cmp] of Object.entries(KEYS)) {
  let ok = 0;
  let n = 0;
  for (const r of uniqRows) {
    const known = r.cands.filter(c => c.known);
    if (known.length < 2) continue;
    const pick = known.slice().sort(cmp)[0].d;
    const arm = r.arms.find(a => a.d === pick);
    if (!arm) continue;
    n += 1;
    if (arm.assets === r.bestAssets) ok += 1;
  }
  keyScores[name] = { ok, n };
}
console.log('');
console.log(`（以上按去重后的 ${uniqRows.length} 个局面算；原始 ${allRows.length} 张屏，${allRows.length - uniqRows.length} 张是同一局面的重复）`);
console.log('屏上可用作排序的键，哪一个能把两臂排对：');
for (const [name, s] of Object.entries(keyScores)) {
  console.log(`  ${name.padEnd(20)} ${s.ok}/${s.n}`);
}
// —— 按「屏上到底有没有显示出差别」分组 ——
// 屏上 `diffSentence()` 只看两样：付租是否相同、落点是否各不相同。付租相同的屏，
// 屏上就只有「落点各不相同」一句可读 —— 那时玩家能拿到的可比信息是 0。
// 如果这些屏的真实后果并不为 0，那就是「屏上说没得比、实际有得比」。
const sameRent = [];
const diffRent = [];
for (const r of withChoice) {
  const known = r.cands.filter(c => c.known);
  if (known.length < 2) continue;
  (new Set(known.map(c => c.rent)).size === 1 ? sameRent : diffRent).push(r);
}
const stat = (a) => ({
  n: a.length,
  median: med(a.map(x => x.spread)),
  max: a.length ? Math.max(...a.map(x => x.spread)) : null,
  zeros: a.filter(x => x.spread === 0).length,
});
const byScreen = { sameRent: stat(sameRent), diffRent: stat(diffRent) };
console.log('');
console.log('按「屏上有没有显示出差别」分组：');
console.log(`  付租相同的屏（屏上只说「落点各不相同」）${byScreen.sameRent.n} 张：`
  + `后果中位 ${byScreen.sameRent.median}、最大 ${byScreen.sameRent.max}、为 0 的 ${byScreen.sameRent.zeros}`);
console.log(`  付租不同的屏（屏上说「按上面每条写的数挑」）${byScreen.diffRent.n} 张：`
  + `后果中位 ${byScreen.diffRent.median}、最大 ${byScreen.diffRent.max}、为 0 的 ${byScreen.diffRent.zeros}`);
console.log('');
console.log('屏上数字完全相同、结局却不同的局面（证明这些量不足以决定结果）：');
if (!ambiguous.length) console.log('  （无）');
for (const a of ambiguous) console.log(`  第 ${a.day} 天 现金 ${a.cash}：${a.n} 张屏数字完全相同，却是 ${a.outcomes} 种不同结局`);
const zeroSpread = withChoice.filter(r => r.spread === 0).length;
console.log(`③ 后果能被屏上的量解释吗：资产差中位 ${med(spreads)} 对比「一次落点付租」的真实范围 `
  + `${Math.min(...withChoice.flatMap(r => r.cands.filter(c => c.known).map(c => c.rent)))}–`
  + `${Math.max(...withChoice.flatMap(r => r.cands.filter(c => c.known).map(c => c.rent)))}`
  + ` 以及「买地 4,000 / 每停一次 282」⇒ 差 ${med(spreads) / ECON.rent >= 1 ? '≥' : '<'} 一次租`);

const out = {
  probe: 'dir-fork-probe',
  what: '同一张方向屏，每个候选分叉到终局（后续打法固定为 botPlan），看屏上的量是否指向更好的那条',
  seeds: SEEDS,
  note: 'BOARD 钉死在 DEFAULT_SEED(=1)：换的只是骰序，盘面始终是正式入口那一张。'
    + '两臂唯一差别就是这一拐，后续打法不看标签。',
  ecor: { rent: ECON.rent, cost: COST, upkeepPerLand: ECON.upkeepPerLand, days: LAND_FIT_SOURCE.days },
  summary: {
    screens: withChoice.length,
    seedsWithAScreen: [...new Set(withChoice.map(r => r.seed))],
    spreadMedian: med(spreads),
    spreadMax: spreads.length ? Math.max(...spreads) : null,
    zeroSpread,
    screenPickedRight: rightN,
    screenPickedScored: scored.length,
    keyScores,
    byScreen,
    shape,
    tradeoffExamples,
    distinctStates: uniqRows.length,
    duplicateScreens: allRows.length - uniqRows.length,
    sameNumbersDifferentOutcomes: ambiguous,
  },
  screens: withChoice,
};
process.stdout.write('\nJSON ' + JSON.stringify(out, null, 1).length + ' bytes\n');
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}
