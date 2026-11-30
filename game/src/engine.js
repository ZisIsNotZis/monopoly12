// 最小回合引擎。只实现一件事：掷骰 → 走格 → 选方向 → 落在无主地块旁做买/不买
// → 结算 → 换下一位。完整 60 天的规则（卡、占卜、状态、合成、拍卖）都不在这里。
import { BOARD, ECON, RULES } from './tuning.js';
import { makeRng, nextDie } from './rng.js';

const DIRS = {
  东: { dc: 1, dr: 0 },
  南: { dc: 0, dr: 1 },
  西: { dc: -1, dr: 0 },
  北: { dc: 0, dr: -1 },
};
const LEFT = { 东: '北', 北: '西', 西: '南', 南: '东' };
const RIGHT = { 东: '南', 南: '西', 西: '北', 北: '东' };
const BACK = { 东: '西', 西: '东', 南: '北', 北: '南' };

/* 一局的最后一天。**这是唯一的出处**：结算判定、顶栏、结算原因句、日志天头都从这里派生。
 * 上次出错的形态（#4501 B）：`endTurn()` 先绕回第一位 ⇒ `g.day += 1` 并印「—— 第 61 天 ——」，
 * **之后**才判 `g.day > 60` 进 over。于是日志尾行印出一个永远不会发生的第 61 天，
 * 而顶栏把它夹成 60、结算句减一回 60 —— 同一个计数器在屏上三种写法。
 * 读数进第三个人手里就成了「我读不出第 61 天有没有发生什么」（盲读者原话）。 */
export const LAST_DAY = 60;

/** 屏上该显示的第几天。**所有显示都走这里**，不要各自 `g.day` / `g.day - 1` / `Math.min(...)`。
 * 为什么必须派生：`g.day` 是「计数器」，不是「玩家所处的天数」——
 *   · 天数上顶收束时它是 `LAST_DAY + 1`（那一天没发生，只是绕圈的副作用）；
 *   · 破产收束时它停在**没走完**的那一天，减一就会报一个早了一天的数。
 * 两者都要按 over 的原因分开算，所以这里看 `winner()` 的行号而不是看 phase。 */
export function displayDay(g) {
  /* 唯一需要修的是「计数器走过了上限」：那次绕圈没有对应的那一天，夹回 `LAST_DAY`。
   * 其余情况 `g.day` **就是**玩家所在的那一天 —— 破产也一样：破产发生在第 55 天，
   * 那一天的日志天头已经印过「—— 第 55 天 ——」，所以屏上就该是第 55 天。
   * 我第一版对破产也减了一，实测立刻对不上：真浏览器 360×640 与 1280×900 两档，
   * 破产收在计数器 55、日志尾行「—— 第 55 天 ——」，而顶栏减一后写的是第 54 天
   * —— 那正是这一片要灭的「同一个计数器三种写法」，不能用一个新错去换。 */
  return Math.min(g.day, LAST_DAY);
}

// #1391：开局撒了几块虚空（只读诊断量，不改任何判据）。默认盘恒为 0。
let voidCountAtStart = 0;
export const voidsAtStart = () => voidCountAtStart;

/* T19：给每一行日志一个唯一 id。为什么需要：日志行是**事件**，而事件的身份是顺序，
 * 不是文本 —— 两次一模一样的付款在文本上无法区分（主人用「同一人两次停在 (1,2)、
 * 两次都付 282 给 (1,3)」复现过）。这里用一个计数器 + 平行表，保持 `g.log` 仍是字符串数组
 * （渲染、存档、日志行比较都依赖这个形状），只在需要“这一行”的地方多要一个 id。 */
export function pushLog(g, line) {
  if (!Array.isArray(g.logIds)) g.logIds = [];
  /* 旧存档没有 logIds（或只有一个更短的数组）：先把两条数组**补齐到等长**，再追加。
   * 为什么必须补：`rentTrace` 的键取自 `logIds[log.length - 1]`，两数组不等长时那个下标是
   * `undefined`，新交易的事实就存进了字符串键 "undefined"，之后按 id 永远查不到 ——
   * 主人复现的「旧档继续玩、下一笔租金详情打不开」正是这个。
   * 旧行补 `null`（不是 0）：它们是「没有身份」的记录，不是第 0 号事件。 */
  while (g.logIds.length < g.log.length) g.logIds.push(null);
  /* 序号必须**高于已有的最大 id**：旧档补上来的 `null` 行不算数，但旧档里可能已经有 id 1..N，
   * 而 `logSeq` 丢过（旧版没这个字段）⇒ 从 0 起算会把新行重新编号成已有的 1、2、3，
   * 于是「按 id 查」查到的是**旧那一笔**的事实（或查不到）。这是主人复现的第二个形态。 */
  const maxExisting = g.logIds.reduce((m, x) => (typeof x === 'number' && x > m ? x : m), 0);
  g.logSeq = Math.max(g.logSeq || 0, maxExisting) + 1;
  g.log.push(line);
  g.logIds.push(g.logSeq);
  return g.logSeq;
}

export function makeGame({ roadCollapse = false } = {}) {
  const cells = [];
  for (let r = 0; r < BOARD.rows; r++) {
    for (let c = 0; c < BOARD.cols; c++) {
      const ch = BOARD.layout[r][c];
      cells.push({
        col: c,
        row: r,
        kind: ch === '#' ? 'ground' : 'road',
        owner: null,
        built: false,
        // #1014：路面上的可搬内容（「块」）。null = 空。
        // 默认关（RULES.pushable=false）时这里永远是 null，本字段不参与任何已有判据。
        content: null,
      });
    }
  }
  const seatOf = (col, row) => row * BOARD.cols + col;
  // #1014：盘面上的可搬内容。**默认关**（pushable 与 contentSeed 都为 false）⇒ 一格都不放，
  // 下面的 step() 推挤段整段短路，行为与改动前逐字节相同。
  // 开时按格下标顺序、每隔 RULES.pushStride 个路面格放一块「货」；座位格跳过。
  // contentSeed 单独存在是为了让两臂盘面**逐格相同**、只差「推不推」这一个动词。
  if (RULES.contentSeed || RULES.pushable || RULES.merge) {
    const isSeat = (ix) => ix === seatOf(BOARD.start.col, BOARD.start.row) || ix === seatOf(BOARD.startBot.col, BOARD.startBot.row);
    let k = 0;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i].kind !== 'road' || isSeat(i)) continue;
      if (k % RULES.pushStride !== 0) { k++; continue; }
      // #1041：合成打开时两种材料交替放（货/木），否则配方对永远凑不出来。
      // 只影响**已打开的**模式；默认盘（三个开关全关）一格都不放，与改前逐字节相同。
      cells[i].content = RULES.merge ? (k / RULES.pushStride % 2 === 0 ? '货' : '木') : '货';
      k++;
    }
  }
  // #1391：挖的试验盘。**默认关**（RULES.dig=false）⇒ 这一段不跑，`kind` 仍是 board.js 那两种，
  // 默认盘的 cells 逐字节不变（40 种子逐回合比对见 .scratch/1391/probe/default40pair.mjs）。
  //
  // 虚空放在**路面**上，而不是地面上 —— 这是实测逼出来的：
  // `.scratch/1391/probe/voidpassage.mjs` 对「地面变虚空、再挖成路」做了 40 种子的几何反事实，
  // 从玩家可达集合**只多出那一格**（delta 恒 1，anyPassage 0/40）⇒ 挖地面永远只是多一格死胡同，
  // 对后续走法没有可测后果（正是判据 §1.3 要否掉的那种交付）。
  // 放在路面上则相反：挖开它**重新接上一段被堵住的路** —— 后果是走法真的变了。
  //
  // 安全条件（写死、不随机）：只挑**非割点**路面格 —— 把它变虚空之后，两个座位仍能走到所有其余路格
  // （`.scratch/1391/probe/cutvertex.mjs`：40/40 种子都有 7 个这样的格，其中 2 个贴着玩家起点）。
  // 再按优先级取：① 贴着玩家起点 ② 离起点更近 ③ 格子下标更小。
  // 为什么不随机：格子种类必须是种子的确定函数，否则「同种子可复现」这条已签收的性质就破了。
  if (RULES.dig) {
    const isSeat = (ix) => ix === seatOf(BOARD.start.col, BOARD.start.row) || ix === seatOf(BOARD.startBot.col, BOARD.startBot.row);
    const start = { col: BOARD.start.col, row: BOARD.start.row };
    const bot = { col: BOARD.startBot.col, row: BOARD.startBot.row };
    const roadAt = (c, r) => (r < 0 || c < 0 || r >= BOARD.rows || c >= BOARD.cols ? null : cells[r * BOARD.cols + c]);
    const flood = (from, skip) => {
      const seen = new Set([from.row * BOARD.cols + from.col]);
      const q = [from];
      while (q.length) {
        const cur = q.shift();
        for (const { dc, dr } of Object.values(DIRS)) {
          const n = roadAt(cur.col + dc, cur.row + dr);
          if (!n || n.kind !== 'road' || n === skip) continue;
          const ix2 = n.row * BOARD.cols + n.col;
          if (seen.has(ix2)) continue;
          seen.add(ix2);
          q.push(n);
        }
      }
      return seen;
    };
    const baseReach = flood(start, null).size;
    const cand = [];
    for (let i = 0; i < cells.length; i++) {
      if (cells[i].kind !== 'road' || isSeat(i)) continue;
      const cell = cells[i];
      const rStart = flood(start, cell).size;
      const rBot = flood(bot, cell).size;
      // 非割点：挖掉它之后玩家侧正好少一格（就是它自己），对手侧仍走得通。
      if (rStart !== baseReach - 1 || rBot < 1) continue;
      const d = Math.abs(cell.col - start.col) + Math.abs(cell.row - start.row);
      cand.push({ i, d, adjStart: d === 1 });
    }
    cand.sort((a, b) => (b.adjStart - a.adjStart) || (a.d - b.d) || (a.i - b.i));
    const chosen = cand.slice(0, Math.max(0, RULES.voidCount | 0)).map((x) => x.i);
    for (const i of chosen) cells[i].kind = 'void';
    voidCountAtStart = chosen.length;
  }

  const players = [
    { id: 'you', name: '你', cash: ECON.startCash, deposit: 0, seat: seatOf(BOARD.start.col, BOARD.start.row), facing: BOARD.start.facing, wallHits: 0, bankrupt: false },
    { id: 'bot', name: '对手', cash: ECON.startCash, deposit: 0, seat: seatOf(BOARD.startBot.col, BOARD.startBot.row), facing: BOARD.startBot.facing, wallHits: 0, bankrupt: false },
  ];
  // J17 试玩固定在旧原 seed 5；不与撒货、推挤、合成、挖的试验盘叠加。
  const collapseAt = cells[2 * BOARD.cols + 3];
  const collapseTrial = roadCollapse && BOARD.mapId === 'old-flat' && BOARD.seed === 5
    && !RULES.contentSeed && !RULES.pushable && !RULES.merge && !RULES.dig && passable(collapseAt);
  return {
    ...(collapseTrial ? { roadCollapse: { at: { col: 3, row: 2 }, last: null } } : {}),
    cells,
    players,
    turn: 0,
    day: 1,
    phase: 'idle', // idle | moving | decide | over
    momentum: 0,
    // 撞墙岔口这一次掷骰要不要停下来问人：**只能由 `forkask.js` 的 `armForkAsk()` 置上**
    // （界面在 `rollDice()` 之后调一次）。`makeGame()` 不置它 ⇒ 不调上膛的路径与发布版
    // c91dc6c 逐字节相同（`game/story/forkask-never-eq.mjs` 逐回合快照比）。
    // `forkAsked` 是**本回合**的一次闩：同一回合最多问一次；两者都不进存档（岔口屏不是检查点）。
    forkAsk: false,
    forkAsked: false,
    forkAsks: 0,
    active: 0, // players 下标
    log: [],
    pendingDir: null,
    pendingBuy: null,
    lastRoll: null,
    // 唯一随机流（docs/IMPLEMENTATION.md §3.2）。它是**状态**，不是闭包：
    // g.rng.state 进存档，从检查点继续才与从零重跑逐字节相同（§3.1）。
    rng: makeRng(BOARD.seed),
  };
}

export const cellAt = (g, col, row) => {
  if (col < 0 || row < 0 || col >= BOARD.cols || row >= BOARD.rows) return null;
  return g.cells[row * BOARD.cols + col];
};
export const neighbor = (g, cell, dir) => cellAt(g, cell.col + DIRS[dir].dc, cell.row + DIRS[dir].dr);
export const passable = (cell) => !!cell && cell.kind === 'road';

/* ── 决策读数（只读，不改任何状态）────────────────────────────────────
 * 两个决策点原本只告诉人「有几个候选」，不给判断依据：往哪拐、买不买都只能瞎猜。
 * 这两个函数给出人能拿来比较的量；放在引擎里（而不是渲染层）是为了能被单测钉住。
 */

