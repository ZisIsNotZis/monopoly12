// Monopoly 12 —— 可玩最小原型的调参块。
//
// 这个文件是「临时值」的唯一住处。凡下面标了 TEMP 的，都是 MY12 尚未由用户裁定的
// 选择；改这一行即可切换，不要改别处。每个数字后面写了它的家（docs/REQUIREMENT/
// 下的出处），没有出处的才是本原型自己编的，也标了 PROTOTYPE。

import { buildBoard, MAP_IDS } from './board.js';

// 开局用哪张图、哪个种子。可用 URL 参数覆盖：?map=broken-shoal&seed=7
export const DEFAULT_MAP = 'old-flat';
export const DEFAULT_SEED = 1;

// ── 盘面：不再是手摆常量，由 maps.yaml 的真字段 + 种子生成 ────────────────
// 出处：`docs/REQUIREMENT/content/maps.yaml`（37650B `3a5168f24a36940c`，15 张图），
// 字段经 `game/tools/gen_maps.py` 搬成 `game/src/maps.js`，布局由 `game/src/board.js` 推导。
// 为什么不能直接读逐格：maps.yaml 的 `预置` 每项都是 `待绑定: true`，只写了
// 「有几块 road / ground / site」，**没有任何一格坐标**。所以「哪一格是路」是生成器的
// 解释，不是规格事实。要换真布局，先给 maps.yaml 加逐格布局键（或给块种加形状字段）。
//
// 开头手摆的 7×7（外圈一圈路 + 第 3 行横贯）已删除 —— 它不在 maps.yaml 的任何一张图里。
export const BOARD = (() => {
  const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
  const mapId = (params && params.get('map')) || DEFAULT_MAP;
  const rawSeed = Number((params && params.get('seed')) || DEFAULT_SEED);
  const seed = Number.isFinite(rawSeed) ? rawSeed : DEFAULT_SEED;
  const b = buildBoard(MAP_IDS.includes(mapId) ? mapId : DEFAULT_MAP, seed);
  return {
    // 尺寸与布局都来自地图真字段（`尺寸{列,行}`）+ 生成器。
    cols: b.cols,
    rows: b.rows,
    layout: b.layout,
    start: b.start,
    startBot: b.startBot,
    mapId: b.id,
    seed,
    roadCells: b.roadCells,
  };
})();

