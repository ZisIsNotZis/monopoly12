// Render-level guard for the South repair offer. Engine-only probes cannot see this copy:
// they never paint the idle screen or exercise its post-roll wording.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom } from './dom-stub.mjs';

const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.match(src, /你这一回合已经走完，不能再补步/, 'a post-move repair must say the turn cannot add steps');
assert.match(src, /你现在还没掷骰/, 'a pre-roll repair must say the roll is still ahead');
assert.match(src, /买到：把/, 'the offer must name the two cells this repair reconnects');
assert.match(src, /留断：省下/, 'the offer must say what declining leaves available');
assert.doesNotMatch(src, /挖通后，掷骰时可选向/,
  'the former unconditional “you can always go this way” claim is false when a fork opens first');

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
assert.match(hint, /修不修 \(3,3\)/);
assert.match(hint, /买到：把 \(3,2\) 和 \(3,4\) 重新连上/);
assert.match(hint, /之后朝北走能穿过 \(3,3\)/);
assert.match(hint, /付租 282，四邻 2 块无主地/);
assert.match(hint, /直行尽头是 \(3,1\)：真走到那里时付租 282/);
assert.match(hint, /你现在还没掷骰：这一回合按「掷骰」就可能走到新路上去/);
assert.match(hint, /留断：省下 500/);
assert.ok(actions.includes('留断并掷骰'), JSON.stringify(actions));
assert.ok(actions.some((x) => x.startsWith('挖通 (3,3)')), JSON.stringify(actions));
console.log('  ok  South idle repair offer names its real condition and both actions');

// Take the repair through the real button, then roll the real shipped die: (1,4). The screen
// must expose the genuine blocked-departure North choice and nothing must claim a guaranteed link.
const repair = registry.get('actions').children.find((c) => c.textContent.startsWith('挖通 (3,3)'));
repair.fire('click');
assert.ok(E.repairableGap(g) === null);
const paid = registry.get('hint').textContent;
assert.match(paid, /之后朝北可穿过它；真直走到 \(3,1\) 时付租 282/, 'the purchase must say where it leads and its rent');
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
assert.match(atFork, /上新路 \(3,3\)/);
assert.equal((atFork.match(/上新路 \(3,3\)/g) || []).length, 1);
console.log('  ok  real click path exposes exactly one new-road direction, not two');
