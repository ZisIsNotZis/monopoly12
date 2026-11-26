// #660 判据 C4 的「退回上一份要说出来」：当前档坏掉时，玩家必须看到
// 自己损失了一天，而不是「已读回上次的存档」（两句差一个字都算误导）。
import { installDom, makeLocalStorage } from './dom-stub.mjs';
import * as save from '../src/save.js';

const ls = makeLocalStorage();
installDom({ storage: true });
globalThis.localStorage = ls;

await import('../src/main.js?prev=1');
const a = globalThis.__monopoly12;
const g1 = a.g;

// 两个检查点：第 2 天（进 prev）与第 5 天（当前）。
g1.phase = 'idle';
g1.day = 2;
a.render();
g1.day = 5;
a.render();

const cur = save.KEYS.KEY;
if (!ls.getItem(cur)) {
  console.log(JSON.stringify({ ok: false, why: '根本没有写出当前档（checkpoint 未生效）', key: cur }));
  process.exit(0);
}
// 把当前档弄成非法 JSON，但保留 prev。
ls.setItem(cur, ls.getItem(cur).slice(0, 40));

// 重新加载 = 刷新。
installDom({ storage: true });
globalThis.localStorage = ls;
await import('../src/main.js?prev=2');
const b = globalThis.__monopoly12;
const hint = globalThis.document.getElementById('hint').textContent;

console.log(JSON.stringify({
  ok: b.g.day === 2
    && hint.includes('退回上一个检查点')
    && !hint.includes('已读回上次的存档'),
  day: b.g.day,
  hint: hint.slice(0, 100),
}).trim());
