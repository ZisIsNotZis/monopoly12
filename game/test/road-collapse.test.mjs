import test from 'node:test';
import assert from 'node:assert/strict';

// tuning.js reads the map and seed when first imported.
globalThis.location = { search: '?seed=5' };
const E = await import('../src/engine.js');
const { BOARD, ECON, RULES } = await import('../src/tuning.js');
const at = (g, col, row) => E.cellAt(g, col, row);
const seatOf = (col, row) => row * BOARD.cols + col;
const position = (g, p = g.players[g.active]) => {
  const { col, row } = g.cells[p.seat];
  return [col, row];
};
const event = (player, col = 3, row = 3) => ({ from: { col: 3, row: 2 }, to: { col, row }, player });
const book = (g) => g.players.map(({ cash, deposit }) => [cash, deposit]);

function firstFork(trial = true) {
  const g = E.makeGame({ roadCollapse: trial });
  assert.equal(E.rollDice(g), 10);
  const movement = E.autoAdvance(g);
  assert.equal(movement.phase, 'dir');
  assert.equal(movement.steps, 3);
  assert.deepEqual(position(g), [3, 3]);
  assert.equal(g.momentum, 7);
  assert.deepEqual(g.pendingDir, ['北', '南']);
  return g;
}

function move(g, dir) {
  assert.equal(E.chooseDir(g, dir), true);
  return E.autoAdvance(g);
}

function passBuy(g) {
  assert.equal(g.phase, 'decide');
  E.declineBuy(g);
  E.endTurn(g);
}

test('only the opt-in game holds the singleton marker; ordinary game and global rules stay unchanged', () => {
  const rules = structuredClone(RULES);
  const ordinary = E.makeGame();
  const trial = E.makeGame({ roadCollapse: true });
  const { roadCollapse, ...unmarked } = trial;
  assert.deepEqual(roadCollapse, { at: { col: 3, row: 2 }, last: null });
  assert.deepEqual(unmarked, ordinary);
  assert.deepEqual(RULES, rules);
  assert.equal(Object.hasOwn(E.makeGame(), 'roadCollapse'), false);
  const g = firstFork(false);
  assert.equal(E.forecastRoadCollapse(g, '北'), null);
  move(g, '北');
  assert.equal(at(g, 3, 3).kind, 'road');
});

test('real first fork forecasts north only, without reading dice or changing board, logs, or later choices', () => {
  const g = firstFork();
  const snapshot = structuredClone(g);
  assert.deepEqual(E.forecastRoadCollapse(g, '北'), event('you'));
  assert.equal(E.forecastRoadCollapse(g, '南'), null);
  assert.equal(E.forecastRoadCollapse(g, '西'), null);
  assert.deepEqual(E.previewDir(g, '北'), { seat: seatOf(3, 1), steps: 2, unknown: false });
  assert.deepEqual(E.previewDir(g, '南'), { seat: seatOf(3, 4), steps: 1, unknown: false });
  assert.deepEqual(g, snapshot);
  assert.equal(E.canStopAtFork(g), true);
  assert.equal(E.stopAtFork(g), true);
  assert.deepEqual(position(g), [3, 3]);
  assert.equal(at(g, 3, 3).kind, 'road');
  assert.deepEqual(g.roadCollapse, snapshot.roadCollapse);
  assert.equal(E.forecastRoadCollapse(g, '北'), null);
});

test('J17: one step ends on the entered grid, old grid becomes ownerless void, no rent or toll during the step', () => {
  const g = firstFork();
  // J17's foreign owner/facility boundary; the trial starts with an unowned special road.
  Object.assign(at(g, 3, 2), { owner: 'bot', built: true, content: '货', mortgaged: true });
  Object.assign(at(g, 4, 2), { owner: 'bot' });
  g.momentum = 1;
  const balances = book(g);
  const random = structuredClone(g.rng);
  const { steps, phase } = move(g, '北');
  assert.equal(steps, 1);
  assert.equal(g.momentum, 0);
  assert.equal(phase, 'decide');
  assert.deepEqual(position(g), [3, 2]);
  assert.deepEqual(at(g, 3, 2), { col: 3, row: 2, kind: 'road', owner: null, built: false, content: null });
  assert.deepEqual(at(g, 3, 3), { col: 3, row: 3, kind: 'void', owner: null, built: false, content: null });
  assert.deepEqual(g.roadCollapse, { at: null, last: event('you') });
  assert.equal(E.passable(at(g, 3, 3)), false);
  assert.equal(E.straightRun(g, at(g, 3, 2), '南'), 0);
  assert.equal(E.vacantNear(g, g.players[0]).includes(at(g, 3, 3)), false);
  assert.equal(E.buy(g, 3, 3), false);
  assert.deepEqual(book(g), balances);
  assert.deepEqual(g.rng, random);
  assert.equal(g.log.filter((line) => line.includes('变成虚空')).length, 1);
  assert.equal(E.landingRent(g, g.players[0].seat), ECON.rent);
  E.collectRentNow(g);
  assert.deepEqual(book(g), [[balances[0][0] - ECON.rent, 0], [balances[1][0], ECON.rent]]);
});

