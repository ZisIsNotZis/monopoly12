// ── 留在路口还是往前走：只在「两条路的直接后果真的不同」时问一次 ──────────────
//
// 原来的规则（c91dc6c）：`advance()` 先 `runStraight()` 把动量走光；撞墙后只剩一格能走
// 就自动转过去 —— 玩家在撞墙岔口从来不会被问（实测 660 次过岔口 0 次提问）。
// 撞墙那一刻其实有两个后果不同的选择：
//   · 往前走：按引擎原有路线继续，停在新落点（付租、可买块数都在那一格上算）；
//   · 留在这里：放弃剩余步数，但这一停的付租与可买地块都在**现在这一格**的四邻上结算，
//     朝向下回合仍从这里出发。
// 这条规则只改「问不问」，不改「怎么走」：选「走」时引擎走的路与改前逐字节相同；
// 选「留」走引擎自己的 `finishMovement()`（含 `openBuy()`），不另抄一个买地窗口。
//
// 生效范围：普通入口与 `?forkask=ask|never` 对照臂。实验盘（推挤/合成/挖/塌路试玩）
// 一律不上膛 —— 那些盘上的 `advance()` 行为已被各自的判据钉住，本切片不碰。
import { makeGame, rollDice, advance, chooseDir, endTurn, buy, declineBuy, assetsOf,
  forkReading, finishMovement, pushLog, buyableNear } from './engine.js';
import { RULES, ROAD_COLLAPSE_TRIAL, RENT_OVERRIDE } from './tuning.js';

/** 'ask'（默认）或 'never'（对照臂：与 c91dc6c 逐字节相同的规则）。 */
export const ASK = (() => {
  if (typeof location === 'undefined') return 'ask';
  return new URLSearchParams(location.search).get('forkask') === 'never' ? 'never' : 'ask';
})();

/** 这一页要不要在撞墙岔口停下来问人。 */
export const FORK_ON = ASK === 'ask' && !ROAD_COLLAPSE_TRIAL && RENT_OVERRIDE === null
  && !RULES.pushable && !RULES.merge && !RULES.dig;

/** 掷骰之后（`rollDice()` 已清掉本回合的闩）把这一次机会上膛。 */
export function armForkAsk(g) {
  if (!FORK_ON || !g) return;
  g.forkAsk = true;
  g.forkAsked = false;
}

/** 这一屏的读数（引擎算的）。规则关着时一律 null，界面一个字都不加。 */
export function forkChoice(g) {
  if (!FORK_ON) return null;
  return forkReading(g);
}

/** 这一屏是不是「撞墙岔口」那一屏：`advance()` 返回了 'fork' ⇒ `forkAsked` 置上、
 *  `pendingDir` 只剩那一格。读数是引擎现算的（`forkReading()`），不存进局面。 */
export function forkScreen(g) {
  if (!FORK_ON || !g || g.phase !== 'moving' || g.active !== 0 || !g.forkAsked) return null;
  if (!Array.isArray(g.pendingDir) || g.pendingDir.length !== 1) return null;
  return forkReading(g);
}

/** 这一屏到底问不问：两边算得出、且真的不同。 */
export function forkOpen(g) {
  const c = forkScreen(g);
  return c && c.differs ? c : null;
}

/** 玩家按「留在这里」：放弃剩余步数，朝不变。结算仍发生在移动结束之后。 */
export function stayAtFork(g) {
  if (!forkOpen(g)) return false;
  const here = g.cells[g.players[0].seat];
  pushLog(g, `你留在 (${here.col},${here.row})，放弃剩余 ${g.momentum} 步，朝${g.players[0].facing}不变`);
  finishMovement(g);
  return true;
}

/** 玩家按「往前走」：转进那唯一可走的方向（与改前 `advance()` 自动转的那一下同一个
 *  `chooseDir()`），由调用方接着 `advance()` 把这一回合走完。
 *  ⚠ 不能只清 `pendingDir` 就接着走：`step()` 用的是 `p.facing`，不清朝向会再撞一次墙、
 *  多记一次 `wallHits`（实测：seed 777「留」与「走」两臂第 5 天资产相同、终局却从 19,682 掉到破产）。 */
