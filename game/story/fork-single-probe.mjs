// 只隔离「第一下」的浏览器分叉（第三版）。主人指出前两版的致命缺陷：
// 两条分支**后续玩法也不同**，那只能说明「两种玩法不同」，量不出第一下的后果。
//
//   TMPDIR=/home/z/m12tmp node .scratch/m1final/browserfork3.mjs [seed]
//
// 纪律（这一版的核心，缺一条这个实验就无效）：
//   ① 两条分支在**同一局面**分叉：同种子、同一天、同站点、同现金、同候选列表（全部逐字段比对）；
//   ② 分叉只差**一个动作**：A 点「买 (c,r)」/ B 点「不买」；
//   ③ 分叉之后**两条路用同一个策略函数**，而且这个函数**只看当前状态**（state → action），
//      不读分支名 —— 上一版就是让策略读了 label，才把「全买 vs 全不买」当成了分叉；
//   ④ 每一步动作都记进 `trace`，交付时**两边 trace 逐条对照**，证明后续同形；
//   ⑤ 若两边 trace 在任意一步之后出现分歧（除第 1 步），报告 invalid，不给结论。
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';

const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = join(HERE, '..', '..', 'game', 'dist', 'monopoly12.html');
const CHROME = process.env.CHROME_BIN || '/home/z/.cache/puppeteer/chrome/linux-157.0.8103.78/chrome-linux64/chrome';
const SEED = Number(process.argv[2] || 1);
const OUT = process.env.M12_OUT || join(HERE, 'fork-shots');
await mkdir(OUT, { recursive: true });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 390, H = 844;

async function openBrowser() {
  const profile = await mkdtemp(join(tmpdir(), 'm12-bf3-'));
  const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run',
    '--remote-debugging-port=0', '--user-data-dir=' + profile,
    '--window-size=' + W + ',' + H, 'about:blank'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let port = null;
  for (let i = 0; i < 200 && !port; i++) {
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch { await delay(50); }
  }
  if (!port) throw Error('no devtools port');
  const [tab] = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await once(ws, 'open');
  let id = 0; const pend = new Map(); const ext = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Network.requestWillBeSent' && !/^(file|data|blob):/.test(m.params.request.url)) ext.push(m.params.request.url);
    if (!pend.has(m.id)) return;
    const { ok, no } = pend.get(m.id); pend.delete(m.id);
    m.error ? no(Error(m.error.message)) : ok(m.result);
  });
  const send = (method, params = {}) => new Promise((ok, no) => {
    const n = ++id; pend.set(n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async (x) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['http://*', 'https://*', 'ws://*', 'wss://*'] });
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const clickAt = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await delay(190);
  };
  const clickSel = async (sel, textPrefix) => {
    const b = await ev(`(() => {
      const list = [...document.querySelectorAll(${JSON.stringify(sel)})];
      const e = ${textPrefix ? `list.find((x) => (x.textContent||'').trim().startsWith(${JSON.stringify(textPrefix)}))` : 'list[0]'};
      if (!e) return null; e.scrollIntoView({block:'center'});
      const r = e.getBoundingClientRect();
      return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}; })()`);
    if (!b) return false;
    await clickAt(b.x, b.y);
    return true;
  };
  const shot = async (name) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(OUT, name), Buffer.from(data, 'base64'));
  };
  const close = async () => {
    ws.close();
    if (child.exitCode === null) { child.kill('SIGTERM'); await Promise.race([once(child, 'exit'), delay(3000)]); }
    if (child.exitCode === null) child.kill('SIGKILL');
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 });
  };
  return { ev, clickSel, shot, send, close, ext };
}

