# #4501：结算屏指错方向、日志尾行印出第 61 天

两处都是上级在源码里核出的真产品缺陷，不是文案口味问题。本页按「盲玩发现的 / 代码改的 / 没有重跑的」三块分开。

---

## 1. 盲玩发现的（原话，未改写）

第 2 位读屏同伴（`.read-4443/read2/play-notes.md`）在**改前**那版 `page.html` 上记下的两条：

- 结算屏：「**我读不出第 61 天有没有发生什么**」——确实什么也没发生，那是印出来的。
- 结算屏那句重开指示指向「上面」，而在他的布局里按钮不在上面。

**这一条必须原样留着**：第 2 位读的是**改前**那份 `page.html`（dist `3c3a4894…`）。资产行与「怎么算的？」修好之后的页面，**还没有被任何未受引导的读者读过**。所以本页只能声称「两位读者在旧版上的读数被修了」，不能声称「新版已被读者读通」。

---

## 2. 代码改的（逐行位置）

### (A) 方位词

| 位置 | 改前 | 改后 |
| --- | --- | --- |
| `game/src/main.js` `overRestartSentence()` | 常量 `'要开新局点上面的「重开一局」按钮…'` | 调 `restartDirection()`，量出来再拼 |
| `game/src/main.js` `ordinaryReplayHint()` | `'…就按上面的「重开一局 · 同一串骰子」…'` | 同一个 `restartDirection()` |
| `game/src/main.js` `restartDirection()` | — | `bar.left >= hint.right - 1` ⇒ `'右侧栏里的'`；`bar.top >= hint.bottom - 1` ⇒ `'下方那只'`；否则 `''`（**不编方位词**） |
| `game/src/main.js` resize 钩子 | 只重算尾部留白 | 结算屏上多一次 `render()`，防止跨过 860px 后句子变旧 |

为什么不是「把按钮搬上去」：搬动会把买地键挤出首屏（900→1051 px，本仓已经量过两次）。为什么不是改断点：桌面布局是既有验收项，`>860` 一个像素不动。

**我上一版只改了 `OVER_RESTART`，`ordinaryReplayHint` 那处漏了** —— 是新加的 `ui.smoke` 回归先把它抓出来的，不是我自查出来的。

### (B) 天数

| 位置 | 改前 | 改后 |
| --- | --- | --- |
| `game/src/engine.js` 常量 | 硬编码 `60` 散在 `endTurn()` 里 | `export const LAST_DAY = 60`，唯一出处 |
| `game/src/engine.js` `endTurn()` | 绕回第 0 位就 `pushLog('—— 第 N 天 ——')`，**之后**才判 over | `if (g.day <= LAST_DAY) pushLog(...)`：只为真的会打的那一天印 |
| `game/src/engine.js` `displayDay(g)` | — | 唯一派生值：`Math.min(g.day, LAST_DAY)` |
| `game/src/main.js` 顶栏 | `Math.min(g.day, 60)` | `displayDay(g)` |
| `game/src/main.js` 结算原因句 | `g.day - 1` | `displayDay(g)` |

**我的第一版修法是错的，被真浏览器打回来了。** 我让破产收束也 `g.day - 1`，理由是「那一天没走完」。实测反证：破产收在计数器 55、日志尾行「—— 第 55 天 ——」、而顶栏写第 54 天 —— 那正是这一片要灭的「同一个计数器三种写法」，我不能用一个新错去换。改成只对「超过上限」夹取后，两档都是 55/55。

---

## 3. 红臂原文（每条只红自己那一句）

`node game/test/engine.test.mjs`：

```
① 去掉天头封顶（if (g.day <= LAST_DAY) → 无条件印）
FAIL  #4501 B·日志天头永不印出上限之外的那一天
FAIL  #4501 B·结算日与日志天头同源（天数收束 / 破产收束两种）
arm1_rc=1

② displayDay 退化成 return g.day
  ok  #4501 B·日志天头永不印出上限之外的那一天
FAIL  #4501 B·结算日与日志天头同源（天数收束 / 破产收束两种）
      天数收束：屏上第 60 天，不是计数器 61
arm2_rc=1
```

`node game/test/ui.smoke.mjs`：

