// #660 H2 刷新探针：同一个进程里把 main.js 加载两次（第二次带查询串 ⇒ 新模块实例），
// 第一次写盘、第二次在模块顶层读档 ⇒ 模拟页面的「刷新」。
//
// 为什么能这么做：main.js 的存盘逻辑只依赖 localStorage + 模块级状态，
// 用一个不同 URL 的 import 就能拿到「新的模块状态、同一份存储」——这正是刷新。
import { installDom, makeLocalStorage } from './dom-stub.mjs';

const ls = makeLocalStorage();
globalThis.localStorage = ls;

// ── 第一次加载：走到检查点并写盘 ──
installDom({ storage: true });
globalThis.localStorage = ls; // installDom 会重建一个；固定用同一个实例
await import('../src/main.js?run=1');
const a = globalThis.__monopoly12;
const g1 = a.g;

// 摆一局进行中的状态：第 7 天、你买下两块地、现金变少、存款有一些。
g1.day = 7;
g1.active = 0;
g1.phase = 'idle';
g1.momentum = 0;
g1.pendingDir = null;
g1.pendingBuy = null;
g1.players[0].cash = 3500;
g1.players[0].deposit = 700;
g1.players[1].cash = 5400;
const grounds = g1.cells.filter((c) => c.kind === 'ground').slice(0, 2);
for (const c of grounds) { c.owner = 'you'; c.built = true; }
a.render(); // ← 写盘点

const { snapshot, validate } = await import('../src/save.js');
const before = snapshot(g1);
const badBefore = validate(before);

// ── 第二次加载：刷新（新模块实例，同一份存储）──
installDom({ storage: true });
globalThis.localStorage = ls; // installDom 新建过；强制回同一个（否则等于换浏览器）
await import('../src/main.js?run=2');
const b = globalThis.__monopoly12;
const g2 = b.g;
const after = snapshot(g2);

// 逐字段比对：找一个具体差异而不是只说「不同」。
function diff(x, y, path = '', out = []) {
  if (out.length > 6) return out;
  if (x === y) return out;
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) {
    out.push({ path, before: x, after: y });
    return out;
  }
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of keys) diff(x[k], y[k], path ? path + '.' + k : k, out);
  return out;
}
const d = diff(before, after);

// 恢复后再 render 一次不能抛，且不得把刚读回来的档内容改掉。
b.render();
const afterRender = snapshot(g2);
const d2 = diff(after, afterRender);

console.log(JSON.stringify({
  ok: badBefore === null && d.length === 0 && d2.length === 0,
  restored: d.length === 0 ? 'restored' : 'mismatch',
  same: d.length === 0,
  diff: d,
  renderStable: d2.length === 0,
  diffAfterRender: d2,
  day: after.day,
  cash: after.players[0].cash,
  lands: after.cells.filter((c) => c.owner === 'you').length,
  hint: globalThis.document.getElementById('hint').textContent.slice(0, 60),
}).trim());
