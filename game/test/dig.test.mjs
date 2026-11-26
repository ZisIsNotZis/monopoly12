// #1391：挖（虚空 → 路面）的语义钉子。
//
// 这些断言针对的是「我在屏上说的话」与「引擎实际做的事」是否同一处：
//   ① 默认关：不带 ?dig=1 时盘上没有虚空、动词拒绝执行；
//   ② 代价：挖一格现金 −500（balance.md:263 的 p0/2）；
//   ③ 前置：只能挖与自己正交相邻的虚空，不相邻一律不挖、不动状态；
//   ④ 结果：虚空 → 路面，**无主**（空路不可登记），可走进去；
//   ⑤ 后果不是恒等：挖完从当前位置多出一个候选方向（真引擎函数现算）。
//
// 用独立 import（不带 main.js）跑引擎层；UI 层的「按钮存在/文案」由 ui.smoke 与
// `.scratch/1391/probe/digreach40.mjs`（40 局真按钮）覆盖。
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installDom } from './dom-stub.mjs';

// ⚠ 模块单例坑（本目录踩过两次）：`tuning.js` 在 import 时读 `location.search`，而 ESM 模块是
// **进程级**缓存 ⇒ 同一进程里两个 search 只有第一个生效。所以：
//   · 「默认关」那条放到子进程里跑（`dig-default-off.mjs`），它自己一份实例；
//   · 其余用例共用**下面这一个** dig 打开的实例（不再假装能在一个进程里换 search）。
installDom({ search: '?seed=25&dig=1', storage: false });
const E = await import('../src/engine.js');
const S = await import('../src/save.js');
// engine.js 只 re-export 函数，BOARD/ECON 要从 tuning.js 拿。
const T = await import('../src/tuning.js');
const { BOARD, ECON } = T;

// 判据 §1.4 的牙齿：默认盘（不带参数）必须一格虚空都没有、动词必须拒绝。
test('#1391 默认关：盘上没有虚空，挖被拒绝且不动状态（子进程，独立模块实例）', () => {
  // 路径按**本文件**解析，不按 cwd：负对照会在副本目录里跑同一份测试（`negctl.mjs`）。
  const here = path.dirname(fileURLToPath(import.meta.url));
  const out = execFileSync(process.execPath, [path.join(here, 'dig-default-off.mjs')], { encoding: 'utf8' });
  const r = JSON.parse(out.trim().split('\n').pop());
  assert.equal(r.digFlag, false, '不带 ?dig=1 时 RULES.dig 必须是 false');
  assert.equal(r.voids, 0, '默认盘不许有虚空格');
  assert.equal(r.ok, false, '默认盘上挖必须被拒绝');
  assert.equal(r.stateUnchanged, true, '被拒绝时一格、一分钱都不许动');
  assert.equal(r.diggable, 0);
});

test('#1391 开试验盘：虚空只放在路面上，且不放成割点（两边都还走得通）', () => {
  const g = E.makeGame();
  const voids = g.cells.filter((c) => c.kind === 'void');
  assert.ok(voids.length >= 1, '试验盘至少有一块虚空');
  const COLS = BOARD.cols;
  const flood = (from) => {
    const seen = new Set([from.row * COLS + from.col]);
    const q = [from];
    while (q.length) {
      const cur = q.shift();
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c = cur.col + dc; const r = cur.row + dr;
        if (c < 0 || r < 0 || c >= COLS || r >= BOARD.rows) continue;
        const cell = g.cells[r * COLS + c];
        if (cell.kind !== 'road' || seen.has(r * COLS + c)) continue;
        seen.add(r * COLS + c); q.push(cell);
      }
    }
    return seen;
  };
  // 两个座位都还能走到「除虚空外」的全部路面格 ⇒ 虚空没把人堵死。
  const roadTotal = g.cells.filter((c) => c.kind === 'road').length;
  for (const p of g.players) {
    assert.equal(flood(g.cells[p.seat]).size, roadTotal, `${p.name} 的可达集合必须等于全部路面格`);
  }
});

