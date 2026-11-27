// 「第三个可当场核对的量」能不能把盲屏分开？
//
//   node game/story/third-quantity-probe.mjs
//   M12_SEEDS=600 M12_OUT=game/story/third-quantity-probe.json node game/story/third-quantity-probe.mjs
//
// 背景（T35，600 局）：方向屏里 **316/600 张**两行读数完全一样（落点付租相同、可买块数也相同），
// 而其中 **315/316 张**选错一边终局仍会差钱（中位 564）。也就是说这些屏上「没有差别」是假的，
// 只是屏只印了两个量、而这两个量恰好相等。
//
// 这一支只回答一个问题：**有没有第三个量，能在这 316 张屏上把两边分开？**
// 「能分开」是写进屏的**必要条件**（T34 的教训：先量再有话说）。
// 另外还量这个量分得准不准：分开之后，值大的那一边是不是真的终局更好。
//
// 候选量（都能当场从盘面/引擎读出来，不需要预测）：
//   steps     这条方向会走几格（previewDir().steps）
//   run       从落点继续直行还能走几格（straightRun）
//   ownNear   落点四邻里自己的地有几块
//   myDist    落点离自己所有地的最近距离（没有地时为 null）
//   wall      这条方向是否一步就走不动（steps === 0）
//   leftOver  这一走会浪费几步（momentum - steps）
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, assetsOf, botPlan,
  dirCandidates, previewDir, landingRent, buyableNear } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = process.env.M12_SEEDS
  ? Array.from({ length: Number(process.env.M12_SEEDS) }, (_, i) => i + 1)
  : [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

function playOut(g) {
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) { chooseDir(g, botPlan(g).dir); advance(g); continue; }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      const actor = g.players[g.active];
      if (p.type === 'buy' && actor.cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
  const me = g.players[0];
  return me.bankrupt ? 0 : assetsOf(g, me);
}

const ownLands = (g) => g.cells.filter((c) => c.owner === 'you');

function quantities(g, pv, d) {
  const t = g.cells[pv.seat];
  const lands = ownLands(g);
  const nb = (cell) => Object.entries({ 东: [1, 0], 南: [0, 1], 西: [-1, 0], 北: [0, -1] })
    .map(([_, [dc, dr]]) => g.cells.find((c) => c.col === cell.col + dc && c.row === cell.row + dr))
    .filter(Boolean);
  const ownNear = nb(t).filter((c) => c.owner === 'you').length;
  const myDist = lands.length
    ? Math.min(...lands.map((c) => Math.abs(c.col - t.col) + Math.abs(c.row - t.row)))
    : null;
  const opp = g.players.find((x) => x.id !== 'you');
  const oppCell = opp ? g.cells[opp.seat] : null;
  const oppDist = oppCell ? Math.abs(oppCell.col - t.col) + Math.abs(oppCell.row - t.row) : null;
  const oppNear = nb(t).filter((c) => c.owner && c.owner !== 'you').length;
  const ground2 = g.cells.filter((c) => {
    const dd = Math.abs(c.col - t.col) + Math.abs(c.row - t.row);
    return dd >= 1 && dd <= 2 && c.kind === 'ground';
  }).length;
  const vacant2 = g.cells.filter((c) => {
    const dd = Math.abs(c.col - t.col) + Math.abs(c.row - t.row);
    return dd >= 1 && dd <= 2 && c.kind === 'ground' && c.owner === null;
  }).length;
  return {
    d,
    steps: pv.steps,
    ownNear,
    myDist,
    leftOver: g.momentum - pv.steps,
    oppDist,
    oppNear,
    ground2,
    vacant2,
  };
}

const KEYS = ['steps', 'ownNear', 'myDist', 'leftOver', 'oppDist', 'oppNear', 'ground2', 'vacant2'];
const result = {
  seeds: SEEDS.length,
  blindScreens: 0,
  consequentialBlind: 0,
  byKey: {},
  accuracy: {},
};
for (const k of KEYS) { result.byKey[k] = 0; result.accuracy[k] = { judged: 0, right: 0 }; }

for (const seed of SEEDS) {
  const g = makeGame();
  g.rng = makeRng(seed);
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      if (g.active === 0) {
        const rows = [];
        for (const d of dirCandidates(g)) {
          const pv = previewDir(g, d);
          if (!pv || pv.unknown || pv.seat === null) continue;
          rows.push({ rent: landingRent(g, pv.seat),
            lots: buyableNear(g, { ...g.players[0], seat: pv.seat }).length,
            ...quantities(g, pv, d) });
        }
        if (rows.length >= 2) {
          const blind = new Set(rows.map((r) => `${r.rent}/${r.lots}`)).size === 1;
          if (blind) {
            result.blindScreens += 1;
            const arms = rows.map((r) => {
              const sim = structuredClone(g);
              chooseDir(sim, r.d);
              advance(sim);
              return { d: r.d, assets: playOut(sim) };
            });
            if (Math.max(...arms.map((a) => a.assets)) > Math.min(...arms.map((a) => a.assets))) {
              result.consequentialBlind += 1;
            }
            for (const k of KEYS) {
              const vals = rows.map((r) => r[k]);
              const distinct = new Set(vals.map((v) => JSON.stringify(v))).size > 1;
              if (distinct) result.byKey[k] += 1;
              // 分得开的时候，值大的那一边是不是终局更好？（只算分得开的屏）
              if (distinct && vals.every((v) => v !== null)) {
                const lo = rows.slice().sort((a, b) => a[k] - b[k])[0];
                const hi = rows.slice().sort((a, b) => b[k] - a[k])[0];
                const la = arms.find((a) => a.d === lo.d).assets;
                const ha = arms.find((a) => a.d === hi.d).assets;
                result.accuracy[k].judged += 1;
                if (ha > la) result.accuracy[k].right += 1;
              }
            }
          }
        }
      }
      chooseDir(g, botPlan(g).dir); advance(g); continue;
    }
    if (g.phase === 'decide') {
      const p = botPlan(g);
      const actor = g.players[g.active];
      if (p.type === 'buy' && actor.cash >= COST) buy(g, p.cell.col, p.cell.row);
      else declineBuy(g);
      endTurn(g);
      continue;
    }
    break;
  }
}

