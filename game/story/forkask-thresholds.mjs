// 每一个「撞墙后只剩一格」的停点都记下来，之后离线比较几种判据的**频率**与**是否平凡**。
//
//   TMPDIR=/tmp M12_SEEDS=1,2,3 node game/story/forkask-thresholds.mjs
//   TMPDIR=/tmp node game/story/forkask-thresholds.mjs      # 默认 200 个种子
//
// 为什么要这样：判据不能凭手感定。要同时看三件事 ——
//   ① 频率：一局问几次（主人要「中段自然遇到一次」，不能一年碰不上一次）；
//   ② 平凡：两边里有一边「更便宜 + 能买的地是对方超集」时，问一下只是多点一次；
//   ③ 可达：默认入口那个种子（BOARD 默认 seed 1）自己得碰得到。
// 所以这里**不做取舍**，只把原始读数全记下来；选哪条判据由 `.scratch/forkask/RESULT.md` 里
// 的数决定，脚本本身不预设结论。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AS_CHILD = process.env.M12_TH_SEED !== undefined;
const SEEDS = process.env.M12_SEEDS
  ? process.env.M12_SEEDS.split(',').map(Number).filter(Number.isFinite)
  : Array.from({ length: 200 }, (_, i) => i + 1);

if (!AS_CHILD) {
  const rows = [];
  for (const s of SEEDS) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_TH_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) { console.error(`seed ${s} failed: ${(r.stderr || '').slice(-600)}`); process.exit(1); }
    rows.push(JSON.parse(r.stdout));
  }
  const stops = rows.flatMap((r) => r.stops.map((x) => ({ seed: r.seed, ...x })));
  const sub = (a, b) => a.every((k) => b.includes(k));
  // 两套读数口径都要看：
  //   narrow = 只算「现在买得起的地」（方向屏那一列的口径）；
  //   wide   = 算「无主地」（买不起的也算 —— 这作游戏里抵押/攒钱后能买，是真实的未来选项）。
  const classify = (x, legs = 'cells') => {
    const S = x.stay[legs] || [];
    const T = x.turn[legs] || [];
    const sameSet = S.length === T.length && sub(S, T);
    if (sameSet) return 'sameSet';
    const turnDominates = x.turn.rent <= x.stay.rent && sub(S, T);
    const stayDominates = x.stay.rent <= x.turn.rent && sub(T, S);
    if (turnDominates || stayDominates) return 'dominated';
    if (!S.length || !T.length) return 'oneSideEmpty';
    return 'choice';
  };
  for (const x of stops) { x.kind = classify(x); x.kindWide = classify(x, 'vacant'); }
  const perGame = (f) => stops.filter(f).length / SEEDS.length;
  const gamesWith = (f) => new Set(stops.filter(f).map((x) => x.seed)).size;
  const out = {
    seeds: SEEDS.length,
    evaluatedStops: stops.length,
    kinds: stops.reduce((m, x) => (m[x.kind] = (m[x.kind] || 0) + 1, m), {}),
    // 三种候选判据（频率 + 覆盖率）
    R1_setsDiffer: { stops: stops.filter((x) => x.kind !== 'sameSet').length,
      perGame: +perGame((x) => x.kind !== 'sameSet').toFixed(2),
      games: gamesWith((x) => x.kind !== 'sameSet') },
    R2_nonDominated: { stops: stops.filter((x) => x.kind === 'choice').length,
      perGame: +perGame((x) => x.kind === 'choice').toFixed(2),
      games: gamesWith((x) => x.kind === 'choice') },
    R3_bothBuyAndDiffer: { stops: stops.filter((x) => x.kind === 'choice' || x.kind === 'oneSideEmpty').length,
      perGame: +perGame((x) => x.kind === 'choice' || x.kind === 'oneSideEmpty').toFixed(2),
      games: gamesWith((x) => x.kind === 'choice' || x.kind === 'oneSideEmpty') },
    byDayChoice: stops.filter((x) => x.kind === 'choice')
      .reduce((m, x) => (m[x.day] = (m[x.day] || 0) + 1, m), {}),
    byDayR1: stops.filter((x) => x.kind !== 'sameSet')
      .reduce((m, x) => (m[x.day] = (m[x.day] || 0) + 1, m), {}),
    // 默认入口种子（BOARD.seed 默认 1）自己碰到几次
    seed1: rows.find((r) => r.seed === 1)?.stops.map((x) => ({ day: x.day, kind: x.kind })) || [],
    stops,
  };
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
}

const SEED = Number(process.env.M12_TH_SEED);
globalThis.location = { search: `?seed=${SEED}` };
const eng = await import('../src/engine.js');
const fk = await import('../src/forkask.js');

const COST = 4000;
const g = eng.makeGame();
// 量具：每个候选停点都停下来（读数全记下），判据离线比较。
g.forkAudit = true;
const stops = [];
let guard = 0;
while (g.phase !== 'over' && g.day <= 60 && guard++ < 200000) {
  if (g.phase === 'idle') {
    eng.rollDice(g);
    fk.armForkAsk(g);
    const ph = eng.advance(g);
    if (ph === 'fork') {
      // 这一下被规则拦下来了 —— 记下读数，然后照「往前走」继续（不打乱骰序）。
      const r = eng.forkReading(g);
      if (r) stops.push({ day: g.day,
        stay: { rent: r.stay.rent, cells: r.stay.cells, lots: r.stay.lots,
          vacant: r.stay.vacant || [] },
        turn: { d: r.turn.d, rent: r.turn.rent, cells: r.turn.cells, lots: r.turn.lots,
          steps: r.turn.steps, vacant: r.turn.vacant || [] } });
      fk.goAtFork(g);
      eng.advance(g);
    }
    continue;
  }
  if (g.phase === 'moving' && g.pendingDir) { eng.chooseDir(g, g.pendingDir[0]); eng.advance(g); continue; }
  if (g.phase === 'decide') {
    const a = g.players[g.active];
    const o = eng.buyableNear(g, a);
    if (o.length && a.cash >= COST) eng.buy(g, o[0].col, o[0].row); else eng.declineBuy(g);
    eng.endTurn(g);
    continue;
  }
  break;
}
console.log(JSON.stringify({ seed: SEED, stops }));