/** 从 cell 沿 dir 一路直行能走几格（前方不是路就停）；起点不在路上返回 0。 */
export function straightRun(g, cell, dir) {
  if (!passable(cell)) return 0;
  const { dc, dr } = DIRS[dir];
  let n = 0;
  let c = cell.col;
  let r = cell.row;
  for (;;) {
    const nx = cellAt(g, c + dc, r + dr);
    if (!passable(nx)) return n;
    c += dc;
    r += dr;
    n++;
  }
}

/** 一格四邻里可通行（路面）的个数，0–4。收租的付款者是「停在四邻的人」
 *  （engine.md §3.2），所以这个数就是这块地将来的收租接触面。 */
export function roadNeighbors(g, cell) {
  if (!cell) return 0;
  return Object.keys(DIRS).filter((d) => passable(neighbor(g, cell, d))).length;
}

/* ── #1273：这块地**在这个盘上**大概会被对手踩到几次 ────────────────────────
 * 为什么不能读 `landfit.js`：那张表按 `col,row` 索引，但**盘面几何随种子变化**
 * （`board.js` 用 seed 打散辐条）。表是在 `?seed=1` 的盘上量的（`.scratch/439/build-landfit.mjs`
 * 不读 `location`），于是除 seed 1 外，同一个 `col,row` 是**另一块地**。
 * 机械证据（`.scratch/1273/probe/nnroad-scope.mjs`，用表自带的 `nnRoad` 字段逐格比）：
 *   seed 1 四邻路数全对（0 处不同）；seed 2/5/9/13/25/40 各错 2/6/6/6/4/6 处。
 * 真买下验证（`.scratch/1273/probe/buycell.mjs`）：seed 5 第 3 天买 (5,4)，屏上写「剩 58 天约 0 次
 * ⚠ 收不回」，实际 58 个对手回合里收了 10 次租（机制计数 10 = 存款增量 10，恒等式 0 处不符）。
 *
 * 所以改为**在本盘、本局面现值算**：从对手当前站位出发，用引擎自己的
 * `rollDice()` + `advance()` + `botPlan()` 走完剩下的回合，数它每次停在这块地四邻的次数。
 * 这是"跑同一套规则"，不是复述规则 —— 与 `previewDir()` / `forecastMergeTurn()` 同一形状。
 *
 * 三条纪律：
 *  ① **不读本局的骰子流**（`g.rng` 一个字都不碰）：每次 rep 都用本地新流。
 *     否则就是拿未来当预测，那是作弊不是提示。
 *  ② 只读 `g`（在副本上走），不改任何状态；模块级的 `stepTally`/`lastStop`/`lastStopWhy`/
 *     `mergeRecord` 全部保存-恢复，界面上那几句依赖的东西不受影响。
 *  ③ 盘上买地不改变对手走法（`botPlan` 只看 `pendingDir`/`pendingBuy`），所以这一趟就是
 *     「我这个决定之后会发生什么」的无偏估计，不含"我买了以后走法会变"的假设。
 *
 * 代价（`.scratch/1273/probe/timing.mjs`）：2 µs/回合；60 rep × 60 回合 ≈ 7 ms 一次。
 * 只在一屏（买地屏）算一次，不在每帧算。
 */
export function stopForecast(g, cell, opts = {}) {
  if (!cell) return null;
  const reps = opts.reps || 40;
  const turns = Math.max(0, opts.turns | 0);
  if (turns <= 0) return { hits: 0, turns: 0, reps: 0 };
  const botIndex = g.players.findIndex((p) => p.id !== 'you');
  if (botIndex < 0) return null;

  // 模块级状态：借出去算，算完必须原样还回去（判据 §1.3：漏一条路径结论就作废）。
  const prevTally = stepTally;
  const prevStop = lastStop;
  const prevWhy = lastStopWhy;
  const prevRecord = mergeRecord;
  stepTally = null; lastStop = null; lastStopWhy = null; mergeRecord = null;

  let total = 0;
  try {
    for (let r = 0; r < reps; r++) {
      const sim = structuredClone(g);
      // 本地骰子流：与种子有关的确定性伪随机，但**不是本局那条流**。
      sim.rng = makeRng((r * 2654435761 + g.day * 40503 + 12345) >>> 0);
      const bot = sim.players[botIndex];
      for (let t = 0; t < turns; t++) {
        if (bot.bankrupt) break;
        sim.active = botIndex;
        sim.phase = 'idle';
        sim.momentum = 0;
        sim.pendingDir = null;
        sim.pendingBuy = null;
        let guard = 0;
        while (sim.phase !== 'decide' && guard++ < 200) {
          if (sim.phase === 'idle') { rollDice(sim); advance(sim); }
          else if (sim.phase === 'moving' && sim.pendingDir) {
            const plan = botPlan(sim);
            if (plan.type !== 'dir') break;
            chooseDir(sim, plan.dir);
            advance(sim);
          } else break;
        }
        const here = sim.cells[bot.seat];
        if (here && Math.abs(here.col - cell.col) + Math.abs(here.row - cell.row) === 1) total += 1;
      }
    }
  } finally {
    stepTally = prevTally; lastStop = prevStop; lastStopWhy = prevWhy; mergeRecord = prevRecord;
  }
  return { hits: total / reps, turns, reps };
}

/* ── 落点预览（只读，不改任何状态）──────────────────────────────────────
 * 上两版给的是「往这边还能直行几格」，实测在矩形路网上左右镜像相等（300 局 100% 相同），
 * 因此对人没有任何区分力。真正可算的是**落点**：选了这一边之后，这一回合会停在哪一格。
 * 300 局实测两个候选的落点 100% 不同、付租额只有 2.3% 不同 —— 所以预览必须报落点，
 * 付租有差时报差、无差时明说无差，不许用「差不多」糊过去。
 */

/** 本地推演：走一格（纯计算，不碰 g）。越界返回 -1。 */
const cellIndex = (g, col, row) =>
  col < 0 || row < 0 || col >= BOARD.cols || row >= BOARD.rows ? -1 : row * BOARD.cols + col;

/** 步数统计。只有 `previewDir()` 在跑的时候非 null；跑完立即恢复。
 *  用它而不是自己数一堆位，是为了让「走几步」也来自真代码。 */
let stepTally = null;

/** #1179：上一次 `advance()` 是因为什么停下的 —— `'exhausted'` 动量走完、
 *  `'wall'` 撞墙第 2 次清零（`runStraight`）、`'nopath'` 无路可走。
 *  为什么要这个量：掷骰后的自动直行玩家没得选，屏上要说清「掷出几步、实际走了几步」；
 *  「少走的步去哪了」不能让界面自己猜（撞墙清零与无路可走对玩家是两件事）。 */
let lastStop = null;

/** #1189：挡在面前的具体那一格（让屏上说得出棋盘上看得见的东西）。
 *  为什么需要：「第 2 次墙」是内部计数（`p.wallHits`）。上级问的是它能不能对上棋盘 ——
 *  实测 40 种子 2035 屏，第一次撞墙那行确实都在 14 行日志窗口里（0 被挤出），所以靠翻日志
 *  读得出；但屏上那句话本身仍然指着一个计数器。现在报**挡住你的那一格**，玩家抬眼就能核对。
 *  更重要的另一件事：`step()` 返回 false 不止「墙」一种成因 —— 推挤拒推（`RULES.pushable`
 *  且身后放不下）也走同一条 `runStraight`，被记进同一个 `wallHits`。默认盘 40 种子 4 种模式
 *  实测掷骰段里推挤拒推 **0 条**（`.scratch/1189/probe/sweep-cause.mjs`），但这不等于它
 *  永远不会发生，所以理由要分开记：屏上绝不能把「推不动」说成「撞墙」。
 *  形状：`{ kind:'wall', col, row }`（col/row 为 null ⇒ 棋盘边缘）或
 *  `{ kind:'push', col, row, why }`（col/row 是要推的那块货所在的格，why 与 `whyBlocked()` 同句）。 */
let lastStopWhy = null;

/** 选了 dir 之后会把这一回合走完，返回 `{ seat, unknown, steps, askedAgain }`。
 *  `unknown=true` 表示走到半路又得问人 ⇒ 落点不可知（这时报告不出来就别编）。
 *
 *  #1116 更正（屏上说了、实际不成立）：这一段原来是**手抄的一份 `runStraight()`** ——
 *  它只建模了「撞墙」，没建模 `step()` 里的**推挤拒推**。于是推挤模式下屏上写着
 *  「←西 停 (2,4)，付租 0」，按下去角色根本没动、停在原地付了 564 租。
 *  实测 40 局 694 条「有确定落点」的方向句里 250 条（36.0%）是错的，合并模式同一探针 0/78
 *  （`.scratch/1116/probe/sweep2.mjs`）。
 *  修法不是再补一条分支（那还会漏第三条），而是**在副本上跑真代码**：`chooseDir()` + `advance()`。
 *  预判与结算因此不可能分家 —— 与 #1071 的 `forecastMergeTurn()` 同一个形状。 */
function simulateDir(g, dir) {
  if (!g.pendingDir?.includes(dir)) return null;
  const sim = structuredClone(g);
  // 推演里不再问岔口：这一掷的一次机会已经用在当前这一屏上了（`g.forkAsked` 的语义）。
  // 不关掉的话，`previewStop()` 会把「往前走」算成「又停下来问一次」，落点永远算不出来。
  sim.forkAsk = false;
  sim.forkAsked = true;
  const previous = [stepTally, lastStop, lastStopWhy, mergeRecord];
  const tally = { n: 0 };
  stepTally = tally;
  mergeRecord = null;
  try {
    chooseDir(sim, dir);
    advance(sim);
  } finally {
    [stepTally, lastStop, lastStopWhy, mergeRecord] = previous;
  }
  return { sim, steps: tally.n };
}

/** Whether the real preview for `dir` actually steps onto the repaired trial road.
 *  Read from the same simulateDir() run, never inferred from adjacency or destination alone:
 *  a direction can start beside the tile and still turn away before crossing it. */
export function previewCrossesRepair(g, dir) {
  const before = g.roadCollapse?.roadUsed || 0;
  const result = simulateDir(g, dir);
  return (result?.sim?.roadCollapse?.roadUsed || 0) > before;
}

export function previewDir(g, dir) {
  const result = simulateDir(g, dir);
  if (!result) return null;
  const { sim, steps } = result;
  // 试玩可能在变更后的路网再遇到路口；不能把这一步的停点报成结算落点。
  // 普通盘保留既有方向读数口径，不借本切片改行为。
  if (g.roadCollapse && sim.pendingDir) {
    return { seat: null, unknown: true, steps, askedAgain: sim.pendingDir.slice() };
  }
  return { seat: sim.players[sim.active].seat, unknown: false, steps };
}

/** 岔口屏专用：选 dir 之后这一回合**会不会结算**（`settled`）以及结算在哪一格。
 *  与 `previewDir()` 同一份推演（`simulateDir()`），只是多报「停下来的那地方是不是一个
 *  真正要算账的落点」。撞墙岔口那条路上如果还撞上多岔口（`cands.length ≥ 2`），
 *  这一回合没走完 ⇒ `settled=false`，屏上就不报落点（不编）。
 *  只读：不改 `g`（模块级记账量由 `simulateDir()` 保存-恢复）。 */
export function previewStop(g, dir) {
  const result = simulateDir(g, dir);
  if (!result) return null;
  const { sim, steps } = result;
  return { seat: sim.players[sim.active].seat, settled: !sim.pendingDir && sim.phase === 'decide', steps };
}

/** ── 撞墙岔口：留在原地还是往前走 ─────────────────────────────────────
 * `advance()` 走到「前面走不通、只有一格能走」时，改前总是自动转过去。其实那一刻有两个
 * 后果不同的选择：转过去停在新落点；或者留在这里，让这一停的付租与可买地块在**脚下四邻**
 * 上结算。这个函数把两边的直接后果算出来（全部走 `previewStop()` / `landingRent()` /
 * `buyableNear()`，与方向屏上那几行同一处），供 `advance()` 决定该不该停、供界面印读数。
 * 只读：`simulateDir()` 自己保存-恢复模块级记账量。 */
