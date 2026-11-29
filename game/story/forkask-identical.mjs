// 已有的方向屏里，有多少张是「两边后果一模一样」的？（那些就是「每个路口多点一下」）
//
//   TMPDIR=/tmp node game/story/forkask-identical.mjs
//   TMPDIR=/tmp M12_SEEDS=1,13,26 node game/story/forkask-identical.mjs
//
// 口径：只看**玩家回合**的 `dir` 屏（`pendingDir.length >= 2`）。每个候选方向用
// `previewDir()` 推演一次，读数取 (落点付租, 可买地块集合)。全部候选的读数完全相同 ⇒ 平凡屏。
// 一个种子一个子进程（BOARD 是 import 时钉死的）。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AS_CHILD = process.env.M12_ID_SEED !== undefined;
const SEEDS = process.env.M12_SEEDS
  ? process.env.M12_SEEDS.split(',').map(Number).filter(Number.isFinite)
  : [...Array.from({ length: 60 }, (_, i) => i + 1), 99, 144, 256, 777];

if (!AS_CHILD) {
  const rows = [];
  for (const s of SEEDS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_ID_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) { console.error(`seed ${s} failed: ${(r.stderr || '').slice(-500)}`); process.exit(1); }
    rows.push(JSON.parse(r.stdout));
  }
  const all = rows.flatMap((r) => r.screens.map((x) => ({ seed: r.seed, ...x })));
  const ties = all.filter((x) => x.identical);
  const out = {
    seeds: SEEDS.length,
    playerDirScreens: all.length,
    screensPerGame: +(all.length / SEEDS.length).toFixed(2),
    identicalScreens: ties.length,
    identicalPerGame: +(ties.length / SEEDS.length).toFixed(2),
    gamesWithIdentical: new Set(ties.map((x) => x.seed)).size,
    identicalByDay: ties.reduce((m, x) => (m[x.day] = (m[x.day] || 0) + 1, m), {}),
    firstScreenDay: Object.fromEntries(rows.map((r) => [r.seed, r.screens[0] ? r.screens[0].day : null])),
    seed1: rows.find((r) => r.seed === 1)?.screens || [],
    rows: rows.map((r) => ({ seed: r.seed, screens: r.screens })),
  };
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
}

const SEED = Number(process.env.M12_ID_SEED);
globalThis.location = { search: `?seed=${SEED}` };
const eng = await import('../src/engine.js');

const COST = 4000;
const g = eng.makeGame();
const screens = [];
let guard = 0;
while (g.phase !== 'over' && g.day <= 60 && guard++ < 200000) {
  if (g.phase === 'idle') { eng.rollDice(g); eng.advance(g); continue; }
  if (g.phase === 'moving' && g.pendingDir) {
    if (g.active === 0 && g.pendingDir.length >= 2) {
      const rows = g.pendingDir.map((d) => {
        const pv = eng.previewDir(g, d);
        if (!pv || pv.unknown || pv.seat === null) return { d, unknown: true };
        const land = g.cells[pv.seat];
        const at = { ...g.players[0], seat: pv.seat };
        const cells = eng.buyableNear(g, at).map((c) => `${c.col},${c.row}`).sort();
        const vacant = eng.vacantNear(g, at).map((c) => `${c.col},${c.row}`).sort();
        return { d, seat: `${land.col},${land.row}`, rent: eng.landingRent(g, pv.seat), cells, vacant };
      });
      const known = rows.filter((r) => !r.unknown);
      // 「一样」= 每个候选的付租与可买地块集合都相同（落点可以不同）。
      const sig = (r) => `${r.rent}|${r.cells.join(';')}`;
      const sig2 = (r) => `${r.rent}|${r.cells.join(';')}|${r.vacant.join(';')}`;
      const identical = known.length === rows.length && new Set(known.map(sig)).size === 1;
      const identicalWide = known.length === rows.length && new Set(known.map(sig2)).size === 1;
      screens.push({ day: g.day, dirs: g.pendingDir.slice(), identical, identicalWide, rows });
    }
    eng.chooseDir(g, g.pendingDir[0]);
    eng.advance(g);
    continue;
  }
  if (g.phase === 'decide') {
    const a = g.players[g.active];
    const o = eng.buyableNear(g, a);
    if (o.length && a.cash >= COST) eng.buy(g, o[0].col, o[0].row); else eng.declineBuy(g);
    eng.endTurn(g);
    continue;
  }
  break;
}
console.log(JSON.stringify({ seed: SEED, screens }));