```
③ 两处方方位词改回写死「上面」
FAIL  #4501 A·结算屏的重开方位词来自布局，不是写死的「上面」
      方位词不许写死「上面」（宽屏在右、窄屏在下），实际：…要换一条路，就按上面的「重开一局 · 同一串骰子」…
arm_rc=1
```

`game/story/verify-readme.py` 的 `.txt` 覆盖（上级批准的那条）：

```
green_rc=0（加 .txt 之前，tracked .txt = 0 个）
塞入含标记的 .txt 后：leak_rc=1
  · 发布内容里出现本机路径：['game/story/_leak_probe.txt: <构建机的家目录标记>']
取回后：rc=0
```

---

## 4. (A) 两种布局下的方位读数（真浏览器，Chrome for Testing 149 的 headless shell，路径见 `game/story/chrome-path.mjs`）

同一产物、同一种子、走到结算屏；`page.html` = `dist` 副本 `8b1d685e…`。

| 视口 | 布局 | 动作条相对 hint | 屏上原话（节选） |
| --- | --- | --- | --- |
| 1280×900 | 两列（侧栏 `left 842` vs 棋盘 `right 810`） | **右侧**（`bar.left 842 ≥ hint.right 810`） | 要换一条路，就按**右侧栏里的**「重开一局 · 同一串骰子」… |
| 360×640 | 一列（`#side` `top 561`，棋盘底 `529`） | **下方**（`bar.top 582 ≥ hint.bottom 233`） | 要换一条路，就按**下方那只**「重开一局 · 同一串骰子」… |

两档都不含「上面」。

**(B) 同一屏的三处天数**：1280×900 与 360×640 都是 `status = 第 55 天 · 本局已结束`、日志尾行 `—— 第 55 天 ——`，一致且不超过上限。

---

## 5. 进程数（实测）

`ps` 按 `/proc/*/cmdline` 实数、排除自己的 `grep`：跑完本片后 **`monopoly12` 目录下 0 个 `chrome-headless-shell` 在跑**；同机上其余 9 个属于 `learn_draw`，我没有碰。槽已释放。

一次事故记在这里，不只写「0 个进程」：探 `narrow-asset-360.py --help` 时它没有参数校验、直接进了 `main()` 去起浏览器，**死在默认 Chrome 路径的 `FileNotFoundError` 上，所以没有真起浏览器**，但在树里留下 `tools/out/`、`tools/p_na_none/`（已删）。现在非预期参数 `exit 2`。

---

## 5.5 推送回执（SSH，fast-forward，未 force）

```
$ git ls-remote git@github.com:ZisIsNotZis/monopoly12.git refs/heads/master   # 推前
b243bb7f9811e5d120e88b1fd7ee315e6e78dfc4	refs/heads/master

$ git push git@github.com:ZisIsNotZis/monopoly12.git HEAD:refs/heads/master
   b243bb7..06de6f0  HEAD -> master
push_rc=0

$ git ls-remote git@github.com:ZisIsNotZis/monopoly12.git refs/heads/master   # 推后
06de6f0cad71d90335ab27d48635cdf9b7f3196f	refs/heads/master
```

代码提交是 `06de6f0`。它与本页的关系：本页是在它之后补推的文档提交，所以上面那个 SHA 与本页的
`HEAD` 不是同一个 —— 要核本页与产物是否一致，自己 `git ls-remote` 再 `git cat-file -p` 即可。

---

## 6. 重跑了什么（先纠正我自己一个错）

**我上一版写「四份回执的产生脚本都不在树里」，那是错的，而且错因可复现。** 那次判断用的是
`grep -r`，它撞上我自己设的 120s 硬超时被 SIGKILL 掉了 —— 一个被杀掉的搜索返回空，不等于东西不存在。
**判「树里没有 X」只能在 `git ls-files` 的全量清单上判**（`.txt` 扫描那条缺口也是同一个道理）。

实际上：`game/story/road-response-replay.mjs` 是 tracked 且未修改的，三份回执的 README 里
本来就写着带 `cmp` 的复现命令。所以 **四份全部重跑**，产物只落 `$TMPDIR`，树里字节未改。

### 6.1 实际命令原文与 rc

