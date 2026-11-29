// 局档：检查点写入 / 恢复 / 损坏兜底。
//
// 为什么有这个文件（docs/IMPLEMENTATION.md §1 H2）：
//   H2 是**构建闸门**——任意时刻刷新/崩溃，重开要恢复到「不早于最后一个检查点」的状态
//   且能继续玩，损失上界 = 一个未完成的结算条目。#560 实测本原型零 localStorage ⇒ 刷新
//   整局蒸发，H2 当时是 FAIL。
//
// 三条机制上的约束（改这个文件前先读 IMPLEMENTATION.md §2.2/§2.3）：
//   1. **写盘点只有一个**：本文件的 checkpoint()。别在渲染/引擎别处写盘。
//   2. **只在检查点边界写**：phase 为 'idle'（回合开始）或 'decide'（买地决策点）。
//      走得正欢的 'moving' 不写 —— 那样等于每一步都写，违反 §2.2「结算条目中途不写」。
//   3. **原子提交**：先写影子键（带校验和），再提交到当前键，上一份留作 prev。
//      任何时刻至少有一份能过校验；两份都坏 ⇒ 如实说「读不出，已重新开局」，不白屏。
//
// 不入档的东西：派生量（可通行格集合、候选方向、地块数）—— IMPLEMENTATION.md:73。
import { BOARD, RULES, modeOf, modeSaves, RENT_OVERRIDE } from './tuning.js';
// #1048：旧档归属要读「块种类」，配方表只能有一个来源 ⇒ 直接用引擎那张表。
// 不在这里抄第二份：抄一份就迟早与引擎分家（#1041 的教训：预判与结果必须是同一个字符串来源）。
import { MERGE_RECIPES } from './engine.js';

