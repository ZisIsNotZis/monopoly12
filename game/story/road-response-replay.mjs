// Replay both responses from the normal offline entry, in Chrome with mouse and touch.
// node game/story/road-response-replay.mjs [path/to/offline.html] [existing-shot-dir]
// ROAD_STORY=market extends the replay to a first purchase, rent, and a reinvestment decision.
// ROAD_STORY=land runs the three pre-roll responses from the same naturally collapsed gap.
// ROAD_STORY=repair-ledger follows the two observed timing windows through the real repair buttons.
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
const marketStory = process.env.ROAD_STORY === 'market';
const landStory = process.env.ROAD_STORY === 'land';
const ledgerStory = process.env.ROAD_STORY === 'repair-ledger';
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
  const players=g.players.map(p=>({xy:[g.cells[p.seat].col,g.cells[p.seat].row],facing:p.facing,cash:p.cash,deposit:p.deposit,bankrupt:p.bankrupt}));
  return { day:g.day, active:g.active, phase:g.phase, momentum:g.momentum, lastRoll:g.lastRoll, players,
    own:g.cells.filter(c=>c.owner).map(c=>[c.col,c.row,c.owner]),
    mortgaged:g.cells.filter(c=>c.mortgaged).map(c=>[c.col,c.row]),
    logs:g.log.slice(-35),
    hint:text('#hint'), note:text('.road-trial-note'), noteBox:box(el('.road-trial-note')), log:[...document.querySelectorAll('#log li')].map(e=>e.innerText),
    actions:[...document.querySelectorAll('#actions button')].map(e=>({text:e.innerText,disabled:e.disabled,box:box(e)})),
    dirs:[...document.querySelectorAll('.cell.candidate')].map(e=>e.dataset.dir),
    live:mark(3,2), gap:mark(3,3), farSide:mark(3,4), trial:g.roadCollapse ?? null, y:scrollY,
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
  let id = 0, dialogAnswer = null;
  const dialogs = [];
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
  // Use real touch swipes or wheel events. Never scroll or click through the DOM.
  const scrolls = [];
  async function reveal(selector, label) {
    for (let n=0;n<6;n++) {
      const p = await ev(`(()=>{const e=${selector};if(!e)return null;const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,top:r.top,bottom:r.bottom,hit:e.contains(document.elementFromPoint(x,y)),scrollY};})()`);
      assert.ok(p,`${label} not present`);
      if (fullyVisible(p)) return;
      const towardBottom = p.y > view.height/2;
      const x = Math.round(view.width-10);
      const covered = p.top>=0 && p.bottom<=view.height;
      // Start above the sticky controls, using a short swipe if they cover the last local cell.
      const distance = Math.min(230, Math.round(view.height*(covered?.09:.32)));
      const start = Math.round(view.height*(towardBottom?.66:.24));
      const end = start+(towardBottom?-distance:distance);
      if (view.touch) {
        await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:start}]});
        for (let i=1;i<=9;i++) {
          await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:Math.round(start+(end-start)*i/9)}]});
          await sleep(18);
        }
        await sleep(100);
        await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      } else {
        await send('Input.dispatchMouseEvent',{type:'mouseWheel',x,y:Math.round(view.height/2),deltaX:0,deltaY:towardBottom?distance:-distance});
      }
      await sleep(180);
      scrolls.push({label,input:view.touch?'touch swipe':'wheel',from:p.scrollY,to:await ev('scrollY')});
    }
    throw Error(`${label} not fully visible after input scroll`);
  }
  async function tap(selector, label) {
    if (landStory || ledgerStory) await reveal(selector,label);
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
  async function press(key, code) {
    const base = {key,code:key,windowsVirtualKeyCode:code,nativeVirtualKeyCode:code};
    await send('Input.dispatchKeyEvent', key==='Enter'
      ? {...base,type:'keyDown',text:'\r',unmodifiedText:'\r'} : {...base,type:'rawKeyDown'});
    await send('Input.dispatchKeyEvent', {...base,type:'keyUp'});
  }
  async function keyboardActivate(selector) {
    for (let tabs=0; tabs<=20; tabs++) {
      if (await ev(`document.activeElement === (${selector})`)) {
        await press('Enter',13);
        return tabs;
      }
      await press('Tab',9);
    }
    throw Error(`not in the Tab sequence: ${selector}`);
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
  async function waitLaunch(label, expected) {
    for (let n=0; n<160; n++) {
      const s=await ev(`(()=>{const e=document.querySelector('#launch');if(!e||e.hidden||!e.getBoundingClientRect().height)return null;return {ordinary:e.querySelector('#launch-normal')?.innerText,save:e.querySelector('#launch-save')?.innerText,trial:e.querySelector('#launch-trial')?.innerText,mode:location.search};})()`);
      if (s?.ordinary===expected && s.trial==='进入经营试玩') {
        frames[label]=s;
        lastStep=label;
        return s;
      }
      await sleep(25);
    }
    throw Error(`${label} timed out`);
  }
  async function market() {
    const at = (day,phase) => s => s.day===day && s.active===0 && s.phase===phase;
    const owned = (s,x,y,who) => s.own.some(([c,r,p])=>c===x&&r===y&&p===who);
    const roll = async day => {
      await tap(btn('掷骰'),`day${day}-roll`);
      return frame(`day${day}-decision`,at(day,'decide'),[4,8,10].includes(day));
    };
    const pass = async (day,s) => {
      await tap(btn(has(s,'不买')?'不买':'结束回合'),`day${day}-pass`);
      return frame(`day${day+1}-ready`,at(day+1,'idle'));
    };
    const offer = await roll(4);
    assert.deepEqual(offer.players[0].xy,[2,4]);
    assert.match(offer.hint,/现金 4,140 \+ 收租存款 564/);
    if (choice==='race') {
      const rivalWins = await pass(4,offer);
      assert.ok(owned(rivalWins,2,5,'bot'));
      assert.equal(rivalWins.players[0].deposit,564);
      return;
    }
    await tap(btn('买 (2,5)'),'win-the-parcel');
    const acquired = await frame('day5-ready',at(5,'idle'),true);
    assert.ok(owned(acquired,2,5,'you'));
    assert.ok(!acquired.players[1].bankrupt && !owned(acquired,1,4,'bot'));
    assert.equal(acquired.players[0].deposit,846);
    assert.ok(acquired.logs.includes('对手留出这次的 282 租金，先不买地'));
    assert.match(acquired.hint,/\(2,5\) 刚收到 282 租金，已进存款/);
    for(let day=5;day<10;day++) {
      const s=await roll(day);
      if(day===8) {
        assert.match(s.hint,/可用 1,306.*收租存款 1,226.*应付共 564.*还差 2,694.*押 2 块/);
        if(choice==='buy-early') {
          await tap(btn('抵押 (4,3)'),'finance-first-early');
          const half = await frame('day8-half-financed',s=>at(8,'decide')(s) && s.mortgaged.length===1);
          assert.match(half.hint,/还差 694.*押 1 块/);
          await tap(btn('抵押 (2,1)'),'finance-second-early');
          await frame('day8-funded',s=>at(8,'decide')(s)&&has(s,'买 (1,4)'));
          await tap(btn('买 (1,4)'),'buy-early');
          const after = await frame('day9-ready',at(9,'idle'));
          assert.ok(owned(after,1,4,'you') && owned(after,4,1,'bot'));
          assert.equal(after.players[0].deposit,1226); // (4,3) is pledged, so it collected nothing.
          const day9 = await roll(9);
          await pass(9,day9);
          const day10 = await roll(10);
          assert.deepEqual(day10.players[0].xy,[2,4]);
          await tap(btn('结束回合'),'finish-early-investment');
          const end = await frame('early-investment-end',s=>s.phase==='over');
          assert.ok(end.players[1].bankrupt);
          assert.equal(end.players[0].deposit,1620); // 282 + 112 actually collected; not 564.
          return;
        }
      }
      // Actual player consent for one settlement and the following roll, not an autonomous chain.
      if(day===6 || day===8) {
        await tap(btn('结束并掷骰'),`day${day}-settle-and-roll`);
        const next=await frame(`day${day+1}-decision`,at(day+1,'decide'));
        if(day===6) assert.match(next.hint,/第 6 天停在 \(4,2\)：实付租 282/);
        await pass(++day,next);
      } else await pass(day,s);
    }
    const again=await roll(10);
    assert.deepEqual(again.players[0].xy,[2,4]);
    assert.match(again.hint,/可用 2,030.*现金 240 \+ 收租存款 1,790.*应付共 564.*还差 1,970.*押 1 块/);
    if(choice==='keep-capital') {
      const after=await pass(10,again);
      assert.ok(!owned(after,1,4,'you'));
      assert.equal(after.players[0].deposit,2072);
      return;
    }
    await tap(btn('抵押 (2,1)'),'finance-one-parcel');
    const funded=await frame('funded',s=>at(10,'decide')(s)&&has(s,'买 (1,4)'),true);
    assert.match(funded.hint,/可用 4,030.*收租存款 1,760.*买完剩 30/);
    assert.deepEqual(funded.mortgaged,[[2,1]]);
    await tap(btn('赎回 (2,1)'),'undo-financing');
    const unwound=await frame('unwound',s=>at(10,'decide')(s)&&!s.mortgaged.length&&!has(s,'买 (1,4)'));
    assert.deepEqual(unwound.players,again.players);
    await tap(btn('抵押 (2,1)'),'finance-again');
    await frame('ready-to-buy',s=>at(10,'decide')(s)&&has(s,'买 (1,4)'));
    await tap(qs('.cell[data-col="1"][data-row="4"][data-buy]'),'buy-via-board');
    const paid=await frame('day11-ready',at(11,'idle'),true);
    assert.ok(owned(paid,1,4,'you') && owned(paid,2,5,'you'));
    assert.ok(paid.logs.includes('你 买下 (1,4)，付 4000，剩现金 0（用存款 1760，剩存款 30）'));
    assert.equal(paid.players[0].deposit,594);
    assert.match(paid.hint,/刚收到 564 租金/);
    assert.ok(paid.logs.some(x=>/四邻 \(1,4\) 是 你 的地，付 .* = 282 租金/.test(x)));
    assert.ok(paid.logs.some(x=>/四邻 \(2,5\) 是 你 的地，付 .* = 282 租金/.test(x)));
    assert.ok(!paid.players[1].bankrupt);
  }
  async function checkLand() {
    const at = (day, phase) => s => s.day === day && s.active === 0 && s.phase === phase;
    await tap(btn('掷骰'), 'day1-roll');
    const fork = await frame('day1-fork', s => s.dirs.includes('南'));
    assert.deepEqual(fork.lastRoll, [5,5]);
    await tap(qs('.cell.candidate[data-dir="南"]'), 'day1-south');
    const stop = await frame('day1-south-stop', at(1,'decide'));
    assert.equal(stop.gap.kind, 'road', 'the human south route must leave the collapse for the rival');
    assert.equal(stop.trial.last, null);
    await tap(btn('不买'), 'day1-no-purchase');
    /* #4395：`留断` 现在是底栏上一个带动作名的键（「留断 · 不花钱，掷骰」），
     * 不再叫「留断并掷骰」。用前缀匹配，所以这里跟的是动作名而不是整串文案。 */
    const offer = await frame('land-offer', s => at(2,'idle')(s) && has(s,'留断'), true);
    assert.deepEqual([offer.gap.kind, offer.gap.label, offer.trial.last?.player], ['void','断','bot']);
    for (const [label, pattern] of [['开发 (3,3)', /4,500/], ['挖通 (3,3)', /500/], ['留断', /留断/]]) {
      const button = action(offer,label);
      assert.ok(button && !button.disabled, `${label} must be offered before rolling`);
      assert.match(button.text,pattern);
      await reveal(btn(label), label);
    }
    assert.match(offer.note,/挖通 500：双方可走、不能买。朝北 \d+ 格到 \(3,1\)，停那付租 282/);
    /* #4395：4,500 那句现在自己写出资产口径与往后次数（不再只有「收租 282 / 维持费 40」）。
     * 用引擎现算的数去对，不把字数钉死 —— 字数由报价决定，时间一长就会漂。 */
    assert.match(offer.note,/开发 4,500：归你，不能走。资产记 4,000，500 施工费/);
    assert.match(offer.note,/四邻 282，往后≈\d+ 次/);
    assert.match(offer.note,/留断 = 两项都不做，付 0/);
    for (const [x,y] of [[3,2],[3,3],[3,4]]) {
      await reveal(qs(`.cell[data-col="${x}"][data-row="${y}"]`), `local cell (${x},${y})`);
    }
    const atChoice = await frame('choice-ready', at(2,'idle'), true);
    frames.choiceVisibility = {
      controls: ['开发 (3,3)','挖通 (3,3)','留断'].map(label => [label, fullyVisible(action(atChoice,label).box)]),
      localGrid: [atChoice.live,atChoice.gap,atChoice.farSide].map(cell=>fullyVisible(cell.box)),
      tradeoff: fullyVisible(atChoice.noteBox), scrollY:atChoice.y,
    };
    assert.ok(frames.choiceVisibility.controls.every(([,visible])=>visible));
    assert.ok(frames.choiceVisibility.localGrid.every(Boolean));
    assert.ok(frames.choiceVisibility.tradeoff,'the board and decision trade-off should be visible together');

    const developed = choice === 'develop', repaired = choice === 'repair';
    const fee = developed ? 4500 : repaired ? 500 : 0;
    const kind = developed ? 'ground' : repaired ? 'road' : 'void';
    if (fee) await tap(btn(developed ? '开发 (3,3)' : '挖通 (3,3)'), `choose-${choice}`);
    const effect = await frame('land-effect', s=>at(2,'idle')(s) && s.gap.kind===kind, true);
    const expectedDebit = structuredClone(offer.players);
    expectedDebit[0].cash -= fee;
    assert.deepEqual(effect.players,expectedDebit,'construction must change only player cash, before the dice');
    assert.deepEqual(effect.own,developed ? [...offer.own,[3,3,'you']] : offer.own);
    assert.equal(has(effect,'开发 (3,3)'),!fee);
    assert.equal(has(effect,'挖通 (3,3)'),!fee);
    assert.deepEqual(effect.lastRoll,offer.lastRoll,'construction is not a roll');

    /* 支付了挖通费时底栏恢复成「掷骰」；没付时主键就是「留断 · 不花钱，掷骰」。 */
    await tap(btn(fee ? '掷骰' : '留断'), 'day2-roll');
    const west = await frame('day2-route', s=>at(2,'decide')(s) || (s.day===2 && s.active===0 && s.dirs.includes('西')), true);
    if (repaired && west.phase==='moving') assert.doesNotMatch(west.note,/已经走完/);
    const dir = ledgerStory ? '北' : '西';
    if (west.phase!=='decide') await tap(qs(`.cell.candidate[data-dir="${dir}"]`), `day2-${dir}`);
    const landed = await frame('day2-stop', at(2,'decide'), true);
    assert.deepEqual(landed.lastRoll,[1,4]);
    if (!repaired) assert.deepEqual(landed.players[0].xy,[2,4]);
    await tap(btn(has(landed,'不买') ? '不买' : '结束回合'), 'day2-no-purchase');
    const settled = await frame('land-settlement', at(3,'idle'), true);
    assert.equal(settled.gap.kind,kind);
    assert.deepEqual(settled.own.filter(([x,y])=>x===3&&y===3),developed ? [[3,3,'you']] : []);
    assert.equal(settled.players[0].deposit-offer.players[0].deposit,developed ? 282 : 0);
    if (developed) {
      assert.deepEqual(settled.players[1].xy,[3,2]);
      assert.match(settled.hint,/对手停在 \(3,2\).*\(3,3\) 刚收到 282 租金，已进存款/s);
      assert.ok(settled.logs.some(l=>/对手 停在 \(3,2\).*\(3,3\).*付.*282 租金/.test(l)), JSON.stringify(settled.logs));
    }
    if (ledgerStory) {
      assert.ok(repaired && west.dirs.includes('北'));
      assert.deepEqual(landed.players[0].xy,[3,1]);
      assert.equal(landed.trial.roadUsedDay,2);
      assert.equal(landed.players[0].cash,effect.players[0].cash + 200,'roll income, rent not paid yet');
      assert.equal(settled.players[0].cash,landed.players[0].cash - 282);
      assert.equal(settled.players[1].deposit,offer.players[1].deposit + 282);
      assert.match(settled.hint,/第 2 天实账 挖通 \(3,3\) 实付 500。走过新路 \(3,3\)，停在 \(3,1\)。.*你本停实付租 282。.*轮末：现金 11,618，存款 0/s);
      assert.doesNotMatch(settled.note,/这一回合就可能走上去/);
      frames.ledger = {day:2, timing:'before-roll', quote:offer.note, before:offer.players[0].cash,
        afterRepair:effect.players[0].cash, afterRoll:landed.players[0].cash, afterSettlement:settled.players[0].cash,
        payerStop:landed.players[0].xy, rent:282, crossedDay:2};
    }
    frames.land = {choice, fee, kind, cashBefore:offer.players[0].cash, cashAfter:effect.players[0].cash,
      dice:landed.lastRoll, directions:west.dirs,
      playerStop:landed.players[0].xy, rivalStop:settled.players[1].xy, rent:settled.players[0].deposit-offer.players[0].deposit};
  }
  async function checkRentBuffer() {
    const deciding = day => s => s.day===day && s.phase==='decide' && s.active===0;
    const nextDay = day => frame(`day${day}-ready`,s=>s.day===day&&s.phase==='idle'&&s.active===0);
    for (const [day,dir,parcel] of [[1,'南','(3,5)'],[2,'西','(2,5)'],[3,null,'(1,2)']]) {
      const rollLabel = day === 2 ? '留断' : '掷骰';
      await tap(btn(rollLabel),`day${day}-roll`);
      if (dir) {
        await frame(`day${day}-fork`,s=>s.dirs.includes(dir));
        await tap(qs(`.cell.candidate[data-dir="${dir}"]`),`day${day}-${dir}`);
      }
      await frame(`day${day}-offer`,s=>deciding(day)(s)&&has(s,`买 ${parcel}`));
      await tap(btn(`买 ${parcel}`),`day${day}-buy`);
      await nextDay(day+1);
    }
    await tap(btn('掷骰'),'day4-roll');
    const quote = await frame('rent-buffer-quote',deciding(4),true);
    assert.match(quote.hint,/押 2 块可凑到地价.*共押 3 块才够地价和租金/);
    for (const parcel of ['(3,5)','(2,5)']) {
      await tap(btn(`抵押 ${parcel}`),`pledge-${parcel}`);
      await frame(`pledged-${parcel}`,s=>deciding(4)(s)&&has(s,`赎回 ${parcel}`));
    }
    const exposed = await frame('still-short-on-rent',s=>deciding(4)(s)&&has(s,'买 (4,3)'),true);
    assert.match(exposed.hint,/买完差 4 付这一停的租/);
    await tap(btn('抵押 (1,2)'),'cover-rent-with-last-parcel');
    const covered = await frame('rent-buffer-funded',s=>deciding(4)(s)&&s.mortgaged.length===3,true);
    assert.doesNotMatch(covered.hint,/会破产/);
    await tap(btn('买 (4,3)'),'purchase-and-pay-rent');
    const after = await nextDay(5);
    assert.ok(after.own.some(([x,y,p])=>x===4&&y===3&&p==='you'));
    assert.ok(!after.players[0].bankrupt);
    assert.ok(after.logs.some(l=>/^你 停在 \(4,2\) 这一停共付 564 租金/.test(l)));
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
      if (m.method === 'Page.javascriptDialogOpening') {
        dialogs.push({ ...m.params, accepted: dialogAnswer });
        send('Page.handleJavaScriptDialog', { accept: dialogAnswer === true }).catch(e => {failure = e;});
        dialogAnswer = null;
      }
      const cb=pending.get(m.id);
      if(cb){pending.delete(m.id);cb(m);}
    };
    await send('Page.enable');
    await send('Network.enable');
    await send('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
    await send('Emulation.setDeviceMetricsOverride',{width:view.width,height:view.height,deviceScaleFactor:1,mobile:view.touch});
    await send('Emulation.setTouchEmulationEnabled',{enabled:view.touch,maxTouchPoints:1});
    const ordinary=new URL(url);
    // Use a non-default seed and a real purchase so a fresh ordinary game cannot pass as restoration.
    ordinary.searchParams.set('seed','144');
    await send('Page.navigate',{url:ordinary.href});
    await waitLaunch('first-choice','开始普通局');
    await tap(qs('#launch-normal'),'start-ordinary');
    const entry=await frame('ordinary-entry',s=>has(s,'掷骰')&&has(s,'返回玩法选择'));
    assert.deepEqual(entry.viewport,[view.width,view.height]);
    assert.equal(entry.touch,+view.touch);
    assert.equal(entry.trial,null);
    await tap(btn('掷骰'),'ordinary-roll');
    await frame('ordinary-buy-screen',s=>has(s,'买 ('));
    await tap(btn('买 ('),'ordinary-buy');
    const saved=await frame('ordinary-checkpoint',s=>s.active===0&&s.phase==='idle'&&s.own.some(c=>c[2]==='you'));
    const original=await ev(saves);
    assert.notEqual(original,'[]');
    await tap(btn('返回玩法选择'),'ordinary-to-choice');
    const middle=await waitLaunch('choice-with-save','继续普通局');
    assert.match(middle.save,new RegExp(`第 ${saved.day} 天`));
    assert.equal(await ev(saves),original);
    await tap(qs('#launch-trial'),'enter-trial');
    const ready=await frame('start',s=>s.mode.includes('trial=road-collapse')&&has(s,'掷骰'));
    assert.deepEqual([ready.day,ready.live.label,ready.gap.kind],[1,'活','road']);
    assert.equal(await ev(saves),original);

    if (landStory || (ledgerStory && choice==='repair')) await checkLand();
    else if (choice==='rent-buffer') await checkRentBuffer();
    else {
    await tap(btn('掷骰'),'first-roll');
    const fork=await frame('forecast',s=>s.dirs.includes('北')&&s.dirs.includes('南'),true);
    const readOffer = dir => ev(`(() => { const e = document.querySelector('.direction-costs tr[data-dir="' + ${JSON.stringify(dir)} + '"] td:last-child'); return e ? { text:e.innerText, bottom:e.getBoundingClientRect().bottom } : null })()`);
    const north = await readOffer('北'), south = await readOffer('南');
    assert.match(north?.text ?? '', /3 块中可买 1 块，每块 4000/);
    assert.match(south?.text ?? '', /可买 1 块，每块 4000/);
    assert.match(fork.hint,/北 比 南 多 2 块地可选/);
    assert.match(fork.hint,/也可不买/);
    assert.ok(north.bottom < fork.live.box.top && south.bottom < fork.live.box.top, 'offers must be readable above reachable arrows');
    assert.deepEqual([fork.players[0].xy,fork.momentum,fork.lastRoll],[[3,3],7,[5,5]]);
    assert.match(fork.note,/往北.*\(3,2\).*\(3,3\).*断.*往南.*留步/);
    assert.deepEqual([fork.live.box.hit,fork.gap.box.hit,fork.gap.label],[true,true,'将断']);
    await tap(qs('.cell.candidate[data-dir="北"]'),'go-north');
    const swapped=await frame('swap',s=>has(s,'继续移动'),true);
    assert.deepEqual([swapped.phase,swapped.players[0].xy,swapped.momentum,swapped.lastRoll], ['moving',[3,2],6,[5,5]]);
    assert.deepEqual([swapped.live.label,swapped.gap.label,swapped.gap.kind], ['你到','断','void']);
    assert.ok(fullyVisible(swapped.live.box) && fullyVisible(swapped.gap.box) && fullyVisible(action(swapped,'继续移动').box));
    assert.match(swapped.hint,/换位完成.*从 \(3,3\) 到了 \(3,2\).*「活」路块退到 \(3,3\).*断口.*剩 6 步/);
    assert.equal(swapped.actions.length,1);
    assert.deepEqual(swapped.players.map(p=>p.cash),fork.players.map(p=>p.cash));
    await tap(btn('继续移动'),'resume-after-swap');
    const landed=await frame('landed',s=>s.phase==='decide'&&s.active===0,true);
    assert.equal(landed.actions.filter(a=>a.text.startsWith('买 (')).length,3);
    assert.match(landed.hint,/这次只能买一块/);
    assert.deepEqual([landed.gap.label,landed.gap.kind,landed.players[0].xy],['断','void',[3,1]]);
    await tap(btn(marketStory?'买 (2,1)':'不买'),'first-purchase-or-pass');
    const next=await frame('day2-ready',s=>s.day===2&&s.phase==='idle'&&s.active===0);
    assert.ok(next.log.some(x=>x.includes('对手')&&x.includes('(3,3)')&&x.includes('撞墙')),JSON.stringify(next.log));
    await tap(btn('掷骰'),'second-roll');
    const offer=await frame('offer',s=>s.day===2&&s.phase==='decide'&&s.active===0,choice==='dig');
    assert.deepEqual([offer.players[0].xy,offer.lastRoll,offer.gap.kind],[[3,2],[1,4],'void']);
    assert.match(offer.hint,/走了 1 步后被 \(3,3\) 挡住/);
    // Response and the option to leave the gap must be available on the same screen as the gap.
    /* #4395：走完这一回合后断口仍在，底栏那两个键现在是「挖通 …」与「留断 · 不花钱，结束回合」。
     * 逐个用前缀找（不再写死整串文案，屏上文案改了这条只跟着动作走）。 */
    for(const label of ['挖通 (3,3)','留断']) {
      const a=action(offer,label);
      assert.ok(a && !a.disabled && fullyVisible(a.box), `${label} not readable/reachable: ${JSON.stringify(a)}`);
    }
    assert.ok(fullyVisible(offer.gap.box) && fullyVisible(offer.live.box), `local board clipped: ${JSON.stringify([offer.live, offer.gap])}`);
    assert.equal(offer.farSide.label,'可通');
    assert.ok(fullyVisible(offer.farSide.box), `connection clipped: ${JSON.stringify(offer.farSide)}`);
    assert.ok(fullyVisible(offer.noteBox), `trade-off clipped: ${JSON.stringify(offer.noteBox)}`);
    assert.match(offer.note,/怎么用断口.*挖通 500.*朝南 \d+ 格到 \(3,4\).*开发 4,500.*资产记 4,000.*往后≈\d+ 次.*留断 = 两项都不做，付 0.*本轮不补步/s);
    assert.equal(await ev(saves),original);

    const dig=marketStory||choice==='dig';
    await tap(btn(dig?'挖通 (3,3)':'留断'),dig?'dig-gap':'keep-gap');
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
    if (ledgerStory) {
      assert.equal(response.trial.roadUsedDay,undefined,'after the roll, repair must not move the player');
      assert.equal(day3.players[0].cash,response.players[0].cash);
      assert.match(day3.hint,/第 2 天实账 挖通 \(3,3\) 实付 500。你本停实付租 0。.*轮末：现金 11,900，存款 0/s);
      assert.doesNotMatch(day3.hint,/走过新路|这一回合就可能走上去/);
      frames.ledger = {day:2,timing:'after-move',quote:offer.note,before:offer.players[0].cash,
        afterRepair:response.players[0].cash,afterSettlement:day3.players[0].cash,
        payerStop:response.players[0].xy,rent:0,crossedDay:null};
    }
    await tap(btn('掷骰'),'third-roll');
    const followed=await frame('day3-move',s=>s.day===3&&s.phase!=='idle'&&s.active===0,!marketStory);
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
    await tap(btn(marketStory?'买 (4,3)':'不买'),'east-purchase-or-pass');
    const day4=await frame('day4-ready',s=>s.day===4&&s.phase==='idle'&&s.active===0);
    // Base income is awarded on roll, not when this idle frame appears.
    assert.equal(day4.players[0].cash,east.players[0].cash-expectedRent-(marketStory?4000:0));
    assert.equal(day4.players[0].cash,marketStory?4020:dig?12100:12318);
    assert.equal(day4.players[1].deposit-east.players[1].deposit,expectedRent);
    assert.match(day4.hint,new RegExp(`你本停实付租 ${expectedRent}。`));
    if (!dig) assert.ok(day4.log.some(l=>/^你 停在 \(4,2\).*付.*282 租金/.test(l)),JSON.stringify(day4.log));
    assert.equal(await ev(saves),original);

    if (ledgerStory) {
      assert.equal(followed.trial.roadUsedDay,3);
      assert.match(day4.hint,/第 3 天实账 走过新路 \(3,3\)，停在 \(4,4\)。.*你本停实付租 0。.*现金 12,100/s);
      assert.doesNotMatch(day4.hint,/第 3 天实账 挖通.*实付 500/);
      frames.ledger.nextDay = {day:3,cash:day4.players[0].cash,stop:east.players[0].xy,rent:expectedRent,crossedDay:3};
    }
    if (marketStory) await market();
    }
    if ((await ev(snap)).phase === 'idle' && (await ev(snap)).day > 1) {
      const before = await ev(snap);
      dialogAnswer = false;
      await tap(btn('重开一局'),'cancel-trial-restart');
      assert.match(dialogs.at(-1)?.message ?? '', /第 1 天重开/);
      dialogAnswer = false;
      await tap(btn('退出试玩'),'cancel-trial-exit');
      assert.match(dialogs.at(-1)?.message ?? '', /这次试玩进度不会保留。普通局存档不受影响/);
      const after = await frame('cancel-keeps-trial',s=>s.day===before.day&&s.phase==='idle'&&s.trial);
      assert.deepEqual([after.players,after.own,after.trial],[before.players,before.own,before.trial]);
      assert.equal(await ev(saves),original);
    }
    if (ledgerStory) {
      dialogAnswer = true;
      await tap(btn('重开一局'),'accept-trial-restart');
      assert.match(dialogs.at(-1)?.message ?? '', /第 1 天重开/);
      assert.equal(dialogs.at(-1)?.accepted,true);
    } else await send('Page.reload');
    const reset = await frame('trial-reset',s=>s.day===1&&s.phase==='idle'&&s.live.label==='活'&&s.gap.kind==='road');
    if (ledgerStory) {
      assert.equal(reset.players[0].cash,12000);
      assert.doesNotMatch(reset.hint,/实账|已挖通/);
      frames.ledger.restart = {day:reset.day,cash:reset.players[0].cash,gap:reset.gap.kind};
    }
    assert.equal(await ev(saves),original);
    if (!marketStory && !landStory && view.name==='mobile' && choice==='dig') {
      const rollTabs = await keyboardActivate(btn('掷骰'));
      await frame('keyboard-fork',s=>s.dirs.includes('北'));
      const northTabs = await keyboardActivate(qs('.cell.candidate[data-dir="北"]'));
      const result = await frame('keyboard-swap',s=>has(s,'继续移动'),true);
      assert.ok(fullyVisible(result.live.box) && fullyVisible(result.gap.box) && fullyVisible(action(result,'继续移动').box));
      assert.ok(await ev(`document.activeElement === document.querySelector('#hint') && document.activeElement.matches(':focus-visible')`));
      const continueTabs = await keyboardActivate(btn('继续移动'));
      await frame('keyboard-landed',s=>s.phase==='decide' && has(s,'不买'));
      frames.keyboard = {rollTabs,northTabs,continueTabs,bothCellsVisible:true,focusedStatus:true};
      await send('Page.reload');
      await frame('after-keyboard-reset',s=>s.day===1&&s.phase==='idle'&&s.live.label==='活');
      assert.equal(await ev(saves),original);
    }
    dialogAnswer = true;
    await tap(btn('退出试玩'),'exit-trial');
    assert.equal(dialogs.at(-1)?.accepted,true);
    assert.match(dialogs.at(-1)?.message ?? '', /普通局存档不受影响/);
    const gate=await waitLaunch('returned-to-choice','继续普通局');
    assert.match(gate.save,new RegExp(`第 ${saved.day} 天`));
    assert.equal(await ev(saves),original);
    await tap(qs('#launch-normal'),'continue-ordinary');
    const back=await frame('returned',s=>!s.trial&&has(s,'掷骰'));
    assert.equal(new URLSearchParams(back.mode).get('seed'),ordinary.searchParams.get('seed'));
    assert.deepEqual([back.day,back.own,back.players],[saved.day,saved.own,saved.players]);
    assert.equal(await ev(saves),original);
    assert.deepEqual([...external],[]);
    return {taps,frames,dialogs,ordinarySaveSha256:hash(original),externalRequests:[...external],...(landStory?{scrolls}:{})};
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
if (ledgerStory) {
  for (const view of [{name:'desktop',width:1280,height:900,touch:false},{name:'compact',width:360,height:640,touch:true}]
    .filter(v=>!process.env.ROAD_VIEW || v.name===process.env.ROAD_VIEW)) {
    report[view.name]={};
    for (const choice of ['repair','dig']) {
      const {frames,externalRequests} = await run(view,choice);
      report[view.name][frames.ledger.timing] = {...frames.ledger, viewport:[view.width,view.height], touch:view.touch,
        ordinarySaveUnchanged:true, externalRequests};
    }
  }
  assert.ok(Object.keys(report).length > 1,'Unknown ROAD_VIEW for repair replay');
} else if (landStory) {
  const views=[{name:'desktop',width:1280,height:900,touch:false},{name:'compact',width:360,height:640,touch:true}];
  for (const view of views.filter(v=>!process.env.ROAD_VIEW || v.name===process.env.ROAD_VIEW)) {
    const arms={};
    for (const choice of ['develop','repair','leave']) arms[choice]=await run(view,choice);
    const {develop,repair,leave}=arms;
    for (const other of [repair,leave]) {
      assert.deepEqual(develop.frames['land-offer'].players,other.frames['land-offer'].players);
      assert.deepEqual(develop.frames['land-offer'].own,other.frames['land-offer'].own);
      assert.deepEqual(develop.frames['day2-stop'].lastRoll,other.frames['day2-stop'].lastRoll);
    }
    assert.deepEqual(develop.frames.land.playerStop,leave.frames.land.playerStop,'private ground still blocks walking like a gap');
    assert.deepEqual(repair.frames.land.playerStop,leave.frames.land.playerStop,'the shared west route is a matched control');
    assert.deepEqual(develop.frames['day2-route'].dirs,leave.frames['day2-route'].dirs);
    assert.ok(!leave.frames['day2-route'].dirs.includes('北'));
    assert.ok(repair.frames['day2-route'].dirs.includes('北'),'public repair must open a new north route');
    report[view.name]=arms;
  }
  assert.ok(Object.keys(report).length > 1,'Unknown ROAD_VIEW for land replay');
} else if (marketStory) {
  const views=[{name:'desktop',width:1280,height:900,touch:false},{name:'mobile',width:390,height:844,touch:true}];
  for (const view of views.filter(v=>!process.env.ROAD_VIEW || v.name===process.env.ROAD_VIEW)) {
    report[view.name]={};
    for (const choice of ['race','buy-early','keep-capital','reinvest','rent-buffer']) report[view.name][choice]=await run(view,choice);
    const {race, 'buy-early':early, 'keep-capital':keep, reinvest}=report[view.name];
    assert.deepEqual(early.frames['day8-decision'].players,reinvest.frames['day8-decision'].players);
    assert.deepEqual(race.frames['day4-decision'].players,reinvest.frames['day4-decision'].players);
    assert.deepEqual(keep.frames['day10-decision'].players,reinvest.frames['day10-decision'].players);
    assert.deepEqual(keep.frames['day10-decision'].lastRoll,reinvest.frames['day10-decision'].lastRoll);
  }
} else for(const view of [
  {name:'desktop',width:1280,height:900,touch:false},
  {name:'mobile',width:390,height:844,touch:true},
  {name:'compact',width:360,height:640,touch:true},
].filter(v=>!process.env.ROAD_VIEW || v.name===process.env.ROAD_VIEW)) {
  const dig=await run(view,'dig');
  const keep=await run(view,'keep');
  assert.deepEqual(dig.frames.offer.players,keep.frames.offer.players,'branches must start with the same position and cash');
  const yes=dig.frames['day3-move'], no=keep.frames['day3-move'];
  assert.deepEqual(yes.lastRoll,no.lastRoll,'movement comparison must use the same dice');
  assert.notDeepEqual([yes.players[0].xy,yes.dirs],[no.players[0].xy,no.dirs],'repair must affect movement, not just the label');
  report[view.name]={dig,keep};
}
assert.deepEqual(await readFile(url),artifact,'artifact changed during replay');
const output = ledgerStory ? {pass:true,...report} : process.env.ROAD_REPORT === 'summary' && landStory ? {
  pass:true, artifact:report.artifact,
  views:Object.fromEntries(Object.entries(report).filter(([name])=>name!=='artifact').map(([name,arms])=>[
    name,Object.fromEntries(Object.entries(arms).map(([arm,{frames,scrolls,externalRequests}])=>[
      arm,{...frames.land,viewport:frames['land-offer'].viewport,touch:frames['land-offer'].touch,
        choiceVisibility:frames.choiceVisibility,scrolls,ordinarySaveUnchanged:true,externalRequests},
    ])),
  ])),
} : process.env.ROAD_REPORT === 'summary' && !marketStory ? {
  pass:true, artifact:report.artifact,
  views:Object.fromEntries(Object.entries(report).filter(([name])=>name!=='artifact').map(([name,arms])=>[
    name, Object.fromEntries(Object.entries(arms).map(([arm,{frames,externalRequests}])=>{
      const swap=frames.swap, offer=frames.offer, move=frames['day3-move'];
      const end=frames['day4-ready'], east=frames['day3-east'];
      return [arm,{viewport:swap.viewport, touch:swap.touch,
        swap:{from:[3,3],to:swap.players[0].xy,block:swap.trial.last,remaining:swap.momentum,
          board:[swap.live.label,swap.gap.label], sameScreen:true},
        repair:{cash:offer.players[0].cash, connected:offer.farSide.label, sameScreen:true,
          after:frames.response.players[0].cash, gapAfter:frames.response.gap.kind},
        next:{dice:move.lastRoll, fork:move.players[0].xy, eastStop:east.players[0].xy,
          paid:east.players[0].cash-end.players[0].cash, cash:end.players[0].cash},
        ...(frames.keyboard ? {keyboard:frames.keyboard} : {}), ordinarySaveUnchanged:true,externalRequests}];
    }))
  ])),
} : {pass:true,...report};
console.log(JSON.stringify(output,null,2));
