// main.js 用的最小 DOM 桩，由 ui.smoke.mjs 与 negctl.mjs 共用。
//
// 只实现 main.js 实际调用的那点 DOM 表面。目的不是仿真浏览器，
// 而是让 main.js 能在 node 里被 import 并真的 render 一遍 ——
// #439 的教训：语法检查绿、引擎单测绿，页面却因一个被挤掉的 `const DIRS` 白屏。

export function makeEl(tag = 'div') {
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    _text: '',
    style: {},
    dataset: {},
    disabled: false,
    title: '',
    className: '',
    classList: {
      _s: new Set(),
      add(...xs) { xs.forEach((x) => this._s.add(x)); },
      remove(...xs) { xs.forEach((x) => this._s.delete(x)); },
      contains(x) { return this._s.has(x); },
      toggle(x) { this._s.has(x) ? this._s.delete(x) : this._s.add(x); },
    },
    _attrs: new Map(),
    setAttribute(key, value) { this._attrs.set(String(key), String(value)); },
    getAttribute(key) { return this._attrs.get(String(key)) ?? null; },
    _handlers: {},
    addEventListener(type, fn) { (this._handlers[type] = this._handlers[type] || []).push(fn); },
    /** 触发已注册的监听器（测试用：真按一下，不是假装按了）。 */
    fire(type = 'click') { for (const fn of (this._handlers[type] || [])) fn({ type }); },
    // #1871：`parentElement` 也要接上 —— 页面上有代码要沿着祖先找「谁是那个滚动容器」，
    // 桩里若不记父子关系，那种查找会静默返回 null（看起来像「没东西要滚」，是假绿）。
    parentElement: null,
    appendChild(c) { this._nodes().push(c); this.children.push(c); if (c && typeof c === 'object') c.parentElement = this; return c; },
    append(...nodes) { for (const c of nodes) this.appendChild(c); },
    prepend(...nodes) { for (const c of nodes.reverse()) { this._nodes().unshift(c); this.children.unshift(c); if (c && typeof c === 'object') c.parentElement = this; } },
    click() { this.fire('click'); },
    value: '',
    // Document order: many existing tests only read textContent, so prepend()/append()
    // must be visible there. `_text` is the content before any child/prepend call.
    _parts: [{ text: '' }],
    _nodes() { return this._parts; },
    _txt(x) { return typeof x === 'string' ? x : x.text !== undefined ? x.text : x.textContent; },
    get _text() { return this._nodes().filter(x => typeof x !== 'string' && x.text !== undefined).map(x => x.text).join(''); },
    set _text(v) { this._parts = [{ text: String(v ?? '') }]; this.children.length = 0; },
    get textContent() { return this._nodes().map(x => this._txt(x)).join(''); },
    set textContent(v) { this._parts = [{ text: String(v ?? '') }]; this.children.length = 0; },
    get innerHTML() { return ''; },
    set innerHTML(_v) { this.textContent = ''; },
    get gridTemplateColumns() { return ''; }
    ,
    set gridTemplateColumns(_v) {},
  };
  el.querySelectorAll = () => [];
  el.querySelector = () => null;
  el.remove = () => {};
  return el;
}

/** 最小 localStorage（#660 存盘用）。默认不装：先让「没有本地存储」这条降级路径也被跑到。 */
export function makeLocalStorage() {
  const m = new Map();
  return {
    _m: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
    get length() { return m.size; },
    key: (i) => Array.from(m.keys())[i] ?? null,
  };
}

/** 装好全局环境，返回 registry（id -> element）方便断言。
 *  `storage: true` 时装上一个内存版 localStorage（#660）；不给就模拟隐私模式（存盘降级）。 */
export function installDom({ search = '', href = 'http://127.0.0.1:8012/', storage = false } = {}) {
  const registry = new Map();
  for (const id of ['board', 'hint', 'status', 'log', 'actions',
    'you-cash', 'you-deposit', 'you-land', 'bot-cash', 'bot-deposit', 'bot-land']) {
    registry.set(id, makeEl(id === 'board' ? 'div' : 'p'));
  }
  // 种子栏（G13③）。用 makeEl('input') 而不是 p：它要能接 click 与 value。
  // 备选入口没有这几个 id——那一路由 seedbar.js 的 `if (!input || !btn) return null` 处理，
  // 所以「没有这张卡不抛」也能被跑到（见 ui.smoke 的 C3 第三条）。
  for (const id of ['seed-now', 'map-now', 'seed-note']) registry.set(id, makeEl('p'));
  /* #4465：侧栏那句「资产 = 现金 + 存款 + 地价」。`main.js` 每帧都给它写正文。
   * 桩里没有这个 id 会让那段静默跳过 —— 而「静默跳过」恰好就是这一片要修的病：
   * 这张卡在真机上曾经从第 2 天起就被 `hidden` 掉，而 62 条用例一条都没报。 */
  registry.set('asset-math', makeEl('p'));
  for (const id of ['seed-in', 'seed-go']) registry.set(id, makeEl('input'));

  globalThis.document = {
    getElementById: (id) => registry.get(id) || null,
    createElement: (tag) => makeEl(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    body: makeEl('body'),
  };
  globalThis.location = { search, href, assign() {}, reload() {}, toString() { return href; } };
  if (storage) globalThis.localStorage = makeLocalStorage();
  else delete globalThis.localStorage;
  globalThis.window = globalThis;
  // main.js 用 setTimeout 让机器人行动；桩掉就不会在测试里真跑起来。
  const timers = [];
  globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  globalThis.clearTimeout = () => {};
  return { registry, timers };
}
