// Save-module probe: engine + in-memory localStorage, no browser.
//
// Shipped because `game/test/negctl-660.mjs` spawns it as the N2 negative control: while it
// lived only in .scratch/660/, that control exited 1 in every clean checkout (measured: clean
// archive rc=1 «1 条通过（负对照有失效）» vs developer tree rc=0 «2 条通过») — a shipped test
// that only works on the machine that has the research directory.
import assert from 'node:assert/strict';
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan, winner } from '../src/engine.js';
import * as save from '../src/save.js';
import * as boardMod from '../src/tuning.js';

// ── 内存版 localStorage（够 save.js 用）────────────────────────────
class MemLS {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('FAIL  ' + name); console.log('      ' + (e && e.message)); }
};

const g = makeGame();


// 走一段：掷骰 → 选向 → 买地 → 结束回合，直到进入 phase==='decide' 的买地决策。
function driveToCheckpoint(g) {
  for (let i = 0; i < 40; i++) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, g.pendingDir[0]); advance(g); continue; }
    if (g.phase === 'decide') {
      if (g.pendingBuy && g.pendingBuy.length) buy(g, g.pendingBuy[0].col, g.pendingBuy[0].row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    if (g.phase === 'over') break;
  }
}

console.log('#660 save 探针');

t('无存档时 restore 返回 none，不改 g', () => {
  globalThis.localStorage = new MemLS();
  const g1 = makeGame();
  const day0 = g1.day;
  const r = save.restore(g1);
  assert.equal(r.status, 'none');
  assert.equal(g1.day, day0);
});

t('C1/C2：检查点写入 → 用同一份存储重新加载 → 逐字段相同', () => {
  globalThis.localStorage = new MemLS();
  const a = makeGame();
  driveToCheckpoint(a);
  // 摆到检查点
  while (!(a.phase === 'idle' || a.phase === 'decide')) { rollDice(a); advance(a); if (a.pendingDir) { chooseDir(a, a.pendingDir[0]); advance(a); } }
  const wrote = save.checkpoint(a);
  assert.equal(wrote, true, '检查点应当写入');
  const before = save.snapshot(a);
  const b = makeGame();                 // 新对象 = 模拟重新加载
  const r = save.restore(b);
  assert.equal(r.status, 'restored');
  const after = save.snapshot(b);
  assert.deepEqual(after, before, '恢复后字段必须逐字段相同');
  assert.notEqual(a, b);
});

t('N2：moving 不是检查点，checkpoint 拒写', () => {
  globalThis.localStorage = new MemLS();
  const a = makeGame();
  a.phase = 'moving'; a.momentum = 3;
  assert.equal(save.isCheckpoint(a), false);
  assert.equal(save.checkpoint(a), false);
});

t('C4：当前档被截断 → 退回上一份并报 why', () => {
  const ls = new MemLS();
  globalThis.localStorage = ls;
  const a = makeGame();
  driveToCheckpoint(a);
  // 先换一天：save.js 的 `lastWritten` 是模块级全局，C1/C2 刚写过同一份第 10 天的快照，
  // 这里若在同一状态下再写一次就会被「同一检查点不重复写」挡掉（返回 false、一个键都不落），
  // 接着第二次写入就没有 old 可挪进 `.prev` ⇒ C4 恒红（2026-11-27 实测：first checkpoint = false）。
  // 本用例原先就是这样红的，病因在用例而不是 save.js（PREV 写入与回退对真件都是通的）。
  endTurn(a);
  while (!(a.phase === 'idle' || a.phase === 'decide')) { rollDice(a); advance(a); if (a.pendingDir) { chooseDir(a, a.pendingDir[0]); advance(a); } }
  assert.equal(save.checkpoint(a), true, '第一次检查点必须真的写入（否则本用例测的就不是回退）');
  const first = save.snapshot(a);
  // 再走一天到下一个检查点 ⇒ 产生 prev
  endTurn(a); endTurn(a);
  while (!(a.phase === 'idle' || a.phase === 'decide')) { rollDice(a); advance(a); if (a.pendingDir) { chooseDir(a, a.pendingDir[0]); advance(a); } }
  save.checkpoint(a);
  assert.ok(ls.getItem(save.KEYS.PREV), '第二份写入后应当有 prev');
  ls.setItem(save.KEYS.KEY, ls.getItem(save.KEYS.KEY).slice(0, 40)); // 截断
  const b = makeGame();
  const r = save.restore(b);
  assert.equal(r.status, 'restored');
  assert.equal(r.from, save.KEYS.PREV);
  assert.ok(r.why, '必须带上为什么退回');
  assert.deepEqual(save.snapshot(b), first, '退回的必须是第一份内容');
});