export const ECON = {
  // 初始现金 C0。出处：balance.md §3.4 表「初始现金 C0 = 12,000」。
  startCash: 12000,
  // 回合基本收入 b（T1.②）。出处：balance.md §3.4 表「回合基本收入 b = 200」。
  turnIncome: 200,
  // 地价 p0 推导的默认 P_land。出处：balance.md §2.4「A=4, L=6 ⇒ 1,000 × 1.5 × 2 = 3,000」。
  landPrice: 3000,
  // 建造费 p0·G，G=1。出处：balance.md §2.5「一格 1,000」。
  buildCost: 1000,
  // 收租 R。出处：balance.md §2.2「1×1、C=2,000、h=1：R = 0.8 × 2,000 / 4.8 = 333 次/收」。
  // 本原型把「买地」与「建造」合成一步（买下即建成 1×1），所以 C = 地价 + 建造费。
  // **不再写死 333**：333 是 balance.md:183 把 N_rent=4.80 代进去之后的数，而
  // N_rent（balance.md:160）= n·(n−1)·D·Adj²/K² 是**每张盘各算一次**的量。写死它之后，
  // 本原型（2 座位、旧盘面 R=13）上实测一栋楼一局被付 22 次，规格设计值是 4.8 次。
  // 实测：`.scratch/422/sweep2.mjs`（22.0 次/栋）、`.scratch/422/rentgrid.mjs`（租金扫描）。
  // 现在的取值见下方 buildRent()；rentOverride 只给实验与 URL 参数用。
  rentOverride: null,
  // 持有维持费（G05f/G05g；#794 起**默认 40 = 开**）。每个自己的回合开始时，按「已持有地块数 × 本值」
  // 扣现金；两本账都不够就走 declareBankrupt（复用现有破产链路，不改破产规则）。
  //
  // 为什么需要它：assetsOf = 现金 + 存款 + 地块数×4000 ⇒ 买地时现金 −4000、估值 +4000，
  // 资产不变；持有成本 0 ⇒ 买一块永远不会被踩到的地也不亏（G05e 实测：买死地 15/20 完全无差、零翻转）。
  //
  // 为什么是 40 不是 10/25（balance.md:309-315 的口径，.scratch/g05f-rules/delta-e.mjs）：
  // 真出口率 E 目标 [0.50,0.85]、Δ资产/C0 目标 [15%,50%]；现盘 E=0.062 / Δ=94%（两条都不过）。
  // upkeep=40 给出 E=0.678 / Δ=32%（族A）与 0.630 / 37%（族B），两族都过，且 0.67 是 §3.2 自带的保守值。
  // 同时买地决策的胜负翻转率 8.8% → 16.7%，决策点里的「无差」从 16 个降到 1 个。
  //
  // 默认 40（#794 裁定）：默认 0 时 E=0.062 / Δ=93.8%，落在 balance.md §3.2 的
  // E∈[0.50,0.85]、Δ∈[+15%,+50%] 之外 —— 这是规格缺陷，不是手感偏好。开 40 才合规。
  // 关门前的检查（#794 门，.scratch/794/gate-short.mjs）：upkeep=40 时 20 天内的短局 8/40，
  // 逐例都是「对手现金被抽薄 → 踩到你的地 → 付不出 282 租金」，**零例**是第 1–2 天被维持费
  // 本身付死（『付不出维持费』日志 0 条）⇒ 不是开局即死。
  // 关时仍与改动前逐字节相同（.scratch/794 identical，40 种子逐回合 + 日志 sha16）。
  // 回退：把本值改回 0 即可，不需要删 engine.js 那段（`if (ECON.upkeepPerLand > 0)` 会整段短路且不写日志）。
  upkeepPerLand: 40,
};

/**
 * 收租单价 R：按 balance.md:160 + :169 从**本盘的参数**推，不是一个常数。
 *
 *   N_rent = n·(n−1)·D·Adj² / K²          （balance.md:160，K = 参与混合的格数）
 *   R      = r₀ · C · h^0.5 · i(t)/100 / N_rent   （balance.md:169，本原型 h=1、i=1）
 *
 * 各项在本原型里的取值与理由：
 *   n    = 座位数（本原型 players 长度，现 2）
 *   D    = 60（balance.md:71 默认天数）
 *   Adj  = 4（engine.md:43 地面块 = 1×1 ⇒ 四邻四格）
 *   C    = 地价 + 建造费（本原型把买与建合成一步；balance.md:170 说资本化基数含地价）
 *   K    = **可通行格数 R**，不是列×行。理由：balance.md:155 把 1/K 当「落在任一特定格的
 *          稳态概率」，而 engine.md:43 规定地面/建筑/虚空/事件块**不可通行** ⇒
 *          角色只会在路面格上，能落到的特定格只有 R 个。用列×行会把不可走的地块
 *          也算进混合空间，让 N_rent 偏小、租金偏大。
 *
 * 拿规格的默认值回代自检：n=4、K=49（那里是全道路的理想图）⇒ N_rent 4.80 ⇒ 租金 667。
 * **不是 333** —— balance.md:183 的 333 用的是 C=2,000（纯建造费，不含地价），
 * 而 :170 明写资本化基数含地价。本原型 C = 3,000+1,000 = 4,000。两者差的就是这个。
 * 这条差异我保留原样、不替规格选一边：buildRent 同时给出两个数，选哪个由调用方传 capital。
 */
function nRentExpectation(seats, K) {
  return (seats * (seats - 1) * 60 * 16) / (K * K);
}

