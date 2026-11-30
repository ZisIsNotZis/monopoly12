# 普通局：重复回合快进，有把握时再投资

双击 [离线单页](../../dist/monopoly12.html)，种子栏选 `26`，点「开始普通局」。用新档，或在你愿意放弃旧档时先按「重开一局」。以下是 360×640 触屏入口的实测，不是改存档或直接调用引擎。

## 两种走法，先共用同一条路线

1. 第 1 天掷出 4+5，停在 `(1,3)`，买 `(1,4)`。第 2 天在 `(0,3)` 点盘上的北箭头，停在 `(0,2)`，选「不买」。第 3 天选「往南 走 2 步到 (0,4)」，不要留在 `(0,2)`。第 4 天不买；第 5 天正常结束并掷骰。
2. **想把已有决定执行到底**：第 6 天有「买」「不买」和「快进到第 60 天结算」。快进等于再次拒绝屏上的 `(0,1)`，也会沿用后续同等报价的拒绝。也可以第 6 天自己按不买，第 7 天在「结束回合／结束并掷骰」那屏快进。押地不能买地或解决支付问题时不再列出按钮；这局第 7 天能看到原因。
3. **想比较投资值不值**：别先快进。第 6、8 天选「不买」；第 7、9 天选「结束并掷骰」。第 10 天停在 `(0,2)`，现金 7,351，存款 1,308；可以花 4,000 买 `(0,1)`，也能保留现金。做完这一次决定后，两臂都手动走到结算，不再买地或抵押。

| 走法 | 玩家动作 | 第 60 天结算：你 / 对手 |
| --- | ---: | ---: |
| 后续都不买，手动 | 79 | 12,484 / 26,196 |
| 第 6 天从买地屏快进 | 12 | 12,484 / 26,196 |
| 第 7 天从结束回合屏快进 | 14 | 12,484 / 26,196 |
| 第 10 天买 `(0,1)`，其余同手动臂 | 69 | **18,659** / 18,021 |

前三条路线的 **877 条日志逐行相同**；动作数不含进局和等待。后一条路线在第 10 天之前与手动臂使用同样的按键，两座位的 120 次掷骰记录也完全相同。买地先扣现金 4,000（仍计入地产估值），两臂都付这停的租 327。买入臂第 11 天收到第一笔新租，合计 25 笔实收 8,175，新增维持费 2,000，最终反超 638。少 10 次动作不是跳天：买下后少了 11 个重复拒买屏，买入本身也会结束当停。

[第 6 天买地屏的快进键](day06-tape.png) · [第 7 天结束屏的快进键](day07-tape.png) · [第 10 天买地选择](day10-buy.png) · [手动不买的结算](decline-over.png) · [第 10 天买入的结算](buy-over.png)

## 这次修了什么

上一版 `4eebec7` 已经能快进，但从第 6 天买地屏出发，把第一次「不买」按成了「结束回合」：结算、资产与骰序没变，快进账本少了第 76 行「你 没有买地」。同一路线实测从 876 条变回 877 条。第 7 天只有「结束回合」的入口依旧**不额外记**拒买。第 1–5 天的 5 份屏幕状态和两处方向／留步选择与上版手动臂记录相同，手动整局日志也未变。独立同伴另从同一份单页实点快进与买入，结果见 [复验回执](receipt.json)。

快进只沿用你已经给过的答案，不是替你投资，也不是说被拒绝的报价一定不划算。种子 26 的这次买地是可以兑现的后段取舍，但不是新规则、不是只有第 10 天才能买，也不代表每个种子后段都会翻盘或值得再开。其他玩法不在本次验收范围。

另一个种子 `29`（同样先买一块，之后不主动买或抵押）走出了不同的结局：快进在第 29 天的「押地凑钱」和第 47 天的「押地付租」停下，两处由玩家自己继续。按相同的不抵押打法，第 47 天两臂都破产；手动 61 次动作、快进 21 次，641 条日志逐行相同。这不是用最快通关的种子掩盖需要玩家决定的屏。

## 离线复跑

仓库根目录运行。需要 Node 与本地 Chromium（必要时将 `CHROME_BIN` 指向可执行文件）。探针读屏并发触摸事件，不会替玩家写存档或调用游戏动作；每臂独立浏览器存档。 WSL 上把 `TMPDIR` 指向 Linux 文件系统的实际路径。复跑输出放在忽略的 `.tmp`，核对完成就清理。

```sh
node game/tools/check_dist.mjs
node game/test/ui.smoke.mjs
export M12_SEED=26 M12_DAYS=60 M12_WIDTH=360 M12_HEIGHT=640
mkdir -p .tmp
replay=$(mktemp -d -p .tmp late-strategy.XXXXXXXX)
trap 'rm -r -- "$replay"' EXIT
for mode in manual fast fast-end; do
  M12_TAPE_PARITY="$mode" M12_SHOTS="$replay/$mode" M12_OUT="$replay/$mode/receipt.json" node game/story/seed-replay.mjs || break
done
M12_TAPE_PARITY=manual M12_BUY_ON=10:0,1 M12_SHOTS="$replay/buy" M12_OUT="$replay/buy/receipt.json" node game/story/seed-replay.mjs
node - "$replay" <<'JS'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const load = mode => JSON.parse(fs.readFileSync(`${process.argv[2]}/${mode}/receipt.json`, 'utf8'));
const manual = load('manual'), buy = load('buy');
for (const [mode, actions] of [['manual',79], ['fast',12], ['fast-end',14], ['buy',69]]) {
  const r = load(mode);
  assert(r.ok && r.externalRequests === 0);
  assert.equal(r.counts.actions, actions);
  if (mode !== 'buy') assert.deepEqual(r.finalLog, manual.finalLog);
  console.log(mode, actions, r.finalLog.length, r.outcome.status);
}
assert.equal(manual.finalLog.length, 877);
assert.deepEqual(buy.finalLog.slice(0, 134), manual.finalLog.slice(0, 134));
assert.deepEqual(buy.finalLog.filter(x => x.includes(' 掷出 ')), manual.finalLog.filter(x => x.includes(' 掷出 ')));
assert.match(buy.outcome.status, /你 18,659 · 对手 18,021/);
JS
```

复跑种子 `29` 时把导出的 `M12_SEED` 改成 `29`，只跑 `manual` 和 `fast` 两臂；预期手动 61 次、快进 21 次，均在第 47 天结算，`finalLog` 逐项相同。不要对这组套用上面的种子 26 断言。

本次冻结 HTML：441,259 B，SHA-256 `345a3a0f3ccd53441e0a2916c541f6eff304df5cf6a5f697f43e0a01289c0d3b`。`aabe956` 没有改动；上一版 `4eebec7` 用于本页的修复前对照。
