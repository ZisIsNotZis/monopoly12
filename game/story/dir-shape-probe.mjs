// 先量后建：如果「购地机会」不按落点四邻算，方向屏上会不会出现真取舍？
//
//   node game/story/dir-shape-probe.mjs
//
// 背景（T32）：现在屏上两列都取自落点四邻 —— 付租 = 四邻里「别人的地」，
// 可买 = 四邻里「无主的地」，四邻总数固定 ⇒ 两项此消彼长 ⇒ 真取舍 0/20。
// 这里试三种「机会」口径，都只**读**盘面：
//   adj1    落点四邻的无主地（现状）
//   ring2   落点曼哈顿距离 ≤2 的无主地
//   ring2f  只有恰好在距离 2 的无主地
// 判据：一张方向屏的两个候选之间，是否「一边付租更低、但机会也更少」——
// 那才真的需要权衡；「低租且机会不少」是一边全占优，玩家不需要思考。
import { makeGame, rollDice, advance, chooseDir, buy, declineBuy, endTurn, botPlan,
  dirCandidates, previewDir, landingRent } from '../src/engine.js';
import { makeRng } from '../src/rng.js';
import { ECON } from '../src/tuning.js';

const SEEDS = [1, 2, 3, 4, 5, 7, 11, 13, 42, 99, 123, 256];
const COST = ECON.landPrice + ECON.buildCost;

const vacant = (c) => c && c.kind === 'ground' && c.owner === null;

function counts(g, seat) {
  const here = g.cells[seat];
  const d1 = g.cells.filter((c) => Math.abs(c.col - here.col) + Math.abs(c.row - here.row) === 1);
  const d2 = g.cells.filter((c) => Math.abs(c.col - here.col) + Math.abs(c.row - here.row) === 2);
  return { adj1: d1.filter(vacant).length, ring2: d1.concat(d2).filter(vacant).length, ring2f: d2.filter(vacant).length };
}

function walk(seed) {
  const g = makeGame();
  g.rng = makeRng(seed);
  const out = [];
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 20000) {
    if (g.phase === 'idle') { rollDice(g); advance(g); continue; }
    if (g.phase === 'moving' && g.pendingDir) {
      const rows = [];
      for (const d of dirCandidates(g)) {
        const pv = previewDir(g, d);
        if (!pv || pv.unknown || pv.seat === null) continue;
        const t = g.cells[pv.seat];
        // 按**行动者**算距离（第一版写死 players[0]，见 T35）。
        const fromHere = Math.abs(t.col - g.cells[g.players[g.active].seat].col)
          + Math.abs(t.row - g.cells[g.players[g.active].seat].row);
        rows.push({ d, rent: landingRent(g, pv.seat), dist: fromHere, ...counts(g, pv.seat) });
      }
      if (rows.length >= 2 && g.active === 0) out.push({ seed, day: g.day, rows,
        cash: g.players[g.active].cash,
        pos: `${g.cells[g.players[g.active].seat].col},${g.cells[g.players[g.active].seat].row}`,
        actor: g.active });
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
  return out;
}

const screens = SEEDS.flatMap(walk);

const seen = new Set();
const uniq = [];
for (const s of screens) {
  // 去重键要含**整张盘面与全部玩家状态**：只按候选读数去重会误合并
  // （上一版 24 张被合并成 12 张，而 std 的 dir-fork 同名口径是 20 个局面）。
  const k = JSON.stringify([s.day, s.seed, s.cash, s.pos,
    s.rows.map((r) => [r.d, r.rent, r.dist, r.adj1, r.ring2, r.ring2f])]);
  if (!seen.has(k)) { seen.add(k); uniq.push(s); }
}

function classify(rows, key) {
  const lo = rows.slice().sort((a, b) => a.rent - b.rent || b[key] - a[key])[0];
  const hi = rows.slice().sort((a, b) => b.rent - a.rent || a[key] - b[key])[0];
  if (lo.rent === hi.rent && lo[key] === hi[key]) return 'equal';
  if (lo.rent < hi.rent && lo[key] >= hi[key]) return 'dominated';
  if (lo.rent < hi.rent && lo[key] < hi[key]) return 'tradeoff';
  return 'other';
}

console.log(`去重后 ${uniq.length} 张方向屏（${screens.length} 张原始）`);
// 用「离当前位置的距离」当第二个理由：便宜的那条路是不是也离家更远？
// 若是，则「省一笔租」与「少走远路」互相拉扯 —— 这才是玩家能感到的取舍。
const distShape = { equal: 0, dominated: 0, tradeoff: 0, other: 0 };
const distExamples = [];
{
  const t = distShape;
  const ex = distExamples;
  for (const s of uniq) {
    const lo = s.rows.slice().sort((a, b) => a.rent - b.rent || a.dist - b.dist)[0];
    const hi = s.rows.slice().sort((a, b) => b.rent - a.rent || b.dist - a.dist)[0];
    let k;
    if (lo.rent === hi.rent && lo.dist === hi.dist) k = 'equal';
    else if (lo.rent < hi.rent && lo.dist <= hi.dist) k = 'dominated';
    else if (lo.rent < hi.rent && lo.dist > hi.dist) {
      k = 'tradeoff';
      if (ex.length < 4) ex.push(`第 ${s.day} 天：${lo.d} 租${lo.rent}/离家${lo.dist} vs ${hi.d} 租${hi.rent}/离家${hi.dist}`);
    } else k = 'other';
    t[k] += 1;
  }
  console.log(`dist    平 ${t.equal} · 单边占优 ${t.dominated} · 真取舍 ${t.tradeoff} · 其它 ${t.other}`);
  for (const e of ex) console.log('    ', e);
}

const opportunityShape = {};
for (const key of ['adj1', 'ring2', 'ring2f']) {
  const t = { equal: 0, dominated: 0, tradeoff: 0, other: 0 };
  opportunityShape[key] = t;
  const ex = [];
  for (const s of uniq) {
    const k = classify(s.rows, key);
    t[k] += 1;
    if (k === 'tradeoff' && ex.length < 3) {
      const lo = s.rows.slice().sort((a, b) => a.rent - b.rent)[0];
      const hi = s.rows.slice().sort((a, b) => b.rent - a.rent)[0];
      ex.push(`第 ${s.day} 天：${lo.d} 租${lo.rent}/${key}=${lo[key]} vs ${hi.d} 租${hi.rent}/${key}=${hi[key]}`);
    }
  }
  console.log(`${key.padEnd(7)} 平 ${t.equal} · 单边占优 ${t.dominated} · 真取舍 ${t.tradeoff} · 其它 ${t.other}`);
  for (const e of ex) console.log('    ', e);
}

const out = {
  probe: 'dir-shape-probe',
  what: '方向屏上「两种理由都成立」的时刻有多少：换机会口径 vs 换「离家远近」',
  seeds: SEEDS,
  screens: screens.length,
  distinctScreens: uniq.length,
  note: 'BOARD 钉死 DEFAULT_SEED，换的只是骰序；后继打法两边都按 botPlan()、都真买地。',
  byOpportunity: opportunityShape,
  byDistance: distShape,
  distanceExamples: distExamples,
};
if (process.env.M12_OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(process.env.M12_OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('wrote ' + process.env.M12_OUT);
}
