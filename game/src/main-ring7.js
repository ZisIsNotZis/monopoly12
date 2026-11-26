// 备选盘入口的**唯一**区别：在 main.js 跑起来之前，把 BOARD 换成 ring7 并重算租金。
//
// 为什么另起一个入口文件，而不是在 main.js 里加 if：
//   · 默认入口 `/` 的 main.js 因此逐字节不变（#637 的验收之一就是它没动）；
//   · 换盘是**模块加载顺序**的事（tuning.js 的 BOARD 是模块级常量，main.js 在模块尾部
//     就 makeGame() + render() 了），放在这里顺序天然正确，不需要给 main.js 加钩子。
//
// 朝向：默认用朝东（#596 量过的那一支）。朝东的代价是开局第 1 回合会被问一次方向，
// 而那是**开局伪岔口**（迎面撞墙、左右都是路），页面上的说明已写明。
// 想换朝南：`/ring7.html?facing=south`。

import { applyRing7, RING7_FACTS } from './altboard.js';

const params = new URLSearchParams(location.search);
const heading = params.get('facing') === 'south' ? '南' : '东';
const info = applyRing7(heading);

// 把本盘的身份与实测对照挂到 window 上，供验收脚本读（不参与玩法）。
globalThis.__ring7 = { ...info, facts: RING7_FACTS, heading };

// 关键一步：**在这之后**才加载 main.js，它看到的 BOARD/ECON 已经是 ring7 的了。
await import('./main.js');
