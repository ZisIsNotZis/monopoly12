// 快进（tape）：把「这一屏之后没有任何按键能改变结果」的那一段，用**真引擎**跑过去。
//
// 为什么要它：实测（`.scratch/late/late-vacant.mjs`，12 种子整局）第 5 天之后
// 玩家每局停在同样的两格上来回、55 张决定屏里 522/550 张四邻里一块无主地都没有，
// 抵押键凑不出任何买地；面板上每天仍是同一屏。那不是游戏，是要人点 55 次。
//
// 它不是一个新规则：走的是 `rollDice()`＋`advance()`＋`botPlan()`，与玩家逐下点击**同一条**路、
// 同一串骰子。判据只有一条：**遇到任何能改变结果的按键就停**（`liveChoice()`），
// 停下来的那一屏交还给玩家，什么都不替玩家选。
//
// 停的条件（任一）：
//   · 买地窗口里有一块无主地，现金够             —— 买/不买会改结果
//   · 押 k 块之后够买那块地                      —— 先押后买会改结果
//   · 这一停的租两本账都付不出，押一块能付       —— 押不押会改结果（破产边界）
//   · 岔口那一屏被规则问到了                     —— 留/走会改结果
//   · 方向有两个以上候选                         —— 往哪拐会改结果
// 只会因为「没得选」而前进；任何一条命中就原样停下。
import {
  rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  mortgageableOwned, landValue, MORTGAGE_RATE, landingRent, upkeepDue,
} from './engine.js';
import { ECON, RULES, ROAD_COLLAPSE_TRIAL, RENT_OVERRIDE } from './tuning.js';
// 岔口那一次提问必须与玩家手点走**同一条**上膛路径（`rollPlayer()` 里 rollDice 之后那一下），
// 否则快进会把本该问人的岔口直接走过去 —— 那是替玩家做了决定。
import { armForkAsk } from './forkask.js';

/** 快进只对**普通入口**开放：试验盘（推挤/合成/挖/塌路/改租金）各有自己的判据，不叠加。 */
export const TAPE_ON = !ROAD_COLLAPSE_TRIAL && RENT_OVERRIDE === null
  && !RULES.pushable && !RULES.merge && !RULES.dig;

const lotCost = () => ECON.landPrice + ECON.buildCost;
const pledgeValue = () => Math.round(landValue() * MORTGAGE_RATE);

/** 这一停的租两本账都付不出、而押地能付 ⇒ 这是「活命」决定（与买地窗口无关）。
 *  口径与引擎同一顺序：先现金、再存款；一块能押出 `pledgeValue()`。 */
export function rentRescue(g, p) {
  if (!p || p.bankrupt) return false;
  const rent = landingRent(g, p.seat);
  if (rent <= 0) return false;
  const have = p.cash + p.deposit;
  if (rent <= have) return false;
  const free = mortgageableOwned(g, p).length;
  if (!free) return false;
  const amount = pledgeValue();
  for (let k = 1; k <= free; k++) if (have + k * amount >= rent) return true;
  return false;
}

/** 「现在押一块地」会影响什么？返回 'buy' / 'rent' / 'upkeep' / null。
 *  界面与快进共用这一个函数：屏上不留按了不改变结果的键，快进也只在这几件事面前停。
 *  口径全部取自引擎（`mortgageableOwned()` / `landingRent()` / `upkeepDue()`），不另算一套。 */
export function pledgePurpose(g, p) {
  if (!p || p.bankrupt) return null;
  const free = mortgageableOwned(g, p).length;
  if (!free) return null;
  const cost = lotCost();
  const amount = pledgeValue();
  const have = p.cash + p.deposit;
  if (g.phase === 'decide') {
    const win = g.pendingBuy;
    const vac = win && win.length ? win : [];
    if (vac.length) {
      let k = 0;
      while (k <= free && p.cash + k * amount < cost) k++;
      if (k <= free) return 'buy';
    }
    // 活命优先于买地：付不出这一停的租时，押地首先是为了活下去。
    if (rentRescue(g, p)) return 'rent';
    return null;
  }
  if (g.phase === 'idle') {
    // 掷骰那一刻就扣维持费（`rollDice()` 里），两本账都不够就破产。
    // 押 k 块之后要付的是 (持有 − k) × 单价，付完手里是 cash + k×额 —— 按引擎的真实顺序算。
    const due = upkeepDue(g, p);
    if (due <= have) return null;
    const unit = ECON.upkeepPerLand || 0;
    const lots = g.cells.filter((c) => c.owner === p.id && !c.mortgaged).length;
    for (let k = 1; k <= free; k++) {
      if (have + k * amount >= Math.max(0, lots - k) * unit) return 'upkeep';
    }
  }
  return null;
}

