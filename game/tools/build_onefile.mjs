// #661 构建：把 game/src/*.js 的 ES module 图折成一个自包含 HTML。
//
// 为什么不用打包器：本仓库零依赖零构建（README:68），引一个 npm 打包器就把「改完刷新即见」
// 变成「先 npm i」。而这份代码的模块语法已经收敛到两种形态（实测：全部是
// `import {a, b as c} from './x.js'` 与声明式 `export const|let|function|class`，
// 没有 `export {}` / `export default` / `import * as` / `import.meta`），
// 所以一段可读的转换就够，且坏了自己能看懂。
//
// 产物结构与原模块一一对应：每个模块包在 `__def(name, fn)` 里，各有自己的作用域
// （engine.js 与 main.js 都叫 DIRS，拼平了会互相踩），导出写成 `__x.名字 = 名字`。
//   node game/tools/build_onefile.mjs [entry] [out]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SRC = path.join(ROOT, 'game/src');

const entry = process.argv[2] || 'main.js';
const outFile = process.argv[3] || path.join(ROOT, 'game/dist/monopoly12.html');

/** 递归收集模块（DFS，依赖先出）。 */
function collect(name, seen, order) {
  if (seen.has(name)) return;
  seen.add(name);
  const code = fs.readFileSync(path.join(SRC, name), 'utf8');
  const deps = importsOf(code);
  for (const d of deps) collect(d.from, seen, order);
  order.push({ name, code });
}

