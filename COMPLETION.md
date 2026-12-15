# 块地主 · 2026-12-16 离线版验收

[项目看板](dashboard.html) · [双击游戏](game/dist/monopoly12.html) · [发布指纹](RELEASE.md)

## 同骰重选

普通局在结算后可以回到最近一次成交前。如果这一段没有成交，就取最近一次买得起且亲手选了“不买”的时刻。只在当前页面保留一个重选点，快进期间的自动跳过不会覆盖它。重选会用当时的局面替换当前普通档，刷新后可按原规则续局，跨刷新不保留上局对比。经营试玩和其他实验模式不提供此功能。

| 默认局第 4 天对 (0,5) 的选择 | 你的资产 | 对手资产 | 你的实收租 | 你的付租 |
|---|---:|---:|---:|---:|
| 买 | 19,762 | 19,118 | 16,356 | 16,074 |
| 不买 | 5,928 | 32,952 | 8,178 | 23,970 |

在 360×640 触摸模拟下，从结算回到第 4 天只用一次点击。重复买入，完整终局与原局一致。改选不买，地块最终归对手，完整终局与 1280×900 独立从头走不买路线一致。再改回买入，终局又与原局一致。[首次结算](game/story/road-land/ordinary/final-recap.png) · [改选结算](game/story/road-land/ordinary/retry.png)

从仓库根目录运行 `node game/story/ordinary-route.mjs` 可用 Chromium 核对重选。完整跨视口对照运行 `node game/story/blind-replay/retry-investment.mjs`。需本机 Playwright 和 Chromium，可用 `PLAYWRIGHT_MODULE` 与 `CHROME_BIN` 指定。脚本只操作可见控件，读取完整状态做对照。用相同局面和骰子降低了尝试不同走法的成本。真实玩家是否会主动重试尚未测量，后半局仍可能没有新选择。玩家自行改变多步时，差值反映整段走法。

## 12 月 15 日首屏修复与验收记录

在接管基线 `0aec14a` 上，种子 1 的 360×640 首屏复测推翻了此前“资产行已收束”的结论。旧 CSS 的 order 只影响侧栏内部，无法跨容器改变棋盘和资产说明的顺序。现将同一段说明在 ≤860px 时移到棋盘面板开头，随页面滚走，宽屏放回玩家卡。规则与存档格式未改。

| Chromium 视口 | 第 1 天说明底边 | 第 3 天说明底边 | 独立重算资产 |
|---|---:|---:|---|
| 360×640 修复前 | 699 px | 953 px | 12,000 / 12,600 |
| [360×640 修复后](game/story/road-land/ordinary/narrow-asset-none-360x640.json) | 97 px | 97 px | 12,000 / 12,600 |
| [1280×900 修复后](game/story/road-land/ordinary/narrow-asset-none-1280x900.json) | 196 px | 196 px | 12,000 / 12,600 |

测量在页面顶部进行。手机两屏的底部动作栏分别从 453 和 623 px 开始。这两个样本均未持地，不能外推到所有债务和换行情况。[按准备步骤复制单页](game/story/repair-ledger/blind-read-4443/tools/README.md)，在该目录依次运行 `python3 narrow-asset-360.py` 和 `python3 narrow-asset-360.py --viewport 1280x900`。

## 流程与证据

- [普通局种子 9 复跑](README.md#复跑一次给个种子它真的就是这一局的种子)用 360×640 触摸模拟，32.7 秒完成 66 次操作，遇到 2 张岔口屏，外部请求为 0。结算资产 20,424 对 15,936。引擎结束时内部日计数为 61，摘要现直接引用顶栏的第 60 天，原始回执保留内部计数。
- [另一条固定路线](game/story/road-land/ordinary/combined.json)验证买地、快进、[结算](game/story/road-land/ordinary/final-recap.png)和同骰重开。资产说明在窄屏先出现，故按唯一终局顶栏逐字核对，并另查实收 16,356 和付租 16,074。
- 360、390、1280 三档[键盘买地](game/story/keyboard-buy.json)和[聚焦格可见性](game/story/focus-visibility.json)通过。64 项界面冒烟通过。文档检查现同时核对发布页当前段的文件大小与 SHA-256，历史段不充当当前证明。
- [此前单次盲读原文](game/story/blind-read-5143.md)保留了普通局种子 1 的决定及十处疑问。读者能区分现金、资产和条件租金，但“两本账”和棋盘符号仍有歧义。该记录早于此次布局修复，未招募多名真人，未实点合成、推挤、挖或抵押。本次未重做经营试玩的整局验证。

## 维护

在根目录运行 `node game/tools/check_dist.mjs` 核对复建字节，运行 `python3 game/story/verify-readme.py` 和 `python3 game/story/verify-cites.py` 检查文档。发布时同步 [游戏说明](game/README.md)、发布页、回执及看板。看板为静态快照。

宿主已有的 8472 预览服务由外部管理，离线验收无需操作它。