test('trial presentation pauses after the real swap, then resumes without changing the turn', () => {
  for (const momentum of [7, 1]) {
    const paused = firstFork();
    paused.momentum = momentum;
    const uninterrupted = structuredClone(paused);
    assert.equal(move(uninterrupted, '北').phase, 'decide');
    const balances = book(paused);
    const rng = structuredClone(paused.rng);
    assert.equal(E.chooseDir(paused, '北'), true);
    assert.deepEqual(E.autoAdvance(paused, { pauseAfterSwap: true }), {
      phase: 'road-swap', steps: 1, stop: null, why: null,
    });
    assert.equal(paused.phase, 'moving');
    assert.equal(paused.pendingDir, null);
    assert.equal(paused.pendingBuy, null);
    assert.deepEqual(position(paused), [3, 2]);
    assert.deepEqual(paused.roadCollapse.last, event('you'));
    assert.equal(at(paused, 3, 3).kind, 'void');
    assert.equal(paused.momentum, momentum - 1);
    assert.deepEqual(book(paused), balances);
    assert.deepEqual(paused.rng, rng);
    assert.equal(E.advance(paused), 'decide');
    assert.deepEqual(paused, uninterrupted);
  }
  for (const [trial, direction] of [[false, '北'], [true, '南']]) {
    const g = firstFork(trial);
    assert.equal(E.chooseDir(g, direction), true);
    assert.equal(E.advance(g, { pauseAfterSwap: true }), 'decide');
  }
});

test('forecast includes a deterministic automatic turn but never chooses at the next fork', () => {
  const g = E.makeGame({ roadCollapse: true });
  g.players[0].seat = seatOf(2, 3);
  g.pendingDir = ['北', '南'];
  g.phase = 'moving';
  g.momentum = 2;
  assert.deepEqual(E.forecastRoadCollapse(g, '北'), event('you', 2, 2));
  const next = structuredClone(g);
  move(next, '北');
  assert.ok(next.log.some((line) => line.includes('自动转东')));
  assert.deepEqual(next.roadCollapse.last, event('you', 2, 2));
  assert.deepEqual(position(next), [3, 2]);

  // Open an extra branch at that wall; the next player input is now necessary.
  at(g, 1, 2).kind = 'road';
  assert.equal(E.forecastRoadCollapse(g, '北'), null);
  assert.deepEqual(E.previewDir(g, '北'), { seat: null, unknown: true, steps: 1, askedAgain: ['西', '东'] });
  assert.equal(move(g, '北').phase, 'dir');
  assert.equal(g.roadCollapse.last, null);
  assert.deepEqual(E.forecastRoadCollapse(g, '东'), event('you', 2, 2));
});

test('same first bot roll hits new void after north, old wall after south; bot can later consume the marker', () => {
  const north = firstFork();
  const south = structuredClone(north);
  move(north, '北');
  move(south, '南');
  assert.equal(south.roadCollapse.last, null);
  for (const g of [north, south]) {
    passBuy(g);
    assert.equal(g.players[g.active].id, 'bot');
    assert.equal(E.rollDice(g), 6);
  }
  assert.deepEqual(north.lastRoll, south.lastRoll);
  const n = E.autoAdvance(north);
  const s = E.autoAdvance(south);
  assert.deepEqual(n.why, { kind: 'wall', col: 3, row: 3 });
  assert.deepEqual(s.why, { kind: 'wall', col: 4, row: 3 });
  assert.deepEqual([n.steps, s.steps], [0, 1]);
  assert.deepEqual(position(north), [2, 3]);
  assert.deepEqual(position(south), [3, 3]);
  assert.equal(E.forecastRoadCollapse(north, E.botPlan(north).dir), null);
  assert.deepEqual(E.forecastRoadCollapse(south, E.botPlan(south).dir), event('bot'));
  move(north, E.botPlan(north).dir);
  move(south, E.botPlan(south).dir);
  assert.deepEqual(north.roadCollapse.last, event('you'));
  assert.deepEqual(south.roadCollapse.last, event('bot'));
});

