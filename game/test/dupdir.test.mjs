// #1377 守护测试：`?push=1&merge=1` 时方向屏**每个方向只能有一个按钮**。
//
// 为什么要钉这一条：改前每个方向有两个按钮 —— 推挤一行、合成一行，两行都调
// `takeDir(d)`（同一个动作、两套文案）。实测 40 种子 229 屏方向屏**全部**重复
// （`.scratch/1377/probe/dup.json`），其中 552 个是同方向「警告 + 不置可否」并置：
//   「→东：推不动 —— 身后是棋盘外」 + 「不合成 →东」
// 前者说这一步走不成，后者读起来像「可以往东，只是不会合成」。玩家据此会做出
// 与只看到其中一句时不同的选择，而两句说的是同一个动作。
//
// 这条测试**不**读文案措辞（措辞会变），只数按钮与方向。
// 有牙的证明：把 `game/src/main.js` 换回 `.scratch/1377/before/main.js` 对应的版本
// （副本见 `.scratch/1377/beforemods/`），本文件应当报红。实测见报告 §5。
//
// 单独成一个文件而不是塞进 ui.smoke.mjs：`RULES` 在 tuning.js 求值时烘死
// `location.search`（本目录踩过两次），而 ui.smoke 是以 `search: ''` 先导入 main.js 的。
// 同一进程里换不了模式，所以必须另起一个进程。
import assert from 'node:assert/strict';
import { installDom } from './dom-stub.mjs';

const SEED = 25;
const qs = `?seed=${SEED}&merge=1&push=1`;
const { registry, timers } = installDom({ search: qs, storage: false });
await import('../src/main.js');

const api = globalThis.__monopoly12;
assert.ok(api, 'main.js 没挂出 window.__monopoly12');

const isDirBtn = (b) => String(b.className || '').split(/\s+/).includes('dirbtn');
const arrowOf = (t) => { const m = /[→↑↓←]/.exec(t || ''); return m ? m[0] : null; };
const acts = () => registry.get('actions').children;
// 对手回合由 setTimeout 排队（main.js 的 maybeBot）；不动它，循环会停在「轮到对手」。
const drain = () => { for (let k = 0; k < 2000; k++) { if (!timers.length) return; timers.shift().fn(); } };

const g = api.g;
let pass = 0;
let fail = 0;
const screens = [];
let guard = 0;
while (g.phase !== 'over' && guard++ < 8000) {
  const ch = acts();
  const dirs = ch.filter(isDirBtn);
  if (dirs.length) {
    const byDir = {};
    for (const b of dirs) {
      const a = arrowOf(b.textContent);
      if (a) (byDir[a] = byDir[a] || []).push(b.textContent);
    }
    screens.push({ day: g.day, byDir, n: dirs.length });
    dirs[0].fire('click');
    continue;
  }
  const rollIdx = ch.findIndex((b) => b.textContent.includes('掷骰'));
  if (rollIdx >= 0) { ch[rollIdx].fire('click'); continue; }
  if (ch.length) { ch[ch.length - 1].fire('click'); continue; }
  const before = timers.length;
  drain();
  if (timers.length === before && acts().length === 0) break;
}

for (const s of screens) {
  const dupes = Object.entries(s.byDir).filter(([, arr]) => arr.length > 1);
  if (dupes.length) {
    fail++;
    console.log(`FAIL 第 ${s.day} 天：方向 ${dupes.map(([d, arr]) => `${d}×${arr.length}`).join(' ')} 出现多个按钮`);
    for (const [d, arr] of dupes) for (const t of arr) console.log(`        ${d}: ${t}`);
    continue;
  }
  // 按钮数必须等于方向数 —— 既不许重复，也不许某个方向没有按钮（那会让它点不到）。
  if (s.n !== Object.keys(s.byDir).length) {
    fail++;
    console.log(`FAIL 第 ${s.day} 天：按钮数 ${s.n} ≠ 方向数 ${Object.keys(s.byDir).length}`);
    continue;
  }
  pass++;
}

if (!screens.length) {
  console.log('FAIL 一屏方向屏都没走到 —— 这条测试没牙（它必须能触到方向屏）');
  process.exitCode = 1;
} else {
  console.log(`  ok  推挤+合成：${pass} 屏方向屏每方向恰好一个按钮（共 ${screens.length} 屏）`);
}
if (fail) {
  console.log(`FAIL  ${fail}/${screens.length} 屏每方向不止一个按钮`);
  process.exitCode = 1;
}
assert.ok(screens.length > 0, '没走到方向屏，测试无意义');
