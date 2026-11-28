// Replay both responses from the normal offline entry, in Chrome with mouse and touch.
// node game/story/road-response-replay.mjs [path/to/offline.html] [existing-shot-dir]
// No app calls or storage writes; the exposed game state is read only for assertions.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const url = process.argv[2] ? pathToFileURL(resolve(process.argv[2])) : new URL('../dist/monopoly12.html', import.meta.url);
const { findChrome } = await import(pathToFileURL(join(dirname(fileURLToPath(url)), '../story/chrome-path.mjs')));
const shots = process.argv[3];
const artifact = await readFile(url);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const qs = s => `document.querySelector(${JSON.stringify(s)})`;
const btn = text => `[...document.querySelectorAll('#actions button')].find(e=>e.textContent.trimStart().startsWith(${JSON.stringify(text)}))`;
const saves = `JSON.stringify(Object.entries(localStorage).sort(([a],[b])=>a.localeCompare(b)))`;
const snap = `(() => {
  const g = window.__monopoly12?.g;
  if (!g) return null;
  const el = s => document.querySelector(s);
  const text = s => el(s)?.innerText;
  const box = e => {
    if (!e) return null;
    const r=e.getBoundingClientRect();
    const x=r.left+r.width/2,y=r.top+r.height/2;
    return {x,y,top:r.top,bottom:r.bottom, hit:e.contains(document.elementFromPoint(x,y))};
  };
  const mark = (x,y) => {
    const e=el('.cell[data-col="'+x+'"][data-row="'+y+'"]');
    const c=g.cells.find(c=>c.col===x&&c.row===y);
    return { label:e.dataset.collapseLabel ?? null, kind:c.kind, title:e.title, box:box(e) };
  };
  const players=g.players.map(p=>({xy:[g.cells[p.seat].col,g.cells[p.seat].row],facing:p.facing,cash:p.cash,deposit:p.deposit}));
  return { day:g.day, active:g.active, phase:g.phase, momentum:g.momentum, lastRoll:g.lastRoll, players,
    own:g.cells.filter(c=>c.owner).map(c=>[c.col,c.row,c.owner]),
    hint:text('#hint'), note:text('.road-trial-note'), noteBox:box(el('.road-trial-note')), log:[...document.querySelectorAll('#log li')].map(e=>e.innerText),
    actions:[...document.querySelectorAll('#actions button')].map(e=>({text:e.innerText,disabled:e.disabled,box:box(e)})),
    dirs:[...document.querySelectorAll('.cell.candidate')].map(e=>e.dataset.dir),
    live:mark(3,2), gap:mark(3,3), trial:g.roadCollapse ?? null, y:scrollY,
    viewport:[innerWidth,innerHeight], touch:navigator.maxTouchPoints, mode:location.search };
})()`;
const action = (s, label) => s.actions.find(a => a.text.startsWith(label));
const has = (s, label) => !!action(s, label);

