// 390×844 offline touch replay. No app calls or storage writes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findChrome } from './chrome-path.mjs';

const url = new URL('../dist/monopoly12.html', import.meta.url);
const artifact = await readFile(url);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shots = process.argv[2]; // optional: existing output directory
const qs = s => `document.querySelector(${JSON.stringify(s)})`;
const btn = text => `[...document.querySelectorAll('#actions button')].find(e=>e.textContent.startsWith(${JSON.stringify(text)}))`;
const snap = `(() => {
  const g = window.__monopoly12?.g;
  if (!g) return null;
  const txt = s => document.querySelector(s)?.innerText;
  const xy = p => [g.cells[p.seat].col, g.cells[p.seat].row];
  const cell = (x,y) => document.querySelector('.cell[data-col="'+x+'"][data-row="'+y+'"]');
  const mark = (x,y) => {
    const el=cell(x,y), r=el.getBoundingClientRect();
    return { label:el.dataset.collapseLabel ?? null, kind:g.cells.find(c=>c.col===x&&c.row===y).kind,
      positioned:getComputedStyle(el).position==='relative', title:el.title,
      visible:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) };
  };
  return { day:g.day, active:g.active, phase:g.phase, momentum:g.momentum, lastRoll:g.lastRoll,
    players:g.players.map(p=>({xy:xy(p), facing:p.facing, cash:p.cash})),
    own:g.cells.filter(c=>c.owner).map(c=>[c.col,c.row,c.owner]),
    hint:txt('#hint'), note:txt('.road-trial-note'), log:[...document.querySelectorAll('#log li')].map(e=>e.innerText),
    actions:[...document.querySelectorAll('#actions button')].map(e=>e.innerText),
    dirs:[...document.querySelectorAll('.cell.candidate')].map(e=>e.dataset.dir),
    live:mark(3,2), gap:mark(3,3), trial:g.roadCollapse ?? null, y:scrollY,
    viewport:[innerWidth,innerHeight], touch:navigator.maxTouchPoints, mode:location.search };
})()`;
const saves = `JSON.stringify(Object.entries(localStorage).sort(([a],[b])=>a.localeCompare(b)))`;

