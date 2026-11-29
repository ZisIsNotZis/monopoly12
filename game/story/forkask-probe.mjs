// 撞墙岔口「该不该问」的普查 + 两臂终局。一个种子一个子进程（BOARD 由 ?seed= 决定）。
//
//   TMPDIR=.scratch/tmp node game/story/forkask-probe.mjs
//   M12_SEEDS=5,13,26 node game/story/forkask-probe.mjs
//
// 口径：
//   · 只算**玩家回合**在「撞墙后只剩一格可走」处遇到的岔口（`dirCandidates().length === 1`、
//     `momentum > 0`）—— 这就是新规则唯一可能停下来的地方。
//   · `asks` = 两边（留在这里 vs 往前走）的付租或可买块数不同 ⇒ 会问。
//   · `ties` = 两个读数都一样 ⇒ 不问（负对照：这一档必须真的不问）。
//   · 每个种子的**第一个**真岔口克隆两支：留 / 走，之后同一套打法打到终局。
//   · `neverEnd` = 同种子、`?forkask=never`（= c91dc6c 的规则）走完的终局。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AS_CHILD = process.env.M12_SEED !== undefined;
// 默认 200 个种子：报给主人的频率要用宽样本（44 个太小，单一种子的权重太高）。
const SEEDS = process.env.M12_SEEDS
  ? process.env.M12_SEEDS.split(',').map(Number).filter(Number.isFinite)
  : Array.from({ length: 200 }, (_, i) => i + 1);

if (!AS_CHILD) {
  const rows = [];
  for (const s of SEEDS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) { console.error(`seed ${s} failed: ${(r.stderr || '').slice(-800)}`); process.exit(1); }
    rows.push(JSON.parse(r.stdout));
  }
  const asks = rows.flatMap((r) => r.asks.map((a) => ({ seed: r.seed, ...a })));
  const out = {
    seeds: SEEDS.length,
    seedsWithAtLeastOneAsk: rows.filter((r) => r.asks.length).length,
    totalForcedTurnStops: rows.reduce((n, r) => n + r.stopped, 0),
    totalAsks: asks.length,
    totalTies: rows.reduce((n, r) => n + r.ties.length, 0),
    asksByDay: Object.fromEntries([...new Set(asks.map((a) => a.day))].sort((a, b) => a - b)
      .map((d) => [d, asks.filter((a) => a.day === d).length])),
    armsDiffer: rows.filter((r) => r.arms && (r.arms.stay.assets !== r.arms.turn.assets
      || r.arms.stay.bankrupt !== r.arms.turn.bankrupt)).map((r) => r.seed),
    asksByKind: asks.reduce((m, a) => (m[a.kind] = (m[a.kind] || 0) + 1, m), {}),
    decisions: asks.filter((a) => a.kind !== 'go').length,
    decisionsPerGame: +(asks.filter((a) => a.kind !== 'go').length / SEEDS.length).toFixed(2),
    decisionsByDay: Object.fromEntries([...new Set(asks.filter((a) => a.kind !== 'go').map((a) => a.day))]
      .sort((a, b) => a - b).map((d) => [d, asks.filter((a) => a.kind !== 'go' && a.day === d).length])),
    asks,
    perSeed: rows.map(({ seed, stopped, asks: a, ties, end, neverEnd, arms }) => ({ seed, stopped, asks: a, ties, end, neverEnd, arms })),
  };
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
}

const SEED = Number(process.env.M12_SEED);
const boot = (q) => { globalThis.location = { search: q }; };
boot(`?seed=${SEED}`);
const eng = await import('../src/engine.js');
const fk = await import('../src/forkask.js');
const { ROAD_COLLAPSE_TRIAL: _t, ...tuning } = await import('../src/tuning.js');
void _t; void tuning;

const COST = 3000 + 1000;
const endOf = (g) => {
  const me = g.players[0];
  return { day: g.day, assets: me.bankrupt ? 0 : eng.assetsOf(g, me), bankrupt: !!me.bankrupt };
};

/** 走一局。`ask` = 是否启用新规则；`fork` = 在第一个真岔口克隆两臂。
 *  `stops` = 所有「撞墙后只剩一格可走」的玩家停点（新规则唯一可能问人的地方），
 *  `ties` = 其中被判定「两边一样」而没问的（负对照）。 */
function play(ask, snapshot) {
  const g = eng.makeGame({ forkAsk: ask });
  const asks = [];
  const ties = [];
  let stopped = 0;
  let stops = 0;
  let autoTurns = 0;
  const since = () => g.log.length;
  let arms = null;
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 200000) {
    if (g.phase === 'idle') {
      eng.rollDice(g);
      if (ask) fk.armForkAsk(g);
      const mark = since();
      const ph = eng.advance(g);
      autoTurns += g.log.slice(mark).filter((l) => l.includes('只有一条路可走，自动转')).length;
      if (ask && ph === 'fork') {
        stopped += 1;
        const c = fk.forkOpen(g);
        if (c) {
          // dRent = 留比走多付多少租（正 = 留更贵）；dLots = 走比留多几块可买。
          // kind：go = 走两边都不差（走更便宜且地不少）→ 玩家不会留；
          //       stay = 留两边都不差；trade = 各赢一项（真正的取舍）。
          const dRent = c.stay.rent - c.turn.rent;
          const dLots = c.turn.lots - c.stay.lots;
          const kind = dRent > 0 && dLots >= 0 ? 'go'
            : dRent < 0 && dLots <= 0 ? 'stay'
              : dRent === 0 ? (dLots === 0 ? 'same' : dLots > 0 ? 'go' : 'stay') : 'trade';
          asks.push({ day: g.day, here: c.here, stay: c.stay, turn: c.turn, dRent, dLots, kind });
          if (snapshot && !arms) {
            const a = fk.cloneGame(g);
            const b = fk.cloneGame(g);
            fk.stayAtFork(a);
            fk.goAtFork(b);
            eng.advance(b);
            arms = { stay: fk.playOut(a), turn: fk.playOut(b) };
          }
          fk.goAtFork(g);
          eng.advance(g);
        } else {
          const rr = eng.forkReading(g);
          ties.push({ day: g.day, at: c === null ? null : c.here,
            sameSet: !!(rr && rr.sameSet), dominated: !!(rr && rr.dominated) });
          fk.goAtFork(g);
          eng.advance(g);
        }
      }
      continue;
    }
    if (g.phase === 'moving' && g.pendingDir) {
      eng.chooseDir(g, g.pendingDir[0]);
      eng.advance(g);
      continue;
    }
    if (g.phase === 'decide') {
      const actor = g.players[g.active];
      const opts = eng.buyableNear(g, actor);
      if (opts.length && actor.cash >= COST) eng.buy(g, opts[0].col, opts[0].row);
      else eng.declineBuy(g);
      eng.endTurn(g);
      continue;
    }
    break;
  }
  return { end: endOf(g), asks, ties, stopped, stops, autoTurns, arms,
    checked: g.forkChecked || 0, rejected: g.forkRejected || 0 };
}

const withRule = play(true, true);
// 对照臂必须换一份模块图（FORK_ON 在 import 时定死）——所以用环境变量再起一个子进程不划算，
// 这里改成「同一份代码、ask=false」：`forkAsk` 不开时 advance() 与 c91dc6c 逐字节相同。
const never = play(false, false);
console.log(JSON.stringify({ seed: SEED, ...withRule, neverEnd: never.end, neverAutoTurns: never.autoTurns }, null, 1));
