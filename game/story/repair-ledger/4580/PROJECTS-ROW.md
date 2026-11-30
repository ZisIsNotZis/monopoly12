# 4580 · 索引改稿（目标在 `docs/PROJECTS-DETAIL.md:13/15`，索引行 `PROJECTS.md:46`）

上一版我说「本机无 `chrome-headless-shell`，没跑那个探针」——**那句话作废**。本机有两个同版
Chrome for Testing 149 的 headless shell（一个在 `~/.cache/` 下的动画工具链缓存里，一个在
另一个同类缓存目录里），我这一轮用它把 360×640 真的量了。下面是重写后的改稿。

> 注：本文件会被发布扫描（`verify-readme.py` 扫 `git ls-files` 里的 `.md`），所以**不写任何
> 本机绝对路径**——第一版就写了，跟踪它的那一刻就会 `rc=1`。

先说结论：① **性质不变**（资产行仍在折线以下，仍是开放项、仍不为收口而动），
但**两个具体数字变了**，而且我还查出一个同页的负控是空转。三者都在本仓内，我已按下面的
做法改好了本仓文件（**`PROJECTS.md` 我一个字节都没动**）。

---

## §1 请在 `docs/PROJECTS-DETAIL.md` 的 monopoly12「**下一步**」段做这一处替换

**删**（逐字，`count==1`，脚本已数过）：

```
，量于 `4f3095e` 那一版（该页只写「本片没有动它」、未记产物哈希；`4f3095e` 的产物是 `0c9ab407…`/462,552 B），**当前 467,788 B 那版未重测**；
```

**换成**：

```
，**已于 2026-12-01 重测**（树里那份探针 `narrow-asset-360.py` 跑在当前 467,788 B / `8b1d685e…` 上，读数 `634..699` / `887..953`；与 `4f3095e`（`0c9ab407…`/462,552 B）的两张首屏截图**逐字节相同**（`8626a56e…` / `ddcb466c…`）⇒ 这一片之后 360 首屏没变）。**该页写的 `658/822` 无出处**（`git grep 658` 全树只命中那一行，同一晚的元素图是 `634..699` / `887..953`），结论同向但数字别再引用；
```

同一行再改一处（`count==1`）：

- **删**：`第 1 天 y=658、第 3 天 y=822` → **换成**：`第 1 天 y=634..699、第 3 天 y=887..953`

`② 新版结算屏没有第二个未受引导的读者` 与 `game/story/repair-ledger/4501/RESULT.md:241-256`
的 §7 **一字不动**；任何绿门不得暗示它已被读者验过。这一条我本轮**碰都没碰**。

另：`PROJECTS.md:46` 与 `docs/PROJECTS-DETAIL.md:13` 里那句「**本格**写…**右格**写…」仍指着一张
已经不存在的两列表格（上游 `fab9cd6` 只补了 `#agentworld` 空锚与一条链接测试，没动这句）。
建议详情节改成「本节写已核对的范围与边界，下一步写仍未到的两处」，索引行那半句直接删。

## §2 本轮实测（都可重跑，命令在 §6）

| 构建 | 字节 | SHA-256 | 第 1 天 `#asset-math` | 第 3 天 |
| --- | --- | --- | --- | --- |
| 当前 HEAD `04cba6f` | 467,788 | `8b1d685e…` | `634..699` | `887..953` |
| `4f3095e` | 462,552 | `0c9ab407…` | `634..699` | `887..953` |

- 两张 360×640 首屏截图在两版之间**逐字节相同** ⇒ 这一片之后那一屏没有任何像素变化。
- `4f3095e` 之前那版（455,564 B / `3c3a4894…`）里**根本没有 `#asset-math`**，所以那对数不可能出自它。
- 我上一版说过「y=658/822 不在 `4f3095e` 产物上」——那个断言方向是对的，但我当时的理由写错了；
  准确的说法是：**这两个数在任何一次测量里都没出现过**，与哪一版无关。

## §3 顺带查出的三件（同一支探针；三件我本轮都已在**本仓**改掉，未推）