test('if waiting at the fork leaves the next mover co-seated, entry proceeds and the marker survives until a later entry', () => {
  const g = firstFork();
  assert.equal(E.stopAtFork(g), true);
  passBuy(g);
  E.rollDice(g);
  E.advance(g);
  assert.deepEqual(position(g, g.players[0]), position(g, g.players[1]));
  const pick = E.botPlan(g).dir;
  assert.equal(pick, '北');
  assert.equal(E.forecastRoadCollapse(g, pick), null);
  move(g, pick);
  assert.deepEqual(position(g, g.players[1]), [3, 1]);
  assert.equal(at(g, 3, 3).kind, 'road');
  assert.deepEqual(g.roadCollapse, { at: { col: 3, row: 2 }, last: null });
  passBuy(g);
  E.rollDice(g);
  E.advance(g);
  assert.deepEqual(E.forecastRoadCollapse(g, '北'), event('you'));
  move(g, '北');
  assert.deepEqual(g.roadCollapse.last, event('you'));
});

function finishBot(g) {
  assert.equal(g.active, 1);
  E.rollDice(g);
  while (E.advance(g) === 'dir') assert.equal(E.chooseDir(g, E.botPlan(g).dir), true);
  const plan = E.botPlan(g);
  if (plan.type === 'buy') assert.equal(E.buy(g, plan.cell.col, plan.cell.row), true);
  else E.declineBuy(g);
  E.endTurn(g);
}

function responseOffer() {
  const g = firstFork();
  move(g, '北');
  passBuy(g);
  finishBot(g);
  assert.equal(g.day, 2);
  assert.equal(E.repairableGap(g), null);
  assert.equal(E.dig(g, 3, 3).ok, false);
  E.rollDice(g);
  assert.deepEqual(g.lastRoll, [1, 4]);
  const stopped = E.autoAdvance(g);
  assert.deepEqual(stopped.why, { kind: 'wall', col: 3, row: 3 });
  assert.deepEqual(position(g), [3, 2]);
  assert.equal(g.phase, 'decide');
  assert.deepEqual(E.vacantNear(g, g.players[0]), []);
  return g;
}

test('the opt-in repair is one adjacent void on the human action screen, with atomic failures', () => {
  const g = responseOffer();
  assert.equal(E.repairableGap(g), at(g, 3, 3));
  for (const change of [
    t => { t.active = 1; t.players[1].seat = seatOf(3, 2); },
    t => { t.phase = 'moving'; },
    t => { t.players[0].seat = seatOf(3, 1); },
    t => { t.players[0].cash = ECON.digCost - 1; },
  ]) {
    const copy = structuredClone(g);
    change(copy);
    const before = structuredClone(copy);
    assert.equal(E.dig(copy, 3, 3).ok, false);
    assert.deepEqual(copy, before);
  }
  const before = structuredClone(g);
  assert.equal(E.dig(g, 0, 0).ok, false);
  assert.deepEqual(g, before);
  assert.equal(E.dig(E.makeGame(), 3, 3).ok, false);
  assert.equal(RULES.dig, false);
  assert.equal(E.dig(g, 3, 3).ok, true);
  assert.equal(E.repairableGap(g), null);
  before.cells[seatOf(3, 3)].kind = 'road';
  assert.deepEqual(g.cells, before.cells);
  assert.deepEqual(g.roadCollapse, { ...before.roadCollapse, repaired: { col: 3, row: 3 } });
  assert.deepEqual(g.rng, before.rng);
  assert.deepEqual(g.lastRoll, before.lastRoll);
  assert.deepEqual([g.day, g.phase, g.momentum, position(g)], [2, 'decide', 0, [3, 2]]);
  assert.equal(g.players[0].cash, 11900);
  assert.equal(E.assetsOf(before, before.players[0]) - E.assetsOf(g, g.players[0]), ECON.digCost);
  const repaired = structuredClone(g);
  assert.equal(E.dig(g, 3, 3).ok, false);
  assert.deepEqual(g, repaired);
});

