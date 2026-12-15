// 渲染与交互。引擎在 engine.js，所有临时值在 tuning.js。
import {
  makeGame, advance, rollDice, chooseDir, canStopAtFork, stopAtFork, buy, declineBuy, endTurn,
  dirCandidates, buyableNear, assetsOf, cellAt, neighbor, botPlan, winner,
  straightRun, roadNeighbors, previewDir, landingRent, rentIfSeated, pushForecast, autoAdvance,
  MERGE_RECIPES, mergeCandidate, forecastMergeTurn, stopForecast, vacantNear,
  dig, diggableNear, repairableGap, developGap, developGapCost,
  mortgage, unmortgage, unmortgageCost, mortgageableOwned, mortgagedOwned, landValue,
  MORTGAGE_RATE,
  explainLine, upkeepDue, forecastRoadCollapse, previewCrossesRepair, purchaseFunds, pushLog,
  forkReading, rentRecap,
  /* #4501 B：屏上「第几天」的唯一出处。顶栏与结算原因句都从这里取，
   * 不各自写 `g.day` / `g.day - 1` / `Math.min(g.day, 60)`。 */
  displayDay, LAST_DAY,
} from './engine.js';
import { BOARD, ECON, DEFAULT_MAP, RULES, ROAD_COLLAPSE_TRIAL, modeOf } from './tuning.js';
import { MAP_FIT } from './mapfit.js';
import { LAND_FIT_SOURCE } from './landfit.js';
import { restore, checkpoint, clear as clearSave } from './save.js';
import { mountSeedBar } from './seedbar.js';
import { armForkAsk, forkScreen, forkOpen, forkLines, stayAtFork, goAtFork } from './forkask.js';
import { TAPE_ON, liveChoice, pledgePurpose, tapeForward, declineMark, declineHolds } from './tape.js';

const g = makeGame({ roadCollapse: ROAD_COLLAPSE_TRIAL });
const $ = (id) => document.getElementById(id);

/* ── 读档（docs/IMPLEMENTATION.md §1 H2）───────────────────────────────
 * H2 是构建闸门：任意时刻刷新/崩溃，重开要恢复到「不早于最后一个检查点」的状态。
 * 在这之前本原型完全没存盘 ⇒ 刷新=整局蒸发（#560 实测），H2 是 FAIL。
 *
 * 三个刻意的选择：
 *  1. **结算之后不恢复**：`phase==='over'` 的档读回来等于「刷新后只能看上一局结果」
 *     （判据 N3 明令不许），所以遇到就丢掉、开新局。
 *  2. **读不出要说出来**：两份都坏时不能默默开新局 —— 玩家会以为自己操作错了。
 *  3. 恢复失败**不动** g（save.js 的 restore 保证），所以最坏情况就是等于没存盘。
 */
// 读档的提示**不进 g.log**：日志是存档的一部分，写进去就变成「每刷新一次日志多一行、
// 还再次落盘」的自污染（#660 探针抓到的第一个差异就是它）。提示只活在这一次页面里。
let restoreInfo;
let restoreNotice = '';

/** 读回存档时第一屏那一句。**只有一个实现**（#1048 的纪律）：文案与按钮必须同源，
 *  否则「让你点一个这一屏没有的键」这类话就没法被断言抓住。
 *  2026-11-30（独立玩家实测）：改前这句写「想从头开始就点「重开一局」」，而 `重开一局`
 *  只在 idle / 终局分支加（1540 / 1639 行）—— 读回 decide 存档时第一屏既不是 idle、
 *  也没有终局键，玩家查遍 DOM 找不到它。现在只说每张屏上都成立的事。 */
function restoreSentence(day) {
  return `已读回上次的存档（第 ${day} 天），接着玩。刷新会读回本局；`
    + '想重开要等这回合走到能点「重开一局」的那一屏（掷骰前或结算后）。';
}

function loadOrdinary() {
  restoreInfo = restore(g);
  if (restoreInfo.status === 'restored') {
    restoreNotice = String(restoreInfo.from || '').endsWith('.prev')
      ? `最新的存档坏了（${restoreInfo.why}），已退回上一个检查点（第 ${g.day} 天）。`
      // 2026-11-30（独立玩家实测的真缺陷）：这一句在 **decide 屏**上指着不存在的按钮。
      // `重开一局` 只在 idle / 终局分支加（1540 / 1639 行），而读回 decide 存档时第一屏
      // 既不是 idle、也没有终局键 —— 玩家查遍 DOM 找不到它，想放弃这一局只能先玩完。
      // 所以这句话只说它在**每张屏上都成立**的那一半：存档读回来了、刷新仍读回本局；
      // 想重开就先走到能重开的那一屏。文案与按钮同源，不承诺不存在的键。
      : restoreSentence(g.day);
  } else if (restoreInfo.status === 'corrupt') {
    restoreNotice = `上次的存档读不出（${restoreInfo.why}），已重新开局。`;
    clearSave();
  }
}

/* ── 布局合格闸门（#439）──────────────────────────────────────────────
 * 背景：`?map=<id>` 从地址栏就能换图（tuning.js:23），而 15 张图里有 8 张的生成布局
 * 支撑不了这局的两处决策（`.scratch/439/select.mjs`，每档 200 局真引擎模拟）。
 * 在此之前它们是「能打开、但根本没得玩」：没有地块可买、或开局就付不起租。
 *
 * 闸门的选择：**不从 MAP_IDS 里删，而是打开时明确拦住并说明原因**。
 * 删掉等于假装规格里没这 8 张图；拦住能让「规格缺逐格坐标」在界面上可见，
 * 也不至于让人对着一块没有地块的盘猜自己哪里点错了。
 */
const FIT = MAP_FIT[BOARD.mapId];
const PLAYABLE = !!(FIT && FIT.usable);
const entryParams = new URLSearchParams(location.search);
const launch = PLAYABLE && BOARD.mapId === DEFAULT_MAP && modeOf() === 'default'
  && (!entryParams.has('map') || entryParams.get('map') === DEFAULT_MAP)
  && !entryParams.has('trial') && $('launch');
let choosing = false;
let ordinaryOpened = false;

function openLaunch({ initial = false } = {}) {
  const preview = initial ? makeGame() : g;
  const info = initial ? restore(preview, { readOnly: true }) : { status: 'restored' };
  const saved = info.status === 'restored';
  $('launch-normal').textContent = saved ? '继续普通局' : '开始普通局';
  $('launch-save').textContent = saved ? `本机存档 · 第 ${preview.day} 天`
    : info.status === 'corrupt' ? '旧档读不出；开始后将开一局新的。' : '普通局进度保存在本机。';
  choosing = true;
  $('app').hidden = true;
  launch.hidden = false;
  if (!initial) {
    window.scrollTo(0, 0);
    $('launch-title').focus({ preventScroll: true });
  }
}

function enterOrdinary() {
  if (!choosing) return;
  choosing = false;
  launch.hidden = true;
  $('app').hidden = false;
  if (!ordinaryOpened) {
    loadOrdinary();
    ordinaryOpened = true;
  }
  render();
  maybeBot();
  $('topbar').focus({ preventScroll: true });
}

/** 把 failedOn 的代号翻译成人能读的一句。 */
function unfitReason(fit) {
  if (!fit) return '这张图不在测量表里';
  const roadPct = Math.round((100 * fit.roadCells) / (BOARD.cols * BOARD.rows));
  const why = {
    opts: `路上没有可买的地块（路格占 ${roadPct}%，四邻找不出无主地）`,
    bank: `开局就付不起租（租金按本盘路格数算到 ${fit.rent}/次，初始现金 ${ECON.startCash.toLocaleString()}）`,
    dir: '走不出「往哪拐」的决策（一格宽的通道永远只有一个方向）',
    days: `十来天就收场（实测平均 ${fit.days} 天）`,
  };
  return (fit.failedOn || []).map((k) => why[k]).filter(Boolean).join('；') || '实测四项判据都不过';
}
const DIRS = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
// #1041：盘上每种块的字符与样式类。三种块必须一眼可分 —— 合成的意义就是「它变成了另一种块」。
// 不认识的内容（以后加的种类）回落成 ▣，不会白屏。
const CONTENT_GLYPH = { 货: '▣', 木: '▤', 箱: '▩' };
const CONTENT_CLASS = { 货: 'goods', 木: 'wood', 箱: 'crate' };
const ARROW = { 东: '→', 南: '↓', 西: '←', 北: '↑' };
let botTimer = null;
/* 一块地「往后还能替你收几次租」的缓存。键 = `c,r:day`。
 * `stopForecast()` 一次 6~16 ms（实测 `.scratch/midchoice/forecast-cost.mjs`：3 块 × 10 轮 = 154 ms），
 * 而 `mortgageBlock()` 与断口报价每一屏都跑，不缓存会让每次点击都卡一下。同一天同一块的答案不会变：
 * 抵押只改这块地自己的 `mortgaged` 位，不改对手的走法抽样。按天缓存即成立。 */
const forgoCache = new Map();

/* 一个窗口、一个函数、一个 reps —— 屏上每一句「往后≈N 次租」都必须从这里出。
 * 为什么要有这一个出口（#4395）：2026-11-30 的桌面盲玩在断口上付了 4,500，而同一屏的抵押键
 * 副标题写着「押掉后少收≈0 次租」—— 主按钮在推销、副标题在劝退，两个数本该是同一把尺，却分两处算。
 * 现在断口报价（`renderRoadTrialNote`）与抵押键（`mortgageBlock`）都调它，天数取自
 * `LAND_FIT_SOURCE.days`（含今天，与抵押键原有口径逐格相同），所以「开发这块地往后能收几次」
 * 与「押掉它少收几次」说的确实是同一段日子。返回取整后的次数。 */
function stopsAhead(cell) {
  const key = `${cell.col},${cell.row}:${g.day}`;
  const got = forgoCache.get(key);
  if (got !== undefined) return got;
  const turns = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
  const f = stopForecast(g, cell, { turns, reps: 40 });
  const val = f ? Math.round(f.hits) : 0;
  forgoCache.set(key, val);
  return val;
}
// 不需要单独清：`restart()` 是 `location.reload()`（模块重载），读档/开新局都换一局，
// 而 `day` 只会往前走 ⇒ 旧键不会被再次命中。

/* #1240：本盘上**一站最多能挨着几块对手的地** —— 也就是一停最多付几次租。
 * 为什么要这个数：引擎收租是「四邻每块对手的地各收一次 ECON.rent」
 * （`engine.js` `collectRentNow()` 的 for 循环），而 idle 屏上写的是「一次租 R」。
 * 站两片地中间时这一停是 2R（实测 seed 8：654 = 2×327，`.scratch/1240/probe/own.mjs`），
 * 于是屏上那个「攒回一次租要几回合」的门槛比真门槛小一半。
 * 不写死 4：站立格 = `passable()`（只有 road 能站人），按盘现算，换图自动跟着变。 */
function maxStopLands(g) {
  let max = 0;
  for (const c of g.cells) {
    if (c.kind !== 'road') continue;
    let n = 0;
    for (const [dc, dr] of Object.values(DIRS)) {
      const nb = cellAt(g, c.col + dc, c.row + dr);
      if (nb && nb.kind === 'ground') n += 1;
    }
    if (n > max) max = n;
  }
  return max;
}

// 面板显示多少行日志。与 save.js 的 LOG_KEEP 同值：两边不一致会出现「面板看得见、刷新后看不见」。
const LOG_SHOWN = 14;

/* ── #1028：选方向前的推挤预判文案 ────────────────────────────────────────
 * 唯一一处把 `pushForecast()` 的结果变成人话。棋盘 title、候选格标记、动作区按钮
 * 三处都调它 —— 三处文案因此不可能各说各的。
 * 坐标全部现算：同一格换个方向结论就变，不是写死的句子。
 */
function pushSentence(g, dir) {
  const f = pushForecast(g, dir);
  if (f.kind === 'off') return '';
  if (f.kind === 'wall') return `${ARROW[dir]}${dir}：头一格不是路面，走不过去`;
  if (f.kind === 'clear') return `${ARROW[dir]}${dir}：头一格 (${f.from.col},${f.from.row}) 上没有货，这步不推`;
  if (f.kind === 'blocked') {
    return `${ARROW[dir]}${dir}：推不动 —— ${f.why}`;
  }
  const { content } = cellAt(g, f.from.col, f.from.row);
  return `${ARROW[dir]}${dir}：把 (${f.from.col},${f.from.row}) 的${content}推到 (${f.to.col},${f.to.row})`;
}

/** #1116b：这一屏的总结句。
 *  旧句写死了两件事，都能被同一屏自己的字推翻：
 *    ① 「**两边**」——推挤模式下候选方向常常是 3 个（40 种子实测 124 屏），屏幕上却只说「两边」。
 *    ② 「**差别只在落点**」——租金一样时，步数/合成/推挤仍可不同
 *       （实测：推挤模式 153/153 块「租金一样」的屏都被同屏的推挤预判推翻；合成模式 8/31）。
 *  现在：数量按真实候选数说，而且不对「还有没有别的差别」下任何结论 ——
 *  只报这一句能验证的两件事：付租是多少、落点是不是各不相同。
 *  每条方向行写的就是「落点 + 付租」，所以这里只说这两项；
 *  步数/合成/推挤的差别由各自的行去说（开哪个模式才有那一行），不在这句里打包断言。
 *  输入只能是 `known` = 那一屏已经算好、也即将印出来的租金额：**不另算一份口径**。 */
function diffSentence(preview) {
  if (preview.length < 2) return '';
  const n = preview.length;
  const who = n === 2 ? '两条' : `这 ${n} 条`;
  const rents = preview.map((x) => x.rent);
  const seats = new Set(preview.map((x) => x.seat));
  // 只报能当场核实的两个量：付租是多少（全相同才这么说）、落点是否真各不相同。
  const sameRent = new Set(rents).size === 1;
  const seatClause = seats.size === n ? '落点各不相同。' : '有两条落点相同。';
  if (sameRent) return `${who}付租都是 ${rents[0]}；${seatClause}`;
  return `${who}付租不一样，按上面每条写的数挑。`;
}
function tradeSentence(costs) {
  const known = costs.filter(c => c.land && typeof c.rent === 'number' && typeof c.count === 'number');
  if (known.length < 2) return '';
  const cheap = known.slice().sort((a, b) => a.rent - b.rent || b.count - a.count);
  const lo = cheap[0];
  const hi = cheap[cheap.length - 1];
  const dRent = hi.rent - lo.rent;
  const dLots = lo.count - hi.count;
  if (dRent === 0 && dLots === 0) return '';
  const money = (n) => `${n.toLocaleString()} 租`;
  if (dRent > 0 && dLots >= 0) {
    if (dLots === 0) {
      return `这一拐：${lo.d} 比 ${hi.d} 少付 ${money(dRent)}，到站能买的块数一样。`;
    }
    return `这一拐：${lo.d} 比 ${hi.d} 少付 ${money(dRent)}，还多 ${dLots} 块地可选。`;
  }
  if (dRent === 0 && dLots !== 0) {
    return `这一拐：两条付租一样，${lo.d} 比 ${hi.d} 多 ${dLots} 块地可选。`;
  }
  const save = -dLots;
  return `这一拐要取舍：${lo.d} 少付 ${money(dRent)}，但少 ${save} 块地可选。`;
}

/** #1160：这一走会走几步、有没有步数被浪费。
 *  输入只有两个当场可核实的量：这一屏还剩几步（`g.momentum`）、这一条实际走几步
 *  （`previewDir().steps` —— 在副本上跑 `chooseDir()+advance()` 得到的，不是推测）。
 *  为什么只报这两个量：「这一步走不动、回合照样用掉」在引擎里有多个成因
 *  （连撞清零 `runStraight` 的 `wallHits>=2`、推挤拒推 `step()` 返回 false、
 *  无路可走 `advance()` 清零）—— 按成因分支写文案就是我 #1061/#1116b 被打过的病。
 *  它们共同的可观察后果只有一个：**走了几步、剩下的步还有没有用**。
 *  等价性实测（`.scratch/1160/probe/sweep-equiv.mjs`，40 种子×4 模式 1432 条方向句）：
 *  `steps < momentum` 与「按下去回合就结束且还有步没用」1432/1432 一致，0 反例。
 *  走满时返回空串：那时「还剩 N 步」本身已经说完了，再加一句是同义重复
 *  （#1116b 的教训：句子更长 ≠ 多给了信息）。
 *  ⚠ 这是「屏上说的事实」，不是建议 —— 不说「所以别走」。 */
function turnPhrase(mom, steps) {
  if (steps >= mom) return '';
  // 0 步不能说成「走 0 步」—— 那是「一步也没走出去」，两种读法会引出相反的决定。
  return steps === 0
    ? `一步也没走出去，这一条移动就到头了，剩下的 ${mom} 步用不上`
    : `走 ${steps} 步就结束，剩下的 ${mom - steps} 步用不上`;
}

/** #1046：把配方表变成人话。**唯一一处**：面板按钮文案与「合成开着」那一行都调它，
 *  配方来源就是引擎的 `MERGE_RECIPES`（不在界面里另抄一份，否则迟早分家）。
 *  GOAL 只说「建筑和卡片可以按配方合成」，没说配方长什么样 —— 所以句子只说表里那几个块。
 *
 *  #1061 修正（我第一版写错过，屏与代码分家）：原来写「「货」和「木」相邻会合成」，
 *  但引擎的触发条件是「**你站定的那一格的四个相邻格里**同时有这两个块」—— 那两块彼此
 *  不一定相邻（对角的两格也合，实测 dx=1 dy=1 合成了，`.scratch/1061/adjacency.mjs`）。
 *  所以句子必须说**站在旁边**，不能说**两块彼此相邻**。改的是文案，不是已签收的合成语义。
 *  怎么做那半句与条件同源：两边都从 `mergeAround()` 的实际口径来。 */
// #1061：光写「站定」对没读过报告的人仍然是个术语 —— 它指的是「走完一步之后落到的那一格」。
// 这句解释就是 C2 的可读性依据，不靠报告也能懂。
// #1099 更正（屏上说了、实际不成立）：原句写的是「你停下来的那一格（这一回合走完停住的地方）」，
// 但引擎在 `step()` 末尾**每走一步落到新格都结算一次**（`engine.js:356-386`），
// 所以中途落点也会合。实测 40 局 36 次合成里有 29 次（80.6%）发生在**不是**回合最终停住格的位置
// （`.scratch/1099/probe/one.mjs`）。同一屏紧接着那句本来就写着「走完一步、落到新格」——
// 两句自相矛盾，改的是前一句的措辞，不是合成语义。
const MERGE_TRIGGER = '你每走完一步落到的那一格（包括这一回合最后停住的地方）的四个相邻格里若有';

function recipeSentence() {
  const seen = new Set();
  const out = [];
  for (const r of MERGE_RECIPES) {
    const k = [r.a, r.b].sort().join('+') + '→' + r.out;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(`${MERGE_TRIGGER}「${r.a}」和「${r.b}」，它们会合成「${r.out}」`);
  }
  return out.join('；');
}

/** 同一份配方表的**短式**（按钮文案用，不挤坏右栏）。同样的来源，不许另抄。 */
function recipeShort() {
  const seen = new Set();
  const out = [];
  for (const r of MERGE_RECIPES) {
    const k = [r.a, r.b].sort().join('+') + '→' + r.out;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(`「${r.a}」+「${r.b}」→「${r.out}」`);
  }
  return out.join('；');
}

/** #1046：合成开着时的那一句。四项 GOAL 未定的东西**明说未定**，同时如实报现实现怎么做的 ——
 *  不标就是悄悄替用户定了，只标不说又等于不告诉玩家会发生什么。 */
const MERGE_UNDECIDED =
  '结果落在哪一格、算谁的账、要不要多花动量或天数 —— GOAL 未定'
  + '（现实现：留在下标小的那一格，谁的钱都不动，不额外耗动量/天数）';

/* ── #1085：盘上此刻有没有「站上去就会合成」的位置 ─────────────────────────
 * 为什么要这一层：`?merge=1` 下材料是按固定步长撒的，一局里配方对可能早就被合光、
 * 也可能落在玩家一次都走不到的角落。实测（`.scratch/1085/attribute.mjs`，40 局）里
 * 有 22 局玩家在自己回合内合过，也有整局一次都没有的局。两种情况下屏上都**一个字不提**，
 * 玩家只能靠猜按钮是不是坏了。
 * 这里只说**世界事实**（现在盘上还有没有能合的位置），不给建议、不动任何参数 ——
 * 密度与撒点规则归用户（#1085 明令不改 `RULES.pushStride`）。
 * 判定来源与真结算同一处：`mergeCandidate()`。 */
function mergeSpots(g) {
  let n = 0;
  for (let i = 0; i < g.cells.length; i++) {
    if (g.cells[i].kind !== 'road') continue;
    if (mergeCandidate(g, i)) n++;
  }
  return n;
}

function mergeAvailability(g) {
  const n = mergeSpots(g);
  return n > 0
    ? `盘上现在有 ${n} 处「站上去就会合成」的位置。`
    : '盘上现在没有任何一处站上去会合成：配方对已经被合掉，或者还没摆在你走得到的地方。';
}

/** #1071/#1085：把「这一段推进里合成了几次」记成下一屏要说的一句话。
 *  抽出这个函数的原因是它原来只写在 `takeDir()` 里 —— 而**掷骰后的自动直行**
 *  也会在 `step()` 末尾合成，那条路上屏上一个字都不说（40 局里 22 局的合成就是这样发生的，
 *  `.scratch/1085/attribute.mjs`）。同一个动作不许有两份记账。 */
function captureMerges(before, who) {
  const n = (g.mergeCount || 0) - before;
  if (n > 0 && g.lastMerge) {
    const m = g.lastMerge;
    // #1099：对手回合也会合成（`step()` 对两位玩家同一套），而这条路上原来一个字都不说 ——
    // 玩家下一回合读到的屏与没发生合成时逐字相同，却看到盘上少了一块、多了一个「箱」。
    const by = who === 'bot' ? '对手刚才合成' : '刚才合成';
    mergeJustNotice = { by, n, m };
  }
}

/* ── #1071：合成预判 ────────────────────────────────────────────────────
 * 上级点名的缺口：「他按了合成，屏上什么都没立刻变，下一次看到变化是在对手回合之后。」
 * 根因不是合成不给玩家跑（`mergeAround()` 在 `step()` 末尾，对两位玩家同一套），
 * 而是**结算时机**：合成在**每走一步、落到新格之后**都会结算一次 ——
 * 所以一回合里可能在中间格就合了，也可能不止合一次，站着不动则永远不会触发。
 * 屏上必须在玩家**按下 / 选方向之前**说出：这一走会合出什么、落在哪一格。
 *
 * 第一版只查了「落点那一格」，实测 406 个方向里有 145 个预判与真结算不符
 * （`.scratch/1071/forecast.mjs` F1 红）：中间格合的没报、落点本是中间格合过之后的状态。
 * 改法：在副本上跑真代码（`forecastMergeTurn()`），预判就是真规则的回放。
 */
/** 把一次合成预判变成人话：合的是哪两块、得到什么、结果留在哪一格。 */
function mergeForecastText(hit) {
  return `「${hit.from}」+「${hit.other}」→「${hit.out}」，留在 (${hit.keep.col},${hit.keep.row})`
    + `，(${hit.drop.col},${hit.drop.row}) 的那块被合掉`;
}

/** 一个方向的预判整句。`fc` 来自 `forecastMergeTurn()`（真回合的回放）。
 *  三种情况都在屏上长得不一样：不确定 / 不会合 / 会合（一次或多次）。 */
function mergeForecastLine(d, fc) {
  if (!fc || fc.unknown) return '';
  if (!fc.merges.length) return '';
  const body = fc.merges.map(mergeForecastText).join('；又一合：');
  return `${ARROW[d]}${d} 会合成 ${fc.merges.length} 次：${body}`;
}

/** #1391：挖的按钮与提示。idle 屏和买地屏**共用这一处** —— 两个都是行动窗口，
 *  两处各写一份就会像 #1377 那样出现同一动作两套文案。
 *  返回给人读的一句（叠在 hint 后面）；`null` 表示这一局没开挖。
 *  `addBtn` 必须从调用处传进来 —— 它是 `renderActions()` 里的局部函数，
 *  在外层直接引用会 ReferenceError（真被 `digreach40.mjs` 抓到过一次）。 */
/** #1415：挖开之后这一格的收租归属。用引擎的 `landingRent()` 现算，不另写一份四邻计数。
 *  两个量：`pay` = 我站上去要付几次租；`recv` = 对手站上去付我几次。
 *  只在 pay+recv > 0 时返回句子 —— 四邻没有有主地块时，挖开只有 −500，那句话已经说完了。 */
function digRentNote(diggable) {
  const me = g.players[0];
  const opp = g.players.find((p) => p.id !== me.id);
  const rows = diggable.map((c) => {
    const idx = c.row * BOARD.cols + c.col;
    // 两个方向都用引擎同一个函数（`rentIfSeated`，`landingRent` 就是它的一层皮）：
    //   pay  = 我站上去付几次；recv = 对手站上去付我几次。
    const payUnits = Math.round(rentIfSeated(g, me, idx) / ECON.rent);
    const recvUnits = opp ? Math.round(rentIfSeated(g, opp, idx) / ECON.rent) : 0;
    return { c, payUnits, recvUnits };
  });
  const hit = rows.filter((r) => r.payUnits > 0 || r.recvUnits > 0);
  if (!hit.length) return '';
  const one = (r) => {
    const parts = [];
    if (r.payUnits > 0) parts.push(`你站上去要付 ${r.payUnits * ECON.rent}（四邻 ${r.payUnits} 块对手的地）`);
    if (r.recvUnits > 0) parts.push(`对手站上去要付你 ${r.recvUnits * ECON.rent}（四邻 ${r.recvUnits} 块你的地）`);
    return `(${r.c.col},${r.c.row}) ${parts.join('、')}`;
  };
  // 一屏能选多块、且归属后果不同时，逐块报；只一块（或全部相同）时合并成一句。
  const sigs = new Set(rows.map((r) => `${r.payUnits}/${r.recvUnits}`));
  if (rows.length >= 2 && sigs.size >= 2) {
    return ` 挖开之后那一格能站人了，四邻的地跟着算账：${hit.map(one).join('；')}。`;
  }
  return ` 挖开之后那一格能站人了，四邻的地跟着算账：${one(hit[0])}。`;
}

/* #1784：抵押 / 赎回这一组的界面（T3 动词，与挖同形：不查 README 就能发现）。
 * 为什么要有它：诊断显示第 4 天之后零真实选择，而机制是「买地吃光现金 / 收租进存款 /
 *   维持费从现金扣，且没有存款→现金的出口」⇒ 现金一旦归 0，买地永久不可用。
 * 抵押是**规格里已有**的那个出口（engine.md:263），抵押额 2,000、一天利息 20，
 *   代价是这块地停发租 ⇒ 有取舍，不是白送钱。
 * 按钮在两个行动窗口都挂（与 dig 同一条纪律：idle 与 decide 都是 T3）。 */
function addRedemption(you, c, addBtn) {
  const due = unmortgageCost(g, c);
  const afford = you.cash >= due;
  addBtn(`赎回 (${c.col},${c.row}) — 付 ${due.toLocaleString()}` + (afford ? '' : ' · 现金不够'), 'mortgage', () => {
    const r = unmortgage(g, c.col, c.row);
    mortgageNotice = r.ok
      ? `刚才赎回了 (${c.col},${c.row})，付了 ${r.due.toLocaleString()}（抵押了 ${r.days} 天）；这块地又能收租了。`
      : `没赎回成：${r.why}。`;
    render();
  });
}

