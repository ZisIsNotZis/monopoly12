// Check the two deliberately fixed replay policies, not wall-clock speed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const [forkPath, pacePath] = process.argv.slice(2);
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const f = read(forkPath), p = read(pacePath);
assert.equal(f.seed, 5);
assert.equal(p.seed, 144);
assert.equal(p.sha, f.sha);
for (const report of [f, p]) {
  assert.equal(report.pass, true);
  assert.equal(report.runs.length, 2);
  for (const run of report.runs) {
    assert.deepEqual(run.ext, []);
    assert.equal(run.shaAfter, report.sha);
    assert.deepEqual([run.end.phase, run.end.day], ['over', 61]);
  }
}
const [north, stay] = f.runs;
assert.equal(f.comparisons.fork.sameBefore, true);
assert.match(stay.fork.alternatives.stay?.label ?? stay.fork.before.buttons.find(b => b.label.startsWith('留在'))?.label ?? '', /留在 \(3,3\).*放弃 7 步.*应付租 0.*可买 \(4,3\)/);
for (const [run, place, land, result] of [
  [north, [3, 1], '4,1', /对手 赢.*终局：对手 21,834 · 你 16,846/],
  [stay, [3, 3], '4,3', /你 赢.*终局：你 21,358 · 对手 17,322/],
]) {
  assert.equal(run.fork.atClick, 2);
  assert.deepEqual(run.fork.after.players[0].xy, place);
  assert.match(run.clicks[2].target.label, new RegExp(`^买 \\(${land}\\)`));
  assert.equal(run.clicks[2].kind, 'buy');
  assert.equal(run.counts.buy, 1);
  // 122 → 123: 2c20456 added the day-4 fork question (seed 5 asks there — staying at (0,4)
  // offers (1,4),(0,5), walking north to (0,2) offers (1,2),(0,1), so the two lines really
  // differ). Both arms are 123 now; their per-kind split differs only in stay vs continue.
  assert.equal(run.clickCount, 123);
  assert.equal(run.counts.direction, 3);
  assert.equal(run.counts.decline, run.counts.roll - 1);
  // Every recorded click is accounted for by exactly one kind — no unexplained click.
  assert.equal(run.clickCount,
    run.counts.roll + run.counts.direction + run.counts.buy + run.counts.decline
      + (run.counts.stay ?? 0) + (run.counts.continue ?? 0) + (run.counts.end ?? 0));
  // Still exactly 60 player turns: a continue click already contains the roll, and stay is
  // a separate screen on top of that turn. Neither adds a turn.
  assert.equal(run.counts.roll + (run.counts.continue ?? 0), 60);
  assert.match(run.end.hint, result);
}
assert.match(stay.fork.logAdded.join('\n'), /你留在 \(3,3\)，放弃剩余 7 步/);
assert.equal(stay.fork.after.players[0].facing, '东');
const repeatWall = stay.clicks.find(c => c.before.day === 2 && c.kind === 'direction');
assert.equal(repeatWall?.target.dir, '北');
assert.equal(stay.counts.stay, 1);
const [auto, manual] = p.runs;
// 121/65 → 122/66 with the same day-4 fork question (2c20456); the 56-click saving is unchanged.
assert.deepEqual([auto.clickCount, manual.clickCount], [66, 122]);
// The saving is exactly one click per merged roll: no other kind of click got cheaper.
assert.equal(manual.clickCount - auto.clickCount, auto.counts.continue);
assert.deepEqual([p.comparisons.manual.rolls, p.comparisons.manual.sameEndAndLog], [60, true]);
for (const run of [auto, manual]) {
  const settlement = run.windows.find(w => w.day === 13 && w.mark === 'settlement');
  assert.match(settlement.logAdded.join('\n'), /你 停在 \(0,4\).*付 现金 80 \+ 存款 122 = 202 租金/);
  assert.match(run.end.hint, /你 赢.*终局：你 17,322 · 对手 16,878/);
  assert.ok(!run.clicks.some(c => c.before.day === 60 && c.kind === 'continue'));
}
const next = auto.windows.find(w => w.day === 13 && w.mark === 'next-player-screen');
assert.match(next.state.hint, /^第 13 天停在 \(0,4\)：实付租 202（现金 80 \+ 存款 122）。/);
console.log('NEXT-FORK: PASS（留/北各 123（60 掷 + 3 岔口 + 1 买 + 59 不买）；南侧 122→66，省 56 次，仍各 60 掷，第 13 天实付 202 有回执）');
