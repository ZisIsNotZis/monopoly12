// 盘面生成器：把 `maps.js`（由 maps.yaml 真实字段生成）变成一张可玩的格子布局。
//
// 为什么需要这一层（说清楚而不是装作是数据）：
//   maps.yaml 的 `预置` 每项都是 `待绑定: true`——它只说了「有几块什么种类的块」，
//   **没有任何一格坐标**。所以「哪一格是路」在规格里不存在，必须由程序推出来。
//   本文件就是这个推导，它是**生成器的解释**，不是规格事实；改这里的数字不会改变 maps.yaml。
//
// 推导只读四个真字段，每个参数都追到一个字段，不自编魔数：
//   · 尺寸{列,行}  → 网格大小（直接就是 BOARD.cols/rows）
//   · max_r       → 环的条数 k = max(1, ceil(maxR / 2))（径向距离越远，能画的环越多）
//   · 预置[road]  → 辐条（支路）条数 = 所有 road 块的 count 之和
//   · 初始局面{起始格,朝向} → 起点必须在路上，且朝向那一步也必须是路
//   带与带格数只参与校验（和必须 = 列×行），不参与布局：规格没说「带决定路从哪走」。
//
// 播种：同 seed ⇒ 逐格相同；换 seed ⇒ 不同。种子只影响「辐条从哪一格出发」，不影响字段推导。
//
// ── 2026-11-20（#422）试过换几何，已回退 ────────────────────────────────
// 试过两族替代几何，目标是把 15 张图的可走格数都拉进同一可玩带；两族都被读数否掉：
//   · 十字街区（每 stride 行/列一条街）：R/K 升到 58–80%，买地选项掉到 1.00–1.14，
//     几乎每个买地决策只剩一个选项 ⇒ 选择变假。
//   · 环距按目标密度缩：默认盘**方向决策从 2.00 次/局降到 0.00 次/局** ——
//     路太规整、永远自动转，而方向决策正是用户亲手验过的那条交互。
// 读数留在 `.scratch/422/`（sweep2 / newworld / scaledrings / rentgrid / robust）。
// ⇒ 几何保持 #291 原样；破产率那一层改从**租金**入手（见 tuning.js buildRent()）。

import { MAPS, MAPS_BY_ID } from './maps.js';
import { MAP_FIT } from './mapfit.js';

/** mulberry32：小、快、确定。只用来打散辐条位置。 */
function mulberry32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIRS = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };

/** 一条地图记录的真字段清单（单测拿它当“真的读过”的证据）。 */
export function mapSpec(mapId) {
  const m = MAPS_BY_ID[mapId];
  if (!m) throw new Error(`unknown map: ${mapId}`);
  return m;
}

export const MAP_IDS = MAPS.map((m) => m.id);

/**
 * 用地图真字段 + 种子生成一张布局。
 * 返回 { id, cols, rows, layout, start, startBot, roadCells, spec }。
 */