export function forkReading(g) {
  if (!g || g.phase !== 'moving' || g.active !== 0) return null;
  const cands = g.pendingDir;
  if (!Array.isArray(cands) || cands.length !== 1) return null;
  const me = g.players[0];
  const here = g.cells[me.seat];
  // 「可买」按 `buyableNear()`（无主地 + 买得起）—— 与方向屏上那一列同一个口径。
  const stayCells = buyableNear(g, me);
  const stay = { col: here.col, row: here.row, rent: rentIfSeated(g, me, me.seat),
    lots: stayCells.length, cells: stayCells.map((c) => `${c.col},${c.row}`),
    vacant: vacantNear(g, me).map((c) => `${c.col},${c.row}`) };
  const pv = previewStop(g, cands[0]);
  // 走不到一个要算账的落点（路上还要再问一次）⇒ 算不清就不问。
  if (!pv || !pv.settled || pv.seat === null) return null;
  const land = g.cells[pv.seat];
  const turnAt = { ...me, seat: pv.seat };
  const turnCells = buyableNear(g, turnAt);
  const turn = { d: cands[0], col: land.col, row: land.row, rent: rentIfSeated(g, me, pv.seat),
    lots: turnCells.length, cells: turnCells.map((c) => `${c.col},${c.row}`), steps: pv.steps,
    vacant: vacantNear(g, turnAt).map((c) => `${c.col},${c.row}`) };
  // 「真的不同」= 这一停**能买的地**不一样（同一批格子都算一样）—— 买地是这个游戏的核心动词，
  // 两边能买的格子不同就意味着这一下真的换来/换走了机会。只差付租、地一模一样 ⇒ 不问
  // （那只是同一件事贵一点，没有选择；「每个路口都被迫多点一下」正是要避免的）。
  // 「真的不同」看的是**可拿到的地**（`vacant`：无主地，买不起的也算 —— 攒一攒下一回合就能买，
  // 那是真实的未来选项），不是「现在买得起的地」。为什么不能用后者：那个数一局只有 0–3，
  // 而且第 5 天以后贴路地块基本被买光，两边一律变成「无地可买」⇒ 规则只在开局响一次
  // （200 种子实测 0.27 次/局，默认种子 0 次）。
  const S = stay.vacant;
  const T = turn.vacant;
  const subset = (a, b) => a.every((k) => b.includes(k));
  const sameSet = S.length === T.length && subset(S, T);
  // 「屏上印得出来」：两行的付租与可买地块必须真的不一样。为什么单独要这一条（2026-11-29 复核抓到）：
  // `vacant` 里含**买不起**的地，而按钮上只印「可买 N 块」。于是会出现 vacant 不同、屏上却是
  // 「留 (0,4)：这一停付租 282，无地可买 / 往北 … 付租 282，无地可买」—— 两行逐字一样，
  // 提示条还写着「两条路的这一停不一样」。那是**屏上说了、实际读不出**，正是要避免的那件事。
  // 200 种子实测只有 1 次（seed 128 第 4 天），但它是真反例，不是边角。
  const printed = (x) => `${x.rent}|${x.lots}|${x.cells.join(';')}`;
  const printsDifferent = printed(stay) !== printed(turn);
  // 「哪边更好」不在这里判：本作明确不说地一定好（每块地每回合 40 维持费、买地屏还会写
  // 「仅有预计收不回的地」）。所以「一边更便宜、地还是对方的超集」**不能**当成理由去压掉这一问 ——
  // 那等于我替玩家下了「贵的那边不值」的结论，与「不许说哪边更好」相冲。
  // 只留两种**非判断型**的压制条件：两边读数一样（`sameSet`）、或这一停根本走不到一个落点。
  const dominated = false;
  const differs = (stay.col !== turn.col || stay.row !== turn.row) && !sameSet && printsDifferent;
  return { here: { col: here.col, row: here.row }, stay, turn, differs, sameSet, dominated };
}

/** 从第几天起才问。开局两天不问：那时一块地都没有，两边「能买的地不同」只是几何运气，
 *  玩家也还没有租金/维持费的上下文。实测（200 种子）：不问这一层时第一问会落在第 1–2 天。 */
export const FORK_FROM_DAY = 3;

/** 一局最多问几次。为什么要有上限（200 种子实测）：这条规则命中的停点会集中在少数种子上
 *  （V3 判据下 seed 5 一局就命中 11 次），不封顶就变成「每个路口多点一下」——正是主人不要的那个。
 *  封顶后一局最多两次，且中间隔着许多不需要问的停点。 */
export const FORK_MAX_PER_GAME = 1;

/** 这一下该不该停下来问人：上过膛、本回合还没问过、天数够、且两边后果真的不同。 */
export function forkAskDue(g) {
  if (!g || !g.forkAsk || g.forkAsked) return false;
  if (!(g.day >= FORK_FROM_DAY)) return false;
  // 一局最多问 `FORK_MAX_PER_GAME` 次（理由见那个常量）：上限要进存档，否则刷新就能多问。
  if ((g.forkAsks || 0) >= FORK_MAX_PER_GAME) return false;
  const r = forkReading(g);
  if (!r) return false;
  // `g.forkAudit` 只给量具用（界面从不设它）：让每个候选停点都停下来，好把它的读数记下来
  // 再离线比较几种判据。真实规则永远走 `r.differs`。
  return g.forkAudit ? true : r.differs;
}

/** 按下方向后，在下一个需输入的路口/行动窗口前确定会发生的塌路。
 *  自动单路转弯也算在内。未触发（包括离开格还站着对手）则返回 null。 */
export function forecastRoadCollapse(g, dir) {
  if (!g.roadCollapse?.at || g.phase !== 'moving') return null;
  return simulateDir(g, dir)?.sim.roadCollapse.last ?? null;
}

/** 停在 seat 上，这一回合结束时要付给对手的租金合计（§3.2：付款者是停在四邻的人）。 */
export function landingRent(g, seat) {
  return rentIfSeated(g, g.players[g.active], seat);
}

/** #1415：同一件事，但**付款人由调用方指定**。抽出来是为了让界面能问
 *  「若换另一个人站在这一格，他要付几次」而**不另抄一份四邻计数**
 *  （`main.js` 的 `digRentNote()` 用它答「挖开之后这一格是收租点还是付租坑」）。
 *  `landingRent()` 变成它的一层薄封装，两者不可能分家。 */
export function rentIfSeated(g, payer, seat) {
  if (seat === null || seat === undefined) return 0;
  if (!payer) return 0;
  const here = g.cells[seat];
  if (!here) return 0;
  let n = 0;
  for (const d of Object.keys(DIRS)) {
    const c = neighbor(g, here, d);
    // #1784：抵押中的地「不产生租金」（engine.md:263）⇒ 与 collectRentNow() 同一个条件。
    if (c && c.owner && c.owner !== undefined && c.owner !== payer.id && !c.mortgaged) n += 1;
  }
  return n * ECON.rent;
}

/* ── #1784 抵押 / 赎回（T3 动词）───────────────────────────────────────
 * 为什么现在接：诊断显示第 4 天之后就零真实选择（`.scratch/1784/diag.mjs` seed 1：
 *   有真实选择的最后一天 = 4，61 天里 58 天枯竭）。机制是三条规则相乘，逐条指到行：
 *   ① `buy()` 只认现金（engine.js:666 `p.cash -= cost`）⇒ 买一块 4,000 就把现金吃光；
 *   ② 收租进**存款**（engine.js:741 `owner.deposit += amount`）⇒ 自己地收的租不进现金；
 *   ③ 维持费从**现金**扣（engine.js:353）⇒ 现金只出不进，第 31 天归 0、存款涨到 11,762。
 *   而全文件没有一处「存款 → 现金」的出口 ⇒ 现金一旦归 0，买地永久不可用。
 * 这四个动作里唯一**规格已定义、原型未实现**的是抵押（`engine.md:263` §3.2 T3 动词；
 *   `tuning.js` 的 `OMITTED` 清单写明「抵押、赎回、改装三个动词不实现」）。
 *   卖地/贷款/开发在规格里没有 T3 动词，新造它们就是新造一整套规则 ⇒ 不做。
 * 这是**接上已存在的动词**，不是调数值：抵押率 50% 与 1%/天利息都取自 `balance.md:267-269`，
 *   一个数都没有另取；`ECON.rent` / `N_rent ∝ 1/K²` 一个字未动。
 *
 * 规格原文（engine.md:263-264、balance.md:267-269）：
 *   - 抵押：自己一块已登记的地面 → 抵押金额进现金 → 该资产转「抵押中」：不产生租金、不可升级/建造。
 *   - 赎回：付 抵押额 × (1 + 0.01 × 已抵押天数) → 解除抵押 → 恢复租金与可用性。
 *   抵押额 = 资产估值 × 50%；利息 = 抵押额 × 1%/天（W6 结）。
 * 为什么它正好填上那个缺口：抵押额是 4,000 × 50% = 2,000，一天利息 20。
 *   于是「现金 0、存款 11,762」不再是无路可走 —— 抵押一块地换 2,000 现金，
 *   但隩上的租停发（存量损失），且赎回额随天数线性涨 ⇒ 这是一个**有代价的选择**，不是白送钱。 */
export const MORTGAGE_RATE = 0.5;   // 导出给 UI：同一屏的「每块换多少」必须用这个数，不能另算一套    // balance.md:267 抵押额 = 资产估值 × 50%
const MORTGAGE_DAY_RATE = 0.01; // balance.md:268 利息 = 抵押额 × 1% / 天

/** 一块地的“资产估值”，与 §5.4 胜负公式里的地产估值同一个数（购买价 + 已付建造费）。
 *  本原型把买地与建造合成一步 ⇒ 就是地价 + 建造费。 */
export const landValue = () => ECON.landPrice + ECON.buildCost;

/** 抵押某格。前置（engine.md:263）：自己的、已登记的地面、未抵押。
 *  失败一律不改任何状态。 */
export function mortgage(g, col, row) {
  const cell = cellAt(g, col, row);
  if (!cell) return { ok: false, why: `(${col},${row}) 不在盘上` };
  const p = g.players[g.active];
  if (!p || p.bankrupt) return { ok: false, why: '这一回合不是你' };
  if (cell.owner !== p.id) return { ok: false, why: `(${col},${row}) 不是你的地` };
  if (cell.kind !== 'ground') return { ok: false, why: `(${col},${row}) 不是地块` };
  if (cell.mortgaged) return { ok: false, why: `(${col},${row}) 已经在抵押中` };
  const amount = Math.round(landValue() * MORTGAGE_RATE);
  p.cash += amount;
  cell.mortgaged = true;
  cell.mortgagedOn = g.day;
  pushLog(g, `${p.name} 抵押 (${col},${row})，拿 ${amount} 现金（现金 ${p.cash}）；`
    + '这块地抵押中：不再收租，只能赎回');
  return { ok: true, amount };
}

/** 赎回某格。赎回额 = 抵押额 × (1 + 0.01 × 已抵押天数)（balance.md:269）。 */
export function unmortgage(g, col, row) {
  const cell = cellAt(g, col, row);
  if (!cell) return { ok: false, why: `(${col},${row}) 不在盘上` };
  const p = g.players[g.active];
  if (!p || p.bankrupt) return { ok: false, why: '这一回合不是你' };
  if (cell.owner !== p.id) return { ok: false, why: `(${col},${row}) 不是你的地` };
  if (!cell.mortgaged) return { ok: false, why: `(${col},${row}) 没有在抵押中` };
  const days = Math.max(0, g.day - (cell.mortgagedOn || g.day));
  const due = Math.round(landValue() * MORTGAGE_RATE * (1 + MORTGAGE_DAY_RATE * days));
  if (p.cash < due) return { ok: false, why: `赎回要 ${due}，你现金只有 ${p.cash}` };
  p.cash -= due;
  cell.mortgaged = false;
  cell.mortgagedOn = 0;
  pushLog(g, `${p.name} 赎回 (${col},${row})，付 ${due}（抵押了 ${days} 天）`);
  return { ok: true, due, days };
}

/** 赎回价（给 UI 用；只读）。与 `unmortgage()` **同一个算式**，不另写一份。 */
export function unmortgageCost(g, cell) {
  if (!cell || !cell.mortgaged) return null;
  const days = Math.max(0, g.day - (cell.mortgagedOn || g.day));
  return Math.round(landValue() * MORTGAGE_RATE * (1 + MORTGAGE_DAY_RATE * days));
}

/** 自己所有可抵押的地（给 UI 用；只读）。 */
export function mortgageableOwned(g, player) {
  return g.cells.filter((c) => c.owner === player.id && c.kind === 'ground' && !c.mortgaged);
}

/** 自己所有抵押中的地（给 UI 用；只读）。 */
export function mortgagedOwned(g, player) {
  return g.cells.filter((c) => c.owner === player.id && c.kind === 'ground' && c.mortgaged);
}

function walkMomentum(dice) {
  return RULES.momentumIsSum ? dice.reduce((sum, die) => sum + die, 0) : Math.max(...dice);
}

