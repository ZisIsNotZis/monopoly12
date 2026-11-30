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
assert.match(hint, /挖通 500：双方可走、不能买。朝北 \d+ 格到 \(3,1\)，停那付租 282/);
/* #4395：4,500 那一档必须自己说清桌面盲玩付完才反推出来的那件事：
 * 资产记 4,000，另 500 是施工费（不是 4,500 全额进资产），再加往后大概收几次。
 * 长度也是判据：报价一共只能 6 行 —— 360×640 上多一行就把棋盘那一格推到固定底栏底下
 * （实测 134px → 153px 时 cell2Bottom 481 → 500，底栏顶 488）。这条靠 `ledger-4395-probe` 的 B8b 盯。 */
assert.match(hint, /开发 4,500：归你，不能走。资产记 4,000，500 施工费/);
assert.match(hint, /四邻 282，往后≈\d+ 次/);
const developStops = Number((hint.match(/往后≈(\d+) 次/) || [])[1]);
const mortgageLine = actions.find((a) => a.startsWith('抵押 (2,1)'));
if (mortgageLine) {
  const mHits = Number((mortgageLine.match(/押掉后少收≈(\d+) 次租/) || [])[1]);
  assert.equal(mHits, developStops,
    `4,500 报价与抵押键必须用同一把尺（同一个 stopForecast 窗口），实际 ${developStops} vs ${mHits}`);
}
/* #4395：`留断` 必须是一个能在底栏找到的**动作名**，而且「哪个都不按」要写成动作。 */
assert.match(hint, /留断 = 两项都不做，付 0，按底栏那颗键/);
assert.ok(actions.includes('留断 · 不花钱，掷骰'), JSON.stringify(actions));
assert.ok(actions.includes('挖通 (3,3) · 付 500'), JSON.stringify(actions));
/* 4,500 那一档的按键必须**保持一行**：360×640 下这几个键是并排的，
 * 多换一行会把底栏抬高、盖住棋盘上玩家脚下那格（`road-response-replay` 的
 * 「local board clipped」就是这条的反例）。数字放在紧贴按键的报价里，不塞进按键。 */
const developBtn = actions.find((a) => a.startsWith('开发 (3,3) · 付 4,500'));
assert.ok(developBtn, JSON.stringify(actions));
assert.equal(developBtn, '开发 (3,3) · 付 4,500', '开发键必须是一行、只写价；多出来的字会把底栏抬高盖住棋盘');
assert.ok(Number.isFinite(developStops) && developStops >= 0, '报价里必须现算出一个次数');
console.log('  ok  South idle offer names its asset split, one shared forecast, and 留断 as an action');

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
assert.match(afterMove, /朝南 \d+ 格到 \(3,4\)，停那付租 0/);
/* #4395：走完这一回合后断口仍在，报价里那句「留断」必须指向**这一屏真有的那个键**：
 * 这句话与按钮同源（`leave`）—— 不是另写一段文案，否则又会分出两套说法。 */
assert.match(afterMove, /留断 = 两项都不做，付 0，按底栏那颗键/);
const actionsAfterMove = registry.get('actions').children.map((c) => c.textContent);
const leaveKey = actionsAfterMove.find((a) => a.startsWith('留断 · 不花钱，结束回合'));
assert.ok(leaveKey, `走完这一回合后底栏必须有「留断 · 不花钱，结束回合」，实际：${JSON.stringify(actionsAfterMove)}`);
assert.doesNotMatch(afterMove, /你现在还没掷骰/);