test('same next roll and turn: repairing buys a different landing, not a cash saving', () => {
  const keep = responseOffer();
  const repair = structuredClone(keep);
  assert.equal(E.dig(repair, 3, 3).ok, true);
  for (const [g, dig] of [[repair, true], [keep, false]]) {
    passBuy(g);
    finishBot(g);
    assert.equal(g.day, 3);
    assert.deepEqual(position(g, g.players[1]), [4, 2]);
    assert.equal(at(g, 5, 2).owner, 'bot');
    E.rollDice(g);
    assert.deepEqual(g.lastRoll, [6, 2]);
    const forecast = E.autoAdvance(g);
    assert.equal(forecast.phase, 'dir');
    assert.equal(forecast.steps, dig ? 2 : 0);
    assert.deepEqual(position(g), dig ? [3, 4] : [3, 2]);
    assert.ok(g.pendingDir.includes('东'));
    move(g, '东');
    assert.deepEqual(position(g), dig ? [4, 4] : [4, 2]);
    assert.equal(E.landingRent(g, g.players[0].seat), dig ? 0 : 282);
    passBuy(g);
    assert.equal(g.players[0].cash, dig ? 12100 : 12318);
  }
});


test('only the trial can reinvest deposits; a failed purchase leaves both books and the offer intact', () => {
  const cost = E.landValue();
  for (const trial of [false, true]) {
    const g = firstFork(trial);
    move(g, '北');
    const p = g.players[0];
    const { col, row } = g.pendingBuy[0];
    p.cash = cost - 120;
    p.deposit = 119;
    const short = structuredClone(g);
    assert.equal(E.buy(g, col, row), false);
    assert.deepEqual(g, short);
    p.deposit += 1;
    const assets = E.assetsOf(g, p);
    assert.equal(E.buyableNear(g, p).length > 0, trial);
    assert.equal(E.buy(g, col, row), trial);
    assert.deepEqual(book(g)[0], trial ? [0, 0] : [cost - 120, 120]);
    assert.equal(E.assetsOf(g, p), assets);
    if (trial) {
      assert.equal(at(g, col, row).owner, 'you');
      assert.equal(g.pendingBuy, null);
      assert.equal(E.buy(g, col, row), false, 'cannot charge twice');
      const receipt = E.explainLine(g, g.log.at(-1), g.logIds.at(-1));
      assert.equal(receipt.terms.find(t => t.what === '这笔用的存款').value, 120);
    }
  }
});

function southWindow(repair = true) {
  // Shipped seed, genuine first-turn South. The bot crosses the live block while the player is
  // already on its south neighbor, so the gap opens only after the player's own action window.
  const g = firstFork();
  move(g, '南');
  passBuy(g);
  finishBot(g);
  assert.equal(g.day, 2);
  assert.equal(g.active, 0);
  assert.equal(g.phase, 'idle');
  assert.equal(E.repairableGap(g), at(g, 3, 3));
  if (!repair) return g;
  assert.equal(E.dig(g, 3, 3).ok, true);
  assert.deepEqual(g.roadCollapse.repaired, { col: 3, row: 3 });
  return g;
}

test('a gap opened on the opponent turn is actionable before the next roll', () => {
  const g = southWindow();
  assert.equal(g.players[0].cash, 11700);
  assert.equal(E.dig(g, 3, 3).ok, false);
  const copy = structuredClone(g);
  E.rollDice(g);
  assert.deepEqual(g.lastRoll, [1, 4]);
  assert.equal(E.autoAdvance(g).phase, 'dir');
  assert.deepEqual(position(g), [3, 4]);
  assert.deepEqual(g.pendingDir, ['东', '西', '北']);
  assert.equal(E.previewCrossesRepair(g, '北'), true);
  assert.equal(E.previewCrossesRepair(g, '东'), false);
  assert.equal(E.previewCrossesRepair(g, '西'), false);
  const north = structuredClone(g);
  move(north, '北');
  assert.deepEqual(position(north), [3, 1]);
  assert.equal(north.roadCollapse.roadUsedDay, 2);
  assert.deepEqual(position(north), [3, 1]);
  assert.notDeepEqual(position(north), position(copy));
});

test('earlier same-turn crossing does not make both North previews claim the new road', () => {
  const g = responseOffer();
  assert.equal(E.dig(g, 3, 3).ok, true);
  passBuy(g);
  finishBot(g);
  assert.equal(g.day, 3);
  E.rollDice(g);
  assert.equal(E.autoAdvance(g).phase, 'dir');
  assert.equal(g.roadCollapse.roadUsed, 1);
  assert.deepEqual(g.pendingDir, ['东', '西']);
  for (const d of g.pendingDir) assert.equal(E.previewCrossesRepair(g, d), false);
});