t('C4b：两份都坏 → status=corrupt（不抛），g 保持新开局', () => {
  const ls = new MemLS();
  globalThis.localStorage = ls;
  const a = makeGame();
  a.phase = 'idle';
  save.checkpoint(a);
  ls.setItem(save.KEYS.KEY, '{坏');
  ls.setItem(save.KEYS.PREV, '也是坏');
  const b = makeGame();
  const day0 = b.day;
  const r = save.restore(b);
  assert.equal(r.status, 'corrupt');
  assert.equal(b.day, day0, '读不出时不得改动 g');
});

t('validate 抓到改字段：把格数改错 / 主人改成不存在的人', () => {
  const a = makeGame();
  a.phase = 'idle';
  const s = save.snapshot(a);
  assert.equal(save.validate(s), null);
  const s1 = JSON.parse(JSON.stringify(s)); s1.cells.pop();
  assert.ok(save.validate(s1));
  const s2 = JSON.parse(JSON.stringify(s)); s2.cells[0].owner = 'ghost';
  assert.ok(save.validate(s2));
  const s3 = JSON.parse(JSON.stringify(s)); s3.phase = 'moving';
  assert.ok(save.validate(s3));
});

t('C3：恢复后能接着玩到下一个决策点且不改 hash', () => {
  const ls = new MemLS();
  globalThis.localStorage = ls;
  const a = makeGame();
  driveToCheckpoint(a);
  save.checkpoint(a);
  const b = makeGame();
  assert.equal(save.restore(b).status, 'restored');
  const before = b.day;
  let guard = 0;
  while (b.phase !== 'decide' && b.phase !== 'over' && guard++ < 200) {
    if (b.phase === 'idle') { rollDice(b); advance(b); }
    else { if (b.pendingDir) chooseDir(b, b.pendingDir[0]); advance(b); }
  }
  assert.ok(b.phase === 'decide' || b.phase === 'over', '恢复后应当能推进，实际 phase=' + b.phase);
  assert.ok(b.day >= before);
});

t('槽隔离：换图（改 BOARD.mapId）不得读到/盖掉另一张图的局', () => {
  // BOARD 是 tuning.js 导出的活对象（altboard.js 就是这么换盘的），所以能在进程内换盘。
  const { BOARD } = boardMod;
  const ls = new MemLS();
  globalThis.localStorage = ls;
  const orig = BOARD.mapId;
  const a = makeGame();
  a.phase = 'idle';
  a.day = 9;
  save.checkpoint(a);
  const keyA = save.KEYS.KEY;

  BOARD.mapId = 'ring7-board';   // 换一张盘
  const b = makeGame();
  b.phase = 'idle';
  const r = save.restore(b);
  assert.equal(r.status, 'none', '另一张盘不得读到默认盘的局');
  b.day = 4;
  save.checkpoint(b);
  assert.notEqual(save.KEYS.KEY, keyA, '两张盘必须是不同的槽');

  BOARD.mapId = orig;           // 换回去
  const c = makeGame();
  assert.equal(save.restore(c).status, 'restored');
  assert.equal(c.day, 9, '默认盘的局不得被 ring7 盖掉');
});

console.log(`\n${pass} ok / ${fail} fail`);
if (fail) process.exitCode = 1;