export function rollDice(g) {
  const p = g.players[g.active];
  // 新的一掷 ⇒ 岔口这一次机会重新上膛（一天两掷，每掷最多问一次）。
  if (g.forkAsked) g.forkAsked = false;
  // T1.② 回合基本收入：每人自己的回合开始时拿一次（balance.md §3.4 的 b = 200）。
  p.cash += ECON.turnIncome;
  // #712 G03：这一笔 200 原来是**没有任何一行日志**的（60 局 6876 次数值变化里 100% 无记录，
  // 玩家只看见掷骰，看不见回合收入）。金额与来源都写进日志。
  pushLog(g, `${p.name} 回合开始，拿回合基本收入 ${ECON.turnIncome}（现金 ${p.cash}）`);
  // G05g：持有维持费（默认关）。`upkeepPerLand = 0` 时整段短路、**不写任何日志** ——
  // 关时必须与本改动之前逐字节相同（.scratch/g05g-land 用真基线逐回合比 40 种子，含 rng.state 与完整 log）。
  // 付款顺序与 payForced 一致：先现金、再存款；两本账都不够就复用 declareBankrupt（不改破产规则）。
  if (ECON.upkeepPerLand > 0) {
    // 2026-11-27 实测改动：**抵押中的地不计维持费**。
    // 原口径按全部持有地计，而抵押中的地停收租（:340）⇒ 抵押 = 永久损失租金、成本照付，
    // 实测 12 种子：救急抵押 7/12 破产、资产中位 0（不抵押 0/12、17,604）。那是陷阱不是取舍。
    // 改成只计未抵押的地之后（同一探针、12 种子×60 天、引擎真改）：破产 7/12 → **0/12**，
    // 资产中位 16,396，而「从不抵押」仍是 17,604 ⇒ 抵押终于是一次**有代价的交换**：
    // 你用「这块地不再收租」换「每回合少一份维持费 + 一笔现金」。
    // 保守策略（留两次租缓冲）仍略输（15,690）—— 只是不再输成破产。
    // 口径只有一处：`upkeepDue()`（抵押中的地不计）。别在这里再自己数一遍。
    const owned = g.cells.filter((c) => c.owner === p.id && !c.mortgaged).length;
    const due = upkeepDue(g, p);
    if (due > 0) {
      if (p.cash >= due) {
        p.cash -= due;
        pushLog(g, `${p.name} 付维持费 ${due}（${owned} 块地）`);
      } else if (p.cash + p.deposit >= due) {
        const rest = p.cash + p.deposit - due;
        p.cash = 0;
        p.deposit = rest;
        pushLog(g, `${p.name} 付维持费 ${due}（现金不够，用存款）`);
      } else {
        const have = p.cash + p.deposit;
        p.cash = 0;
        p.deposit = 0;
        declareBankrupt(g, p, `维持费 ${due}`);
        pushLog(g, `${p.name} 付不出维持费 ${due}（只有 ${have}）`);
      }
    }
  }
  const dice = [];
  // §3.2：骰子是唯一随机源，从**注入的、以种子初始化的流**取；取用点固定（每人每回合一次）。
  // 改前这里写的是 `1 + Math.floor(Math.random() * 6)`：种子只影响盘面几何，
  // 同一种子的棋局 0% 可复现（`.scratch/g13-seed/BASELINE.md`，第 0 回合就分歧）。
  for (let i = 0; i < RULES.walkDice; i++) dice.push(nextDie(g.rng));
  g.momentum = walkMomentum(dice);
  g.lastRoll = dice;
  g.phase = 'moving';
  p.wallHits = 0;
  pushLog(g, `${p.name} 掷出 ${dice.join('+')} = ${g.momentum} 步`);
  return g.momentum;
}

/** 选方向候选（engine.md §4.4）：前、左、右中可通行者；都没有才看后方。 */
export function dirCandidates(g) {
  const p = g.players[g.active];
  const here = g.cells[p.seat];
  const out = [];
  for (const d of [p.facing, LEFT[p.facing], RIGHT[p.facing]]) {
    if (passable(neighbor(g, here, d))) out.push(d);
  }
  if (out.length === 0 && passable(neighbor(g, here, BACK[p.facing]))) out.push(BACK[p.facing]);
  return out;
}

/** 为什么推不动：返回人能读的一句。
 *  #1028：`pushForecast` 与 `step()` 共用这一个函数 —— 预判文案与真按下去之后的拒推文案
 *  必须是同一句话，否则「预判」和「结果」会各说各的（那正是本单要防的形态）。 */
export function whyBlocked(g, back) {
  if (!back) return '身后是棋盘外';
  if (back.kind !== 'road') return `身后 (${back.col},${back.row}) 是地块，不是路面`;
  if (back.content) return `身后 (${back.col},${back.row}) 已经有一块${back.content}`;
  return '身后放不下';
}

/** #1028：按 dir 走这一步会发生什么 —— 只读，不改任何状态。
 *  这是「选方向前就能预判」的唯一数据来源，界面上那句「把 (a,b) 的货推到 (c,d)」
 *  必须由它产出，禁止另写一份文案（否则预判与结果会分家）。
 *  返回：
 *    {kind:'off'}                                  推挤没开（默认盘）
 *    {kind:'wall', from}                           头一格不是路面
 *    {kind:'clear', from}                          头一格是空的 ⇒ 这一步不推任何东西
 *    {kind:'push', from, to}                       会推：from 的货搬到 to
 *    {kind:'blocked', from, why}                   会拒推：角色不动，why 与 step() 逐字同一句
 *  from/to 都是 {col,row}。 */
export function pushForecast(g, dir) {
  if (!RULES.pushable) return { kind: 'off' };
  const p = g.players[g.active];
  const here = g.cells[p.seat];
  const target = neighbor(g, here, dir);
  const from = target ? { col: target.col, row: target.row } : null;
  if (!passable(target)) return { kind: 'wall', from };
  if (!target.content) return { kind: 'clear', from };
  const back = neighbor(g, here, BACK[dir]);
  if (!back || back.kind !== 'road' || back.content) {
    return { kind: 'blocked', from, why: whyBlocked(g, back) };
  }
  return { kind: 'push', from, to: { col: back.col, row: back.row } };
}

/* ── #1041：合成 ────────────────────────────────────────────────────────
 * GOAL 原文：「建筑和卡片可以按配方合成，合成会改变“它是什么”，不一定变强。」
 * 本单把它具体化成盘上可观察的一条规则（GOAL 没写的部分在此注明，不替用户决）：
 *   配方        货 + 木 → 箱              （具体配方表 GOAL 未定，本条取这一对）
 *   触发        角色走完一步后，看新位置的**四邻**里有没有相邻的一对配方块
 *   结果落哪格  下标小的那一格留下结果，另一格清空     （GOAL 未定）
 *   账本        现金/存款/资产/归属一律不动            （GOAL 未定；这正是“不一定变强”）
 *   动量/天数   不额外消耗                            （GOAL 未定）
 * 只在 RULES.merge 打开时执行；关闭时下面的 `if` 整段不跑，不写日志、不动 rng。
 */
export const MERGE_RECIPES = [
  { a: '货', b: '木', out: '箱' },
  { a: '木', b: '货', out: '箱' },
];

/** 两个块按配方能合成什么；不能合返回 null。 */
export function recipeOf(a, b) {
  if (!a || !b) return null;
  const r = MERGE_RECIPES.find((x) => x.a === a && x.b === b);
  return r ? r.out : null;
}

/** 只读地找出「站在 seat 上会合成的那一对」。**不改任何字节**，纯查询。
 *  #1071：界面要在玩家按下 / 选方向**之前**说出「会合出什么、落在哪格」，
 *  那句预判必须与真结算共用这一处判定 —— 否则屏与代码迟早分家（#1061 已付过一次学费）。
 *  返回 null = 这一格没有可合成的对；否则 { keep, drop, from, other, out }，坐标是 {col,row}。 */
export function mergeCandidate(g, seat) {
  const here = g.cells[seat];
  if (!here) return null;
  const NB = Object.keys(DIRS).map((d) => neighbor(g, here, d)).filter(Boolean);
  for (let i = 0; i < NB.length; i++) {
    for (let j = i + 1; j < NB.length; j++) {
      const x = NB[i];
      const y = NB[j];
      if (!x.content || !y.content) continue;
      const out = recipeOf(x.content, y.content);
      if (!out) continue;
      // 结果落在下标小的那一格（GOAL 未定；固定规则保证同盘同结果）。
      const keep = x.row * BOARD.cols + x.col <= y.row * BOARD.cols + y.col ? x : y;
      const drop = keep === x ? y : x;
      return {
        keep: { col: keep.col, row: keep.row },
        drop: { col: drop.col, row: drop.row },
        from: keep.content,
        other: drop.content,
        out,
      };
    }
  }
  return null;
}

/** #1071：预演一次「选了这个方向之后这一回合到底会合成几次」时，用来收集次数。
 *  只有 `forecastMergeTurn()` 会在跑的过程中临时置上它，跑完立即清空。
 *  用这个而不是去解析日志：预判与真结算走的就是同一段代码，不可能分家。 */
let mergeRecord = null;

/** 在 seat 的四邻里找第一对「相邻且能配方合成」的块，合掉它们。返回合成日志行或 null。
 *  只读四邻、只改 content —— 一个单位的钱、地、动量都不碰。
 *  #1071：判定本身抽到 `mergeCandidate()`，界面预判与这里**同一处**，杜绝屏与代码分家。 */
function mergeAround(g, seat) {
  const hit = mergeCandidate(g, seat);
  if (!hit) return null;
  if (mergeRecord) mergeRecord.push({ ...hit });
  const keep = g.cells[hit.keep.row * BOARD.cols + hit.keep.col];
  const drop = g.cells[hit.drop.row * BOARD.cols + hit.drop.col];
  keep.content = hit.out;
  drop.content = null;
  g.mergeCount = (g.mergeCount || 0) + 1;
  g.lastMerge = { at: hit.keep, from: [hit.keep, hit.drop], out: hit.out };
  return `${g.players[g.active].name} 在 (${keep.col},${keep.row}) 把 ${hit.from} 和 (${drop.col},${drop.row}) 的 ${hit.other} 合成 ${hit.out}`;
}

// J17：进入格的特殊路块随换位退到来路，立即变虚空；角色已在目标格。
function collapseEnteredRoad(g, p, fromSeat, target) {
  const trial = g.roadCollapse;
  const from = trial?.at;
  if (from?.col !== target.col || from?.row !== target.row) return;
  // 本原型可同站，未实现角色换位。不能把仍有对手的路变虚空；这一步照常走，特殊块留原处。
  if (g.players.some((other) => other !== p && other.seat === fromSeat && !other.bankrupt)) return;
  const here = g.cells[fromSeat];
  const to = { col: here.col, row: here.row };
  g.cells[p.seat] = { ...here, ...from };
  g.cells[fromSeat] = { ...to, kind: 'void', owner: null, built: false, content: null };
  trial.at = null;
  trial.last = { from, to, player: p.id };
  if (p.id === 'bot') trial.botCollapseDay = g.day;
  pushLog(g, `${p.name} 进入 (${from.col},${from.row})，特殊路块退到 (${to.col},${to.row}) 并变成虚空`);
}

/** 走一步（§4.2）：换位 → 动量−1 → 结算进入格。
 *  #1014：目标格上有可搬内容时把内容推到「身后那一格」（来路的下一格）；身后放不下就拒推。
 *  默认关（RULES.pushable=false）⇒ 下面这段不执行，返回值与改前完全相同。 */
function step(g) {
  const p = g.players[g.active];
  const fromSeat = p.seat;
  const here = g.cells[fromSeat];
  const target = neighbor(g, here, p.facing);
  if (!passable(target)) {
    // #1189：记住挡住的是哪一格 —— 屏上要报棋盘上看得见的东西，不是计数器。
    // target 为 null ⇒ 出界（棋盘边缘）。
    lastStopWhy = { kind: 'wall', col: target ? target.col : null, row: target ? target.row : null };
    return false;
  }
  if (RULES.pushable && target.content) {
    const back = neighbor(g, here, BACK[p.facing]);
    if (!back || back.kind !== 'road' || back.content) {
      const why = whyBlocked(g, back);
      // #1189：拒推与撞墙共用 `p.wallHits`（`runStraight`），但屏上必须分开说 ——
      // 这里是「推不动」，不是「墙」。理由沿用 `whyBlocked()`，与预判文案同一句。
      lastStopWhy = { kind: 'push', col: target.col, row: target.row, why, content: target.content };
      pushLog(g, `${p.name} 想推 (${target.col},${target.row}) 的${target.content}，但${why}，推不动`);
      g.pushBlocked = (g.pushBlocked || 0) + 1;
      return false;
    }
    back.content = target.content;
    target.content = null;
    pushLog(g, `${p.name} 把 (${target.col},${target.row}) 的${back.content}推到身后 (${back.col},${back.row})`);
    g.pushCount = (g.pushCount || 0) + 1;
    // #1028：记下「刚刚推动了哪一块、推到哪」。界面靠它在推完之后仍能指认那一格 ——
    // 玩家不该只能从日志里读出自己刚把东西推到了哪里。只活在内存里（不入存档、
    // 不影响任何读数）：默认盘永远不写这个字段。
    g.lastPush = { from: { col: target.col, row: target.row }, to: { col: back.col, row: back.row }, content: back.content };
  }
  p.seat = target.row * BOARD.cols + target.col;
  g.momentum -= 1;
  if (g.roadCollapse?.at) collapseEnteredRoad(g, p, fromSeat, target);
  if (g.roadCollapse && p.id === 'you' && g.roadCollapse.repaired?.col === target.col && g.roadCollapse.repaired.row === target.row) {
    // A counter, not a day stamp: the player can already have crossed earlier in this same
    // turn, and a stamp would then make every later preview look like another crossing.
    g.roadCollapse.roadUsed = (g.roadCollapse.roadUsed || 0) + 1;
    g.roadCollapse.roadUsedDay = g.day;
    pushLog(g, `你走上刚挖通的 (${target.col},${target.row})`);
  }
  // #1116：只给 `previewDir()` 的推演用（真走时为 null，连一行都不执行）。
  if (stepTally) stepTally.n += 1;
  // #1041：站定之后看四邻有没有能合成的配方对。开关关闭时这一行整段不执行 ——
  // 不写日志、不动 rng、盘面逐格相同（M3 用逐回合快照验）。
  if (RULES.merge) {
    const line = mergeAround(g, p.seat);
    if (line) pushLog(g, line);
  }
  return true;
}