export function goAtFork(g) {
  if (!forkOpen(g)) return false;
  return chooseDir(g, g.pendingDir[0]);
}

/** 岔口屏的读数句：两边各是什么。量都由引擎算；不说哪边好。
 *  ⚠ 必须把**地号**列出来，不能只写块数：这条规则问的正是「能买的地不一样」，
 *  而两边块数相同、地块不同的局面真实存在（44 种子实测 9 次）—— 只写块数那两行会一模一样，
 *  玩家看着两个相同的读数被问「选哪个」，那就成了「屏上说了、实际不成立」。 */
export function forkLines(c) {
  if (!c) return null;
  const at = (x) => `(${x.col},${x.row})`;
  const lots = (x) => (x.lots ? `可买 ${x.lots} 块 ${x.cells.map((k) => `(${k})`).join('、')}` : '无地可买');
  return {
    stay: `留 ${at(c.stay)}：这一停付租 ${c.stay.rent}，${lots(c.stay)}`,
    turn: `往${c.turn.d} 走 ${c.turn.steps} 步到 ${at(c.turn)}：付租 ${c.turn.rent}，${lots(c.turn)}`,
  };
}

// ── 量具：同局面克隆两支、各走一边、之后同一套打法打到终局 ───────────────────
// 不参与游戏，只给测试与对照证据用。打法与普通试玩一致：买得起就买第一块（一次一块），
// 不抵押；之后遇到岔口一律「往前走」；对手用引擎自带打法。两臂都是到第 60 天/破产。
export function playOut(g) {
  const cost = 3000 + 1000;
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 100000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      chooseDir(g, g.pendingDir[0]);
      advance(g);
      continue;
    }
    if (g.phase === 'decide') {
      const actor = g.players[g.active];
      const opts = buyableNear(g, actor);
      if (opts.length && actor.cash >= cost) buy(g, opts[0].col, opts[0].row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  const me = g.players[0];
  return { day: g.day, assets: me.bankrupt ? 0 : assetsOf(g, me), cash: me.cash,
    deposit: me.deposit, lands: g.cells.filter((c) => c.owner === me.id).length, bankrupt: !!me.bankrupt };
}

/** 一份局面的拷贝（只拷引擎认的字段）。 */
export function cloneGame(g) {
  const c = makeGame({ roadCollapse: !!g.roadCollapse });
  c.forkAsk = !!g.forkAsk;
  c.forkAsks = g.forkAsks || 0;
  if (g.forkAudit) c.forkAudit = true;
  c.cells = g.cells.map((x) => ({ ...x }));
  c.players = g.players.map((x) => ({ ...x }));
  for (const k of ['turn', 'day', 'phase', 'momentum', 'active', 'lastRoll', 'pushCount', 'pushBlocked']) {
    c[k] = g[k] === undefined ? undefined : JSON.parse(JSON.stringify(g[k]));
  }
  c.pendingDir = g.pendingDir ? g.pendingDir.slice() : null;
  // 岔口屏是**这一回合**的状态：拷贝必须带上「已问过」这个闩，否则克隆体看不见自己该问。
  c.forkAsked = !!g.forkAsked;
  c.pendingBuy = g.pendingBuy ? g.pendingBuy.map((x) => c.cells.find((y) => y.col === x.col && y.row === x.row)) : null;
  c.rng = { ...g.rng };
  c.log = g.log.slice();
  c.logIds = (g.logIds || []).slice();
  c.logSeq = g.logSeq || 0;
  c.rentTrace = g.rentTrace ? { ...g.rentTrace } : undefined;
  if (g.roadCollapse) c.roadCollapse = JSON.parse(JSON.stringify(g.roadCollapse));
  return c;
}