function mortgageBlock(you, addBtn, rentGap = 0) {
  const free = mortgageableOwned(g, you);
  const held = mortgagedOwned(g, you);
  if (!free.length && !held.length) return '';
  // 与引擎同一个数（`engine.js` 的 MORTGAGE_RATE），不写死 0.5。
  const amount = Math.round(landValue() * MORTGAGE_RATE);
  // 2026-11-29：没有后果的抵押键不再画。
  // 实测（`.scratch/late/late-vacant.mjs`，12 种子整局）：第 5 天之后玩家停在同样的两格来回，
  // 550 张晚间决定屏里有 522 张四邻一块无主地都没有 —— 押三块也凑不出一次买地；
  // 而两本账一直付得起租，所以抵押也不改变任何一停的生死。
  // 那一屏上原有的 3 个抵押键按住哪一个都只让资产少一点（赎回收利息），是空按键。
  // 判据与快进共用 `pledgePurpose()`（买地 / 付租 / 付维持费），不另算一套。
  // 前五天一字不改：那边的路线戏刚被独立复验过（两条真选择、屏上可比），
  // 删键会改变玩家读到的那个屏幕。门槛有意写在天数上，不写「有没有用」——
  // 那五天里已经有 4,000 现金的屏也存在。
  const purpose = g.day <= 5 ? 'early' : pledgePurpose(g, you);
  const coversRent = rentGap > 0 && amount >= rentGap ? ' · 可补足本次租金' : '';
  // #3168：把这一屏日志里已经写着的「对手为哪块地付了租」贴到对应按钮上。
  // 眼下几个抵押键只差坐标，玩家得自己把日志里的 `停在 (0,2)：四邻 (1,2)` 对回按钮。
  // 纪律：只报本屏看得见的回执（与 renderLog 同一个窗口）；没有回执的地一个字都不写 ——
  //   本屏没记录 ≠ 从来没收到，更不是「预计 0」。不跨行合并、不预测、不排序、不给建议。
  const receivables = new Map();
  for (const line of g.log.slice(-LOG_SHOWN)) {
    const m = line.match(/^对手 停在 \((\d+,\d+)\)：四邻 \((\d+,\d+)\) 是 你 的地，付 .* = (\d+) 租金（进 你 存款）$/);
    if (!m) continue;
    const hit = receivables.get(m[2]) || { paid: 0, times: 0, stop: m[1] };
    hit.paid += Number(m[3]);
    hit.times += 1;
    receivables.set(m[2], hit);
  }
  // 2026-11 独看第 3 天的抵押屏（seed 13，发布字节）时发现的缺口：
  //   买地键写着「≈收 28 次 / 回本 11 次」，同一屏风格的抵押键却只写「拿 2,000 现金」+ 本屏已收过多少。
  //   于是「按下去换到现金、但放弃以后能收的租」这一侧在**按钮上**一个字都没有，玩家只能从 hint 里
  //   「这块地不再收租」自己推。而抵押恰恰是当时唯一能动的键。
  // 补法与买地屏同一把尺（`stopForecast()`，同一个 engine 函数、同一个 reps），只是用在
  //   **我已经持有的地**上：问「对手接下来还会在它的四邻停几次」。
  // 每条按天缓存：一次 6~16 ms（`.scratch/midchoice/forecast-cost.mjs`），渲染每屏都要调，不缓存会卡。
  const forgo = stopsAhead;
  // 有目的才画键：买得起、能补租、能救维持费。否则下面只留一句真话，不留按键。
  for (const c of (purpose ? free : [])) {
    const rec = receivables.get(`${c.col},${c.row}`);
    // 只写**这一侧**能支撑的事（与买地屏 allNote 同一套措辞纪律）：预计还能收几次租、折成多少钱。
    // 不说「值得 / 划算 / 该不该」，也不预测胜负 —— 那是玩家的事。
    // 长度纪律（#3202）：这个键本来就已经带着「拿 2,000 现金」+ 本屏回执，再叠一句就会翻第三行、
    // 把 `#actions` 顶上去盖住玩家脚下那格。本句只带两个数（次数、折算成多少钱），
    // 竖线分隔与前一段的 `·` 区分开。
    // 一律是**估计**，且与旁边的「本屏收 202」分属两个时间窗（回执是过去、这句是往后）。
    // 上一版的零值写法是「之后收不到它的租」—— 它与同一键上的「本屏收 202」当场对打，
    // 玩家读到的是自相矛盾。改成统一的 `≈N 次` 口径（与买地键的「≈收 28/12 次」同一把尺）。
    // 实测两个时间窗必须各自带标签：第 3 天 (4,3) 会同时印出「本屏收 202」与「之后≈0 次租」，
    // 不带标签时读者第一反应是自相矛盾（我自己的检查器就把它报成了矛盾）。
    //   「本屏已收 202 (3,3)」= 这一屏日志里的回执（过去，`#3168` 的既有事实）
    //   「押掉后少收≈N 次租」= `stopForecast()` 对本局剩余天数的抽样期望（未来）
    //
    // 2026-11-29 主人反馈：按钮上只写「往后≈0 次」，读者不知道在数什么。改法与判据：
    //   ① 名词要写出来，而且要是**玩家放弃的那个东西**：这块地往后还能替你在对手停靠时收几次租。
    //      所以是「少收 N 次**租**」，不是「N 次」。
    //   ② 动词「少收」比「往后」有用：它把这句话接到按下去的动作上，读者不用自己把「往后」
    //      与「抵押」两段词接起来（旧文案里「往后」离按钮开头隔了 20 多个字）。
    //   ③ 金额也必须标成估计：hits 是四舍五入后的平均值，`=5,656` 是比这个数更强的承诺。
    // 长度代价实测（`.scratch/midchoice/measure-decide.cjs` 与 `measure-last.cjs`，真浏览器，
    //   三个宽度：读的是**这个键自己的**换行高度，不是整条按钮条 —— 栅格 stretch 会让同一行
    //   两个键都报同一个数，我第一版量具就栽在这上面）：
    //     390：零 3→4 行、正数 4→4 行、最宽（回执+正数）5→5 行；条顶到脚下格余量 199→199/178
    //     320：零 4→5 行、正数 4→5 行、最宽 5→6 行；余量 161→161/140
    //     1280：2→3 行（条在侧栏里，不与棋盘抢位置）
    //   每一档都仍在脚下格之下（余量正数），所以多出来的这一行是**版面夹剩下的**，不是白拿的。
    //   换成「次租金」在这三个宽度上都不再多一行，但读起来更绕，取「次租」。
    // 零值也是**稳定**的几何事实，不是抽样噪声：同一天同一格 reps 10/40/120/400 全部给 0
    // （`.scratch/midchoice/zero-stability.mjs`，seed 13 第 3 天 (4,3) 与 (4,1)；
    //   同时在 (1,4) 上这四个 reps 都给 29）⇒ 可以照实印。
    const hits = forgo(c);
    // 390×844 实测（`.scratch/midchoice/shots13/label-390x844.png`）：写成「≈28 次租（5,656）」时
    // 括号里的金额被挤到第三行单独一行，读上去像两个不相干的数。去掉全角括号，
    // 让次数与金额待在同一个短语里。
    // 「≈」也放在金额前：hits 已经是取整后的平均值，`=5,656` 就把一个估计写成了等式。
    const forgoes = hits > 0
      ? ` · 押掉后少收≈${hits} 次租≈${(hits * ECON.rent).toLocaleString()}`
      : ' · 押掉后少收≈0 次租';
    // 有回执就照实报停在哪格、本屏合计多少；多条只补次数，不引申趋势。
    // #3202：单次分支压到一行能放下（`本屏` + 金额 + ASCII 坐标，全角括号会多 46 px 直接翻第三行）；
    //   第三行会把 `#actions` 顶上去盖住玩家自己脚下那格，宁可短句也不切自己的格。
    const receipt = rec
      ? (rec.times > 1
        ? ` · 本屏已收 ${rec.paid.toLocaleString()}（${rec.times} 次）`
        : ` · 本屏已收 ${rec.paid.toLocaleString()} (${rec.stop})`)
      : '';
    addBtn(`抵押 (${c.col},${c.row}) — 拿 ${amount.toLocaleString()} 现金${coversRent}${receipt}${forgoes}`, 'mortgage', () => {
      const r = mortgage(g, c.col, c.row);
      mortgageNotice = r.ok
        ? `刚才抵押了 (${c.col},${c.row})，拿 ${r.amount.toLocaleString()} 现金；这块地从此不收租，赎回要加利息。`
        : `没抵押成：${r.why}。`;
      render();
    });
  }
  for (const c of held) addRedemption(you, c, addBtn);
  // 提示句只报世界事实：抵押额、今天赎回要多少、以及**交换的两面**。不给建议。
  //
  // 这一屏的措辞跟过两次实测：
  // ① 原先只写「这块地从此不收租」。而当时 `engine.js` 的维持费按全部持有地计 ⇒
  //    抵押 = 租金没了、成本照付。实测（12 种子×60 天）救急抵押 7/12 破产、资产中位 0。
  // ② 于是先补上「维持费照付」—— 账说清了，但那只是个更清楚的陷阱。
  // ③ 2026-11-27 改规则：**抵押中的地不计维持费**（`engine.js:451`）。同一探针重测：
  //    破产 7/12 → 0/12，资产中位 16,396；而从不抵押仍 17,604 ⇒ 抵押成了有代价的交换。
  // 现在这句话就按交换的两面写：省下多少维持费、少收多少租、赎回要多少。
  const upkeepPer = ECON.upkeepPerLand || 0;
  const savedUpkeep = upkeepPer;
  // 2026-11-29：把「省下的维持费」换算到与键上「少收≈K 次租≈金额」**同一个窗口**。
  // 为什么必须换算：键上印的是剩余窗口的总额（`≈26 次 × 282 = 7,332`），
  // 而这里原来印的是**单价**（`40/回合`）。同一屏上两个面用两种单位，
  // 读者得自己在脑子里折算一次才能比 —— 实测（`.scratch/midlate/balance.mjs`，6 种子）
  // 两个窗口本来就一致：都是「剩下多少个自己的回合」。
  //   52 个自己的回合 ⇒ 少付 40×52 = 2,080，而同一块地少收≈7,332 ⇒ 净 −5,252。
  // 这也是「从不抵押在 6 局里 5 局更好」的原因（`.scratch/midlate/mortsweep.mjs`）。
  // 纪律：天数仍从天数来（不改引擎），只把单价乘成总额；抵押中的地不计维持费的口径
  // 仍只取自 `upkeepDue()` —— 这里说的是「少付一块地的量」，就是 `upkeepPerLand`。
  // 窗口必须与键上那个「≈K 次租」**逐格相同**：它来自 `forgo()` 的
  // `LAND_FIT_SOURCE.days - g.day + 1`（含今天）。差一格就会让两个数不可比 ——
  // 而不可比正是这次要修的病。
  // 【2026-11-29 更正・主人实测】维持费在 `rollDice()` 那一刻就扣了
  // （`engine.js` 里在掷骰之后、moved 之前扣未抵押地数 × 40）。所以：
  //   · 掷骰**前**抵押 ⇒ 这一回合就少付一份；
  //   · 掷骰**后**（= 决定屏/买地屏上）抵押 ⇒ 这一回合那份**已经付过了**，省 0，从下一回合起才开始省。
  // 我上一版直接拿租金预测的天数表达式（含今天）乘，于是把「已经付掉的那一份」也算进了节省里 ——
  // 第 60 天那一屏更明显：窗口是 1，可那天根本不会再扣一次维持费。
  // 现在只数**尚未发生**的收费：窗口首日是「下一次会扣维持费的那一天」。
  //
  // 判据（`.scratch/midlate/upkeep_timing.mjs`，seed 1 第 5 天，三块未抵押）：
  //   不抵押       掷骰前 76 → 掷骰后 156，日志「付维持费 120（3 块地）」
  //   掷骰前抵押   掷骰前 76 → 掷骰后 2,196，日志「付维持费 80（2 块地）」（+2,000 抵押额）
  //   掷骰后抵押   掷骰后 156 → 抵押后 2,156，日志仍「付维持费 120（3 块地）」⇒ 这一回合省 0
  const phaseIdle = g.phase === 'idle';
  // 还没掷骰 ⇒ 今天这份还没扣；已经掷过 ⇒ 今天这份付过了，从明天算。
  const firstUnpaidDay = phaseIdle ? g.day : g.day + 1;
  const ownTurnsLeft = Math.max(0, LAND_FIT_SOURCE.days - firstUnpaidDay + 1);
  const upkeepTotal = savedUpkeep * ownTurnsLeft;
  // 掷骰后抵押时，同一屏要把「这一回合那份已经付了」说出口 —— 否则读者会把
  // 「≈2,080」当成「现在按下去立刻省这么多」。
  const paidThisTurn = !phaseIdle && savedUpkeep > 0;
  const head = purpose
    ? ` 你有 ${free.length} 块地可以抵押：一块换 ${amount.toLocaleString()} 现金；`
      + `押掉之后这块地不再收租，也不再付它的维持费 ${savedUpkeep}/回合`
      + (ownTurnsLeft > 0 && savedUpkeep > 0
        ? `（${paidThisTurn ? '这一回合那份已经付过，从下一回合起' : ''}剩 ${ownTurnsLeft} 个你的回合≈${upkeepTotal.toLocaleString()}）`
        : '')
      + `；赎回额每天涨 ${Math.round(amount * 0.01)}。`
    : '';
  const tail = held.length
    ? ` 抵押中的 ${held.length} 块（${held.map((c) => `(${c.col},${c.row})`).join('、')}）：今天赎回共要 `
      + `${held.reduce((s, c) => s + unmortgageCost(g, c), 0).toLocaleString()}，这几块现在不收租。`
    : '';
  // 没有后果时只留一句真话：能押、但不能改变任何结果。为什么不给按键：
  // 押一块只让资产少掉利息（`assetsOf()` 把赎回额当负债扣），而那一步不会换来任何一个选择。
  // 不写成建议也不写成预言：只报这一屏能验证的两个数。
  const idleNote = (g.day > 5 && !purpose && free.length)
    ? ` 你有 ${free.length} 块地可以押，一块换 ${amount.toLocaleString()} 现金；`
      + (phaseIdle
        // 掷骰前：这一次押不押能改变的就只有「维持费付不付得出」。
        ? `但两本账付得起下一次维持费，押不押不改变任何结果，所以不列按键。`
        // 走完之后：能改变的就只有「这一停买不买得起」与「这一停的租付不付得出」。
        : `但这一停押不押都一样：四邻没有无主地可买，两本账也付得起这一停的租，所以不列按键。`)
    : '';
  return head + tail + idleNote;
}

function digBlock(you, addBtn) {
  if (!RULES.dig) return null;
  const diggable = diggableNear(g, you);
  // #1411 §2.2 路径③（补上另一条路才发现的）：按钮在「现金 < 500」时**照样出现**、按下去引擎拒绝、
  // 资产一分不动。实测（`.scratch/1411/probe/poorcount2.mjs`，40 种子、按屏去重）：27/40 局出现过，共 871 屏，
  // 这 871 次按下现金与盘面零变化。〔早先写的「seed 36 有 5,910 屏」是我探针空转数出来的，已更正〕
  // 所以「按下去你的资产就少 500」这句话不能无条件说 —— 付不起时它就是假话。
  const canAfford = you.cash >= ECON.digCost;
  for (const c of diggable) {
    addBtn(
      `挖开 (${c.col},${c.row}) 的虚空（付 ${ECON.digCost} → 变成路面）` + (canAfford ? '' : ' · 现金不够'),
      'dig',
      () => {
        const r = dig(g, c.col, c.row);
        // #1071 同一套纪律：按下去真发生了什么，必须在**这一屏**说出来，且只说一次。
        digNotice = r.ok
          ? `刚才挖开 (${r.col},${r.row})：付了 ${ECON.digCost}，那一格现在是路面 —— 能走进去，不能买。`
          : `没挖成：${r.why}。`;
        render();
      },
    );
  }
  if (diggable.length) {
    const base = ` 你脚下四邻有 ${diggable.length} 块虚空（${diggable.map((c) => `(${c.col},${c.row})`).join('、')}）：`
      + `挖一格付 ${ECON.digCost}，那一格变成路面（能走、不能买），虚空块本身走不进去。`
      // #1415：挖开之后**这一格自己就成了可站人的落点**，而收租规则是「站的人为四邻每一块
      // **别人的**地各付一次」（`collectRentNow()` / `landingRent()`）。所以挖哪一格，会决定
      // 这一格是「我要付租的坑」还是「对手要付我的收租点」。
      // 这句话原来一个字都没有：玩家只读到「付 500 → 变成路面」，读不到它之后属于谁。
      // 数字全部来自引擎同一个函数（`landingRent()`，不另写一份四邻计数）：
      //   pay  = 我站上去要付的次数  = landingRent(g, idx)
      //   recv = 对手站上去付我的次数 = 把 active 换成对手后的同一个 landingRent()
      // 只在**真有人付钱**时加字（判据 §1.3：没有任何归属后果的屏上不许出现这句）。
      + digRentNote(diggable);
    if (!canAfford) {
      // 付不起就只说付不起 —— 不重复那句「资产少 500」，因为这次按下去什么都不会发生。
      return `${base} 你现金 ${you.cash}，不够一格的 ${ECON.digCost}，现在挖不了。`;
    }
    // #1411：这一屏玩家在「挖 vs 留着现金」之间挑，原来的句子只说了付多少、变成什么，
    // 没有一个字讲这 500 在**计分**上会怎样。实测（`.scratch/1411/probe/digarm.mjs`，
    // 40 种子配对、同一政策只差按不按挖）：挖臂终局资产平均 −8,518，34 负 / 6 正 / 0 平，
    // 精确二项 p = 8.4e-6 —— 不是噪声，是「按了就少赚」的那一类决定。
    // 依据是引擎自己的 `assetsOf()`（现金 + 存款 + 有主地块 ×(地价+建造费)）：挖出的路面
    // 无主、也不是地块 ⇒ 那 500 从按下那一刻起就不在任何一项里，永不记回。
    // 与买地屏同一把尺子（那句写「地价会在资产里按原价计回」），这里必须写反过来的那一半。
    // 长度纪律：初版 81 字在这里没必要。**更正**：我一开始以为它把「关掉挖」挤出了首屏，
    // 实测（`.scratch/1411/probe/rects_before.py`，改前/改后两个单文件包、1280×720、不滚动）
    // 两臂的按钮位置**逐像素相同**（hint 容器会长高、棋盘吸收），「关掉挖」两臂都在 768px
    // （visible 0）—— 那是本单之前就有的，不是我造成的。句子压到 36 字只是顺手，不是修 bug。
    return base + `挖出的路面不算资产，这 500 按下去就少 500（买地会按原价记回）。`;
  }
  // #1391 §1.6：这一句必须能改变玩家的决定 —— 所以不只是「脚下没有」，
  // 而是**把虚空在哪几格报出来**，玩家才能用它去挑方向（停在它旁边才挖得到）。
  const voids = g.cells.filter((c) => c.kind === 'void').map((c) => `(${c.col},${c.row})`);
  if (!voids.length) return '';
  // 单复数分开写：只有一块时说「它们」是句子层面的假话（本单自己踩到的）。
  return ` 盘上还有 ${voids.length} 块虚空：${voids.join('、')}。${voids.length > 1 ? '它们' : '它'}走不进去；`
    + `你要先停到${voids.length > 1 ? '其中一块' : '它'}的旁边，下一屏才能挖（挖一格付 ${ECON.digCost}）。`;
}

/** 按下某个候选方向：与棋盘候选格点一下走同一条路（不许两份执行逻辑）。
 *  #1071：这一下真合成了就必须在**下一屏**说出来 —— 走完那一步往往直接进买地屏，
 *  而买地屏的 hint 是「四邻有几块无主地」，与刚才合成无关，玩家只能去翻日志。
 *  实测（`.scratch/1071/after-merge-turn.json`）：按下后 hint 里一个字都没提合成。
 *  这里把「刚合成了什么」记下来，由 render 追加到下一屏的 hint 前面，只说一次。 */
let mergeJustNotice = null;

/** #1391：刚挖完那一格的结果，只在下一屏说一次（与 `mergeJustNotice` 同一套纪律：
 *  不进日志（日志里已经有一行）、不进存档）。 */
let digNotice = '';
// #1784：抵押/赎回那一下真发生了什么，只在那一屏说一次（与 digNotice 同一套纪律）。
let mortgageNotice = '';
// 快进那一下真跳过了什么：与上面几个 notice 同一套纪律（只说一次、不进日志、不进存档）。
let tapeNotice = '';

/** #1179：掷骰后那一段自动直行，走了几步、剩下的步去哪了。
 *  为什么这屏需要一句：点「掷骰」后玩家常常**直接落到买地屏**（默认盘实测 2212/2251 = 98.3%
 *  的掷骰，`.scratch/1179/probe/sweep-auto.mjs`），而买地屏原来只说「四邻有几块无主地」——
 *  掷出 7 步只走了 2 步这件事屏上没有任何字（同批 2035/2212 = 92.0%）。
 *  措辞纪律（#1179 判据 §1.1）：这一段玩家**没有选择**，所以这句不是「帮你选」，
 *  是「让你看懂回合怎么走掉的」——不出现「可以停下 / 本可以不走 / 建议」这类词。
 *  数量全部来自引擎：`mom` = `rollDice()` 的返回值（= g.momentum 初值），
 *  `steps` = `autoAdvance().steps`（与方向屏同一个 `stepTally`），`stop` 是引擎记的停下原因。 */
function blockedKind(why) {
  // Name the visible kind of the cell that stopped the move. A ground lot and a collapsed
  // road are different things on the board; saying only “not pavement” made a blind player
  // mistake a lot at (1,4) for the road they had repaired at (3,3).
  if (!why || why.kind !== 'wall' || why.col === null || why.col === undefined) return null;
  const cell = cellAt(g, why.col, why.row);
  const kind = cell?.kind === 'void' ? '断开的虚空'
    : cell?.kind === 'ground' ? (cell.owner ? '已买下的地块' : '地块') : '不是路面的格子';
  return `被 (${why.col},${why.row}) 挡住（那一格是${kind}，不是路面）`;
}

function rollSentence(mom, steps, stop, phase, left, why) {
  if (stop === 'wall') {
    // #1189（上级点名）：原来的「撞上第 2 次墙」是内部计数 `p.wallHits` —— 玩家得去翻日志
    // 找「撞墙，剩 N 步」那一行才凑得出「第 2 次」。实测那行 40 种子 2035 屏都在 14 行窗口内
    // （0 被挤出），所以不算假话；但屏上这句话本身指着一个计数器，而棋盘上看得见的是**那一格**。
    // 现在报挡住你的格（引擎 `lastStopWhy`，与 `step()` 同一处产出）。
    // 同时修掉一条真话病：推挤拒推也记进同一个 `wallHits`，绝不能对它说「撞墙」。
    const where = why && why.kind === 'push'
      ? `推不动 (${why.col},${why.row}) 的${why.content}（${why.why}）`
      : blockedKind(why) || '走到了棋盘边缘';
    // 2026-11-27 主人实测的落差：这句原来写「这一回合就结束」，而**同一屏**还在给买地与
    // 抵押键 —— 玩家读到「结束了」却还能操作，自然不信这屏。走完的只是**这一条移动**，
    // 不是整个回合（买/不买/抵押/结束回合都还归这个回合）。改成说清到底哪件事结束了。
    // 2026-11-27 主人实测的第二个落差：我在这里列了「还可以买地、抵押，或者按结束回合」，
    // 但那串按钮在这屏上可能根本不存在（第 1 天没地产 ⇒ 没有抵押键；买/不买屏没有结束回合键）。
    // 提前列按钮等于又欠一句「屏上说了、实际没有」。所以只说清**哪件事结束了**：
    // 走完的是这一条移动，回合还在（具体能按什么，看下面真实排出来的按钮）。
    return steps === 0
      ? `刚才掷出 ${mom} 步，一步也没走出去：${where}；这一条移动就到头了，${mom} 步都没用上。`
        + ` 这一回合还没结束。`
      : `刚才掷出 ${mom} 步，走了 ${steps} 步后${where}；这一条移动就到头了，剩下的 ${mom - steps} 步没用上。`
        + ` 这一回合还没结束。`;
  }
  if (stop === 'nopath') {
    return `刚才掷出 ${mom} 步，走了 ${steps} 步后无路可走，剩下的 ${mom - steps} 步没用上。`;
  }
  // ⚠ `advance()` 返回的是 'dir' 而不是 'moving'（engine.js 的 `return 'dir'`）—— 第一版写成
  // 'moving'，于是这条路掉到末尾的「走满」上：真屏曾出现「刚才掷出 9 步，走满 0 步」。
  // 由探针 `probe/ui-roll.mjs` 抓出（导入真 main.js、按真按钮），不是读代码看出来的。
  // #1391：这一支原来写「路网在这一格就分岔了」，而它**从来不是**真实成因。
  // 40 种子 × 两种模式各 2400 次掷骰实测（`.scratch/1391/probe/forkcause.mjs`）：
  //   「一步没走出去又得选方向」共 80 次（默认盘 40 + 推挤 40），其中
  //   默认盘 40/40 日志写「撞墙，剩 N 步」、推挤 40/40 日志写「推不动 (c,r) 的货，剩 N 步」，
  //   「路网循环」0 次。也就是说这句把**撞墙/拒推**说成了**岔路**，而同屏日志写着另一件事。
  // 改法：不再对成因下结论，只报引擎在 `lastStopWhy` 里记下的**那一格**（墙 ⇒ 挡住的格 / 边缘；
  // 拒推 ⇒ 推不动的货与理由，与 `pushSentence()` 同一句 `whyBlocked()`）。
  // 没有记录时只说「还没走出去就要先选方向」——不补一个我证明不了的成因。
  // 撞墙岔口：`advance()` 返回 `'fork'`。不接这一支会掉到末尾的「走满 0 步」——
  // 而同一屏还写着「还剩 4 步」，两句话互相打架（真浏览器截图里就是这个）。
  if (phase === 'fork') {
    const where = why && why.kind === 'wall' ? blockedKind(why) : '走到了棋盘边缘';
    return steps === 0
      ? `刚才掷出 ${mom} 步，一步也没走出去：${where}。这一回合还没结束，先选留在这里还是往前走。`
      : `刚才掷出 ${mom} 步，已自动走了 ${steps} 步，还剩 ${left} 步；前面走不通，先选留在这里还是往前走。`;
  }
  if (phase === 'dir') {
    if (steps !== 0) return `刚才掷出 ${mom} 步，已自动走了 ${steps} 步，还剩 ${left} 步要选方向。`;
    const blocked = why && why.kind === 'push'
      ? `推不动 (${why.col},${why.row}) 的${why.content}（${why.why}）`
      : blockedKind(why) || (why && why.kind === 'wall' ? '走到了棋盘边缘' : null);
    return blocked
      ? `刚才掷出 ${mom} 步，一步也没走出去：${blocked}；这一回合还没结束，要先选方向。`
      : `刚才掷出 ${mom} 步，一步也没走出去，要先选方向。`;
  }
  return `刚才掷出 ${mom} 步，走满 ${steps} 步。`;
}

/** 这一次掷骰的自动直行结果只活到下一屏（与 `mergeJustNotice` 同一套纪律：
 *  不进日志、不进存档，否则每刷新一次日志多一行）。 */
let rollJustNotice = '';

// 玩家自己的移动结果：保留到下一次移动、结束回合或离开页面；重画同屏不消费。
// 引擎每次实际推挤才换记录。不能从累计的 lastPush 反推是谁刚推过。
let playerPush = null;
function capturePlayerPush(before) {
  playerPush = g.lastPush !== before ? g.lastPush : null;
}

// A queued roll is one click's intent, never part of a checkpoint.
let rollAfterBot = false;
let previousStopReceipt = '';
let trialTurn = null;
let trialStop = null;
let trialRepair = null;
let swapPaused = false; // Trial-only presentation stop; never saved or used by forecasts.
let marketDecision = null;
const trialMoney = n => n.toLocaleString();

function buyAtStop(col, row) {
  if (!g.roadCollapse) return buyInvestment(col, row);
  const { deposit } = g.players[0];
  if (!buy(g, col, row)) return false;
  const you = g.players[0];
  marketDecision = { day: g.day, land: coord({ col, row }), spentDeposit: deposit - you.deposit };
  return true;
}

function holdAtMarket(queueRoll = false) {
  marketDecision = { day: g.day, funds: purchaseFunds(g, g.players[0]),
    offered: g.pendingBuy.map(coord) };
  declineBuy(g);
  finishPlayerTurn(queueRoll);
}

function trialRoadLot(cell) {
  const gap = g.roadCollapse?.last?.to;
  return gap && cellAt(g, gap.col, gap.row)?.kind === 'road'
    && Math.abs(gap.col - cell.col) + Math.abs(gap.row - cell.row) === 1 ? gap : null;
}

function addContinueRoll(addBtn, stopRent, settle = finishPlayerTurn) {
  const due = stopRent ? `（先付租 ${stopRent.toLocaleString()}）` : '';
  const button = addBtn(`结束并掷骰${due}`, 'continue-roll', (event) => {
    settle(true);
    // Keyboard activation removes the button; don't let key repeat activate the next action.
    if (event?.detail === 0) focusTurnStatus();
  });
  button.title = '先结算这一停，等对手走完，再掷一次；要先看账或操作地产，请选「结束回合」。';
  return button;
}

function finishPlayerTurn(queueRoll = false) {
  if (g.active !== 0 || g.phase !== 'decide') return;
  rollAfterBot = queueRoll;
  playerPush = null;
  const { cash, deposit, seat } = g.players[0];
  const { day } = g;
  endTurn(g);
  previousStopReceipt = '';
  const cashPaid = cash - g.players[0].cash;
  const depositPaid = deposit - g.players[0].deposit;
  if (g.roadCollapse) trialStop = { day, stop: coord(g.cells[seat]), paidRent: cashPaid + depositPaid };
  if (queueRoll) {
    const { col, row } = g.cells[seat];
    if (cashPaid + depositPaid > 0) {
      previousStopReceipt = `第 ${day} 天停在 (${col},${row})：实付租 ${cashPaid + depositPaid}（现金 ${cashPaid} + 存款 ${depositPaid}）。`;
    }
  }
  render();
  maybeBot();
}

function focusTurnStatus() {
  const hint = $('hint');
  if (typeof hint.focus !== 'function') return;
  hint.tabIndex = -1;
  hint.focus({ preventScroll: true });
  const { top, bottom } = hint.getBoundingClientRect();
  // The fixed action is still available when the player is reading the ledger at the bottom.
  if (top < 0 || bottom > window.innerHeight) window.scrollTo(0, 0);
}

/** 玩家按过的「不买」：`Map<'col,row', { mark, day }>`。`mark` 是他按下那一屏上**现金够不够**
/** 玩家按过的「不买」：`Map<'col,row', { mark, day }>`。`mark` 是**他按下那一屏上买下会怎样**
 *  （口径在 `tape.js` 的 `declineMark()`，与屏上那句「买下这一下就当场破产 / 能再付 N 次租」同一把尺）。
 *  快进只把**他已经给过的答案**往后带：同一块地、同一个后果，就照样拒绕；换了一块地、或买下的
 *  后果变了（现金够了 / 买下会不会送命变了）、或出现别的后果（租金付不出、岔口、方向），就停下交还。
 *  不进存档：它不是玩家状态，只是这一屏的上下文。
 *  为什么需要（独立复跑 2026-11-29）：真实玩家一路停在「买/不买」这一屏，seed 9 从第 6 天到
 *  第 60 天反复被问同样的两块地（(0,1) 与 (0,5) 交替），不把答案带下去就永远没有可代按的路。
 *  为什么要记「后果」而不是「现金够不够」（`.scratch/late/decliner-census.mjs` + 主人 2026-11-29 的边界）：
 *  只记住「拒绕」时，一路答不买的玩家 seed 13 整局 123 次点击、一次出口都没有；而只看现金够不够，
 *  又会把「4,100 买下就死」和「4,500 买下能活」当成同一笔买卖 —— 那不是同一个回答。 */
const declinedLots = new Map();

/** 这一局有效的答案。`day` 一起记是为了**跨局清空**：`restart()` 是整页重载，但测试与探针
 *  在同一个模块里换局（`Object.assign(g, makeGame())`），旧的「不买」会漏给新的一局 ——
 *  `day` 只往前走，所以「记下的天 > 现在的天」一定是上一局留下的。与 `forgoCache` 同一条纪律。 */
function liveDeclines() {
  const out = new Map();
  for (const [k, e] of declinedLots) if (e.day <= g.day) out.set(k, e.mark);
  return out;
}

function rememberDecline() {
  if (g.phase !== 'decide' || !g.pendingBuy) return;
  const mark = declineMark(g);
  for (const c of g.pendingBuy) declinedLots.set(`${c.col},${c.row}`, { mark, day: g.day });
}

/** 把「哪些继续不买、哪些会再问」写成一句能读的话。键上、提示里都用这一句，不另写一份。
 *  分类只问 `tape.js` 的 `declineHolds()`（与快进同一个判据），所以键上说的就是快进会做的。
 *  为什么两件事必须同时说：快进不是一个不做决定的键 —— 它对已经答过的地照旧按不买。
 *  只写「快进到第 N 天」会让玩家以为那几块地还会再问他。 */
