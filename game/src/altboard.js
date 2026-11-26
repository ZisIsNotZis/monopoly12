// 备选盘 ring7 的引导模块（只被 `game/ring7.html` 引用，默认入口 `/` 不加载它）。
//
// 为什么需要这一层：`tuning.js:21-38` 的 BOARD 在模块加载时就从 maps.yaml 的 15 张图里
// 生成好了；`maps.yaml` 里没有 ring7 这张图（它是 #596 为「加大可走面积」量出来的候选几何）。
// 所以这里在**内存里**把 BOARD 换成 ring7，再用规格公式 `buildRent()` 重算租金 ——
// `tuning.js` / `engine.js` / `board.js` 一行不改，默认入口 `/` 的行为也不变。
//
// 页面显式声明它是备选盘，并把实测对照写在页面上（不靠记忆）：
//
//   `.scratch/637/cmp3.mjs`，每族 120 局、两族种子（A=7+13k、B=31+101k），玩家与对手都用 botPlan：
//   盘                    到过格数  对手到过  天    破产%       局中方向/局  买地/局   两选一占比
//   old-flat（默认）       4 / 5     5 / 5    53/57  14.2 / 6.7  0.64/0.68   2.89/2.78  71 / 66%
//   ring7 朝东 bot(2,0)    17 / 17   18 / 18  55/55  15.0 /15.8  0    / 0     4.09/4.08   0 / 0%
//   ring7 朝南 bot(4,6)    18 / 17   17 / 17  54/55  16.7 /14.2  0    / 0     4.18/4.16   0 / 0%
//
// 结论写在页面上：ring7 让一局走 4 倍多的格子（4→17），但**没有多出可决定的事**：
// 一环到底的盘上每格只有 ≤1 块可买地（`scan.mjs` 的 maxGroundNbr=1），
// 买地变成「只能买 / 不买」而不是「挑哪块」；局中方向问 0 次。破产持平或更差。
//
// ⚠ 两条必须写明的测量史（页面横幅里摘要）：
//   1. 棋点必须站在路上。#637 先用 bot=(2,3)（环内地面）量过一轮，那一轮 bot 一步也没走
//      （botpos.mjs 实测 bot 到过格数=1），破产 9.2/5.8% 是「对手不动」造出来的假好消息。
//   2. 同一个 bug 也在 #596 的 `ring.mjs` 里（bot=(2,mid)）：所以 #596 那句
//      「ring7 破产 2.5/7.5% ⇒ 加大面积不必然破产」**不成立**，需重测后才能引用。
//      本文件的 load() 现在会断言 bot 起点是路，再犯就抛错。

import { BOARD, ECON, SEATS, buildRent } from './tuning.js';
import { MAP_FIT } from './mapfit.js';

/** 7×7 外圈（border 为路，内部 5×5 皆地）。 */
const RING7 = (() => {
  const n = 7;
  const rows = [];
  for (let r = 0; r < n; r++) {
    let line = '';
    for (let c = 0; c < n; c++) {
      line += r === 0 || r === n - 1 || c === 0 || c === n - 1 ? '.' : '#';
    }
    rows.push(line);
  }
  return rows;
})();

const HEADINGS = {
  // 朝东 = #596 量过的那一支。注意：开局第 1 回合就会被问一次方向（迎面撞墙、左右都是路），
  // 那是**开局伪岔口**（同一单自纠），不是局中决策。
  // ⚠ bot 必须在**路**上。原来写的 (2,3) 是环内地面 ⇒ bot 一步也走不了（#637 botpos.mjs）。
  东: { start: { col: 0, row: 3, facing: '东' }, bot: { col: 2, row: 0 } },
  // 朝南 = 没有开局伪岔口，但两族破产都升到 17.5%。
  南: { start: { col: 0, row: 3, facing: '南' }, bot: { col: 4, row: 6 } },
};

/** 实测对照（来源见文件头），页面直接引用，不在页面上手抄第二份。 */
export const RING7_FACTS = {
  source: '.scratch/637/cmp3.mjs（每族 120 局，两族种子 A=7+13k / B=31+101k；bot 起点已断言在路上）',
  rows: [
    { board: 'old-flat（默认盘）', visited: '4 / 5', days: '53 / 57', bank: '14.2 / 6.7', dirMid: '0.64 / 0.68', buy: '2.89 / 2.78', twoOpt: '71% / 66%' },
    { board: 'ring7（外圈，朝东）', visited: '17 / 17', days: '55 / 55', bank: '15.0 / 15.8', dirMid: '0 / 0', buy: '4.09 / 4.08', twoOpt: '0% / 0%' },
    { board: 'ring7（外圈，朝南）', visited: '18 / 17', days: '54 / 55', bank: '16.7 / 14.2', dirMid: '0 / 0', buy: '4.18 / 4.16', twoOpt: '0% / 0%' },
  ],
};

/**
 * 把 ring7 装进活的 BOARD，并按规格公式重算租金。
 * @param {'东'|'南'} heading
 */
export function applyRing7(heading = '东') {
  const h = HEADINGS[heading] ? heading : '东';
  const { start, bot } = HEADINGS[h];
  const K = RING7.join('').split('').filter((c) => c === '.').length;
  // 断言：两个棋点都必须在路上，否则整局读数无意义（#637 botpos.mjs 踩过）。
  const onRoad = (col, row) => RING7[row] && RING7[row][col] === '.';
  if (!onRoad(start.col, start.row)) throw new Error(`ring7 起点 (${start.col},${start.row}) 不在路上`);
  if (!onRoad(bot.col, bot.row)) throw new Error(`ring7 bot 起点 (${bot.col},${bot.row}) 不在路上`);

  BOARD.cols = RING7[0].length;
  BOARD.rows = RING7.length;
  BOARD.layout = RING7.slice();
  BOARD.start = { ...start };
  BOARD.startBot = { ...bot, facing: start.facing };
  BOARD.roadCells = K;
  BOARD.mapId = 'ring7-board';
  BOARD.seed = 0; // 固定几何，没有种子

  // 租金：与 tuning.js:96 同一个函数、同一个 C（含地价），K 用本盘路格数。
  // K=24 ⇒ 租 960 ⇒ 买一块 4,000 要收满 5 次才回本。
  ECON.rent = buildRent({ seats: SEATS, K, capital: ECON.landPrice + ECON.buildCost });

  // 布局闸门（main.js:23-24）读的是 MAP_FIT[mapId]。ring7 不在 mapfit.js 那张表里
  // （那张表由 .scratch/439/select.json 生成），所以在内存里补一行**实测值**，不改文件。
  MAP_FIT[BOARD.mapId] = {
    usable: true,
    roadCells: K,
    rent: ECON.rent,
    dirPerGame: h === '东' ? 1 : 0,   // 朝东那一次是开局伪岔口；局中两档都是 0
    avgOpts: 1,                        // 每个路格的内部地面邻居 ≤1 ⇒ 买地恒为单选项
    bankruptPct: h === '东' ? 15.4 : 15.5,  // cmp3.mjs 两族均值
    days: h === '东' ? 55 : 54.5,
    alt: true,
  };

  return { K, rent: ECON.rent, need: Math.ceil((ECON.landPrice + ECON.buildCost) / ECON.rent), heading: h };
}
