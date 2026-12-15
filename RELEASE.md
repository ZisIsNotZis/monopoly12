# 发布记录

## 当前：块地主 · 离线单页

双击 [game/dist/monopoly12.html](game/dist/monopoly12.html) 即可开始。单页 **470,329 B**，SHA-256 `105f4d6c55fe4dd017f568359eef148b8dd57ce53b0929173066003bb2e63076`。

普通局结算新增「回到第 N 天 · 重新选」。重选时沿用原骰子流，再次结算可对比上局资产和地块归属。[同骰重选实测](COMPLETION.md)

普通局支持本机续局，经营试玩单独开局。窄屏首屏可核算资产，结算按实际布局提示重开按钮位置。[复建](game/README.md#复建并玩双击单文件推荐) · [验收范围](COMPLETION.md) · [项目看板](dashboard.html)

## 历史记录：普通局首轮、快进与结算

双击 [game/dist/monopoly12.html](game/dist/monopoly12.html)，无需服务器或联网。单页 **446,014 B**，SHA-256 `731fb16d7d8105cbdb5d5a1b55a3a58d459a54b12e50d4604540f5f8cc8da2e4`。[复建与验证](README.md#复建与验证)。

- 首轮三块报价同值时，盘面编号与短买键对应；共同账只写一次，完整算式可展开，不改骰序或定价。[360×640 首轮实测](game/story/blind-replay/opening/README.md)
- 第 6 天后，可直接跑到结算的快进按钮明确说这一段没有新选择。结算分开报实收与付租；同骰重开可比较不同投资决定。[最终版从首轮到结算与重开的独立浏览器复验](game/story/blind-replay/README.md#最终单页独立浏览器复验)。这不是招募的真人试玩或留存数据。

此前的[抢地与租金再投资](game/story/road-market.md)仅在塌路试玩生效。以下为历史记录及旧版指纹。

## 历史记录：手机入口 + 选路提示 + 可复跑的对照

这一版发布**三件已经验证过的东西**，其余在研内容明确不在其中：

1. **手机入口能用**：单页补上了 `viewport` 声明，真手机按设备宽度排版（单栏），而不是「980 像素排完再缩到 39.8%」。（见下一节）
2. **方向屏会写出这一拐的得失**：少付多少租、换到几块可买。（见「这一版的新东西」）
3. **同一岔口有可复跑的对照**：种子 25 那一岔两支都走得完、首买不同、结局不同；入口 `node game/story/contrast-replay.mjs`（随源单页 + `CHROME_BIN`），原始回执在 `game/story/contrast-receipt/`（其中的 `operator-play.mjs` 是**归档原稿**，跑不起来，同目录 README 有说明）。

**不在这一版里的**：任何「往哪走更好」的建议或预测；「离家更近」「购地机会」这类第二理由（都还是假设或已被反例挡住，见文档 §5 T32–T40）。

## 发布物身份

`game/dist/monopoly12.html` — **340,492 B / SHA-256 `0ff34cad345b9ccae9eb8a9476d2a157ebcc5763b7060a09d6b9e4ec56c5c403`**。

双击即可玩（`file://`，不需要服务器、npm、任何伴生文件、不联网）。产物是生成物但随源提交，同一份检出也能复建出**逐字节相同**的一份：

```bash
node game/tools/build_onefile.mjs      # 复建
node game/tools/check_dist.mjs         # 同源对账（逐字节）
```

本行若与 `walk.json` 的 `dist_bytes` / `dist_sha256` 不一致，以它们为准（`verify-readme.py` 会先红）。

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

## 这一版的新东西：方向屏写出这一拐的得失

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

**没有给玩家的「往哪走更好」**：岔口上能看到的仍然只有「落点付租」与「可买块数」两列；「实收租」虽然是最强信号（判对 538/539），但它要先跑后续两条分支才得到，属于模拟，不能印到屏上（T44）。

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