export function buildBoard(mapId, seed = 1) {
  const spec = mapSpec(mapId);
  const { cols, rows } = spec;
  const [ac, ar] = spec.anchor;
  const rnd = mulberry32(hashSeed(mapId, seed));

  const road = new Set();
  const ix = (c, r) => r * cols + c;
  const inside = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows;
  const put = (c, r) => { if (inside(c, r)) road.add(ix(c, r)); };
  const man = (c, r) => Math.abs(c - ac) + Math.abs(r - ar);

  // ① 环：以锚点为心，d = 0 / ringStep / … / maxR 的同心环。
  // **环距不再是 round(maxR/k) 的几何推导，而是按可玩性量出来的**（见 mapfit.js）：
  // 每张图对 step 候选集跑了 200 局真引擎模拟，挑出让两处决策都成立的那一档。
  // 这不是规格事实、也不是「真布局」：step 仍是生成器的参数，只是它现在由
  // 「这盘能不能支撑方向决策与买地决策」定，而不是由 maxR/环数 的算术定。
  // #422b 已证静态结构量代理不了走法（high-terrace 三岔口 5 却方向 0.00），所以只能量。
  const fit = MAP_FIT[mapId];
  const fallbackStep = Math.max(1, Math.round(spec.maxR / Math.max(1, Math.ceil(spec.maxR / 2))));
  const ringStep = fit && fit.usable ? fit.step : fallbackStep;
  const rings = [];
  for (let d = 0; d <= spec.maxR; d += ringStep) rings.push(d);
  if (rings[rings.length - 1] !== spec.maxR) rings.push(spec.maxR);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (rings.includes(man(c, r))) put(c, r);
    }
  }

  // ② 辐条：条数 = 预置里所有 road 块的 count 之和（真字段）。
  const spokes = spec.presets.filter((p) => p.kind === 'road').reduce((s, p) => s + p.count, 0);
  for (let s = 0; s < spokes; s++) {
    // 起点在锚点周围随机取一格，向外画一条短袖（长 = max(1, round(maxR/3))）。
    const angle = Math.floor(rnd() * 4);
    const d = DIRS[['东', '南', '西', '北'][angle]];
    let c = ac;
    let r = ar;
    const len = Math.max(1, Math.round(spec.maxR / 3));
    for (let i = 0; i < len; i++) {
      put(c, r);
      c += d[0];
      r += d[1];
      if (!inside(c, r)) break;
    }
  }

  // ③ 起点必须在路上，且朝向那一步也得是路（engine 首步就撞墙是布局缺陷）。
  const [sc, sr] = spec.start;
  put(sc, sr);
  const fd = DIRS[spec.facing] || DIRS['东'];
  if (inside(sc + fd[0], sr + fd[1])) put(sc + fd[0], sr + fd[1]);

  // ④ 对手落位：从起点沿朝向找到第一块还能站的路格（不同格）。
  let bc = sc + fd[0] * 2;
  let br = sr + fd[1] * 2;
  if (!inside(bc, br)) { bc = sc - fd[0]; br = sr - fd[1]; }
  if (inside(bc, br)) put(bc, br);

  // ④.5 环缺口：每条环上随机开一格，让 seed 真的影响布局。
  // 删后若路被切断（可达格数不是恰好少 1）就撤销 —— 宁可这个 seed 不开缺口，也不留飞地。
  for (const d of rings) {
    const ringCells = [];
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) if (man(c, r) === d) ringCells.push(ix(c, r));
    if (ringCells.length < 4) continue;
    const pick = ringCells[Math.floor(rnd() * ringCells.length)];
    // 不能删起点、起点朝向的第一格（否则开局第一步就撞墙）。
    if (pick === ix(sc, sr)) continue;
    if (pick === ix(sc + fd[0], sr + fd[1])) continue;
    if (!road.has(pick)) continue;
    const reachBefore = flood(cols, rows, ix(sc, sr), road).size;
    road.delete(pick);
    const reachAfter = flood(cols, rows, ix(sc, sr), road).size;
    // 只允许少掉被删的那一格；否则撤销（说明那是唯一通路）。
    if (reachAfter !== reachBefore - 1) road.add(pick);
  }
  // ⑤ 连通性：从起始格 BFS，所有路格必须可达；不可达的剔掉（宁可少路，不留飞地）。
  const reach = flood(cols, rows, ix(sc, sr), road);
  for (const cellIx of Array.from(road)) if (!reach.has(cellIx)) road.delete(cellIx);

  const layout = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) line += road.has(ix(c, r)) ? '.' : '#';
    layout.push(line);
  }

  return {
    id: mapId,
    cols,
    rows,
    layout,
    start: { col: sc, row: sr, facing: spec.facing },
    startBot: inRoad(road, cols, rows, bc, br) ? { col: bc, row: br, facing: spec.facing } : { col: sc, row: sr, facing: spec.facing },
    roadCells: road.size,
    spec,
  };
}

const inRoad = (road, cols, rows, c, r) => c >= 0 && r >= 0 && c < cols && r < rows && road.has(r * cols + c);

/** 四邻接 flood，返回可达格集合。 */
function flood(cols, rows, from, road) {
  const seen = new Set();
  if (!road.has(from)) return seen;
  const q = [from];
  seen.add(from);
  while (q.length) {
    const cur = q.pop();
    const c = cur % cols;
    const r = Math.floor(cur / cols);
    for (const [dc, dr] of Object.values(DIRS)) {
      const nc = c + dc, nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const nx = nr * cols + nc;
      if (road.has(nx) && !seen.has(nx)) { seen.add(nx); q.push(nx); }
    }
  }
  return seen;
}

/** 种子 → 32 位整数。地图 id 也参与，所以同 seed 不同地图不会撞成同一张盘。 */
export function hashSeed(mapId, seed) {
  let h = 2166136261 >>> 0;
  const s = `${mapId}#${seed}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
