// 为什么 82/135 的第一张方向屏「两臂付租相同」？先查结构性原因，再谈改规则。
//
//   node .rel16/why_tie.mjs
//
// 租金 = 落点四邻里「对手的地」块数 × ECON.rent。所以两臂租相同 ⇔ 两个落点四邻的对手地块数相同。
// 最早的几种可能：
//   ① 开局对手还没买地 ⇒ 两边都是 0 块 ⇒ 必然相同（结构性，改文案救不了）；
//   ② 对手有地，但两块落点都不挨着 ⇒ 仍然 0 对 0；
//   ③ 真有 1 对 2 这种差别时才有得选。
// 这一支对每个第一张方向屏记录：场上对手地块总数、两个落点各自的对手四邻数、以及租是否相同。
// 若「对手地块总数为 0」占大头，那结论是**这盘的前几天本来就没有租金信息**，
// 杠杆在「让早期也有可比的东西」，而不是在文案。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import fs from 'node:fs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(dirname(HERE));
const AS_CHILD = process.env.M12_SEED !== undefined;

if (!AS_CHILD) {
  const census = JSON.parse(fs.readFileSync(join(ROOT, 'game/story/first-fork-census.json'), 'utf8'));
  const seeds = [...new Set(census.separable.map((p) => p.seed))].sort((a, b) => a - b);
  const rows = [];
  for (const s of seeds) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, M12_SEED: String(s) }, encoding: 'utf8', maxBuffer: 1 << 26 });
    if (r.status !== 0) { console.error(`seed ${s}: ${(r.stderr || '').slice(-250)}`); process.exit(1); }
    rows.push(JSON.parse(r.stdout));
  }

  const ties = rows.filter((r) => r.rentA === r.rentB);
  const diffs = rows.filter((r) => r.rentA !== r.rentB);
  const bucket = (arr, key) => {
    const m = {};
    for (const r of arr) m[r[key]] = (m[r[key]] || 0) + 1;
    return m;
  };
  const out = {
    forks: rows.length,
    rentTies: ties.length,
    rentDiffers: diffs.length,
    // 关键：平局那一组里，场上对手地块总数的分布
    tiesOpponentLands: bucket(ties, 'oppLands'),
    differsOpponentLands: bucket(diffs, 'oppLands'),
    tiesWhereOpponentOwnsNothing: ties.filter((r) => r.oppLands === 0).length,
    tiesOppAdjacentBothZero: ties.filter((r) => r.adjA === 0 && r.adjB === 0).length,
    differsCases: diffs.map((r) => ({ seed: r.seed, day: r.day, adjA: r.adjA, adjB: r.adjB,
      rentA: r.rentA, rentB: r.rentB, oppLands: r.oppLands })),
    sampleTies: ties.slice(0, 5).map((r) => ({ seed: r.seed, day: r.day, adjA: r.adjA,
      adjB: r.adjB, oppLands: r.oppLands })),
  };
  if (process.env.M12_EXPECT) {
    const want = JSON.parse(fs.readFileSync(process.env.M12_EXPECT, 'utf8'));
    const bad = [];
    for (const k of ['forks', 'rentTies', 'rentDiffers', 'tiesWhereOpponentOwnsNothing',
      'tiesOppAdjacentBothZero']) {
      if (out[k] !== want[k]) bad.push(`${k}: ${out[k]} vs ${want[k]}`);
    }
    if (bad.length) {
      console.error('FORK-TIE-CAUSE DRIFT（与已提交证据不一致）:');
      for (const b of bad) console.error('  · ' + b);
      process.exit(1);
    }
    console.log(`FORK-TIE-CAUSE: 与已提交证据一致（${out.rentTies} 个平局里 ${out.tiesOppAdjacentBothZero} 个两处四邻都没有对手的地）`);
  } else {
    console.log(JSON.stringify(out, null, 2));
  }
  process.exit(0);
}

const SEED = Number(process.env.M12_SEED);
globalThis.location = { search: `?seed=${SEED}` };
const { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  buyableNear, landingRent, stopForecast, previewDir, neighbor } =
  await import(`${ROOT}/game/src/engine.js`);
const { ECON, RULES } = await import(`${ROOT}/game/src/tuning.js`);
const { LAND_FIT_SOURCE } = await import(`${ROOT}/game/src/landfit.js`);
const COST = ECON.landPrice + ECON.buildCost;

const g = makeGame();
let guard = 0, out = null;
while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
  if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
  if (g.phase === 'moving' && g.pendingDir) {
    if (g.active === 0 && g.pendingDir.length >= 2) {
      const pvs = g.pendingDir.map((d) => previewDir(g, d));
      const rents = pvs.map((pv) => (pv && pv.seat !== null ? landingRent(g, pv.seat) : null));
      // 每个落点四邻里「对手的地」块数（不乘租金单价）
      const oppOf = (seat) => {
        if (seat === null) return null;
        const here = g.cells[seat];
        let n = 0;
        for (const d of Object.keys({ 东: 1, 南: 1, 西: 1, 北: 1 })) {
          const c = neighbor(g, here, d);
          if (c && c.owner && c.owner !== g.players[0].id) n += 1;
        }
        return n;
      };
      const me = g.players[0].id;
      const oppLands = g.cells.filter((c) => c.owner && c.owner !== me).length;
      out = {
        seed: SEED, day: g.day,
        oppLands,
        adjA: pvs[0] ? oppOf(pvs[0].seat) : null,
        adjB: pvs[1] ? oppOf(pvs[1].seat) : null,
        rentA: rents[0], rentB: rents[1],
      };
      break;
    }
    chooseDir(g, botPlan(g).dir); advance(g); continue;
  }
  if (g.phase === 'decide') {
    const p = botPlan(g);
    if (p.type === 'buy' && g.players[g.active].cash >= COST) buy(g, p.cell.col, p.cell.row);
    else declineBuy(g);
    endTurn(g); continue;
  }
  break;
}
if (!out) { console.error(`seed ${SEED}: no two-candidate screen`); process.exit(1); }
console.log(JSON.stringify(out));