```
$ git ls-files game/story/road-response-replay.mjs
game/story/road-response-replay.mjs
$ git status --porcelain -- game/story/road-response-replay.mjs
(空 ⇒ 未修改)

# ① road-land（road-land/README.md:46-52 那条）
$ ROAD_STORY=land ROAD_REPORT=summary node game/story/road-response-replay.mjs > "$TMPDIR/replay.json"
rc=0   (6474 B, stderr 为空)

# ② repair-ledger（repair-ledger/README.md:175-181 那条）
$ ROAD_STORY=repair-ledger node game/story/road-response-replay.mjs > "$TMPDIR/replay.json"
rc=0   (3682 B)

# ③ 默认 summary（road-response.md:39 那条）
$ ROAD_REPORT=summary node game/story/road-response-replay.mjs game/dist/monopoly12.html "$TMPDIR" > "$TMPDIR/replay.json"
rc=0   (7151 B)

# ④ road-land/ordinary（ordinary-route.mjs 头注释那条；要显式给 outDir 才写盘）
$ node game/story/ordinary-route.mjs game/story/road-land/ordinary
rc=0
```

### 6.2 逐字段比对：每份只有 `artifact` 两格不同

不是 `cmp` 全等 —— `artifact` 行必然变。判据是**除 artifact 外逐字段相等**：

```
① land            field diffs=2   非 artifact 差=0
② repair-ledger   field diffs=2   非 artifact 差=0
③ swap-summary vs road-swap/replay.json        total=2  非 artifact 差=0
③ swap-summary vs road-land/north-replay.json  total=2  非 artifact 差=0
```

`views` / `pass` / `taps` / 账本行 / `reopenedSameOpening` 全部逐字相同。

### 6.3 `north-replay.json` 由哪条命令产生（上级点名要查清的那个）

**它不是第四件独立证据，也不是 `road-swap/replay.json` 的字节副本**（`cmp` 在第 4 行就不同）。
它的形状是 `views.{desktop,compact,mobile}.{dig,keep}` —— 与 `road-swap/replay.json` **同形**，
而与 `road-land/replay.json`（`{develop,leave,repair}` 三臂、两档）不同。
逐字段比的结果：**默认 summary 那条命令（上面 ③）产生的回执，与 `north-replay.json`
除 artifact 外逐字段相同**。所以它跟 `road-swap/replay.json` 是同一支探针、同一个默认互换故事，
按故事归档时落在了 `road-land/` 下 —— **归档位置的问题，不是第四件证据**。

顺带一条实测到的旧不一致：`road-swap/replay.json` 的 artifact 是 `447,830 B / 339392c1…`，
另外三份是 `462,552 B / 0c9ab407…` —— 说明它们**不是同一时间**重钉的。本片没有改它们的字节。

### 6.4 四份 artifact 旧 → 新

| 回执 | 树里（旧） | 本次重跑产物 |
| --- | --- | --- |
| `road-land/replay.json` | 462,552 B / `0c9ab407…` | 467,788 B / `8b1d685e…` |
| `road-land/north-replay.json` | 462,552 B / `0c9ab407…` | 467,788 B / `8b1d685e…` |
| `repair-ledger/final-closure.json` | 462,552 B / `0c9ab407…` | 467,788 B / `8b1d685e…` |
| `road-swap/replay.json`（参照） | 447,830 B / `339392c1…` | 467,788 B / `8b1d685e…` |
| `road-land/ordinary/` | 戳 `0c9ab407…` | **已带新戳入树**（边界允许） |

### 6.5 哪些留在旧件、为什么

本片边界是「四份历史回执的既有字节不改」，所以前三份**树里仍是旧字节**，checker 用**字面常量**
钉它们自己的身份（`HISTORICAL_ARTIFACT = {'bytes': 462552, 'sha256': '0c9ab407…'}`），
与 `verify-readme.py:65-72` 对 `blind-replay/final/artifact.sha256` 是同一形态。
`road-land/ordinary/` 没有这条边界（它本来就是「认当前 dist」那条通道），所以它**带新戳入了树**。

checker 每次运行都把这个状态**印出来**，不让一份全绿的检查暗示前三份认当前 dist：