async function run(view, choice) {
  const name = `${view.name}-${choice}`;
  const profile = await mkdtemp(join(tmpdir(), 'm12-response-'));
  const browser = spawn(findChrome(), ['--headless=new','--disable-background-networking','--disable-component-update',
    '--no-first-run','--proxy-server=http://127.0.0.1:1','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'], {stdio:'ignore'});
  const browserExited = new Promise(resolve => browser.once('close', resolve));
  let ws, failure, lastStep = 'launch Chrome';
  browser.on('error', e => { failure = e; });
  const pending = new Map(), external = new Set(), taps = [], frames = {};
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
  async function tap(selector, label) {
    const p=await ev(`(()=>{const e=${selector};if(!e)return null;const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:e.contains(document.elementFromPoint(x,y)),text:e.innerText,disabled:e.disabled};})()`);
    assert.ok(p?.hit && !p.disabled, `${label} not reachable without scrolling: ${JSON.stringify(p)}`);
    const {x,y}=p;
    if (view.touch) {
      await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else {
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',clickCount:1});
    }
    taps.push({label,text:p.text,xy:[x,y].map(n=>+n.toFixed(1))});
    lastStep=label;
  }
  async function frame(label, predicate, screenshot=false) {
    let s;
    for (let n=0;n<160;n++) {
      s=await ev(snap);
      if (s&&predicate(s)) {
        frames[label]=s;
        if (shots && screenshot) {
          const {data}=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
          await writeFile(join(shots,`${name}-${label}.png`),Buffer.from(data,'base64'));
        }
        lastStep=label;
        return s;
      }
      await sleep(25);
    }
    throw Error(`${label} timed out (${JSON.stringify(s)})`);
  }
  const fullyVisible = box => !!(box && box.hit && box.top >= 0 && box.bottom <= view.height);
  try {
    let port;
    for (let n=0;n<120&&!port;n++) {
      if(failure||browser.exitCode!==null) throw failure || Error(`Chrome exited ${browser.exitCode}`);
      port=await readFile(join(profile,'DevToolsActivePort'),'utf8').then(s=>Number(s.split('\n')[0]),()=>null);
      if(!port) await sleep(50);
    }
    assert.ok(port,'Chrome endpoint not found');
    const tabs=await (await fetch(`http://127.0.0.1:${port}/json/list`,{signal:AbortSignal.timeout(5000)})).json();
    ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
    await once(ws,'open',{signal:AbortSignal.timeout(5000)});
    ws.onmessage=({data})=>{
      const m=JSON.parse(data);
      if(m.method==='Network.requestWillBeSent'&&!/^(file|data|blob):/.test(m.params.request.url)) external.add(m.params.request.url);
      const cb=pending.get(m.id);
      if(cb){pending.delete(m.id);cb(m);}
    };
    await send('Network.enable');
    await send('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
    await send('Emulation.setDeviceMetricsOverride',{width:view.width,height:view.height,deviceScaleFactor:1,mobile:view.touch});
    await send('Emulation.setTouchEmulationEnabled',{enabled:view.touch,maxTouchPoints:1});
    const ordinary=new URL(url);
    // Use a non-default seed and a real purchase so a fresh ordinary game cannot pass as restoration.
    ordinary.searchParams.set('seed','144');
    await send('Page.navigate',{url:ordinary.href});
    const entry=await frame('ordinary-entry',s=>has(s,'试玩塌路'));
    assert.deepEqual(entry.viewport,[view.width,view.height]);
    assert.equal(entry.touch,+view.touch);
    assert.equal(entry.trial,null);
    await tap(btn('掷骰'),'ordinary-roll');
    await frame('ordinary-buy-screen',s=>has(s,'买 ('));
    await tap(btn('买 ('),'ordinary-buy');
    const saved=await frame('ordinary-checkpoint',s=>s.active===0&&s.phase==='idle'&&s.own.some(c=>c[2]==='you'));
    const original=await ev(saves);
    assert.notEqual(original,'[]');
    await tap(btn('试玩塌路'),'enter-trial');
    const ready=await frame('start',s=>s.mode.includes('trial=road-collapse')&&has(s,'掷骰'));
    assert.deepEqual([ready.day,ready.live.label,ready.gap.kind],[1,'活','road']);
    assert.equal(await ev(saves),original);

    await tap(btn('掷骰'),'first-roll');
    const fork=await frame('forecast',s=>s.dirs.includes('北')&&s.dirs.includes('南'));
    assert.deepEqual([fork.players[0].xy,fork.momentum,fork.lastRoll],[[3,3],7,[5,5]]);
    assert.match(fork.note,/往北.*\(3,2\).*\(3,3\).*断.*往南.*留步/);
    assert.deepEqual([fork.live.box.hit,fork.gap.box.hit,fork.gap.label],[true,true,'将断']);
    await tap(qs('.cell.candidate[data-dir="北"]'),'go-north');
    const landed=await frame('landed',s=>s.phase==='decide'&&s.active===0);
    assert.deepEqual([landed.gap.label,landed.gap.kind,landed.players[0].xy],['断','void',[3,1]]);
    await tap(btn('不买'),'decline');
    const next=await frame('day2-ready',s=>s.day===2&&s.phase==='idle'&&s.active===0);
    assert.ok(next.log.some(x=>x.includes('对手')&&x.includes('(3,3)')&&x.includes('撞墙')),JSON.stringify(next.log));
    await tap(btn('掷骰'),'second-roll');
    const offer=await frame('offer',s=>s.day===2&&s.phase==='decide'&&s.active===0,choice==='dig');
    assert.deepEqual([offer.players[0].xy,offer.lastRoll,offer.gap.kind],[[3,2],[1,4],'void']);
    assert.match(offer.hint,/走了 1 步后被 \(3,3\) 挡住/);
    // Response and the option to leave the gap must be available on the same screen as the gap.
    for(const label of ['挖通 (3,3)','结束回合']) {
      const a=action(offer,label);
      assert.ok(a && !a.disabled && fullyVisible(a.box), `${label} not readable/reachable: ${JSON.stringify(a)}`);
    }
    assert.ok(fullyVisible(offer.gap.box) && fullyVisible(offer.live.box), `local board clipped: ${JSON.stringify([offer.live, offer.gap])}`);
    assert.ok(fullyVisible(offer.noteBox), `trade-off clipped: ${JSON.stringify(offer.noteBox)}`);
    assert.match(offer.note,/修不修 \(3,3\).*花 500.*公共路.*本轮不补步.*12,400.*11,900.*朝南.*直走最多 2 格.*原地被挡.*结束回合.*省下 500.*保留断点/s);
    assert.equal(await ev(saves),original);

    const dig=choice==='dig';
    await tap(btn(dig?'挖通 (3,3)':'结束回合'),dig?'dig-gap':'keep-gap');
    const response=await frame('response',s=>dig?s.gap.kind==='road':s.day===3&&s.phase==='idle'&&s.active===0,dig);
    assert.equal(response.gap.kind,dig?'road':'void');
    assert.equal(response.players[0].cash,offer.players[0].cash-(dig?500:0));
    if (dig) {
      assert.deepEqual([response.day,response.phase,response.gap.label],[2,'decide','通']);
      assert.deepEqual(response.players[0].xy,offer.players[0].xy);
      assert.deepEqual(response.own,offer.own);
      assert.ok(!has(response,'挖通 (3,3)'),'must not offer to charge twice');
      assert.ok(fullyVisible(response.gap.box) && fullyVisible(response.noteBox));
      assert.match(response.note,/已挖通 \(3,3\).*公共路.*都能走.*不能买/);
      await tap(btn('结束回合'),'end-after-dig');
    }
    const day3=await frame('day3-ready',s=>s.day===3&&s.phase==='idle'&&s.active===0);
    assert.deepEqual([day3.gap.kind,day3.gap.label,day3.players[0].facing],[dig?'road':'void',dig?'通':'断','南']);
    assert.match(day3.note,dig?/已挖通 \(3,3\).*都能走/:/断路.*\(3,3\).*不能走/);
    assert.equal(await ev(saves),original);
    await tap(btn('掷骰'),'third-roll');
    const followed=await frame('day3-move',s=>s.day===3&&s.phase!=='idle'&&s.active===0);
    assert.equal(followed.gap.kind,dig?'road':'void');
    assert.deepEqual([followed.players[0].xy,followed.lastRoll,followed.momentum],dig?[[3,4],[6,2],6]:[[3,2],[6,2],8]);
    assert.match(followed.hint,dig?/已自动走了 2 步/:/一步也没走出去：被 \(3,3\) 挡住/);
    const expectedRent=dig?0:282;
    const destination=dig?[4,4]:[4,2];
    assert.match(followed.hint,new RegExp(`→东 \\(${destination}\\)[^←→]*\\t${expectedRent}\\t`));
    await tap(qs('.cell.candidate[data-dir="东"]'),'go-east');
    const east=await frame('day3-east',s=>s.day===3&&s.phase==='decide'&&s.active===0&&has(s,'不买'));
    assert.deepEqual(east.players[0].xy,destination);
    assert.equal(east.players[0].cash,followed.players[0].cash);
    await tap(btn('不买'),'decline-after-east');
    const day4=await frame('day4-ready',s=>s.day===4&&s.phase==='idle'&&s.active===0);
    // Base income is awarded on roll, not when this idle frame appears.
    assert.equal(day4.players[0].cash,east.players[0].cash-expectedRent);
    assert.equal(day4.players[0].cash,dig?12100:12318);
    assert.equal(day4.players[1].deposit-east.players[1].deposit,expectedRent);
    if (!dig) assert.ok(day4.log.some(l=>/^你 停在 \(4,2\).*付.*282 租金/.test(l)),JSON.stringify(day4.log));
    assert.equal(await ev(saves),original);

    await send('Page.reload');
    await frame('trial-reset',s=>s.day===1&&s.phase==='idle'&&s.live.label==='活'&&s.gap.kind==='road');
    assert.equal(await ev(saves),original);
    await tap(btn('退出试玩'),'exit-trial');
    const back=await frame('returned',s=>!s.trial&&has(s,'掷骰'));
    assert.equal(new URLSearchParams(back.mode).get('seed'),ordinary.searchParams.get('seed'));
    assert.deepEqual([back.day,back.own,back.players],[saved.day,saved.own,saved.players]);
    assert.equal(await ev(saves),original);
    assert.deepEqual([...external],[]);
    return {taps,frames,ordinarySaveSha256:hash(original),externalRequests:[...external]};
  } catch (error) {
    throw new Error(`${name}: last step ${lastStep}: ${error.message}`,{cause:error});
  } finally {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ id: ++id, method: 'Browser.close' }));
      await Promise.race([browserExited, sleep(700)]);
    }
    ws?.close();
    if (browser.exitCode === null && browser.signalCode === null) browser.kill();
    await browserExited;
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
}

const report={artifact:{bytes:artifact.length,sha256:hash(artifact)}};
for(const view of [{name:'desktop',width:1280,height:900,touch:false},{name:'mobile',width:390,height:844,touch:true}]) {
  const dig=await run(view,'dig');
  const keep=await run(view,'keep');
  assert.deepEqual(dig.frames.offer.players,keep.frames.offer.players,'branches must start with the same position and cash');
  const yes=dig.frames['day3-move'], no=keep.frames['day3-move'];
  assert.deepEqual(yes.lastRoll,no.lastRoll,'movement comparison must use the same dice');
  assert.notDeepEqual([yes.players[0].xy,yes.dirs],[no.players[0].xy,no.dirs],'repair must affect movement, not just the label');
  report[view.name]={dig,keep};
}
assert.deepEqual(await readFile(url),artifact,'artifact changed during replay');
console.log(JSON.stringify({pass:true,...report},null,2));