export function buildRent({ seats, K, capital, r0 = 0.8 }) {
  const n = nRentExpectation(seats, K);
  return Math.max(1, Math.round((r0 * capital) / n));
}

/** 本原型固定 2 个座位（tuning.js 只建 you/bot）。座位数改了这里也要改。 */
export const SEATS = 2;

// 把租金落到 ECON.rent 上：两本账（C 含地价 / C 只算建造费）都算出来，默认取**含地价**那个
// （balance.md:170「资本化基数含地价」是明文，:183 的 2,000 是建造费口径的旧例）。
// 用 URL ?rent=<n> 可以临时覆盖，只对当场那一次生效（实验用，不进默认）。
const RENT_CAPITAL = ECON.landPrice + ECON.buildCost;
const RENT_FROM_SPEC = buildRent({ seats: SEATS, K: BOARD.roadCells, capital: RENT_CAPITAL });
export const RENT_FROM_SPEC_INFO = {
  seats: SEATS,
  roadCells: BOARD.roadCells,
  capital: RENT_CAPITAL,
  nRent: nRentExpectation(SEATS, BOARD.roadCells),
  rent: RENT_FROM_SPEC,
  // 同一盘、同一座位数，只把 C 换成纯建造费（balance.md:183 的口径）
  rentBuildOnly: buildRent({ seats: SEATS, K: BOARD.roadCells, capital: ECON.buildCost }),
};
// #1038：`?rent=` 是否生效要单独记下来。它是**改规则**的实验开关（收租单价），
// 在同一条判据下与 `?onlycontent=` 同类：拿它玩出来的局不能写进默认入口的槽 ——
// 否则一次实验就把玩家按正常租金攒的进度顶掉，而房租已经不是一个数了。
export const RENT_OVERRIDE = (() => {
  if (typeof location === 'undefined') return null;
  const q = new URLSearchParams(location.search).get('rent');
  const n = Number(q);
  return q !== null && Number.isFinite(n) && n > 0 ? Math.round(n) : null;
})();
ECON.rent = (() => {
  if (typeof ECON.rentOverride === 'number') return ECON.rentOverride;
  if (RENT_OVERRIDE !== null) return RENT_OVERRIDE;
  return RENT_FROM_SPEC;
})();

export const RULES = {
  // ── 临时值 1/2：步行载具的骰子数 ────────────────────────────────────────
  // 这一条是**未裁定的争议**：balance.md:78 / :363 与 vehicles.yaml:14 说步行 2 骰，
  // divination-conditions.yaml:124 / :141 按 1 骰写。本原型**不替用户选**，只把值放这里：
  // 改成 1 或 2 即可切换，其余代码按这个常量走。
  // 出处（本原型取 2）：balance.md §3.4 表「步行载具骰子数 = 2」。
  walkDice: 2,

  // ── 临时值 2/2：动量 = 点数和（不是取最大、不是取差） ─────────────────────
  // 出处：engine.md §4.1「动量 = 全部骰子点数之和」。这一条**不是**争议项，
  // 放这里只是因为它和 walkDice 相邻。
  momentumIsSum: true,

  // ── #1014：推挤（GOAL「一切皆为块」的定义性动词）──────────────────────────
  // 这一条**不是**规格争议项，是原型开关：默认关 ⇒ 盘上没有内容、step() 里那段整段短路，
  // 行为与改动前逐字节相同（.scratch/1014 用同种子逐回合快照验）。
  // 打开（`?push=1`）时盘上按确定规则撒「货」，角色进入有货的格子会把货推到身后那一格。
  pushable: false,
  // 只撒货、不推（负对照臂用）：以「同样的盘面、差一个动词」隔离出推挤本身的影响。
  // 默认 false，且默认盘（不带 URL 参数）两者都为 false ⇒ 盘上无内容。
  contentSeed: false,
  // 撒货步长：按 cells 下标顺序，每隔 pushStride 个**路面格**放一块（座位格跳过）。
  // 固定 stride 而非随机：内容位置必须是种子的确定函数，否则「同种子可复现」这条已签收的
  // 性质（#G13）就破了。
  pushStride: 4,

  // ── #1041：合成（GOAL「合成会改变“它是什么”，不一定变强」）─────────────────
  // 默认关 ⇒ step() 的合成段整段不跑、盘上不撒材料、日志一字不写，与改前逐字节相同。
  // `?merge=1` 打开：盘上撒「货」与「木」两种材料，角色走完一步后四邻里的配方对会合成。
  merge: false,

  // ── #1391：挖（GOAL「虚空可以被挖成路或地」）────────────────────────────────
  // 默认关 ⇒ 盘上不生成虚空格、不渲染挖按钮、不写日志，默认盘逐字节不变。
  // `?dig=1` 打开：在同一张图同一个种子上，把**按格子下标确定性挑出来**的几块地面
  // 变成虚空块（不可通行、可被挖成路面）。这是**试验盘**，不是世界参数：
  // board.js 的布局生成与 mapfit.js 的 step 都不动，默认盘的几何一个字节不改。
  dig: false,
  // 虚空格个数。挑法见 engine.js 的 `seedVoids()`（与 pushStride 同一套「按格下标确定性」纪律，
  // 否则「同种子可复现」这条已签收的性质就破了）。
  voidCount: 3,
};

