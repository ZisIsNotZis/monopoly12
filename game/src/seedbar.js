// 种子栏（docs/REQUIREMENT/design.md:51 测法③：随机来源开局可见，种子可看、可手输）。
//
// 为什么单独一个文件：输入校验与「换成哪个 URL」是**纯函数**，能在 node 里逐条断言，
// 不用拉浏览器。DOM 只占最后一层，且默认入口与备选入口能共用（两边都没种子卡就不动）。
//
// 三条设计要求（写进 CRITERIA C3，逐条对应）：
//   a) 首屏就能看到当前种子，不用开控制台；
//   b) 有文本输入 + 按钮，输入后带着该种子重新开局；
//   c) 输入不合法时必须说清楚，**不得静默回落到默认种子** ——
//      静默回落是这一条最容易犯的错：玩家以为自己换了种子，其实玩的是默认盘。

export const SEED_MAX = 4294967295; // 流状态是 32 位无符号（rng.js）

/** 解析玩家输入的种子。返回 {ok, seed} 或 {ok:false, why}。 */
export function parseSeed(text) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return { ok: false, why: '先填一个整数种子（比如 7）。' };
  if (!/^-?\d+$/.test(raw)) return { ok: false, why: `「${raw}」不是整数。种子只能是整数，不能带小数点或字母。` };
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) return { ok: false, why: `「${raw}」太大，超出整数范围。` };
  if (n < 0 || n > SEED_MAX) return { ok: false, why: `种子要在 0 到 ${SEED_MAX} 之间（当前填的是 ${n}）。` };
  return { ok: true, seed: n };
}

/** 换成某个种子的地址。保留当前的盘（与其它参数），只覆盖 seed。 */
export function urlForSeed(href, seed) {
  const u = new URL(String(href));
  u.searchParams.set('seed', String(seed));
  return u.toString();
}

/**
 * 把种子栏接到页面上。页面上没有这几个元素时**静默不动**（备选入口没这张卡）。
 * @param {{get: (id: string) => any, go: (url: string) => void, seed: number, mapId: string}} opts
 */
export function mountSeedBar({ get, go, seed, mapId }) {
  const now = get('seed-now');
  const map = get('map-now');
  const input = get('seed-in');
  const btn = get('seed-go');
  const note = get('seed-note');
  if (now) now.textContent = String(seed);
  if (map) map.textContent = String(mapId);
  if (!input || !btn) return null;

  const say = (msg, bad) => {
    if (!note) return;
    note.textContent = msg;
    if (bad) note.classList.add('bad');
    else note.classList.remove('bad');
  };
  say('', false);

  const submit = () => {
    const r = parseSeed(input.value);
    if (!r.ok) { say(r.why, true); return null; }
    if (r.seed === seed) { say(`已经是种子 ${seed} 了。`, false); return null; }
    say(`正在用种子 ${r.seed} 开新局…`, false);
    go(urlForSeed(globalThis.location ? globalThis.location.href : '', r.seed));
    return r.seed;
  };
  btn.addEventListener('click', submit);
  return { submit };
}