function carryText(marks, cap = 3) {
  const held = [], moved = [];
  for (const [k, m] of marks) {
    // 'short'（当时买不起）不进任何一句：它只在「现金已经够了」时才离开 held，
    // 而那样的屏上本来就有真按键（liveChoice() 会返回 'buy'）⇒ 快进键在那一屏之前
    // 就已经停下了，这一句永远印不出来。实测 10 种子 10 个键、0 次
    // （.scratch/late/cash-branch.mjs）；印一句按钮永远不会兑现的话比不印更糟。
    if (m === 'short') continue;
    // 2026-11-30（独立玩家实测抓到）：被对手买走的地不进来。
    // 第 46 天对手买下 (0,1) 之后，第 45/46/47 天的键都还写「另有 5 块没列」—— 数字一个字没变。
    // 一块已经易主的地不可能再卖给玩家，「你继续不买」对它没有意义；把它算进清点，
    // 玩家就会拿「我拒过几块」去对一个已经缩小的集合，账目对不上。
    // 只改**这句话**，不改快进的判据（`liveDeclines()` 仍带着它）：别人手里的一块地
    // 本来就不会再成为报价，所以剔除它不改变任何一次停点。
    const cell = g.cells.find((c) => `${c.col},${c.row}` === k);
    if (cell && cell.owner !== null && cell.owner !== undefined) continue;
    if (declineHolds(g, m)) held.push(k);
    else moved.push(k);
  }
  // 「等 N 块」被独立复跑的玩家读成「一共有 N 块」（列 3 个、再写「等 8 块」，数不出
  // 那是总数还是剩下的）。现在写**剩下几块没列**，让这句话只说自己知道的事。
  const list = (keys) => keys.slice(0, cap).map((k) => `(${k})`).join('、')
    + (keys.length > cap ? ` 等，另有 ${keys.length - cap} 块没列` : '');
  const parts = [];
  if (held.length) parts.push(`答过不买的 ${list(held)} 继续不买`);
  if (moved.length) parts.push(`${list(moved)} 买下的后果变了会再问`);
  return parts.length ? `（${parts.join('；')}）` : '';
}

/** 快进的按钮：文案先报目的地，按下去真的跑，跑完再说做了什么。
 *  刻意不用「跳过后面的天」这种说法：快进只跳「没有按键能改变结果」的那一段，
 *  它会在第一张真决策屏停住——这句话必须写在按钮上，否则玩家会等一张永不停下的屏。
 *  两个版本（中途停下的「快速走到」与一路到结算的「快进到第 N 天」）都要把那句话说完：
 *  主人 2026-11-29 指出的缺口正是「中途版没说它对答过的地做了什么」。 */
function tapeOffer(fromDecide) {
  const probe = structuredClone(g);
  const marks = liveDeclines();
  const carry = carryText(marks);
  // 2026-11-30（独立玩家实测最后一处真缺陷）：这一屏上摆着真买地键、键又是「一路到结算」，
  // 玩家就是把下面那个读成「这些我都不买了，直接看完」。逐屏取证（`.scratch/late/coexist3.mjs`，
  // 8 种子一局一进程，key+buy 同屏 208 屏）**没有一屏是没答过的地**：键只出现在
  // 玩家刚在更早某屏对同一块地按过「不买」的时候（seed 13 的 (0,1)：第 4 天问过、第 6 天重问）。
  // 所以它不是替人做新决定，而是重复他给过的答案 —— 而屏上没有一句话说这件事。
  // 修法是把已有事实写出来，不是把键拿掉（拿掉会把已验过的 122→16 击出口退回去）。
  // 只在这两件事同时成立时加：这一屏确有可点的买地键，且它早先被答过不买、后果没变。
  const reAsk = (() => {
    // 两个版本都要带：中途停下的那种（seed 29/41 第 7 天）同样会与可点买地键同屏。
    // 它到了目的地会停下再问，所以不会替人做新决定；但「下面这个键键并不提你手上那块」
    // 这个读法是一样的，所以那句话也照说。
    if (g.phase !== 'decide') return '';
    const win = g.pendingBuy || [];
    if (!win.length) return '';
    const cash = g.players[0].cash;
    // 与买地键同一把尺（`main.js:1851` 的 `cost0`），不另算一套。
    const cost0 = ECON.landPrice + ECON.buildCost;
    const answered = win.filter((c) => cash >= cost0
      && marks.has(`${c.col},${c.row}`)
      && declineHolds(g, marks.get(`${c.col},${c.row}`)));
    if (!answered.length) return '';
    const at = answered.map((c) => `(${c.col},${c.row})`).join('、');
    // 不用「你早先答过不买」：同一行后面的 `carry` 已经在数「答过不买的 … 继续不买」，
    // 两句并排会把同一块地数两遍，读者得自己减去。这里只说那件屏上看不到的事 ——
    // 「你现在看得见的那块买地键，按快进等于再按一次不买」。
    return `（屏上 ${at} 的买地键＝再按一次不买；后果没变）`;
  })();
  // 决定屏上也提供快进。引擎按当屏可用的按钮区分「不买」与「结束回合」，保证日志相同。
  const r = tapeForward(probe, { declined: marks });
  if (r.stop === 'cap') return null;
  // 前五天一个键都不多：那五天的屏已被独立复验（两条真选择、屏上可比），
  // 加一个「快进」会改变玩家读到的那几屏。这是一条可逆的天数线，不是手感判断。
  if (g.day <= 5) return null;
  if (r.stop === 'live') {
    // 只为了省一天两天不摆这个键：那点点击不值一个新按钮，而前五天正是路线戏所在。
    // 实测（`.scratch/late/live-per-seed.mjs`）seed 1/3/9/29/41 的真按键全在第 1–5 天，
    // 第 6 天起一直到结算都没有第二个。
    // 走完之后的记录屏上，玩家下一步本来只有「结束并掷骰」，所以门槛放到 2 天。
    if (!fromDecide && r.day - g.day < 4) return null;
    if (fromDecide && r.day - g.day < 2) return null;
    return {
      label: `快速走到第 ${r.day} 天（停在「${TAPE_WHY[r.why] || '有能改变结果的按键'}」那屏）${reAsk}${carry}`,
      title: '中间如果出现一张你还没答过的屏（新的一块地、押地凑钱、岔口、方向）就在那里停下，交还给你；'
        + '也不会替你买地。'
        + (carry ? `对已经答过的地：${carry.slice(1, -1)}——只要买下的后果不变，就不再来问你。` : ''),
    };
  }
  return {
    label: `快进到第 ${r.day - 1} 天结算（这段没有新选择）${reAsk}${carry}`,
    title: '从这里到结算，你答过「不买」的那些地照旧不买（与你自己刚按的一样），'
      + '但只在买下的后果与当时相同的那段时间里算数：现金够了、或买下会不会当场破产变了，快进就会停下来再问你一次。'
      + '中间没有新的一块地、也没有岔口或方向要选；用的是同一串骰子、同一个对手，日志一行不少。',
  };
}

function addTapeAction(addBtn, fromDecide = false) {
  const offer = tapeOffer(fromDecide);
  if (!offer) return;
  addBtn(offer.label, 'tape', tapeGo).title = offer.title;
}

const TAPE_WHY = {
  buy: '买地',
  'pledge-then-buy': '押地凑钱买地',
  'pledge-for-rent': '押地付租',
  'pledge-for-upkeep': '押地付维持费',
  fork: '岔口',
  dir: '选方向',
};

function tapeGo() {
  const declined = liveDeclines();
  const r = tapeForward(g, { declined });
  if (r.stop === 'live') {
    tapeNotice = `快进到第 ${r.day} 天，停在这里：${TAPE_WHY[r.why] || '有能改变结果的按键'}。`;
  } else if (r.stop === 'over') {
    tapeNotice = `快进到第 ${r.day - 1} 天结算。中间没有出现你还没答过的选择。`;
  } else {
    tapeNotice = '快进停下了（到了一个要你决定的屏）。';
  }
  checkpoint(g);
  render();
}

function rollPlayer() {
  if (g.active !== 0 || g.phase !== 'idle' || g.players[0].bankrupt) return;
  const before = g.mergeCount || 0;
  const pushBefore = g.lastPush;
  const mom = rollDice(g);
  // 这一次掷骰在撞墙岔口可能问一次（引擎只在「两边能买的地不一样」时才停）。
  armForkAsk(g);
  const r = autoAdvance(g, { pauseAfterSwap: Boolean(g.roadCollapse) });
  if (r.phase === 'road-swap') { showRoadSwap(); return; }
  capturePlayerPush(pushBefore);
  const repair = g.roadCollapse && repairableGap(g);
  const blockedByGap = repair && r.why?.kind === 'wall' && atCoord(repair, r.why.col, r.why.row);
  rollJustNotice = blockedByGap
    ? `走了 ${r.steps} 步后被 ${coord(repair)} 挡住。`
    : rollSentence(mom, r.steps, r.stop, r.phase, g.momentum, r.why);
  captureMerges(before);
  render();
}

/* ── 撞墙岔口：留在这里，还是往前走（普通入口的唯一新提问点）────────────────
 * 只在两边**能买的地不一样**时才出现；一样就不问（引擎 `forkAskDue()` 的门）。
 * 屏上两个读数全部由引擎算（`forkReading()`），不说哪边好。
 */
function forkStay() {
  if (!forkOpen(g)) return;
  if (!stayAtFork(g)) return;
  const me = g.players[0];
  rollJustNotice = `你留在 ${coord(g.cells[me.seat])}，放弃剩余步数，朝${me.facing}不变。现在办这一停的事，还没结租。`;
  render();
}

function forkGo() {
  if (!forkOpen(g)) return;
  // 这一屏的读数就是「按原路线走完」，所以按下去之后沿用同一个 `previewStop()` 报落点，
  // 不在界面里另算一遍步数（屏上说的与走出来的必须是同一个数）。
  const r = forkReading(g);
  const mom = g.momentum;
  goAtFork(g);
  const ph = advance(g);
  rollJustNotice = `刚才掷出 ${mom} 步：往${r.turn.d} 走 ${r.turn.steps} 步，停在 ${coord(r.turn)}。`
    + (ph === 'decide' ? '这一条移动就到头了。' : '');
  render();
  if (ph === 'decide') maybeBot();
}

function renderForkScreen(fork, addBtn) {
  // 只从 `renderActions()` 里调：`addBtn` 是那里的局部函数（写在这里只是为了让
  // 「岔口屏长什么样」与「其他动作区」离得近）。从 `render()` 直接调会抛 ReferenceError，
  // 而那个错会被当成「这一屏没画出来」—— 第一版就这样让整屏停在上一帧。
  const lines = forkLines(fork);
  const here = coord(fork.stay);
  const ahead = coord(fork.turn);
  $('hint').textContent = `还剩 ${g.momentum} 步，前面走不通。两条路的这一停不一样，选一边：`
    + `${lines.stay}；${lines.turn}。点哪边就照哪边结算这一停。`;
  const parcel = (x) => (x.lots ? `可买 ${x.cells.map((k) => `(${k})`).join('、')}` : '无地可买');
  addBtn(`留 ${here} · 付租 ${fork.stay.rent} · ${parcel(fork.stay)}`, 'stop-at-fork', forkStay)
    .title = `不再移动，朝${g.players[0].facing}不变；这一停按脚下四邻结算租金与本回合能买的地。`;
  addBtn(`往${fork.turn.d} 走 ${fork.turn.steps} 步到 ${ahead} · 付租 ${fork.turn.rent} · ${parcel(fork.turn)}`,
    'primary fork-go', forkGo)
    .title = `照原来的路线走完这一回合，停到 ${ahead} 再结算。`;

}

function takeDir(dir) {
  // 岔口屏上那一格就是「往前走」：与按钮同一个动作，不另走一条路。
  if (forkOpen(g)) { forkGo(); return; }
  const before = g.mergeCount || 0;
  const pushBefore = g.lastPush;
  if (!chooseDir(g, dir)) return;
  const ph = advance(g, { pauseAfterSwap: Boolean(g.roadCollapse) });
  if (ph === 'road-swap') { showRoadSwap(); return; }
  capturePlayerPush(pushBefore);
  captureMerges(before);
  render();
  if (ph === 'decide') maybeBot();
}

function showRoadSwap() {
  swapPaused = true;
  render();
  focusTurnStatus();
  // The sticky hint can be visible even when the keyboard left the entire board above it.
  window.scrollTo?.(0, 0);
}

function continueRoadSwap(event) {
  if (!swapPaused) return;
  swapPaused = false;
  advance(g);
  render();
  if (event?.detail === 0) focusTurnStatus();
}

/* ── 渲染 ─────────────────────────────────────────────────────────────── */

const coord = ({ col, row }) => `(${col},${row})`;
// The count describes the choice at that stop, not how many lots can be bought.
const directionBuyChoices = count => count === 1 ? '可买 1 块' : `${count} 块中可买 1 块`;
const atCoord = (spot, col, row) => spot?.col === col && spot.row === row;
const collapseEffect = ({ from, to }) => `你从 ${coord(to)} 走到 ${coord(from)}；「活」路块换到你身后的 ${coord(to)}，立刻变成断口`;

// #1988: same forecast as #1979; one read shared by the table and the board.
function readDirectionCosts() {
  if (g.active !== 0 || g.phase !== 'moving' || !g.pendingDir || RULES.pushable || RULES.merge || RULES.dig) return null;
  return g.pendingDir.map(d => {
    const pv = previewDir(g, d);
    const land = pv && !pv.unknown && pv.seat !== null ? g.cells[pv.seat] : null;
    const collapse = g.roadCollapse?.at ? forecastRoadCollapse(g, d) : null;
    if (!land) return { d, pv, land, collapse };
    const rent = landingRent(g, pv.seat);
    const options = buyableNear(g, { ...g.players[g.active], seat: pv.seat });
    const count = options.length;
    if (!count) return { d, pv, land, rent, count, collapse, offer: '按当前归属和现金，到站无可负担地' };
    // 估收模拟没有带入这条分支的新路网；试玩只比较已知的当回合落点、租金和购地机会。
    if (g.roadCollapse) {
      const roadLots = options.filter(trialRoadLot).map(coord);
      return { d, pv, land, rent, count, collapse, offer: `${directionBuyChoices(count)}，每块 ${ECON.landPrice + ECON.buildCost}`
        + (roadLots.length ? `；${roadLots.join('、')} 邻新路` : '') };
    }
    const left = Math.max(0, LAND_FIT_SOURCE.days - g.day + 1);
    const need = Math.ceil((ECON.upkeepPerLand || 0) * Math.max(0, left - 1) / ECON.rent);
    const estimates = options.map(c => ({ c, hits: Math.round(stopForecast(g, c, { turns: left, reps: 40 }).hits) }));
    const viable = estimates.filter(x => x.hits >= need).length;
    const best = estimates.sort((a, b) => b.hits - a.hits)[0];
    const offer = `${directionBuyChoices(count)}，每块 ${ECON.landPrice + ECON.buildCost}；`
      + (viable ? `${viable} 块预计覆盖持有费` : '仅有预计收不回的地')
      + `；最高 (${best.c.col},${best.c.row}) 估收 ${best.hits} 次／需 ${need} 次`;
    return { d, pv, land, rent, count, offer };
  });
}

function appendDirectionCosts(costs, summary) {
  function add(parent, tag, text) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  const hint = $('hint');
  const table = add(hint, 'table');
  table.className = 'direction-costs';
  const head = add(add(table, 'thead'), 'tr');
  for (const label of ['方向／落点', '付租', '购地机会']) add(head, 'th', label).scope = 'col';
  const body = add(table, 'tbody');
  for (const { d, pv, land, rent, offer, collapse } of costs) {
    const row = add(body, 'tr');
    row.dataset.dir = d;
    const place = add(row, 'th', land ? `${ARROW[d]}${d} (${land.col},${land.row})` : `${ARROW[d]}${d}`);
    place.scope = 'row';
    const motion = land ? turnPhrase(g.momentum, pv.steps)
      : `${pv ? `先走 ${pv.steps} 步，` : ''}路上还会再问你一次`;
    if (motion) add(place, 'small', motion);
    if (collapse) add(place, 'small', '会断路');
    else if (costs.some(c => c.collapse)) add(place, 'small', '这段不塌');
    const repaired = g.roadCollapse?.repaired;
    if (repaired && previewCrossesRepair(g, d)) {
      add(place, 'small', `${d === g.players[0].facing ? '走新路' : '上新路'} ${coord(repaired)}`);
    }
    add(row, 'td', land ? String(rent) : '—');
    add(row, 'td', land ? offer : '落点未定');
  }
  const targetCount = Array.from($('board').children)
    .filter(el => el.classList.contains('candidate') && !el.disabled).length;
  const trade = tradeSentence(costs);
  add(hint, 'div', `${summary}${trade ? ' ' + trade : ''}${costs.some(c => c.count) ? (g.roadCollapse ? ' 也可不买。' : ' 按当前局面模拟，不保证；也可不买。') : ''} 点棋盘上带箭头的 ${targetCount} 格。`);
}

const buyBadge = (i) => ['①', '②', '③', '④'][i] || String(i + 1);

function renderBoard(directionCosts) {
  // #1391：刚挖开那一圈高亮只活一屏（否则它会一直跟着那一格，变成「这一格永久特殊」）。
  const justDug = g.lastDig;
  const trial = g.roadCollapse;
  const collapses = directionCosts?.flatMap(option => option.collapse ? [option] : []) || [];
  const justPushed = g.active === 0 && g.phase !== 'over' ? playerPush : null;
  const board = $('board');
  board.style.gridTemplateColumns = `repeat(${BOARD.cols}, 1fr)`;
  board.innerHTML = '';
  const you = g.players[0];
  const active = g.players[g.active];
  const cands = g.phase === 'moving' && g.pendingDir ? g.pendingDir : [];
  const here = g.cells[active.seat];
  const repair = trial ? repairableGap(g) : null;
  const farSide = repair && cellAt(g, 2 * repair.col - here.col, 2 * repair.row - here.row);
  // #1028：这一屏每个候选方向的推挤预判（坐标现算，一次算好给所有格子用）。
  // 默认盘（pushable=false）时每一项都是 {kind:'off'}，下面的标记一个都不加。
  const fc = cands.map((d) => ({ d, f: pushForecast(g, d) }));
  const key = (c, r) => `${c},${r}`;
  const pushFroms = new Map();
  const pushTos = new Map();
  const blocks = new Set();
  // #3296：买地屏上「可以买的那几块」= 盘面标记的唯一来源，与动作区「买 (c,r)」按钮同一份
  // `g.pendingBuy`（引擎 `advance()` 里那次 `buyableNear()` 的结果）。
  // 为什么要它：这一屏问的是「买哪块 / 不买」，而三块地在这屏的盘面上**一个标记都没有**
  // —— 候选标记只在 `phase==='moving'` 且有 `pendingDir` 时加（下面 `cands`）。
  // 于是「三块」只是 hint 里一句文字里的三个坐标，(5,2)/(6,3)/(5,4) 彼此什么位置关系读不出来，
  // 而那正是这个游戏最要紧的一维。390×844 实测三块格中心 726.6/771.5/816.3、
  // 可视带 81.4 px ⇒ 连「看得见」都不成立（`.scratch/m1layout/RESULT.md`）。
  // ≥2 块才编号：一块地不需要编号，编号会把「只有一块」读成「还有别的可选」。
  // 默认盘、方向屏、其他任何屏：`pendingBuy` 为空 ⇒ 这张表是空的 ⇒ 一个类都不加。
  const buyMarks = new Map();
  if (g.phase === 'decide' && Array.isArray(g.pendingBuy) && g.pendingBuy.length) {
    const n = g.pendingBuy.length;
    g.pendingBuy.forEach((cell, i) => {
      buyMarks.set(key(cell.col, cell.row), {
        idx: i + 1,
        n,
        badge: n > 1 ? buyBadge(i) : '买',
        price: (ECON.landPrice + ECON.buildCost).toLocaleString(),
        cost: ECON.landPrice + ECON.buildCost,   // 盘面格用它判断「这笔买得起吗」
      });
    });
  }
  for (const { d, f } of fc) {
    if (!f.from) continue;
    pushFroms.set(key(f.from.col, f.from.row), d);
    if (f.kind === 'push') pushTos.set(key(f.to.col, f.to.row), d);
    if (f.kind === 'blocked') blocks.add(d);
  }

  for (let r = 0; r < BOARD.rows; r++) {
    for (let c = 0; c < BOARD.cols; c++) {
      const cell = cellAt(g, c, r);
      const el = document.createElement('button');
      el.className = 'cell ' + cell.kind;
      el.dataset.col = c;
      el.dataset.row = r;
      // #663 H4 判据①：49 个格子以前**每一个**都是 tab stop（`.cell` 是 button，从未 disabled），
      // 于是按 Tab 要穿过 49 个不可操作的空格才到得到「掷骰」—— K6 实测死停点 49/51 = 96%。
      // 改成 roving：只有**可操作**（候选）格进 Tab 序，其余 tabIndex=-1（仍可用鼠标点、
      // 仍可被读屏按坐标找到），Tab 序因此等于「本屏真能做的事」。
      // 没有候选格时，整个棋盘退出 Tab 序，焦点只在动作按钮之间走。
      el.tabIndex = -1;
      // #1391：虚空格（只在挖的试验盘上存在）。它是**第三种格**，必须一眼看得出、
      // 且说清「走不进去、可以挖」。默认盘上 kind 只有 road/ground ⇒ 这句逐字同改前。
      const KIND_NAME = { ground: '地块', road: '路面', void: '虚空' };
      el.title = `(${c},${r}) ${KIND_NAME[cell.kind] || cell.kind}`;
      if (cell.kind === 'void') {
        el.textContent = '▨';
        el.title = `(${c},${r}) 虚空：走不进去；站到旁边可以挖成路面（${ECON.digCost}）`;
      }
      // #1391：刚挖开的那一格。挖完通常直接回掷骰屏（那一屏没有候选方向），
      // 不标的话玩家不读日志就说不出刚才挖的是哪一格。
      if (justDug && justDug.col === c && justDug.row === r && cell.kind === 'road') {
        el.classList.add('dig-just');
      }

      if (cell.owner) {
        el.classList.add('owned', cell.owner === 'you' ? 'mine' : 'theirs');
        el.textContent = cell.owner === 'you' ? '■' : '□';
      }
      if (cell.kind === 'ground' && !cell.owner) el.textContent = '·';
      // #1014：路面上的可搬内容。这一行只在有内容时生效（默认盘无内容 ⇒ 逐字节不变）。
      // #1041：三种块各有固定字符，合成出来的第三种种能一眼认出来（不看日志也知道变了）。
      if (cell.content) {
        el.classList.add('has-content', 'kind-' + CONTENT_CLASS[cell.content]);
        el.textContent = CONTENT_GLYPH[cell.content] || '▣';
        el.title = `(${c},${r}) 路面上的${cell.content}`;
      }
      // #1041：刚合成出来的那一格。合成常常直接带进买地屏，没有候选方向也没有预判标记 ——
      // 不标的话玩家不读日志就说不出刚才合成了什么。
      // 同一段路可以先合成再推走，也可以推过去后又合掉；只标还在原处的结果。
      const isPushResult = justPushed?.to.col === c && justPushed.to.row === r && cell.content === justPushed.content;
      if (!isPushResult && RULES.merge && g.lastMerge?.at.col === c && g.lastMerge.at.row === r && cell.content === g.lastMerge.out) {
        el.classList.add('merge-just');
        el.title = `(${c},${r}) 刚合成出来的${g.lastMerge.out}`;
      }

      const occupant = g.players.find((p) => p.seat === r * BOARD.cols + c);
      if (occupant) {
        el.classList.add('occupied');
        if (occupant.id === 'you') el.classList.add('you-here');
        // #1071：站在**有块**的格子上时，早先这里把字符换成「你/对」，把那块从屏上抹掉了 ——
        // 于是「刚合出来的箱就在自己脚下」反而看不见（实测 shot-after-merge：站着的那一格
        // 只写「你」）。现在块仍是主字符，人用小角标（::after）标，两件事同时可见。
        if (cell.content) {
          el.dataset.who = occupant.id === 'you' ? '你' : '对';
        } else {
          el.textContent = occupant.id === 'you' ? '你' : '对';
        }
      }

      // #3296：买地屏的盘面标。与动作区走**同一条**路（`buy()` + `finishPlayerTurn()`），
      // 所以「盘上点这一格」与「按上面的买键」不可能各说一套。
      // 排在候选方向那一段之前：两者互斥（phase 是 decide / moving 二选一），不会同时命中。
      const mark = buyMarks.get(key(c, r));
      if (mark) {
        // 2026-11-27 主人实测的 bug：现金不够时盘面格仍写「这一回合可以买下」，点下去
        // `buy()` 返回 false，而这里无条件 `finishPlayerTurn()` ⇒ **替玩家结束了回合**，
        // 连抵押的机会也没了。盘面与按钮必须说同一句话、走同一条规则：
        //   ① 钱不够：标成买不起（与按钮同一句「现金不够（差 N）」），点它**不结束回合**；
        //   ② 钱够：与按钮完全一致地成交。
        const funds = purchaseFunds(g, you);
        const currency = g.roadCollapse ? '现金和存款' : '现金';
        const shortHere = mark.cost - funds;
        el.classList.add(shortHere > 0 ? 'buyable-broke' : 'buyable');
        el.disabled = false;
        el.tabIndex = 0;
        el.dataset.buy = String(mark.idx);
        el.textContent = mark.badge;
        el.title = shortHere > 0
          ? `(${c},${r}) 无主地，但${currency}不够：要 ${mark.price}，你现在 ${funds.toLocaleString()}`
            + `（${currency}不够（差 ${shortHere.toLocaleString()}））。点这一格不会买下、也不会结束这一回合。`
          : `(${c},${r}) 无主地，这一回合可以买下（${mark.price}：地 ${ECON.landPrice.toLocaleString()}`
            + ` + 建 ${ECON.buildCost.toLocaleString()}）。点这一格等于按「买 (${c},${r})」。`
            + (mark.n > 1 ? ` 这一回合只能买一块：按任意一块或按「不买」，另 ${mark.n - 1} 块这一回合就买不到了。` : '');
        el.addEventListener('click', () => {
          const bought = buyAtStop(c, r);
          if (!bought) {
            // 没成交就不能动回合：说明一句，留在这一屏（玩家还可以去抵押或按「不买」）。
            mortgageNotice = `买不了 (${c},${r})：${currency} ${purchaseFunds(g, you).toLocaleString()} 不够`
              + ` ${mark.cost.toLocaleString()}（差 ${Math.max(0, mark.cost - purchaseFunds(g, you)).toLocaleString()}）。`;
            render();
            return;
          }
          finishPlayerTurn();
        });
      }

      // 选方向时候选格高亮，并且可点。候选格上直接写出「往这边还能直行几格」——
      // 这是这一下唯一能用来比较的量（动量按步数花，走得远就是这一回合多走）。
      for (const d of cands) {
        const [dc, dr] = DIRS[d];
        const nc = here.col + dc, nr = here.row + dr;
        if (nc === c && nr === r) {
          const run = straightRun(g, cell, d);
          const branch = roadNeighbors(g, cell);
          el.classList.add('candidate');
          el.disabled = false;
          // 候选格是本屏唯一可操作的棋盘格 ⇒ 唯一进 Tab 序的格子（见上面的 roving 说明）。
          el.tabIndex = 0;
          el.dataset.dir = d;
          el.dataset.run = String(run);
          el.dataset.branch = String(branch);
          // 落点：这一拐之后会停在哪一格。直行格数在矩形路网上左右镜像相等
          // （300 局实测 100% 相同）⇒ 它不能当选择依据；能比的是落点。
          const cost = directionCosts?.find(x => x.d === d);
          const pv = cost ? cost.pv : previewDir(g, d);
          const land = pv && !pv.unknown && pv.seat !== null ? g.cells[pv.seat] : null;
          const rent = land ? landingRent(g, pv.seat) : 0;
          el.dataset.land = land ? `${land.col},${land.row}` : 'unknown';
          el.dataset.rent = String(rent);
          if (trial) el.dataset.trialDirection = d;
          el.textContent = trial ? ARROW[d] : land ? `${ARROW[d]} →(${land.col},${land.row})` : `${ARROW[d]} …`;
          // #1071：候选格 title 也说出「停在这里会合出什么」—— 棋盘这条路易读性最高，
          // 与方向按钮/hint 三处同源（都过 `mergeCandidate()` 与同一句构造）。
          const mline = RULES.merge ? mergeForecastLine(d, forecastMergeTurn(g, d)) : '';
          // #1160：title 也带同一句 —— 与 hint 共用 turnPhrase()，不另写一份。
          const landTxt = land
            ? `往${d}：这一回合会停在 (${land.col},${land.row})，付租 ${rent}`
              + (turnPhrase(g.momentum, pv.steps) ? `，${turnPhrase(g.momentum, pv.steps)}` : '')
            : `往${d}：路上还会再问你一次，落点现在算不出来`;
          el.title = mline ? `${landTxt} · ${mline}` : landTxt;
          if (cost && land) {
            // 试玩上方已经有落点和买地对照，窄屏格内只留箭头和状态角标。
            if (!trial) {
              el.classList.add('candidate-cost');
              const brief = document.createElement('small');
              brief.textContent = `租${cost.rent} · 候选${cost.count}`;
              el.appendChild(brief);
            }
            el.title += `；${cost.offer}`;
          }
          // #1071：棋盘候选格与动作区按钮走**同一条**路（早先这里是另一份
          // chooseDir+advance+render，于是合成提示只在按钮那条路上出现）。
          el.addEventListener('click', () => takeDir(d));
        }      }

      if (trial) {
        if (atCoord(trial.at, c, r)) {
          el.classList.add('collapse-road');
          el.dataset.collapseLabel = '活';
          el.title += ' · 活路块：踩上它，来路可能塌下';
        }
        if (collapses.some(({ collapse }) => atCoord(collapse.to, c, r))) {
          el.classList.add('collapse-target');
          el.dataset.collapseLabel = '将断';
          el.title += ' · 走带「会断路」标记的方向时这里会塌';
        }
        if (atCoord(trial.last?.to, c, r)) {
          if (cell.kind === 'ground') {
            el.dataset.collapseLabel = '地';
            el.title += ' · 由断口开发，仍不能走';
          } else {
            const broken = cell.kind === 'void';
            el.classList.add(broken ? 'collapse-void' : 'collapse-repaired');
            el.dataset.collapseLabel = broken ? '断' : '通';
            el.title = broken ? `${coord(cell)} 断路：虚空，不能走、不能买`
              : `${coord(cell)} 已挖通：公共路面，能走、不能买`;
          }
        }
        if (farSide?.kind === 'road' && atCoord(farSide, c, r)) {
          el.classList.add('repair-far-side');
          el.dataset.collapseLabel = '可通';
          el.title += ` · 挖通 ${coord(repair)} 后可直达这段路`;
        }
        if (swapPaused && atCoord(trial.last?.from, c, r)) {
          el.classList.add('swap-arrival');
          el.dataset.collapseLabel = '你到';
          el.title += ' · 你刚换到这一格';
        }
        const pick = collapses.find(({ d }) => d === el.dataset.dir);
        if (pick) el.title += ` · ${collapseEffect(pick.collapse)}`;
      }

      // #1028：在停下来的方向屏或买地屏上，不用悬停也能认出刚移动的块。
      if (isPushResult) {
        el.classList.add('push-just');
        el.title += ` · 你刚把 (${justPushed.from.col},${justPushed.from.row}) 的${justPushed.content}推到这里`;
      }
      // #1028：推挤预判的两格标记。头一格（角色会走进去的那格）与货将被推去的格
      // 分别带 `.push-from` / `.push-to`，推不动时带 `.push-block`。
      // 默认盘上 pushFroms/pushTos/blocks 都是空的 ⇒ 这一段不执行，棋盘与改前逐字节相同。
      const hitsPush = pushFroms.has(key(c, r)) || pushTos.has(key(c, r));
      if (hitsPush || blocks.size) {
        if (pushFroms.has(key(c, r))) {
          const d = pushFroms.get(key(c, r));
          const f = fc.find((x) => x.d === d).f;
          el.classList.add('push-from');
          el.dataset.pushFrom = d;
          if (f.kind === 'push') el.classList.add('push-to-' + 'ok');
          if (f.kind === 'blocked') { el.classList.add('push-block'); el.dataset.pushWhy = f.why; }
          el.title = `${el.title} · 往${d}：${pushSentence(g, d)}`;
        }
        if (pushTos.has(key(c, r))) {
          const d = pushTos.get(key(c, r));
          el.classList.add('push-to');
          el.dataset.pushTo = d;
          el.title = `${el.title} · 往${d} 时这块会被推到这里`;
        }
      }
      board.appendChild(el);
    }
  }
  // 用完即清：下一屏不再标（`g.lastDig` 只作这一屏的输入）。
  if (justDug) g.lastDig = null;
}

