// 短窗分叉：找一处「十分钟内两头兑现」的选择，而不是 60 天后才结算的统计。
//
//   TMPDIR=$(mktemp -d) node game/story/short-fork-probe.mjs
//
// 主人这一轮的要求：**直接试玩一局，五分钟内遇到分得开、也讲得清的两条路**；
// 低租 / 多一块地只是已经量过的一对尺，关键是**两头都当场兑现**。
//
// 口径先说清楚（第一版在这里错过）：`BOARD` 与骰序**都**由地址栏的 `?seed=` 决定
// （tuning.js:24 → board.js:55 → engine.js:146），而 `BOARD` 在 import 时就被钉死。
// 所以「换种子」只能是**换进程**：父进程 spawn 自己，每个种子一个子进程；子进程在 import
// 之前把 `?seed=N` 放进 `globalThis.location`。改成只换 `g.rng` 得到的是
// 「seed 1 的盘 + seed N 的骰序」—— 浏览器里打不出那张盘，那种数不能写成「seed N 的读数」。
//
// 窗口从整局截到 H 个自己的回合，只用玩家当场读得到的两个数：
//   ① 屏上「预计可收 N 次」（`stopForecast`）；② 屏上落点租金（`landingRent`）。
// 判据四条，缺一条就报缺哪条：
//   A. 分得开：两臂窗口内**实收租金**不同（实收 = 日志里真进账那笔，不是预测）。
//   B. 讲得清：屏上那个数的排序**指向**实收更多的一边。
//   C. 兑现：两臂各自都至少收过一次（差别不是「一边什么都没发生」）。
//   D. 是取舍：两臂各有赢的一项，谁都不支配谁。**一头全赢不算选择**，单列不混进结论。
//
// 两道防伪：两臂必须走满同一个窗口（一边先结束 ⇒ 差价主要是长度差，那是主人点过的
// 「57 对 4 次点击」那类伪证据）；两臂的后续打法由同一个 `botPlan()` 决定，它不看标签。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// 默认就是 README 引的那 200 个种子：**不加参数跑一次，得到的就是页面上那组数**。
// 第一版默认只跑 12 个（1,2,3,5,7,13,21,42,99,256,777,1024），于是「照着页跑一次」得到 13 个岔口、
// 与页上写的 186 对不上 —— 读的人会以为文件坏了。要小样本自测再显式给 M12_SEEDS。
const SEEDS = process.env.M12_SEEDS
  ? process.env.M12_SEEDS.split(',').map(Number).filter(Number.isFinite)
  : Array.from({ length: 200 }, (_, i) => i + 1);
const H = 10;                       // 窗口：H 个自己的回合
const AS_CHILD = process.env.M12_SEED !== undefined;

// ── 子进程：这里以下的 import 只能出现在 seed 已经写进地址栏之后 ──────────────
process.env.M12_SEED = String(process.env.M12_SEED);
const SEED = Number(process.env.M12_SEED);
globalThis.location = { search: `?seed=${SEED}` };

const { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  buyableNear, landingRent, stopForecast, previewDir } = await import('../src/engine.js');
const { ECON } = await import('../src/tuning.js');
const { LAND_FIT_SOURCE } = await import('../src/landfit.js');

const COST = ECON.landPrice + ECON.buildCost;

function clone(g) {
  const c = makeGame();
  c.cells = g.cells.map((x) => ({ ...x }));
  c.players = g.players.map((x) => ({ ...x }));
  c.rng = { ...g.rng };
  for (const k of ['day', 'turn', 'active', 'phase', 'momentum', 'lastRoll', 'pushCount', 'pushBlocked']) {
    c[k] = g[k] === undefined ? undefined : JSON.parse(JSON.stringify(g[k]));
  }
  c.pendingDir = g.pendingDir ? g.pendingDir.slice() : null;
  c.pendingBuy = g.pendingBuy ? g.pendingBuy.map((x) => c.cells.find((y) => y.col === x.col && y.row === x.row)) : null;
  c.log = g.log.slice();
  c.logIds = (g.logIds || []).slice();
  c.logSeq = g.logSeq || 0;
  c.rentTrace = g.rentTrace ? JSON.parse(JSON.stringify(g.rentTrace)) : Object.create(null);
  return c;
}