/** #1071：预演「选了这个方向之后，这一回合会合成哪些对」。
 *  做法是在副本上跑真代码（`chooseDir` + `advance`），并临时记录 `mergeAround()` 实际合过的对。
 *  这样预判与真结算不可能分家 —— 不是复述规则，而是跑同一套规则。
 *  返回 { merges: [{keep,drop,from,other,out}], seat, unknown }；
 *  `seat === null && unknown` 表示路上还要问人，落点与合成都不确定（不编）。 */
export function forecastMergeTurn(g, dir) {
  const pv = previewDir(g, dir);
  if (!pv) return null;
  if (pv.unknown || pv.seat === null) return { unknown: true, seat: null, merges: [] };
  const sim = structuredClone(g);
  const rec = [];
  const prev = mergeRecord;
  mergeRecord = rec;
  try {
    chooseDir(sim, dir);
    advance(sim);
  } finally {
    mergeRecord = prev;
  }
  return { unknown: false, seat: pv.seat, merges: rec };
}

/** #1179：掷骰后那一段「没有选择」的推进走了几步、因为什么停下。
 *  为什么需要：点「掷骰」后玩家可能**直接落到买地屏**（实测默认盘 2212/2251 = 98.3% 的掷骰），
 *  这一屏原来只说「四邻有几块无主地」，走了几步、掷出几步、剩下的步去哪了一个字没有。
 *  为什么放在引擎：步数必须来自真代码。这里用的是与 `previewDir()` **同一个 `stepTally`**
 *  （`step()` 里唯一那一行 `stepTally.n += 1`），所以两条路的「走了几步」不可能分家。
 *  返回 `{ steps, stop }`，`stop ∈ 'exhausted' | 'wall' | 'nopath'`。 */
export function autoAdvance(g, { pauseAfterSwap = false } = {}) {
  const prevTally = stepTally;
  const tally = { n: 0 };
  stepTally = tally;
  let phase;
  try {
    phase = advance(g, { pauseAfterSwap });
  } finally {
    stepTally = prevTally;
  }
  return { phase, steps: tally.n, stop: lastStop, why: lastStopWhy };
}

/** 跑完这段直行，除非试玩界面要展示刚完成的原子换位。 */
function runStraight(g, watchSwap) {
  const p = g.players[g.active];
  while (g.momentum > 0) {
    if (!step(g)) {
      // 撞墙（§4.4）：本回合第 1 次结算响应（步行：动量不减），第 2 次起一律清零。
      p.wallHits += 1;
      // #1189：日志也必须说真话 —— 拒推那条路原来也印「撞墙」，而它根本不是墙。
      // 默认盘 `lastStopWhy.kind` 恒为 'wall'（`RULES.pushable` 关），文本与改前逐字相同。
      const pushy = lastStopWhy && lastStopWhy.kind === 'push';
      const gap = g.roadCollapse?.last?.to;
      const broken = gap && !passable(cellAt(g, gap.col, gap.row)) && lastStopWhy?.kind === 'wall' && lastStopWhy.col === gap.col && lastStopWhy.row === gap.row;
      const what = pushy ? `推不动 (${lastStopWhy.col},${lastStopWhy.row}) 的${lastStopWhy.content}`
        : broken ? `撞墙（断点 (${gap.col},${gap.row})）` : '撞墙';
      if (p.wallHits >= 2) {
        pushLog(g, `${p.name} 第 ${p.wallHits} 次${what}，动量清零`);
        g.momentum = 0;
        lastStop = 'wall';
      } else {
        pushLog(g, `${p.name} ${what}，剩 ${g.momentum} 步`);
      }
      return;
    }
    if (watchSwap && g.roadCollapse.last) return 'road-swap';
  }
}

/** 推进到下一个需要人的地方：要么停下来问方向，要么结束移动进入买地阶段。 */
export function advance(g, { pauseAfterSwap = false } = {}) {
  if (g.phase !== 'moving') return g.phase;
  lastStop = null;
  lastStopWhy = null;
  const p = g.players[g.active];
  // Presentation-only stop: previews and bots run uninterrupted. Resume with advance(g).
  const watchSwap = pauseAfterSwap && g.active === 0 && Boolean(g.roadCollapse?.at);
  while (true) {
    if (runStraight(g, watchSwap) === 'road-swap') return 'road-swap';
    if (g.momentum <= 0) {
      lastStop = lastStop || 'exhausted';
      return finishMovement(g);
    }
    const cands = dirCandidates(g);
    // At a blocked departure, let the human choose the reopened link even if it starts behind them.
    // Do not allow general U-turns, interrupt straight movement, or alter the opponent's route.
    const repaired = g.roadCollapse?.repaired;
    if (g.roadCollapse && g.active === 0 && repaired && Array.isArray(g.lastRoll) && walkMomentum(g.lastRoll) === g.momentum) {
      const back = BACK[p.facing];
      const link = neighbor(g, g.cells[p.seat], back);
      if (passable(link) && link.col === repaired.col && link.row === repaired.row && !cands.includes(back)) cands.push(back);
    }
    if (cands.length === 0) {
      pushLog(g, `${p.name} 无路可走，移动结束`);
      lastStop = 'nopath';
      return finishMovement(g);
    }
    // 撞墙岔口：这一格还能往前走，也能留在这里（两种结算不同）⇒ 停下来问一次。
    // `g.forkAsk` 由调用方置上（`forkask.js` 的 `armForkAsk`），`g.forkAsked` 是**本回合**
    // 的一次闩：同一回合最多问一次（选完这一回合就走完，下次掷骰再上膛）。
    // 没置 `forkAsk`、或两边后果相同 ⇒ 这一整段不执行，`advance()` 与 c91dc6c 逐字节相同。
    // `cands` 是刚算出的唯一候选方向，此时 `g.pendingDir` 还没设上，所以临时放进去让读数
    // 函数看见它（读完原样还回去）。
    if (cands.length === 1 && g.forkAsk && !g.forkAsked && g.active === 0) {
      const prevPending = g.pendingDir;
      g.pendingDir = cands.slice();
      let due = false;
      try { due = forkAskDue(g); } finally { g.pendingDir = prevPending; }
      // 只给量具读的计数（`g.forkAsk` 为真时才会走到这里 ⇒ 不调上膛的路径一个字节都不多）。
      g.forkChecked = (g.forkChecked || 0) + 1;
      if (!due) g.forkRejected = (g.forkRejected || 0) + 1;
      if (!due) {
        // 不问：照旧自动转（与改前同一条路、同一句日志）。
        p.facing = cands[0];
        pushLog(g, `${p.name} 只有一条路可走，自动转${cands[0]}`);
        continue;
      }
      g.forkAsked = true;
      // 一局问了几次（上限 `FORK_MAX_PER_GAME`）。它进存档：不进的话刷新一次就能多问几次，
      // 而「同一回合最多一次 / 一局最多两次」正是这条规则不扰民的部分。
      g.forkAsks = (g.forkAsks || 0) + 1;
      g.pendingDir = cands.slice();
      g.phase = 'moving';
      return 'fork';
    }
    if (cands.length === 1) {
      p.facing = cands[0];
      pushLog(g, `${p.name} 只有一条路可走，自动转${cands[0]}`);
      continue;
    }
    g.pendingDir = cands;
    g.phase = 'moving';
    return 'dir';
  }
}

/** 玩家点了某个候选方向。 */
export function chooseDir(g, dir) {
  if (!g.pendingDir || !g.pendingDir.includes(dir)) return false;
  g.players[g.active].facing = dir;
  g.pendingDir = null;
  return true;
}

export function finishMovement(g) {
  // 岔口记录只活到这一屏：走完（留或走）就清掉，读档也不会把它当状态带回来。
  g.forkAsked = false;
  g.momentum = 0;
  g.pendingDir = null;
  g.phase = 'decide';
  openBuy(g);
  return g.phase;
}

// The ordinary player may give up the unused movement only at a real fork.
export function canStopAtFork(g) {
  return !(RULES.pushable || RULES.merge || RULES.dig) && g.active === 0 && !g.players[0].bankrupt
    && g.phase === 'moving' && g.momentum > 0 && g.pendingDir?.length >= 2
    // If the roll starts facing the same wall, you must turn instead of camping.
    && Array.isArray(g.lastRoll) && walkMomentum(g.lastRoll) > g.momentum;
}

export function stopAtFork(g) {
  if (!canStopAtFork(g)) return false;
  const p = g.players[0];
  const here = g.cells[p.seat];
  pushLog(g, `你留在 (${here.col},${here.row})，放弃剩余 ${g.momentum} 步，朝${p.facing}不变`);
  finishMovement(g);
  return true;
}

function openBuy(g) {
  const p = g.players[g.active];
  // 窗口按「有没有无主地」开，不按「现在买不买得起」。
  const options = vacantNear(g, p);
  g.pendingBuy = options.length ? options : null;
  // `sellableNow` 只是给 UI 的一个便利读法：哪些现在真买得起（买不起的也要显示，标「现金不够」）。
  // 不写进存档（save.js 只认已知字段），也不参与任何判定。
  g.sellableNow = options.filter(() => purchaseFunds(g, p) >= landValue());
}

/** 座位四邻里**买得起**的待卖地（买地窗口用）。
 *  口径仍是「无主地 + 现金够」—— 与 `buy()` 的两个门槛一致。 */
export function buyableNear(g, player) {
  return vacantNear(g, player).filter(() => purchaseFunds(g, player) >= landValue());
}

/** 只按「无主地」筛，不看现金。
 *
 *  为什么要有它（2026-11-27 实玩发现）：`buyableNear()` 把现金门槛写进了过滤器，
 *  而买地窗口 `openBuy()` 只在移动结束那一刻算一次 ⇒ **抵押、赎回改完现金不会重算窗口**。
 *  seed 13 第 5 天实测：现金 680、脚下就有一块 4,000 的无主地，屏上只给抵押键；
 *  玩家照屏按两次抵押拿到 4,680，买地键仍然不出现 —— 钱只能躺着付维持费。
 *  12 种子 × 60 天里这种屏占 4.8%（29/606），且 **100% 都能被屏上提供的抵押解掉**。
 *  所以把「有没有地」与「买不买得起」拆开：窗口按**有没有地**开，买不买得起由 UI 当场算，
 *  `buy()` 自己仍然拒绝付不起的（引擎的门不能被 UI 借走）。 */
export function vacantNear(g, player) {
  const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const here = g.cells[player.seat];
  return Object.values(D)
    .map(([dc, dr]) => g.cells.find((c) => c.col === here.col + dc && c.row === here.row + dr))
    .filter((c) => c && c.kind === 'ground' && c.owner === null);
}

// 塌路试玩允许把实际收到的租金再投到地里；普通盘的买地仍只认现金。
export function purchaseFunds(g, p) {
  return p.cash + (g.roadCollapse ? p.deposit : 0);
}

/** 买下四邻中的一块地：付地价 + 建造费（本原型把买与建合成一步）。 */
export function buy(g, col, row) {
  const cell = cellAt(g, col, row);
  if (!g.pendingBuy || !g.pendingBuy.some((c) => c === cell)) return false;
  const p = g.players[g.active];
  const cost = ECON.landPrice + ECON.buildCost;
  if (purchaseFunds(g, p) < cost) return false;
  const fromCash = Math.min(p.cash, cost);
  const fromDeposit = cost - fromCash;
  p.cash -= fromCash;
  p.deposit -= fromDeposit;
  cell.owner = p.id;
  cell.built = true;
  pushLog(g, `${p.name} 买下 (${col},${row})，付 ${cost}，剩现金 ${p.cash}`
    + (fromDeposit ? `（用存款 ${fromDeposit}，剩存款 ${p.deposit}）` : ''));
  g.pendingBuy = null;
  return true;
}