function renderStats() {
  for (const p of g.players) {
    const key = p.id === 'you' ? 'you' : 'bot';
    $(key + '-cash').textContent = p.cash.toLocaleString();
    $(key + '-deposit').textContent = p.deposit.toLocaleString();
    const n = g.cells.filter((c) => c.owner === p.id).length;
    $(key + '-land').textContent = String(n);
  }
  // #1730（纯显示缺陷）：窄且矮的视口下，侧栏的「现金/存款」会整块掉出首屏。
  // 先试过给棋盘封顶高度：6 种子 262 张 decide 屏里只修好 175 张，**87 张仍掉出**
  // （hint 高到 258px 时，hint+棋盘+侧栏在 600px 里装不下）；改 flex 那版 262/262 全掉出，已全回退。
  // 真正的修法不靠布局猜：顶栏 `#status` 本来就在首屏顶部、高度固定、不受 hint 影响，
  // 而它原来只报「资产」（现金+存款合并）—— 那恰好是玩家算不出缺口的那把尺子。
  // 现在把**两本账分开**放进顶栏；侧栏原样保留（宽屏仍然好读）。
  const assets = g.players.map((p) => `${p.name} ${assetsOf(g, p).toLocaleString()}`).join(' · ');
  const me = g.players[0];
  const books = `现金 ${me.cash.toLocaleString()} · 存款 ${me.deposit.toLocaleString()}`;
  // #1342（用户亲见的第二处事实错误）：终局时这里照样拼「X的回合」，屏上走成
  // 「第 61 天 · 你的回合」—— 那是把结算态说成还在等谁走。
  // 终局是**结算**，没有轮次；天数走 `displayDay()`，与结算原因句、日志天头同一个派生值
  // （#4501 B：这三处原来各写一套，屏上能出现 61 / 60 / 60 三种数）。
  const shownDay = displayDay(g);
  $('status').textContent = g.phase === 'over'
    ? `第 ${shownDay} 天 · 本局已结束 · ${books} · 资产 ${assets}`
    : `第 ${shownDay} 天 · ${g.players[g.active].name}的回合 · ${books} · 资产 ${assets}`;
}

let lastLogPush;
/** 上一次重绘**之前**日志窗的滚动位置。`null` = 本帧还没捕获。
 * 为什么要在清空之前记：`ol.innerHTML = ''` 会把滚动位置归零，等清完再问「刚才在哪」
 * 已经没人记得了 —— 那正是第一版丢失读者位置的根源。 */
let logViewBefore = null;
/** T19：把一行租金的算式摊开在动作区上方（不弹窗、不盖盘面）。
 * 为什么不用 alert / 覆盖层：原型是 `file://` 双击就能玩的东西，一个 `alert` 会把「读」变成
 * 「打断」；而盘面就在旁边，指着它读才是这个游戏的学习方式。
 * 显示的是 `explainLine()` 的**返回值**，一行不多编：它答不出的东西这里不会出现。 */
function showTrace(line, why, lineId) {
  const box = $('trace');
  if (!box) return;
  /* 这张详情说的是**当时那笔交易**（§5 T19 的三条纪律）：先给这一行的账面，
   * 再给“这一停还有谁也在收”，最后才说“现在”——而且现在只说事实，不改写结论。
   * 为什么要把“现在”单独说：那块地可能已经被抵押、换了主，甚至常量变了；
   * 但玩家问的是「当时为什么扣我这 200」，不是「现在这局是什么样」。 */
  const rows = [`为什么是 ${why.paidActual}？`, why.formula];
  if (why.factsKnown && why.shortfall > 0) {
    rows.push(`· 这一行应收 ${why.due}，实付 ${why.paidActual}，差 ${why.shortfall} 没付`);
  }
  // 没有事实时把「未知」印出来（value 为 null），而不是少一行让人以为本来就没有。
  rows.push(...why.terms.map((t) => (t.value === null ? `· ${t.what}` : `· ${t.what} = ${t.value}`)));
  if (why.alsoPaidCells && why.alsoPaidCells.length) {
    rows.push(`· 这一停里还有 ${why.alsoPaidCells.join('、')} 真的收到了钱（各收一次单价）`);
  } else if (why.paidCells) {
    rows.push('· 这一停只有上面这一块真的收到了钱');
  }
  // 「现在」两条，只在真的变了的时候才说；用的是 now* 字段，与这笔账的结论无关。
  if (why.nowMortgaged) rows.push('· 这块地现在是抵押中（抵押期间不产生租金；这条与上面那笔账无关）');
  if (why.nowOwner && why.nowOwner !== why.owner) {
    rows.push(`· 这块地现在归 ${why.nowOwner}（当时是 ${why.owner}）`);
  }
  rows.push(why.agrees === null
    ? '· 这份记录里没有应收，所以账面对不对得上也说不了'
    : (why.agrees
      ? `· 账面自洽：实付 ${why.paidActual}${why.shortfall ? ` + 缺口 ${why.shortfall}` : ''} = 应收 ${why.due}`
      : `· 账面对不上：实付 ${why.paidActual} + 缺口 ${why.shortfall} ≠ 应收 ${why.due}（这条要查）`));
  box.textContent = rows.join('\n');
  box.hidden = false;
  if (box.setAttribute) box.setAttribute('aria-live', 'polite');
  // 再点同一行就收起来：一个开关，不需要关按钮。
  /* 开关按**身份**判，不按文本：同文本的两笔是不同的两行。 */
  const key = lineId === undefined ? line : String(lineId);
  if (box.dataset && box.dataset.lineId === key) {
    box.hidden = true;
    box.dataset.lineId = '';
    box.dataset.line = '';
    return;
  }
  if (box.dataset) { box.dataset.lineId = key; box.dataset.line = line; }
}

function renderLog() {
  const ol = $('log');
  if (typeof ol.scrollHeight === 'number' && typeof ol.clientHeight === 'number'
    && ol.scrollTop !== undefined) {
    const max = Math.max(0, ol.scrollHeight - ol.clientHeight);
    logViewBefore = { scrollTop: ol.scrollTop, atBottom: ol.scrollTop >= max - 2 };
  }
  ol.innerHTML = '';
  // #712：窗口从 8 行改到 14 行。G03 修好之后一个回合最多写 11 行（实测 6876 回合：
  // 中位 6、p99 10、max 11），8 行窗口会把同一回合开头的「回合收入」挤出去 ——
  // 那就等于把刚补上的源又藏起来。存档侧 LOG_KEEP 同步改成 14，否则刷新后只剩半截。
  /* 从**末尾**取最近 LOG_SHOWN 行，并带上各自的行 id：同文本的两笔交易必须能分开
   * （主人复现过「同一人两次停在 (1,2)、两次都付 282」，文本一模一样）。 */
  const start = Math.max(0, g.log.length - LOG_SHOWN);
  for (let i = start; i < g.log.length; i++) {
    const line = g.log[i];
    const lineId = Array.isArray(g.logIds) ? g.logIds[i] : undefined;
    const li = document.createElement('li');
    li.textContent = line;
    if (lineId !== undefined && li.dataset) li.dataset.lineId = String(lineId);
    /* T19：这一行背后的数是怎么算的？能答的行才可以点。
     * 规矩：**只有 `explainLine()` 真能算出东西的行才可点**（目前是租金行）。答不出的行
     * 保持纯文本、不加 `tabindex`、不装按键——宁可不可点，也不做一个点了什么都不发生的东西。
     * 可点性用真 `<button>` 语义做不到（`<li>` 里再套按钮会把文字割成两段），所以用：
     *   `tabindex=0` + `role=button` + 键盘 Enter/Space + 视觉上的虚下划线（鼠标与键盘都看得见）。 */
    const why = explainLine(g, line, lineId);
    if (why) {
      li.classList.add('traceable');
      li.dataset.trace = 'rent';
      li.title = '点这一行看这个数怎么来的（也可以 Tab 到这里按 Enter）';
      if (typeof li.setAttribute === 'function') {
        li.setAttribute('role', 'button');
        li.setAttribute('tabindex', '0');
      }
      const open = () => showTrace(line, why, lineId);
      li.addEventListener('click', open);
      li.addEventListener('keydown', (e) => {
        const k = e && (e.key || e.code);
        if (k === 'Enter' || k === ' ' || k === 'Spacebar' || k === 'Space') {
          if (typeof e.preventDefault === 'function') e.preventDefault();
          open();
        }
      });
    }
    ol.appendChild(li);
  }
  /* T11（2026-11-27 修，两轮）：日志窗要**同时**满足两件事，而且不能靠开关：
   *   ① 默认跟随新消息——不翻的时候，最新一行永远在窗底可见；
   *   ② 玩家往上翻时**保住他的位置**——他翻上去正是在追查「刚才谁付了多少钱」，
   *      这时候把他弹回底部，等于把过程又藏起来。
   * 做法就是聊天窗那条最简单、也最难搞错的规则：**重绘前它在不在底部**。
   * 在底部 ⇒ 钉到底（跟随）；不在底部 ⇒ 把 scrollTop 原样还回去（保住位置）。
   * 不需要「跟随/暂停」开关：状态就是他自己滚到哪，读者不用学任何新东西。
   * 为什么要还回去而不是「不动就行」：下面 `ol.innerHTML = ''` 会把滚动位置清成 0，
   * 不显式还原，回看的人每次重绘都会跳到最顶上——那和跳到最底下一样糟。
   * 第一版只做了 ①（无条件钉底），被玩家抓到「翻上去又被弹回底部」；这一版把 ② 补上。
   * 先问这层有没有布局：`dom-stub.mjs` 里没有 scrollHeight/scrollTop（写进去不抛但没意义），
   * 所以按本文件别处相同的写法先看它是不是数。 */
  if (typeof ol.scrollHeight === 'number' && typeof ol.clientHeight === 'number'
    && ol.scrollTop !== undefined) {
    const before = logViewBefore;          // 重绘前捕获（见函数开头）
    const max = Math.max(0, ol.scrollHeight - ol.clientHeight);
    // 2px 容差：缩放/亚像素下「贴底」不会正好等于 max，差一两像素就被当成「读者翻上去了」。
    ol.scrollTop = before.atBottom ? max : Math.min(before.scrollTop, max);
  }
  logViewBefore = null;
  lastLogPush = g.lastPush;
}

/** #1342：终局那一句的出口。刷新**不能**重开 —— `save.js` 的 `PHASES` 只存 idle/decide，
 *  终局不入档，restore() 会把玩家送回第 60 天那个检查点（实测见 `.scratch/1342/probe/reload.mjs`）。
 *  真出口是下面那个按钮。一处定义、三支共用，避免以后只改一两支又分家。 */
/* #4501 A：方位词不能写死。`#actions` 在 `aside#side` 里，而 `#side` 的落点由宽度决定：
 * 宽屏（>860px）是两列、侧栏在棋盘**右侧**；`style.css` 的 860px 断点把它塔成一列，
 * 侧栏整块落在棋盘**之下**。所以「点上面那个按钮」在两种布局里都是错的（宽屏在右、窄屏在下）。
 * 不改断点、不搬按钮（搬进 hint 上方实测会把买地键挤出首屏），只把方位词改成**量出来的**。 */
function restartDirection() {
  /* 桩环境没有布局 ⇒ 量不出来。这时**不写方位词**，而不是猜一个：一句指错方向的指示
   * 比一句不带方向的话更贵。 */
  if (typeof getComputedStyle !== 'function' || typeof window.innerWidth !== 'number') return '';
  const bar = $('actions');
  const hint = $('hint');
  if (!bar || !hint || typeof bar.getBoundingClientRect !== 'function'
      || typeof hint.getBoundingClientRect !== 'function') return '';
  const b = bar.getBoundingClientRect();
  const h = hint.getBoundingClientRect();
  if (!b || !h || (!b.width && !b.height)) return '';
  /* 两列：动作区整个在 hint 右边界之外 ⇒ 读作「右侧栏」。
   * 塔列：动作区在 hint 下边界之下 ⇒ 读作「下方」。
   * 两者都不是（例如同一列但并排叠着）⇒ 不写方位，只点按钮名。 */
  if (b.left >= h.right - 1) return '右侧栏里的';
  if (b.top >= h.bottom - 1) return '下方那只';
  return '';
}

/** 终局那一句里的「重开」指示。**每次要用时现算**，不存常量 —— 方位随布局变。 */
function overRestartSentence() {
  if (ROAD_COLLAPSE_TRIAL) return '点「重开一局」可重走另一支。';
  return `要开新局点${restartDirection()}「重开一局」—— 刷新会读回本局最后一个检查点，不会开新局。`;
}

// 普通局只留一个可重走的决定。优先选最近成交的一笔，避免随后重复的
// “不买”挤掉它。全局没买才取最近一次买得起的拒绝。刷新后只恢复普通档。
let retryPoint = null;
let lastFinish = null;

function investmentPoint(choice) {
  if (modeOf() !== 'default' || g.active !== 0 || !g.pendingBuy?.length
      || g.players[0].cash < ECON.landPrice + ECON.buildCost) return null;
  if (!choice && retryPoint?.choice) return null;
  // 整体克隆，保留 pendingBuy 与 cells 对同一格的引用以及骰子流状态。
  return { game: structuredClone(g), declines: new Map(declinedLots), choice };
}

function retryInvestment() {
  if (g.phase !== 'over' || !retryPoint) return;
  const { game, declines, choice } = retryPoint;
  lastFinish = {
    day: game.day, lot: choice, choice: choice ? '买 ' + coord(choice) : '不买',
    assets: assetsOf(g, g.players[0]), rival: assetsOf(g, g.players[1]),
  };
  retryPoint = null;
  for (const key of Object.keys(g)) delete g[key];
  Object.assign(g, game);
  declinedLots.clear();
  for (const [key, value] of declines) declinedLots.set(key, value);
  forgoCache.clear();
  previousStopReceipt = '';
  rollAfterBot = false;
  const trace = $('trace');
  if (trace) { trace.hidden = true; trace.dataset.lineId = ''; }
  tapeNotice = `回到第 ${g.day} 天。上次你选了「${lastFinish.choice}」，这次呢？`;
  render();
  $('hint').scrollTop = 0;
  window.scrollTo(0, 0);
  focusTurnStatus();
}

function finishComparison(you) {
  const { day, choice, assets, rival, lot } = lastFinish;
  const diff = assetsOf(g, you) - assets;
  const change = diff === 0 ? '不变' : (diff > 0 ? '多了 ' : '少了 ') + Math.abs(diff).toLocaleString();
  const summary = document.createElement('div');
  summary.className = 'retry-summary';
  const headline = document.createElement('strong');
  headline.textContent = `同骰再战 · 你的资产${change}`;
  summary.appendChild(headline);
  const owner = lot && cellAt(g, lot.col, lot.row).owner;
  const now = lot && owner !== you.id
    ? (owner == null ? '这块地最终无人持有。' : '这块地最终归了对手。') : '';
  summary.append(`上局第 ${day} 天选「${choice}」，你 ${assets.toLocaleString()}、对手 ${rival.toLocaleString()}。${now}`);
  return summary;
}

function buyInvestment(col, row) {
  const point = investmentPoint({ col, row });
  if (!buy(g, col, row)) return false;
  if (point) retryPoint = point;
  return true;
}

function ordinaryReplayHint(you) {
  const { complete, earned, paid, best } = rentRecap(g, you);
  const scope = complete ? '本局' : '保留的账本里';
  const rent = `${scope}实收租 ${earned.toLocaleString()}，付租 ${paid.toLocaleString()}`
    + (best ? `；${best.at} 实收 ${best.amount.toLocaleString()}` : '') + '。';
  const revisit = retryPoint
    ? `第 ${retryPoint.game.day} 天你${retryPoint.choice ? '买了 ' + coord(retryPoint.choice) : '没买地'}。回去重选会替换存档。也可`
    : '';
  const next = `${revisit}点${restartDirection()}「重开一局 · 同一串骰子」从头玩。`;
  return rent + next;
}

function addGapActions(you, addBtn) {
  const repair = repairableGap(g);
  if (!repair) return null;
  const fee = ECON.digCost;
  const button = addBtn(`挖通 ${coord(repair)} · 付 ${fee}`, 'repair', (event) => {
    const result = dig(g, repair.col, repair.row);
    if (!result.ok) digNotice = `没挖成：${result.why}。`;
    else trialRepair = { day: g.day, gap: coord(repair), fee };
    render();
    if (event?.detail === 0) focusTurnStatus();
  });
  button.disabled = you.cash < fee;
  if (button.disabled) button.textContent += '（现金不够）';
  const cost = developGapCost();
  /* #4395：4,500 那一档的两个数（资产只记 4,000、往后≈N 次）写在**紧贴着这一排按键的报价里**，
   * 而不是塞进按键本身：360×640 下这两个键是并排的，把数字塞进「开发」那个键会让它换行、
   * 把底栏抬高一行，反而盖住棋盘上玩家脚下那格（实测：`road-response-replay` 的
   * 「local board clipped」就红了）。按键保持一行，数字在它正上方的报价里，两个宽度都不需滚动。 */
  const develop = addBtn(`开发 ${coord(repair)} · 付 ${trialMoney(cost)}`, 'buy', (event) => {
    if (!developGap(g, repair.col, repair.row)) digNotice = '没开发成：需要相邻的断口和足够现金。';
    render();
    if (event?.detail === 0) focusTurnStatus();
  });
  develop.disabled = you.cash < cost;
  if (develop.disabled) develop.textContent += '（现金不够）';
  return repair;
}

/** 「这一屏的账」的正文。**只有一个出口**：`renderActions()` 在开头每帧重置 `openingMath`，
 *  每一支谁要写就整句覆盖（今天只有开局那一屏的 `compactOpening` 与 `rollJustNotice`），
 *  `render()` 结尾再由 `syncAssetMath()` 拼上资产构成、写进侧栏一句**常驻的普通文字**。
 *
 *  为什么不再做成可折叠的控件（#4465，两次实测决定）：
 *   ① 它原来是个 `<details>`，而 `renderActions()` 第一行每帧 `hidden = true`，只有第 1 天那张
 *      三块地的买地屏把它放出来。读屏同伴第 5 天按的是那个位置 —— 那时实测 `hidden=true`、
 *      盒子 0×0、`elementFromPoint` 命中 `BODY`，自然什么都不会发生（`.tmp/howpanel/probe.py`）。
 *   ② 把它改成每帧显示、仍用 `<details>` 之后，它确实能打开了，但**每屏多一个 Tab 停位**：
 *      六组键盘实测全部从 14 键变 15 键（`game/story/keyboard-buy.json`）。
 *  而读者要的本来就是那句话本身，不是开关（`.read-4443/read2/play-notes.md` §11：
 *  「屏幕上没有一句写资产 = 现金 + 存款 + 地价」，等式是他自己反推的）。所以：**一句话，常驻，不可聚焦**。 */
/** `openingMath`：这一屏专属的账（今天只有开局那张买地屏）。空 = 这一屏没有专属的账。 */
let openingMath = '';

/** 资产与存款的构成。**算式不在这里重写一份**：每一项都从 `assetsOf()` 用的同几个量现算，
 *  末行给出 `assetsOf()` 的返回值本身，所以这句话不可能与顶栏那个数分家
 *  （`ui.smoke` 的 `侧栏·资产构成…` 用两种局面逐字对上）。 */
function assetMathLines(g, me) {
  if (me.bankrupt) return ['资产：你已破产，按规则记 0。'];
  const lands = g.cells.filter((c) => c.owner === me.id);
  const mortgaged = lands.filter((c) => c.mortgaged);
  const land = lands.length * landValue();
  /* 抵押的债 = 今天赎回要付多少（`assetsOf()` 扣的就是这个，含已计的利息）。 */
  const debt = mortgaged.reduce((s, c) => s + (unmortgageCost(g, c) || 0), 0);
  const parts = [`现金 ${me.cash.toLocaleString()}`, `存款 ${me.deposit.toLocaleString()}`];
  if (lands.length) parts.push(`地价 ${land.toLocaleString()}（${lands.length} 块 × ${landValue().toLocaleString()}）`);
  if (debt) parts.push(`− 抵押的债 ${debt.toLocaleString()}（${mortgaged.length} 块，按今天赎回落）`);
  const lines = [`资产 = ${parts.join(' + ').replace(/ \+ − /g, ' − ')} = ${assetsOf(g, me).toLocaleString()}。`];
  lines.push('存款：别人付给你的租直接进这里；你付租先掏现金、不够才动存款。');
  if (lands.length) lines.push('地价按买入价计回资产（抵押中的地也照原价计，只在下面把赎回要还的钱扣掉）。');
  return lines;
}

// 侧栏和棋盘是不同的布局容器。窄屏只移资产说明，放在吸顶区外，
// 让它能随页面滚走，给岔路留出点击空间。宽屏还原到玩家卡。
if (typeof window.matchMedia === 'function' && $('asset-math')) {
  const math = $('asset-math');
  const card = math.parentElement;
  const narrow = window.matchMedia('(max-width: 860px)');
  function placeAssetMath() {
    if (narrow.matches) $('board-pane').prepend(math);
    else card.append(math);
  }
  narrow.addEventListener('change', placeAssetMath);
  if (narrow.matches) placeAssetMath();
}

function syncAssetMath() {
  const side = $('asset-math');
  if (side) side.textContent = assetMathLines(g, g.players[0]).join('\n');

  /* ② 棋盘下方那张折叠卡：**只在开局那张三块地的买地屏**上出现，与改前逐字逐位置相同。
   * 它装的是那一屏专属的估算（`openingMath`），不是资产定义 —— 资产定义常驻页面。
   * 为什么不在其余屏也把它放出来：它跟着棋盘走，1280×900 第 3 天落在 y=921–966（视口 900），
   * 360×640 更在首屏外；而把它挪进侧栏会把第 1 天那一屏从 900px 撑到 1051px、
   * 把买地键从 y=487 推到 711（实测 `.tmp/howpanel/compare_h.py`）。
   * 一句话：资产定义留在侧栏（常驻、免费），开局估算留在原地（不动布局）。 */
  const box = $('opening-land-details');
  if (!box) return;
  box.hidden = !openingMath;
  if (!openingMath) return;
  /* 正文与标题都**逐字保持上一版**：正文就是 `openingMath` 本身，标题由 HTML 写死（`怎么算的？`）。
   * 本片只需要「侧栏多一句资产等式」，没有理由顺带动这张卡的两个字 —— 动了就违反
   * 「普通局前五日逐字不变」那条声明（实测 `.tmp/howpanel/first5text.py` 抓到的就是这个）。 */
  $('opening-land-math').textContent = openingMath;
}

