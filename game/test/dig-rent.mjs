// #1415 守护测试：挖开之后那一格的**收租归属**必须上屏。
//
// 为什么单开一个文件：`ui.smoke.mjs` 用 `search: ''` 起（默认盘，`RULES.dig === false`），
// 在那种进程里 `diggableNear()` 恒空 —— 任何挖的断言都会「因为没有输入而通过」，
// 那是假绿。本文件显式用 `?dig=1` 起一个独立模块实例，让这条真的跑到挖的分支上。
//
// 有牙的证据（跑过，记在 .scratch/1415/probe/teeth40.json）：
//   after  653 条断言 0 错
//   before 592 条全错（屏上根本没有这句）
//   wrongA 2214 条全错（把无主地也算收租点 ⇒ 数变大，且没后果的屏上也印字）
//   wrongB  653 条 647 错（把「我付」与「对手付我」对调）
//
// 跑：node --test game/test/dig-rent.mjs
import assert from 'node:assert/strict';
import { installDom } from './dom-stub.mjs';

const { registry } = installDom({ search: '?dig=1' });
await import('../src/main.js');
const api = globalThis.__monopoly12;
const { g, render } = api;
const E = await import('../src/engine.js');
const { BOARD, ECON } = await import('../src/tuning.js');

let pass = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); } catch (e) {
    console.log('FAIL  ' + name);
    console.log('      ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n      ') : e));
    process.exitCode = 1;
  }
}

console.log('#1415 挖开之后的收租归属');

const hint = () => registry.get('hint').textContent;
const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
const D4 = { E: [1, 0], S: [0, 1], W: [-1, 0], N: [0, -1] };
const nb = (cell) => Object.values(D4).map(([dc, dr]) => at(cell.col + dc, cell.row + dr)).filter(Boolean);

t('开挖时必须报「挖开之后这一格站上去付几次 / 对手付你几次」，数值来自引擎', () => {
  assert.equal(api.RULES.dig, true, '本文件必须在 ?dig=1 下跑，否则下面全是假绿');
  const me = g.players[0];
  const opp = g.players.find((p) => p.id !== me.id);

  // 造一个局面：站在一个「四邻含地块也含路面」的格上，把旁边那块路面改成虚空。
  // 关键：收租看的是**挖开那一格自己的四邻**（`rentIfSeated(g, payer, idxOfDugCell)`），
  // 不是我站的那一格的四邻。第一版把有主地放在站立格的四邻 ⇒ 挖开的那格四邻没有地，
  // 于是真值就是 0，这条断言红得对（是我造的局错了，不是代码错）。
  for (const c of g.cells) { c.owner = null; c.built = false; if (c.kind === 'void') c.kind = 'road'; }
  // 找一块「四邻里有地块」的路面，把它当**将被挖的那一格**；再找一块紧挨着它的路面站着。
  const voidCell = g.cells.find((c) => c.kind === 'road' && nb(c).some((x) => x.kind === 'ground')
    && nb(c).some((x) => x.kind === 'road'));
  assert.ok(voidCell, '本盘应当有「四邻含地块也含路面」的路格（断言输入前提）');
  const groundNb = nb(voidCell).find((x) => x.kind === 'ground');
  groundNb.owner = opp.id;
  const road = nb(voidCell).find((x) => x.kind === 'road');
  voidCell.kind = 'void';

  g.active = 0; g.phase = 'idle'; g.pendingDir = null; g.pendingBuy = null;
  me.seat = road.row * BOARD.cols + road.col;
  me.cash = 5000;
  render();

  const h = hint();
  assert.ok(h.includes('挖开之后那一格能站人了'), '挖开之后那格会成为可站人的落点，必须说，实际：' + h);
  assert.ok(h.includes(`你站上去要付 ${ECON.rent}`),
    `四邻有一块 ${opp.name} 的地 ⇒ 站上去要付 ${ECON.rent}，必须以这个数出现在屏上，实际：` + h);
  assert.ok(!h.includes('对手站上去要付你'),
    '这一格四邻没有我自己的地，不许说「对手站上去要付你」，实际：' + h);

  // 数字必须与引擎同一个函数算出来的一致（不是另写一份四邻计数）
  const idx = voidCell.row * BOARD.cols + voidCell.col;
  assert.equal(E.rentIfSeated(g, me, idx), ECON.rent, '引擎口径：我站上去付一次租');
  assert.equal(E.rentIfSeated(g, opp, idx), 0, '引擎口径：对手站上去不付给我');
});

t('四邻没有有主地块 ⇒ 归属句必须消失（那时挖开只有 −500，早说完了）', () => {
  const me = g.players[0];
  for (const c of g.cells) if (c.kind === 'ground') c.owner = null;
  render();
  const h = hint();
  assert.ok(!h.includes('挖开之后那一格能站人了'), '没有任何归属后果时不许印这句，实际：' + h);
});

t('我的地挨着虚空 ⇒ 报「对手站上去要付你」，两个方向不许对调', () => {
  const me = g.players[0];
  for (const c of g.cells) { c.owner = null; c.built = false; if (c.kind === 'void') c.kind = 'road'; }
  const voidCell = g.cells.find((c) => c.kind === 'road' && nb(c).some((x) => x.kind === 'ground')
    && nb(c).some((x) => x.kind === 'road'));
  const groundNb = nb(voidCell).find((x) => x.kind === 'ground');
  groundNb.owner = me.id;
  const road = nb(voidCell).find((x) => x.kind === 'road');
  voidCell.kind = 'void';
  g.active = 0; g.phase = 'idle'; g.pendingDir = null; g.pendingBuy = null;
  me.seat = road.row * BOARD.cols + road.col;
  me.cash = 5000;
  render();
  const h = hint();
  assert.ok(h.includes(`对手站上去要付你 ${ECON.rent}`),
    '四邻是我自己的地 ⇒ 对手站上去要付我一次租，实际：' + h);
  assert.ok(!h.includes('你站上去要付'), '我站上去不必付给自己，不许出现「你站上去要付」，实际：' + h);
});

console.log(`\n${pass} 条通过${process.exitCode ? '（有失败）' : ''}`);
