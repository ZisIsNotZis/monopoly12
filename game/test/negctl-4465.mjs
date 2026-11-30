// 负对照（#4465）：证明「怎么算的？」那条新用例真能抓住它要抓的病。
//
// 两个变异，各自模拟一种**真实可能犯的错**：
//   M1  把 `syncAssetMath()` 整个变成空函数 —— 就是改前的行为：第 2 天起侧栏里那句话消失。
//       真机后果（`.tmp/howpanel/probe.py`）：第 5 天 `hidden=true`、盒子 0×0、
//       `elementFromPoint` 命中 `BODY`；读屏同伴按了没有任何变化（`d713aa7d…`）。
//   M1b 把这句话改成可聚焦的控件（加 `tabindex="0"`）—— 实测那样每屏多一个 Tab 停位
//       （六组键盘 14→15 键）。判据里那两条 `tabindex`/`role` 断言就是为它写的。
//   M2  把 `assetMathLines()` 里的 `assetsOf(g, me)` 换成自己拼的
//       `me.cash + me.deposit` —— 那就是「屏幕上一个数、引擎另一个数」的老病
//       （抵押中的地会凭空少算 4,000）。这一条只有**真的把它们对上**才会绿。
//
//   node game/test/negctl-4465.mjs
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const MAIN = new URL('../src/main.js', import.meta.url);
const src = readFileSync(MAIN, 'utf8');
const TMP_MAIN = new URL('../src/main.__negctl4465.js', import.meta.url);
const TMP_TEST = new URL('./ui.smoke.__negctl4465.mjs', import.meta.url);

/** 跑一次 ui.smoke 里那条新用例（只跑它，别把 62 条都拖一遍）。 */
function runGuard(testPath) {
  try {
    const out = execFileSync(process.execPath, [fileURLToPath(testPath)], {
      cwd: root, encoding: 'utf8', timeout: 180000,
    });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status || 1, out: (e.stdout || '') + (e.stderr || '') };
  }
}

/** 造一份指向变异模块的 ui.smoke 副本。跑**整份**而不是只挑那一条：
 *  上面 62 条用例都在同一份 main.js 上跑，变异会不会连带打红它们本身就是一条读数 ——
 *  只跑目标用例就看不见「这次改动还碰坏了什么」。 */
function withBrokenMain(testSrc) {
  /* `ui.smoke` 用的是**动态** import（`await import('../src/main.js')`），不是静态 from —— 第一版
   * 只改了静态那一处，于是变异文件根本没被加载，两个变异都假绿。两条都改。 */
  const out = testSrc
    .replace(/from '\.\.\/src\/main\.js'/g, "from '../src/main.__negctl4465.js'")
    .replace(/import\('\.\.\/src\/main\.js'\)/g, "import('../src/main.__negctl4465.js')");
  if (!out.includes('main.__negctl4465.js')) throw new Error('副本没指向变异模块：负对照会假绿');
  return out;
}

const checks = [];
function mutate(label, from, to, expectPattern) {
  if (!src.includes(from)) {
    checks.push({ label, ok: false, why: '变异锚点没找到（判据本身失效）' });
    return;
  }
  const broken = src.replace(from, to);
  writeFileSync(TMP_MAIN, broken);
  writeFileSync(TMP_TEST, withBrokenMain(readFileSync(new URL('./ui.smoke.mjs', import.meta.url), 'utf8')));
  const r = runGuard(TMP_TEST);
  const redAsExpected = r.code !== 0 && expectPattern.test(r.out);
  const failLines = r.out.split('\n').filter((l) => /^FAIL|^  ok/.test(l));
  checks.push({
    label, ok: redAsExpected,
    why: redAsExpected
      ? `red as expected — ${failLines.length} 条红/绿行，首条红：${failLines.find((l) => /^FAIL/.test(l)) || '(none)'}`
      : `rc=${r.code}, 目标断言没红：${failLines.filter((l) => /^FAIL/.test(l)).join(' | ') || r.out.split('\n').slice(-5).join(' | ')}`,
  });
}

try {
  // 先确认基线：未变异的代码上，这条用例必须是绿的（否则负对照证明不了任何事）。
  writeFileSync(TMP_TEST, readFileSync(new URL('./ui.smoke.mjs', import.meta.url), 'utf8'));
  const base = runGuard(TMP_TEST);
  checks.push({
    label: 'baseline: 未变异时整份 ui.smoke 绿',
    ok: base.code === 0 && /63 条通过/.test(base.out),
    why: base.code === 0 ? 'green' : `rc=${base.code}: ${base.out.split('\n').slice(-8).join(' | ')}`,
  });

  // M1：那句话不再被写出来（= 改前的行为：第 2 天起就没有这句）
  mutate('M1 那句话不再写出来（侧栏那段不再写）',
    "  const side = $('asset-math');\n  if (side) side.textContent =",
    "  const side = $('asset-math');\n  if (false) side.textContent =",
    /* 钉在**真会响的那一条**上。实测（`game/test/negctl-4465.mjs` 自己跑过）：M1 先红的是
     * 「正文不许为空」—— 因为先跑的是 `withLand=false` 那一支，`makeGame()` 刚把桩里的
     * textContent 清空过。不钉具体句子的话，这个负对照就退化成「只要有任意一条红就算成立」，
     * 那证明不了哪条断言有牙。 */
    /正文不许为空/);

  // M1b：把它做成可聚焦的控件（每屏多一个 Tab 停位）
  mutate('M1b 这句话被做成可聚焦控件（带 tabindex）',
    "  const side = $('asset-math');\n  if (side) side.textContent =",
    "  const side = $('asset-math');\n  if (side) side.setAttribute('tabindex', '0');\n  if (side) side.textContent =",
    /不得带 tabindex/);

  // M2：资产自己拼一套（漏地价与抵押的债）
  mutate('M2 资产换成自己拼的 cash+deposit',
    '= ${assetsOf(g, me).toLocaleString()}。`',
    '= ${(me.cash + me.deposit).toLocaleString()}。`',
    /牌上那个资产数必须 == assetsOf\(\)/);
} finally {
  for (const p of [TMP_MAIN, TMP_TEST]) { try { unlinkSync(p); } catch {} }
}

let bad = 0;
for (const c of checks) {
  if (!c.ok) bad++;
  console.log(`${c.ok ? '  ok  ' : 'FAIL  '}${c.label} — ${c.why}`);
}
console.log(bad ? `\n${bad} 条负对照不成立`
  : `\n${checks.length} 条通过（负对照成立：每条变异各自把目标用例打红，未变异时绿）`);
if (bad) process.exitCode = 1;
