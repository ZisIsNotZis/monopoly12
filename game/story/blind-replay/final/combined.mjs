import {createRequire} from 'node:module';
import {findChrome} from '../../chrome-path.mjs';
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const out=process.argv[2];
const dist='game/dist/monopoly12.html';
const artifact=readFileSync(dist);
if(out) mkdirSync(out,{recursive:true});
const browser=await chromium.launch({executablePath:findChrome(),
 args:['--single-process','--no-zygote','--disable-gpu','--disable-software-rasterizer']});
try{
 const page=await browser.newPage({viewport:{width:360,height:640},isMobile:true,hasTouch:true});
 const errors=[],external=[],taps=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():(external.push(r.request().url()),r.abort()));
 await page.goto(pathToFileURL(resolve(dist)).href);
 page.setDefaultTimeout(4000);
 async function action(locator, label){
  const button=locator.first();
  try{await button.waitFor();}
  catch(e) {
   console.log('Waiting for',label,'after',JSON.stringify(taps),'Actual',await page.locator('#actions').innerText(),await page.locator('#status').innerText());
   throw e;
  }
  taps.push((await button.innerText()).trim());
  await button.tap();
 }
 const tap=label=>action(page.getByRole('button',{name:label, exact:typeof label==='string'}),label);
 const direction=label=>action(page.locator(`#board .candidate[data-dir="${label}"]`),label);
 await page.locator('#launch-normal').tap();
 await tap('掷骰'); await tap('不买');
 await tap('掷骰'); await tap('结束并掷骰');
 await direction('北'); await tap(/^买 \(1,2\)/);
 await tap('掷骰'); await direction('南'); await tap(/^买 \(0,5\)/);
 await tap('掷骰'); await tap('结束并掷骰');
 await tap(/快进到第 60 天结算.*这段没有新选择/);
 await page.getByRole('button',{name:/重开一局.*同一串骰子/}).waitFor();
 const body=await page.locator('body').innerText();
 const receipts=body.split('\n').filter(l=>/19,762|19,118|16,356|16,074|同一串骰子/.test(l)).slice(0,14);
 for (const amount of ['19,762','19,118','16,356','16,074']) assert.ok(body.includes(amount),JSON.stringify(receipts));
 if(out) await page.screenshot({path:join(out,'final-recap.png')});
 await tap(/重开一局.*同一串骰子/);
 await page.locator('#launch-normal').tap();
 await tap('掷骰');
 await page.getByRole('button',{name:'不买',exact:true}).waitFor();
 assert.match(await page.locator('#hint').innerText(),/9 次/);
 assert.deepEqual(errors,[]); assert.deepEqual(external,[]);
 const receipt={taps,receipts,reopenedSameOpening:true};
 assert.deepEqual(readFileSync(dist),artifact);
 if(out) {
  writeFileSync(join(out,'combined.json'),JSON.stringify(receipt,null,2)+'\n');
  writeFileSync(join(out,'artifact.sha256'),`${createHash('sha256').update(artifact).digest('hex')}  ${dist}\n`);
 }
 console.log(JSON.stringify(receipt));
} finally{await browser.close()}