console.log(`骰序 ${result.seeds} 个 · 两行读数完全相同的方向屏 ${result.blindScreens} 张`
  + `（其中终局真有差别的 ${result.consequentialBlind} 张）`);
console.log('');
console.log('候选第三量在这 316 张屏上「能把两边分开」的张数，以及分开后值大的一边是否真的更好：');
for (const k of KEYS) {
  const a = result.accuracy[k];
  console.log(`  ${k.padEnd(9)} 能分开 ${String(result.byKey[k]).padStart(3)}/${result.blindScreens}`
    + `  · 分开时判对 ${a.right}/${a.judged}`
    + `${a.judged ? `（${((a.right / a.judged) * 100).toFixed(0)}%）` : ''}`);
}

const out = { probe: 'third-quantity-probe', ...result };
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}
// 门禁用它：重算一遍并与已提交的 JSON 逐条比。没有这一步，「跑了一次」什么都不证明。
if (process.env.M12_EXPECT) {
  const fs = await import('node:fs');
  const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
  const bad = [];
  if (JSON.stringify(out.byKey) !== JSON.stringify(want.byKey)) bad.push('byKey 变了');
  if (JSON.stringify(out.accuracy) !== JSON.stringify(want.accuracy)) bad.push('accuracy 变了');
  for (const k of ['seeds', 'blindScreens', 'consequentialBlind']) {
    if (out[k] !== want[k]) bad.push(`${k}: 现在 ${out[k]}，已提交 ${want[k]}`);
  }
  if (bad.length) {
    console.error('THIRD-QUANTITY DRIFT（与已提交证据不一致，文档里的数已过期）:');
    for (const b of bad) console.error('  · ' + b);
    process.exit(1);
  }
  console.log('THIRD-QUANTITY: 与已提交证据逐条一致');
}
