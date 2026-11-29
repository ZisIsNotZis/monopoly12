// 一个可复现的两臂回执：找到第一个岔口、把两边的读数与两支的终局都写出来。
//
//   TMPDIR=/tmp M12_SEED=1 node game/story/forkask-receipt.mjs
//   TMPDIR=/tmp node game/story/forkask-receipt.mjs      # 扫一批种子，挑两臂差别最大的
//
// 打法（两臂相同）：买得起就买第一块，不抵押；之后遇到岔口一律「往前走」；
// 对手用引擎自带打法。两臂都走到第 60 天或破产。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AS_CHILD = process.env.M12_RC_SEED !== undefined;
const SEEDS = process.env.M12_SEEDS
  ? process.env.M12_SEEDS.split(',').map(Number).filter(Number.isFinite)
  : Array.from({ length: 40 }, (_, i) => i + 1);

if (!AS_CHILD) {
  const rows = [];
  for (const s of SEEDS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_RC_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) { console.error(`seed ${s}: ${(r.stderr || '').slice(-500)}`); process.exit(1); }
    rows.push(JSON.parse(r.stdout));
  }
  const withFork = rows.filter((r) => r.fork);
  // 挑「两臂差别最大」的那几个，供报告引用。
  const ranked = withFork.slice().sort((a, b) => Math.abs(b.arms.stay.assets - b.arms.turn.assets) - Math.abs(a.arms.stay.assets - a.arms.turn.assets));
  const out = {
    seeds: SEEDS.length,
    asked: withFork.length,
    picked: ranked.slice(0, 6),
    defaultSeed: rows.find((r) => r.seed === 1) || null,
  };
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
}

const SEED = Number(process.env.M12_RC_SEED);
globalThis.location = { search: `?seed=${SEED}` };
const eng = await import('../src/engine.js');
const fk = await import('../src/forkask.js');

const COST = 4000;
/** 走到第一个岔口（不进它）。返回那一刻的拷贝 + 已发生的动作序列（给浏览器回放）。 */
function walkToFork() {
  const g = eng.makeGame();
  const script = [];
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 200000) {
    if (g.phase === 'idle') {
      eng.rollDice(g);
      fk.armForkAsk(g);
      script.push({ act: 'roll', day: g.day });
      if (eng.advance(g) === 'fork') return { g, script };
      continue;
    }
    if (g.phase === 'moving' && g.pendingDir) {
      script.push({ act: 'dir', d: g.pendingDir[0], day: g.day });
      eng.chooseDir(g, g.pendingDir[0]);
      eng.advance(g);
      continue;
    }
    if (g.phase === 'decide') {
      const a = g.players[g.active];
      const o = eng.buyableNear(g, a);
      if (o.length && a.cash >= COST) {
        script.push({ act: 'buy', at: `${o[0].col},${o[0].row}`, day: g.day });
        eng.buy(g, o[0].col, o[0].row);
      } else {
        script.push({ act: 'decline', day: g.day });
        eng.declineBuy(g);
      }
      eng.endTurn(g);
      continue;
    }
    break;
  }
  return { g, script };
}

const { g, script } = walkToFork();
const reading = fk.forkScreen(g);
if (!reading) { console.log(JSON.stringify({ seed: SEED, fork: null, script })); process.exit(0); }

const stay = fk.cloneGame(g);
const turn = fk.cloneGame(g);
const stayed = fk.stayAtFork(stay);
const went = fk.goAtFork(turn);
if (went) eng.advance(turn);
const arms = { stay: fk.playOut(stay), turn: fk.playOut(turn) };
console.log(JSON.stringify({
  seed: SEED, fork: {
    day: g.day, momentum: g.momentum, here: reading.here,
    stay: { rent: reading.stay.rent, lots: reading.stay.lots, vacant: reading.stay.vacant },
    turn: { d: reading.turn.d, col: reading.turn.col, row: reading.turn.row,
      steps: reading.turn.steps, rent: reading.turn.rent, lots: reading.turn.lots, vacant: reading.turn.vacant },
    lines: fk.forkLines(reading),
    immediate: { stayedOk: stayed, wentOk: went,
      staySeat: stay.players[0].seat, turnSeat: turn.players[0].seat,
      stayBuy: (stay.pendingBuy || []).map((c) => `${c.col},${c.row}`),
      turnBuy: (turn.pendingBuy || []).map((c) => `${c.col},${c.row}`) },
  },
  arms, script: script.slice(-24), scriptLen: script.length,
}));
