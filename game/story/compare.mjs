// Merge the two viewport runs into walk.json and check they say the same thing.
//
//   node game/story/compare.mjs            (after steps.mjs 390 1 and steps.mjs 1280 1)
//
// What it compares, per step, between 390x844 and 1280x900: status bar, hint, seed/map readouts,
// every button label AND every button title, every log line, and the candidate cells (dir/text/rent).
// Text identical is the claim README.md makes, so it is checked verbatim rather than by length:
// a single digit of rent inside a line that happens to be off-screen would still show up here.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = async (f) => JSON.parse(await readFile(join(HERE, f), 'utf8'));
const A = await read('390x844-seed1.json');
const B = await read('1280x900-seed1.json');
const flat = [];
const diffs = [];
for (const run of [A, B]) {
  for (const s of run.steps) {
    if (s.step === 'idle2') continue;   // the same idle screen re-shot during the opponent's turn, byte-identical
    flat.push({
      order: flat.length + 1, step: s.step, logTotal: s.logTotal, screenshot: s.screenshot, viewport: run.viewport.join('x'),
      status: s.status, hint: s.hint, buttons: s.buttons.map((b) => b.label), buttonTitles: s.buttons.map((b) => b.title),
      logLines: s.logLines, scrollY: s.scrollY, scrollMax: s.scrollMax,
      layout: s.layout,
      phase: s.phase, day: s.day, momentum: s.momentum, candidates: s.candidates, owned: s.owned,
      youSeatXY: s.youSeatXY, you: s.you, bot: s.bot, seedNote: s.seedNote, seedNow: s.seedNow, mapNow: s.mapNow,
      note: s.note,
    });
  }
}
// `layout` 是**版式**，不是文本：390×844 的动作条是 position:fixed，1280×900 的在流里，
// 两者的 bar.top / 棋盘可见高度本来就不同。所以它进 walk.json 供引用，但不进下面的 diffs。
const LAYOUT_IGNORED_FROM_TEXT_COMPARE = ['layout'];
const bl = (x) => x.buttons.map((b) => b.label);
const byName = new Map();
for (const s of A.steps) byName.set(s.step, { 390: s });
for (const s of B.steps) {
  if (byName.has(s.step)) byName.get(s.step)['1280'] = s;
  else byName.set(s.step, { 1280: s });
}
for (const [name, pair] of byName) {
  if (!pair['390'] || !pair['1280']) { diffs.push({ step: name, why: 'missing in one viewport', have: Object.keys(pair) }); continue; }
  for (const k of ['status', 'hint', 'seedNote', 'seedNow', 'mapNow']) {
    if (pair['390'][k] !== pair['1280'][k]) diffs.push({ step: name, field: k, v390: pair['390'][k], v1280: pair['1280'][k] });
  }
  if (JSON.stringify(bl(pair['390'])) !== JSON.stringify(bl(pair['1280']))) diffs.push({ step: name, field: 'buttons', v390: bl(pair['390']), v1280: bl(pair['1280']) });
  if (pair['390'].logLines.length !== pair['1280'].logLines.length) diffs.push({ step: name, field: 'logCount', v390: pair['390'].logLines.length, v1280: pair['1280'].logLines.length });
  if (JSON.stringify(pair['390'].logLines) !== JSON.stringify(pair['1280'].logLines))
    diffs.push({ step: name, field: 'logLines', v390: pair['390'].logLines, v1280: pair['1280'].logLines });
  if (JSON.stringify(pair['390'].buttons.map((b) => b.title)) !== JSON.stringify(pair['1280'].buttons.map((b) => b.title)))
    diffs.push({ step: name, field: 'buttonTitles', v390: pair['390'].buttons.map((b) => b.title), v1280: pair['1280'].buttons.map((b) => b.title) });
  if (JSON.stringify(pair['390'].candidates) !== JSON.stringify(pair['1280'].candidates))
    diffs.push({ step: name, field: 'candidates', v390: pair['390'].candidates, v1280: pair['1280'].candidates });
}
const sameSha = A.sha === B.sha;
const walk = {
  entry: 'game/dist/monopoly12.html (file://, offline; http/https/ws/wss blocked)',
  // 读数取自 run JSON，不写字面量：`steps.mjs` 跑前跑后各核一次产物 sha。
  dist_sha256: A.sha, dist_bytes: A.distBytes, seed: '1', policy: 'script policy: buy when offered, first candidate direction, else end turn (not a human)',
  offline: { blocked: ['http://*', 'https://*', 'ws://*', 'wss://*'], external_requests: { '390x844': A.ext, '1280x900': B.ext } },
  actions: { '390x844': A.actions.length, '1280x900': B.actions.length, sample: A.actions.slice(0, 6) },
  text_identical_across_viewports: diffs.length === 0 && sameSha,
  dist_unchanged_by_run: { '390x844': A.distSame, '1280x900': B.distSame, sha_after: { '390x844': A.shaAfter, '1280x900': B.shaAfter }, why: 'both runs only read the dist; the hash is re-read after the last screenshot' },
  layout_not_compared_as_text: {
    fields: LAYOUT_IGNORED_FROM_TEXT_COMPARE,
    why: 'layout is viewport-specific by design: at <=860px #actions is position:fixed at the viewport bottom, at >860px it stays in flow, and board height follows column width',
  },
  diffs, steps: flat,
};
await writeFile(join(HERE, 'walk.json'), JSON.stringify(walk, null, 2) + '\n');
console.log(`same sha: ${sameSha}  steps: ${flat.length}  text diffs: ${diffs.length}`);
for (const d of diffs) console.log(JSON.stringify(d).slice(0, 300));
console.log('\n--- verbatim, per step (390 form; 1280 identical) ---');
for (const [name, pair] of byName) {
  const s = pair['390'];
  console.log(`\n== ${name}  (${s.screenshot})  day=${s.day} phase=${s.phase} momentum=${s.momentum}`);
  console.log('STATUS: ' + s.status);
  console.log('HINT: ' + s.hint);
  console.log('BUTTONS: ' + bl(s).map((x) => '[' + x + ']').join(' '));
  console.log('LOG(last ' + s.logLines.length + '): ' + s.logLines.map((l) => '\n  · ' + l).join(''));
}