// 日志里真进账的那笔租金（玩家屏幕上读到的那一行），按「收钱的人」累计。
const RENT_IN = {
  me: /付\s.*?=\s*([\d,]+) 租金（进 你 存款）/,
  bot: /付\s.*?=\s*([\d,]+) 租金（进 对手 存款）/,
};
function rentIn(lines, who) {
  let sum = 0;
  for (const ln of lines) {
    const m = RENT_IN[who].exec(ln);
    if (m) sum += Number(m[1].replace(/,/g, ''));
  }
  return sum;
}

function runWindow(g0, seat = 0) {
  const g = g0;
  let ownTurns = 0;
  let guard = 0;
  const from = g.log.length;
  while (g.phase !== 'over' && g.day <= 60 && ownTurns < H && guard++ < 20000) {
    if (g.phase === 'idle') {
      if (g.active === seat) ownTurns += 1;
      rollDice(g); advance(g); continue;
    }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      if (p.type === 'buy' && g.players[g.active].cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g); continue;
    }
    break;
  }
  const fresh = g.log.slice(from);
  const p = g.players[seat];
  return {
    ownTurns, day: g.day,
    rentIn: rentIn(fresh, 'me'), rentOut: rentIn(fresh, 'bot'),
    cash: p.cash, deposit: p.deposit,
    lands: g.cells.filter((c) => c.owner === p.id).length,
    bankrupt: !!p.bankrupt, logLines: fresh.length,
  };
}

// 屏上给这一拐印了什么 —— 只用玩家当场读得到的量。
function screenFor(g) {
  const out = [];
  for (const d of g.pendingDir) {
    const pv = previewDir(g, d);
    if (!pv || pv.unknown || pv.seat === null) { out.push({ dir: d, unknown: true }); continue; }
    const rent = landingRent(g, pv.seat);
    const options = buyableNear(g, { ...g.players[0], seat: pv.seat });
    const left = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
    const hits = options.length
      ? Math.max(...options.map((c) => Math.round(stopForecast(g, c, { turns: left, reps: 40 }).hits)))
      : null;
    out.push({ dir: d, seat: `${g.cells[pv.seat].col},${g.cells[pv.seat].row}`,
      rent, count: options.length, hits, steps: pv.steps });
  }
  return out;
}

function playForks() {
const forks = [];
const g = makeGame();
let guard = 0;
while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
  if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
  if (g.phase === 'moving' && g.pendingDir) {
    if (g.active === 0 && g.pendingDir.length >= 2) {
      const screen = screenFor(g);
      const arms = [];
      let ok = true;
      for (const d of g.pendingDir) {
        const c = clone(g);
        const facing0 = c.players[0].facing;
        if (chooseDir(c, d) !== true || c.players[0].facing !== d || c.players[0].facing === facing0) {
          ok = false; break;
        }
        advance(c);
        arms.push({ dir: d, ...runWindow(c), screen: screen.find((x) => x.dir === d) || null });
      }
      if (ok && arms.length >= 2) {
        const maxIn = Math.max(...arms.map((a) => a.rentIn));
        const minIn = Math.min(...arms.map((a) => a.rentIn));
        forks.push({
          seed: SEED, day: g.day,
          stop: `${g.cells[g.players[0].seat].col},${g.cells[g.players[0].seat].row}`,
          arms, spread: maxIn - minIn,
          cashedOut: arms.every((a) => a.rentIn > 0),
          fullWindow: arms.every((a) => a.ownTurns >= H && !a.bankrupt),
        });
      }
    }
    chooseDir(g, botPlan(g).dir); advance(g); continue;
  }
  if (g.phase === 'decide') {
    const p = botPlan(g);
    if (p.type === 'buy' && g.players[g.active].cash >= COST) buy(g, p.cell.col, p.cell.row);
    else declineBuy(g);
    endTurn(g); continue;
  }
  break;
}
  return forks;
}

/** B. 讲得清：把屏上那个数与实收排同一个序，看方向对不对。 */
function explains(f, key) {
  const usable = f.arms.filter((a) => a.screen && !a.screen.unknown && a.screen[key] !== null);
  if (usable.length < 2) return null;
  const by = [...usable].sort((a, b) => a.screen[key] - b.screen[key]);
  const low = by[0];
  const high = by[by.length - 1];
  if (low.screen[key] === high.screen[key]) return null;
  return key === 'rent' ? low.rentIn >= high.rentIn : high.rentIn >= low.rentIn;
}

