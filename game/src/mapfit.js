// 由 game/tools/gen_mapfit.py 从 .scratch/439/select.json 生成。不要手改。
//
// 这张表回答一个问题：**哪张图的布局能支撑两处决策，哪张不能**。
// 判据来自走法读数（真引擎 + 真骰），不是静态结构量 —— #422b 已证 high-terrace
// 三岔口=5 与 old-flat 相同、方向决策却是 0.00/局（岔口在动量用完之后）。
//
// 每档 200 局，定种子 42，租金按本盘 roadCells 重算；判据：
//   方向/局 ≥ 1 ｜ 均选项 ≥ 1.45 ｜ 破产 ≤ 15% ｜ 天数 ≥ 50
//
// 关键：这里只有 step 与「是否合格」两个结论，**不是逐格坐标**。
// maps.yaml 的预置项全是 `待绑定: true`，规格里没有「哪一格是路」；
// 这个 step 仍然是生成器的参数，只不过它是按可玩性量出来挑的。

export const FIT_SOURCE = { size: 27757, sha256: 'b53c4ce5e0dc4c55478527108be5a4f27b9ecbe4373d5efcbb39cf69dce75056', gamesPerStep: 200 };

export const MAP_FIT = {
  "old-flat": { usable: true, step: 2, roadCells: 13, rent: 282, dirPerGame: 2, avgOpts: 1.49, bankruptPct: 11.5, days: 57.2 }, 
  "high-terrace": { usable: false, bestStep: 1, roadCells: 42, rent: 2940, dirPerGame: 7.92, avgOpts: 1, bankruptPct: 100, days: 13.8, failedOn: ["opts", "bank", "days"] }, 
  "broken-shoal": { usable: true, step: 5, roadCells: 7, rent: 82, dirPerGame: 2, avgOpts: 1.5, bankruptPct: 0, days: 60 }, 
  "curling-lane": { usable: false, bestStep: 1, roadCells: 41, rent: 2802, dirPerGame: 5.68, avgOpts: 1.23, bankruptPct: 93.5, days: 12.0, failedOn: ["opts", "bank", "days"] }, 
  "flat-ford": { usable: true, step: 3, roadCells: 6, rent: 60, dirPerGame: 2, avgOpts: 1.75, bankruptPct: 0, days: 60 }, 
  "grid-town": { usable: false, bestStep: 1, roadCells: 56, rent: 5227, dirPerGame: 6.42, avgOpts: 1, bankruptPct: 99.5, days: 8.8, failedOn: ["opts", "bank", "days"] }, 
  "bent-gate": { usable: true, step: 3, roadCells: 5, rent: 42, dirPerGame: 2, avgOpts: 1.99, bankruptPct: 0, days: 60 }, 
  "gear-valley": { usable: false, bestStep: 1, roadCells: 72, rent: 8640, dirPerGame: 4.73, avgOpts: 1.28, bankruptPct: 100, days: 7.5, failedOn: ["opts", "bank", "days"] }, 
  "tide-bridge": { usable: false, bestStep: 1, roadCells: 73, rent: 8882, dirPerGame: 6.2, avgOpts: 1, bankruptPct: 99, days: 5.8, failedOn: ["opts", "bank", "days"] }, 
  "rust-dock": { usable: true, step: 3, roadCells: 15, rent: 375, dirPerGame: 2, avgOpts: 2.2, bankruptPct: 4, days: 57.7 }, 
  "cut-gate": { usable: false, bestStep: 1, roadCells: 90, rent: 13500, dirPerGame: 2.29, avgOpts: 1, bankruptPct: 100, days: 2.4, failedOn: ["opts", "bank", "days"] }, 
  "high-cave": { usable: true, step: 2, roadCells: 10, rent: 167, dirPerGame: 4, avgOpts: 1.75, bankruptPct: 0, days: 60 }, 
  "south-shoal": { usable: false, bestStep: 1, roadCells: 87, rent: 12615, dirPerGame: 3.29, avgOpts: 1, bankruptPct: 100, days: 6.4, failedOn: ["opts", "bank", "days"] }, 
  "crooked-town": { usable: false, bestStep: 1, roadCells: 90, rent: 13500, dirPerGame: 4.01, avgOpts: 1, bankruptPct: 100, days: 4.0, failedOn: ["opts", "bank", "days"] }, 
  "old-harbor": { usable: true, step: 2, roadCells: 10, rent: 167, dirPerGame: 2, avgOpts: 2.0, bankruptPct: 0, days: 60 }, 
};

export const DEFAULT_USABLE = MAP_FIT['old-flat'].usable;
