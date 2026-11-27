# 可发布的一版：选路提示

这一版只发布**一件已经验过的东西**。其余在研的东西（真取舍）明确不在其中。

## 发布内容

双击 `game/dist/monopoly12.html` 即可玩（`file://`，不需要服务器、npm、任何伴生文件、不联网）。
产物是生成物，但随源一起提交；同一份检出也能复建出**逐字节相同**的 340,492 B：

```bash
node game/tools/build_onefile.mjs      # 复建
node game/tools/check_dist.mjs         # 同源对账（重建后逐字节比对）
```

SHA-256 `0ff34cad345b9ccae9eb8a9476d2a157ebcc5763b7060a09d6b9e4ec56c5c403` 的**唯一权威**是
`game/dist/monopoly12.html` 本身与 `game/story/walk.json` 里的 `dist_bytes` / `dist_sha256`；
本行若与它们不一致，以它们为准（`verify-readme.py` 会先红）。

## 手机入口（可直接双击打开，已按真机模式验收）

`game/dist/monopoly12.html` 现在带 `viewport` 声明，**真手机会按设备宽度排版**（不再是「980 CSS 像素排完再缩到 39.8%」的桌面版）。
真手机模式（CDP `Emulation.setDeviceMetricsOverride`，`mobile: true`，390×844，缩放 1）实测：

- 布局宽 **390** CSS 像素（修复前是 **980**）；
- **单栏**：侧栏落在棋盘下方（修复前是并排双栏、字极小）；
- 方向屏两支箭头**中心都能点到自己**，点北进 (0,2)、点南进 (0,4)，都进入买地决定阶段。

```bash
node game/story/mobile-viewport-probe.mjs   # 真手机模式；三条判据；对照组（旧产物）必须红
```

这条的成因与对照见 `docs/IMPLEMENTATION.md` §5 **T41**：**此前所有窄屏结论都是在桌面窗口里把宽度调成 390 量的**，
那是真的 390 CSS 像素，所以断点一直触发，缺 viewport 这件事从未暴露。

## 这一版唯一的新东西

**方向屏会写出这一拐的得失**：少付多少租、换到几块可买。真浏览器、正式入口、`?seed=1`、390×844
第 3 天的实测原句：

> `这一拐：北 比 南 少付 282 租，还多 1 块可买。`

位置 y **248.2–267.2**（提示条框底 296.5、按钮条顶 487.4），`scrollY=0`，不滚就看得见。

锁定的判据三条，任一被改坏都会红：

```bash
node game/test/ui.smoke.mjs                # 第 47 条：造出两边不同的局面；对称时那句必须闭嘴
node game/story/dir-trade-probe.mjs        # 真浏览器：这句话在不在、在不在首屏
python3 game/story/verify-readme.py        # 把上面两个的读数钉在 README 上
```

## 不在这一版里的东西（照实说）

- **「少走远路」「购地机会」都还不是理由。** 我一度量出「离家远近能造出 8/24 张真取舍」，**已撤回**：
  那个探针把**对手回合**的方向屏也算进了样本（距离却按玩家位置算）。只统计玩家回合后，
  只有 12 张方向屏，**任何口径的真取舍都是 0**。所以那只是**假设**，没有实证支持
  （见 `docs/IMPLEMENTATION.md` §5 **T32 / T34**）。
- **屏上的两个量指不出 60 天后更好的那条路**：按屏上的量排序，最好只有 6/10（掷硬币附近），
  而这一拐的后果中位 564、最大 14,640（T29）。
- **买地屏的判决大体是对的**（29 个真买得起的局面里 23 个与终局一致），仍有 6 处分歧（T30）。

## 已知限制

窄屏版式、视口假设、窄屏限高与按钮条高的绑定见 `game/README.md`；文档债见
`docs/IMPLEMENTATION.md` §5（T1–T34）。

## 复核方式

```bash
python3 game/story/verify-readme.py && python3 game/story/verify-cites.py \
  && python3 game/story/teeth-readme.py && node game/tools/check_dist.mjs
```

从 `git archive` 解出的干净树（390 个文件、无 `.scratch/`）里同样全绿，且复建逐字节相同。