// 挖地费（真出口，不进资产估值）。出处：balance.md:263「挖地费 p0/2 = 500」，
// 推导同处「挖出的是空路（可通行、不可登记），价值 = 一格地的一半」。
// 不是我编的数；改它等于改平衡，属用户决定。
ECON.digCost = 500;

// ── 本原型**故意不做**的机制（每一处都对应一个未裁定项，绕开而不是替用户选）──
// 占卜两窗口 / 按带抽宿主：整个占卜系统不实现（docs 里的 W1/W4 占卜效果不入本原型）。
// engine.md:272「抵押与改装没有内容条目引用」：抵押、赎回、改装三个动词不实现。
// 于是本原型里没有任何一格会产生「借/还/换载具」的决策点 —— 这是绕开，不是裁决。
// 2026-11 起「破产」已实现（engine.md §5.4 / J10 / §5.5），所以不在这个清单里了：
// 两本账不够付强制付款 ⇒ 两本账全给债主、宣布破产、地产清空、轮到它跳过；
// 只剩一组存活 ⇒ 立即收束（判定链第 1 行）。实测破产率 1.5%（买地打法）/ 0%（不买），
// 平均终局天数 60.5 ⇒ 路径通了但很少触发，属数值现状，不是没实现。
export const OMITTED = ['占卜', '抵押', '赎回', '改装', '合成', '拍卖', '卡牌', '状态'];

// #1014：`?push=1` 打开推挤（URL 可覆盖上面的默认；不带参数时默认值不变）。
if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search).get('push');
  if (q === '1') { RULES.pushable = true; }
  if (q === '0') { RULES.pushable = false; }
  // ?seedcontent=1 / onlycontent=1：只撒货不推（对照臂）。onlycontent 隐式开撒货、关推挤。
  const sc = new URLSearchParams(location.search).get('seedcontent');
  if (sc === '1') RULES.contentSeed = true;
  const oc = new URLSearchParams(location.search).get('onlycontent');
  if (oc === '1') { RULES.contentSeed = true; RULES.pushable = false; }
  // #1041：`?merge=1` 打开合成（默认关；不带参数时默认值不变）。
  const mg = new URLSearchParams(location.search).get('merge');
  if (mg === '1') RULES.merge = true;
  if (mg === '0') RULES.merge = false;
  // #1391：`?dig=1` 打开挖的试验盘（默认关；不带参数时默认值不变）。
  const dg = new URLSearchParams(location.search).get('dig');
  if (dg === '1') RULES.dig = true;
  if (dg === '0') RULES.dig = false;
}

