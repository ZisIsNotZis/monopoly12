#!/usr/bin/env node
// #1226：一句话回答「对外交付的单文件版是不是落后于当前 game/src」。
//
// 背景：`game/dist/monopoly12.html` 是 README 让玩家双击就能玩的那一份，它在构建时把
// `game/src/*.js` 折成一个自包含 HTML。源码继续改而 dist 忘了重打包 ⇒ 预览与双击版
// 会对同一个盘面说不同的话（实测 seed=25 第 1 天：预览报「两边都浪费 4 步」，dist 只报落点）。
//
// 做法：不比较整份 HTML（时间、注释、语句改写都会让它恒不同），而是**逐模块逐语句**对账：
// 把 dist 里 `__def("name.js", function (__x) { ... })` 的正文取出来，再把 `game/src/<name>`
// 里每一条非 import/export 语句按顺序在正文里找。找不到的语句就是「dist 缺这条」。
//
//   node game/tools/check_dist.mjs            # 人读
//   node game/tools/check_dist.mjs --json     # 机器读
//
// 退出码：0 = 同源；1 = dist 落后（或 dist 不存在）；2 = 检查器自身出错。
// 它**不会**自动重新打包成盘上那份：重建只写到临时文件，用来逐字节比对，然后删掉。
//
// #3257b 的判词变更（旧判词会漏）：上面的逐语句搜索是**单向**的 —— 它只问「源码这条在产物里有没有」，
// 没问「产物里有没有源码已经删掉的」。实测反控：删掉 `const LOG_SHOWN = 14;`（dist 仍带旧代码，
// 行为与源码不同）旧版报 rc=0「同源」。所以判词改为**重建一次、逐字节比**（构建确定性已实测：
// 换绝对路径也出同一字节），双向、且比逐语句强。逐语句结果保留为诊断，用来指出缺哪一行。
// 注意：字节判词对空白敏感 —— 这正好是想要的，因为内联 CSS/JS 的空白也会进产物字节。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const DIST = path.join(ROOT, 'game/dist/monopoly12.html');
const SRC = path.join(ROOT, 'game/src');
// 构建图里有、但**不该**进主产物单文件的模块：它们是另一个入口（ring7）的入口脚本。
// 主文件入口是 main.js，所以这两个不内联是正常的 —— 见 game/alt/monopoly12-ring7.html。
const NOT_IN_MAIN_GRAPH = new Set(['altboard', 'main-ring7']);

