# 对照回执（主人真机实测，2026-11-27）

这一目录是**证据原件**，不是能直接跑的工具。里面的内容分两类：

## 归档原稿（已去掉本机路径，可公开）

- `operator-play.mjs` —— 当时那份脚本的**可公开版**：所有本机绝对路径都已移除。
  - Playwright 改成 `import(process.env.PLAYWRIGHT_MODULE || "playwright")`；
  - 浏览器改成 `CHROME_BIN`（不设就用 Playwright 自带的 chromium）；
  - 目标页面从根目录不存在的 `game.html` 改成随源产物 `game/dist/monopoly12.html`（可用 `PROBE_HTML` 覆盖）。

**带本机路径的原件没有进库**（它指向本机另一个项目的依赖目录，对读者没有用处，也不该进公开历史）；
原件留在开发机的未跟踪目录里。

它仍然是「当时怎么点」的**归档原稿**，不是本目录推荐的复跑方式 —— 可复跑的入口是 `game/story/contrast-replay.mjs`（见下）。

## 可复跑的入口（用随源单页）

```bash
# 沿用项目根 README 的 .tmp 复跑环境。
node game/story/contrast-replay.mjs
```

它用**随源的离线单页** `game/dist/monopoly12.html`，浏览器按 `CHROME_BIN`（默认 puppeteer 缓存）解析，
和仓库里其它浏览器探针同一套依赖；从干净副本可以直接跑。实测复现了回执的北支：
第 8 天对手破产、资产 13,680、现金 80、存款 1,600。

**它不是「重放主人的手指」**：同一份产物、同一个种子、同一条后续买地规则，走同一岔口，
复现「两支都能走完、且结局不同」这件事。具体数字仍以本目录的 `operator-seed25-receipt.json` 为准。

## 原件

- `operator-seed25-receipt.json` —— 回执（两支的岔口屏原文、首买、终局顶栏与 hint）。
- `south-fork.png` / `north-fork.png` —— 两支的岔口屏截图（**逐字节相同**，因为就是同一屏）。
- `south-terminal.png` / `north-terminal.png` —— 各自终局。

## 口径提醒

- `18,732` / `13,680` 是**资产总额**（回执原文写「现金 0 · 存款 6,732」，其余是地产），
  不是「现金 + 存款」。
- 回执里的 `noLandEnds`（57 / 4）是**「结束回合」点击次数**，两局长度差 52 天，
  **不能**当作买卖机会多少的证据。
- 两支都**赢**：一支打满 60 天按资产赢，一支让对手第 8 天破产。所以能说的是「结局不同」，
  不是「胜负不同」。
