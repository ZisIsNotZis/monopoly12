// 上膛范围：一个 URL 模式一个子进程（`tuning.js` 在 import 时钉死；同一进程里换 location 不换模块图）。
//   TMPDIR=/tmp node game/story/forkask-modes.mjs
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MODES = ['', '?seed=1', '?seed=13', '?forkask=never', '?trial=road-collapse&seed=5',
  '?push=1', '?merge=1', '?dig=1', '?rent=100', '?map=old-flat&seed=1'];

if (process.env.M12_MODE_CHILD === undefined) {
  const rows = [];
  for (const q of MODES) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_MODE_CHILD: q }, encoding: 'utf8', maxBuffer: 1 << 22 });
    if (r.status !== 0) { console.error(`mode ${q || '(default)'} failed: ${(r.stderr || '').slice(-400)}`); process.exit(1); }
    rows.push(JSON.parse(r.stdout));
  }
  const wrong = rows.filter((r) => r.expectedOn !== r.forkOn);
  console.log(JSON.stringify({ modes: rows, allMatchExpectation: wrong.length === 0,
    wrong: wrong.map((r) => r.query) }, null, 1));
  process.exit(wrong.length ? 1 : 0);
}

globalThis.location = { search: process.env.M12_MODE_CHILD };
const m = await import('../src/forkask.js');
const { modeOf } = await import('../src/tuning.js');
// 期望：只有「普通入口 与 ?forkask 对照臂」上膛；任何实验盘/试玩都不上膛。
const q = process.env.M12_MODE_CHILD;
const expectedOn = !/trial=|(^|[?&])(push|merge|dig)=1|rent=/.test(q) && !q.includes('forkask=never');
console.log(JSON.stringify({ query: q || '(default)', mode: modeOf(), forkOn: m.FORK_ON, expectedOn }));