/** 两条臂在窗口结束时的「流动性」：手上有多少能立刻花的钱（现金 + 存款，两本账都能付款）。
 *  为什么要它：买地只花现金、收租进存款（engine.js:349 的三条规则），所以「收得多」与
 *  「手上钱多」可以是反的 —— 那才是屏上【流动性】/【回本】两段在说的那对代价。 */
const liquid = (a) => a.cash + a.deposit;

/** D. 是取舍：两臂各有赢的一项。三条定义都算出来，别只挑对自己有利的那条：
 *   ① 地数（lands）：多一块地被当成「赢」。
 *   ② 流动性（liquid）：窗口结束时手上钱多者赢。
 *   ③ 两项都算赢的话就是支配（一头全赢）—— 支配不算选择。 */
function dominance(f, key) {
  const [a, b] = f.arms;
  const v = key === 'liquid' ? liquid : (x) => x.lands;
  const worse = (x, y) => x.rentIn <= y.rentIn && v(x) <= v(y) &&
    (x.rentIn < y.rentIn || v(x) < v(y));
  if (worse(a, b)) return { dominated: true, winner: b.dir };
  if (worse(b, a)) return { dominated: true, winner: a.dir };
  return { dominated: false, winner: null };
}

function aggregate(perSeed) {
  const all = perSeed.flat();
  const equal = all.filter((f) => f.fullWindow);
  const cashedAll = equal.filter((f) => f.cashedOut && f.spread > 0)
    .map((f) => ({ ...f, dom: dominance(f, 'lands'), domLiquid: dominance(f, 'liquid') }))
    .sort((a, b) => b.spread - a.spread);
  // 结论按**更宽**的那条定义：只要有一项自己赢就算取舍（「收得多」对「手上钱多」）。
  const cashed = cashedAll.map((f) => ({ ...f, contested: !f.dom.dominated || !f.domLiquid.dominated }));
  const contested = cashed.filter((f) => f.contested);
  const report = {
    seeds: SEEDS,
    horizonOwnTurns: H,
    forksSeen: all.length,
    forksCashedOut: all.filter((f) => f.cashedOut).length,
    forksEqualWindow: equal.length,
    forksEqualWindowCashedOut: equal.filter((f) => f.cashedOut).length,
    forksCashedOutAndDifferent: cashed.length,
    forksContested: contested.length,
    forksDominated: cashed.length - contested.length,
    // 两条定义分别计数：lands（多一块地算赢）/ liquid（手上钱多算赢）
    dominatedByLands: cashed.filter((f) => f.dom.dominated).length,
    dominatedByLiquid: cashed.filter((f) => f.domLiquid.dominated).length,
    dominatedBy: cashed.filter((f) => f.dom.dominated)
      .map((f) => ({ seed: f.seed, day: f.day, winner: f.dom.winner })),
    // 窗口不等长的分叉单列：差价主要是长度差，不当证据用。
    truncatedForks: all.filter((f) => !f.fullWindow).map((f) => ({ seed: f.seed, day: f.day,
      arms: f.arms.map((a) => ({ dir: a.dir, ownTurns: a.ownTurns, bankrupt: a.bankrupt })) })),
    explain: { rent: { judged: 0, ok: 0 }, hits: { judged: 0, ok: 0 } },
    // 「屏上分得开」的那一小撮：两个候选的租金或最高估收不同，且两臂都兑现。
  // 这才是主人要的「分得开、也讲得清」的候选池 —— 屏上那两个数之一指向实收更多的一边才算数。
  separable: cashed.filter((f) => {
    const [a, b] = f.arms;
    const s = (x) => x.screen || {};
    return (s(a).rent !== s(b).rent) || (s(a).hits !== s(b).hits && s(a).hits !== null && s(b).hits !== null);
  }).map((f) => ({ seed: f.seed, day: f.day, stop: f.stop, spread: f.spread,
    arms: f.arms.map((a) => ({ dir: a.dir, rentIn: a.rentIn, lands: a.lands,
      cash: a.cash, deposit: a.deposit, screen: a.screen })) })),
  contestedTop: contested.slice(0, 6).map((f) => ({ seed: f.seed, day: f.day, stop: f.stop,
      spread: f.spread,
      arms: f.arms.map((a) => ({ dir: a.dir, rentIn: a.rentIn, lands: a.lands,
        cash: a.cash, deposit: a.deposit, screen: a.screen })) })),
    cashedTop: cashed.slice(0, 8).map((f) => ({ seed: f.seed, day: f.day, stop: f.stop,
      spread: f.spread, dominated: f.dom.dominated, dominatedLiquid: f.domLiquid.dominated,
      arms: f.arms.map((a) => ({ dir: a.dir, rentIn: a.rentIn, lands: a.lands,
        cash: a.cash, deposit: a.deposit, screen: a.screen })) })),
  };
  for (const f of cashed) {
    for (const key of ['rent', 'hits']) {
      const e = explains(f, key);
      if (e !== null) { report.explain[key].judged += 1; if (e) report.explain[key].ok += 1; }
    }
  }
  return report;
}
// 父进程的分发放在最后**所有声明之后**：它调用 aggregate()，而 aggregate 用到的
// 箭头函数（liquid 等）在模块体里是 const ⇒ 放在前面会踩 TDZ（第一版就这么炸的）。
if (AS_CHILD) {
  console.log(JSON.stringify(playForks()));
} else {
  const perSeed = [];
  for (const s of SEEDS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26,
    });
    if (r.status !== 0) {
      console.error(`seed ${s} failed (rc=${r.status}): ${(r.stderr || '').slice(-800)}`);
      process.exit(1);
    }
    perSeed.push(JSON.parse(r.stdout));
  }
  const rep = aggregate(perSeed);
