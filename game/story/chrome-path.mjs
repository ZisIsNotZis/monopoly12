// 浏览器在哪 —— **唯一一处**。换浏览器只改这里（或更简单地设 CHROME_BIN）。
//
// 之前每个验收入口各自抄了一份「CHROME_BIN 否则 <某台机器的绝对路径>」，
// 于是换浏览器要改十几个文件，而且把本机路径漏进了公开历史。
//
// 解析顺序：
//   1. 环境变量 CHROME_BIN（维护者/CI 用这个）
//   2. puppeteer 缓存里最新的 chromium（`$HOME/.cache/puppeteer/chrome/*/chrome-linux64/chrome`）
//   3. 系统 PATH 里的 google-chrome / chromium / chromium-browser / chrome
// 找不到就抛一条能照做的错，不静默降级。
import fs from 'node:fs';
import path from 'node:path';

export function findChrome() {
  const explicit = process.env.CHROME_BIN;
  if (explicit) {
    if (!fs.existsSync(explicit)) {
      throw new Error(`CHROME_BIN 指向的文件不存在：${explicit}`);
    }
    return explicit;
  }

  const home = process.env.HOME || '';
  const root = path.join(home, '.cache', 'puppeteer', 'chrome');
  let versions = [];
  try { versions = fs.readdirSync(root).sort().reverse(); } catch { /* 没有 puppeteer 缓存 */ }
  for (const v of versions) {
    for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const p = path.join(root, v, sub);
      if (fs.existsSync(p)) return p;
    }
  }

  for (const name of ['google-chrome', 'chromium', 'chromium-browser', 'chrome']) {
    for (const dir of (process.env.PATH || '').split(path.delimiter)) {
      if (!dir) continue;
      const p = path.join(dir, name);
      try {
        fs.accessSync(p, fs.constants.X_OK);
        return p;
      } catch { /* 继续找 */ }
    }
  }

  throw new Error('找不到浏览器：请设置 CHROME_BIN，或安装 puppeteer 的 chromium，'
    + '或让 google-chrome / chromium 出现在 PATH 里');
}
