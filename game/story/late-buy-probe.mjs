// 晚期还有没有「买地」这个选择？—— 纯引擎，秒级，可复跑。
//
//   node game/story/late-buy-probe.mjs            # 60 个种子
//   M12_SEEDS=300 node game/story/late-buy-probe.mjs
//
// 为什么需要它：实玩 seed 1 一局到结算，第 5 天之后现金恒 80、存款涨到 5,322，而一块地 4,000；
// 屏幕每天都给「抵押 — 拿 2,000 现金」。押一块后现金 2,080，**仍然买不起**；押两块才够。
// 所以「晚期的现金管理」到底是不是一个真选择，取决于一件事：
//   有没有哪天「押掉 k 块之后，现金够买一块，并且脚下四邻真有无主地」？
// 如果没有，那么押与不押就只是「让存款长得快一点还是慢一点」，不是买卖决策。
//
// 口径（和屏上同一把尺，全部取自引擎，不另算一套）：
//   · 一块地价 = ECON.landPrice + ECON.buildCost
//   · 一块能押出 = round(landValue() × MORTGAGE_RATE)（`landValue()` 含建造费，
//     所以不能像第一版那样在地价上乘比率 —— 那会得到 1,500，而屏上写 2,000）
//   · 「无主地」= `buyableNear()`，与买地屏同一个函数
//   · 抵押中的地不能再押 = `mortgageableOwned()`
//
// 打法与普通局一致：闲屏掷骰、岔口取第一个候选、买得起就买第一块、不买就结束。
// 这个打法**从不抵押**，所以下面的计数是「这个打法下出现过多少次可押够买的屏」，
// 不是「最优打法会不会押」。要量后者得另开一条臂（见 M12_MORTGAGE 在 seed-replay 里的用法）。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn,
  buyableNear, mortgageableOwned, landValue, MORTGAGE_RATE } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const COST = ECON.landPrice + ECON.buildCost;
const AMOUNT = Math.round(landValue() * MORTGAGE_RATE);
const SEEDS = Array.from({ length: Number(process.env.M12_SEEDS || 60) }, (_, i) => i + 1);

function play(seed) {
  const g = makeGame();
  g.rng = makeRng(seed);
  let guard = 0;
  const row = { seed, decide: 0, buyable: 0, affordable: 0, buyableButBroke: 0, reachedByMortgage: 0, days: [] };
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 80000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, g.pendingDir[0]); advance(g); continue; }
    if (g.phase === 'decide') {
      row.decide++;
      const me = g.players[0];
      const opts = buyableNear(g, me);
      if (opts.length) {
        row.buyable++;
        if (me.cash >= COST) row.affordable++;
        else {
          row.buyableButBroke++;
          // 押 k 块能不能凑够？这是「晚期还有没有买地决定」的关键一问。
          const can = mortgageableOwned(g, me).length;
          for (let k = 1; k <= can; k++) {
            if (me.cash + k * AMOUNT >= COST) { row.reachedByMortgage++; row.days.push(g.day); break; }
          }
        }
      }
      if (opts.length && me.cash >= COST) { buy(g, opts[0].col, opts[0].row); endTurn(g); continue; }
      declineBuy(g);
      endTurn(g);
      continue;
    }
    endTurn(g);
  }
  row.endDay = g.day;
  row.assets = g.players[0].bankrupt ? 0 : undefined;
  return row;
}

const rows = SEEDS.map(play);
const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
const out = {
  mode: 'late-buy-probe',
  seeds: SEEDS.length,
  lotCost: COST,
  mortgagePerLot: AMOUNT,
  lotsNeededToAfford: Math.ceil(COST / AMOUNT),
  decideScreens: sum('decide'),
  screensWithBuyable: sum('buyable'),
  screensAffordableNow: sum('affordable'),
  screensBuyableButBroke: sum('buyableButBroke'),
  screensReachableByMortgaging: sum('reachedByMortgage'),
  seedsWithAnyReachable: rows.filter((r) => r.reachedByMortgage > 0).length,
};
console.log(JSON.stringify(out, null, 1));

// 判据：如果「买得起」与「四邻有无主地」从不重合，晚期就没有买地决定。
// 这一支把它写成会红的判断，而不是一句跑完就忘的读数。
const ok = out.screensReachableByMortgaging === 0
  ? out.screensBuyableButBroke === 0   // 零可押够 ⇒ 必须本来就没有「可买但买不起」的屏
  : true;
if (!ok) {
  console.error(`FAIL: ${out.screensBuyableButBroke} 屏可买但买不起，却一屏也押不够 —— 计数自相矛盾`);
  process.exit(1);
}
if (out.screensReachableByMortgaging > 0) {
  console.log(`（有 ${out.screensReachableByMortgaging} 屏可以靠抵押凑够：晚期这条路存在）`);
} else {
  console.log(`（0 屏：押 ${out.lotsNeededToAfford} 块才够 ${COST}，而这些屏的现金连押满都不够 —— `
    + '晚期的抵押不改变「买不买得起」）');
}