// 按盘分槽：一份局档就是一个盘的局。不分槽的话，去看一眼 /ring7.html 就会用那张盘的
// 局面盖掉默认盘正在玩的局，而 restore() 返回 otherMap 时又会跟玩家说「回那张图还能
// 接着玩」—— 两句里必有一句是谎。分槽后每张图的进度各自独立，两个入口都不会踩对方。
// 槽名带 seed：同一张图换个种子就是另一张盘（`?map=old-flat&seed=7`），布局逐格不同。
// 不带 seed 的话，换种子打开会把旧种子的局读到新几何上——格子数一样、校验能过、
// 但桩子会站在墙里（这类错只有靠“槽名带种子”从根上避开）。
//
// #1029：槽名还必须带**模式位**（默认入口 / 推挤试验入口）。改前槽名只有「盘 + 种子」，
// 于是同一个盘同一个种子下，试验入口写的档与默认入口写的档是**同一个键** ——
// 实测（用户报告 + 本单 C3-N1 复现）：默认入口 0 块内容的档，逛一次 `?push=1` 再回来，
// 变成 3 块内容，而规则仍是关的（读到一份「不属于这个模式的局面」）。
// 模式位进槽名之后，两个模式各写各的键，谁也不会覆盖谁；同一模式内多次进出仍是同一个键，
// 所以「进试验 → 回默认 → 再进试验」各自都回到自己那份。
// #1029 追补：模式名与「算不算进度」都从 tuning.js 的 MODES 表取，不在这里另判一遍 ——
// 之前只看 pushable，于是 `?onlycontent=1`（撒货但不推）落到 default 槽：一个临时对照盘
// 能读到、也能写下默认入口的进度（反向覆盖）。现在它明确不是一段进度。
const mode = () => modeOf();
// 桶名由「模式」+「规则覆盖」组合而成，而不是二选一：`?push=1&rent=100` 既不是普通推挤局
// （租金不同），也不是 `?rent=100`（推挤开着、盘上有货）—— 任何一个维度不同就必须分开，
// 否则那一局会把另一个维度下的进度覆盖掉。
// #1041 追补：`?merge=1` 也是一个维度 —— 它有自己的撒料与配方，`?push=1&merge=1`
// 与单纯的 `?merge=1` 是两个不同的盘。所以桶名按**所有生效维度**拼接，而不是取一个模式名：
//   default / push / merge / push+merge … 再叠 +rent<n>。
// 全部关掉时正好回到 `default`（与 #1029 已签的槽名一致，不破坏已存盘的玩家）。
const bucket = () => {
  // 不落盘的模式：桶名只用于诊断（keys() 报告用），写成它自己的名字而不是冒充 default ——
  // 否则日志/回执里会出现「槽 m12.save:...:default」的假象，让人以为它读写了默认档。
  if (!modeSaves()) return modeOf();
  const parts = [];
  if (RULES.pushable) parts.push('push');
  if (RULES.merge) parts.push('merge');
  // #1391：挖的试验盘也是**另一个盘**（有虚空格、挖出来的路面会留在盘上）。
  // 漏了这一行会让 `?dig=1` 落回 `default` 桶：实测（`.scratch/1391/probe/reversible.mjs`）
  // 一次打开就把默认桶写成 `...default.prev`、字节全变 —— 玩家默认局的进度被一次试验覆盖。
  // 这条是「可逆性」判据 §1.4 的现场：先红了才补上。
  if (RULES.dig) parts.push('dig');
  const base = parts.length ? parts.join('+') : 'default';
  return RENT_OVERRIDE === null ? base : `${base}+rent${RENT_OVERRIDE}`;
};
const slotOfBucket = (name) => `m12.save:${BOARD.mapId}:${BOARD.seed}:${name}`;
const slot = () => slotOfBucket(bucket());
// 改前的槽（无模式位）。只在一次性迁移时读，**永不写**（不破坏玩家旧进度）。
const LEGACY = () => `m12.save:${BOARD.mapId}:${BOARD.seed}`;
// #1048：迁移标记**按目标槽**记账，不再是全局一个布尔。
// 旧形状（`${LEGACY()}.migrated` 一个布尔）正是「第一个打开的实验入口抢走归属」的病根：
// `?push=1&rent=100` 打开一次就把标记立住，`?push=1` 从此再也迁不到。
// 旧标记不被新规则信任（也不删 —— 它可能指着一个真实存在的槽）；新规则每次按旧档字节重算。
const MIGRATED = (target) => `${LEGACY()}.migrated:${target}`;
const KEY = () => slot();
const PREV = () => slot() + '.prev';
const SHADOW = () => slot() + '.next';
const SCHEMA = 'm12.save/1';
// #712：8 → 14。G03 之后一个回合最多 11 行，8 行会把同一回合的「回合收入」截掉 ——
// 刷新读档后玩家就只剩半截因果链。与 main.js 的 LOG_SHOWN 保持同值。
const LOG_KEEP = 14;

// 可存盘的阶段只有两类检查点（IMPLEMENTATION.md §2.2 阶段边界 / 决策点）。
// 'over' 也不算：把结算态存下来，刷新后只能看上一局结果 —— 判据 N3 明令不许。
const PHASES = new Set(['idle', 'decide']);

