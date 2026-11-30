// Degenerate repair geometry must still render: the far side of the gap can be off-board,
// or not be road at all. This path previously read `repaired` (undefined) and `beyond.col`
// without a guard, so an ordinary render could throw.
import assert from 'node:assert/strict';
import { installDom } from './dom-stub.mjs';

const { registry } = installDom({ search: '?seed=5&trial=road-collapse' });
await import('../src/main.js');
const api = globalThis.__monopoly12;
const g = api.g;
const { BOARD, ECON } = await import('../src/tuning.js');
const at = (c, r) => g.cells[r * BOARD.cols + c];
const seat = (c, r) => r * BOARD.cols + c;

function setRepair({ here, gap, beyondKind }) {
  g.active = 0;
  g.phase = 'idle';
  g.momentum = 0;
  g.lastRoll = null;
  g.players[0].bankrupt = false;
  g.players[0].cash = 5000;
  g.players[0].seat = seat(here[0], here[1]);
  g.cells.forEach((c) => { if (c.kind === 'void') c.kind = 'road'; });
  at(gap[0], gap[1]).kind = 'void';
  const dirs = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
  const d = Object.entries(dirs).find(([, [dc, dr]]) => here[0] + dc === gap[0] && here[1] + dr === gap[1]);
  assert.ok(d, 'gap must be adjacent to the player');
  const [dc, dr] = dirs[d[0]];
  const bx = gap[0] + dc, by = gap[1] + dr;
  const inside = bx >= 0 && by >= 0 && bx < BOARD.cols && by < BOARD.rows;
  if (inside && beyondKind) at(bx, by).kind = beyondKind;
  g.day = 3;
  g.roadCollapse = {
    at: null,
    last: { from: { col: here[0], row: here[1] }, to: { col: gap[0], row: gap[1] }, player: 'bot' },
    botCollapseDay: 2,
    repaired: { col: gap[0], row: gap[1] },
  };
  api.render();
  const labels = registry.get('actions').children.map((c) => c.textContent);
  assert.ok(labels.some((x) => x.startsWith(`挖通 (${gap[0]},${gap[1]})`)), JSON.stringify(labels));
  return { inside, bx, by };
}

// Off-board far side: repairing the border gap must not throw and must say where you can stop.
const off = setRepair({ here: [1, 3], gap: [0, 3], beyondKind: null });
assert.equal(off.inside, false);
// #4395：报价压成六行以内（360 宽多一行就把棋盘顶到底栏下），所以「最多走」→「走」。
assert.match(registry.get('hint').textContent, /朝西 1 格到 \(0,3\)，停那付租 0/);
console.log('  ok  off-board far side renders with a concrete answer');

// Far side is a ground lot: no straight run exists, and the copy must not invent a destination.
const lot = setRepair({ here: [3, 4], gap: [3, 3], beyondKind: 'ground' });
assert.equal(lot.inside, true);
assert.match(registry.get('hint').textContent, /朝北 1 格到 \(3,3\)，停那付租 0/);
registry.get('actions').children.find((c) => c.textContent.startsWith('挖通 (3,3)')).fire('click');
const paid = registry.get('hint').textContent;
assert.match(paid, /另一侧没有可直走的路面/);
assert.doesNotMatch(paid, /真直走到 \(null/);
assert.equal(g.players[0].cash, 4500, `dig must charge the real fee ${ECON.digCost}`);
console.log('  ok  non-road far side renders and charges exactly the fee');