function renderActions(directionCosts) {
  openingMath = '';
  const box = $('actions');
  box.innerHTML = '';
  const you = g.players[0];
  const isYourTurn = g.active === 0;
  const addBtn = (label, cls, fn) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = 'act ' + (cls || '');
    b.addEventListener('click', fn);
    box.appendChild(b);
    return b;
  };

  if (swapPaused) {
    const { from, to } = g.roadCollapse.last;
    $('hint').textContent = `换位完成：你从 ${coord(to)} 到了 ${coord(from)}；「活」路块退到 ${coord(to)}，在那里变成了断口。`
      + ` 身后不能原路返回。还剩 ${g.momentum} 步；继续走完再买地、结租。`;
    addBtn(g.momentum ? '继续移动' : '办理这一停', 'primary swap-continue', continueRoadSwap);
    return;
  }

  // 撞墙岔口屏：这一屏只问一件事（留在这里 / 往前走），所以先把它画完就返回 ——
  // 不让下面的买地/抵押/掷骰键混进来（那会让玩家以为这一屏还能干别的）。
  // ⚠ 必须写在 `addBtn` 定义**之后**：`const` 有暂时性死区，写在前面会抛 ReferenceError，
  // 而那个错在浏览器里表现为「整屏停在上一帧」，极难看出来（第一版就是这样）。
  if (g.forkScreenReading) {
    renderForkScreen(g.forkScreenReading, addBtn);
    return '';
  }

  if (g.phase === 'over') {
    const v = winner(g);
    const score = v.ranked
      .slice()
      .sort((a, b) => b.assets - a.assets)
      .map((r) => `${r.name} ${r.bankrupt ? '已破产' : r.assets.toLocaleString()}`)
      .join(' · ');
    // 两条收束路径要能读得出来（§2.4）：破产先行（判定链第 1 行）还是天数到顶（第 3 行）。
    const whyText = v.byLine === 'survival'
      ? `${g.players.filter((p) => p.bankrupt).map((p) => p.name).join('、')}破产，只剩 ${v.winners.map((w) => w.name).join('、')} 一个`
      : `第 ${displayDay(g)} 天走完，按资产判`;
    // #1342（用户亲见的第一处事实错误）：三支原来都写「刷新页面可以重开」。实测（`.scratch/1342/probe/reload.mjs`，
    // seed 25 走到 over 后读同一份 storage）：`save.js` 的 `PHASES` 只含 idle/decide ⇒ 终局从不入档，
    // restore() 读回的是**第 60 天那个检查点**（phase=decide、active=1），再走完仍是这个结算。
    // 真正能开新局的是下面那个按钮（`restart()` → clearSave() + reload）。所以据此改口，不按注释改。
    const ordinary = modeOf() === 'default';
    const replayHint = ordinary ? ordinaryReplayHint(you) : overRestartSentence();
    if (v.byLine === 'none') {
      $('hint').textContent = `全员破产，无胜者、平局。终局：${score}。${replayHint}`;
    } else if (v.tied) {
      $('hint').textContent = `${whyText}，${v.winners.map((w) => w.name).join(' 与 ')} 并列第一（资产 ${v.winners[0].assets.toLocaleString()}，现金也相同）。终局：${score}。${replayHint}`;
    } else {
      const w = v.winners[0];
      $('hint').textContent = `${whyText}，${w.name} 赢（资产 ${w.assets.toLocaleString()}）。终局：${score}。${replayHint}`;
    }
    if (ordinary && retryPoint) {
      addBtn(`回到第 ${retryPoint.game.day} 天 · 重新选`, 'primary', retryInvestment);
    }
    addBtn(ordinary ? '重开一局 · 同一串骰子' : '重开一局', ordinary && retryPoint ? '' : 'primary', restart);
    return;
  }
  if (!isYourTurn) {
    $('hint').textContent = rollAfterBot ? '对手在走；轮到你时掷一次。' : '对手在想…';
    return;
  }

  // #840：每回合开始那一屏报「收支骨架」。为什么不在买地屏：
  // `.scratch/818/` 量出 42 个「买为死因」的局里 27 个（64%）一次买前警告也没亮，
  // 逐个重放后死因 27/27 是租金、死时持地 2–3 块、死时现金中位 80 ⇒
  // 不是某一屏的决定，而是**累积剪刀差**：净收入 turnIncome − upkeep×n 追不上一次租。
  // 那个累积只能靠一个常驻的数让玩家看见，买地屏上说得再多也盖不住它。
  // 三个量全部现算（不写死 200/40/rent），且只报量、不给建议。
  if (g.phase === 'idle') {
    const mine = g.cells.filter((c) => c.owner === you.id).length;
    // 口径来自 `upkeepDue()`，与引擎扣费同一个函数 —— 抵押中的地不计。
    // 2026-11-27：这里原来自己乘 `upkeep × mine`，改完规则后屏上说「净 +160（维持费 40×1）」，
    // 而实际掷骰只加 200、一分没扣（主人实测）。一条规则改完不能再靠逐屏补判断。
    const upkeep = ECON.upkeepPerLand || 0;
    const upkeepNow = upkeepDue(g, you);
    const net = ECON.turnIncome - upkeepNow;
    // 屏上那个因子要写真正在付费的地块数：抵押中的地不计。
    const payLands = upkeep > 0 ? Math.round(upkeepNow / upkeep) : 0;
    // n 大到净收入 ≤ 0 时「几回合攒回一次租」没有意义（除法会出负/Infinity），单列一句。
    // #1240（屏上说了、实际不成立）：这一段原来有两处假话，都是同一个病的两条路径：
    //   ① 「被踩」被当成成本（「要 N 个回合不被踩才攒得回一次」「被踩也不会掉钱」）。
    //      引擎里付款人是**停下来的人**（`collectRentNow()`：`p = g.players[g.active]`），
    //      钱进**地主存款**。所以别人停到你的地旁边，是你**收**钱。
    //      实测 40 种子（`.scratch/1240/probe/own.mjs`）：玩家收到租 1493 次共 490,384，
    //      付出 1508 次共 857,565 —— 两个方向都大量发生，屏上只报了其中一个且方向说反了。
    //   ② 「一次租 R」当一停的代价。收租是按**四邻每一块**对手的地各收一次，
    //      站在两片地中间就是 2R（seed 8 第 3 天实测 654 = 2×327）。
    //      40 种子 1792 个持地 idle 屏里，之后那一停是 2 块的 18 次。
    // 现在两个方向都报、一停按本盘上限报（不写死 4），并保留原来的「攒回」算术。
    const stopMax = maxStopLands(g);
    const stopMaxRent = stopMax * ECON.rent;
    // 主人 2026-11-27 在 c742c9d 上实点抵押后看到的自相矛盾：同一屏既说「别人停到你地旁边
    // 你收 282/块」，末尾又说「这几块现在不收租」。实测复现（`.scratch` 的 contradiction
    // 探针，seed 1）：45 张「有抵押中的地」的玩家屏，**45 张**都带着这一对。
    // 钱的方向由 `engine.js:340` 的 `!c.mortgaged` 决定 —— 抵押中的地一分收不到。
    // 所以「你收」那半句只在**真的还有地收租**时才能说；一块都不剩时改说收不到。
    const rentable = g.cells.filter((c) => c.owner === you.id && !c.mortgaged).length;
    const perStop = stopMax > 1
      ? `别人停到你地旁边你收 ${ECON.rent}/块；你停到别人地旁边要付，一站最多 ${stopMax} 块（本盘四邻最多 ${stopMax} 格地）⇒ 一次最多 ${stopMaxRent}。`
      : `别人停到你地旁边你收 ${ECON.rent}；你停到别人地旁边要付同样多（本盘一站最多挨 1 块地）。`;
    // 一句话同时说清两个方向，就不会与末尾那句打架：有地收租时报能收多少，
    // 全都是抵押中时报收不到（而不是勉强把那句留着）。
    const perStopFix = rentable === 0
      ? `你的 ${mine} 块地现在都在抵押中，一分租也收不到；你停到别人地旁边要付 ${ECON.rent}/块，一站最多 ${stopMax} 块 ⇒ 一次最多 ${stopMaxRent}。`
      : (rentable < mine
        // 主人 2026-11-27：同一屏不用自己判哪一句过期 —— 所以把两种地**点名**，
        // 而不是让读者把「2 块在收租」和末尾的「这几块现在不收租」自己对上号。
        ? `收租中的 ${rentable} 块（${g.cells.filter((c) => c.owner === you.id && !c.mortgaged)
            .map((c) => `(${c.col},${c.row})`).join('、')}）每块 ${ECON.rent}；抵押中的 ${mine - rentable} 块`
          + `一分收不到。` + ` 你停到别人地旁边要付 ${ECON.rent}/块，一站最多 ${stopMax} 块 ⇒ 一次最多 ${stopMaxRent}。`
        : '') + (rentable < mine ? '' : perStop);
    // 第二处假话（同一段）：净收入 ≤ 0 时原句写「现金只会变少」。但收租是**收入**，
    // 对手停到你地旁边就进账（40 种子实测玩家收到 490,384），所以现金不一定变少。
    // 现在只说这套算术能支撑的事：光靠回合净收入追不上一次租。
    // n=0 时玩家没有地 ⇒ 收不到租，只说付的方向；perStop 里「你收」那半句留给有地的分支。
    const skeleton = mine === 0
      ? `你现在没有地：每回合 +${ECON.turnIncome}，也没人付你租。` +
        `你停到别人地旁边要付 ${ECON.rent}/块，一站最多 ${stopMax} 块（本盘四邻最多 ${stopMax} 格地）⇒ 一次最多 ${stopMaxRent}。`
      : net > 0
        ? `你现在 ${mine} 块地：每回合净 +${net}（收入 ${ECON.turnIncome} − 维持费 ${upkeep}×${payLands}）。${perStopFix}` +
          `净收入追一次租要 ${Math.ceil(ECON.rent / net)} 个回合（1 块地）/ ${Math.ceil(stopMaxRent / net)} 个回合（本盘最多 ${stopMax} 块）。`
        : `你现在 ${mine} 块地：每回合净 ${net}（收入 ${ECON.turnIncome} − 维持费 ${upkeep}×${payLands}）。${perStopFix}` +
          `每回合净收入是 ${net}，光靠它追不上一次租 ${ECON.rent}。`;
    // #1046：合成开着时，每回合开始都把「会合成什么」再说一遍（玩家不必记住按钮文案），
    // 并明说 GOAL 未定的四项。关着时这一屏与改前逐字相同。
    // #1071：玩家站在已有配方对的格子上时，必须说明「现在按为什么不会立刻合」——
    // 合成只在走完一步落到新格之后结算。否则他会以为按钮坏了（那是上级点名的疙瘩）。
    const hereHit = RULES.merge ? mergeCandidate(g, you.seat) : null;
    const mergeNote = RULES.merge
      ? ` 合成开着：${recipeSentence()}。${MERGE_UNDECIDED}。`
        // #1085：这一局现在到底碰不碰得到合成 —— 不给建议、不改参数，只报世界事实。
        + ` ${mergeAvailability(g)}`
        + (hereHit
          ? ` 你现在站的这一格四邻正好有配方：${mergeForecastText(hereHit)} —— 但合成只在「走完一步、落到新格」之后结算，`
            + '站着不动永远不会合；掷骰走一步、或按某个方向的按钮，屏上会先写清这次走完会合出什么。'
          : '')
      : '';
    // #1391：挖开着时，这一屏要说清「现在脚下能挖哪几格、挖完变成什么、要付多少」，
    // 并给出按钮 —— 与推挤/合成同一条纪律：不查 README 就能发现这个动词。
    // 关闭时这一段一个字都不加，默认盘 hint 与改前逐字相同。
    const digNote = digBlock(you, addBtn) || '';
    const mortNote = mortgageBlock(you, addBtn);
    const repair = addGapActions(you, addBtn);
    $('hint').textContent = repair ? '' : g.roadCollapse
      ? `掷骰继续。${mine ? `${rentable} 块地在收租；每回合净收入 ${net}（收入减维持费）。抵押后停收租，赎回有利息。` : ''}`
      : `掷骰，看看这一回合还剩几步。${skeleton}${mergeNote}${digNote}${mortNote}`;
    /* #4395：断口在旁边时，主键就是「留断」那个动作本身，不再叫「掷骰」。
     * 玩家读到「留断不花钱」却不明白它是哪个键 —— 现在它就是键上的第一个词。 */
    addBtn(repair ? '留断 · 不花钱，掷骰' : '掷骰', 'primary', rollPlayer);
    // 快进：只在「这一掷之后一段里没有任何按键能改变结果」时才出现。
    // 判据在 `tape.js`（`tapeForward()` 遇到任何真按键就停），这里只负责把目的地先说清楚：
    // 玩家按之前要能读到「会跳过哪几天、停在哪」，而不是一个不知道会去哪的按钮。
    if (TAPE_ON && !repair) addTapeAction(addBtn);
    // 有存档就必须有「不开这局」的出口（IMPLEMENTATION.md §2.3 局档可被覆盖），
    // 否则读回来的局无法结束，想重开只能去清 localStorage。
    if (g.day > 1 || g.cells.some((c) => c.owner)) addBtn('重开一局', '', restart);
    if (g.roadCollapse) {
      addBtn('退出试玩 · 返回玩法选择', 'mode', exitRoadTrial);
      return;
    }
    // #3824：试玩与普通局的选择只在开场 / 「返回玩法选择」那一层。掷骰旁边不再并排一个
    // 看起来同样能开玩的按钮 —— 两轮盲试玩里，新读者就是把它当成可跳过的模式旁白。
    if (launch) addBtn('返回玩法选择', 'mode', () => openLaunch()).id = 'return-launch';
    else if ($('road-trial-link') && BOARD.mapId === DEFAULT_MAP && modeOf() === 'default') {
      addBtn('试玩塌路 · 普通进度保留', 'mode', () => { location.href = roadTrialURL(false); });
    }
    // #1028：玩家不查 README 也能开推挤。切换是**换一个槽**（#1029）而不是改当前局，
    // 所以两边各自的进度都留着；按钮文案写明这一点，不让玩家以为会丢档。
    // #1028：玩家不查 README 也能开/关推挤。切换是**换一个存档槽**（#1029）而不是改当前局，
    // 所以两边各自的进度都留着；按钮文案写明这一点，不让玩家以为会丢档。
    // #1046：合成也必须是不查 README 就能发现的动词。与推挤开关**同形**：默认关，
    // 打开才进合并模式；切换是换一个存档桶（#1041 的桶拼接），两边进度各自留着。
    // 配方那句从 MERGE_RECIPES 现算 —— 打开之前玩家就读得到「哪两种块会合成什么」。
    addBtn(
      RULES.merge
        // #1061：开着的时候这个按钮也必须能读到配方 —— 玩家不一定每屏都去读 hint。
        ? `关掉合成（现在开着：${recipeShort()}；两边进度各自留着）`
        // #1099：默认盘上这个按钮只报**配方**（#1046 的最低要求），不复述触发时机 ——
        // 时机那句正是本单修的那句，只在打开后的 hint 里说，避免同一件事两处各说一套。
        : `打开合成（${recipeShort()}；两边进度各自留着）`,
      'mode',
      () => {
        const u = new URL(location.href);
        if (RULES.merge) u.searchParams.delete('merge');
        else u.searchParams.set('merge', '1');
        // #1046：与推挤开关同一条纪律 —— 切换只换桶，不碰任何槽里的字节。
        location.href = u.toString();
      },
    ).title = `合成：${recipeSentence()}。${MERGE_UNDECIDED}。`;  // title 里保留完整解释（含时机），悬停可读
    addBtn(
      RULES.pushable
        ? '关掉推挤（回到普通规则；两边进度各自留着）'
        : '打开推挤（路面上的货会被你推走；两边进度各自留着）',
      'mode',
      () => {
        const u = new URL(location.href);
        if (RULES.pushable) {
          u.searchParams.delete('push');
          u.searchParams.delete('seedcontent');
          u.searchParams.delete('onlycontent');
        } else {
          u.searchParams.set('push', '1');
        }
        location.href = u.toString();
      },
    );
    // #1391：挖也必须是不查 README 就能碰到的动词（GOAL「虚空可以被挖成路或地」）。
    // 与另两个开关同形：默认关，打开后进入**试验盘**（同一张图同一个种子，但几块地面变成虚空），
    // 切换只换存档桶，两边进度各自留着。
    addBtn(
      RULES.dig
        ? `关掉挖（回到普通盘；两边进度各自留着）`
        // #1391：文案必须写**真的那一种格** —— 试验盘是把**路面**变虚空（不是地面）。
        // 第一版写「几块地面变虚空」，与 `seedVoids` 实际做的事不符，当场改掉。
        // 必须**一行装得下**：实测 1280×720 下那三个开关一路排下去，第四块一旦折成两行
        // 就 bottom 729 > 720（可见率 0.85，末行被切）。单行版本 bottom 711，整块在屏内。
        // 代价与效果写在按钮上（玩家按之前就要知道花多少、变成什么）；试验盘这件事在 title 里。
        : `打开挖（花 ${ECON.digCost} 把虚空挖回路面）`,
      'mode',
      () => {
        const u = new URL(location.href);
        if (RULES.dig) u.searchParams.delete('dig');
        else u.searchParams.set('dig', '1');
        location.href = u.toString();
      },
    ).title = '挖：虚空不可通行；挖一格付 500（balance.md:263 = p0/2），换成路面（可走、不可登记）。'
      + ' 试验盘把几块路面变虚空（只挑非割点的格，所以两边都还走得通），挖开它就重新接上。'
      + ' 本原型只做「虚空→路面」；挖成地面、租金 K 是否随挖变 —— GOAL/规格未定，本原型不动租金（K 开局冻结）。';
    return;
  }
  if (g.phase === 'moving' && g.pendingDir) {
    // 2026-11 改：原来报「能直行几格」，实测在矩形路网上左右镜像相等（300 局 100% 相同）
    // ⇒ 等于没给依据。改报**落点**与那一格要付的租（后者只 2.3% 的局面真不同，无差时明说）。
    // 每个方向只推演一次，rows / 总结句 / 棋盘标记全部用这一批结果。
    const pvs = directionCosts || g.pendingDir.map((d) => ({ d, pv: previewDir(g, d) }));
    const rows = pvs.map(({ d, pv }) => {
      if (!pv) return `${ARROW[d]}${d} 路上还会再问你一次`;
      // #1160：会再问一次那支也要说「已经走了几步」，否则玩家读不出有没有往前走。
      if (pv.unknown || pv.seat === null) {
        return `${ARROW[d]}${d} 先走 ${pv.steps} 步，路上还会再问你一次`;
      }
      const land = g.cells[pv.seat];
      const tp = turnPhrase(g.momentum, pv.steps);
      return `${ARROW[d]}${d} 停 (${land.col},${land.row})，付租 ${landingRent(g, pv.seat)}`
        + (tp ? `，${tp}` : '');
    });
    // #1071：每个方向停下的那一格会不会合、合什么、落在哪 —— 判定来自引擎的
    // `mergeCandidate()`（与真结算同一处），配方名来自 `MERGE_RECIPES`。
    const mergeRow = (d) => {
      if (!RULES.merge) return '';
      return mergeForecastLine(d, forecastMergeTurn(g, d));
    };
    const preview = pvs.map((x) => x.pv)
      .filter((pv) => pv && !pv.unknown && pv.seat !== null)
      .map((pv) => ({ rent: landingRent(g, pv.seat), seat: pv.seat }));
    // #1028：把推挤预判写进提示条（棋盘标记之外的第二条路，读屏也能拿到）。
    // 只在推挤开着时加这一段 —— 默认盘上 hint 与改前逐字相同。
    const pushRows = RULES.pushable ? g.pendingDir.map((d) => pushSentence(g, d)) : [];
    // #1071：把每个方向的合成预判拼进去。走不走得通与「会合出什么」是两件事，
    // 因此不并到 rows 里 —— 玩家要能分别读「我停在哪」与「停下会合什么」。
    const mergeRows = RULES.merge ? g.pendingDir.map(mergeRow).filter(Boolean) : [];
    // #1798（屏上说了、实际不成立）：默认规则下这一屏的**动作区是空的**，唯一能点的东西是
    // 棋盘上两个带方向箭头的候选格；而上面那句 `diffSentence()` 收口写的是「按上面每条写的数挑」
    // —— 「上面」指的是动作区的方向按钮，那个按钮只在推挤/合成打开时才存在。
    // 实测（`.scratch/1798/probe/`，30 种子 / 38 局 / 3581 张非终局屏；一进程一种子）：
    //   方向屏 39 张，其中动作区为空 **39 张**（35/38 局至少撞上一次，最早第 1 天）；
    //   候选格数最小 **2**，`nCand < 2` 的 0 张 ⇒ 这不是死路，是「有路但没说路在哪」。
    //   真 Edge 800×600 复核：`#actions` 0 个按钮，两个候选格 1.00 / 0.35 可见，均在首屏内。
    // 所以只在**没有方向按钮**的那条路上补一句「点棋盘上那两格」；推挤/合成开着时有按钮，
    // 这一句一个字都不加（两种模式下的 hint 与改前逐字相同）。
    const hasDirBtns = RULES.pushable || RULES.merge;
    const whereToClick = hasDirBtns
      ? ''
      : ` 这一屏没有方向按钮 —— 直接点棋盘上标着 ${g.pendingDir.map((d) => ARROW[d]).join(' / ')} 的那 ${g.pendingDir.length} 格。`;
    if (directionCosts) {
      if (canStopAtFork(g)) {
        const { col, row } = g.cells[you.seat];
        const rent = landingRent(g, you.seat);
        const offers = buyableNear(g, you);
        const lands = offers.length === 1 ? `可买 (${offers[0].col},${offers[0].row})`
          : offers.length ? directionBuyChoices(offers.length) : '无买得起的地';
        addBtn(`留在 (${col},${row}) · 放弃 ${g.momentum} 步 · 应付租 ${rent} · ${lands}`, 'stop-at-fork', (event) => {
          if (!stopAtFork(g)) return;
          rollJustNotice = `已留在 (${col},${row})，朝${you.facing}不变。现在办这一停的事，还没结租。`;
          render();
          if (event?.detail === 0) focusTurnStatus();
        }).title = `不点箭头、不再移动；下回合仍在这里朝${you.facing}。也可以不买。`;
        $('hint').textContent = `还剩 ${g.momentum} 步，前面走不通。留下会少走这几步，朝${you.facing}不变。`;
      } else {
        $('hint').textContent = `还剩 ${g.momentum} 步，前面走不通。`;
      }
      return diffSentence(preview).replace('，按上面每条写的数挑。', '。');
    }
    $('hint').textContent = `还剩 ${g.momentum} 步，前面走不通。${rows.join('；')}。${diffSentence(preview)}`
      + (mergeRows.length ? ' ' + mergeRows.join('；') + '。' : '')
      + (pushRows.length ? ' ' + pushRows.join('；') + '。' : '')
      + whereToClick;
    // #1028：**按方向键之前**就能读到预判 —— 动作区里每个候选方向一个按钮，文案就是
    // `pushSentence()` 的原话（坐标现算）。改前这一屏动作区是空的，只能去棋盘上点候选格。
    // 只在推挤开着时加：默认盘的这一屏与改前逐字逐按钮相同（默认状态不许变）。
    // #1377：**每个方向只给一个按钮**。
    //
    // 改前（推挤 + 合成都开着时）每个方向有两个按钮：推挤一行、合成一行，两行都调
    // `takeDir(d)` —— 同一个动作、两套文案。实测 40 种子 229 屏方向屏**全部**重复
    // （582 个「方向×两按钮」），其中 552 个是同方向「警告 + 不置可否」并置：
    //   「→东：推不动 —— 身后是棋盘外」 + 「不合成 →东」
    // 前者说这一步走不成，后者读起来像「可以往东，只是不会合成」。按哪个都是同一个动作。
    // 这正是本目录一直在打的病：屏上两句话对同一个动作各说一套。
    //
    // 修法不是删掉一条信息，而是把两条事实**并进同一个按钮**：按钮 = 方向动作，
    // 文案 = 这一步会怎样（推挤结果 + 合成结果）。
    // 单一模式（只推挤 / 只合成）下文案与改前**逐字相同**，默认盘更是一字不进这段。
    const bothModes = RULES.pushable && RULES.merge;
    if (RULES.pushable || RULES.merge) {
      for (const d of g.pendingDir) {
        if (bothModes) {
          const pLine = pushSentence(g, d);
          const mLine = mergeRow(d);
          // 不另写方向前缀：`pushSentence()` / `mergeForecastLine()` 本身就以
          // 「→东：」开头（同一个 ARROW 来源），再加一个就成了「→东｜→东：…」。
          addBtn(`${pLine}｜${mLine || '不合成'}`,
            'dirbtn merge-' + (mLine ? 'yes' : 'no'), () => takeDir(d));
        } else if (RULES.pushable) {
          addBtn(pushSentence(g, d), 'dirbtn', () => takeDir(d));
        } else {
          const line = mergeRow(d);
          addBtn(line ? `合成 ${line}` : `不合成 ${ARROW[d]}${d}`, 'dirbtn merge-' + (line ? 'yes' : 'no'), () => takeDir(d));
        }
      }
    }
    return;
  }
  if (g.phase === 'decide') {
    const repair = addGapActions(you, addBtn);
    const cost0 = ECON.landPrice + ECON.buildCost;
    // 2026-11-27（实玩发现的死路）：买地窗口原来只在移动结束那一刻按**当时的现金**算一次，
    // 而抵押/赎回会改现金却不会重算窗口。seed 13 第 5 天实测：现金 680、脚下就有一块
    // 4,000 的无主地，屏上只给抵押键；照着按两次抵押拿到 4,680，买地键仍不出现 ——
    // 钱只能躺着付维持费。12 种子 × 60 天里这种屏 29/606（4.8%），且 100% 能被屏上提供的抵押解掉。
    // 所以：窗口按「这一停有没有无主地」算（引擎的 `openBuy()` 现在也这么开），
    // **买不买得起当场按当前现金判断**，买不起的照样列出来但标「现金不够」。
    // 引擎的门没被借走：`buy()` 仍然拒绝付不起的，按钮不是保证。
    const opts = (() => {
      const win = g.pendingBuy;
      if (Array.isArray(win) && win.length) return win;
      if (win === null || win === undefined) {
        // 空窗口且轮到玩家 ⇒ 只可能是「这一停没开过窗口」（`declineBuy` 会立刻结束回合），
        // 所以按当前局面现算一次，抵押/赎回之后再进来就能看到买地键了。
        //
        // 2026-11-27 自己的 bug：只“算给 UI 看”不够 —— `buy()` 会检查 `g.pendingBuy` 里有没有
        // 这一格，UI 列了而引擎没开窗 ⇒ 按钮点下去没反应（实测就是这样）。所以这里必须**真的开窗**。
        const opened = vacantNear(g, you);
        if (opened.length) g.pendingBuy = opened;
        return opened;
      }
      return [];
    })();
    if (g.roadCollapse && opts.length) {
      renderTrialMarket(you, opts, repair, addBtn);
      return;
    }
    if (opts.length && opts.some((c) => you.cash >= cost0)) {
      const cost = ECON.landPrice + ECON.buildCost;
      // #948（上级裁定一）：回本这把尺子必须与**计分**那把是同一把，否则同一屏会自相矛盾。
      // 事实（`engine.js:470-474 assetsOf`）：资产 = 现金 + 存款 + 每块地 ×(地价+建造费)。
      // ⇒ 买地**不减少**资产，地价在「买」与「不买」两侧抵消，买下后的资产变化只有
      //     ΔA = 已收租 − 已付维持费
      // 旧写法 need = ceil((地价+建+维持费)/租) 把地价当成已花掉的钱，门槛被抬高约 2.6 倍
      // （第 1 天 23 次 vs 资产口径 9 次）。代价是实测的（`.scratch/925/REPORT.md`）：
      // 9402 屏里屏幕叫「不买」的 5398 屏中 97.1% 按资产口径其实买下更好；真屏
      // `8012/?seed=2` 第 22 天屏幕说「收不回」，实际买下 +3040。
      // 现在 need 只算维持费：ceil(维持费合计 / 租)，地价不进门槛。
      // 「买完还剩多少现金、够不够付一次租」是**另一个问题**（流动性），单独一行报 ——
      // 把它混进回本门槛正是旧口径的病根。
      // 另外：租金是按**每张盘**的路格数算的（tuning.js:95-96），表里的 `need` 只是 old-flat 的
      // 那份读数（租 282 ⇒ 15 次），所以门槛必须按当前盘现算，不能读表。
      // 收益怎么来的（engine.md §3.2 收租行）：触发者是地主，**付款者是停在四邻的人**。
      // 原文案把「四邻有几格路」当收益依据 —— 已被实测否掉：默认盘上 (2,2) 四邻有 2 格路，
      // 但 60 天里对手一次也没停在那两格上（它们是走不到的死邻）。
      // 现在改报**实测收款次数**：买下这块地后，60 回合里对手能停它四邻几次。
      //
      // 折算（#456）：表里的 paysMedian 是「买下后跑满 LAND_FIT_SOURCE.days 天（现 60）能收几次」。
      // 但玩家是**局中**买地，只剩 D 天 ⇒ 光看「60 天能收 29 次」看不出够不够（29 次是在
      // 一整局里攒的，而现在可能只剩 10 天）。于是按**恒定速率**线性折算到剩余天数：
      //   M = round(paysMedian × D / days),  D = days − g.day + 1（含当天，与引擎 g.day > 60 收束一致）
      // 假设（界面里也写了，明说是期望不是保证）：① 收款速率在剩下的天数里与实测的那 60 天相同；
      // ② 这局对手的走法与本局一致（同一个 botPlan）；③ 买下后不再买别的（表的测量臂）。
      // 骰子是随机的 ⇒ 实收可能远低于这个数，所以文案只说「约」，不说「能」。
      const totalDays = LAND_FIT_SOURCE.days;
      const leftDays = Math.max(0, totalDays - g.day + 1);
      // #794：买下后还要为这块地付维持费，它算进成本，也就算进回本次数。
      // 还剩几个「自己的回合」要付：leftDays − 1。本回合那份已经在 rollDice 里按**买之前的**
      // 持有数扣过了（engine.js: 收入→维持费 都在买地之前），所以不重复计。
      const upPerLand = ECON.upkeepPerLand || 0;
      const upkeepTurns = Math.max(0, totalDays - g.day);
      const upkeepTotal = upPerLand * upkeepTurns;
      // #948：门槛只算维持费。买下后资产变化 = 已收租 − 已付维持费（`engine.js:470-474`
      // 把地价按原价记回资产 ⇒ 地价在两侧抵消）。所以「收满几次才回本」= ceil(维持费/租)。
      // 旧写法把地价也算进去（+4000），等于按另一把尺子报，而这把尺子量不到 `winner()` 用的那个量。
      // 维持费为 0 时 need = 0：买下不减少资产，就没有「回本」这回事，见下面的文案分岔。
      const need = Math.ceil(upkeepTotal / ECON.rent);
      // #1273（屏上说了、实际不成立）：这里原来读 `landfit.js` 的 paysMedian。
      // 那张表按 `col,row` 索引，但**盘面几何随种子变化**（`board.js` 用 seed 打散辐条），
      // 而表是在 `?seed=1` 的盘上量的（`.scratch/439/build-landfit.mjs` 不读 location）。
      // 机械证据（`.scratch/1273/probe/nnroad-scope.mjs`，用表自带的 nnRoad 逐格比）：
      //   seed 1 四邻路数全对；seed 2/5/9/13/25/40 各错 2/6/6/6/4/6 处。
      // 真买下验证（`.scratch/1273/probe/buycell.mjs`）：seed 5 第 3 天买 (5,4)，屏上写
      // 「剩 58 天约 0 次 ⚠ 收不回」，实际 58 个对手回合里收了 10 次租。
      // 屏一级后果（`.scratch/1273/agg4.mjs`）：非 seed 1 的 108 屏里 67 屏在印这张表的数，
      // 107 个候选格里有 19 个格子上屏说"收不回"而真实次数 ≥ 回本门槛。
      // 现在改为**在本盘、本局面现值算**：从对手此刻站位出发走完剩下的回合，数它停在这块地
      // 四邻几次（引擎的 `stopForecast()`，跑的是真 `rollDice()`+`advance()`+`botPlan()`）。
      // 一屏算一次，实测 ~7 ms（`.scratch/1273/probe/timing.mjs`：2 µs/回合）。
      // 它不读本局的骰子流，所以这不是"预知未来"，是"同一套规则下的期望"。
      const forecast = (c) => {
        const f = stopForecast(g, c, { turns: leftDays, reps: 40 });
        return f ? f.hits : null;
      };
      const rowsFit = opts.map((c) => {
        const m = forecast(c);
        return { c, m: m === null ? null : Math.round(m) };
      });
      const each = rowsFit.map(({ c, m }) =>
        m === null
          ? `(${c.col},${c.row}) 四邻 ${roadNeighbors(g, c)} 格路`
          : `(${c.col},${c.row}) 按本盘现算：剩 ${leftDays} 天预计可收租 ${m} 次`)
        .join('；');
      // #538：同一次决策里两块可买地的折算次数相同 ⇒ **期望收益相同**，差别只在位置。
      // 实测依据（`.scratch/439/hub-share.mjs`）：默认盘上对手 99.7% 的落脚只在 (0,2)/(0,4)
      // 两格，而每一对同 pays 的地恰好**共用其中一格**收租 ⇒ 两块的收款次数在机制上是
      // 同一个随机变量（预测 29.0/29.1 与 29.8/29.9，实测均值 28.71/29.03 与 29.62/29.89）。
      // 所以必须明说「同值」，否则那两个一样的数会被读成「我还得挑一个更划算的」——
      // 那是提示暗示出来的假差别，不是盘面里的真差别。
      // #948（上级裁定三）：这句降级为**估算**，并且不再顺带下判决。
      // 旧句尾「挑哪块都不更划算」是判决，不是这条折算能支撑的东西：折算次数相同只说明在
      // 「同一速率、同一对手走法」这两个假设下预计收的租一样；它推不出「两块对你的局等效」。
      // 另单独处理 m === 0：两块都 0 次时不能说「期望收益相同」——那会被读成「都有收益」。
      const mMine = rowsFit.filter((r) => r.m !== null);
      const sameExpect = mMine.length >= 2 && new Set(mMine.map((r) => r.m)).size === 1;
      const sameNote = !sameExpect
        ? ''
        : mMine[0].m === 0
          // 数量必须跟着候选数变。真屏上抓到过硬写的「这两块」配着 3 个候选（d1：6,3/5,4/5,2）。
          ? `这 ${mMine.length} 块折算后都是 0 次 —— 在本局剩下的 ${leftDays} 天里都预计收不到租。`
          : `这几块折算出来的次数一样（都是 ${mMine[0].m} 次）；在同一次折算、同一种对手走法下，` +
            `预计收到的租相同，不差在这一项上。`;
      // #907：本屏**每一块**都 m < need 时，逐按钮的「⚠ 收不回」已经在说同一件事，但屏上没有一句
      // 结论 ⇒ 玩家被反复问一个答案已定的问题（实测：从不买臂 200 局，d31–45 的 1815 屏 +
      // d46–60 的 556 屏里没有一块收得回，`.scratch/880-gap/REPORT.md` §3）。
      // 触发条件是**本屏全不可回本**，不是日期阈值：日期只是那次测量的现象。
      // 任一候选未知（m === null：非默认盘 / offered===0）就不说 —— 不知道就别下结论。
      const allBad = rowsFit.length > 0 && rowsFit.every((r) => r.m !== null && r.m < need);
      // #927（用户亲见首屏）：原来这句写「「不买」是这一屏唯一不亏的选择」，而同一屏的下一行
      // 自己写着「按恒定速率折算的期望，不是保证」—— 一个估算被当成了排他判决。
      // 现在只说这套租金估算**能支撑**的事：给出「预计」+ 依据（余天、本盘现算的收款次数、租单价）+ 跳过的
      // #1559：原来这里（和下面那句话）写「已测的收款次数」——#1273 之后那个数已经不是实测表、
      // 而是 `stopForecast()` 在本盘现算的抽样期望，同屏脚注自己就说「骰子是随机的，实际会不一样」。
      // 同一屏两处对同一个数说两种口径，属「屏上说了、实际不成立」那一族，故改为「按本盘现算」。
      // 实际后果（保住这笔现金），不出现「唯一 / 不亏的选择 / 最优」。
      // 为什么「跳过能保住 N 现金」不是估算：买地要付的地价 + 建造费是 `ECON` 常量（规则恒等式），
      // 不买就确实不扣这 4000；这里不断言「不买更值」，只说它保住了哪笔钱。
      // 对称性（主人 2026-11-27 的要求）：**两种理由都要在实际决定前看得见**。
      // 原先只有 allBad 那一侧有一句带后果的结论（「跳过能保住这 4,000 现金」），买这一侧只有账、
      // 没有一句把它收口。主人在同一份离线产物上独立核过这一屏的收益：seed 1 第 3 天买 (0,5)，
      // 29 笔不同 ID 的入账、共 8,178 = 屏上预估的 29 次 × 282。这个乘法在仓内可核：
      // `game/story/buy-reason-probe.json`（第 3 天那屏的逐句位置）与 `game/test/ui.smoke.mjs`
      // 第 40 条（断言 8,178 = 29 × 282）都不引用仓库外的路径。
      // 所以「买这一侧的后果」可以只从屏上已有的两个数推出来，不需要新的预测，也不需要引外部读数：
      //   预计收租次数 × 每停一次租 = 这块地预计能收多少钱，再与这块地自己的持有成本并列。
      // 措辞纪律沿用 allBad 那一句：只报这笔估算**能支撑**的事（「按这个估算」），
      // 不出现「该买 / 值得 / 更划算 / 唯一 / 最优」这类判决词，也不报胜负。
      // 对称 ≠ 同样长：买这一侧报的是「能收回多少」，不报「你放弃什么」——后者要重跑整局，界面里做不到。
      const allNote = allBad
        ? `这一屏每一块预计都收不回本：按本局余 ${leftDays} 天、每停一次 ${ECON.rent} 租、` +
          `以及上面逐个候选算出的预计收款次数折算，这 ${rowsFit.length} 块收的租都盖不住维持费 ${upkeepTotal}` +
          `（地价会按原价记回资产，不算亏）；跳过能保住这 ${cost.toLocaleString()} 现金。`
        : '';
      // #1575（GOAL 第三条：买地**之前**看见与这次选择有关的代价与收益）：
      // 原主句只报「买完现金剩多少」—— 那是流动性，与「这一次买值不值」不是同一个量；
      // 真正与这次选择有关的两个量散在后面两段里（维持费在【回本】，预计可收租次数在 `each` 那句），
      // 玩家要自己把两处数字拼起来才知道收不收得回。这里把它们**并置到主句位置**：
      //   ① 代价：剩余自己的回合 × 维持费（与【回本】段同一个 `upkeepTurns`/`upkeepTotal`，引擎现算）；
      //   ② 收益：`stopForecast()` 在本盘现算的预计可收租次数，与回本门槛 `need` 并排。
      // 只加不减：判据、按钮、`⚠ 收不回`、后面每一段原文一字未动。
      // 不写判决词（「该买 / 不该买 / 唯一 / 应该」）—— 把这条估算升成主句判决，会被读成
      // 「系统替我决定」，而它只是期望（同屏脚注自己说「骰子是随机的」）。用「账」这个中性的词。
      const knownM = rowsFit.filter((r) => r.m !== null).map((r) => r.m);
      // 同屏各候选的 m 在真盘上恒相等（200 种子的 600 屏逐屏全等，与 #538 的机制一致），
      // 所以这里可以说一个屏一级的数；万一不等就报区间，绝不在这屏上说「这一块」。
      // 买这一侧的后果句。声明必须晚于 knownM（第一版写在它上面，TDZ 报错、6 条买地文案
      // 断言全红 —— 这正是 ui.smoke 存在的意义）。
      // （买这一侧的结论句在下面第一段里，与「买完现金剩 N」并排 —— 位置由实测定，见那段注释。）
      const mText = knownM.length === 0
        ? null
        : (Math.min(...knownM) === Math.max(...knownM)
          ? `${knownM[0]} 次`
          : `${Math.min(...knownM)}–${Math.max(...knownM)} 次`);
      // 工单第 2 条：这块地在这个盘的剩余天数里「能不能收回来」要能直接读出来。
      // 判据与按钮上的 `⚠ 收不回` **同一个**（`m < need`），措辞停在估算层（「预计」），
      // 后面脚注自己写着「骰子是随机的，实际会不一样」——这是为了不让它被读成保证。
      // #1633（「刚好够本」那一档在赌硬币的一面）：`M` 本身无偏（#1616：未截断 2634 行
      // A−M 均值 −0.09、85.3% 逐候选完全相等），但**这句判决**在余量最薄的地方会翻，
      // 而且是单边翻 —— 实测 60 张不同种子 / 3271 个候选（`.scratch/1616/v6-never.jsonl`）：
      //   余量 `M−need ≤ −2` 74 行翻 0、`= −1` 8 行翻 0、**`= 0` 146 行翻 29（19.9%）**、
      //   **`= +1` 327 行翻 14（4.3%）**、`≥ +2` 2079 行翻 **0**；基准率 1.3%。
      // 43 例全是「说收得回、实际差 1–3 次」，反向 0 例。⇒ 只有一种屏上这句话在赌：
      // 全候选都过线、且**最差那块**的余量只剩 0–1 次。那一档改说「勉强」。
      // 不改方向词、不删「估算收得回」这四个字之后的连读（`ui.smoke` 第 28 条与
      // `gate1575.mjs` 的 G6 都锚 `/估算收(不?)得?回/`，本单不许改那两处）；
      // 字数 10 → 9（**净减 1**，这块屏零余量）。余量 ≥ 2 的屏逐字退回原句。
      // `need === 0`（第 60 天，维持回合为 0）不算压线：那里没有「余量」可言，且数据上不可能翻。
      const thinMargin = need > 0 && knownM.length > 0 && Math.min(...knownM) - need <= 1;
      const compareText = knownM.length === 0
        ? ''
        : knownM.every((m) => m < need)
          ? '（按这个估算收不回）'
          : knownM.every((m) => m >= need)
            ? (thinMargin ? '（勉强估算收得回）' : '（按这个估算收得回）')
            : '（有的候选按这个估计算得收得回，有的收不回）';
      // 不重复报价（主句前一句已经报过）：这里只报**与这次选择绑定的两项**——
      // 持续成本（引擎算的维持费）与预计收益（现算的可收租次数）对回本门槛。
      const thisBuy = upPerLand > 0
        ? `这一次买地的账：还要为它付 ${upkeepTurns} 个自己的回合 × 维持费 ${upPerLand}`
          + ` = ${upkeepTotal.toLocaleString()}；`
          + (mText === null
            ? `剩余 ${leftDays} 天预计收租次数算不出（分不出够不够 ${need} 次）。`
            : `剩 ${leftDays} 天预计可收租 ${mText}，回本要收租 ${need} 次${compareText}。`)
        // 无维持费时**不给「收得回/收不回」判决**：need = 0 会让 `m >= need` 恒真，
        // 印出一个「收得回」而同一句前半截刚说「谈不上收不回本」—— 自相矛盾。
        // 这一支只报预计可收租次数，让读者自己看。
        : `这一次买地的账：现在没有持有维持费，买下不减资产`
          + (mText === null ? `。` : `；剩 ${leftDays} 天预计可收租 ${mText}。`);
      // #818：买完连一次租都付不出 —— 这是**逐屏可算**的量，与「多久回本」是两件事：
      // 前者决定你活不活得到回本那天。成本对所有候选相同、租金按本盘 ⇒ 屏一级的判定。
      // 用**两本账**（现金 + 存款）而不是只比现金：引擎的付款顺序是先现金、再存款
      // （engine.js 的 payForced），只比现金会把「存款能兜住」的局算成危险 —— 实测那样的
      // 假警报在 600 局里占 58/60（`.scratch/818/`）。
      // 数据（`.scratch/818/`）。样本内（种子 1–600，用来选规则）：亮 29/1628 屏，命中「买完本回合
      // 就破产」27 次（精准 93.1%、召回 27/27），不亮的 1599 屏里同回合死 0。
      // 样本外（种子 601–1200，阈值一字未动）：亮 28/1601 屏，召回 27/27、假阳 1（精准 96.4%）；
      // 同一批上「两本账 < 可达格最狠一停」的假阳是 9（精准 75%）⇒ 选这个更窄的量不是拟合。
      // 基准率（无警告时同回合死）两批都是 ~1.7%。
      // 为什么值得进 UI（不买臂对照，同种子同骰序只把玩家改成不买）：那 27 局里 13 局整局不破产，
      // 其余 14 局的破产从第 3–6 回合推后到第 31 回合之后 ⇒ 买这一下就是死因。
      const potAfter = you.cash + you.deposit - cost;
      // #1189（屏上说了、实际不成立）：这里原来只拿**一次租**（`ECON.rent`）当阈值，
      // 而这一停真正要付的是 `landingRent(g, seat)` = 四邻对手地块数 × 租（`engine.js` 收租行）。
      // 站在两块对手的地之间时这一停就是 2 次租，买完的钱够付 1 次却不够付 2 次 ⇒
      // 屏上不报危险，买下当场破产。实测（`.scratch/1189/probe/sweep-buyrent.mjs`，40 种子×4 模式）：
      // 「买下当场死、不买能活」的屏默认 22 / push 20，其中原来一声不响的 4 / 3 屏。
      // 典型：seed 14 第 43 天站 (3,1)，四邻两块对手的地 ⇒ 这一停 564 租；买完两本账只剩 526，
      // 屏上写的却是「能再付 1 次租」。
      // 买地不改变这一停的租金（能买的是无主地，本来就不在付租对象里），所以这个量买前买后同值。
      const stopRent = landingRent(g, you.seat);
      const stopLands = stopRent > 0 ? Math.round(stopRent / ECON.rent) : 0;
      const diesThisStop = potAfter < stopRent;
      const cannotPayOneRent = potAfter < ECON.rent;
      // #948（上级裁定二）：**两件事分两行报**，不再挤在一把尺子上：
      //   第一行 = 流动性（买完手上还剩多少）；第二行 = 回本（只比租金与维持费）。
      // 合在一句里的后果是：地价被当成「成本」又当成「已花掉的钱」，两边都不是计分用的那把。
      // 买这一侧的结论句**必须与「买完现金剩 N」相邻**。主人 2026-11-27 在 390×844 上量过：
      // 这句原先排在【回本】段之后（y=366），而限高框止于 y=336 ⇒ 首屏看不到；同一屏的
      // 「买完现金剩 8,600」在 y=124.5 本来就看得到（`game/story/buy-reason-probe.json` 量的同一屏）。
      // 所以问题不是「屏上没有理由」，是**理由与其参照物被放在了不同屏**。移到这里以后，
      // 读者在同一段里拿到「压上多少 → 能收回多少 → 持有成本多少」，不靠滚。
      const allGood = rowsFit.length > 0 && rowsFit.every((r) => r.m !== null && r.m >= need);
      // 单块时主语是「这块地」；**屏上有几块可买地时不能这么说**。实测（`.scratch/buyside` 的
      // 40 局 never 臂）1641 张买地屏里 612 张是「≥2 块且都收得回」，其中 101 张各候选的 m 并不相等
      // （例如 10/10/20）—— 那时「这块地…预计 10 次」既没说哪块、又把最高的那块说成了不存在。
      // 现在的规则：唯一值就说那个数；不唯一就报区间并说明是逐块不同，**不挑一个当作
      // 「这块地」的数**。这与 `mText` 报区间的口径一致（同一屏两个数不能两种口径）。
      const mSame = Math.min(...knownM) === Math.max(...knownM);
      const lots = rowsFit.length;
      const goodNote = allGood && knownM.length > 0
        ? (mSame
          ? `按这个估算${lots > 1 ? `这 ${lots} 块每块` : '这块地'}能收回 `
            + `${(knownM[0] * ECON.rent).toLocaleString()}`
            + `（每停一次 ${ECON.rent} 租 × 预计 ${knownM[0]} 次；持有成本 ${upkeepTotal.toLocaleString()}）。`
          : `按这个估算这 ${lots} 块每块能收回 ${(Math.min(...knownM) * ECON.rent).toLocaleString()}`
            + `–${(Math.max(...knownM) * ECON.rent).toLocaleString()}`
            + `（每停一次 ${ECON.rent} 租 × 预计 ${Math.min(...knownM)}–${Math.max(...knownM)} 次，`
            + `逐块不同；持有成本 ${upkeepTotal.toLocaleString()}）。`)
        // 不重复「买下就压上 N 现金」：紧接着的下一句已经逐字报过。
        : '';
      // 第一次碰到多个同为零的报价：用一笔共同的账代替逐块重复，把棋盘留给玩家看位置。
      // 有收益差、资金短缺或操作风险时不套用这个摘要。
      const compactOpening = modeOf() === 'default' && BOARD.mapId === DEFAULT_MAP && g.day === 1 && opts.length > 1
        && allBad && rowsFit.every(({ m }) => m === 0) && you.cash >= cost && !cannotPayOneRent && stopRent === 0;
      if (compactOpening) {
        openingMath = `估算对手未来 ${leftDays} 天会在哪些路格停下，不数经过。盘上编号是可买的地，浅色格是路。
`
          + `每次收租 ${ECON.rent}；维持费 ${upkeepTurns} 回合 × ${upPerLand} = ${upkeepTotal.toLocaleString()}，因此至少要收 ${need} 次。估算不保证实收。
`
          + `买后现金 ${(you.cash - cost).toLocaleString()}；不买是 ${you.cash.toLocaleString()}。地价按原价计回资产，所以这一屏的资产不减。`;
        $('hint').textContent = `${opts.length} 块地都预计收不到租，要收 ${need} 次才抵维持费。`
          + `只可买一块（${cost.toLocaleString()}），也可不买。对手停在地块上下左右的浅色路格才交租。`;
      } else $('hint').textContent =
        `站在这里，四邻有 ${opts.length} 块无主地。买一块要 ${cost.toLocaleString()}` +
        `（地 ${ECON.landPrice.toLocaleString()} + 建 ${ECON.buildCost.toLocaleString()}），` +
        `买完现金剩 ${(you.cash - cost).toLocaleString()}。` +
        goodNote +
        thisBuy +
        // #1450（屏上说了、实际不成立）：这一屏列了 N 块，但按任何一块（或按「不买」）
        // 处理器都是 `buy()` 紧跟 `endTurn()`（`main.js` 的买地按钮），回合当场结束 ——
        // 剩下那 N−1 块这一回合再也买不了。改前屏上对这件事一个字都没有。
        // 实测（`.scratch/1450/probe/multi40.json`，40 种子、真按钮、按屏去重）：
        // 多块可买屏 77 块（2 块 47 / 3 块 30，40 个种子全都有），其中**能读出"只能买一块"的 0 块**；
        // 真按「买 (」112 次，112 次按完 `phase` 都不是 'decide'、`pendingBuy` 都为空。
        // 只在 opts.length >= 2 时加这句：一块可买时它不改变任何决定，是噪声（判据 §2）。
        (opts.length >= 2
          ? `这一屏列了 ${opts.length} 块，但这一回合只能买一块：按任意一块买下、或按「不买」，`
            + `这一回合就结束，剩下那 ${opts.length - 1} 块这一回合就买不到了。`
            // #1470（屏上说了、实际不成立，第四次）：从句原来是「（下一回合要再停到旁边才买得到）」。
            // 它把限制说成**位置**的（停在旁边就行）。但买地的第二条约束是 `buy()` 的
            // `p.cash >= 地价+建价`，而买完这一块之后现金立刻见底。
            // 实测（`.scratch/1470/probe/nextbuy40.mjs`，40 种子、真按钮、按屏去重）：
            //   77 张多块可买屏里 **15 张（19.5%）下一回合也买不起**。
            //   典型 seed 3 第 3 天：现金 4,480 → 买一块剩 480 → 下一回合 +200 再付维持费
            //   40×3 = 560 < 4,000。玩家读那句会以为「先买这块、下回合再拿那块」。
            //
            // #1503（上级裁定，判据 `.scratch/1503/CRITERIA.md`）：那句虽然字面为真，但把**永久**
            // 说成了**暂时** —— N=120 两政策合计，这句开火的 158/240 局里此后**一个买地屏都没再出现**
            //（中位还剩 56–57 天；`m>=need` 下 119/120，`.scratch/1488/REPORT.md`）。玩家读到
            //「下一回合」会以为还有下一次机会。
            // 现在改成报**这本书怎么走**，而不是报一个回合的快照：
            //   ① 每回合净进项 = 回合收入 − 维持费×买后持有数（`engine.js` rollDice 的 T1.② 与维持费段）；
            //   ② 缺口 = 一块的价 − 下一回合到手现金；
            //   ③ 两个只在引擎里成立、屏上从没说过的事实：买地只认**现金**（`buy()` 的门槛是
            //      `p.cash >= cost`，存款不参与），付款与付租是**先现金后存款**（`payForced`、维持费段同序）
            //      ⇒ 租金只会把缺口推远，不会填它。
            // 不报预计天数：现金以后还会被租打穿，天数算不出来，写了就是第二个「下一回合」。
            // 三个分支都有红对照（判据 §3-N2/N3/N4）：条件不成立就逐字沉默；
            // 数字全部现算，改 `ECON.landPrice` 屏上就跟着变。
            + (() => {
              // 买下后这块地是未抵押的 ⇒ 口径仍从 `upkeepDue()` 来（extra=1）。
              const up = ECON.upkeepPerLand || 0;
              const ownedNext = g.cells.filter((c) => c.owner === you.id && !c.mortgaged).length + 1;
              const netIn = ECON.turnIncome - upkeepDue(g, you, 1);
              const cashNext = Math.max(0, you.cash - cost + netIn);
              if (cashNext >= cost) return '';
              const gap = cost - cashNext;
              return ` 买下这一块后，每个你自己的回合现金净增 ${netIn >= 0 ? '+' : ''}${netIn.toLocaleString()}`
                + `（回合收入 ${ECON.turnIncome.toLocaleString()} − 维持费 ${up.toLocaleString()}×${ownedNext}），`
                + `下一回合到手现金约 ${cashNext.toLocaleString()}，离一块的 ${cost.toLocaleString()} 还差 ${gap.toLocaleString()}。`
                + `买地只认现金（存款不算在内）；`
                // #1516（上级裁定）：这里原来还有一支 `netIn <= 0` 的文案「按这个数现金不会自己涨回来」。
                // 判据 `.scratch/1516/CRITERIA.md` §A 要求：可达就留，不可达就删。实测**不可达**：
                //   净进项 = 200 − 40×持有 ⇒ ≤0 需要买后持有 ≥ 5 块 = 20,000 现金。
                //   200 种子 × 4 臂（含 GREEDY 买得起就买）里，买后持有数**最大只到 3**（ge5 = 0/200）；
                //   纯囤不买（现金上界那一臂）的现金峰值 200/200 局全部 < 20,000（中位 12,800，最大 18,760）。
                //   ⇒ 这段文案在真实局里一次也印不出来。留一段永不执行的文案是负债，故删除。
                // 复原条件：若 `turnIncome` 抬高或 `upkeepPerLand` 降低到使「持有 ≥ 5 块」可期，
                //   这一段必须连同它的判据一起加回来 —— 不要只在文案里加、却不再验证它可达。
                + ` 下一回合再停到这几块旁边也一样：拦住你的是钱，不是位置。`;
            })()
          : '') +
        (diesThisStop
          ? `⚠ 这一停四邻有 ${stopLands} 块对手的地，本回合结束要付 ${stopRent.toLocaleString()} 租；` +
            `买完你一共只剩 ${potAfter.toLocaleString()}（现金 + 存款）—— 买下这一下就当场破产。`
          : cannotPayOneRent
            ? `⚠ 买完之后你一共只剩 ${potAfter.toLocaleString()}（现金 + 存款），连一次租 ${ECON.rent} 都付不出 —— 下次停在对手的地上就当场破产。`
            : '') +
        `【流动性】` +
        (diesThisStop || cannotPayOneRent
          // 这里不能写 markdown 的 **加粗**：hint 是纯文本节点，符号会原样出现在玩家屏幕上。
          ? `买下当场就撑不住（见上），这是现在的问题，与多久回本无关。`
          // #1301（屏上说了、实际不成立，第三次）：这句原来只按**一次租**算能撑几停。
          // 引擎收租是四邻每块对手的地各收一次（`collectRentNow()`），站在两块地之间
          // 这一停就是 2R —— 而**同一屏的上面几行**已经用 `stopRent = landingRent()` 说了
          // 「这一停四邻有 N 块对手的地 … 要付 2R」。同一屏两处对「一次」的口径不同。
          // 实测（`.scratch/1301/probe/agg.mjs`，真 UI 探针 × 40 种子 × 4 模式 = 5993 张买地屏）：
          //   这一停 0 块地 1157 屏 / 1 块 4362 屏 / **≥2 块 474 屏（7.9%，8 个种子，3–59 天）**；
          //   474 屏上 `屏上 N / 按这一停真能撑的停数` 中位 **2.06**（min 2 / max 3）。
          // 决定后果（`.scratch/1301/probe/arms.mjs`，同种子同骰序只换买不买判据，K=5…10）：
          //   seed 36 第 8 天站 (5,3)，屏写「能再付 6 次租」而按这一停（480）只够 3 次 ⇒
          //   两臂在 K=8 时买/不买分岔，终局资产 22,560 vs 21,960。
          // 改法只补这一停的口径，不动上一行已经说过的 stopRent，也不改默认（停 1 块地时逐字不变）。
          : stopLands >= 2
            ? `买完两本账还有 ${potAfter.toLocaleString()}；按每停一次租 ${ECON.rent} 算是 ${Math.floor(potAfter / ECON.rent)} 次，` +
              `但你脚下这一停要付 ${stopRent.toLocaleString()}（四邻 ${stopLands} 块对手的地，各 ${ECON.rent}）—— ` +
              `按这一停算只够 ${Math.floor(potAfter / stopRent)} 次。`
            : `买完两本账还有 ${potAfter.toLocaleString()}，能再付 ${Math.floor(potAfter / ECON.rent)} 次租。`) +
        `【回本】租子 ${ECON.rent}/次；本局还剩 ${leftDays} 天。` +
        // #794：维持费必须**在买之前**说得出来（用户验收口径）。它改变的是“成本”与“回本次数”，
        // 所以直接报：每回合付多少 · 还要付几次 · 共多少 · 含它之后要收满多少次。
        // #948（上级裁定一）：回本只能跟维持费比 —— 买地不减资产（engine.js:470-474 把地价按原价
        // 记回资产）。所以「回收成本 = 地价 + 建 + 维持费」是把地价当成了花掉的钱，已改。
        // 地价仍要说，但改在**流动性**那一侧：买完手上还剩多少现金（上一句已经报了）。
        (upPerLand > 0
          ? `买下后每回合还要付维持费 ${upPerLand}（这块地自己的回合，共 ${upkeepTurns} 次、${upkeepTotal}）；` +
            `地价会在资产里按原价计回，所以回本只看维持费：收满 ${need} 次租（${(need * ECON.rent).toLocaleString()}）就盖住。`
          : `现在没有持有维持费，买下就不减资产（地价按原价记回），谈不上「收不回本」。`) +
        `${each}。` + sameNote + allNote +
        // 主人实测（普通入口、两臂各 121 次点击、策略相同、只差第一下）：
        //   seed 1 第 1 天 (6,3)：买 → 资产 17,402（输 19,118）；不买 → 19,762（赢）。
        //   seed 42 同样两臂：17,040（输）/ 19,400（平）。
        // 差价 2,360 = 一次买地的量级，但 **seed 42 两支打平**（17,040 / 19,400）
        // ⇒ 屏上不许写「足以翻转胜负」，那是一句被主人自己的读数推翻的话。
        // 屏上前面几段只回答「这笔买卖划不划算」，没有一句说「这一步压上了什么」。
        // 这里只报**可判定的后果**：两条支路的现金各自多少 + 量级。
        // 不印 2,360 这个字面量：它是两局的实测，跟着平衡改动就会变，而屏上的数必须能溯源到引擎。
        // 也不写「等于 N 次收租」：那是把 4000/282 当成回本次数，与同一屏上面的回本口径冲突。
        `这一步压上的是 ${cost.toLocaleString()} 现金：买下后手上 ${(you.cash - cost).toLocaleString()}，`
        + `不买是 ${you.cash.toLocaleString()}；本盘一次租 ${ECON.rent}。`
        + `实测同一局面只差这一下，60 天后资产能差一次买地的量级。` +
        // 上一句给的是**量级**，不是胜负：seed 1 两支差 2,360（17,402 / 19,762），
        // seed 42 差同样的 2,360，但「不买」那支只是打平（19,400）而不是赢。
        // 「本盘一次租」留着，是因为读者要用它把 4,000 换算成停数；
        // 但不能写成「= N 次收租」（见上一段注释）。
        // 「你脚下这一停要付 X」不再重复：这一屏【流动性】那段已经报过 stopRent。
        // #863 回滚说明（重要，别重蹈）：我一度把这句改成「上面「剩 X 天约 M 次」的 M = …；
        // 按钮上的 ≈收 M/need 是同一个 M」。量了一下反而更差：
        //   原句 44 字、屏上找不到字面形态的符号 1 个（N）；
        //   我那版 76 字、找不到字面的符号 2 个（M 和 need）。
        // ⇒ 换了个字母没解决问题，还多引入一个占位符。已回滚到原句。
        // 可选的无占位符版（70 字、1 个符号也不剩）要按 m 是否唯一分岔（95.5% 唯一 / 4.5% 不唯一），
        // 属另一件事，等裁定后再做（`.scratch/863/no-placeholder.mjs`）。
        // #1273：两种盘现在走同一条路 —— 都在**当前盘、当前局面**上现算，
        // 所以不再分「有实测表 / 没实测表」两支。这句只解释那个数是怎么来的。
        (`（「预计可收租 N 次」= 从对手现在的位置出发，模拟它接下来 ${leftDays} 天的走法，`
        + `取它停在这块地上下左右相邻格的平均次数。不数经过或踩中本格，也不保证到账。）`
        // #1391：买地屏也是行动窗口 —— 挖的提示/按钮与 idle 屏共用 `digBlock()`。
        + (digBlock(you, addBtn) || ''));
      for (const [i, { c: cell, m }] of rowsFit.entries()) {
        const near = roadNeighbors(g, cell);
        // 回不了本的选项直接标出来 —— 这是本单要回答的那个「值不值」，不是让人自己算。
        // #456：判据从「60 天总收入 < 15」换成「**按剩余天数折算后** < 15」。
        // 前者会把一局快收场时买的地也算成划算（60 天 29 次 ≥ 15），可那时只剩几天，收不满。
        // #948：need 现在只括维持费（计分口径），所以这个标记与新门槛同一把尺子。
        // 实测（`.scratch/948/recompute.mjs`，种子 1–300，9402 屏）：按新尺子标「收不回」的 157 屏里，
        // 同骰流反事实下买下资产更高的屏数 = 0，与计分口径一致（旧尺子是 5398 屏 / 其中 5241 买下更好）。
        const warn = m !== null && m < need ? ' ⚠ 收不回' : '';
        // #818：付不付得出租与回不回得了本是两个判定，标在同一个按钮上要能分开读。
        const canPay = diesThisStop ? ' ⚠ 买完当场破产' : cannotPayOneRent ? ' ⚠ 买完付不出租' : '';
        // need === 0（没有维持费）时不写「M/0 次」——分母 0 读不成一句话，也没有回本这回事。
        const prog = need > 0 ? `≈收 ${m}/${need} 次` : `≈收 ${m} 次（无维持费，买下不减资产）`;
        const label = compactOpening ? `买 (${cell.col},${cell.row}) · ${buyBadge(i)}` : m === null
          ? `买 (${cell.col},${cell.row}) — ${cost.toLocaleString()} · 四邻 ${near} 格路${canPay}`
          : `买 (${cell.col},${cell.row}) — ${cost.toLocaleString()} · 剩 ${leftDays} 天${prog}${warn}${canPay}`;
        // 2026-11-27：买不起的地也列出来（标「现金不够」），不再因为现金门槛而**整块消失**。
        // 这就是那条死路的另一面：屏上明明有一块 4,000 的地，玩家拿到钱后却看不到买地键。
        // 按钮仍然可以按 —— 按下去引擎会拒绝（`buy()` 只看 `p.cash`），拒绝理由由 `buy()` 给。
        // 不假装它“能买”：标签直接写差多少，与赎回键「· 现金不够」同一写法。
        const short = cost - you.cash;
        if (short > 0) {
          addBtn(`买 (${cell.col},${cell.row}) — ${cost.toLocaleString()} · 现金不够（差 ${short.toLocaleString()}）`,
            'buy-broke', () => {
              const okBuy = buy(g, cell.col, cell.row);
              if (!okBuy) mortgageNotice = `买不了 (${cell.col},${cell.row})：现金 ${you.cash.toLocaleString()} 不够 ${cost.toLocaleString()}。`;
              render();
            });
        } else {
          addBtn(label, compactOpening ? 'buy opening-buy' : 'buy', () => {
            buyAtStop(cell.col, cell.row);
            finishPlayerTurn();
          });
        }
      }
      // 「不买」必须一直在：它是另一条分支，也是不想买贵/收不回的地时的唯一出路。
      // （这条被覆盖写漏过一次：真按钮驱动当场报 stuck-decide，hint 说有 1 块无主地，
      //   动作区却没任何按钮。）
      addBtn('不买', compactOpening ? 'opening-buy' : '', () => {
        retryPoint = investmentPoint(null) || retryPoint;
        rememberDecline();
        declineBuy(g);
        finishPlayerTurn();
      });
      // 买不起、也没法押地凑的时候，这一屏只有「不买」这一条路。玩家真正会停下来的
      // 就是这一屏（一路按「结束并掷骰」的人根本不到掷骰前那一屏），所以快进键摆在这里。
      // 买得起或押得出时 `tapeOffer()` 会返回 null —— 那一屏确实有选择。
      if (TAPE_ON && !repair) addTapeAction(addBtn, true);
    } else {
      // #1432（屏上说了、实际不成立）：这一支原来无条件写「四邻没有可买的地」。
      // 但 `pendingBuy` 为空有**两条**路径，不是一条：
      //   ① 四邻确实没有 `kind==='ground' && owner===null` 的格；
      //   ② 四邻有那种格，只是 `buyableNear()` 的第三个条件 `player.cash >= 4000` 没过。
      // 实测（`.scratch/1432/probe/decidegap.mjs`，40 种子一局一进程、按屏去重、政策写死）：
      // 1850 张「没有买地按钮」的买地屏里，① 1224 屏、② **626 屏（33.8%）**，
      // 出现在 40 个种子里的 **21 个**；③「有地且现金够却仍没列出来」0 屏（结构性异常为 0）。
      // 典型（seed 1 第 4 天，站 (2,4)）：现金 560、存款 846，(1,4) 与 (2,5) 都是无主地块，
      // 屏上却写「四邻没有可买的地」—— 玩家的结论会是「这里没地」，而不是「我差 3,440」。
      // 这两件事会引出相反的下一个动作，所以必须分开说。
      //
      // 口径纪律（判据 §1.5）：`buy()` 的唯一门槛是 `p.cash < cost`（`engine.js` buy()），
      // **存款不参与买地**。所以缺口的算法是 `cost - cash`，句子里也只能写「现金」，
      // 不能写「两本账」—— 那等于告诉玩家一件引擎不认的事。
      const hereCell = g.cells[you.seat];
      const free = [];
      for (const d of Object.keys(DIRS)) {
        const c = cellAt(g, hereCell.col + DIRS[d][0], hereCell.row + DIRS[d][1]);
        if (c && c.kind === 'ground' && c.owner === null) free.push(`(${c.col},${c.row})`);
      }
      const costAll = ECON.landPrice + ECON.buildCost;
      // 2026-11-27 实玩量到：seed 13 一局 80 张玩家屏里有 **18 张**是「盘面上有一个可点的
      // 待买格，但动作区没有买键」，而提示条也没说盘面上那块能点 —— 玩家手上明明有一个选择，
      // 屏上却只写了「差 3,320」。所以这一支要把两件事说全：那块地可点，以及怎么把它变成买得起。
      const shortBy = costAll - you.cash;
      // 2026-11-27 主人实测抓到的自相矛盾：这一句原来写「每块 1,500」（= landPrice×0.5），
      // 而同一屏的抵押键与引擎都用 `landValue()×MORTGAGE_RATE` = **2,000**
      // （`engine.js:370` 的 landValue = 地价 + 建价）。同一屏两个数，玩家当然会怀疑
      // 游戏到底按哪个执行。现在**直接取按钮用的那个数**，不另算一套。
      const mortPer = Math.round(landValue() * MORTGAGE_RATE);
      const mortgageN = Math.ceil(Math.max(0, shortBy) / Math.max(1, mortPer));
      const canMort = free.length ? g.cells.filter((c) => c.owner === you.id && !c.mortgaged).length : 0;
      const howTo = (mortgageN > 0 && canMort >= mortgageN)
        ? `点棋盘上那一格可以试买（钱不够时只会提醒、不会结束这一回合）。`
          + ` 押掉 ${mortgageN} 块地（每块 ${mortPer.toLocaleString()}）就能凑够。`
        : (mortgageN > 0
          ? `点棋盘上那一格可以试买（钱不够时只会提醒、不会结束这一回合）。`
            + ` 你只有 ${canMort} 块可押，押满也凑不够 ${costAll.toLocaleString()} —— 这一块这一回合买不成。`
          : `点棋盘上那一格可以买下。`);
      $('hint').textContent = (free.length
        ? `这一回合走到了头。脚下四邻有 ${free.length} 块无主地：${free.join('、')}，`
          + `一块要 ${costAll.toLocaleString()}（地 ${ECON.landPrice.toLocaleString()} + 建 ${ECON.buildCost.toLocaleString()}）。`
          + `你现在现金 ${you.cash.toLocaleString()}，差 ${shortBy.toLocaleString()} —— 买地只能付现金，存款不算。`
          + howTo
        : '这一回合走到了头，四邻没有可买的地。'
          // #1730（纯显示缺口）：这一支原来把「这里没地」说成了终点。
          // 实测（60 种子／36 张盘／真按钮，一进程一种子）：无买键 decide 屏 2880 张里
          //   2696 张（93.6%）四邻一块无主地都没有，**可盘上还剩下 28–31 块无主地**，
          //   其中贴着路格（⇒ 走到旁边就能买）的有 7–10 块 —— 「一块也不贴路」的屏 **0/2880**。
          //   而原句一个字都不提别处，玩家读到的是「这里没地」，而不是「地不在这儿」。
          // 所以补一句**只报世界事实**的话：还剩几块、其中几块贴着路、买它要走到旁边。
          // 不报「你走得到/走不到」：可达集合每屏都是全盘路格（实测 1.000），这一层不必说。
          // 也不给建议、不改规则 —— 那句话属产品决定（本单不裁）。
          + (repair ? '' : (() => {
            const rest = g.cells.filter((c) => c.kind === 'ground' && c.owner === null);
            if (!rest.length) return ' 盘上没有无主地了，这一局不会再有买地的机会。';
            const onRoad = rest.filter((c) => ['东', '南', '西', '北']
              .some((d) => {
                const n = cellAt(g, c.col + DIRS[d][0], c.row + DIRS[d][1]);
                return n && n.kind === 'road';
              })).length;
            // #1771（屏上说了、实际不成立）：上面那句「要买它们，得先走到它们旁边」只报了邻接一条门，
            // 但 `buy()` 的另一条门是现金 —— 实测 8012 真入口、种子 1–8 到第 20 天：
            //   第 20 天 7 张 decide 屏 **7/7 是「四邻无主地 0」**，而其中现金 80–3472、**7/7 都低于**
            //   4,000；门 C 屏共 115 张里 84 张（73.0%）现金也不够，中位现金 638（差 3,362），
            //   而这些屏上提到「现金/差多少」的 **0 张**。
            // 那种局面里玩家读到的是「地不在这儿」，于是下一局会去怪地图 —— 而他同时也没钱，
            // 两件事引出相反的下一动作（攒钱 vs 换路线），必须分开说，且只报引擎真认的那条。
            // 口径纪律：`buy()` 只看 `p.cash`（engine.js buy()），存款不参与 ⇒ 只写「现金」。
            const costAll2 = ECON.landPrice + ECON.buildCost;
            const short = purchaseFunds(g, you) < costAll2;
            // #1813（「读不出要干什么」那一屏）：原句只写了「要买它们，得先走到它们旁边」，
            // 没有一个字说**怎么走**。玩家读完之后能做的只有「结束回合」，于是「怎么才能走到
            // 那儿」成了一个没有答案的问题 —— 屏上没写、按钮也不在。
            // 先把这个局面量死（`.scratch/1813/`，30 种子×7 张可用图×2 臂，420 局）：
            //   ① 「等」确实会输：纯等待 20/210 独立胜（9.5%，14 局破产），读屏 130/210（61.9%）；
            //      配对资产差中位 +3,502（正 152 / 负 17）⇒ 这局有决策压力，不是「怎么玩都一样」。
            //   ② 但压力全在前几天：210 局里读屏买地 1,021 次，第 7 天之后只有 32 次（3.1%）；
            //      「>6 天一律不买」的臂与读屏臂 210 对里胜负只翻 1 例、中位资产差 0。
            //   ③ 方向屏（唯一能选往哪走的地方）210 局合计只有 120 屏，**最晚出现在第 5 天**，
            //      95/210 局一次都没有 ⇒ 后段根本没有「走过去」这条路，这一屏不许暗示它存在。
            // 句子上能说的只有引擎认的两件事：买地只看脚下四邻；往哪走不在这屏上决定。
            // 探针 `.scratch/1813/reachdecide.mjs`（3 图各 60 张 decide 屏）钉住后半句：
            //   `g.momentum` 全部是 0 ⇒ 这一屏确实没有「拐个方向接着走」这回事。
            //   （我第一版就在这屏上写了那句，被它当场打回。）
            // 不暗示能走到、不给建议、不预测哪一天会有机会。
            const head = ` 盘上还有 ${rest.length} 块无主地，其中 ${onRoad} 块贴着路；`
              + '买地只认脚下四邻，所以要买它们得走到它们旁边 —— 但往哪走不是这一屏定的：'
              + '平时骰子把你带到哪就是哪，只有屏幕上要你「选方向」的那一屏才由你定。';
            // 只陈述「你现在现金多少 / 一块要多少」两个事实，**不报差额、不说原因**。
            // 为什么不报差额：#1432 b) 定过这一屏「真没地时不许报差额」——报差额等于把这一屏的
            //   原因归到钱上，可这一屏的按钮不在，是四邻没地，与现金无关。两个事实并列就够玩家
            //   自己得出结论，也不给建议、不预测哪天会有机会。
            if (g.roadCollapse) return short ? ` 买地可用现金和收租存款（共 ${purchaseFunds(g, you).toLocaleString()}）；一块要 ${costAll2.toLocaleString()}。` : '';
            return short
              ? head + ` （你现在现金 ${you.cash.toLocaleString()}，一块要 ${costAll2.toLocaleString()}。）`
              : head;
          })())) + (digBlock(you, addBtn) || '');
      // #1784：买地屏也是行动阶段（T3），抵押/赎回也在这里挂。
      // 实测必要：seed 1 从第 5 天到第 60 天每天唯一停下来的屏就是这一支
      //   （`结束回合` 一张），现金归 0 之后玩家没有任何其它可做的动作。
      // #3124：只在这一停的租超过现金与存款之和时，提前报出破产后果。
      const stopRent = landingRent(g, you.seat);
      const available = you.cash + you.deposit;
      const gap = stopRent - available;
      let endLabel = repair ? '留断 · 不花钱，结束回合' : '结束回合';
      if (stopRent > 0 && gap > 0) {
        endLabel = `结束回合（差 ${gap.toLocaleString()}，将破产）`;
        const warning = `⚠ 这一停应付租金 ${stopRent.toLocaleString()}，`
          + `现金 ${you.cash.toLocaleString()} + 存款 ${you.deposit.toLocaleString()} = ${available.toLocaleString()}，`
          + `还差 ${gap.toLocaleString()}。现在结束回合会破产，资产归零。`;
        $('hint').textContent = `${warning} ${$('hint').textContent}`;
      }
      $('hint').textContent += mortgageBlock(you, addBtn, gap);
      const canContinue = !repair && gap <= 0 && g.day < 60 && !(RULES.pushable || RULES.merge || RULES.dig);
      // The charge belongs to ending the stop, not to the optional next roll.
      // Put it in the action bar, so it stays beside both choices on a phone.
      const sharedRent = stopRent > 0;
      if (sharedRent) {
        const due = document.createElement('p');
        due.id = 'stop-rent-due';
        due.className = 'stop-rent-due';
        const amount = document.createElement('strong');
        amount.textContent = `本停应付租金 ${stopRent.toLocaleString()}。`;
        const consequence = document.createElement('span');
        consequence.textContent = gap > 0 ? '现在结束，钱不够付清，会破产。'
          : canContinue ? '两种结束方式都会先付这笔租。' : '结束回合时付这笔租。';
        due.appendChild(amount);
        due.appendChild(consequence);
        box.appendChild(due);
      }
      const end = addBtn(endLabel, 'primary', () => finishPlayerTurn());
      const quick = canContinue ? addContinueRoll(addBtn, sharedRent ? 0 : stopRent) : null;
      // 快进也要摆在这一屏：这一屏才是玩家真正会停下来的地方（一路「结束并掷骰」的人
      // 从不到达掷骰前那一屏）。目的地仍写在键上；任何真按键面前它不会出现。
      if (TAPE_ON && !repair && gap <= 0) addTapeAction(addBtn, true);
      if (sharedRent) {
        end.setAttribute('aria-describedby', 'stop-rent-due');
        if (quick) quick.setAttribute('aria-describedby', 'stop-rent-due');
      }
    }
  }
}