/** 玩家答过的「不买」：`Map<'col,row', 'short' | 'cash'>`，值 = 他按下那一屏上现金够不够。
 *  两套口径都要收：`Map` 是现在界面的口径（带这一位），`Set`/数组按旧口径收
 *  （当作「当时现金买不起」）。不留两条判据，只有这一处换算。 */
export function declineMarks(declined) {
  if (!declined) return new Map();
  if (declined instanceof Map) return declined;
  const out = new Map();
  for (const k of declined) out.set(k, 'short');
  return out;
}

/** 买下这一块会怎样？用的是屏上那句警告**同一把尺**（`main.js` 的 `diesThisStop` /
 *  `cannotPayOneRent`，两处同源：`potAfter = 现金 + 存款 − 地价−建费`，对比这一停的租与一次租）：
 *    'dies'    —— 买完两本账付不出这一停的租（屏上写「买下这一下就当场破产」）
 *    'no-rent' —— 买完连一次租都付不出（屏上写「连一次租 N 都付不出」）
 *    'ok'      —— 买下撑得住（屏上写「能再付 N 次租」）
 *  为什么要它：主人在 2026-11-29 指出的边界 —— 同一块 4,000 的地、同一笔 282 的租，
 *  手里 4,100 买下会破产、4,500 买下能活。两次都「现金够」，但那**不是同一笔买卖**：
 *  玩家在有 4,100 时说「不买」，答的是「别去送死」，不是「这块地我不要」。
 *  所以「现金够不够」不能当他这句回答一直成立的证据；要比的是**买下的后果**有没有变。 */
export function buySink(g, p = g.players[0]) {
  if (!p) return 'dies';
  const potAfter = p.cash + p.deposit - lotCost();
  const stopRent = landingRent(g, p.seat);
  if (potAfter < stopRent) return 'dies';
  if (potAfter < ECON.rent) return 'no-rent';
  return 'ok';
}

/** 这一屏按「不买」时该记成哪一种答案：就是此刻买下的后果（`buySink()`）。
 *  现金买不起的那种另记 'short' —— 它带的是另一道门（现金够了就重新问，见 `liveChoice()`）。 */
export function declineMark(g) {
  const p = g.players[0];
  if (!p || p.cash < lotCost()) return 'short';
  return buySink(g, p);
}

/** 玩家给过的这个答案，在**现在这张屏**上还算不算数。界面与快进共用这一个判据（不另算一套）：
 *   · 'short'（当时买不起）：现金买得起时必须重新问 —— 那是另一个决定（seed 77 的边界）。
 *   · 其余：只有「买下的后果」与当时一字不差才算同一个回答。
 *     后果变了（4,100 会死 → 4,500 能活，或反过来），就不是他答过的那笔买卖，交还给他。 */
export function declineHolds(g, mark, p = g.players[0]) {
  if (!mark || !p) return false;
  if (mark === 'short') return p.cash < lotCost();
  return mark === buySink(g, p);
}

/** 这一屏上有没有「按下去会改变结果」的键。有就返回那条原因，没有返回 null。
 *  口径与屏上同一把尺（`pledgePurpose()` / `mortgageableOwned()` / `landingRent()`），不另算一套。 */