/** ── #1391：挖（GOAL「虚空可以被挖成路或地」，规格 engine.md:255 / balance.md:263）────────
 *  前置（规格原文）：目标是一块**虚空块**，且与自己所在格**正交相邻**，现金 ≥ 挖地费。
 *  结算：付挖地费 → 虚空块换成**空路**（可通行、不可登记 = 本原型的 `kind:'road'` 且无 owner）。
 *  时机：行动阶段（本原型的 idle 屏），即掷骰之前；不消耗动量/天数（§3.2 里它是 T3 动词）。
 *  归属：空路不可登记，所以**不写 owner** —— 规格原文写「归挖掘者」是针对**挖成地面**那一支；
 *  本原型只做空路（挖成地要多一条登记/建造链路，属另一件事，见 CRITERIA §2）。
 *  对租金的影响：**零**。`K = BOARD.roadCells` 在开局由 tuning.js 算一次并冻结，
 *  挖一格不改已签收的每份租金 —— 这是规格值冻结的后果，本单只量不改（改 K 的形状挂上级）。
 *  失败一律**不改任何状态**（规格「失败条件（全部状态不变）」）。 */
export function dig(g, col, row) {
  const gap = g.roadCollapse?.last?.to;
  const repair = gap && gap.col === col && gap.row === row;
  if (!RULES.dig && !repair) return { ok: false, why: '这一局没开挖（试验盘才有的动词）' };
  if (repair && !canWorkOnTrialRoad(g)) {
    return { ok: false, why: '只能在你走完后，或对手刚踩断路的下一次掷骰前挖通' };
  }
  // #1391：本原型有两个行动窗口 —— 掷骰前的 idle 屏，以及走完之后的买地屏（买地也是 T3 动词）。
  // 只允许 idle 会让这个动词**实际上碰不到**：玩家是在「停下之后」才可能正好站在虚空旁边的，
  // 而那时屏已经是买地屏。实测（`.scratch/1391/probe/digui.mjs`）只开 idle 窗口时
  // 40 种子整局一次都挖不到。所以两处都允许，仍是「掷骰之前或买地之前」的同一个行动阶段。
  if (g.phase !== 'idle' && g.phase !== 'decide') return { ok: false, why: '挖只能在你的行动阶段做（掷骰前、或走完之后的买地屏）' };
  const p = g.players[g.active];
  if (!p || p.bankrupt) return { ok: false, why: '这一回合不是你的' };
  const cell = cellAt(g, col, row);
  if (!cell) return { ok: false, why: `(${col},${row}) 不在盘上` };
  if (cell.kind !== 'void') return { ok: false, why: `(${col},${row}) 不是虚空块（只有虚空能挖）` };
  const here = g.cells[p.seat];
  if (Math.abs(here.col - col) + Math.abs(here.row - row) !== 1) {
    return { ok: false, why: `(${col},${row}) 不在你脚下那一格的旁边（挖只能挖四邻）` };
  }
  if (p.cash < ECON.digCost) return { ok: false, why: `现金 ${p.cash} 不够挖地费 ${ECON.digCost}` };
  p.cash -= ECON.digCost;
  cell.kind = 'road';
  cell.built = false;
  g.dugCount = (g.dugCount || 0) + 1;
  g.lastDig = { col, row, cost: ECON.digCost };
  if (repair) g.roadCollapse.repaired = { col, row };
  pushLog(g, `${p.name} 挖开 (${col},${row}) 的虚空，付 ${ECON.digCost}，那一格变成路面（可走、不能买），剩现金 ${p.cash}`);
  return { ok: true, col, row };
}

/** 塌路试玩只开放这一个挖掘目标，不打开普通挖掘模式。现金不足仍显示选项。 */
function canWorkOnTrialRoad(g) {
  return g.active === 0 && !g.players[0].bankrupt && (g.phase === 'decide'
    // The opponent can make a new gap beside you after your own end-of-move window closed.
    || (g.phase === 'idle' && g.roadCollapse?.botCollapseDay === g.day - 1));
}

export function repairableGap(g) {
  const gap = g.roadCollapse?.last?.to;
  if (!gap || !canWorkOnTrialRoad(g)) return null;
  const cell = cellAt(g, gap.col, gap.row);
  const here = g.cells[g.players[0].seat];
  if (cell?.kind !== 'void' || Math.abs(here.col - gap.col) + Math.abs(here.row - gap.row) !== 1) return null;
  return cell;
}

export const developGapCost = () => ECON.digCost + landValue();

/** 把同一个断口开发成自有地产。保持断路，沿用四邻租金和持有规则。 */
export function developGap(g, col, row) {
  const cell = repairableGap(g);
  if (!cell || cell.col !== col || cell.row !== row) return false;
  const p = g.players[0];
  const cost = developGapCost();
  if (p.cash < cost) return false;
  p.cash -= cost;
  Object.assign(cell, { kind: 'ground', owner: p.id, built: true });
  pushLog(g, `${p.name} 开发断口 (${col},${row})，付 ${cost}，建成自有地产（仍不能走），剩现金 ${p.cash}`);
  return true;
}

/** 脚下四邻里现在能挖的虚空格（给界面用；只读）。返回 [{col,row}]，按方向序。 */
export function diggableNear(g, player) {
  if (!RULES.dig) return [];
  const here = g.cells[player.seat];
  if (!here) return [];
  return Object.values(DIRS)
    .map(({ dc, dr }) => cellAt(g, here.col + dc, here.row + dr))
    .filter((c) => c && c.kind === 'void')
    .map((c) => ({ col: c.col, row: c.row }));
}

/** 跳过买地。 */
export function declineBuy(g) {
  if (!g.pendingBuy) return false;
  g.pendingBuy = null;
  pushLog(g, `${g.players[g.active].name} 没有买地`);
  return true;
}
/** 强制付款（engine.md §5.4「强制付款不够」）：现金全给债主 → 存款全给债主 → **宣布破产**，
 *  缺口不欠不追（balance.md §3.1「破产缺口……蒸发」）。债主是银行时传 owner=null。
 *  返回实际付出的金额；返回 0 表示付不出、该座位已破产退出。 */
export function payForced(g, payer, owner, amount, why) {
  if (payer.bankrupt) return 0;
  const have = payer.cash + payer.deposit;
  if (have >= amount) {
    // 付款方先交现金、再交存款（§3.2 收租行的付款顺序）。
    const fromCash = Math.min(payer.cash, amount);
    payer.cash -= fromCash;
    payer.deposit -= amount - fromCash;
    if (owner) owner.deposit += amount;
    return amount;
  }
  // 不够：两本账全给债主，缺口不欠不追。
  payer.cash = 0;
  payer.deposit = 0;
  if (owner) owner.deposit += have;
  declareBankrupt(g, payer, why);
  return 0;
}

/** §5.4 破产清算 + §5.5 退出：地产归属清空（建筑保留在原地）、手牌/状态/载具一并移除
 *  （本原型只有地产这一项）。座位保留在座位表里，轮到它时直接跳过。 */
export function declareBankrupt(g, p, why) {
  p.bankrupt = true;
  for (const c of g.cells) if (c.owner === p.id) c.owner = null;
  pushLog(g, `${p.name} 付不出${why || '强制付款'}，宣布破产退出（资产归零，缺口不追）`);
}

/** 存活的目标组数（一人一队 ⇒ 即存活座位数）。§5.4 判定链第 1 行。 */
export function aliveCount(g) {
  return g.players.filter((x) => !x.bankrupt).length;
}

/** 收租（engine.md §3.2「收租」/ balance.md §2.2）：主人移动结束停在建筑四邻，
 *  **付款者是停在四邻的对手**；付款方先交现金、再交存款 → 进主人**存款**。
 *  付款方两本账都不够则走破产（§5.4），本回合剩余阶段随之取消。 */
export function collectRentNow(g) {
  // 2026-11 修：这一支原先把方向写反了（地主付、过路人收）。后果是买地纯亏损——
  // 「永不买地」胜率 99.3%、「总买」46.5%，按钮写着取舍、其实只有一个答案。
  // 旧单测把反掉的方向当成断言，所以 10/10 一直没红；断言已按 §3.2 改回。
  const p = g.players[g.active];
  if (p.bankrupt) return;
  const here = g.cells[p.seat];
  let total = 0;
  let totalCash = 0;
  let totalDeposit = 0;
  let lands = 0;
  const credits = new Map();
  /* T19：这一停**真的收了钱**的地，边收边记（见下面 `paidCellsAtStop.push`）。
   * 为什么不再预先算一遍「有资格的四邻」：有资格 ≠ 收到了钱。付款人在第一块地就把两本账交光、
   * 当场破产时循环会 `break`，后面的地一分钱没收到 —— 预先把它们写进快照，
   * 详情就会说「它也在收租」，而账面根本没有这一笔（主人复验时抓到的就是这个）。 */
  const paidCellsAtStop = [];
  /* 这一停里每一行主张的地 —— 收完之后回填（见下面 `settleStopTrace`）。 */
  const stopClaims = [];
  for (const d of Object.keys(DIRS)) {
    const c = neighbor(g, here, d);
    if (!c || !c.owner || c.owner === p.id) continue;
    // #1784：抵押中的地不产生租金（engine.md:263）。这条与 rentIfSeated() 必须同源，
    // 否则「屏上说付几次」与「实际扣多少」会分家。
    if (c.mortgaged) continue;
    const owner = g.players.find((x) => x.id === c.owner);
    if (!owner) continue;
    // #712 G03「事件 → 来源 → 效果三层」：原来整个 for 循环只留一行合计（`付了 282 租金`），
    // 于是 ① 停在几块地中间、付了两块地的租时，玩家点不到是哪两块；
    // ② 现金不够、从存款补的时候，两本账各自的扣款额一次都没出现（71.3% 不可追源的来源）。
    // 现在每块地一行，带坐标 + 现金/存款各自扣了多少。
    const beforeCash = p.cash;
    const beforeDeposit = p.deposit;
    const paid = payForced(g, p, owner, ECON.rent, ` ${ECON.rent} 租金给 ${owner.name}`);
    const fromCash = beforeCash - p.cash;
    const fromDeposit = beforeDeposit - p.deposit;
    total += fromCash + fromDeposit;
    lands += 1;
    if (fromCash + fromDeposit > 0) {
      const split = fromDeposit ? `现金 ${fromCash} + 存款 ${fromDeposit}` : `现金 ${fromCash}`;
      const rentLine =
        `${p.name} 停在 (${here.col},${here.row})：四邻 (${c.col},${c.row}) 是 ${owner.name} 的地，` +
        `付 ${split} = ${fromCash + fromDeposit} 租金（进 ${owner.name} 存款）`;
      pushLog(g, rentLine);
      /* T19：把这一笔的**当时事实**与那一行字一起存下来：单价、停点、以及这一停收租的几块。
       * 为什么必须在写日志这一刻存：事后从牌面反推会答错——抵押、换主、改常量都会让今天的牌面
       * 与当时的账不一致，而玩家问的是「当时为什么扣我这笔」。这里只存**观察值**（当时看到什么），
       * 不存结论；结论由 `explainLine()` 用它们自己算，所以两边仍可能分家（那才测得出来）。 */
      paidCellsAtStop.push(`(${c.col},${c.row})`);
      /* 先登记「这一停里，这一行的 id 主张哪块地」，等**这个停点全部收完**再回填事实。
       * 为什么不能在这里就写快照（我上一版就是）：`paidCellsAtStop` 是一边收一边长的，
       * 写第一行时它只有一块 ⇒ 回看第一条会说「这一停只有上面这一块真的收到了钱」，
       * 而第二条承认两块 —— 同一个停点的事实对两行不一致（主人抓到的就是这个）。
       * 一停的事实只有一个，所有属于它的行必须看到同一份。 */
      stopClaims.push({ id: g.logIds[g.log.length - 1], claiming: `(${c.col},${c.row})` });
      totalCash += fromCash;
      totalDeposit += fromDeposit;
      const credit = credits.get(owner.name) || { sum: 0, cells: [] };
      credit.sum += fromCash + fromDeposit;
      credit.cells.push(`(${c.col},${c.row})`);
      credits.set(owner.name, credit);
    }
    if (paid === 0) break; // 已破产：本回合剩余阶段取消（§5.4）
  }
  /* 这一停收完了：把**同一份事实**写给属于它的每一行。
   * 关键是「这一停」的事实（`paidCellsAtStop` 是最终长度，破产 break 之后不再增长），
   * 而不是每一行写下那一刻的长短 —— 后者会让先写的行少算后面真的付过的地。 */
  if (stopClaims.length) {
    g.rentTrace = g.rentTrace || Object.create(null);
    const stopFacts = {
      unit: ECON.rent,
      stop: [here.col, here.row],
      paidCells: paidCellsAtStop.slice(),
    };
    for (const c of stopClaims) {
      g.rentTrace[c.id] = { ...stopFacts, claiming: c.claiming };
    }
  }
  // 多块地时再补两行：付款方的合计（两本账分开），以及**每个收款人自己账上进了多少**。
  // 只报付款合计不够：收款侧那一笔（存款 +564）在日志里没有任何一行给出这个数，
  // 玩家只能自己把两块地的 282 加起来 —— G03 要求点得到源，不是心算得到源。
  if (total && lands > 1) {
    const split = totalDeposit ? `现金 ${totalCash} + 存款 ${totalDeposit}` : `现金 ${totalCash}`;
    // 这两行也是「数值变化」，也要能点开（T19 续）。它们讲的是**同一停的合计**，
    // 所以事实同样是这一停的：付过哪几块、每块多少。
    g.rentTrace = g.rentTrace || Object.create(null);
    const totalLine = `${p.name} 停在 (${here.col},${here.row}) 这一停共付 ${total} 租金（${split}）`;
    pushLog(g, totalLine);
    g.rentTrace[g.logIds[g.log.length - 1]] = {
      kind: 'stopTotal', stop: [here.col, here.row], total, totalCash, totalDeposit,
      /* 这一停的账面：应收 = 真正付过的块数 × 单价；实付 = 真实扣款合计；缺口 = 差额。
       * 为什么三样都要存：合计行的判据也是「实付 + 缺口 = 应收」，
       * 拿「块数 × 单价」直接去对「实付」会把「钱不够」又报成「账面对不上」
       * （主人 400 现金付 282+118 那一次）。 */
      unit: ECON.rent, due: paidCellsAtStop.length * ECON.rent, paidActual: total,
      shortfall: Math.max(0, paidCellsAtStop.length * ECON.rent - total),
      paidCells: paidCellsAtStop.slice(),
    };
    for (const [name, m] of credits) {
      const from = m.cells.join('、');
      const creditLine = `${name} 的存款 +${m.sum}（来自 ${from}）`;
      pushLog(g, creditLine);
      g.rentTrace[g.logIds[g.log.length - 1]] = {
        kind: 'credit', payee: name, sum: m.sum, cells: m.cells.slice(),
        stop: [here.col, here.row], paidCells: paidCellsAtStop.slice(),
        // 收款侧同一套账：应收 = 他名下付过钱的块数 × 单价；实付 = 真正进他存款的数。
        unit: ECON.rent, due: m.cells.length * ECON.rent, paidActual: m.sum,
        shortfall: Math.max(0, m.cells.length * ECON.rent - m.sum),
      };
    }
  }
}
/* T19：把一行租日志「还原成算式」。
 * 为什么要它：日志行是一句人话，玩家读得到结论、问不出这笔钱怎么算出来的。
 * `PRODUCT.md:1138` 要求每个数值变化都能点到底。
 *
 * 三条纪律（都是被真错误逼出来的，见 §5 T19）：
 *  ① 解释的是**当时这笔交易**，不是现在的牌面。金额来自日志（那是当时写下的账），
 *     缺口的算式来自**日志里那两个数**，不来自 `ECON.rent` —— 所以之后抵押、换主、
 *     甚至改常量，都不会把过去那一笔说成另一个样子。
 *  ② 「钱不够」不是「对不上」。`payForced()` 的规矩是两本账全交出去、缺口不追、当场破产；
 *     那就写清 应收 / 实付 / 缺口，而不是报一句「公式或日志有一处旧了」——
 *     那是把一次真实的支付说成程序错误。
 *  ③ 「这一停里还有谁也收了」必须按**停点的正四邻**数，不是「那块地的四邻」。
 *     第一版就是拿地块自己的四邻当集合，于是斜对角的 (0,1) 被算进了收租名单。
 *
 * 返回 null = 这一行不是租金行（调用方就什么都不显示，不许编）。
 * `now*` 字段说的是**现在**：牌面早就可以在之后变，那要另说，不参与这笔账的结论。 */