/** 不合格的图：把原因写到脸上，并把「回默认盘」做成一个按钮。
 *  不伪装成可玩：不渲染掷骰按钮、不渲染买地按钮，所以人不会以为是自己没找到玩法。
 */
function renderUnfit() {
  renderBoard();
  renderStats();
  renderLog();
  const fit = FIT || {};
  const box = $('actions');
  box.innerHTML = '';
  const b = document.createElement('button');
  b.className = 'act primary';
  b.textContent = `回到默认图 ${DEFAULT_MAP}`;
  b.addEventListener('click', () => {
    const u = new URL(location.href);
    u.searchParams.delete('map');
    location.href = u.toString();
  });
  box.appendChild(b);
  $('hint').textContent =
    `这张图（${BOARD.mapId}）在现行规格下无法成局，所以没有开局：${unfitReason(fit)}。` +
    ` 这不是你点错了 —— maps.yaml 只给了尺寸/锚点/max_r/预置块数，没有逐格坐标，` +
    `路网是生成器调的，15 张图里有 8 张凑不出两侧决策。默认图不受影响。`;
  $('status').textContent = '第 1 天 · 未开局 · 该图布局不合格';
}

/* ── #1871：短视口下方向屏的候选格会整格落在视口外 ─────────────────────
 * 实测（真 Edge，`.scratch/1871/dir-before.json`，old-flat seed 1–10，10/10 同形）：
 *   800×600：第一候选（北）358–458 全可见，**第二候选（南）565–665**，视口高 600
 *            ⇒ 中心点 615 在视口外，`elementFromPoint` 命中 null；#actions 固定条还压住 583–600。
 *   1366×768：两格都完整可见（346–440 / 540–635）⇒ 这一支在宽屏上必须一个像素都不滚。
 *
 * 两条试过但没用的路（数据在 `.scratch/1871/`）：
 *   ① 整页滚 90px：两格能全进去（274–575），但 hint（正是写着「点哪两格」那句）顶 75
 *      ⇒ 第一行被切到 −15。
 *   ② 把棋盘限高成自滚区：两格能全进去，但**每屏**棋盘只露 362/706px —— 方向屏约 1 张/局，
 *      拿所有屏的棋盘去换它，得不偿失。
 *
 * 现在的修法：整页滚（不动布局尺寸）+ `#hint` 在窄屏 sticky（`style.css` 的 860px 段）。
 * 这样滚到候选时 hint 仍在屏顶、一直读得到「点哪两格」。本函数只负责把候选格滚进
 * `[hint 底边 + 缝, 可用下限)` 这个区间，可用下限 = min(视口高, 固定动作条顶边)。
 * 只改布局，不碰经济/规则/掷骰/`dataset.dir`。 */