export function liveChoice(g, declined = null) {
  const p = g.players[0];
  if (!p || p.bankrupt || g.active !== 0) return null;
  // 「不买」要不要继续算数，取决于**买下的后果**有没有变 —— 不是「现金够不够」：
  //   · 'short'（当时买不起）：他拒绝的是要靠押地才凑得出的买卖；现金一旦够了就必须重新问
  //     （seed 77 的边界：不分数值地带下去，快进会替玩家拒掉一块后来 4,000 现金买得起的地，
  //     终局 6,210→5,928）。
  //   · 其余：只有「买下会怎样」与当时一字不差，才算他答过的那笔买卖。主人在 2026-11-29 指出的
  //     边界：同一块 4,000 的地、同一笔 282 的租，手里 4,100 买下当场破产、4,500 买下能活 ——
  //     两次都「现金够」，但不是同一笔买卖，不能拿前一个「不买」替后一个作证。
  //     这一位同时是「一路都说不要」的玩家唯一的出口
  //     （`.scratch/late/decliner-census.mjs`：不记这一位时 seed 13 一局 123 次点击、一次快进键都没有）。
  const marks = declineMarks(declined);
  const allDeclined = (() => {
    if (!marks.size) return false;
    const win = g.pendingBuy || [];
    if (!win.length) return false;
    return win.every((c) => {
      const mark = marks.get(`${c.col},${c.row}`);
      if (!mark) return false;
      return declineHolds(g, mark, p);
    });
  })();
  if (g.phase === 'decide') {
    // 先看**活命**那一件事：这一停的租两本账都付不出、押一块能付 ⇒ 这是一个新决定，
    // 与「买不买那块地」无关，答过的「不买」绝不能把它一起咽掉。
    // 独立复跑（2026-11-29）抓到的真缺陷：玩家早先对旁边地块按过不买，后来停回这里
    // 付不出 282、押一块能活 —— 快进带着旧的「不买」把这条救命路也跳过了，直接破产。
    // 注意不能只问 `pledgePurpose()`：它在买地窗口开着时会先答 'buy'（押地是为了买），
    // 于是「活命」这一层被盖住。这里单独算一次，与窗口无关。
    if (rentRescue(g, p)) return 'pledge-for-rent';
    if (allDeclined) return null;
    const vac = g.pendingBuy && g.pendingBuy.length ? g.pendingBuy : [];
    if (vac.length && p.cash >= lotCost()) return 'buy';
    // 只剩「押地凑钱买」这一种可能了（活命已经排除在上面）。
    if (vac.length && pledgePurpose(g, p) === 'buy') return 'pledge-then-buy';
    return null;
  }
  if (g.phase === 'idle') {
    // 掷骰前的抵押只有一个后果：维持费付不出时靠它救下来。
    return pledgePurpose(g, p) === 'upkeep' ? 'pledge-for-upkeep' : null;
  }
  if (g.phase === 'moving') {
    if (g.forkAsked) return 'fork';
    if (g.pendingDir && g.pendingDir.length > 1) return 'dir';
  }
  return null;
}

/** 从当前局面往前跑，直到结算或遇到第一张「有真按键」的屏。
 *
 *  原地推进（与玩家逐下点击同一条路），返回这一段到底做了什么：
 *    { stop: 'over' }                   —— 走到了结算
 *    { stop: 'live', why, day }         —— 停在那一屏，玩家接着玩
 *    { stop: 'cap' }                    —— 守卫上限（理论上到不了）
 *  `declined` = 玩家在这张屏上答过不买的那些地（`Map<'col,row','short'|'cash'>`，
 *  见 `declineMarks()`）；只对这几块生效，`Set`/数组按旧的「买不起」口径收。
 *  `days` 是这一次跨过的天数，`receipts` 是逐天的账（给回执用，不写进日志）。
 */
