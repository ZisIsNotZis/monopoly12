// 唯一随机流（docs/IMPLEMENTATION.md §3.2）。
//
// 为什么单独一个文件、而且是**纯步进**：
//   §3.2 要求「唯一随机源 = 骰子，实现上是以种子初始化的、取用点固定的随机流；不得用
//   `Math.random` 一类不可注入的来源」。§3.1 还要求「从任一检查点继续，后续检查点逐字节
//   相同」—— 这两条合起来意味着**流的位置是状态的一部分**，必须能存能读。
//   所以这里不用闭包（闭包的状态拿不出来，只能存不下或存假），
//   而是 `step(state) -> {state, value}`：状态是一个整数，进 g.rng、进存档。
//
// 算法与 `board.js` 的 mulberry32 完全一致（同种子 ⇒ 同一序列），
// 但那条流只用来打散辐条位置，跟这条各自独立取用、互不影响。
//
// 本文件不认识 BOARD，也不读时间/内存/迭代顺序：种子由调用方给。

export const RNG_ALGO = 'mulberry32/1';

/** 一步：输入 32 位状态，输出新状态与 [0,1) 的值。纯函数。 */
export function step(state) {
  let a = (state | 0) + 0x6d2b79f5;
  a |= 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { state: a >>> 0, value: ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
}

/** 种子初始化：种子本身是 32 位整数，直接当流起点。同一 seed ⇒ 同一序列。 */
export function makeRng(seed) {
  const s = Number(seed);
  const init = Number.isFinite(s) ? (Math.trunc(s) >>> 0) : 0;
  return { algo: RNG_ALGO, seed: init, state: init };
}

/** 取一颗骰子（1–6）并推进流。**原地**改 rng（与引擎其它动词一致：都改 g）。 */
export function nextDie(rng) {
  const r = step(rng.state);
  rng.state = r.state;
  return 1 + Math.floor(r.value * 6);
}

/** 从某个状态起数 n 步，返回每步的值（调试与测试用，不改传入的 rng）。 */
export function peek(rng, n) {
  const out = [];
  let st = rng.state;
  for (let i = 0; i < n; i++) {
    const r = step(st);
    st = r.state;
    out.push(r.value);
  }
  return out;
}