export function extractModules(html) {
  const mods = new Map();
  const startRe = /__def\(\s*["']([^"']+)["']\s*,\s*function\s*\(__x\)\s*\{/g;
  let m;
  while ((m = startRe.exec(html))) {
    const name = m[1].replace(/\.js$/, '');
    let depth = 0;
    let i = startRe.lastIndex - 1;
    let j = i;
    let inStr = null;
    let esc = false;
    for (; j < html.length; j++) {
      const ch = html[j];
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (ch === '\\') { esc = true; continue; }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; continue; }
      if (ch === '/' && html[j + 1] === '/') { while (j < html.length && html[j] !== '\n') j++; continue; }
      if (ch === '/' && html[j + 1] === '*') { j += 2; while (j < html.length && !(html[j] === '*' && html[j + 1] === '/')) j++; j++; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { j++; break; } }
    }
    mods.set(name, html.slice(i + 1, j - 1));
    startRe.lastIndex = j;
  }
  return mods;
}

/** 返回 { same, rows: [{mod, status, missing:[{line,text}]}], css } */
export function checkDist({ distPath = DIST, srcDir = SRC } = {}) {
  if (!fs.existsSync(distPath)) return { same: false, reason: 'dist 不存在', rows: [] };
  const html = fs.readFileSync(distPath, 'utf8');
  const mods = extractModules(html);
  const files = fs.readdirSync(srcDir).filter((f) => f.endsWith('.js')).sort();
  const rows = [];
  for (const f of files) {
    const mod = f.replace(/\.js$/, '');
    if (NOT_IN_MAIN_GRAPH.has(mod)) { rows.push({ mod, status: '另一起点（不内联）', missing: [] }); continue; }
    if (!mods.has(mod)) { rows.push({ mod, status: 'dist 里没有', missing: [] }); continue; }
    const body = mods.get(mod);
    const lines = fs.readFileSync(path.join(srcDir, f), 'utf8').split('\n');
    let cursor = 0;
    const missing = [];
    // 多行 import 必须整段跳过：只看行首 `import` 会把续行（`dirCandidates, buyableNear, ...`、
    // `} from './engine.js';`）当成「dist 里缺这条语句」—— 实测 main 因此多报 5 条假缺失。
    // 一个会误报的检查器与被测对象说谎同样致命。
    let inImport = false;
    for (let k = 0; k < lines.length; k++) {
      const line = lines[k].trim();
      if (!line) continue;
      if (inImport) { if (/from\s+'[^']+';?$/.test(line)) inImport = false; continue; }
      if (/^import\s/.test(line)) {
        if (!/from\s+'[^']+';?$/.test(line)) inImport = true;
        continue;
      }
      const probe = line.replace(/^export\s+/, '');
      const at = body.indexOf(probe, cursor);
      if (at < 0) { missing.push({ line: k + 1, text: line.slice(0, 120) }); continue; }
      cursor = at + probe.length;
    }
    rows.push({ mod, status: missing.length ? `落后（缺 ${missing.length} 条语句）` : '同源', missing: missing.slice(0, 5) });
  }
  const cssMatch = /<style>([\s\S]*?)<\/style>/.exec(html);
  const cssNow = fs.readFileSync(path.join(ROOT, 'game/style.css'), 'utf8');
  // CSS 必须**忽略空白差异**再比：构建器把 `game/style.css` 原样拼进去，但换行/缩进
  // 不该决定「是否同源」（浏览器也不关心）。实测重建后还报不同，就是因为在这里卡住。
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const cssSame = !!cssMatch && norm(cssMatch[1]) === norm(cssNow);
  const rowsSame = rows.every((r) => r.status === '同源' || r.status === '另一起点（不内联）') && cssSame;
  // #3257b：逐语句搜索是**单向**的 —— 它只问「源码这条在产物里有没有」，没问「产物里有没有源码
  // 已经删掉的」。实测反控：从 src 删掉一条 `export const LOG_SHOWN = ...`，dist 仍带着旧代码、
  // 行为与源码不同，本检查器却报「同源」。那正是本文件开头要防的东西的反面：两个版本说不同的话。
  // 所以真正的判词改为**字节等同**：构建是确定性的（同一输入，换绝对路径也复建出同一字节，已实测），
  // 于是「重建一次、逐字节比」既双向、又比逐语句更强。逐语句结果保留为诊断（它还能指出缺哪一行）。
  // 只有默认路径才做重打包比对：调用方传自定义 distPath/srcDir 时，build_onefile 仍读真实的
  // ROOT/game/src，那样的字节比对会是假证据。
  let bytes = { checked: false };
  if (distPath === DIST && srcDir === SRC) {
    const tmp = path.join(os.tmpdir(), `m12-checkdist-${process.pid}-${Date.now()}.html`);
    try {
      execFileSync(process.execPath, [path.join(ROOT, 'game/tools/build_onefile.mjs'), 'main.js', tmp], { stdio: 'pipe' });
      const fresh = fs.readFileSync(tmp);
      const onDisk = fs.readFileSync(distPath);
      const sha = (b) => createHash('sha256').update(b).digest('hex');
      bytes = {
        checked: true,
        same: fresh.length === onDisk.length && fresh.equals(onDisk),
        freshSize: fresh.length,
        diskSize: onDisk.length,
        freshSha: sha(fresh),
        diskSha: sha(onDisk),
      };
    } catch (e) {
      bytes = { checked: true, same: false, reason: `重建失败：${String((e && e.message) || e).split('\n')[0]}` };
    } finally {
      try { fs.unlinkSync(tmp); } catch {}
    }
  }
  // 判词：字节等同为准，逐语句为诊断。两者任一红都算落后。
  const same = rowsSame && bytes.checked && bytes.same === true;
  return { same, rows, css: { same: cssSame }, bytes, rowsSame };
}

function main() {
  const r = checkDist();
  if (process.argv.includes('--json')) { console.log(JSON.stringify(r, null, 1)); process.exitCode = r.same ? 0 : 1; return; }
  console.log(r.same ? '同源：dist 与当前 game/src 一致' : '落后：dist 不是用当前 game/src 打包的');
  if (r.bytes && r.bytes.checked) {
    console.log(r.bytes.same
      ? `  字节等同（重建 ${r.bytes.freshSize}B / ${r.bytes.freshSha.slice(0, 12)}…）`
      : `  字节不同（重建 ${r.bytes.freshSize}B / ${r.bytes.freshSha.slice(0, 12)}… ≠ 盘上 ${r.bytes.diskSize}B / ${r.bytes.diskSha.slice(0, 12)}…）`);
  }
  if (r.bytes && r.bytes.reason) console.log(`  ${r.bytes.reason}`);
  for (const row of r.rows) {
    console.log(`  ${row.status.padEnd(20)} ${row.mod}`);
    for (const m of row.missing) console.log(`      缺 L${m.line}: ${m.text}`);
  }
  if (r.reason) console.log(`  ${r.reason}`);
  if (r.css && !r.css.same) console.log('  内联 CSS 与 game/style.css 不同');
  if (!r.same) console.log('\n重打包：node game/tools/build_onefile.mjs');
  process.exitCode = r.same ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
