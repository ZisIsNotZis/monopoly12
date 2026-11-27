// 一停的账面一致性（随源探针）：同一停点的**每一条可点记录**必须讲同一套账。
//
//   node game/story/ledger-probe.mjs        # 写 ledger-probe.json
//
// 为什么需要它：主人用「只有 400 现金，先付 282 再付 118」这一局抓到我两次同类错误——
// ① 逐块行把「实付 < 应收」报成「对不上」；② 合计/收款行拿「块数 × 单价」去对实付，
// 同样把「钱不够」报成「账面对不上」。两次都是**钱不够**被当成**程序出错**。
// 判据只认账面等式：每条记录 `实付 + 缺口 = 应收`，且逐块实付之和 = 这一停真正付出去的钱。
// 事件顺序由真实引擎产生（`collectRentNow`），本探针只读日志与解释，不构造假的账。

import { makeGame, collectRentNow, explainLine } from '../src/engine.js';
import { BOARD, ECON } from '../src/tuning.js';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** 摆一个「两侧都有他人地块」的停点，并让付款人只有 cash 元。 */
function arrange(cash) {
  const g = makeGame();
  let stop = null;
  for (const s of g.cells) {
    if (s.kind !== 'road') continue;
    const around = DIRS4.map(([dc, dr]) => g.cells.find((x) => x.col === s.col + dc && x.row === s.row + dr))
      .filter((x) => x && x.kind === 'ground');
    if (around.length >= 2) { stop = s; break; }
  }
  if (!stop) throw Error('默认盘上找不到两侧都有地块的停点');
  for (const c of g.cells) { if (c.kind === 'ground') { c.owner = g.players[1].id; c.mortgaged = false; } }
  g.players[0].seat = g.cells.indexOf(stop);
  g.players[0].cash = cash;
  g.players[0].deposit = 0;
  g.log.length = 0;
  g.logIds = [];
  collectRentNow(g);
  return { g, stop };
}

function readRows(g) {
  const rows = [];
  for (let i = 0; i < g.log.length; i++) {
    const why = explainLine(g, g.log[i], g.logIds[i]);
    rows.push({
      id: g.logIds[i],
      line: g.log[i],
      kind: why ? why.kind : null,
      due: why ? why.due : null,
      paid: why ? why.paidActual : null,
      short: why ? why.shortfall : null,
      agrees: why ? why.agrees : null,
    });
  }
  return rows;
}

const out = { mode: 'ledger-probe', ecorent: ECON.rent, scenarios: [] };
const problems = [];

for (const cash of [400, 5000]) {
  const { g, stop } = arrange(cash);
  const rows = readRows(g);
  const ledger = rows.filter((r) => r.kind === 'rent' || r.kind === 'stopTotal' || r.kind === 'credit');
  const perCell = ledger.filter((r) => r.kind === 'rent');
  const total = ledger.find((r) => r.kind === 'stopTotal');
  const credit = ledger.find((r) => r.kind === 'credit');
  const paidSum = g.players[1].deposit;      // 真正进了收款人存款的钱
  out.scenarios.push({
    cash, stop: [stop.col, stop.row], rows,
    perCellCount: perCell.length,
    perCellPaidSum: perCell.reduce((a, r) => a + r.paid, 0),
    perCellDueSum: perCell.reduce((a, r) => a + r.due, 0),
    paidIntoPayee: paidSum,
  });

  // ① 每条可点记录的账面都要自洽（实付 + 缺口 = 应收），钱不够也一样。
  for (const r of ledger) {
    if (r.due === null) { problems.push(`cash=${cash} ${r.kind}: 没有应收`); continue; }
    if (r.agrees !== true) problems.push(`cash=${cash} ${r.kind} 报「对不上」：应收 ${r.due} 实付 ${r.paid} 缺口 ${r.short}`);
    if (r.paid + r.short !== r.due) problems.push(`cash=${cash} ${r.kind}: 实付+缺口 ≠ 应收`);
  }
  // ② 逐块实付之和 = 真正付出去的钱（不许比它多，也不许比它少）。
  const perCellSum = perCell.reduce((a, r) => a + r.paid, 0);
  if (perCellSum !== Math.min(cash, perCell.length * ECON.rent)) {
    problems.push(`cash=${cash}: 逐块实付之和 ${perCellSum} ≠ 应付 ${Math.min(cash, perCell.length * ECON.rent)}`);
  }
  // ③ 合计行与收款行必须与逐块行同一套数。
  if (!total) problems.push(`cash=${cash}: 没有合计行`);
  if (!credit) problems.push(`cash=${cash}: 没有收款行`);
  if (total && total.due !== perCell.reduce((a, r) => a + r.due, 0)) {
    problems.push(`cash=${cash}: 合计应收 ${total.due} ≠ 逐块应收之和`);
  }
  if (total && total.paid !== perCellSum) problems.push(`cash=${cash}: 合计实付 ${total.paid} ≠ 逐块实付之和 ${perCellSum}`);
  if (credit && credit.paid !== perCellSum) problems.push(`cash=${cash}: 收款行进账 ${credit.paid} ≠ 逐块实付之和`);
  if (credit && credit.paid !== paidSum) problems.push(`cash=${cash}: 收款行进账与实际存款 ${paidSum} 不符`);
}

await writeFile(join(HERE, 'ledger-probe.json'), JSON.stringify(out, null, 2) + '\n');
for (const s of out.scenarios) {
  console.log(`现金 ${s.cash}：${s.perCellCount} 块逐块 · 应收合计 ${s.perCellDueSum} · 实付 ${s.perCellPaidSum} · 进对手存款 ${s.paidIntoPayee}`);
  for (const r of s.rows) {
    console.log(`  [${r.id}] ${r.kind || '（不可点）'} 应收 ${r.due} 实付 ${r.paid} 缺口 ${r.short} 自洽 ${r.agrees}`);
  }
}
if (problems.length) {
  console.log('LEDGER: FAIL\n  · ' + problems.join('\n  · '));
  process.exit(1);
}
console.log(`LEDGER: ok（${out.scenarios.length} 种现金：同一停点每条可点记录讲同一套账；钱不够时写缺口而不是「对不上」）`);
