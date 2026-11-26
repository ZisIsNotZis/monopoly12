// 负对照（#660）：证明 H2 的两条断言真能抓住「存档机制被改坏」。
//
// 两条分别验：
//   N2-a 把 checkpoint() 的「只在检查点写」改成处处写 ⇒ h2-refresh 仍绿（这没毒），
//       但 save-probe 的 N2 用例必须红。这是「机制不对即使能恢复也算失败」那条判据。
//   N2-b 把写入点从 render 搬到「只在 idle」⇒ 决策点那一步不该丢，但这一步
//       我们的判据不要求，故不验；改验更关键的一条：把恢复时的 apply 去掉一格字段
//       （deposit），h2-refresh 必须红。
//
//   node game/test/negctl-660.mjs
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const SAVE = new URL('../src/save.js', import.meta.url);
const src = readFileSync(SAVE, 'utf8');

function run(cmd, args) {
  try {
    return { code: 0, out: execFileSync(cmd, args, { cwd: root, encoding: 'utf8' }) };
  } catch (e) {
    return { code: e.status || 1, out: (e.stdout || '') + (e.stderr || '') };
  }
}

const checks = [];

// ── N2-a：把「只在检查点写」改掉 ──
const brokenGate = src.replace(
  'export function isCheckpoint(g) {\n  return g.phase === \'idle\' || g.phase === \'decide\';\n}',
  'export function isCheckpoint(g) {\n  return true; // 负对照：蓄意拆掉「只在检查点写」\n}',
);
if (brokenGate === src) {
  console.log('FAIL  没找到 isCheckpoint 实现，负对照本身失效');
  process.exit(1);
}
writeFileSync(SAVE, brokenGate);
try {
  const r = run(process.execPath, ['game/test/save-probe.mjs']);
  checks.push({
    name: 'N2-a 拆掉「只在检查点写」⇒ save-probe 必须红',
    // The predicate must be「有一行以 FAIL 开头并且点名 N2」, NOT「rc≠0 且输出里出现过 N2」.
    // Measured 2026-11-27: the probe ships with its own C4 red, so a *healthy* probe already exits 1,
    // and its healthy text already contains the string N2 (its passing case line is printed) — the
    // loose predicate was therefore satisfied by an unmutated probe: green control with no teeth at all.
    ok: r.out.split('\n').some((x) => x.startsWith('FAIL') && /N2/.test(x)),
    code: r.code,
    tail: r.out.split('\n').filter((x) => x.startsWith('FAIL')).join(' | '),
  });
} finally {
  writeFileSync(SAVE, src);
}

// ── N2-b：恢复时漏掉一个字段（存款）──
const brokenApply = src.replace(
  '      cash: src.cash, deposit: src.deposit, seat: src.seat,',
  '      cash: src.cash, deposit: 0, seat: src.seat, // 负对照：漏掉存款',
);
if (brokenApply === src) {
  console.log('FAIL  没找到 apply 的字段赋值，负对照本身失效');
  process.exit(1);
}
writeFileSync(SAVE, brokenApply);
try {
  const r = run(process.execPath, ['game/test/h2-refresh.mjs']);
  const last = r.out.trim().split('\n').pop();
  let parsed = null;
  try { parsed = JSON.parse(last); } catch { /* 探针可能没输出 JSON */ }
  checks.push({
    name: 'N2-b 恢复时漏掉存款 ⇒ h2-refresh 必须红',
    ok: !(parsed && parsed.ok === true),
    code: r.code,
    tail: parsed ? JSON.stringify(parsed.diff) : last.slice(0, 160),
  });
} finally {
  writeFileSync(SAVE, src);
}

let bad = 0;
for (const c of checks) {
  if (c.ok) console.log('  ok  ' + c.name);
  else { bad++; console.log('FAIL  ' + c.name + '  →  ' + (c.tail || c.code)); }
}
console.log(`\n${checks.length - bad} 条通过${bad ? '（负对照有失效）' : '（负对照成立：两条 H2 断言有牙）'}`);
process.exitCode = bad ? 1 : 0;