/** FNV-1a 32 位；只用来抓「写了一半 / 被手改」这类损坏，不做安全用途。 */
function sum(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** 存档后端：浏览器用 localStorage；node 测试用桩；两者都没有就关闭存盘（不抛）。 */
function backend() {
  // #1029 追补：不算进度的模式（对照臂）一律不碰存档 —— 既不读默认档，也不写任何槽。
  // 返回 null 就会让 restore() 报 none、checkpoint() 直接返回 false。
  if (!modeSaves()) return null;
  try {
    const ls = globalThis.localStorage;
    if (ls && typeof ls.getItem === 'function') return ls;
  } catch (_) { /* 隐私模式下 localStorage 可能抛 —— 降级成不存盘 */ }
  return null;
}

const idx = (col, row) => row * BOARD.cols + col;
const idOf = (col, row) => `${col},${row}`;

/** 快照：只收事实，不收派生量。 */
export function snapshot(g) {
  return {
    schema: SCHEMA,
    mapId: BOARD.mapId,
    // 种子的两个作用要分开看（#G13 之前这两句混成了一维）：
    //   a) 盘面几何：`?seed=` 已经能换（tuning.js:23-25），几何逐格不同；
    //   b) **棋局可复现**：一直到 #G13 之前这一半是假的 —— 骰子走 Math.random，
    //      同种子两次开局第 0 回合就分叉（.scratch/g13-seed/BASELINE.md）。
    //      现在骰子从 g.rng（种子初始化的流）取，流位置存进下面的 rng 字段。
    // 存档不带种子就没法判定“这条局是不是这张盘上的”。
    seed: BOARD.seed,
    day: g.day,
    turn: g.turn,
    active: g.active,
    phase: g.phase, // 只可能是 idle / decide（checkpoint() 已拦掉其余阶段）
    momentum: g.momentum,
    lastRoll: g.lastRoll ? g.lastRoll.slice() : null,
    // #1014：路面上的可搬内容与推挤计数也必须入档 —— 否则刷新后货回到初始位置、
    // 而角色已在别处，等于凭空搬了一次。默认盘（无内容、计数 0）下多出的两个键
    // 不改变任何已有判据（H2 存读两侧用同一份代码，逐字段比对仍相等）。
    // #1391：`kind` 也必须入档 —— 改前格种类是种子 + 布局的纯函数（不入档也不会错），
    // 挖之后不再是：一块虚空可能已变成路面。不带它，刷新就把挖开的格子重新变回虚空，
    // 而现金已经扣了（玩家白白付了 500）。只在**有挖**的局写这个字段：
    // 默认盘（没有挖这个动词）写出的档与改前逐字节相同。
    cells: g.cells.map((c) => (RULES.dig
      ? { owner: c.owner, built: !!c.built, content: c.content || null, kind: c.kind }
      : { owner: c.owner, built: !!c.built, content: c.content || null })),
    ...(RULES.dig ? { dugCount: g.dugCount || 0 } : {}),
    pushCount: g.pushCount || 0,
    pushBlocked: g.pushBlocked || 0,
    // 撞墙岔口一局问了几次（上限 `FORK_MAX_PER_GAME`）。必须入档：不进的话刷新一次就能
    // 多问几次，而「同一回合最多一次、一局最多两次」正是这条规则不扰民的部分。
    // 老档没有这个键 ⇒ 读回成 0（等于「这一局还没问过」），与旧行为一致。
    forkAsks: g.forkAsks || 0,
    players: g.players.map((p) => ({
      // wallHits 也要存（#G13 量 C4 时跑出来的）：IMPLEMENTATION.md §3.1 要的是
      // 「从任一检查点继续，后续检查点**逐字节**相同」。漏了它，从检查点恢复后
      // 该座位下一次撞墙会被当成「第 1 次」（不清零），与从零重跑不同。
      // 对玩法的实际影响很低（rollDice 会把 wallHits 清零），但逐字节比对时会红 ——
      // 这是「读档后看不出异常、回放却对不上」的典型形态，所以补上。
      id: p.id, cash: p.cash, deposit: p.deposit, seat: p.seat,
      facing: p.facing, wallHits: p.wallHits || 0, bankrupt: !!p.bankrupt,
    })),
    // 随机流的位置必须入档（IMPLEMENTATION.md §3.1「从任一检查点继续，后续检查点逐字节相同」）。
    // 不带它的话，从检查点恢复会从流的开头重新取，第 11 回合起必然分叉 ——
    // 这类错在「能读回、能继续玩」上是绿的，只在逐字节比对下才红（负对照 M2 钉的就是它）。
    rng: { algo: g.rng.algo, seed: g.rng.seed, state: g.rng.state },
    pendingDir: g.pendingDir ? g.pendingDir.slice() : null,
    pendingBuy: g.pendingBuy ? g.pendingBuy.map((c) => idOf(c.col, c.row)) : null,
    log: g.log.slice(-LOG_KEEP),
    /* 与 log 一一对应的行 id（T19：同文本的两笔交易必须分开）。老存档没有这个字段，
     * 读回来就是“只有文本、没有身份”，解释器会如实说自己分辨不出，而不是随便挑一笔。 */
    /* 形状与 log 一致：永远给数组。第一版在空表时写了 null，读回来变成 []，
     * 于是 H2 的逐字段比对报 logIds: null -> []，存档自检把这件事当成“读档后不一样”。 */
    logIds: (Array.isArray(g.logIds) ? g.logIds.slice(-LOG_KEEP) : []),
    logSeq: g.logSeq || 0,
    /* T19：日志只留 14 行文本，而每行租金的**事实**（当时应收多少、真正付过哪几块）
     * 若只放在内存里，刷新一读档就没了 ⇒ 同一笔账会从「应收 282 / 缺口 82」变成
     * 「应收未知」。所以跟日志一起存：只存**还留在日志里的那些行**的事实，按行文本做键。
     * 归档里没有这个字段的老存档不算损坏，读回来就是「事实缺失」，界面如实说缺。 */
    rentTrace: (() => {
      const keepIds = Array.isArray(g.logIds) ? g.logIds.slice(-LOG_KEEP) : [];
      const out = {};
      for (const id of keepIds) {
        if (g.rentTrace && g.rentTrace[id]) out[id] = g.rentTrace[id];
      }
      return out;
    })(),
  };
}

/** 校验：schema + 形状 + 本原型能查的那几条不变量。返回 null 表示过。 */
export function validate(s) {
  if (!s || typeof s !== 'object') return '不是对象';
  if (s.schema !== SCHEMA) return `schema 不认识：${s.schema}`;
  if (s.mapId !== BOARD.mapId) return `另一张盘的存档（${s.mapId}）`;
  if (s.seed !== null && s.seed !== undefined && s.seed !== BOARD.seed) return `另一个种子的存档（seed ${s.seed}）`;
  if (!PHASES.has(s.phase)) return `phase 不是检查点：${s.phase}（只存 idle / decide）`;
  if (!(s.day >= 1)) return `day 非法：${s.day}`;
  if (!(s.momentum >= 0)) return `momentum 非法：${s.momentum}`;
  // 随机流：缺字段不算「老档兼容」而算损坏 —— 没有它就无法保证复现，
  // 静默补一个默认值等于把「这局可复现」变成谎话。
  if (!s.rng || typeof s.rng !== 'object') return '缺随机流（rng）';
  if (!Number.isFinite(s.rng.state)) return `rng.state 非法：${s.rng && s.rng.state}`;
  if (!Number.isFinite(s.rng.seed)) return `rng.seed 非法：${s.rng && s.rng.seed}`;
  const n = BOARD.cols * BOARD.rows;
  if (!Array.isArray(s.cells) || s.cells.length !== n) return `格数不对：${s.cells && s.cells.length} ≠ ${n}`;
  if (!Array.isArray(s.players) || s.players.length === 0) return '座位表为空';
  const ids = new Set(s.players.map((p) => p.id));
  if (ids.size !== s.players.length) return '座位 id 重复';
  if (!(s.active >= 0 && s.active < s.players.length)) return `active 越界：${s.active}`;
  for (const p of s.players) {
    if (!(p.seat >= 0 && p.seat < n)) return `座位坐标越界：${p.seat}`;
    if (!Number.isFinite(p.cash) || !Number.isFinite(p.deposit)) return '现金/存款不是数';
    if (!(p.facing in { 东: 1, 南: 1, 西: 1, 北: 1 })) return `朝向非法：${p.facing}`;
    if (p.wallHits !== undefined && !(p.wallHits >= 0)) return `wallHits 非法：${p.wallHits}`;
  }
  const KINDS = new Set(['road', 'ground', 'void']);
  for (let i = 0; i < n; i++) {
    const c = s.cells[i];
    if (!c || (c.owner !== null && !ids.has(c.owner))) return `第 ${i} 格主人非法：${c && c.owner}`;
    // #1391：kind 只在挖的局里入档；有就必须是认识的三种之一（否则读回来会渲染成空白格）。
    if (c.kind !== undefined && !KINDS.has(c.kind)) return `第 ${i} 格种类非法：${c.kind}`;
    // 不变量 4 的一半：虚空不可通行 ⇒ 不可能有人站在上面，也不可能被买下。
    if (c.kind === 'void' && c.owner) return `第 ${i} 格是虚空却有主人：${c.owner}`;
  }
  // 不变量 4 / §1.3：角色块只能停在可通行格（路面）上。
  for (const p of s.players) {
    if (!p.bankrupt && !s.cells[p.seat]) return `座位落在格 ${p.seat} 之外`;
  }
  if (s.pendingBuy) {
    if (!Array.isArray(s.pendingBuy)) return 'pendingBuy 不是数组';
    for (const k of s.pendingBuy) {
      if (typeof k !== 'string' || !/^\d+,\d+$/.test(k)) return `pendingBuy 坐标非法：${k}`;
      const [col, row] = k.split(',').map(Number);
      if (col >= BOARD.cols || row >= BOARD.rows) return `pendingBuy 越界：${k}`;
      const c = s.cells[idx(col, row)];
      if (c.owner !== null) return `pendingBuy 指向已售出的格：${k}`;
    }
  }
  return null;
}

/** 单次原子提交：影子 → 当前 → 上一份。写盘点只有这一个函数。 */
function commit(ls, payload) {
  const str = JSON.stringify(payload);
  const rec = JSON.stringify({ sum: sum(str), at: Date.now(), body: str });
  const old = ls.getItem(KEY());
  ls.setItem(SHADOW(), rec);          // ① 影子：写一半断电也不会毁掉旧档
  ls.setItem(KEY(), rec);             // ② 提交
  if (old && old !== rec) ls.setItem(PREV(), old); // ③ 上一份留着兜底
}

let lastWritten = null;

/** 是不是检查点边界（§2.2 阶段边界 / 决策点）。'moving' 一律不是。 */
export function isCheckpoint(g) {
  return g.phase === 'idle' || g.phase === 'decide';
}

/** **写盘点**：只在检查点边界写、只在内容变了时写。返回写没写。 */
export function checkpoint(g) {
  if (!isCheckpoint(g)) return false;
  const ls = backend();
  if (!ls) return false;
  const snap = snapshot(g);
  const str = JSON.stringify(snap);
  if (str === lastWritten) return false; // 同一检查点重复 render 不重复写
  // 写之前先自校：能写出读不回来的档不如不写（否则下一次打开要报「损坏」）。
  if (validate(snap)) return false;
  try {
    commit(ls, snap);
    lastWritten = str;
    return true;
  } catch (_) {
    return false; // 配额满/隐私模式：不抛，只是这一局不存档
  }
}

function readOne(ls, key) {
  const raw = ls.getItem(key);
  if (!raw) return { ok: false, why: `${key} 不存在` };
  let rec;
  try { rec = JSON.parse(raw); } catch (_) { return { ok: false, why: `${key} 不是 JSON` }; }
  if (!rec || typeof rec.body !== 'string') return { ok: false, why: `${key} 缺 body` };
  if (rec.sum !== sum(rec.body)) return { ok: false, why: `${key} 校验和不符` };
  let body;
  try { body = JSON.parse(rec.body); } catch (_) { return { ok: false, why: `${key} body 不是 JSON` }; }
  const bad = validate(body);
  if (bad) return { ok: false, why: `${key}: ${bad}` };
  return { ok: true, body };
}

/** 把快照写回内存里的 g（引擎对象原地改，不重建 —— main.js 的 `const g` 不改引用）。 */
export function apply(g, s) {
  g.day = s.day;
  g.turn = s.turn;
  g.active = s.active;
  g.phase = s.phase;
  g.momentum = s.momentum;
  g.lastRoll = s.lastRoll ? s.lastRoll.slice() : null;
  g.rng = { algo: s.rng.algo, seed: s.rng.seed, state: s.rng.state };
  g.pendingDir = s.pendingDir ? s.pendingDir.slice() : null;
  g.pushCount = s.pushCount || 0;
  g.pushBlocked = s.pushBlocked || 0;
  // 老档（本切片之前写的）没有这个键 ⇒ 0；岔口这一次机会由 `armForkAsk()` 每次掷骰重上膛。
  g.forkAsks = s.forkAsks || 0;
  g.dugCount = s.dugCount || 0;
  for (let i = 0; i < g.cells.length; i++) {
    g.cells[i].owner = s.cells[i].owner;
    g.cells[i].built = !!s.cells[i].built;
    // 老档（#1014 之前写的）没有这个字段 ⇒ 解成 null，与默认盘一致。
    g.cells[i].content = s.cells[i].content || null;
    // #1391：老档没有 kind ⇒ 保留 makeGame() 按种子算出来的那一种（默认盘正是这样）。
    if (s.cells[i].kind) g.cells[i].kind = s.cells[i].kind;
  }
  for (let i = 0; i < g.players.length; i++) {
    const src = s.players.find((p) => p.id === g.players[i].id);
    if (!src) continue;
    Object.assign(g.players[i], {
      cash: src.cash, deposit: src.deposit, seat: src.seat,
      facing: src.facing, wallHits: src.wallHits || 0, bankrupt: !!src.bankrupt,
    });
  }
  g.pendingBuy = s.pendingBuy
    ? s.pendingBuy.map((k) => {
      const [col, row] = k.split(',').map(Number);
      return g.cells[idx(col, row)];
    })
    : null;
  g.log = s.log.slice();
  g.logIds = Array.isArray(s.logIds) ? s.logIds.slice() : [];
  g.logSeq = s.logSeq || (g.logIds.length ? Math.max(...g.logIds) : 0);
  /* 老存档没有 rentTrace：给个空表，让 explainLine 走「事实缺失」那条路，
   * 而不是把「实付」冒充成「应收」（主人复验抓到的第二个错就是这个）。 */
  g.rentTrace = s.rentTrace && typeof s.rentTrace === 'object' ? s.rentTrace : Object.create(null);
}

/** #1048：旧档的归属**只由它自己的字节**决定，不由当前 URL 的维度决定。
 *  证据是 `cells[].content` 的种类集合（三种开关各自撒什么，是引擎里写死的）：
 *    无内容              ⇒ default（默认入口盘上没有块）
 *    只有「货」          ⇒ push   （#1014 只撒货）
 *    含「木」/「箱」     ⇒ merge  （#1041 撒货+木、产物箱）
 *    含不认识的种类      ⇒ null   （判不出就不迁，等能证明的那次）
 *  为什么不能用「有没有内容块」一个布尔：#1029 的原始判定只有「有/无」，于是
 *  `?push=1&rent=100` 这种带附加维度的入口也能自称归属。
 *  已知局限（不掩盖）：旧档里没有 rent 字段 ⇒ rent 从来不是归属证据；一份改前用
 *  `?rent=` 写的旧档会落到不带 rent 的桶里 —— 这是把它当推挤/默认盘读取，不是丢弃。
 *  返回 { owner, why } 或 { owner: null, why }。 */
export function legacyOwner(body) {
  const kinds = new Set(((body && body.cells) || []).map((c) => c && c.content).filter(Boolean));
  if (kinds.size === 0) return { owner: 'default', why: '盘上没有内容块' };
  const mergeKinds = new Set(MERGE_RECIPES.flatMap((r) => [r.a, r.b, r.out]));
  const unknown = [...kinds].filter((k) => !mergeKinds.has(k));
  if (unknown.length) return { owner: null, why: '块种类不在已知配方表里：' + unknown.join('、') };
  if (kinds.size === 1 && kinds.has('货')) return { owner: 'push', why: '只有「货」⇒ 推挤入口撒的那种块' };
  return { owner: 'merge', why: '含「木」或「箱」⇒ 只有合成入口会撒/产出' };
}

/** 改前公用槽里可能有几份**来自不同模式**的检查点（实测：主档推挤 7777、`.prev` 默认 6161）。
 *  #1057：所以归属必须**逐份各自判**，不能从主档推一份套到 `.prev` 上。
 *  返回 [{ key, suffix, raw, ok, owner, why, body }]，按「主档 → prev → shadow」顺序。 */
function legacyRecords(ls) {
  const list = [
    { key: LEGACY(), suffix: '' },
    { key: LEGACY() + '.prev', suffix: '.prev' },
    { key: LEGACY() + '.next', suffix: '.next' },
  ];
  return list.map(({ key, suffix }) => {
    const raw = ls.getItem(key);
    if (!raw) return { key, suffix, raw: null, ok: false };
    const one = readOne(ls, key);
    if (!one.ok) return { key, suffix, raw, ok: false, why: one.why };
    const { owner, why } = legacyOwner(one.body);
    return { key, suffix, raw, ok: true, body: one.body, owner, why };
  });
}

/** #1029/#1048/#1057：把改前的无模式位旧检查点归位到「**它自己的字节**能证明的」那个桶里。
 *  非破坏性：旧键**全部原样保留**，只往目标槽拷一份；玩家旧进度一个字都不丢。
 *  四条规则（一整类，不逐 URL 打补丁）：
 *   ① 目标槽按**该份记录的归属**拼，不按当前 URL（`bucket()`）拼 —— 于是 `?push=1&rent=100`
 *      既不会自己抢到归属，也不影响真正归属那次的迁移；
 *   ② **逐份判**（主档 / `.prev` / `.next` 各一份）：主档推挤、`.prev` 默认的存储，两份各自
 *      迁到自己的目标桶，任何一边的归属不会传导到另一边；
 *   ③ 标记按「目标桶 + 那份记录的位置」记账，一个入口打开一次不会把另一个入口的迁移吃掉；
 *   ④ 标记只在「当前这次打开就是该份的目标桶」时写 —— 不拥有就不留痕。
 *  坏档不搬也不当进度交出（`ok:false` 的记录一律跳过）；但同模式的 `.prev` 完好时它会照规则 ②
 *  迁过去，于是 restore() 能从 `PREV()` 真的恢复 —— 这就是「主档坏了但备份完整」的形态。
 *  返回 null（未迁移）或 { mode, from, why, files: [...] }。 */
function migrateLegacy(ls) {
  const recs = legacyRecords(ls);
  if (!recs.some((r) => r.raw)) return null;
  const mine = bucket();
  const done = [];
  for (const r of recs) {
    if (!r.ok || !r.owner) continue;      // 坏档/判不出归属：不动、不搬
    if (r.owner !== mine) continue;       // 当前这次打开不是它的主人：什么都不做、不留痕
    const marked = MIGRATED(r.owner + r.suffix);
    if (ls.getItem(marked)) continue;     // 这一份在这个目标槽已处理过（迁过/已存在/清过）
    const tKey = slotOfBucket(r.owner) + r.suffix;
    if (ls.getItem(tKey)) {
      // 目标位置已有更新的进度：旧档不许把它回退。记下已处理，不再反复尝试。
      ls.setItem(marked, 'target-present:' + tKey);
      continue;
    }
    try {
      ls.setItem(tKey, r.raw);
      ls.setItem(marked, 'copied-to:' + tKey);
      done.push({ from: r.key, to: tKey, why: r.why, suffix: r.suffix });
    } catch (_) { /* 配额满：不抛，下次再说 */ }
  }
  if (!done.length) return null;
  return { mode: mine, from: done[0].from, why: done[0].why, files: done };
}

/** 开局恢复。status：restored（当前档或退回上一份，看 from/why）| none（本槽无档）| corrupt（有档但两份都坏）。 */
export function restore(g, { readOnly = false } = {}) {
  const disk = backend();
  if (!disk) return { status: 'none', why: '没有本地存储可用' };
  // 选择页需要知道能否继续，但连旧档迁移标记也不能写。让同一份归档判据
  // 在临时叠层上判读，真正进入普通局时才用原后端重读并迁移。
  const overlay = new Map();
  const ls = readOnly ? {
    getItem: (key) => overlay.has(key) ? overlay.get(key) : disk.getItem(key),
    setItem: (key, value) => overlay.set(key, value),
  } : disk;
  // #1029/#1048/#1057：先把改前的无模式位旧检查点归位（非破坏性；逐份；只在这次打开确实能证明归属时）。
  const mig = migrateLegacy(ls);
  // 别的图的档在别的槽里，这里根本看不到（曾经的 otherMap 分支因此不再需要）。
  const cur = readOne(ls, KEY());
  if (cur.ok) {
    apply(g, cur.body);
    if (!readOnly) lastWritten = JSON.stringify(snapshot(g));
    return { status: 'restored', from: KEY(), migrated: mig || null };
  }
  const prev = readOne(ls, PREV());
  if (prev.ok) {
    apply(g, prev.body);
    if (!readOnly) lastWritten = JSON.stringify(snapshot(g));
    return { status: 'restored', from: PREV(), why: cur.why, migrated: null };
  }
  const hadSomething = !!(ls.getItem(KEY()) || ls.getItem(PREV()) || ls.getItem(SHADOW()));
  return hadSomething
    ? { status: 'corrupt', why: `${cur.why}；上一份：${prev.why}` }
    : { status: 'none' };
}

/** 清掉本模式的三个键（重开一局/测试用）。
 *  #1029 追补：这里**不走 backend()** —— 那个函数会按模式返 null（对照臂不碰存档），
 *  但「重开一局」是个明确的人工动作，对照臂里也应当能清掉自己那三个键（它们是空的）。
 *  不能因为本页是只读模式就把玩家留在「清不掉」的状态。 */
export function clear() {
  const ls = (() => {
    try {
      const x = globalThis.localStorage;
      if (x && typeof x.getItem === 'function') return x;
    } catch (_) { /* 隐私模式 */ }
    return null;
  })();
  if (!ls) return;
  // 当前桶自己的三个键：无论哪个模式，这都是「这次打开确实拥有的」。
  for (const k of [KEY(), PREV(), SHADOW()]) ls.removeItem(k);
  // #1048/#1057：旧格式（无模式位）的键**逐份**看：只有「这一份自己的字节」证明它归这次打开，才清它。
  // 改前一律清 —— 于是 `?onlycontent=1`（不落盘、本来就没有进度可清）点一下「重开」
  // 就把同图别的模式的旧档删了，而那份旧档并不归它。
  // 为什么必须逐份：#1057 的实测形态是「主档推挤 7777、`.prev` 默认 6161」——
  // 拿主档的归属去删 `.prev`，等于用一张槽的归属删另一份有用的字节。
  if (modeSaves()) {
    const mine = bucket();
    for (const r of legacyRecords(ls)) {
      if (!r.ok || !r.owner || r.owner !== mine) continue; // 坏档/判不出/不归我：一律留
      // #1057(a)：**不删旧字节**，只立标记。理由不是手软，是归属可能算错：
      // 公用槽里主档与 `.prev` 可能来自不同模式（实测推挤 7777 + 默认 6161）。
      // 删了就不可恢复；而「不留痕」的效果只需要一个标记 —— 下次打开不会再把它们当进度搬进来，
      // 但那份字节仍在那里，谁能证明归属、什么时候重算都用得着。
      ls.setItem(MIGRATED(r.owner + r.suffix), 'cleared-by-restart');
    }
  }
  lastWritten = null;
}

/** 本盘用的是哪三个键（测试与调试用；按盘变化）。 */
export function keys() {
  return {
    key: KEY(), prev: PREV(), shadow: SHADOW(), schema: SCHEMA,
    // #1029：旧格式（无模式位）的三个键与迁移标记，给测试与调试看。
    legacy: LEGACY(), legacyPrev: LEGACY() + '.prev', legacyShadow: LEGACY() + '.next',
    // #1048：迁移标记按目标桶 + 记录位置记账，这里报当前桶的。
    migrated: MIGRATED(bucket()), mode: mode(), bucket: bucket(),
    // #1057：公用槽里的每一份旧检查点**各自**的归属（不是从主档推一份）。
    // 报告形态：[{ suffix:''|'.prev'|'.next', ok, owner, why }]，给人看“为什么这份被/没被搬”。
    legacyRecords: (() => {
      try {
        const ls = globalThis.localStorage;
        if (!ls || typeof ls.getItem !== 'function') return [];
        return legacyRecords(ls).map((r) => ({
          suffix: r.suffix, ok: !!r.ok, owner: r.ok ? r.owner : null,
          why: r.ok ? r.why : (r.why || '不存在'),
        }));
      } catch (_) { return []; }
    })(),
    // 旧形状的全局标记（改前写的）。新规则不读它，只报出来免得有人以为它还在起作用。
    legacyMarkerGlobal: LEGACY() + '.migrated',
  };
}

export const KEYS = { get KEY() { return KEY(); }, get PREV() { return PREV(); }, get SHADOW() { return SHADOW(); }, SCHEMA };
