// #1391 默认盘探针 —— **必须单独一个进程**。
// 原因（本目录踩过的坑）：`tuning.js` 在 import 时读 `location.search`，而 ESM 模块是进程级缓存：
// 同一进程里先后用两个 search import 引擎，第二个拿到的还是第一个的 RULES。所以
// 「默认关」这条只能由子进程验（`dig.test.mjs` 用 execFileSync 调它）。
import { installDom } from './dom-stub.mjs';

installDom({ search: '?seed=25', storage: false });
const E = await import('../src/engine.js');
const T = await import('../src/tuning.js');
const g = E.makeGame();
const voids = g.cells.filter((c) => c.kind === 'void').length;
const before = JSON.stringify({ cash: g.players[0].cash, kinds: g.cells.map((c) => c.kind) });
const r = E.dig(g, 0, 4);
const after = JSON.stringify({ cash: g.players[0].cash, kinds: g.cells.map((c) => c.kind) });
console.log(JSON.stringify({
  digFlag: T.RULES.dig, voids, ok: r.ok, why: r.why,
  stateUnchanged: before === after,
  diggable: E.diggableNear(g, g.players[0]).length,
  hint_buttons: typeof document !== 'undefined',
}));