// 这两个种子是「普通单页里真能做到」的样本（主人自己点的 189，我扫出来的 26）：
// 屏上分得开（可买 1 块 vs 2 块、估收 30 vs 29 次），两臂在同一个十回合窗口里都真收到租。
rep.playable = perSeed.flat()
  .filter((f) => f.seed === 26 || f.seed === 189)
  .map((f) => ({ seed: f.seed, day: f.day, ownTurns: f.arms.map((a) => a.ownTurns),
    rentIn: f.arms.map((a) => a.rentIn), cashedOut: f.cashedOut, fullWindow: f.fullWindow,
    screen: f.arms.map((a) => ({ dir: a.dir, rent: a.screen && a.screen.rent,
      hits: a.screen && a.screen.hits, count: a.screen && a.screen.count })) }));
// M12_EXPECT：与已提交证据逐字段对账（缺这一条，新读数漂了没人会红）。
if (process.env.M12_EXPECT) {
  const fs = await import('node:fs');
  const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
  const bad = [];
  // 先比种子清单：跑子集一定会让每个计数都「漂」，那会把真正的问题埋在一堆噪声里。
  // 要复核一份已提交证据，就必须用**同一份种子清单**重跑（清单本身也在证据里）。
  if (JSON.stringify(rep.seeds) !== JSON.stringify(want.seeds)) {
    console.error(`SHORT-FORK: 种子清单不同 —— 本次 ${rep.seeds.length} 个，证据里 ${want.seeds.length} 个。`
      + '要复核这份证据，请用证据里的那份清单重跑（M12_SEEDS=$(seq -s, 1 200)）。');
    process.exit(2);
  }
  for (const k of ['forksSeen', 'forksEqualWindow', 'forksEqualWindowCashedOut',
    'forksCashedOutAndDifferent', 'forksContested', 'forksDominated']) {
    if (rep[k] !== want[k]) bad.push(`${k}: ${rep[k]} vs ${want[k]}`);
  }
  for (const k of ['rent', 'hits']) {
    if (rep.explain[k].judged !== want.explain[k].judged) {
      bad.push(`explain.${k}.judged: ${rep.explain[k].judged} vs ${want.explain[k].judged}`);
    }
  }
  const pl = JSON.stringify(rep.playable) === JSON.stringify(want.playable);
  if (!pl) bad.push('playable: 两个可玩样本的读数变了（seed/day/ownTurns/rentIn/screen）');
  if (bad.length) {
    console.error('SHORT-FORK DRIFT（与已提交证据不一致）:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  console.log(`SHORT-FORK: 与已提交证据逐条一致（${rep.forksSeen} 个岔口 / ${rep.forksContested} 个真取舍）`);
} else {
  console.log(JSON.stringify(rep, null, 1));
}
  process.exit(0);
}