1. **`unpin` 负控是空转，而它原来会「PASS」。** 它 `document.querySelector('#side .card').appendChild(el)`，
   而 `#asset-math` **本来就是那个 card 的最后一个元素子节点**（`index.html:82`，其父 `.card` 有 3 个子节点、
   它排 index 2；`style.css` 里没有任何 `order:` 规则）。实测：变异前后**父链、兄弟下标、盒子全同**；
   在判据本来是绿的 1280×900 上跑它，**仍然绿**。它原来的「PASS」只是因为 360×640 那屏**本来就红**
   ——空转的变异把基线红当成了自己的红。
   **改法**：加 `--viewport`（同一套判据，「折线」随视口高走）；每个负控**先跑健康臂**，只有产生健康臂
   **没有**的失败才算红；`unpin` 保留为墓碑并自报「没有牙」；新增 `drop`（在侧栏上方插 320 px，
   只改位置不改文字）——实测 1280×900 **绿→红**（`196` → `1001/1146`），360×640 也新增失败（`699→1037`、`953→1291`）。
   变异只在读数前后应用、随后撤销：留在原地会改变路线（第 3 天读成 12,000 而不是 12,600），两臂就不是同一局了。
2. **文件头的预登记日期自相矛盾。** `narrow-asset-360.py:22` 原写「recorded 2026-12-01」，
   而它入树的提交 `633cc42` 是 **2026-11-30 23:02 +0800**、提交信息明写「It has not been run against a browser yet」。
   数字是对的（重跑一致），错的是「本文件跑出来的」这个归属。**改法**：文件头改成带日期的勘误，并写明
   **覆盖边界** —— 在 360×640 上这条判据本来就红，**任何**负控都无法在这一档演示「有牙」，要在绿的那一档跑。
3. **默认落盘目录其实没被忽略。** 原默认 `OUT=out/` + profile `p_na_*/` 都在 `tools/` 下、`git check-ignore` 都不是忽略项
   （实测 `git status` 会列出来，`4501/RESULT.md:103` 记的正是这次事故），而 docstring 与
   `tools/README.md` 都写「不进库」。**改法**：默认改成仓库根 `.tmp/narrow-asset-360/`（被 `/.tmp/` 忽略），
   并实测跑完 `git status` 只剩我这三个改动。

## §4 我改了哪些本仓文件（未提交、未推）

- `game/story/repair-ledger/blind-read-4443/tools/narrow-asset-360.py`（负控有牙 + `--viewport` + 默认落盘 + 日期勘误 + 覆盖边界）
- `game/story/repair-ledger/blind-read-4443/tools/README.md`（探针表补上这一支；落盘说明改成实测过的位置）
- `game/story/repair-ledger/blind-read-4443/RESULT.md`（§5 第 5 条加**带日期的 y 值更正**，原文保留不删）

**没有动**：`PROJECTS.md`、`docs/PROJECTS-DETAIL.md`（那两份是上级的，我只给上面 §1 的改稿）、
`4501/RESULT.md` §7、任何产品代码、dist、`game/test`。

## §5 门

干净导出（`git archive HEAD`）→ 把上面三个文件拷进去 → **五门全绿**：

```
verify-readme  RC=0  PASS (14 steps, 25 probe assertions)
verify-cites   RC=0  PASS (34 cited blocks, 34 citations; …)
teeth-cites    RC=0  TEETH: PASS (4 mutations, each reds only its own reason)
teeth-readme   RC=0  TEETH: PASS (49/49 cases red on the thing they broke, control green; 49/49 executed)
check_dist     RC=0
```

注意：在同一棵**带未跟踪垃圾**的工作树里跑 `teeth-cites` 会 `rc=1`（它 `copytree` 撞到别人留下的
`SingletonLock`），那是环境不是判据 —— 基线在干净导出里是绿的，我用干净导出作准。

## §6 重跑命令

```sh
export CHROME_BIN=/path/to/chrome-headless-shell        # Chrome for Testing 149 的 headless shell
cp game/dist/monopoly12.html game/story/repair-ledger/blind-read-4443/tools/page.html
python3 game/story/repair-ledger/blind-read-4443/tools/narrow-asset-360.py
python3 game/story/repair-ledger/blind-read-4443/tools/narrow-asset-360.py --viewport 1280x900
python3 game/story/repair-ledger/blind-read-4443/tools/narrow-asset-360.py --viewport 1280x900 --mutate drop
python3 game/story/repair-ledger/blind-read-4443/tools/narrow-asset-360.py --mutate unpin   # 应自报「没有牙」，rc=1
```

读数落在 `.tmp/narrow-asset-360/`（被忽略），跑完记得删掉 `tools/page.html`。