/* ── T19 续：其它「数值变化」的行也要能解释 ──────────────────────────────
 * 为什么现在才做：租金那一族已经把三条纪律立住了（解释当时那笔交易、钱不够不是「对不上」、
 * 只记真的发生了的事）。这几种行的形状不同，但纪律同一条：**每个数都指向产生它的那个量**，
 * 而且都从引擎当前用的常量读，不另写一份字面量。
 * 共同的返回形状（和租金那一族保持一致，界面因此只写一份渲染）：
 *   { kind, title, formula, terms:[{what, value}], agrees }
 * 返回 null = 这一行不是这种账（调用方就什么都不显示）。
 * 「agrees」在这里的意思是：这一行印的数与当前公式算出来的数**一致**。它不假装能还原历史
 * （这些行没有像租金那样的 per-event 快照），所以它是「今天看起来自洽吗」，而这一点也写在文案里。
 */
function moneyLine(kind, title, formula, terms, shown, recomputed) {
  /* `termUnit` = 这一行本身那个数（它们都是「一个金额」的行，没有「块数 × 单价」的结构）。
   * 设成 shown 是为了让「解释里不许出现今天的常量」这条判据对它们也成立。 */
  return { kind, title, formula, terms, due: shown, paidActual: shown,
    termUnit: shown,
    shortfall: 0, factsKnown: true, showsNow: true,
    agrees: shown === recomputed, recomputed };
}

/** 回合基本收入：`rollDice()` 里那句 `p.cash += ECON.turnIncome`。 */
function explainIncome(g, line) {
  const m = line.match(/^(.+?) 回合开始，拿回合基本收入 (\d+)（现金 (\d+)）$/);
  if (!m) return null;
  const shown = +m[2];
  return moneyLine('income', `为什么是 ${shown}？`,
    '回合基本收入 = ECON.turnIncome（每回合开始时拿一次，balance.md §3.4 的 b）',
    [
      { what: 'ECON.turnIncome', value: ECON.turnIncome },
      { what: '拿到之后的现金', value: +m[3] },
    ], shown, ECON.turnIncome);
}

/** 持有维持费：`owned × ECON.upkeepPerLand`（`rollDice()` 里那段）。 */
function explainUpkeep(g, line) {
  const m = line.match(/^(.+?) 付(?:不出)?维持费 (\d+)（(\d+) 块地\)|(.+?) 付(?:不出)?维持费 (\d+)（(?:现金不够，用存款|只有 \d+)）$/);
  const a = line.match(/^(.+?) 付维持费 (\d+)（(\d+) 块地）$/);
  const b = line.match(/^(.+?) 付维持费 (\d+)（现金不够，用存款）$/);
  const c = line.match(/^(.+?) 付不出维持费 (\d+)（只有 \d+）$/);
  const hit = a || b || c;
  if (!hit) return null;
  const shown = +hit[2];
  const owned = g.cells.filter((cell) => cell.owner === (g.players.find((x) => x.name === hit[1]) || {}).id).length;
  return moneyLine('upkeep', `为什么是 ${shown}？`,
    `维持费 = 你持有的地块数 × ECON.upkeepPerLand`,
    [
      { what: 'ECON.upkeepPerLand', value: ECON.upkeepPerLand },
      { what: '现在持有的地块数', value: owned },
    ], shown, owned * ECON.upkeepPerLand);
}

/** 买地：地价 + 建造费（本原型把买与建合成一步）。 */
function explainBuy(g, line) {
  const m = line.match(/^(.+?) 买下 \((\d+),(\d+)\)，付 (\d+)，剩现金 (\d+)(?:（用存款 (\d+)，剩存款 (\d+)）)?$/);
  if (!m) return null;
  const shown = +m[4];
  return moneyLine('buy', `为什么付 ${shown}？`,
    '买地这一步把「地价」与「建造费」合成一笔：地 + 建',
    [
      { what: 'ECON.landPrice（地价）', value: ECON.landPrice },
      { what: 'ECON.buildCost（建造费）', value: ECON.buildCost },
      { what: '买下之后的现金', value: +m[5] },
      ...(m[6] ? [{ what: '这笔用的存款', value: +m[6] }, { what: '买下之后的存款', value: +m[7] }] : []),
    ], shown, ECON.landPrice + ECON.buildCost);
}

/** 抵押：资产估值 × 50%。 */
function explainMortgage(g, line) {
  const m = line.match(/^(.+?) 抵押 \((\d+),(\d+)\)，拿 (\d+) 现金（现金 (\d+)）/);
  if (!m) return null;
  const shown = +m[4];
  return moneyLine('mortgage', `为什么拿 ${shown}？`,
    '抵押额 = 资产估值 × MORTGAGE_RATE',
    [
      { what: '资产估值（landValue()）', value: landValue() },
      { what: 'MORTGAGE_RATE', value: MORTGAGE_RATE },
      { what: '抵押之后的现金', value: +m[5] },
    ], shown, Math.round(landValue() * MORTGAGE_RATE));
}

/** 赎回：抵押额 × (1 + 每日 1% × 已抵押天数)。 */
function explainRedeem(g, line) {
  const m = line.match(/^(.+?) 赎回 \((\d+),(\d+)\)，付 (\d+)（抵押了 (\d+) 天）$/);
  if (!m) return null;
  const shown = +m[4];
  const days = +m[5];
  return moneyLine('redeem', `为什么付 ${shown}？`,
    '赎回额 = 资产估值 × 50% × (1 + 1%/天 × 已抵押天数)',
    [
      { what: '资产估值（landValue()）', value: landValue() },
      { what: '已抵押天数', value: days },
      { what: 'MORTGAGE_DAY_RATE（每天）', value: MORTGAGE_DAY_RATE },
    ], shown,
    Math.round(landValue() * MORTGAGE_RATE * (1 + MORTGAGE_DAY_RATE * days)));
}


/** 一停的合计行：`这一停共付 N 租金`。
 * 账面口径与逐块行一致：**应收**由这一停真正付过钱的地块数给出，**实付**是真实扣款合计；
 * 判据是「实付 + 缺口 = 应收」。不要拿「块数 × 单价」去对实付——钱不够时那就是错的。 */
function explainStopTotal(g, line, snap) {
  const m = line.match(/^(.+?) 停在 \((\d+),(\d+)\) 这一停共付 (\d+) 租金（(.+)）$/);
  if (!m) return null;
  const shown = +m[4];
  const facts = snap && snap.kind === 'stopTotal' ? snap : null;
  const due = facts ? facts.due : null;
  const paidActual = facts ? facts.paidActual : shown;
  const shortfall = facts ? facts.shortfall : null;
  /* 单价只从这一停的快照读；缺了就是 null，文案也必须说「这份记录里没有」，
   * 不能拿今天的 ECON.rent 写出「2 块 × 300」那种把历史账改写的句子。 */
  const unit = facts && typeof facts.unit === 'number' ? facts.unit : null;
  return {
    kind: 'stopTotal',
    due, paidActual, shortfall,
    factsKnown: !!facts,
    formula: !facts
      ? `这一停共付 ${shown}；应收多少这份记录里没有`
      : (unit === null
        ? `应收 ${due}（这份记录里没有记下当时的单价，只能给出总额）`
        : (shortfall > 0
          ? `应收 ${due}（${facts.paidCells.length} 块 × ${unit}）；他两本账合起来只有 ${paidActual}，按「不够就都交出去、缺口不追」`
          : `实付 ${paidActual} = 应收 ${due}（${facts.paidCells.length} 块 × ${unit}）`)),
    termUnit: unit,
    terms: [
      { what: '这一停真正付过的地', value: facts ? facts.paidCells.length : '这份记录里没有' },
      { what: '每块单价（记账时）', value: unit === null ? '这份记录里没有' : unit },
      { what: '实付合计', value: paidActual },
    ],
    paidCells: facts ? facts.paidCells : null,
    alsoPaidCells: facts ? facts.paidCells.slice() : null,
    agrees: facts ? paidActual + shortfall === due : null,
    nowMortgaged: false, nowOwner: null, factsAmbiguous: false,
  };
}

/** 收款人行：`X 的存款 +N（来自 (a,b)、(c,d)）`。同一套账：应收 = 块数 × 单价，实付 = 真正进的数。 */
function explainCredit(g, line, snap) {
  const m = line.match(/^(.+?) 的存款 \+(\d+)（来自 (.+)）$/);
  if (!m) return null;
  const shown = +m[2];
  const from = m[3].split('、');
  const facts = snap && snap.kind === 'credit' ? snap : null;
  const unit = facts && typeof facts.unit === 'number' ? facts.unit : null;
  /* 没有快照就**不猜**：应收未知（null），而不是用今天的单价乘块数。
   * 旧档只留了这一行文本，文本里没有单价 —— 如实说缺失比算一个看起来合理的数更重要。 */
  const due = facts ? facts.due : null;
  const paidActual = facts ? facts.paidActual : shown;
  const shortfall = facts ? Math.max(0, due - paidActual) : null;
  return {
    kind: 'credit',
    due, paidActual, shortfall,
    factsKnown: true,
    termUnit: unit,
    formula: !facts
      ? `进账 ${paidActual}；应收多少这份记录里没有`
      : (unit === null
        ? `应收 ${due}（这份记录里没有记下当时的单价，只能给出总额）`
        : (shortfall > 0
          ? `应收 ${due}（${from.length} 块 × ${unit}）；实际进账 ${paidActual}，差 ${shortfall} 没进来`
          : `进账 ${paidActual} = 应收 ${due}（${from.length} 块 × ${unit}）`)),
    terms: [
      { what: '来自的地块', value: from.join('、') },
      { what: '块数 × 单价（记账时）', value: unit === null ? '这份记录里没有' : `${from.length} × ${unit}` },
    ],
    paidCells: from,
    alsoPaidCells: from.slice(),
    agrees: facts ? paidActual + shortfall === due : null,
    nowMortgaged: false, nowOwner: null, factsAmbiguous: false,
  };
}