/** 抓出 `import ... from './x.js';`（含多行具名列表）。 */
function importsOf(code) {
  const out = [];
  const re = /^import\s+(?:\{([\s\S]*?)\}|(\*\s+as\s+(\w+)))\s+from\s+'(\.\/[^']+)';?$/gm;
  let m;
  while ((m = re.exec(code))) {
    const bindings = [];
    if (m[1]) {
      for (const part of m[1].split(',')) {
        const s = part.trim();
        if (!s) continue;
        const [imported, local] = s.split(/\s+as\s+/).map((x) => x.trim());
        bindings.push({ imported, local: local || imported });
      }
    } else if (m[3]) {
      bindings.push({ imported: '*', local: m[3] });
    }
    out.push({ bindings, from: m[4].replace(/^\.\//, ''), span: m[0] });
  }
  // 动态入场：`await import('./main.js');`（ring7 入口靠它在换盘之后加载 UI）。
  // 不跟这一步的后果是**静默的**：产物能写出来、也通过「零远程 URL」检查，
  // 但缺了 main.js，页面一打开就是 SyntaxError（await 落在一个非 async 包装里）。
  // #712 实测：alt 产物从 103564 掉到 45952，renderActions / LOG_SHOWN 全不见。
  const dyn = /^\s*await\s+import\(\s*'(\.\/[^']+)'\s*\);?$/gm;
  while ((m = dyn.exec(code))) {
    out.push({ bindings: [], from: m[1].replace(/^\.\//, ''), span: m[0], dynamic: true });
  }
  return out;
}

/** 模块体转换：剥 import/export，返回 {body, names}。 */
function transform(code) {
  const deps = importsOf(code);
  let body = code;

  // 0) 动态入场 → 同步取用（__req 本来就同步执行）
  body = body.replace(/^\s*await\s+import\(\s*'(\.\/[^']+)'\s*\);?$/gm,
    (_s, spec) => `__req(${JSON.stringify(spec.replace(/^\.\//, ''))});`);

  // 1) import 行 → 顶部 const 解构（别名走 `a: b`）。
  const header = deps.filter((d) => !d.dynamic).map((d) => {
    if (d.bindings[0] && d.bindings[0].imported === '*')
      return `const ${d.bindings[0].local} = __req(${JSON.stringify(d.from)});`;
    const parts = d.bindings.map((b) => (b.imported === b.local ? b.imported : `${b.imported}: ${b.local}`));
    return `const { ${parts.join(', ')} } = __req(${JSON.stringify(d.from)});`;
  });
  body = body.replace(/^import\s+[\s\S]*?from\s+'\.[^']+';?$/gm, '');

  // 2) export 声明 → 普通声明，名字登记下来。
  const names = [];
  const decl = /^export\s+(const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/gm;
  let m;
  while ((m = decl.exec(code))) names.push(m[2]);
  body = body.replace(/^export\s+(?=(const|let|var|function|class)\s)/gm, '');

  // 3) 剩下的 export 形态必须是零（提前炸，别产出一个假绿的包）。
  const left = body.match(/^export\b.*$/gm);
  if (left) throw new Error('未处理的 export 形态：\n' + left.join('\n'));

  const assigns = names.map((n) => `  __x.${n} = ${n};`).join('\n');
  return { header: header.join('\n'), body, assigns, names };
}

const order = [];
collect(entry, new Set(), order);

let bundle = '';
for (const mod of order) {
  const { header, body, assigns, names } = transform(mod.code);
  bundle += `\n/* ── ${mod.name}（导出 ${names.length}：${names.join(', ')}）── */\n`;
  bundle += `__def(${JSON.stringify(mod.name)}, function (__x) {\n`;
  if (header) bundle += header + '\n';
  bundle += body;
  bundle += `\n${assigns}\n});\n`;
}

// 入口必须显式求值一次：__def 只登记，不执行。少了这一行产物是「能开但一动不动」
// （本单第一次跑就踩到：__monopoly12 缺失，页面白屏无异常）。
const kickoff = `
__req(${JSON.stringify(entry)});
`;

const prelude = `
// 极简模块表：依赖先定义、首次取用时执行一次。
const __mods = Object.create(null);
function __def(name, fn) { __mods[name] = { fn, ran: false, x: null }; }
function __req(name) {
  const m = __mods[name];
  if (!m) throw new Error('模块缺失：' + name);
  if (!m.ran) { m.ran = true; m.x = {}; m.fn(m.x); }
  return m.x;
}
`;

const css = fs.readFileSync(path.join(ROOT, 'game/style.css'), 'utf8');
let html = fs.readFileSync(path.join(ROOT, 'game/index.html'), 'utf8');

// 外部引用全部内联（H1 的「零外部取用」靠这一步）。
const linkTag = /<link\s+rel="stylesheet"\s+href="[^"]+"\s*\/?>/;
const scriptTag = /<script\s+type="module"\s+src="[^"]+"\s*><\/script>/;
if (!linkTag.test(html)) throw new Error('index.html 里找不到样式外链');
if (!scriptTag.test(html)) throw new Error('index.html 里找不到 module 脚本外链');
html = html.replace(linkTag, () => `<style>\n${css}\n</style>`);
html = html.replace(
  scriptTag,
  () => `<script>\n(function () {\n'use strict';\n${prelude}${bundle}${kickoff}\n})();\n</script>`
);

// 断言 ① 不许留 `await import(...)`：它会被包进一个非 async 的 IIFE ⇒ 整份页面 SyntaxError。
// #712 的 alt 产物就是这样静的：大小变了、零远程 URL 也过，但一开就死。
if (/await\s+import\s*\(/.test(html)) {
  throw new Error('产物里还留着 `await import(...)`：动态入场没被折进去，页面会 SyntaxError');
}
// 断言 ② 入口源码里静态/动态提到过的每个模块都必须在产物里真的定义并执行过。
for (const name of order.map((o) => o.name)) {
  if (!html.includes(`__def(${JSON.stringify(name)}`)) throw new Error('产物里缺模块：' + name);
}
if (order.length !== new Set(order.map((o) => o.name)).size) throw new Error('模块图里有重复');
console.log(`graph: ${order.length} 个模块（${order.map((o) => o.name).join(', ')}）`);

// 断言：产物文本里不许留远程 URL（H1 C3）。
const urls = html.match(/https?:\/\/[^"'\s)]*/g) || [];
if (urls.length) throw new Error('产物里有远程 URL：' + urls.join(', '));

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
console.log(`built ${path.relative(ROOT, outFile)} ${Buffer.byteLength(html)}B from ${order.length} modules (${order.map((o) => o.name).join(', ')})`);
