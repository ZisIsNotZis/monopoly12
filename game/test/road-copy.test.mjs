// Render-level guard for the South repair offer. Engine-only probes cannot see this copy:
// they never paint the idle screen or exercise its post-roll wording.
import assert from 'node:assert/strict';
import { installDom } from './dom-stub.mjs';

const { registry } = installDom({ search: '?seed=5&trial=road-collapse' });
await import('../src/main.js');
const api = globalThis.__monopoly12;
assert.ok(api?.g?.roadCollapse, 'the real trial page must load its roadCollapse game');

// Put the page in the genuine after-bot-collapse idle state without an engine shortcut:
// play the real shipped opening South, let the opponent collapse (3,3), then restore to idle.
const E = await import('../src/engine.js');
const g = api.g;
const move = (dir) => { E.chooseDir(g, dir); return E.autoAdvance(g); };
E.rollDice(g); E.autoAdvance(g); move('南');
assert.equal(g.phase, 'decide');
E.declineBuy(g); E.endTurn(g);
assert.equal(g.active, 1);
E.rollDice(g);
while (E.advance(g) === 'dir') E.chooseDir(g, E.botPlan(g).dir);
const plan = E.botPlan(g);
if (plan.type === 'buy') E.buy(g, plan.cell.col, plan.cell.row);
else E.declineBuy(g);
E.endTurn(g);
assert.equal(g.day, 2);
assert.equal(g.active, 0);
assert.equal(g.phase, 'idle');
assert.ok(E.repairableGap(g), 'the opponent-turn gap must be actionable before rolling');
api.render();

const hint = registry.get('hint').textContent;
const actions = registry.get('actions').children.map((c) => c.textContent);
assert.match(hint, /怎么用断口 \(3,3\)/);
assert.match(hint, /挖通 500：双方可走、不能买。朝北最多走 3 格到 \(3,1\)；若停在那，付租 282/);
assert.match(hint, /开发 4,500：归你，仍不能走。对手停在四邻，你收租 282；每回合维持费 40/);
assert.match(hint, /留断不花钱（留断并掷骰）/);
assert.ok(actions.includes('留断并掷骰'), JSON.stringify(actions));
assert.ok(actions.includes('挖通 (3,3) · 付 500'), JSON.stringify(actions));
assert.ok(actions.includes('开发 (3,3) · 付 4,500'), JSON.stringify(actions));
console.log('  ok  South idle offer describes the three different uses of the gap');

// Take the repair through the real button, then roll the real shipped die: (1,4). The screen
// must expose the genuine blocked-departure North choice and nothing must claim a guaranteed link.
const repair = registry.get('actions').children.find((c) => c.textContent.startsWith('挖通 (3,3)'));
repair.fire('click');
assert.ok(E.repairableGap(g) === null);
const paid = registry.get('hint').textContent;
assert.match(paid, /之后朝北可穿过它；若最终停在 \(3,1\)，结算时付租 282/, 'the purchase must say where it leads and its rent');
assert.match(paid, /你现在还没掷骰：下一步按「掷骰」，这一回合就可能走上去/,
  'the idle-screen purchase must name the control that is actually available now');
assert.ok(registry.get('actions').children.some((c) => c.textContent === '掷骰'),
  'after paying on the idle screen there must be a roll action');
registry.get('actions').children.find((c) => c.textContent === '掷骰').fire('click');
assert.deepEqual(g.lastRoll, [1, 4]);
assert.equal(g.phase, 'moving');
assert.deepEqual(g.pendingDir, ['东', '西', '北']);
assert.equal(E.previewCrossesRepair(g, '北'), true);
assert.equal(E.previewCrossesRepair(g, '东'), false);
assert.equal(E.previewCrossesRepair(g, '西'), false);
const atFork = registry.get('hint').textContent;
assert.match(atFork, /那一格是地块，不是路面/, 'blocked-cell text must distinguish a ground lot');
assert.doesNotMatch(atFork, /这一回合已经走完/);
assert.match(atFork, /上新路 \(3,3\)/);
assert.equal((atFork.match(/上新路 \(3,3\)/g) || []).length, 1);
console.log('  ok  real click path exposes exactly one new-road direction, not two');

const north = E.makeGame({ roadCollapse: true });
// Copy into the real page's game object and play the North UI, including the swap pause.
Object.assign(g, north);
api.render();
registry.get('actions').children.find(c => c.textContent === '掷骰').fire('click');
const northCell = registry.get('board').children.find(c => c.dataset.dir === '北');
northCell.fire('click');
assert.match(registry.get('hint').textContent, /换位完成.*剩 6 步/);
registry.get('actions').children.find(c => c.textContent === '继续移动').fire('click');
E.declineBuy(g); E.endTurn(g);
E.rollDice(g);
while (E.advance(g) === 'dir') E.chooseDir(g, E.botPlan(g).dir);
const secondPlan = E.botPlan(g);
if (secondPlan.type === 'buy') E.buy(g, secondPlan.cell.col, secondPlan.cell.row);
E.endTurn(g);
api.render();
registry.get('actions').children.find(c => c.textContent === '掷骰').fire('click');
const afterMove = registry.get('hint').textContent;
assert.match(afterMove, /朝南最多走 2 格到 \(3,4\)；若停在那，付租 0.*留断不花钱（结束回合）。本轮不补步/);
assert.doesNotMatch(afterMove, /你现在还没掷骰/);
