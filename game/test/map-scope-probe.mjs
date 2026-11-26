// 子进程探针：用 `?map=broken-shoal` 加载 main.js，输出买地 hint 与按钮。
// 为什么要单开进程：`?map=` 在 tuning.js 模块顶层读，同一进程冲不掉。
// 由 ui.smoke.mjs 的「异盘闸门」那条调用。
import { installDom } from './dom-stub.mjs';
import { MAP_FIT } from '../src/mapfit.js';

const mapId = process.env.MAP_ID || 'broken-shoal';
const { registry } = installDom({ search: `?map=${mapId}` });
await import('../src/main.js');
const api = globalThis.__monopoly12;

if (!api.playable) {
  console.log(JSON.stringify({ skipped: 'not playable', mapId }));
  process.exit(0);
}

const g = api.g;
g.active = 0;
g.phase = 'decide';
g.pendingDir = null;
g.players[0].cash = 1e6;
for (const c of g.cells) c.owner = null;

const D = { 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] };
const at = (c, r) => g.cells.find((x) => x.col === c && x.row === r);
const spot = g.cells.find((x) => x.kind === 'road'
  && Object.values(D).some(([dc, dr]) => {
    const n = at(x.col + dc, x.row + dr);
    return n && n.kind === 'ground';
  }));
if (!spot) {
  console.log(JSON.stringify({ skipped: 'no spot', mapId }));
  process.exit(0);
}
const cols = Math.max(...g.cells.map((c) => c.col)) + 1;
g.players[0].seat = spot.row * cols + spot.col;
g.pendingBuy = g.cells.filter((c) => c.kind === 'ground'
  && Object.values(D).some(([dc, dr]) => at(c.col + dc, c.row + dr) === spot));

api.render();
console.log(JSON.stringify({
  mapId,
  playable: api.playable,
  fit: MAP_FIT[mapId] || null,
  hint: registry.get('hint').textContent,
  buttons: registry.get('actions').children.map((c) => c.textContent),
}));
