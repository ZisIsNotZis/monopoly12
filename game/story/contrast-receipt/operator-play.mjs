// Playwright 由调用方提供（`npm i playwright` 或用 `PLAYWRIGHT_MODULE` 指向已安装的模块）。
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { strictEqual, ok } from "node:assert/strict";

// 浏览器同样由调用方提供（`CHROME_BIN`，或用 Playwright 自带的 chromium）。
const exe = process.env.CHROME_BIN;
const browser = await chromium.launch({ args: ["--no-sandbox"], ...(exe ? { executablePath: exe } : {}) });
async function play(branch) {
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage();
  await page.clock.install({time:new Date("2026-11-28T02:00:00+08:00")});
  const begin=Date.now();
  try {
    // 随源产物是 game/dist/monopoly12.html（根目录没有 game.html）。
const HTML = resolve(process.env.PROBE_HTML || "game/dist/monopoly12.html");
    await page.goto(pathToFileURL(HTML).href+"?seed=25");
    const read=()=>page.evaluate(()=>{
      const {g}=window.__monopoly12;
      return {phase:g.phase,day:g.day,active:g.active,dirs:g.pendingDir,
        controls:[...document.querySelectorAll("#actions button")].filter(b=>!b.disabled).map(b=>b.textContent.trim()),
        status:document.querySelector("#status").textContent,hint:document.querySelector("#hint").textContent};
    });
    let fork=null, firstBuy=null,noLandEnds=0,last,buttons=0;
    for(let action=0;action<700&&Date.now()-begin<25000;action++){
      const s=await read(), previous=last;
      last=s;
      if(s.phase==="over") break;
      if(s.active!==0) {
        await page.clock.fastForward(650);
        continue;
      }
      if(s.phase==="moving"&&s.dirs?.length>0){
        const intended=fork?s.dirs[0]:branch;
        if(!fork) {
          fork={day:s.day,choices:s.dirs,hint:s.hint};
          await page.screenshot({path:`${branch}-fork.png`});
          ok(s.dirs.includes(branch));
        }
        const target=page.locator(`#board .cell.candidate[data-dir="${intended}"]`).first();
        await target.tap({timeout:2500});
        buttons++;
        continue;
      }
      let label;
      if(s.phase==="idle") label=s.controls.find(x=>x.includes("掷骰"));
      if(s.phase==="decide") {
        const preferred=s.controls.find(x=>/^买 /.test(x));
        label=preferred||s.controls.find(x=>/不买|结束回合/.test(x));
        if(preferred&&!firstBuy)firstBuy={day:s.day,label:preferred};
        if(label?.includes("结束回合"))noLandEnds++;
      }
      if(!label) {
        if(previous?.day===s.day&&previous?.phase===s.phase&&previous?.active===s.active) throw Error(JSON.stringify(s));
        await page.clock.fastForward(650);
        continue;
      }
      await page.locator("#actions").getByRole("button",{name:label,exact:true}).first().click({timeout:2500});
      buttons++;
    }
    await page.screenshot({path:`${branch}-terminal.png`});
    strictEqual(last.phase,"over",JSON.stringify(last));
    const result={branch,fork,firstBuy,noLandEnds,buttons,status:last.status,hint:last.hint,elapsedMs:Date.now()-begin};
    console.log(JSON.stringify(result));
    return result;
  } finally {await context.close();}
}
try {
  const result=await Promise.all(["南","北"].map(play));
  writeFileSync("receipt.json",JSON.stringify(result,null,2)+"\n");
} finally {await browser.close();}