const REACH_GAP = 8;   // 候选格与可视区边界留的缝

/* ── 尾部留白跟着固定条走（#3256d）──────────────────────────────────────
 * `style.css` 的三档 `body{padding-bottom}`（152/172/196）是按「四键 ~105、五键 +、六键 +
 * 估到 168/188.5」写的常量；真机实测（`.scratch/3256c/measure3.json`，9 存档 × 10 宽）
 * 真条高最高 335.86，于是 9 屏上末段内容比条矮（`deficit = barH − tailSpace` 最大 122.19），
 * 滚到底仍有最新几条日志压在条后。这里不再猜常量：fixed 时把 `body.padding-bottom` 写成
 * `ceil(barH) + 2`，`#app` 自己的 18 px 另算。
 * **只增不减**：`base + appPB >= barH` 的屏一个内联值都不写 ⇒ 那些屏逐位等于改前。
 * >860 宽是 `position: static`（条在流里，不盖内容）⇒ 不写，CSS 分档原样。
 * 首屏构图（`scrollY=0` 时条盖住棋盘下沿）**不归这里管**：调留白改不了它（#3256c §4）。 */
const TAIL_SLACK = 2;
/* 分档基线的测量代价（#3256d 自主发现的第一处真缺陷）：
 * 初版每帧「清内联 → 读回 CSS 分档」。清空那一瞬文档会缩回分档高度，而 `scrollY` 由浏览器
 * 自己夹到新的可滚上限 —— **已经滚到底的玩家每按一下键就被往上拽 padding 增量那么多**。
 * 实测（`.scratch/3256d/jump2-*.json`，13/20 九档）：候选稳态 Δ −142/−121/−86/−48，基线 Δ0。
 * 现在：每个断点档的基线**只量一次**并缓存（量时先把 scrollY 记下，同帧还回去），
 * 之后稳态一个内联值都不改 ⇒ 既不夹 scrollY，也不每帧写盘。
 * 第二处取舍：同一次页面里**只增不减**（从 8 键屏换到 4 键屏时不把 padding 收小）。
 * 理由同样是 `scrollY`：缩文档会把在底部的玩家拽下去，这跟“修正裁切”不是同一个目标。
 * 代价只是短条屏底部多出一块空白（下界是 CSS 分档值，不会小于改前）。 */
const bandBases = new Map();   // 断点档 → CSS 分档的 body padding-bottom
function bandId(w) { return w <= 399 ? 's' : w <= 699 ? 'm' : w <= 860 ? 'f' : 'wide'; }
function bandBaseOf(body, id) {
  if (bandBases.has(id)) return bandBases.get(id);
  const sy = Math.round(window.scrollY || 0);
  const prev = body.style.paddingBottom;
  body.style.paddingBottom = '';
  const base = parseFloat(getComputedStyle(body).paddingBottom) || 0;
  body.style.paddingBottom = prev;
  bandBases.set(id, base);
  if (Math.round(window.scrollY || 0) !== sy) window.scrollTo(0, sy);   // 量基线时被夹住 ⇒ 同帧还回去
  return base;
}
const FOCUS_GAP_PX = 12;   // 焦点环与屏顶那块之间的缝（与 revealFocusedCell 的 FOCUS_GAP 一致）

/* T17：把「窄屏屏顶那块钉住的东西有多少高」写成一个 CSS 变量 `--head-h`，
 * 让 `.cell { scroll-margin-top: var(--head-h) }` 能在**浏览器自己那次 focus 滚动**里生效。
 * 为什么必须是这条路径：实测（`.scratch/m1final/focusorder.mjs`）`#pane-head` 不是格的祖先，
 * 而且 Chrome 在 `focusin` 之前就已经把「把焦点滚进视野」做完了——从处理函数里改 scrollY
 * 要跟浏览器抢，两版都只抢到一部分（407 → 171，仍被盖住）。`scroll-margin-top` 是浏览器
 * 自己算的，天然就是对的时机；它只能吃常量，所以这里每帧把**实测值**写进变量。
 * 宽度断点与 `.css` 里 `@media (max-width: 860px)` 对齐：宽屏头上是 static、不盖内容 ⇒ 0。
 * 桩环境没布局 ⇒ 什么都不写（照 `syncTailSpace` 的环境自检写法）。 */
function syncFocusMargin() {
  const head = $('pane-head');
  const body = document.body;
  if (!head || !body || !body.style || typeof body.style.setProperty !== 'function') return;
  if (typeof getComputedStyle !== 'function' || typeof window.innerWidth !== 'number'
    || typeof head.getBoundingClientRect !== 'function') return;
  let h = 0;
  const cs = getComputedStyle(head);
  if (cs && cs.position === 'sticky' && window.innerWidth <= 860) {
    const r = head.getBoundingClientRect();
    if (r && r.height > 0) h = Math.ceil(r.height);
  }
  const want = h ? `${h + FOCUS_GAP_PX}px` : '0px';
  if (body.style.getPropertyValue('--head-h') !== want) body.style.setProperty('--head-h', want);
}

function syncTailSpace() {
  const box = $('actions');
  const body = document.body;
  if (!box || !body || !body.style) return;
  /* 环境自检（#3259 采用时补的）：这一段量的是**布局**，而 `game/test/dom-stub.mjs` 里没有布局 ——
   * 没有 `getComputedStyle` / `getBoundingClientRect` / `innerHeight` 的地方，答案不是「条不在」
   * 而是「量不出来」。直接调会抛 ReferenceError，把整个 main.js 的加载弄死（ui.smoke 首条就红）。
   * 写法照 `ensureCandidatesVisible()`（本文件下方）与 `seedbar.js`：先问这层在不在，再动手。
   * 量不出来就**什么都不写** ⇒ 桩环境里 `body.paddingBottom` 保持原样，与改前逐位相同。 */
  if (typeof getComputedStyle !== 'function' || typeof window.innerHeight !== 'number'
    || typeof box.getBoundingClientRect !== 'function') return;
  if (getComputedStyle(box).position !== 'fixed') {       // >860：条在流里，不盖内容
    if (body.style.paddingBottom) body.style.paddingBottom = '';
    return;
  }
  syncFocusMargin();
  const appPB = parseFloat(getComputedStyle($('app')).paddingBottom) || 0;
  const barH = box.getBoundingClientRect().height;
  const band = bandBaseOf(body, bandId(window.innerWidth));
  const need = Math.ceil(barH) + TAIL_SLACK - appPB;      // 需要的 body 下留白（#app 的 18 px 另算）
  const target = Math.max(band, need);                   // 下界永远是 CSS 分档值（不小于改前）
  const cur = parseFloat(body.style.paddingBottom) || band;   // 没写过内联值 ⇒ 就是分档值，别拿 0 当起点
  if (cur < target) { body.style.paddingBottom = `${target}px`; return; }   // 不够 ⇒ 长高
  if (cur > target) {
    // 上一屏留得更宽、本屏用不着：能收就收（否则从 8 键屏换到短条屏底部会留一块空白），
    // 但**只在收完不会把玩家当前的读数推上去时**收。判据就是浏览器自己的夹取条件：
    // `scrollY <= 新文档高 − 视口高`。不满足就留着宽的那份（宁多勿裁），下一次再试。
    const shrink = cur - target;
    if (document.documentElement.scrollHeight - shrink - window.innerHeight >= (window.scrollY || 0)) {
      body.style.paddingBottom = `${target}px`;
    }
  }
}

/** 方向屏把页面滚走了多少之前的落点。`null` = 本屏没滚过（或已还回去）。
 * 为什么要记：scrollY 是**页面级**状态，换屏不归零。
 * 实测（真 Edge，`.scratch/1871/cover-after.json` vs `cover-before.json`，old-flat 1–10）：
 *   800×600、本局先出现过一张方向屏之后，买地屏停在 scrollY=191，钉住的头（底 222）
 *   压住棋盘顶部 161px ⇒ 49 个格子中心点里 21 个被 `#hint` 顶掉；改前同一屏是 scrollY 0、0 遮挡。
 *   ⇒ 「非方向屏 0 像素」这句只对**单次 render** 成立，对页面不是。所以滚出去的要自己还回来。 */
let dirScrollOrigin = null;

/** 把候选格滚进可视区；返回实际滚动的像素（0 = 本来就在里面，什么都没做）。
 *
 * `mode`：
 *   'strict'（默认，行为与 #1871 逐字相同）—— 整个外接框落在 [ceiling, limit] 内才罢手。
 *   'reachable' —— 只要求每格中心点落在 [ceiling, limit] 内。
 * 为什么要有第二档（#2826/#2844 规则 2：同一张方向屏的后续重渲不许把玩家自己滚到的位置拉回去）：
 * 真 Edge 800×600，玩家手滚 +40 后第一格上沿 216，ceiling = 钉住头底 226 + 缝 8 = 234 ⇒
 * 旧判据认定「上沿被盖」，回滚 18px（241→223）；而两格中心 270 / 481 都在 [234, 583] 内且
 * `hit===true`。中心点本来就是 #1871 的尺子（中心 `elementFromPoint` 命中自己 = 可点）。
 * 中心出带时仍按原公式滚 ⇒ 规则 4「任何重渲都不许把决策控制留在窗外」由几何保证。
 * 进入方向屏那一帧仍走 'strict'：规则 1「没动过的屏要让这一屏问的东西可见」不变。
 * 归因：重渲前后 maxScroll / scrollHeight / 棋盘文档坐标都不变，而直接调本函数返回 −18 ⇒
 * 页面是被这里滚走的，不是浏览器夹的、也不是滚动锚定。 */
function ensureCandidatesVisible(mode = 'strict') {
  const board = $('board');
  if (!board || !board.children) return 0;
  if (typeof window.innerHeight !== 'number' || !window.innerHeight) return 0;
  if (typeof window.scrollTo !== 'function') return 0;
  const rects = [];
  for (const el of board.children) {
    if (el.classList && el.classList.contains('candidate')
        && typeof el.getBoundingClientRect === 'function') rects.push(el.getBoundingClientRect());
  }
  if (!rects.length) return 0;
  const vh = window.innerHeight;
  // 动作条：只有窄屏那条是 position:fixed（#1643），它压在视口底部，候选不能让到它下面。
  let limit = vh;
  const bar = $('actions');
  if (bar && typeof bar.getBoundingClientRect === 'function' && typeof getComputedStyle === 'function') {
    const cs = getComputedStyle(bar);
    if (cs && cs.position === 'fixed') {
      const r = bar.getBoundingClientRect();
      if (r && r.top > 0) limit = Math.min(limit, Math.round(r.top));
    }
  }
  // 窄屏上「顶栏 ＋ hint」是一整块被钉住的（`#pane-head`，sticky）⇒ 它占着屏顶那一段，
  // 候选不能被滚到它底下。这里不写死 id：从 #hint 往上找最近的 sticky/fixed 祖先，
  // 换了包裹结构也不用改这里。宽屏没有这种祖先 ⇒ ceiling 0（宽屏本来就该 0 像素）。
  let ceiling = 0;
  const hintEl = $('hint');
  if (hintEl && typeof hintEl.getBoundingClientRect === 'function' && typeof getComputedStyle === 'function') {
    for (let n = hintEl; n && typeof n.getBoundingClientRect === 'function'; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const pos = cs && cs.position;
      if (pos === 'sticky' || pos === 'fixed') {
        const r = n.getBoundingClientRect();
        if (r && r.top <= 1 && r.bottom > 0) ceiling = Math.round(r.bottom) + REACH_GAP;
        break;
      }
    }
  }
  const top = Math.min(...rects.map((r) => r.top));
  const bottom = Math.max(...rects.map((r) => r.bottom));
  if (mode !== 'strict') {
    // 同屏重渲：够得着就一个像素不滚。中心点在带内 ⇒ 这一屏的决策控制可点。
    const mids = rects.map((r) => Math.round(r.top + r.height / 2));
    if (mids.every((m) => m >= ceiling && m <= limit)) return 0;
  } else if (top >= ceiling && bottom <= limit) return 0;   // 已经全在可视区 ⇒ 一个像素不滚
  let dy;
  if (bottom > limit) dy = Math.round(bottom - limit + REACH_GAP);   // 主情况：下沿被裁 / 压在条下
  else dy = Math.round(top - ceiling);                                // 只有当上沿被 sticky hint 盖住时
  if (!dy) return 0;
  window.scrollTo(0, Math.max(0, (window.scrollY || 0) + dy));
  return dy;
}

// A purchase screen for this trial's reinvestment rule. No extra spending action:
// the board and the buttons both settle through buy(), only after consent.
function renderTrialMarket(you, opts, repair, addBtn) {
  const hint = $('hint');
  const fmt = n => n.toLocaleString();
  const cost = landValue();
  const funds = purchaseFunds(g, you);
  const short = cost - funds;
  const rent = landingRent(g, you.seat);
  const theirRent = rentIfSeated(g, g.players[1], you.seat);
  const target = opts.length === 1 ? `买 ${coord(opts[0])}` : '买地';
  hint.textContent = `${target} ${fmt(cost)} · 可用 ${fmt(funds)}（现金 ${fmt(you.cash)} + 收租存款 ${fmt(you.deposit)}）。`;
  if (rent) hint.textContent += ` 这一停先记着应付租 ${fmt(rent)}，结束回合才结算。`;
  if (theirRent) {
    hint.textContent += ` 对手若也停在这里，现应付你 ${fmt(theirRent)}；再买一块应付共 ${fmt(theirRent + ECON.rent)}。`;
  } else {
    hint.textContent += ` 对手若停在这里，新地应收 ${fmt(ECON.rent)}。`;
  }
  if (short > 0) {
    const loan = Math.round(cost * MORTGAGE_RATE);
    const count = Math.ceil(short / loan);
    const available = mortgageableOwned(g, you).length;
    hint.textContent += ` 还差 ${fmt(short)}。${available >= count ? `押 ${count} 块可凑到地价；抵押会停收租，赎回要付利息。` : '现有地产押满也不够，可以先留着这笔钱。'}`;
    const safeCount = Math.ceil((short + rent) / loan);
    if (available >= count && safeCount > count) {
      hint.textContent += ` 还要付这一停的租：${available >= safeCount ? `共押 ${safeCount} 块才够地价和租金。` : '即使押满，买完也付不起这一停的租。'}`;
    }
    mortgageBlock(you, addBtn, rent - funds);
    const gap = rent - funds;
    addBtn(gap > 0 ? `结束回合（差 ${fmt(gap)}，将破产）` : '结束回合 · 不买，留钱', 'primary', () => holdAtMarket());
    if (!repair && gap <= 0 && g.day < 60) addContinueRoll(addBtn, rent, holdAtMarket);
    return;
  }
  const fromDeposit = Math.max(0, cost - you.cash);
  if (fromDeposit) hint.textContent += ` 买地用现金 ${fmt(cost - fromDeposit)} + 收租存款 ${fmt(fromDeposit)}。`;
  const rest = funds - cost;
  hint.textContent += ` 买完剩 ${fmt(rest)}${opts.length > 1 ? '，这次只能买一块' : ''}；新地维持费 ${fmt(upkeepDue(g, you, 1) - upkeepDue(g, you))}/回合。`;
  if (rest < rent) hint.textContent += ` ⚠ 买完差 ${fmt(rent - rest)} 付这一停的租，会破产。`;
  else {
    if (rent) hint.textContent += ` 再付本停租金 ${fmt(rent)}，手头剩 ${fmt(rest - rent)}。`;
    if (rest - rent < ECON.rent) hint.textContent += ` 此时手头不到一块地的租金 ${fmt(ECON.rent)}。`;
  }
  /* #4395：按钮上要写「买完、付完这一停还剩多少」。2026-11-30 的 360 盲玩点名这是全场唯一
   * 拖慢他决定的地方：正文写着「买完剩 760 … 再付本停租金 282，手头剩 478」，
   * 而那一段在一个要内部滚动的段落里，底部的买地键只写「整地估收 19 次」。
   * 他自己在记录里把「手头剩 478」当成了硬线 —— 那个数必须站在按键上。
   * `手头` 只指一件事：现金 + 收租存款 − 地价 − 这一停应付租（`purchaseFunds()` / `landingRent()`
   * 同一个来源，不另算一套）。「不买」那一边写同一个口径的数，两个键才可比。 */
  const afterBuy = funds - cost - rent;
  const afterSkip = funds - rent;
  const head = afterBuy < 0 ? `手头 −${fmt(-afterBuy)}` : `手头剩 ${fmt(afterBuy)}`;
  for (const c of opts) {
    const estimated = stopForecast(g, c, { turns: 61 - g.day, reps: 8 });
    const income = estimated ? ` · 估收 ${Math.round(estimated.hits)} 次` : '';
    addBtn(`买 ${coord(c)} · ${fmt(cost)} · ${head}${trialRoadLot(c) ? ' · 邻新路' : ''}${income}`, 'buy', () => {
      if (buyAtStop(c.col, c.row)) finishPlayerTurn();
    });
  }
  const method = document.createElement('p');
  method.className = 'trial-market-method';
  const roadside = opts.filter(trialRoadLot);
  const newRoad = roadside.length ? trialRoadLot(roadside[0]) : null;
  method.textContent = (newRoad
    ? `邻新路：对手停 ${coord(newRoad)} 才触发这格租 ${fmt(ECON.rent)}/块。 ` : '')
    + `手头 = 现金 + 收租存款 − 地价 − 这一停应付租 ${fmt(rent)}（结租后真要拿出去的钱）。 `
    + '估收是模拟次数，不是到账；包含所有相邻停点，不只算新路。';
  hint.appendChild(method);
  addBtn(`不买 · 手头 ${fmt(afterSkip)}`, '', () => holdAtMarket());
  if (rest < rent) {
    // Being able to pay the seller must not hide the controls that cover today's rent.
    mortgageBlock(you, addBtn, rent - rest);
  } else {
    for (const c of mortgagedOwned(g, you)) {
      if (c.mortgagedOn === g.day && you.cash >= unmortgageCost(g, c)) addRedemption(you, c, addBtn);
    }
  }
}