export function tapeForward(g, { cap = 4000, leadRoll = false, declined = null } = {}) {
  const carried = declineMarks(declined);
  const liveForTape = (gg) => liveChoice(gg, carried);
  const startDay = g.day;
  const startCash = g.players[0].cash;
  const startDeposit = g.players[0].deposit;
  const startLog = g.log.length;
  let steps = 0;
  while (steps++ < cap) {
    if (g.phase === 'over') break;
    if (g.active === 0 && g.phase !== 'over') {
      const live = liveForTape(g);
      if (live) return { stop: 'live', why: live, day: g.day, steps, startDay, startCash, startDeposit, startLog };
      // `leadRoll`：从走完之后的决定屏上起跑时，先把这一回合结束、再掷下一掷 ——
      // 与玩家按「结束并掷骰」的那条路一致。买/不买屏上的「结束回合」本来也会立刻再掷，
      // 所以这里不多走一步，只把「玩家本来一定会按的那一下」让快进代按。
      if (leadRoll && g.phase === 'decide') {
        // 玩家在这一屏上会按的是「结束回合/结束并掷骰」（`finishPlayerTurn()` → `endTurn()`），
        // 它**不写**「你 没有买地」。这里不能多调 `declineBuy()`：
        // 它只做两件事 —— 把 `pendingBuy` 置空（`endTurn()` 本来也会）与写那行日志。
        // 独立复核 2026-11-29 实测：多调一次会让快进比逐下点击多写 2 行日志（seed 1 的 D44/D46），
        // 而键上写着「日志一行不少」，读者会以为两支的日志该逐字一样。
        endTurn(g);
        leadRoll = false;
        continue;
      }
    }
    if (g.phase === 'idle') {
      rollDice(g);
      // 与 `rollPlayer()` 同一个上膛点：玩家那一掷之后岔口该问就问，快进不许替人答。
      if (g.active === 0) armForkAsk(g);
      advance(g);
      continue;
    }
    if (g.phase === 'moving' && g.pendingDir) {
      // 到这里只可能是「唯一候选」或对手的回合；方向选择已经被 `liveChoice()` 挡住。
      const plan = botPlan(g);
      if (plan.type === 'dir') { chooseDir(g, plan.dir); advance(g); continue; }
      advance(g); continue;
    }
    if (g.phase === 'decide') {
      // **不替玩家买地**：`botPlan()` 是给对手用的，在玩家屏上调用就是替人做决定。
      const p = g.players[0];
      if (g.active === 0) {
        // 玩家自己的屏：到这里只可能是「他已经答过不买」或「本来就没按键」。
        // 他要按的是哪一个键，取决于**这一屏有没有买地窗口**（与 `renderActions()` 同一判据）：
        //   · 有窗口 ⇒ 他会按「不买」，而那一下会调 `declineBuy()` 并写一行（`main.js:2228`）。
        //   · 没窗口 ⇒ 这一屏只有「结束回合/结束并掷骰」，它走 `finishPlayerTurn()` → `endTurn()`，
        //     一个字的日志都不写。
        // 独立复核 2026-11-29 实测：不分支时快进会在「没窗口」的屏上多写 2 行（seed 1 的 D44/D46）。
        // 注意判据不是 `g.pendingBuy`：这个字段先被 `openBuy()` 按「有没有无主地」开窗，
        // 再被 `mortgageBlock()` 收窄成「真买得起的那几块」。玩家看到「不买」的条件是
        // **买得起的窗口非空**（`main.js:1840` `opts.some(c => you.cash >= cost0)`）。
        // 独立复核 2026-11-29 抓到的那 2 行差异正是它：D44 窗口里有 (0,1)，但现金 3,880 买不起
        // ⇒ 那一屏只有「结束回合」（不写日志），而快进按 `pendingBuy` 非空调了 `declineBuy()`。
        if (g.pendingBuy && g.pendingBuy.some(() => p.cash >= lotCost())) declineBuy(g);
        endTurn(g);
        continue;
      }
      // 对手的屏：必须与 `botTurn()`（`main.js`）**逐步一致**，包括写不写那行日志。
      // 独立复核 2026-11-29 抓到的真缺陷：这里原来无论对手买不买得上都调 `declineBuy()`，
      // 而 `botTurn()` 只在**计划就是「不买」**时调 —— 于是快进多写了 46 行「对手 没有买地」
      // （数额相同、终局相同，但键上写着「日志一行不少」，读者会以为两支的日志应该逐字一样）。
      // 判据取 `botPlan()` 与 `buy()` 的返回值，不另立一套。
      const plan = botPlan(g);
      if (plan.type === 'buy') {
        if (plan.cell && buy(g, plan.cell.col, plan.cell.row)) continue;
        // 买不上：`botTurn()` 也不会写「没有买地」，这里同样不写。
        endTurn(g);
        continue;
      }
      declineBuy(g);
      endTurn(g);
      continue;
    }
    endTurn(g);
  }
  return { stop: g.phase === 'over' ? 'over' : 'cap', day: g.day, steps, startDay, startCash, startDeposit, startLog };
}
