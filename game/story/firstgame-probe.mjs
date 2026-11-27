// 首局体验的判据（随源，可重跑）：**决定是否真的出现、真的分得开**。
//
//   node game/story/firstgame-probe.mjs        # 写 firstgame-probe.json
//
// 为什么需要它：T20 记的「一局 60 天只有 4 次买地决策、盘面只问过 2 次方向」是判断
// 「首局有没有意义」的根据。若没有一条可重跑的判据，这就只是一段声称。
// 判据三条（都写进下面，红了就说明首局的体验指标退化了）：
//   ① 方向选择确实出现（否则玩家没有可比的选项）；
//   ② 「买不买」在停下的次数里占一定比例（否则那个决策形同虚设）；
//   ③ 用不同策略打同一颗种子，轨迹**应当不同**（现在相同 ⇒ 正是「没有选择」的证据，见 expected）。
// 本探针把现状写成**基线**，并在 JSON 里标明哪些数是「该被抬高的」。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan, buyableNear, winner } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;
const LEFT = { 东: '北', 北: '西', 西: '南', 南: '东' };
const RIGHT = { 东: '南', 南: '西', 西: '北', 北: '东' };

function play(seed, policy) {
  const g = makeGame();
  g.rng = makeRng(seed);
  const cand = {};
  const visited = [];
  let stops = 0;
  let offers = 0;
  let affordable = 0;
  let bought = 0;
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      const n = g.pendingDir.length;
      cand[n] = (cand[n] || 0) + 1;
      const p = g.players[g.active];
      const order = policy === 'bot' ? [p.facing, LEFT[p.facing], RIGHT[p.facing]]
        : policy === 'turn' ? [LEFT[p.facing], RIGHT[p.facing], p.facing]
          : g.pendingDir;
      const dir = order.find((d) => g.pendingDir.includes(d)) || g.pendingDir[0];
      chooseDir(g, dir);
      advance(g);
      continue;
    }
    if (g.phase === 'decide') {
      const me = g.players[0];
      if (g.active === 0) {
        stops++;
        visited.push(`${g.cells[me.seat].col},${g.cells[me.seat].row}`);
        const opts = buyableNear(g, { ...me, seat: me.seat });
        if (opts.length) { offers++; if (me.cash >= COST) affordable++; }
      }
      let pick = null;
      if (g.active === 0) {
        if (policy === 'none') pick = null;
        else {
          const p = botPlan(g);
          if (p.type === 'buy' && g.players[0].cash >= COST) pick = p.cell;
        }
      } else {
        const p = botPlan(g);
        if (p.type === 'buy') pick = p.cell;
      }
      if (pick) { buy(g, pick.col, pick.row); if (g.active === 0) bought++; } else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  let pingpong = 0;
  for (let i = 0; i + 2 < visited.length; i++) {
    if (visited[i] !== visited[i + 2]) continue;
    let n = 1;
    for (let j = i; j + 2 < visited.length && visited[j] === visited[j + 2]; j++) n++;
    if (n > pingpong) pingpong = n;
  }
  return { g, cand, visited, stops, offers, affordable, bought, pingpong,
    uniq: new Set(visited).size, day: g.day,
    assets: assetsOf(g, g.players[0]), win: winner(g).winners.some((w) => w.id === 'you') };
}

const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
const runs = [];
for (const seed of SEEDS) {
  const bot = play(seed, 'bot');
  const turn = play(seed, 'turn');
  const none = play(seed, 'none');
  runs.push({
    seed,
    stops: bot.stops, offers: bot.offers, affordable: bot.affordable, bought: bot.bought,
    // 同一探针里已经在跑 `none` 臂，但原先只记了它的终局资产。「买不买出现几次」**没有单一答案**，
    // 它取决于你之后怎么玩：一直买，买到现金见底后就没有买地屏了（中位 3/60）；从不买，一局
    // 能出现 20–50 次。只报一个数会让读者以为「决策稀少」是盘面的属性，其实是这一条策略的属性。
    stopsNone: none.stops, offersNone: none.offers, boughtNone: none.bought,
    distinctCells: bot.uniq, longestPingPong: bot.pingpong,
    directionChoices: Object.values(bot.cand).reduce((a, b) => a + b, 0),
    directionCandidateHist: bot.cand,
    sameTrajectoryAsTurnPolicy: JSON.stringify(bot.visited) === JSON.stringify(turn.visited),
    assetsBot: bot.assets, assetsNone: none.assets, winBot: bot.win, winNone: none.win,
  });
}

