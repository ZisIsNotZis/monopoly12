// 由 .scratch/439/build-landfit.mjs 生成。不要手改。
//
// 这张表回答：**买下这块地，60 回合里能被对手停到四邻几次**（= 能收几次租）。
// 买下 4000、租 282/次 ⇒ 要回收 15 次。paysMedian < 15 的地就回不了本。
//
// 为什么不能用「四邻有几格路」代理：默认盘上 (2,2) 四邻有 2 格路，
// 但 150 局 × 60 天里对手一次都没停在那两格上 ⇒ 那 2 格路是**走不到的死邻**。
// 收租机会取决于走法分布，只能量。
//
// 测量臂：只买目标地、不再买别的、玩家现金垫不破产（否则玩家的破产会截断样本，
// 把「没机会收租」误读成「收不回本」）。每块地 200 局，取中位。
// 源数据 sha256: 0b83572adceec743

export const LAND_FIT = {
  "0,0": { nnRoad: 0, offered: 0 },
  "1,0": { nnRoad: 0, offered: 0 },
  "2,0": { nnRoad: 0, offered: 0 },
  "3,0": { nnRoad: 1, offered: 0 },
  "4,0": { nnRoad: 0, offered: 0 },
  "5,0": { nnRoad: 0, offered: 0 },
  "6,0": { nnRoad: 0, offered: 0 },
  "0,1": { nnRoad: 1, offered: 200, paysMedian: 29, paysP90: 29 },
  "1,1": { nnRoad: 0, offered: 0 },
  "2,1": { nnRoad: 1, offered: 0 },
  "4,1": { nnRoad: 2, offered: 0 },
  "5,1": { nnRoad: 0, offered: 0 },
  "6,1": { nnRoad: 0, offered: 0 },
  "1,2": { nnRoad: 2, offered: 159, paysMedian: 29, paysP90: 29 },
  "2,2": { nnRoad: 2, offered: 32, paysMedian: 0, paysP90: 1 },
  "5,2": { nnRoad: 2, offered: 18, paysMedian: 0, paysP90: 0 },
  "6,2": { nnRoad: 0, offered: 0 },
  "6,3": { nnRoad: 1, offered: 18, paysMedian: 0, paysP90: 0 },
  "1,4": { nnRoad: 3, offered: 144, paysMedian: 30, paysP90: 30 },
  "3,4": { nnRoad: 3, offered: 53, paysMedian: 0, paysP90: 0 },
  "5,4": { nnRoad: 2, offered: 18, paysMedian: 0, paysP90: 0 },
  "6,4": { nnRoad: 0, offered: 0 },
  "0,5": { nnRoad: 1, offered: 193, paysMedian: 30, paysP90: 30 },
  "1,5": { nnRoad: 0, offered: 0 },
  "2,5": { nnRoad: 1, offered: 0 },
  "3,5": { nnRoad: 0, offered: 0 },
  "4,5": { nnRoad: 1, offered: 0 },
  "5,5": { nnRoad: 0, offered: 0 },
  "6,5": { nnRoad: 0, offered: 0 },
  "0,6": { nnRoad: 0, offered: 0 },
  "1,6": { nnRoad: 0, offered: 0 },
  "2,6": { nnRoad: 0, offered: 0 },
  "3,6": { nnRoad: 0, offered: 0 },
  "4,6": { nnRoad: 0, offered: 0 },
  "5,6": { nnRoad: 0, offered: 0 },
  "6,6": { nnRoad: 0, offered: 0 },
};

export const LAND_FIT_SOURCE = { games: 200, days: 60, rent: 282, need: 15, sha256: '0b83572adceec743d5741f8c0a6828be2c76917301dae908ac8669398b31f417' };
