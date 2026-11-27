// 反测：用**会抛错的本地页面**证明 contrast-replay 的 ev() 会把真正的页面错误说出来。
//
//   node game/story/throw-path-check.mjs            # 用它自己那份 connect/ev 逻辑
//
// 为什么要有：我曾把这里改成 r.exceptionDetails（错误地照搬了 steps.mjs 的写法），
// 结果真正的页面异常被吞掉、只报「no direction screen」。主人用一个抛错的页面反测指出这件事。
// 所以这条反测要一直留着：**注入一个已知错误，必须读到它的原文**。
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome } from './chrome-path.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_BIN || findChrome();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = await mkdtemp(join(tmpdir(), 'm12throw-'));
const page = join(HERE, 'throwser.html');
await writeFile(page, `<!doctype html><meta charset="utf-8"><title>thrower</title>
<script>
  window.boom = () => { throw new Error('INJECTED-PAGE-ERROR-42'); };
</script>
<body>ok</body>`, 'utf8');

const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });

let failures = 0;
try {
  let target = null;
  for (let i = 0; i < 90 && !target; i++) {
    try {
      const port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
    } catch { /* not up yet */ }
    if (!target) await sleep(150);
  }
  if (!target) throw new Error('chrome did not start');

  // **完全照抄 contrast-replay 的 connect**：pending 拿到的是整个回包 m。
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await once(ws, 'open');
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (evt) => {
    const m = JSON.parse(evt.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((res) => {
    const my = ++id; pending.set(my, res);
    ws.send(JSON.stringify({ id: my, method, params }));
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: 'file://' + page });
  await sleep(600);

  // 与 contrast-replay 的 ev() 同一份判断
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) {
      throw new Error(r.result.exceptionDetails.exception?.description
        || r.result.exceptionDetails.text);
    }
    return r.result?.result?.value;
  };

  // ① 正常调用要拿到值
  const okVal = await ev('1 + 1');
  if (okVal !== 2) { failures++; console.error(`FAIL 正常表达式应得 2，得到 ${okVal}`); }
  else console.log('  ok   正常表达式 → 2');

  // ② 抛错必须**读到注入的原文**，不能静默变成 undefined
  let caught = null;
  try { await ev('window.boom()'); } catch (e) { caught = e.message; }
  if (!caught) { failures++; console.error('FAIL 页面抛错没有被抛出（异常被吞掉了）'); }
  else if (!caught.includes('INJECTED-PAGE-ERROR-42')) {
    failures++; console.error(`FAIL 抛出的消息不含注入的原文：${caught.slice(0, 160)}`);
  } else console.log('  ok   页面抛错 → 原文被读出（含 INJECTED-PAGE-ERROR-42）');

  // ③ 死掉的对象引用也必须报错，而不是静默 undefined
  let caught2 = null;
  try { await ev('window.__nope__.x'); } catch (e) { caught2 = e.message; }
  if (!caught2) { failures++; console.error('FAIL 访问未定义对象没有被抛出'); }
  else console.log('  ok   访问 undefined 属性 → 被抛出');

  ws.close();
} finally {
  try { chrome.kill('SIGTERM'); } catch { /* noop */ }
  for (let i = 0; i < 40 && chrome.exitCode === null && chrome.signalCode === null; i++) await sleep(100);
  if (chrome.exitCode === null && chrome.signalCode === null) {
    try { chrome.kill('SIGKILL'); } catch { /* noop */ }
    await sleep(300);
  }
  try { await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 }); } catch { /* noop */ }
  try { await rm(page, { force: true }); } catch { /* noop */ }
}

if (failures) { console.error(`THROW-PATH: FAIL (${failures})`); process.exit(1); }
console.log('THROW-PATH: ok（页面异常会被读出原文，不再静默变成 undefined）');