```
NOTE: 当前 dist = 8b1d685eea9a…（467788 B）。
  已对本版重跑（产物落 $TMPDIR）且逐字段相同的：
    road-land/replay.json / road-land/north-replay.json / repair-ledger/final-closure.json —— 只 artifact 两格不同
    road-land/ordinary/combined.json —— 已带新 artifact 入树
  上面前三份**树里仍是旧字节**（本片边界：不改历史回执）；它们的现状是「字段对得上本版、戳是旧的」。
  不是本版证据的：blind-replay/final/artifact.sha256 —— 它认它自己那一版，重跑只证明那道题保留，不是一次新的盲测
```

### 6.6 两个红臂（原文）

```
① 把字面历史值改错一位（462552 → 462553）
README CLAIMS: FAIL (3)
  · swap/repair replay still carries its recorded release stamp:
      evidence says {'bytes': 462552, …}, expects {'bytes': 462553, …}
  · three-way gap replay still carries its recorded release stamp: …
  · repair ledger replay still carries its recorded release stamp: …
arm1_rc=1

② 把某格 views 人为改一个数（desktop/develop/rent 282 → 283）
README CLAIMS: FAIL (1)
  · desktop gap rent: evidence says {'develop': 283, 'repair': 0, 'leave': 0},
      expects {'develop': 282, 'repair': 0, 'leave': 0}
arm2_rc=1
```

两条红在**不同断言**上：① 钉「这份是不是它自己那一版」，② 钉「这条路线与它算出来的账」。

### 6.7 仍未重跑

1. **没有重招盲玩者**。第 2 位读的还是改前那版；本版结算屏没被任何未受引导的读者读过（见 §1、§7）。
2. **`blind-replay/final/artifact.sha256` 是它自己那一版** —— 那不是能靠重跑更新的一次盲测。
3. **`walk.json` 与 14 张截图是 `1dfecf7` 的历史基线，未重跑** —— 见 §8。
4. **没有重跑旧盲玩记录**（`round5-*`、`.read-4443/*`）。
5. **`ledger-4395-probe` 未重跑**：本片没改它量的那几支。---

## 7. 这一片之后，结算屏能声称什么、不能声称什么

**能声称**：
- 结算屏不再给方向建议（三选一常量早已删除，本片未回退它）。
- 结算屏的分位词与布局同源，两档实测都指对；桩环境里不编方位词。
- 顶栏、结算原因句、日志天头三处天数同源，且不超过上限；有两条会真红的回归。
- 结算屏上的资产构成仍可逐项对账（`#4465` 的侧栏常驻行，未改动）。

**不能声称**：
- 不能说「结算屏已经过读屏验证」——**读完结算屏的那位读的是改前那版**，本版结算屏还没有第二个独立读者。
- 不能说「重开就能知道该改哪一手」：结算屏明确不替玩家选路，也不并列两次的账（第 2 位读者的原话「只保证我能重来，不保证我知道该改哪一手」仍然成立）。
- 不能说「四份 replay 回执都是本版的证据」：四份**都重跑过且逐字段相同**，但前三份**树里仍是旧字节**（本片边界），它们的「本版身份」只在 `$TMPDIR` 里验过、没有入树；只有 `road-land/ordinary` 带了新戳入树。

---

## 8. `steps.mjs` 会直接覆盖历史基线（给下一个读者的警告）

`game/README.md` 里那句「重跑故事会让 `verify-readme.py` 先红」**不是安全提示**：
`node game/story/steps.mjs <宽> 1` 跑的当下就会把 `game/story/walk.json`、
`game/story/390x844-seed1.json`、`game/story/1280x900-seed1.json` 与 **14 张** `game/story/shots/*.png`
覆盖成**当前 dist** 的读数。而 `walk.json` 是 **`1dfecf7` 的历史基线**
（`verify-readme.py` 的注释原话：`# published 1dfecf7, not the current HTML`），
`README.md` 引的 `scrollMax` 七档、格中心、`547.5 / 81%` 等数字都出自它。

我这片踩了：为了重钉证据跑了一次 `steps.mjs`，结果它改了 14 个文件。
已 `git checkout -- game/story/walk.json game/story/390x844-seed1.json game/story/1280x900-seed1.json game/story/shots/`
全部还原，历史基线未变。**还原得对，但这不该靠人记得**：下一个读者会重踩。

如果你真的想拿当前 dist 重测那一批数字，正确做法是**另建一份副本或另开工作树**，
再把需要改的引用逐处改准，而不是原地覆盖基线后再把 README 跟着改。