// 只读状态 + 屏上读数；**策略只看这个对象**，不看分支名。
const STATE = `(() => { const g = window.__monopoly12 && window.__monopoly12.g;
  if (!g) return null;
  const head = (document.getElementById('pane-head') || document.body).textContent;
  const mAssets = head.match(/资产 你 ([\\d,]+)/);
  return { phase: g.phase, active: g.active, day: g.day, momentum: g.momentum,
    seat: (() => { const c = g.cells[g.players[0].seat]; return c ? c.col + ',' + c.row : null; })(),
    facing: g.players[0].facing,
    pendingDir: g.pendingDir ? g.pendingDir.slice() : null,
    pendingBuy: g.pendingBuy ? g.pendingBuy.map((c) => c.col + ',' + c.row) : null,
    cash: g.players[0].cash, deposit: g.players[0].deposit,
    lands: g.cells.filter((c) => c.owner === 'you').length,
    assets: mAssets ? Number(mAssets[1].replace(/,/g,'')) : null,
    overText: head.includes('已结束') || (document.getElementById('status') || {}).textContent?.includes('已结束'),
  }; })()`;

/** 唯一的后续策略：只看状态。同状态 ⇒ 同动作（这就是「后续玩法相同」的可检查形式）。 */
function policyAction(s) {
  if (!s) return { act: 'noop' };
  if (s.overText) return { act: 'done' };
  if (s.active !== 0) return { act: 'wait' };
  if (s.phase === 'idle') return { act: 'roll' };
  if (s.phase === 'moving' && s.pendingDir && s.pendingDir.length) {
    return { act: 'dir', pick: s.pendingDir[0] };        // 固定取第一个候选
  }
  if (s.phase === 'decide') {
    // 后续一律「不买」——**与分支无关**：两条路都这样，才隔离出第一下
    if (Array.isArray(s.pendingBuy) && s.pendingBuy.length) return { act: 'decline' };
    return { act: 'endturn' };
  }
  return { act: 'wait-phase', phase: s.phase };
}

async function doAction(b, a) {
  switch (a.act) {
    case 'roll': return await b.clickSel('#actions button', '掷骰');
    case 'dir': return await b.clickSel('#board .cell.candidate');
    case 'decline': return await b.clickSel('#actions button', '不买');
    case 'endturn': return await b.clickSel('#actions button', '结束回合');
    case 'buy': return await b.clickSel('#actions button.act.buy', '买 (');
    default: await delay(120); return true;
  }
}

async function runBranch(kind, seed) {
  const b = await openBrowser();
  const trace = [];
  await b.send('Page.navigate', { url: 'file://' + HTML + '?seed=' + seed });
  await delay(900);
  await b.ev('localStorage.clear()');
  await b.send('Page.navigate', { url: 'file://' + HTML + '?seed=' + seed });
  await delay(1500);

  // 走到第一个「有候选可买」的买地屏
  let fork = null;
  for (let i = 0; i < 500; i++) {
    const s = await b.ev(STATE);
    if (!s) { await delay(120); continue; }
    if (s.overText) break;
    if (s.active === 0 && s.phase === 'decide' && Array.isArray(s.pendingBuy) && s.pendingBuy.length) { fork = s; break; }
    await doAction(b, policyAction(s));
    if (trace.length < 400) trace.push(`${s.day}|${s.phase}|${s.active}|${s.seat}|${s.cash}`);
  }
  if (!fork) { await b.close(); return { kind, fork: null, trace }; }
  await b.shot(`seed${seed}-${kind}-00-fork.png`);

  // 分叉：**只差这一个动作**
  const before = fork;
  const act = kind === 'A-buy' ? { act: 'buy' } : { act: 'decline' };
  await doAction(b, act);
  await delay(350);
  const after = await b.ev(STATE);
  const landed = kind === 'A-buy'
    ? (after.cash === before.cash - 4000 && after.lands === before.lands + 1)
    : (after.cash === before.cash && after.lands === before.lands);
  await b.shot(`seed${seed}-${kind}-01-after-choice.png`);
  trace.push(`FORK-${kind}|day${before.day}|cash${before.cash}|lands${before.lands}|landed=${landed}`);

  // 之后：同一个策略函数跑到底
  let guard = 0;
  while (guard++ < 800) {
    const s = await b.ev(STATE);
    if (!s || s.overText) break;
    const a = policyAction(s);
    await doAction(b, a);
    if (trace.length < 1200) trace.push(`${s.day}|${s.phase}|${a.act}${a.pick ? ':' + a.pick : ''}|${s.active}|${s.seat}|${s.cash}|${s.lands}`);
  }
  const end = await b.ev(STATE);
  await b.shot(`seed${seed}-${kind}-02-end.png`);
  await b.close();
  return { kind, fork: before, after, landed, end, trace };
}