async function run(choice) {
  const profile = await mkdtemp(join(tmpdir(), 'm12-road-'));
  const browser = spawn(findChrome(), ['--headless=new','--disable-background-networking','--disable-component-update',
    '--no-first-run','--proxy-server=http://127.0.0.1:1','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'], {stdio:'ignore'});
  let ws, failure;
  browser.on('error', e => { failure = e; });
  const pending = new Map(), ext = new Set(), taps = [], frames = {};
  let id = 0;
  const send = (method, params={}) => new Promise((resolve, reject) => {
    const n=++id;
    const timeout=setTimeout(()=>{pending.delete(n);reject(Error(`CDP timeout: ${method}`));},5000);
    pending.set(n, m=>{clearTimeout(timeout);m.error?reject(Error(`${method}: ${m.error.message}`)):resolve(m.result);});
    ws.send(JSON.stringify({id:n,method,params}));
  });
  async function ev(expression) {
    const {result,exceptionDetails} = await send('Runtime.evaluate',{expression,returnByValue:true});
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  async function wait(fn, label) {
    let s;
    for (let n=0;n<160;n++) { s=await ev(snap); if(s&&fn(s)) return s; await sleep(25); }
    throw Error(`${choice}: ${label} timed out (${JSON.stringify(s)})`);
  }
  async function tap(selector,name) {
    const p = await ev(`(()=>{const e=${selector};if(!e)return null;const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:e.contains(document.elementFromPoint(x,y)),text:e.innerText};})()`);
    assert.ok(p?.hit, `${choice}: ${name} not tappable without scrolling (${JSON.stringify(p)})`);
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    taps.push({name,text:p.text,xy:[p.x,p.y].map(x=>+x.toFixed(1))});
  }
  async function keyActivate(selector) {
    const key = (type, name, vk, text) => send('Input.dispatchKeyEvent', {
      type, key:name, code:name, windowsVirtualKeyCode:vk, ...(text ? {text,unmodifiedText:text} : {}),
    });
    for(let tab=0;tab<32;tab++) {
      if (await ev(`document.activeElement===${selector}`)) {
        await key('keyDown','Enter',13,String.fromCharCode(13));
        await key('keyUp','Enter',13);
        return tab;
      }
      await key('rawKeyDown','Tab',9);
      await key('keyUp','Tab',9);
    }
    throw Error('Tab could not reach '+selector);
  }
  async function frame(label, predicate) {
    const s = frames[label] = await wait(predicate,label);
    s.taps=taps.length;
    if (shots) {
      const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      await writeFile(join(shots,`${choice}-${label}.png`),Buffer.from(data,'base64'));
    }
    return s;
  }
  try {
    let port;
    for (let n=0;n<120&&!port;n++) {
      if(failure||browser.exitCode!==null) throw failure || Error(`Chrome exited ${browser.exitCode}`);
      port=await readFile(join(profile,'DevToolsActivePort'),'utf8').then(s=>Number(s.split('\n')[0]),()=>null);
      if(!port) await sleep(50);
    }
    assert.ok(port,'Chrome endpoint not found');
    const tabs=await (await fetch(`http://127.0.0.1:${port}/json/list`,{signal:AbortSignal.timeout(5000)})).json();
    ws = new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
    await once(ws,'open',{signal:AbortSignal.timeout(5000)});
    ws.onmessage=({data})=>{
      const m=JSON.parse(data);
      if(m.method==='Network.requestWillBeSent'&&!/^(file|data|blob):/.test(m.params.request.url)) ext.add(m.params.request.url);
      const cb=pending.get(m.id);
      if(cb){pending.delete(m.id);cb(m);}
    };
    await send('Network.enable');
    await send('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    const ordinary = new URL(url);
    if (choice==='hold') ordinary.searchParams.set('seed','144');
    await send('Page.navigate',{url:ordinary.href});
    const initial=await frame('entry',s=>s.actions.some(a=>a.startsWith('试玩塌路')));
    assert.deepEqual(initial.viewport,[390,844]);
    assert.equal(initial.touch,1);
    assert.equal(initial.y,0);
    if(choice==='hold') {
      await tap(btn('掷骰'),'ordinary-roll');
      await wait(s=>s.actions.some(a=>a.startsWith('买 (')),'ordinary purchase');
      await tap(btn('买 ('),'ordinary-buy');
    }
    const saved=await wait(s=>s.active===0&&s.phase==='idle','ordinary checkpoint');
    const original=await ev(saves);
    assert.notEqual(original,'[]','isolation must start with a real save');
    if(choice==='hold') assert.equal(saved.own.filter(c=>c[2]==='you').length,1);
    await tap(btn('试玩塌路'),'enter');
    const ready=await frame('start',s=>s.mode.includes('trial=road-collapse')&&s.actions.includes('掷骰'));
    assert.equal(ready.y,0);
    assert.deepEqual([ready.day,ready.live.label,ready.live.positioned],[1,'活',true]);
    assert.equal(await ev(saves),original);
    await tap(btn('掷骰'),'first-roll');
    const fork=await frame('forecast',s=>s.dirs.includes('北')&&s.dirs.includes('南'));
    assert.deepEqual(fork.players[0].xy,[3,3]);
    assert.equal(fork.momentum,7);
    assert.deepEqual(fork.lastRoll,[5,5]);
    assert.match(fork.note,/往北.*\(3,2\).*\(3,3\).*断.*往南.*留步/);
    assert.deepEqual([fork.live.visible,fork.gap.visible,fork.gap.label,fork.gap.positioned],[true,true,'将断',true]);
    await tap(choice==='hold'?btn('留在'):qs('.cell.candidate[data-dir="北"]'),choice);
    const landed=await frame('landed',s=>s.phase==='decide'&&s.active===0);
    assert.equal(landed.gap.visible,true);
    assert.deepEqual([landed.gap.label,landed.gap.kind,landed.players[0].xy],choice==='hold'?[null,'road',[3,3]]:['断','void',[3,1]]);
    assert.deepEqual(landed.actions.filter(a=>a.startsWith('买 (')).map(a=>a.match(/\(([^)]+)\)/)[1]),choice==='hold'?['4,3']:['4,1','2,1','3,0']);
    await tap(btn('不买'),'decline');
    const next=await frame('next-ready',s=>s.day===2&&s.phase==='idle'&&s.active===0);
    if(choice==='hold') assert.deepEqual([next.live.label,next.gap.kind],['活','road']);
    else {
      assert.match(next.note,/\(3,3\) 现在不能走/);
      assert.ok(next.log.some(x=>x.includes('对手')&&x.includes('(3,3)')&&x.includes('撞墙')), JSON.stringify(next.log));
    }
    await tap(btn('掷骰'),'second-roll');
    const follow=await frame('next-move',s=>s.day===2&&s.phase!=='idle'&&s.active===0);
    if(choice==='hold') {
      assert.deepEqual(follow.players[0].xy,[3,3]);
      assert.deepEqual(follow.dirs,['北','南']);
      assert.ok(!follow.actions.some(a=>a.startsWith('留在')));
      assert.equal(follow.gap.kind,'road');
    } else {
      assert.deepEqual(follow.players[0].xy,[3,2]);
      assert.equal(follow.phase,'decide');
      assert.match(follow.hint,/走了 1 步后被 \(3,3\) 挡住/);
      assert.equal(follow.gap.kind,'void');
    }
    if (choice==='north' && process.env.M12_ROAD_FULL==='1') {
      let turn = follow;
      for (let n=0;n<240&&turn.phase!=='over';n++) {
        if (turn.phase==='idle') await tap(btn('掷骰'),'continue-roll');
        else if (turn.phase==='moving') await tap(qs('.cell.candidate[data-dir]'),'first-direction');
        else if (turn.actions.some(a=>a.startsWith('不买'))) await tap(btn('不买'),'continue-decline');
        else if (turn.actions.includes('结束并掷骰')) await tap(btn('结束并掷骰'),'continue-combined');
        else await tap(btn('结束回合'),'continue-end');
        turn = await wait(s=>s.phase==='over'||s.active===0,'full trial');
      }
      const end = await frame('full-end',s=>s.phase==='over');
      assert.equal(end.day,61);
      assert.equal(end.gap.kind,'void');
      assert.ok(end.actions.some(a=>a.startsWith('重开一局')));
    }
    assert.equal(await ev(saves),original);
    await send('Page.reload');
    await wait(s=>s.day===1&&s.phase==='idle'&&s.live.label==='活'&&s.gap.kind==='road','trial refresh');
    assert.equal(await ev(saves),original);
    let keyboard;
    if (choice==='north') {
      await send('Emulation.setTouchEmulationEnabled',{enabled:false});
      const rollTabs = await keyActivate(btn('掷骰'));
      await wait(s=>s.dirs.includes('北'),'keyboard forecast');
      const northTabs = await keyActivate(qs('.cell.candidate[data-dir="北"]'));
      const result = await wait(s=>s.gap.label==='断','keyboard result');
      const focus = await ev(`(() => {
        const h=document.querySelector('#hint'), r=h.getBoundingClientRect(),
          d=document.querySelector('.collapse-void'), t=d.getBoundingClientRect(),
          bar=document.querySelector('#actions').getBoundingClientRect();
        return { focused:document.activeElement===h&&h.matches(':focus-visible'),
          hint:[r.top,r.bottom], gap:[t.top,t.bottom], barTop:bar.top };
      })()`);
      assert.ok(focus.focused && focus.hint[0]>=0 && focus.gap[0]>=focus.hint[1] && focus.gap[1]<=focus.barTop, JSON.stringify(focus));
      assert.equal(result.gap.visible,true);
      keyboard = {rollTabs,northTabs,focus};
      await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
      await send('Page.reload');
      await wait(s=>s.day===1&&s.phase==='idle'&&s.live.label==='活','keyboard trial refresh');
    }
    await tap(btn('退出试玩'),'exit');
    const back=await frame('returned',s=>!s.trial&&s.actions.includes('掷骰'));
    assert.deepEqual([back.day,back.own,back.players],[saved.day,saved.own,saved.players]);
    assert.equal(await ev(saves),original);
    assert.deepEqual([...ext],[]);
    return { taps, frames, keyboard, ordinarySaveSha256:hash(original), externalRequests:[...ext] };
  } finally {
    ws?.close();
    if(browser.exitCode===null&&!browser.killed){browser.kill();await Promise.race([once(browser,'exit'),sleep(2000)]);}
    await rm(profile,{recursive:true,force:true});
  }
}
const north=await run('north'), hold=await run('hold');
for (const arm of [north,hold]) assert.deepEqual(arm.frames['next-move'].lastRoll,[1,4]);
assert.equal(north.frames['next-move'].taps,5);
assert.equal(hold.frames['next-move'].taps-2,5);
assert.deepEqual(await readFile(url),artifact,'artifact changed during replay');
console.log(JSON.stringify({pass:true,artifact:{bytes:artifact.length,sha256:hash(artifact)},north,hold},null,2));