/* ── #1029：实际支持的模式清单与「它算不算一段进度」────────────────────────
 * 这张表是从下面的解析点机械抄来的（不许凭记忆加行）：
 *   ?map= / ?seed=      → tuning.js:23-25   换盘几何与种子
 *   ?rent=              → tuning.js:128-131 覆盖收租单价
 *   ?push= / ?seedcontent= / ?onlycontent= → 上面这一段
 *   ?facing=            → main-ring7.js:15（另一个入口 ring7.html，不写盘）
 * 判据（上级写死）：一个模式是否改 cells[].content / day / 账本 —— 改则算进度，
 * 算进度的必须有自己的槽；不算进度的必须完全不写盘、且不读默认槽。
 */
// 试玩固定默认地图、种子 5，不与已有实验叠加。
export const ROAD_COLLAPSE_TRIAL = typeof location !== 'undefined'
  && new URLSearchParams(location.search).get('trial') === 'road-collapse'
  && BOARD.mapId === DEFAULT_MAP && BOARD.seed === 5
  && !RULES.pushable && !RULES.contentSeed && !RULES.merge && !RULES.dig && RENT_OVERRIDE === null;

export const MODES = {
  'road-collapse': { saves: false, why: '一次性塌路试玩；刷新从头开始，不读写任何槽' },
  // 算进度：有自己的内容块/天数/账本，靠自己在攒的局。
  default: { saves: true, why: '默认入口：规则关、盘上无货；天数与账本在攒' },
  push: { saves: true, why: '?push=1：规则开、盘上有货、推过的位置也会变；天数与账本在攒' },
  // 不算进度：棋盘与规则都跟默认入口一样？不 —— 它撒了货，盘面不同。但它**不是一段可玩的局**：
  // 它是量「有货但不推」这个对照臂用的盘。所以：不落盘、也不读默认档（否则会反向覆盖默认档）。
  // 两个参数等价（都只撒货、不推），所以共用一个桶名；反正这个桶不落盘。
  onlycontent: { saves: false, why: '?onlycontent=1 / ?seedcontent=1：对照臂，只撒货不推，不当作可保留的进度' },
  seedcontent: { saves: false, why: '同上（只撒货的另一种写法）' },
  // 算进度，但**不是默认入口那份进度**：租金被改成另一个数，天数/账本/地都在攒，
  // 所以给它自己的桶（按租金值分），而不是并进默认槽、也不是完全不存。
  rent: { saves: true, ownBucket: true, why: '?rent=<n>：收租单价被改，局仍是一段可玩的进度' },
  merge: { saves: true, why: '?merge=1：合成开着、材料会变块种；天数与账本在攒 ⇒ 算进度，单独成桶' },
  // #1391：挖的试验盘是**另一张盘**（盘上多了虚空格，挖出来的路面会留在盘上）。
  // 单独成桶，否则「打开挖试一下」会拿一份 0 虚空格的局面覆盖玩家正在玩的默认局。
  dig: { saves: true, why: '?dig=1：试验盘带虚空格、挖出的路面留在盘上；天数与账本在攒 ⇒ 单独成桶' },
};

/** 当前这一页属于哪个模式。默认盘（不带参数）恒为 'default'。 */
export const modeOf = () => {
  if (ROAD_COLLAPSE_TRIAL) return 'road-collapse';
  if (RULES.merge) return 'merge';
  if (RULES.dig) return 'dig';
  if (RULES.pushable) return 'push';
  if (RULES.contentSeed) return RULES.pushable ? 'push' : 'onlycontent';
  if (RENT_OVERRIDE !== null) return 'rent';
  return 'default';
};

/** 这一页要不要读写存档。只有 MODES 里 saves:true 的模式才碰 localStorage。 */
export const modeSaves = () => !!(MODES[modeOf()] && MODES[modeOf()].saves);