test('trial rival reserves actual rent before a discretionary purchase, including the exact-cover boundary', () => {
  const cost = E.landValue();
  for (const trial of [false, true]) {
    const g = E.makeGame({ roadCollapse: trial });
    const [you, bot] = g.players;
    at(g, 2, 5).owner = you.id;
    bot.seat = seatOf(2, 4);
    const parcel = at(g, 1, 4);
    g.active = 1;
    g.phase = 'decide';
    g.pendingBuy = [parcel];
    bot.cash = cost;
    bot.deposit = ECON.rent - 1;
    assert.deepEqual(E.botPlan(g), trial ? { type: 'reserve-rent', rent: ECON.rent } : { type: 'buy', cell: parcel });
    if (trial) {
      bot.deposit += 1;
      assert.deepEqual(E.botPlan(g), { type: 'buy', cell: parcel });
      assert.equal(E.buy(g, parcel.col, parcel.row), true);
      E.endTurn(g);
      assert.deepEqual(book(g)[1], [0, 0]);
      assert.equal(you.deposit, ECON.rent);
      assert.equal(bot.bankrupt, false);
    }
  }
});


test('developing is cash-only, trial-only, and consumes the same offer as repair', () => {
  const fresh = southWindow(false);
  const cost = E.developGapCost();
  for (const g of [E.makeGame(), southWindow(), ...['moving', 'dir', 'over'].map(phase => ({ ...structuredClone(fresh), phase })), { ...structuredClone(fresh), active: 1 }]) {
    const before = structuredClone(g);
    assert.equal(E.developGap(g, 3, 3), false);
    assert.deepEqual(g, before);
  }
  for (const g of [responseOffer(), fresh]) {
    const p = g.players[0];
    p.cash = cost - 1;
    p.deposit = cost;
    const before = structuredClone(g);
    assert.equal(E.developGap(g, 3, 3), false);
    assert.deepEqual(g, before);
    p.cash += 1;
    assert.equal(E.developGap(g, 0, 0), false);
    assert.equal(E.developGap(g, 3, 3), true);
    assert.equal(p.cash, 0);
    assert.equal(p.deposit, cost);
    assert.equal(g.day, before.day);
    assert.equal(g.phase, before.phase);
    assert.equal(g.momentum, before.momentum);
    assert.deepEqual(g.rng, before.rng);
    assert.equal(g.pendingBuy, before.pendingBuy);
    assert.equal(E.upkeepDue(g, p), ECON.upkeepPerLand);
    const land = at(g, 3, 3);
    assert.deepEqual(land, { col: 3, row: 3, kind: 'ground', owner: 'you', built: true, content: null });
    assert.equal(E.passable(land), false);
    assert.equal(E.repairableGap(g), null);
    const developed = structuredClone(g);
    assert.equal(E.developGap(g, 3, 3), false);
    assert.equal(E.dig(g, 3, 3).ok, false);
    assert.deepEqual(g, developed);
  }
});

test('same shipped roll and East choice: development keeps the same player route as leaving the gap, but earns rent', () => {
  const leave = southWindow(false);
  const land = structuredClone(leave);
  assert.equal(E.developGap(land, 3, 3), true);
  for (const g of [leave, land]) {
    E.rollDice(g);
    assert.deepEqual(g.lastRoll, [1, 4]);
    assert.equal(E.autoAdvance(g).phase, 'dir');
    assert.equal(g.pendingDir.includes('北'), false);
    assert.equal(move(g, '东').phase, 'decide');
    passBuy(g);
    finishBot(g);
  }
  assert.deepEqual(position(land, land.players[0]), position(leave, leave.players[0]));
  assert.deepEqual(position(land, land.players[1]), [3, 2]);
  assert.deepEqual(position(leave, leave.players[1]), [3, 2]);
  assert.equal(leave.players[0].deposit, 0);
  assert.equal(land.players[0].deposit, ECON.rent);
  assert.equal(leave.players[0].cash - land.players[0].cash, E.developGapCost() + ECON.upkeepPerLand);
  assert.ok(land.log.some(line => /四邻 \(3,3\) 是 你 的地.*租金/.test(line)));
});
