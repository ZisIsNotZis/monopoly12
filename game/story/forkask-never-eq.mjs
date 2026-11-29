// `?forkask=never` 这一臂必须与发布版 c91dc6c 的整局逐字节相同（不是「看起来一样」）。
//
//   TMPDIR=/tmp node game/story/forkask-never-eq.mjs
//   M12_SEEDS=1,13,26 node game/story/forkask-never-eq.mjs
//
// 做法：一个种子一个子进程（BOARD 由 import 前的地址栏决定），在同一份代码里跑两遍：
//   ① `forkAsk:false`（= 发布版的行为，新分支一行都不执行）
//   ② `forkAsk:true` 但**从不上膛**（`armForkAsk` 不调用）—— 证明「上膛」是唯一开关。
// 每回合抓一份快照（现金/存款/座位/朝向/日/天/日志全量 + rng.state），逐字节比。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AS_CHILD = process.env.M12_SEED !== undefined;
const SEEDS = process.env.M12_SEEDS
  ? process.env.M12_SEEDS.split(',').map(Number).filter(Number.isFinite)
  : [1, 2, 5, 13, 26, 99, 144, 256, 777];

if (!AS_CHILD) {
  let allSame = true;
  for (const s of SEEDS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) { console.error(`seed ${s} failed: ${(r.stderr || '').slice(-500)}`); process.exit(1); }
    const o = JSON.parse(r.stdout);
    console.log(`seed ${s}: turns ${o.turns} ${o.same ? 'IDENTICAL' : 'DIFFERS at ' + o.firstDiff}`);
    if (!o.same) allSame = false;
  }
  console.log(allSame ? 'ALL IDENTICAL' : 'DRIFT');
  process.exit(allSame ? 0 : 1);
}

const SEED = Number(process.env.M12_SEED);
globalThis.location = { search: `?seed=${SEED}` };
const eng = await import('../src/engine.js');
const fk = await import('../src/forkask.js');

const COST = 4000;
const snap = (g) => JSON.stringify({
  day: g.day, active: g.active, phase: g.phase, momentum: g.momentum,
  players: g.players.map((p) => [p.id, p.cash, p.deposit, p.seat, p.facing, p.wallHits, p.bankrupt]),
  cells: g.cells.map((c) => [c.owner, !!c.built, c.content, c.kind]),
  rng: g.rng.state, log: g.log, logIds: g.logIds || [],
});

function run(forkAsk) {
  const g = eng.makeGame({ forkAsk });
  const snaps = [];
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 100000) {
    if (g.phase === 'idle') { eng.rollDice(g); eng.advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { eng.chooseDir(g, g.pendingDir[0]); eng.advance(g); continue; }
    if (g.phase === 'decide') {
      const a = g.players[g.active];
      const o = eng.buyableNear(g, a);
      if (o.length && a.cash >= COST) eng.buy(g, o[0].col, o[0].row); else eng.declineBuy(g);
      eng.endTurn(g);
      snaps.push(snap(g));
      continue;
    }
    break;
  }
  snaps.push(snap(g));
  return snaps;
}

const a = run(false);
const b = run(true);  // 从不上膛 ⇒ 新分支永不执行
let firstDiff = null;
const n = Math.max(a.length, b.length);
for (let i = 0; i < n; i++) {
  if (a[i] !== b[i]) {
    const x = JSON.parse(a[i] || '{}');
    const y = JSON.parse(b[i] || '{}');
    const keys = [];
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) keys.push(k);
    }
    const la = x.log || [];
    const lb = y.log || [];
    let li = 0;
    while (li < la.length && la[li] === lb[li]) li++;
    firstDiff = `turn ${i} keys=${keys.join(',')} at log[${li}] A=${JSON.stringify(la[li])} B=${JSON.stringify(lb[li])}`;
    break;
  }
}
void fk;
console.log(JSON.stringify({ seed: SEED, turns: a.length, same: firstDiff === null, firstDiff }));