// Geometry only, not a prediction of which way you will go or where your dice will stop you.
function endBeyondGap(gap, dir) {
  const beyond = neighbor(g, gap, dir);
  if (beyond?.kind !== 'road') return null;
  let end = beyond;
  for (let i = 0, n = straightRun(g, beyond, dir); i < n; i++) end = neighbor(g, end, dir);
  return end;
}

function renderRoadTrialNote(costs) {
  const trial = g.roadCollapse;
  if (!trial || swapPaused) return;
  const note = document.createElement('p');
  note.className = 'road-trial-note';
  const shifts = costs?.filter(c => c.collapse) || [];
  const repair = repairableGap(g);
  if (repair) {
    const you = g.players[0];
    const here = g.cells[you.seat];
    const dir = ['北', '南', '西', '东'].find(d => neighbor(g, here, d) === repair);
    const runEnd = endBeyondGap(repair, dir) || repair;
    const distance = Math.abs(runEnd.col - here.col) + Math.abs(runEnd.row - here.row);
    const endRent = landingRent(g, runEnd.row * BOARD.cols + runEnd.col);
    const canBuy = g.pendingBuy?.length && purchaseFunds(g, you) >= landValue();
    const beforeRoll = g.phase === 'idle';
    /* #4395：`留断` 必须是**动作的名字**，而且必须能在按钮上读到。
     * 2026-11-30 两个盲玩都读到「留断不花钱（结束回合）」，然后要自己猜「留断」是不是一个
     * 可以按的动作 —— 它其实只是「两档都不买、照常把这一回合走完」。
     * 现在那句话直接从**底栏真会出现的那几个键**生出来（`leave`），并把「哪一个都不按」写成动作。 */
    const leave = beforeRoll ? '留断 · 不花钱，掷骰'
      : canBuy ? '留断 · 不花钱，照常买地或跳过'
        : '留断 · 不花钱，结束回合';
    const fee = ECON.digCost;
    note.classList.add('road-response-note');
    const lead = document.createElement('strong');
    lead.textContent = `怎么用断口 ${coord(repair)}？`;
    const route = document.createElement('span');
    route.className = 'road-repair-what';
    /* 长度纪律（#4395 实测，360×640）：这一屏的报价**一共只能有 6 行**。
     * 多一行就会把棋盘上玩家脚下那格 (3,2)/(3,4) 推到固定底栏底下
     * （`.tmp/fitnote.mjs`：134px → 153px 时 cell2Bottom 481 → 500，底栏顶 488）。
     * 所以下面三句都压成短句，数字一个不少。 */
    route.textContent = `挖通 ${fee}：双方可走、不能买。朝${dir} ${distance} 格到 ${coord(runEnd)}，停那付租 ${trialMoney(endRent)}。`;
    const land = document.createElement('span');
    land.className = 'road-repair-what';
    const cost = developGapCost();
    /* 4,500 的账（2026-11-30 桌面盲玩是**付完才自己反推出来**的）：开发收 4,500 现金，
     * 而这块地在 `assetsOf()` 里只按 landValue()=4,000 计回 ⇒ 资产立刻少 500，那 500 是
     * 掏出去就回不来的施工费。往后按每回合 upkeepPerLand 付维持费，对手停在四邻才付 rent。
     * 「往后约几次」走与抵押键同一个 `stopsAhead()`：那一屏的病就是主键写「你收租 282」、
     * 同一屏的抵押副标题写「≈0 次租」—— 同一个数在两处各算一套。现在只许一个来源。 */
    const developStops = stopsAhead(repair);
    land.textContent = `开发 ${trialMoney(cost)}：归你，不能走。资产记 ${trialMoney(landValue())}，${trialMoney(cost - landValue())} 施工费；`
      + `四邻 ${ECON.rent}，往后≈${developStops} 次。`;
    const still = document.createElement('span');
    still.className = 'road-repair-still';
    still.textContent = `留断 = 两项都不做，付 0，按底栏那颗键。${beforeRoll ? '' : '本轮不补步。'}`;
    note.append(lead, route, land, still);
  } else if (trial.last) {
    const { from, to, player } = trial.last;
    const who = player === 'you' ? '你' : '对手';
    const gapKind = cellAt(g, to.col, to.row).kind;
    const broken = gapKind === 'void';
    const used = trial.roadUsedDay === g.day && g.active === 0;
    let nextRoute = '';
    const justRepaired = trialRepair?.day === g.day && g.active === 0;
    if (justRepaired && !used && trial.repaired) {
      const me = g.players[0];
      const here = g.cells[me.seat];
      const dir = ['北', '南', '西', '东'].find(d => {
        const n = neighbor(g, here, d);
        return n && n.col === trial.repaired.col && n.row === trial.repaired.row;
      });
      if (dir) {
        const end = endBeyondGap(trial.repaired, dir);
        nextRoute = `之后朝${dir}可穿过它`
          + (end ? `；若最终停在 (${end.col},${end.row})，结算时付租 ${landingRent(g, end.row * BOARD.cols + end.col)}。`
            : '，另一侧没有可直走的路面。');
      }
    }
    note.textContent = broken ? `断路 · ${who}与 ${coord(from)} 的「活」路块换位；它退到 ${coord(to)} 变成断口，不能走，也不能买。`
      : gapKind === 'ground' ? `已开发 ${coord(to)} · 付了 ${trialMoney(developGapCost())}；不能通行，对手停在四邻才结租。`
      : used ? `这回合你走上了新路 ${coord(to)}。`
      : `已挖通 ${coord(to)}${justRepaired ? ` · 付了 ${trialRepair.fee}` : ''}；现在是公共路，你和对手都能走，不能买。${nextRoute}`
        + (justRepaired && g.phase === 'idle'
          ? '你现在还没掷骰：下一步按「掷骰」，这一回合就可能走上去。'
          : justRepaired && g.phase === 'decide' ? '你这一回合已经走完，不能再补步；下一次轮到你再掷骰。' : '');
  } else if (shifts.length) {
    const hold = costs.filter(c => !c.collapse).map(({ d }) => `往${d}`);
    if (canStopAtFork(g)) hold.push('留步');
    note.textContent = shifts.map(({ d, collapse }) => `往${d}：${collapseEffect(collapse)}。`).join(' ')
      + (hold.length ? ` ${hold.join('或')}：你这一步不断来路；对手之后踩「活」仍可能断路。` : '');

  } else {
    note.textContent = `塌路试玩 · 和「活」路块换位时，它退到你身后，变成走不过去的断口。若身后还站着对手就不断。刷新从头开始。`;
  }
  const hint = $('hint');
  if (repair || shifts.length || !trial.last) hint.prepend(note);
  else hint.appendChild(note);
  renderTrialReceipt(hint, Boolean(repair));
}

function renderTrialReceipt(hint, compact = false) {
  if (g.active !== 0 && g.phase !== 'over') return;
  const reply = trialTurn;
  if (!reply || (g.day !== reply.day + 1 && !(g.phase === 'over' && g.day === reply.day))) return;
  const decision = marketDecision?.day === reply.day ? marketDecision : null;
  const built = trialRepair?.day === reply.day ? trialRepair : null;
  const crossed = g.roadCollapse.roadUsedDay === reply.day && trialRepair;
  const stop = trialStop?.day === reply.day ? trialStop : null;
  if (!decision && !reply.sum && !built && !crossed) return;
  const receipt = document.createElement('p');
  receipt.className = 'trial-market-receipt';
  const title = document.createElement('strong');
  title.textContent = `第 ${reply.day} 天实账`;
  const purchase = decision?.land
    ? `买下 ${decision.land}${decision.spentDeposit ? `，用了 ${trialMoney(decision.spentDeposit)} 已收租金` : ''}。`
    : decision ? `没有买地，结租前留下 ${trialMoney(decision.funds)}。` : '';
  const rival = reply.bought ? `，买下${decision?.offered?.includes(reply.bought) ? '你刚才没买的 ' : ' '}${reply.bought}`
    : decision ? '，没买地' : '';
  const collected = reply.sum ? `${reply.receipts.map(r => r.land).join('、')} 刚收到 ${trialMoney(reply.sum)} 租金，已进存款。`
    : '本轮收租 0。';
  const repairBill = built ? `挖通 ${built.gap} 实付 ${trialMoney(built.fee)}。` : '';
  const travelled = crossed && stop ? `走过新路 ${crossed.gap}，停在 ${stop.stop}。` : '';
  const paid = stop && (decision || built || crossed) ? `你本停实付租 ${trialMoney(stop.paidRent)}。` : '';
  receipt.append(title, ` ${repairBill}${travelled}${purchase}${paid}对手停在 ${reply.stop}${rival}。${collected}`);
  if (decision && reply.receipts.length > 1) {
    const byLand = reply.receipts.map(r => `${r.land} ${trialMoney(r.paidActual)}`).join('、');
    receipt.append(` 分账：${byLand}。`);
  }
  if (decision || built || crossed) receipt.append(` 轮末：现金 ${trialMoney(reply.cash)}，存款 ${trialMoney(reply.deposit)}。`);
  if (compact) {
    // At the repair choice prioritize the local board. Yesterday's full receipt is still here.
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = `查看第 ${reply.day} 天实账`;
    details.append(summary, receipt);
    hint.appendChild(details);
  } else if (g.phase === 'idle' || g.phase === 'over') hint.prepend(receipt);
  else if (g.phase === 'decide') hint.appendChild(receipt);
}

function render() {
  // 首次进入方向屏时先取原点：后面的 DOM 更新可能让浏览器改变 scrollY。
  const inDirection = PLAYABLE && g.phase === 'moving' && g.pendingDir;
  // 这一帧是不是**这张方向屏的第一次**画：`dirScrollOrigin` 只在进入时从 null 变成数，
  // 离开方向屏时又被复位成 null（见函数末尾）⇒ 用它可以分辨「进入」与「同屏重渲」，
  // 不必新增任何全局状态。规则 1（进入时让这一屏问的东西可见）只认第一次。
  const dirEntryFrame = inDirection && dirScrollOrigin === null;
  if (dirEntryFrame) dirScrollOrigin = Math.round(window.scrollY || 0);
  // 种子栏在合格与否两条分支上都挂：不合格时玩家也要能看到/换一个种子再试。
  renderSeedBar();
  if (!PLAYABLE) {
    renderUnfit();
    return;
  }
  const fork = forkScreen(g);
  // 岔口屏是**这一帧**的读数：`renderActions()` 用它决定画哪一套按钮，
  // 不把读数存进局面（局面里只有 `forkAsked` 这个闩，它要进存档）。
  g.forkScreenReading = fork || null;
  const directionCosts = fork ? null : readDirectionCosts();
  renderBoard(directionCosts);
  renderStats();
  renderLog();
  const directionSummary = renderActions(directionCosts);
  // #3296：窄屏买地屏的 hint 限高（`.css` 的 `#hint.buy-capped`，240px 取档见那边的实测表）。
  // 由这一帧的状态现算并显式 add/remove：写死一次 `add` 就会「第一张买地屏之后永久留着」，
  // 而 `classList.toggle(x, force)` 在本仓的 DOM 桩里**不接受第二个参数**（`dom-stub.mjs:22`
  // 只按「有没有」翻面）⇒ 用它会让重绘把类来回翻，测试与真浏览器读到两种状态。所以用 add/remove。
  const hintEl = $('hint');
  if (hintEl && hintEl.classList) {
    const wantCap = PLAYABLE && g.active === 0 && g.phase === 'decide'
      && Array.isArray(g.pendingBuy) && g.pendingBuy.length > 0;
    if (wantCap) hintEl.classList.add('buy-capped');
    else hintEl.classList.remove('buy-capped');
  }
  // #3256d：条高是这屏的事实，留白跟着它走。试玩提示加完后再量一次。 
  if (!g.roadCollapse) syncTailSpace();
  // #1871 的那次滚动排在**所有 hint 追加之后**（见函数末尾）：追加文字会把 hint 撑高、
  // 棋盘跟着下移，先滚后加等于白滚。
  // 读档提示排在正常文案**前面**；它不进日志也不进存档（见文件头）。
  // 何时清：**轮到你的时候才清**。之前是「画一次就清」，于是读回到对手回合时，
  // 对手 420ms 后的那次 render 就把这句话抹掉了 —— 玩家一辈子看不到「已读回存档」
  // （#661 的 file:// 探针：reload 后 day 6→7、hint 变成「掷骰…」，读档提示消失）。
  // 现在只在 g.active === 0 的渲染里消费它：非玩家回合的 render 不碰这句话。
  if (restoreNotice && g.active === 0) {
    $('hint').textContent = `${restoreNotice} ${$('hint').textContent}`;
    restoreNotice = '';
  }
  // #1071：刚才那一下真合成了 ⇒ 在**这一屏**最前面说出来，只说一次。
  // 与 restoreNotice 同一套纪律：不进日志、不进存档（否则每刷新都多一行），
  // 且只在玩家自己的回合消费（别被对手那 420ms 的 render 抹掉）。
  if (mergeJustNotice && g.active === 0) {
    const { by, n, m } = mergeJustNotice;
    const where = `(${m.at.col},${m.at.row})`;
    const stillThere = cellAt(g, m.at.col, m.at.row)?.content === m.out;
    const result = stillThere ? `留在 ${where}（盘上带框的那一格）` : `在 ${where} 合成，结果已不在原格`;
    $('hint').textContent = `${by} ${n} 次：最后合出「${m.out}」，${result}。 ${$('hint').textContent}`;
    mergeJustNotice = null;
  }
  if (mortgageNotice && g.active === 0) {
    $('hint').textContent = `${mortgageNotice} ${$('hint').textContent}`;
    mortgageNotice = '';
  }
  if (tapeNotice) {
    const hint = $('hint');
    hint.textContent = g.phase === 'over' ? `${hint.textContent} ${tapeNotice}` : `${tapeNotice} ${hint.textContent}`;
    tapeNotice = '';
  }
  // #1179：掷骰那一下的自动直行结果。排在合成提示**之后**：合成是这一段推进里发生的事，
  // 步数是这段推进本身 —— 两句只在同一屏出现时才有先后，那时先说「合成了什么」更贴近刚看到的盘面。
  if (rollJustNotice && g.active === 0) {
    /* 掷骰那一行仍跟着**这一屏的买地账**走：它算的就是那一屏（#1179 的原意）。
     * 没有买地账时不再塞进 hint —— 这张卡现在每屏都在，塞进 hint 等于同一句话印两遍。 */
    if (openingMath) openingMath = `${rollJustNotice}\n${openingMath}`;
    else $('hint').textContent = `${rollJustNotice} ${$('hint').textContent}`;
    rollJustNotice = '';
  }
  // #1391：刚挖开的那一格。排在最后 ⇒ 「刚才做了什么」紧贴着当前可做的事。
  if (digNotice && g.active === 0) {
    $('hint').textContent = `${digNotice} ${$('hint').textContent}`;
    digNotice = '';
  }
  if (previousStopReceipt && g.active === 0 && g.phase !== 'over') {
    $('hint').textContent = `${previousStopReceipt} ${$('hint').textContent}`;
  }
  if (g.phase === 'over' && lastFinish) $('hint').prepend(finishComparison(g.players[0]));
  if (directionCosts) appendDirectionCosts(directionCosts, directionSummary);

  renderRoadTrialNote(directionCosts);
  /* 「怎么算的？」这张卡排在所有 notice 之后：上面几段都会往 `openingMath`/hint 里写字，
   * 早写就会被后面那句盖掉。它不碰布局（`details` 收起时只占一行 summary，几何见 style.css）。 */
  syncAssetMath();
  if (g.roadCollapse) syncTailSpace();
  // #1871：方向屏上把候选格滚进视口。只在「装不下」时动手 ⇒ 宽屏与所有非方向屏 0 像素。
  // 放在这里而不是 renderActions() 之后：上面几段 notice 会让 hint 长高，棋盘随之下移。
  // 方向选择是临时视图：打开时可以滚动，退出时回到进入前的页面位置。
  // 即使玩家在方向屏里手动滚过，退出时仍恢复原点（受新布局的可滚范围限制）。
  // #2826/#2844 规则 2：同一张方向屏的**后续重渲**不再动页面 —— 玩家滚到哪就留在哪。
  // 进入那一帧仍用 'strict'（规则 1）；中心出带时 'reachable' 也照原公式滚（规则 4）。
  if (inDirection) {
    ensureCandidatesVisible(dirEntryFrame ? 'strict' : 'reachable');
  } else if (dirScrollOrigin !== null) {
    const back = dirScrollOrigin;
    dirScrollOrigin = null;
    if (typeof window.scrollTo === 'function' && Math.round(window.scrollY || 0) !== back) {
      window.scrollTo(0, back);
    }
  }
  // 写盘点：render 是所有状态变化的必经之路，而 checkpoint() 自己只肯在检查点边界写、
  // 且内容没变就不写 ⇒ 这里调用等于「每次停在检查点就落一次盘」，不是每步都写。
  checkpoint(g);
}
/* ── 对手自动走 ────────────────────────────────────────────────────────── */

/* ── 种子栏（G13③）─────────────────────────────────────────────────────────
 * 「随机来源开局可见，种子可看、可手输」。改前本原型：种子只进盘面几何，
 * 界面上一个字都没有（默认入口 1139B 全文无 seed），骰子走 Math.random。
 * 现在：种子卡首屏写出当前种子与盘名，并能手输换局；校验与 URL 拼装在 seedbar.js。
 * 备选入口没有这张卡 ⇒ mountSeedBar 什么也不做，不抛。 */
let seedBar = null;
function roadTrialURL(exit) {
  const u = new URL(location.href);
  if (exit) {
    const back = u.searchParams.get('returnSeed');
    if (back !== null) u.searchParams.set('seed', back);
    else u.searchParams.delete('seed');
    u.searchParams.delete('trial');
    u.searchParams.delete('returnSeed');
  } else {
    const seed = u.searchParams.get('seed');
    if (seed !== null) u.searchParams.set('returnSeed', seed);
    else u.searchParams.delete('returnSeed');
    u.searchParams.set('trial', 'road-collapse');
    if (!launch) u.searchParams.set('map', DEFAULT_MAP);
    u.searchParams.set('seed', '5');
  }
  return u.href;
}
function renderSeedBar() {
  if (!seedBar) {
    const trialLink = $('road-trial-link');
    if (trialLink && ROAD_COLLAPSE_TRIAL) {
      trialLink.textContent = '退出试玩 · 返回玩法选择';
      trialLink.href = roadTrialURL(true);
      trialLink.addEventListener('click', exitRoadTrial);
      trialLink.hidden = false;
      $('seed-card').classList.add('road-trial-seed');
    }
    seedBar = mountSeedBar({
      get: $,
      go: (url) => { location.href = url; },
      seed: BOARD.seed,
      mapId: BOARD.mapId,
    });
  }
}

function exitRoadTrial(event) {
  event?.preventDefault();
  if (window.confirm('退出后，这次试玩进度不会保留。普通局存档不受影响。要返回玩法选择吗？')) {
    location.href = roadTrialURL(true);
  }
}

/** 重开一局：清掉三份存档再重新加载。不清就会一刷新又读回旧局（明明刚点了重开）。 */
function restart() {
  if (g.roadCollapse && !window.confirm('这次试玩将从第 1 天重开。继续吗？')) return;
  clearSave();
  location.reload();
}

function maybeBot() {
  if (g.active === 0 || g.phase === 'over') return;
  // §5.5：已破产的座位不产生回合（endTurn 已跳过它，这里是双保险）。
  if (g.players[g.active].bankrupt) { endTurn(g); render(); maybeBot(); return; }
  clearTimeout(botTimer);
  botTimer = setTimeout(botTurn, 420);
}

function botTurn() {
  if (g.active === 0 || g.phase === 'over') return;
  if (g.phase === 'idle') {
    // #1099：对手回合的合成原来完全静默（玩家下一屏与没合成时逐字相同）。
    const before = g.mergeCount || 0;
    rollDice(g);
    advance(g);
    captureMerges(before, 'bot');
    render();
    botTurn();
    return;
  }
  const plan = botPlan(g);
  if (plan.type === 'dir') {
    const before = g.mergeCount || 0;
    chooseDir(g, plan.dir);
    advance(g);
    captureMerges(before, 'bot');
    render();
    botTurn();
    return;
  }
  if (g.phase === 'decide') {
    const replyDay = g.day;
    const replySeat = coord(g.cells[g.players[1].seat]);
    let replyPurchase = null;
    if (plan.type === 'buy') {
      if (buy(g, plan.cell.col, plan.cell.row)) replyPurchase = coord(plan.cell);
    } else {
      if (plan.type === 'reserve-rent') pushLog(g, `对手留出这次的 ${plan.rent} 租金，先不买地`);
      declineBuy(g);
    }
    const beforeRent = g.log.length;
    endTurn(g);
    if (g.roadCollapse) {
      const me = g.players[0];
      const receipts = g.log.slice(beforeRent)
        .map((line, i) => explainLine(g, line, g.logIds[beforeRent + i]))
        .filter(entry => entry?.kind === 'rent' && entry.owner === me.name);
      trialTurn = { day: replyDay, stop: replySeat, bought: replyPurchase,
        receipts, sum: receipts.reduce((n, r) => n + r.paidActual, 0), cash: me.cash, deposit: me.deposit };
    }
    const queued = rollAfterBot;
    rollAfterBot = false;
    if (queued && g.active === 0 && g.phase === 'idle' && !repairableGap(g)) {
      // Preserve the regular checkpoint without consuming notices in an unpainted idle frame.
      checkpoint(g);
      rollPlayer();
    } else render();
    return;
  }
}

if (launch) {
  $('launch-trial').href = roadTrialURL(false);
  $('launch-normal').addEventListener('click', enterOrdinary);
  openLaunch({ initial: true });
} else {
  loadOrdinary();
  render();
}
/* #4465：这里原来挂着 `#opening-land-details` 的 `toggle` 监听（展开的算式若落在固定动作条下，
 * 就滚到刚好读得到）。那张卡已经换成侧栏一句常驻的普通文字，没有「展开」这件事了，
 * 监听一并删掉 —— 留一个永远不触发的监听，下一个读代码的人会以为那东西还活着。 */

// Space can only reach this normally non-focusable element after keyboard activation.
$('hint').addEventListener('keydown', (event) => {
  if (event.key === ' ') event.preventDefault();
});

/* #3296/T17：键盘焦点落在盘面格上时，浏览器自己那次「把焦点滚进视野」不知道屏顶压着一层
 * 钉住的 `#pane-head` —— 390×844 实测它把格停在 scrollY=407，而头高 306.4 ⇒ 格矩形 y 16.4–60
 * 完全在头后面（25 点采样 0 个以自己为最上层），焦点环画了却看不见。
 * 修法照 `ensureCandidatesVisible()` 的老写法：**现量头顶那块的底边**，不用常量 ——
 * `scroll-margin-top` 是定值，而头高随 `#hint` 长短变（买地屏 306.4、方向屏更长），
 * 常量在提示更长的屏上会不够（T17 里已写明）。这里只在焦点真的被盖住时滚，
 * 已经看得见就一个像素不动（与 ensureCandidatesVisible 的「够得着就不滚」同一条纪律）。
 */
const FOCUS_GAP = 12;
function revealFocusedCell() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 0;
  const el = document.activeElement;
  if (!el || !el.classList || !el.classList.contains('cell')) return 0;
  if (typeof el.getBoundingClientRect !== 'function' || typeof window.scrollTo !== 'function') return 0;
  if (typeof window.innerHeight !== 'number' || !window.innerHeight) return 0;
  /* 头顶那层怎么找：**不能只沿祖先走**。实测（`.scratch/m1final/focusorder.mjs`）：真 Tab 到格上时
   * `#pane-head` 不是格的祖先（它在 `#board-pane` 外面），"往上找最近的 sticky" 一条都找不到 ⇒
   * ceiling 永远是 0 ⇒ 函数算出「看得见」而实际整个被盖住。第一版就是这个错，量完才发现。
   * `ensureCandidatesVisible()` 能用祖先查法是因为它从 `#hint` 出发，而 `#hint` 正在头的里面。
   * 所以这里的判据是「**谁真的盖在那儿**」：用 `elementFromPoint` 探格上沿那一行，
   * 命中不是格本身且它的底边落在格上沿之上 ⇒ 那就是盖住它的东西，取它的底边当 ceiling。
   * 宽屏头上是 static、格在头下面 ⇒ 探测点命中的是格自己 ⇒ ceiling 0、一个像素不滚。 */
  const r = el.getBoundingClientRect();
  let ceiling = 0;
  if (typeof document.elementFromPoint === 'function' && r.width > 0) {
    for (const fx of (r.width > 24 ? [0.5, 0.2, 0.8] : [0.5])) {
      const hit = document.elementFromPoint(Math.round(r.left + r.width * fx), Math.max(1, Math.round(r.top + 1)));
      if (!hit || hit === el || el.contains(hit)) continue;
      if (typeof hit.getBoundingClientRect !== 'function') continue;
      const hr = hit.getBoundingClientRect();
      if (hr.bottom > r.top) ceiling = Math.max(ceiling, Math.round(hr.bottom) + FOCUS_GAP);
    }
  }
  // 下沿被动作条压住时也要往回滚（与候选格同一条规则），只有上沿被盖住才算本函数的活。
  let limit = window.innerHeight;
  const bar = $('actions');
  if (bar && typeof bar.getBoundingClientRect === 'function' && typeof getComputedStyle === 'function') {
    const bcs = getComputedStyle(bar);
    if (bcs && bcs.position === 'fixed') {
      const br = bar.getBoundingClientRect();
      if (br && br.top > 0) limit = Math.min(limit, Math.round(br.top));
    }
  }
  if (r.top >= ceiling && r.bottom <= limit) return 0;   // 已经看得见 ⇒ 不滚
  const dy = r.bottom > limit
    ? Math.round(r.bottom - limit + FOCUS_GAP)
    : Math.round(r.top - ceiling);
  if (!dy) return 0;
  window.scrollTo(0, Math.max(0, (window.scrollY || 0) + dy));
  return dy;
}
if (typeof document !== 'undefined' && document.addEventListener) {
  // `focusin` 冒泡（`focus` 不冒泡），所以挂一次就覆盖所有盘面格。
  document.addEventListener('focusin', () => { revealFocusedCell(); });
}

// #3256d：改窗宽会跨过 860/699/399 三档断点，条可能从 fixed 变 static（或反过来）⇒ 重算一次。
// 只在有变化时才写（syncTailSpace 自己判「已够就不写」），所以静止时是 0 像素。
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('resize', () => {
    if (choosing) return;
    syncTailSpace();
    /* #4501 A：结算那一句里的方位词是**量出来的**（两列在右、塔列在下）。窗口跨过 860px
     * 后面发生改变，不重画就会留着一句指错方向的话。只在结算屏重画：`render()` 会消费
     * 那几个一次性提示，平时重画等于把它们抹掉。 */
    if (PLAYABLE && g.phase === 'over' && typeof render === 'function') render();
  });
}
// 读档可能正好落在「轮到对手」的检查点上（save.js 的 isCheckpoint 只看 phase，不看 active）。
// 不把对手推起来的话，页面就永远停在「对手在想…」、一个按钮都没有 ——
// #661 用真 file:// 与 DOM 桩两条路都复现了（`.scratch/661/hang-probe.mjs`）。
// 这段必须排在 render() 之后：对手的第一步是 rollDice，要先让界面显示出来。
if (PLAYABLE && !choosing) maybeBot();
// 供验收脚本读状态（不影响游戏）。
// #1048：把**读档结果**也如实报出来（只读，不参与玩法）。
// 为什么需要：验收要能区分「这局是读回来的」与「这局是新开的」，而 g 里没有这个事实 ——
// 只看 day 会把「一个全新的第 1 天局」当成「读档失败」。
window.__monopoly12 = { g, render, playable: PLAYABLE, mapId: BOARD.mapId, fit: FIT || null, restored: restoreInfo,
  // #1240：暴露给测试用 —— 「一站最多几块地」必须是**盘算的**，不是常量。
  // 15 张现成盘的上限都是 3，所以对真盘写死 3 不会被任何断言抓到；只有拿自造小盘调用它才分得出。
  maxStopLands,
  // #3256d：尾部留白的唯一实现。测试要能量它「写了多少 / 为什么没写」，而不是看截图猜。
  syncTailSpace,
  // #3259：分档基线是**缓存**（每档只量一次）。缓存跨测试存活、而桩没有布局 ⇒ 上一个用例量的
  // 「分档 196」会漏给下一个用例（那就是一个假读数）。测试要能清掉它，才能拿真值跑每档分支。
  resetTailSpaceCache: () => bandBases.clear(),
  // #1871：短视口下候选可达性的唯一实现。测试要能直接量它滚了多少（探针 `dirprobe.py`
  // 在真 Edge 上量同一件事），否则「短视口不裁」只能靠截图目测。
  ensureCandidatesVisible,
  // T17：键盘焦点可见性的唯一实现。探针 `focus-visibility.mjs` 靠它复量
  // 「格上沿是否被 sticky 头盖住」，否则只能靠截图目测。
  revealFocusedCell,
  syncFocusMargin,
  // 2026-11-30：读档提示的唯一实现必须在测试里能被直接喂一次 —— 否则「它在 decide 屏上
  // 让你点一个没渲染的按钮」只能靠真浏览器读回存档才量得到，而那条路现在起不来。
  restoreSentence,
  restoreNoticeForTest: (s) => { restoreNotice = String(s ?? ''); },
  // #1415：把模式开关交出去。守护测试要能区分「本进程没开挖（默认盘，不该有这一段）」
  // 与「开挖了但屏上没说」—— 否则那条断言在默认盘上会静默通过，看起来像绿的。
  RULES,
  /* #4395：屏幕上的数必须能与**引擎自己的函数**对账，而不是与探针里重抄的一堆常量对账。
   * 验收探针 `game/story/ledger-4395-probe.mjs` 在真浏览器里读按钮上的字，
   * 再拿这几个函数现算同一个局面的数，逐位比。只读，不参与玩法。 */
  assetsOf: (game = g, p = game.players[0]) => assetsOf(game, p),
  landingRent: (game = g, seat = game.players[0].seat) => landingRent(game, seat),
  purchaseFunds: (game = g, p = game.players[0]) => purchaseFunds(game, p),
  // 屏上每一句「往后≈N 次租」都必须能被引擎现算的数复对（同一个窗口：剩余天数含今天）。
  stopsAhead: (cell) => stopsAhead(cell),
  forecastWindow: () => Math.max(0, LAND_FIT_SOURCE.days - g.day + 1),
  landValue, developGapCost };