function matchLandRent(line) {
  return line.match(/^(.+?) 停在 \((\d+),(\d+)\)：四邻 \((\d+),(\d+)\) 是 (.+?) 的地，付 (?:现金 (\d+)(?: \+ 存款 (\d+))?) = (\d+) 租金/);
}

/** 只数逐地实付，不重复计入停点合计或存款合计。续档只保留尾部账本，不能当整局。 */
export function rentRecap(g, player) {
  const { log, logIds, logSeq } = g;
  const complete = log.length === logSeq && logIds.length === log.length
    && logIds.every((id, i) => id === i + 1);
  const lots = new Map();
  let earned = 0, paid = 0;
  for (const line of log) {
    const m = matchLandRent(line);
    if (!m) continue;
    const actual = +m[7] + (m[8] ? +m[8] : 0);
    if (m[1] === player.name) paid += actual;
    if (m[6] === player.name) {
      const at = `(${m[4]},${m[5]})`;
      earned += actual;
      lots.set(at, (lots.get(at) || 0) + actual);
    }
  }
  let best = null;
  for (const [at, amount] of lots) {
    if (!best || amount > best.amount) best = { at, amount };
  }
  return { complete, earned, paid, best };
}

export function explainLine(g, line, id) {
  if (typeof line !== 'string') return null;
  /* T19 续：不是租金行就交给其它几个解释器（每一种都只认自己那种行的形状）。
   * 全都不认识 ⇒ 返回 null，界面就不给它加可点性——宁可不可点，也不做一个点了没内容的行。 */
  const snap0 = g.rentTrace && id !== undefined && id !== null ? g.rentTrace[id] : null;
  const other = explainIncome(g, line) || explainUpkeep(g, line) || explainBuy(g, line)
    || explainMortgage(g, line) || explainRedeem(g, line)
    || explainStopTotal(g, line, snap0) || explainCredit(g, line, snap0);
  if (other) return other;
  const m = matchLandRent(line);
  if (!m) return null;
  const payName = m[1], stopCol = +m[2], stopRow = +m[3], landCol = +m[4], landRow = +m[5];
  const ownerName = m[6];
  const cashShown = m[7] === undefined ? 0 : +m[7];
  const depositShown = m[8] === undefined ? 0 : +m[8];
  const paidShown = +m[9];
  const paidActual = cashShown + depositShown;

  /* 当时那一停的快照，写日志的那一刻存的（见 collectRentNow()）。
   * 为什么不在这里从牌面反推：抵押、换主、改常量都会让今天的牌面与当时那笔账不一致，
   * 而玩家问的是「当时为什么扣我这笔」。这里只用快照；没有快照的老行退回「这一行本身」。 */
  /* 先按 id 查（唯一）；没有 id 时退回按文本，但只在“这一行文本只对应一笔”时才用 ——
   * 否则如实说自己分辨不出，而不是随便挑一笔。 */
  let snap = null;
  let ambiguous = false;
  if (g.rentTrace) {
    if (id !== undefined && id !== null && g.rentTrace[id]) snap = g.rentTrace[id];
    else if (g.rentTrace[line]) snap = g.rentTrace[line];
    else {
      const hits = Object.values(g.rentTrace).filter((r) => r && r.line === line);
      if (hits.length === 1) snap = hits[0];
      else if (hits.length > 1) ambiguous = true;
    }
  }
  /* 没有事实就**如实说缺失**，不许拿「实付」冒充「应收」。
   * 旧存档（或手写行）没有这份快照：那时只知道日志上的实付，应收多少是未知的。
   * 第一版用 `paidShown` 兜底，于是刷新读档后同一笔账从「应收 282 / 缺口 82」变成
   * 「应收 200 / 缺口 0」—— 那不是解释，那是把账改写了一遍。 */
  const factsKnown = !!(snap && typeof snap.unit === 'number');
  const factsAmbiguous = ambiguous;
  const due = factsKnown ? snap.unit : null;
  const shortfall = factsKnown ? Math.max(0, due - paidActual) : null;
  const paidCells = snap && Array.isArray(snap.paidCells) ? snap.paidCells.slice() : null;

  const land = g.cells.find((c) => c.col === landCol && c.row === landRow);
  const nowOwner = land && land.owner !== null && land.owner !== undefined
    ? ((g.players.find((x) => x.id === land.owner) || {}).name ?? null)
    : null;

  /* 这一行记账时用的单价：只从快照读；没有快照就是 null（如实说缺失），
   * 绝不用今天的 `ECON.rent` 顶上——那会把昨天的账写成今天的价。 */
  const termUnit = factsKnown ? snap.unit : null;
  const terms = [
    factsKnown
      ? { what: '这一行应收（当时记下的单价）', value: due }
      : { what: '这一行应收：这份记录里没有（旧存档只留了付出去多少）', value: null },
    { what: `实付：现金 ${cashShown}${depositShown ? ` + 存款 ${depositShown}` : ''}`, value: paidActual },
  ];
  if (factsKnown && shortfall > 0) {
    terms.push({ what: '缺口（两本账都交出去了，缺口不追）', value: shortfall });
  }
  return {
    kind: 'rent',
    payer: payName, owner: ownerName,
    stop: `(${stopCol},${stopRow})`, land: `(${landCol},${landRow})`,
    due, paidActual, shortfall, factsKnown, factsAmbiguous, termUnit,
    bankrupted: factsKnown ? shortfall > 0 : null,
    cashShown, depositShown,
    formula: !factsKnown
      ? `这一行只留下了付出去的钱（实付 ${paidActual}）；应收多少这份记录里没有`
      : (shortfall > 0
        ? `应收 ${due}；他当时两本账合起来只有 ${paidActual}：按「不够就把两本账都交出去、缺口不追」，这一笔实付 ${paidActual}`
        : `实付 ${paidActual} = 应收 ${due}`),
    terms,
    // 「这一停真正付过钱的地」只取记录里的事实；没有记录就交回 null，界面据此说「不知道」。
    paidCells,
    alsoPaidCells: paidCells ? paidCells.filter((x) => x !== `(${landCol},${landRow})`) : null,
    nowMortgaged: !!(land && land.mortgaged),
    nowOwner,
    agrees: factsKnown ? paidActual + shortfall === due : null,
  };
}

export function endTurn(g) {
  collectRentNow(g);
  // §5.5 淘汰：轮到时直接跳过，不执行 T1–T7。座位保留在座位表里。
  let guard = 0;
  while (true) {
    g.active = (g.active + 1) % g.players.length;
    // 一天 = 座位表跑完一圈（engine.md §2.1），所以只有绕回第一位时天数 +1。
    if (g.active === 0) {
      g.day += 1;
      /* 天头只为**真的会打**的那一天印。绕回第 0 位时先把天数加了，才轮到下面的收束判定；
       * 所以走到最后一圈时 `g.day` 会是 `LAST_DAY + 1`，那一天没有发生。
       * 旧写法在这里无条件印，日志尾行就出现「—— 第 61 天 ——」（#4501 B，盲读者原话
       * 「我读不出第 61 天有没有发生什么」—— 确实什么也没发生，那是印出来的）。
       * 不把印天头挪到判定之后：判定还要读 `g.day`，而天头的位置决定了它在日志里的顺序。 */
      if (g.day <= LAST_DAY) pushLog(g, `—— 第 ${g.day} 天 ——`);
    }
    // 可以站人、且还没退出，就是下一位行动者；全员退出则原地停住。
    if (!g.players[g.active].bankrupt || guard++ >= g.players.length) break;
  }
  g.momentum = 0;
  g.pendingDir = null;
  g.pendingBuy = null;
  // 收束（§2.4 + §5.4 判定链）：存活目标组 ≤ 1 ⇒ 立即进 G2；
  // 否则天数 > 上限也进 G2。一人一队 ⇒ 存活座位数就是存活目标组数。
  if (aliveCount(g) <= 1 || g.day > LAST_DAY) g.phase = 'over';
  else g.phase = 'idle';
}

/** 胜负判定（engine.md §5.4 的判定链三行，从上到下，第一个给出结论的行就是答案）。
 *  第 1 行：存活目标组 ≤ 1 ⇒ 该组内全部未退出座位共享胜利；0 个存活 ⇒ 无胜者、平局。
 *  第 2 行：共同目标（本原型未配置，略）。
 *  第 3 行：资产最高者胜 → 并列比现金 → 仍并列则并列第一。
 *  已退出的座位不排名（§5.5）。 */
export function winner(g) {
  const ranked = g.players.map((p) => ({
    id: p.id,
    name: p.name,
    assets: assetsOf(g, p),
    cash: p.cash,
    bankrupt: !!p.bankrupt,  }));
  // §5.4 判定链第 1 行：存活目标组 ≤ 1。
  if (aliveCount(g) <= 1) {
    const survivors = ranked.filter((r) => !r.bankrupt);
    // 0 个存活 ⇒ 无胜者、平局（§2.4 第三行）。
    return { winners: survivors, tied: false, ranked, byLine: survivors.length ? 'survival' : 'none' };
  }
  // 第 3 行：资产比较。
  const alive = ranked.filter((r) => !r.bankrupt);
  const maxAssets = Math.max(...alive.map((r) => r.assets));
  let top = alive.filter((r) => r.assets === maxAssets);
  if (top.length > 1) {
    const maxCash = Math.max(...top.map((r) => r.cash));
    top = top.filter((r) => r.cash === maxCash);
  }
  return { winners: top, tied: top.length > 1, ranked, byLine: 'assets' };
}

/** 某个座位这一回合要付的维持费 = **未抵押**地块数 × `ECON.upkeepPerLand`。
 *
 *  为什么单独给一个函数（2026-11-27）：这条规则原来散在几处各自重算（引擎扣费一处、
 *  `main.js` 的「每回合净 X」一处、买地屏的「买下后每回合净增」一处、回本门槛一处）。
 *  改成「抵押中的地不计」时只改了引擎，于是同一屏上「净 +160（维持费 40×1）」与实际
 *  掷骰只加 200 打对台。只要口径再改一次，逐处补判断就会再漏一处 —— 所以把定义放在这里，
 *  屏上每一处都调它，引擎扣费也调它。
 *  `extra` = 「假设再加上 n 块未抵押的地」（买地屏用：买下后这块地是不抵押的）。 */
export function upkeepDue(g, p, extra = 0) {
  if (!(ECON.upkeepPerLand > 0)) return 0;
  const n = g.cells.filter((c) => c.owner === p.id && !c.mortgaged).length + extra;
  return n * ECON.upkeepPerLand;
}

/** 资产（engine.md §5.4）= 现金 + 存款 + 地产估值（购买价 + 已付建造费）− **抵押未清的债**。
 *  已破产退出的座位按 §5.5「退出者不排名」，资产记 0；其地产已在清算时归属清空。
 *
 *  2026-11-27 修（主人实测 seed 2 最后一回合）：原式不扣抵押债，而抵押会把 2,000 现金
 *  打进手上、地块又仍按全价计 ⇒ **每押一块，计分资产凭空 +2,000**（实测 before 16,000 →
 *  after 18,000）。于是「最后一回合按抵押键」是一招免费的加分，与「抵押有代价」直接矛盾。
 *  现在把「今天赎回这块地要付多少」当作负债扣掉（`unmortgageCost`，含已计的利息）。 */
export function assetsOf(g, p) {
  if (p.bankrupt) return 0;
  const lands = g.cells.filter((c) => c.owner === p.id);
  const land = lands.length * (ECON.landPrice + ECON.buildCost);
  const debt = lands.filter((c) => c.mortgaged)
    .reduce((s, c) => s + (unmortgageCost(g, c) || 0), 0);
  return p.cash + p.deposit + land - debt;
}

/** 对手的自动走法：不选方向时挑「前方优先」，买地只看「买得起就买」。 */
export function botPlan(g) {
  const p = g.players[g.active];
  if (g.pendingDir) {
    const pref = [p.facing, LEFT[p.facing], RIGHT[p.facing], BACK[p.facing]];
    const pick = pref.find((d) => g.pendingDir.includes(d)) || g.pendingDir[0];
    return { type: 'dir', dir: pick };
  }
  if (g.pendingBuy) {
    // 试玩的对手不要为了成交，把已经应付的停点租也花掉。付租仍由 endTurn 结算。
    if (g.roadCollapse && p.id === 'bot') {
      const funds = purchaseFunds(g, p);
      const rent = landingRent(g, p.seat);
      if (funds >= landValue() && funds - landValue() < rent) return { type: 'reserve-rent', rent };
    }
    const cheapest = g.pendingBuy[0];
    return { type: 'buy', cell: cheapest };
  }
  return { type: 'end' };
}