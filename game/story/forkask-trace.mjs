// 一局的两臂日记：第一个岔口各选一边，之后同一套打法，逐日打印现金/存款/地数。
//   M12_SEED=4 node game/story/forkask-trace.mjs
const SEED = Number(process.env.M12_SEED || 4);
globalThis.location = { search: `?seed=${SEED}` };
const eng = await import('../src/engine.js');
const fk = await import('../src/forkask.js');

const COST = 4000;
function dayLine(g, tag) {
  const me = g.players[0];
  const bot = g.players[1];
  return `${tag} d${g.day} 你 现金${me.cash} 存款${me.deposit} 地${g.cells.filter((c) => c.owner === me.id).length}`
    + ` | 对手 现金${bot.cash} 存款${bot.deposit} 地${g.cells.filter((c) => c.owner === bot.id).length}`;
}
function stepPlay(g, trace) {
  let guard = 0;
  while (g.phase !== 'over' && g.day <= 60 && guard++ < 100000) {
    if (g.phase === 'idle') { eng.rollDice(g); fk.armForkAsk(g); const ph = eng.advance(g); if (ph === 'fork') trace.push(`ASK d${g.day} ${JSON.stringify(fk.forkChoice(g))}`); if (g.phase === 'moving' && g.pendingDir) { eng.chooseDir(g, g.pendingDir[0]); eng.advance(g); } continue; }
    if (g.phase === 'moving' && g.pendingDir) { eng.chooseDir(g, g.pendingDir[0]); eng.advance(g); continue; }
    if (g.phase === 'decide') {
      const a = g.players[g.active];
      const o = eng.buyableNear(g, a);
      if (o.length && a.cash >= COST) eng.buy(g, o[0].col, o[0].row); else eng.declineBuy(g);
      const before = g.day;
      eng.endTurn(g);
      if (g.day !== before) trace.push(dayLine(g, ''));
      continue;
    }
    break;
  }
}

// 找到第一个岔口
const g0 = eng.makeGame({ forkAsk: true });
let found = null;
{
  let guard = 0;
  while (g0.phase !== 'over' && g0.day <= 60 && guard++ < 100000) {
    if (g0.phase === 'idle') { eng.rollDice(g0); fk.armForkAsk(g0); const ph = eng.advance(g0); if (ph === 'fork') { found = fk.cloneGame(g0); break; } continue; }
    if (g0.phase === 'moving' && g0.pendingDir) { eng.chooseDir(g0, g0.pendingDir[0]); eng.advance(g0); continue; }
    if (g0.phase === 'decide') {
      const a = g0.players[g0.active];
      const o = eng.buyableNear(g0, a);
      if (o.length && a.cash >= COST) eng.buy(g0, o[0].col, o[0].row); else eng.declineBuy(g0);
      eng.endTurn(g0);
      continue;
    }
    break;
  }
}
if (!found) { console.log('no fork'); process.exit(0); }
console.log('FORK', JSON.stringify(fk.forkChoice(found)));
for (const side of ['stay', 'turn']) {
  const g = fk.cloneGame(found);
  const trace = [];
  trace.push(dayLine(g, `[${side}] start`));
  if (side === 'stay') fk.stayAtFork(g); else { fk.goAtFork(g); eng.advance(g); }
  trace.push(dayLine(g, `[${side}] after`));
  trace.push(...g.log.slice(-6).map((l) => `[${side}] log ${l}`));
  stepPlay(g, trace);
  console.log(trace.join('\n'));
  console.log(`[${side}] END ${JSON.stringify(fk.playOut(fk.cloneGame(g)))}`);
  console.log('---');
}