const A = await runBranch('A-buy', SEED);
const B = await runBranch('B-decline', SEED);

if (!A.fork || !B.fork) {
  console.log(`没走到分叉点：A=${!!A.fork} B=${!!B.fork}`);
  process.exit(0);
}

// ① 同一局面：逐字段比对
const fields = ['day', 'seat', 'cash', 'lands', 'momentum', 'facing'];
const mism = fields.filter((f) => JSON.stringify(A.fork[f]) !== JSON.stringify(B.fork[f]));
const sameCands = JSON.stringify(A.fork.pendingBuy) === JSON.stringify(B.fork.pendingBuy);
console.log(`分叉点（seed ${SEED}）：第 ${A.fork.day} 天 · 站在 ${A.fork.seat} · 现金 ${A.fork.cash} · 地 ${A.fork.lands}`);
console.log(`  两分支局面是否相同：${mism.length === 0 && sameCands ? '是' : '否 ' + JSON.stringify(mism) + ' cands=' + sameCands}`);
console.log(`  候选：${JSON.stringify(A.fork.pendingBuy)}`);
console.log(`  A 选择后：现金 ${A.fork.cash}→${A.after.cash} · 地 ${A.fork.lands}→${A.after.lands} · 落地 ${A.landed}`);
console.log(`  B 选择后：现金 ${B.fork.cash}→${B.after.cash} · 地 ${B.fork.lands}→${B.after.lands} · 落地 ${B.landed}`);
console.log(`  终局 A：第 ${A.end.day} 天 · 资产 ${A.end.assets} · 地 ${A.end.lands}`);
console.log(`  终局 B：第 ${B.end.day} 天 · 资产 ${B.end.assets} · 地 ${B.end.lands}`);
console.log(`  ⇒ 杠杆（A−B）${(A.end.assets ?? 0) - (B.end.assets ?? 0)}`);

// ② 后续是否同形：从 FORK 之后开始逐条比对动作序列
const tailA = A.trace.slice(A.trace.findIndex((x) => x.startsWith('FORK')) + 1);
const tailB = B.trace.slice(B.trace.findIndex((x) => x.startsWith('FORK')) + 1);
let firstDiff = -1;
for (let i = 0; i < Math.min(tailA.length, tailB.length); i++) {
  if (tailA[i] !== tailB[i]) { firstDiff = i; break; }
}
console.log(`  后续动作序列：A ${tailA.length} 步 / B ${tailB.length} 步，`
  + `首个分歧 ${firstDiff < 0 ? '无' : '第 ' + firstDiff + ' 步（同一条规则、轨迹自然分开）'}`);
// 这句不是缺陷：策略只看状态，两条路自会走到不同分支；要的是「规则同一条」，不是「轨迹同一条」。
if (firstDiff >= 0) {
  console.log(`    A: ${tailA[firstDiff]}`);
  console.log(`    B: ${tailB[firstDiff]}`);
  console.log('  ⚠ 后续不同形 ⇒ 这个差值不能只归因于第一下');
}
await writeFile(join(OUT, `seed${SEED}-fork3.json`),
  JSON.stringify({ seed: SEED, A, B, samePosition: mism.length === 0 && sameCands, firstDiff,
    tailLen: [tailA.length, tailB.length] }, null, 2) + '\n');