const out = {
  mode: 'firstgame-probe',
  ecorent: ECON.rent, cost: COST,
  summary: {
    medianStops: med(runs.map((r) => r.stops)),
    medianOffers: med(runs.map((r) => r.offers)),
    medianOffersNone: med(runs.map((r) => r.offersNone)),
    medianStopsNone: med(runs.map((r) => r.stopsNone)),
    medianAffordable: med(runs.map((r) => r.affordable)),
    medianDistinctCells: med(runs.map((r) => r.distinctCells)),
    medianPingPong: med(runs.map((r) => r.longestPingPong)),
    medianDirectionChoices: med(runs.map((r) => r.directionChoices)),
    seedsWherePoliciesDiffer: runs.filter((r) => !r.sameTrajectoryAsTurnPolicy).length,
    seeds: runs.length,
    leverBotMinusNone: med(runs.map((r) => r.assetsBot - r.assetsNone)),
    winsBot: runs.filter((r) => r.winBot).length,
    winsNone: runs.filter((r) => r.winNone).length,
  },
  // 这些是「该被抬高的」：本探针只给基线，不假装达标。
  targets: {
    directionChoicesPerGame: '≥ 与停下次数同一量级（现在中位 2 对 60）',
    offersShare: '≥ 30%（现在 4/60——这是「买了就买不起」那条臂；从不买臂是 24/56，别把它当同一个数）',
    policiesShouldDiffer: '不同策略必须产出不同轨迹（现在 0/12 种子有差别）',
  },
  runs,
};
await writeFile(join(HERE, 'firstgame-probe.json'), JSON.stringify(out, null, 2) + '\n');

const s = out.summary;
console.log(`一局 ${s.medianStops} 次停下 · 出现「买不买」${s.medianOffers} 次 · 其中买得起 ${s.medianAffordable} 次`);
console.log(`同一条臂若从不买：${s.medianStopsNone} 次停下、出现「买不买」${s.medianOffersNone} 次（策略换了，屏幕就换了）`);
console.log(`走过的不同格 ${s.medianDistinctCells} 个 · 最长来回弹 ${s.medianPingPong} 次 · 需要选方向的次数 ${s.medianDirectionChoices}`);
console.log(`不同策略轨迹有差别的种子：${s.seedsWherePoliciesDiffer}/${s.seeds}`);
console.log(`杠杆（机器人 - 全不买）中位 ${s.leverBotMinusNone} · 机器人胜 ${s.winsBot}/${s.seeds} · 全不买胜 ${s.winsNone}/${s.seeds}`);

// 判据：只钉「这些数还在不在」，不假装它们已经够好。数字变了就红——那正是要重新想的时候。
const fails = [];
if (!(s.medianStops >= 40)) fails.push(`停下次数太少（${s.medianStops}）`);
if (!(s.medianDirectionChoices >= 1)) fails.push('整局一次方向选择都没有（玩家完全没有选择）');
// 这两条是 T20 记的**缺口**，钉住它们是为了「变好时有人来改文档」，不是要求它们保持很差。
console.log(`\n基线（T20 记的缺口）：每局方向选择中位 ${s.medianDirectionChoices} 次；`
  + `「买不买」出现 ${s.medianOffers}/${s.medianStops} 次；${s.seeds - s.seedsWherePoliciesDiffer}/${s.seeds} 个种子上不同策略轨迹相同。`);
if (s.medianOffers === 0) fails.push('一局里「买不买」一次都没出现');
// 同一条臂若发生变化也要有人知道：这条是 buyside 交付后补上的，原先只钉了 bot 臂 3-4 次。
if (!(s.medianOffersNone >= 10)) fails.push(`从不买臂的「买不买」次数异常少（${s.medianOffersNone}）——和 bot 臂不是同一个问题了`);
if (fails.length) {
  console.log('FIRSTGAME: FAIL\n  · ' + fails.join('\n  · '));
  process.exit(1);
}
const drift = s.seedsWherePoliciesDiffer > 0;
console.log(drift
  ? `\nFIRSTGAME: ok（注意：已有 ${s.seedsWherePoliciesDiffer} 个种子上不同策略轨迹不同 —— 盘面变了，请复核 §5 T20）`
  : '\nFIRSTGAME: ok（基线一致；T20 的缺口仍在，见上）');
