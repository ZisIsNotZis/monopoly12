// 负对照：证明 ui.smoke.mjs 真能抓住「渲染函数引用一个不存在的常量」。
//
// #439 的真 bug：插闸门代码时把 `const DIRS` 挤掉了。`node --check` 绿、引擎单测绿，
// 页面却白屏。而且它不是首帧就白 —— `DIRS` 只在**待选方向**那一支里被引用，
// 所以页面要抽完骰撞了墙才崩。我第一次写这个负对照只做了「导入不抛」，它白白通过了，
// 恰好把这一点暴露出来：负对照必须走与冒烟测试相同的那条分支。
//   node game/test/negctl.mjs
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { installDom } from './dom-stub.mjs';

const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const dropped = src.replace(/^const DIRS = \{[^\n]*\n/m, '');
if (dropped === src) {
  console.log('FAIL  没找到 const DIRS 行，负对照本身失效');
  process.exit(1);
}

const TMP = new URL('../src/main.__negctl.js', import.meta.url);
writeFileSync(TMP, dropped);

const { registry } = installDom({ search: '' });
let threw = null;
try {
  await import(TMP.href);
  // 走到待选方向那一支：与 ui.smoke.mjs 的选方向用例同构。
  const api = globalThis.__monopoly12;
  const g = api.g;
  g.active = 0;
  g.phase = 'moving';
  g.momentum = 4;
  const cell = g.cells.find((c) => c.kind === 'road');
  g.players[0].seat = cell.row * 7 + cell.col;
  g.players[0].facing = '东';
  g.pendingDir = ['东', '南'];
  api.render();
} catch (e) {
  threw = e;
} finally {
  try { unlinkSync(TMP); } catch {}
}

if (threw && /DIRS/.test(String(threw.message))) {
  console.log('  ok  删掉 DIRS 后，走到待选方向分支确实报错：' + threw.message);
  console.log('\n1 条通过（负对照成立：冒烟测试有牙，且必须走候选分支才是牙）');
} else {
  console.log('FAIL  删掉 DIRS 后没报错，冒烟测试抓不住这类错');
  console.log('      threw =', threw && threw.message);
  console.log('      渲染出来的候选格数 =', registry.get('board').children.length);
  process.exitCode = 1;
}