test('#1391 挖一格：−500、虚空变无主路面、可走进去，并多出一个候选方向', () => {
  const g = E.makeGame();
  const COLS = BOARD.cols;
  // 走到一块虚空旁边：直接把座位放到它的邻居路上（引擎不校验「怎么走到」的路径）。
  const v = g.cells.find((c) => c.kind === 'void');
  const nbrs = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dc, dr]) => g.cells[(v.row + dr) * COLS + (v.col + dc)])
    .filter((c) => c && c.kind === 'road');
  assert.ok(nbrs.length > 0, '虚空必须贴路（否则挖前置不可达）');
  g.players[0].seat = nbrs[0].row * COLS + nbrs[0].col;
  g.pendingDir = null;
  const cashBefore = g.players[0].cash;
  const candsBefore = E.dirCandidates(g).slice().sort();

  const r = E.dig(g, v.col, v.row);
  assert.equal(r.ok, true, `挖应成功：${r.why || ''}`);
  assert.equal(g.players[0].cash, cashBefore - 500, '挖地费必须是 500（balance.md:263 p0/2）');
  assert.equal(v.kind, 'road', '虚空必须变成路面');
  assert.equal(v.owner, null, '空路不可登记 ⇒ 不许写 owner');
  assert.equal(g.dugCount, 1);
  assert.equal(E.passable(v), true, '挖出来的路面必须可通行');

  const candsAfter = E.dirCandidates(g).slice().sort();
  assert.ok(candsAfter.length > candsBefore.length,
    `挖完必须多出一个可走方向（改前 ${candsBefore} / 改后 ${candsAfter}）`);
});

test('#1391 前置不满足一律不挖且不动状态（不相邻 / 不是虚空 / 钱不够）', () => {
  const g = E.makeGame();
  const COLS = BOARD.cols;
  const snap = () => JSON.stringify({ cash: g.players[0].cash, cells: g.cells.map((c) => `${c.kind}:${c.owner}`) });
  const v = g.cells.find((c) => c.kind === 'void');
  // ① 不相邻
  g.players[0].seat = 0;
  let before = snap();
  let r = E.dig(g, v.col, v.row);
  assert.equal(r.ok, false);
  assert.equal(snap(), before, '不相邻时一格都不许动');
  // ② 不是虚空
  const nbr = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dc, dr]) => g.cells[(v.row + dr) * COLS + (v.col + dc)])
    .find((c) => c && c.kind === 'road');
  g.players[0].seat = nbr.row * COLS + nbr.col;
  before = snap();
  r = E.dig(g, nbr.col, nbr.row);
  assert.equal(r.ok, false);
  assert.equal(snap(), before, '挖非虚空必须什么都不改');
  // ③ 钱不够
  g.players[0].cash = ECON.digCost - 1;
  before = snap();
  r = E.dig(g, v.col, v.row);
  assert.equal(r.ok, false);
  assert.equal(snap(), before, '钱不够必须什么都不改');
});

test('#1391 挖完刷新不漏账：快照带 kind，读回后那格仍是路面', () => {
  const g = E.makeGame();
  const COLS = BOARD.cols;
  const v = g.cells.find((c) => c.kind === 'void');
  const nbr = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dc, dr]) => g.cells[(v.row + dr) * COLS + (v.col + dc)])
    .find((c) => c && c.kind === 'road');
  g.players[0].seat = nbr.row * COLS + nbr.col;
  assert.equal(E.dig(g, v.col, v.row).ok, true);
  const snap = S.snapshot(g);
  assert.equal(S.validate(snap), null, '刚挖完的快照必须能过校验');
  assert.equal(snap.cells[v.row * COLS + v.col].kind, 'road', '挖出的路面必须入档');
  const g2 = E.makeGame();
  S.apply(g2, snap);
  assert.equal(g2.cells[v.row * COLS + v.col].kind, 'road', '读回后必须仍是路面');
  assert.equal(g2.dugCount, 1);
});
