# #4550：改门禁的那条规则上了页，顺带逮住同一个数字的第二份无判据副本

上一片（`e7f57e3`，#4529）交付时，我在**工作记忆**里写了一条陷阱：「`verify-readme.py` 钉着
`verify-cites.py` 的 `TABLE` 长度 == 34、`34 处引用` 这个字面量，及从 `@case(...)` 数出来的
`teeth-readme.py` 用例数 —— **改代码就必须在同一次提交里改页面**，否则先红的是控制轮。」

主人的问题：这句话在**读者能看见的地方**吗？如果没有，补一行。

答案：**没有**。我在根 `README.md`、`game/README.md`、`game/story/repair-ledger/README.md`、
`docs/IMPLEMENTATION.md` 里都搜过「同一次提交 / 一起改 / 一并改」——零命中。`docs/IMPLEMENTATION.md`
的 T12 只讲「计数要改成从被数的文件里读」，没讲「所以加一条就必须同时改页面」。⇒ 补了（§2）。

查证过程中撞到一件更要紧的事，本片一起修了（§1）。

---

## 1. 先看实测：同一个数印两遍，只有一遍有判据

根页把这几个门禁计数各印了**两遍**：

| 数 | 正文那一遍 | 命令块那一遍 |
| --- | --- | --- |
| `teeth-readme.py` 用例数 | `README.md:648` 「它自己的 47 个变异」 | `README.md:637` `# 47 个变异各只红自己那一句` |
| `teeth-cites.py` 变异数 | `README.md:650` 「（4 个变异」 | `README.md:641` `# 4 个变异：……` |

正文那一遍有 `need(...)` 钉着；命令块那一遍**从来没人读**。我在 `e7f57e3` 的干净导出上实测：

| 改哪一处 | 结果 |
| --- | --- |
| 正文 47 → 46 | **rc=1**，`README does not say teeth-readme has 47 variants`（判据真红，控制成立） |
| 命令块 47 → 46 | **rc=0**，`README CLAIMS: PASS (14 steps, 25 probe assertions)` |
| 命令块 `# 4 个变异` → `# 5 个变异` | **rc=0**，`PASS` |

两条命令块变异都是**只改那一行**（`diff` 各一行），正文那一遍原样未动。探针留在
`.tmp/hole-4550/probe.sh`、`probe2.sh`（`.tmp/` 不进库，按约定用完即清）。

**为什么这算真缺陷而不是洁癖**：形状与 `README.md:644` 那句 447,830 B 一模一样 —— 页面上第二份
手工抄来的数，绿门覆盖不到。照本页第 6 组命令跑的人，读到的是「47 个变异」，而 `teeth-readme.py`
若已加到 49 个，那一行就在说反话；反过来，本页把它写成 47 而文件是 47 时，读者也无法从命令块
知道该期待多少。**一个数印两遍、只钉一遍，等于只钉了个样子。**

### 改了什么

`game/story/verify-readme.py` 新增一个小函数与两条断言：

```python
def fence_count(command, actual):
    """命令块里 `# N 个变异` 必须等于那套牙真有的数。"""
    hits = [ln for ln in text.splitlines() if ln.startswith('python3 game/story/' + command)]
    need(len(hits) == 1, ...)                    # 命令必须恰好印一行
    m = re.search(r'# (\d+) 个变异', hits[0]) if hits else None
    need(m is not None, ...)                     # 那一行必须带计数
    if m: need(int(m.group(1)) == actual, ...)   # 计数必须等于真值
fence_count('teeth-readme.py', teeth_cases)
fence_count('teeth-cites.py', cites_cases)
```

真值来自上面已有的 `teeth_cases`（从 `@case(...)` 静态数）与 `cites_cases`（从 `MUT.append` 数），
**不新增任何手抄常量**。

### 带牙

`teeth-readme.py` 新增两条，编号接在 #4529 的 M49/M50 之后：

- **M51**：命令块 `teeth-readme.py` 的用例数减 1 → 红在 `个变异 beside teeth-readme.py`
- **M52**：命令块 `teeth-cites.py` 的变异数加 1 → 红在 `个变异 beside teeth-cites.py`

两个变异体的数都**从临时 README 里现取再 ±1**，与 M12 同一手法（写死会随真值变化变成空操作，
M12 的注释里已记过这个教训）。

| 门 | 改前（`e7f57e3` 干净导出） | 改后（同法复验） |
| --- | --- | --- |
| `verify-readme.py` | rc=0（14 步 / 25 条）—— 但它放过上面两条命令块变异 | rc=0（14 步 / 25 条），且两条命令块变异各自真红 |
| `teeth-readme.py` | rc=0，47/47 executed | **rc=0，49/49 各红自己那一句，49/49 executed** |
| `verify-cites.py` | rc=0，34 / 34 | rc=0，34 / 34（未动） |

命令块里的用例数随之从 47 改成 **49**（`README.md:637`），正文那一遍（`:648`）也改成 49 ——
两遍现在都有判据，改一遍不改另一遍会红。

---

## 2. 那条规则现在在页面上

根 `README.md` 新增一段，紧挨着 `verify-cites.py` 那段（改门禁的人读到那里时正好需要它）：

> **改门禁的人先读这一段。**这一页上有几个数字是**从门禁文件里数出来的**，不是手抄的：引用条数
> （`verify-cites.py` 的 `TABLE`）、`teeth-cites.py` 的变异数、`teeth-readme.py` 的用例数、
> `check_all.py` 跑几个生成器、`main.js` 的行数。所以**加一条引用或一个变异，必须在同一次提交里
> 把本页改到一致**——否则先红的不是新东西，而是控制轮（`teeth-readme.py` 的对照组、
> `verify-readme.py` 的计数断言），报的还是一句看起来像别处坏了的错。反过来说：本页印的这几个数
> **不许手改**，要改就改被数的那个文件，让本页跟着它走。同一个数在本页印了**两遍**的地方
> （命令块里的 `# N 个变异` 与正文里的 `自己的 N 个变异`），两遍都各有一条判据——2026-12-01
> 实测过：只钉正文那一遍时，把命令块那遍改成别的数，`verify-readme.py` 照样 rc=0（#4550）。

三件事在这个仓库里都是有代价的真事，不是提醒：

1. **「先红的是控制轮」**：`teeth-readme.py` 的对照组跑的是真 `verify-readme.py`，所以任何一处
   计数不一致，**第一个红的是控制组**，后面 49 个变异全部标成 `CONTROL FAILED` —— 看起来像
   整套牙坏了，其实只是页面少改了一个数。
2. **「不许手改」**：这五个数都从被数的文件里读，手改页面只会在下一次跑门禁时被改回来（或红）。
3. **「两遍都各有一条判据」**：就是 §1 那件事。

---

## 3. 没做的（刻意）

- **`teeth-dblclick.py` 的两个数（`9 个变异` 与 `10 个用例`）没加判据**。查过：它们**互不矛盾** ——
  9 个变异 + 1 个对照组 = 10 个用例，两个数都对。与 §1 那种「同一个量印两遍、只有一遍有判据」
  不是同一件事，所以不为了统一而硬加一条。
- **没有把 `fence_count` 推广到全部命令块**。只钉了这次实测到会撒谎的两条；其余命令块后面的
  注释是**描述**（「6 个用例：四条典型写法……」）而不是**同一个计数的第二份副本**，硬钉会把
  描述性文字变成必须同步的常量，反而制造新的过期点。
- 没动 `steps.mjs`、任何回执 JSON、`walk.json`、`game/dist/`，也没碰别人未跟踪的 ` M`。

---

## 4. 这一片之后能声称什么

- 能：根页命令块里那两处计数**有了判据**；证法是把它们各改 ±1（M51/M52），各自红自己那一句。
- 能：改门禁的人要在哪一步同时改页面，这句话现在**印在根页上**，不再只在我记忆里。
- 不能：不能说「根页上所有印了两遍的数都钉住了」。这一片只钉了实测会撒谎的那两条；别处若有
  同形的第二份副本而我没量到，它仍然没有判据。
- 不能：不能说 `verify-readme.py` 现在覆盖了它自己的每一条断言 —— `teeth-readme.py` 只有 49 个
  具名缺陷（这条边界 #4529 已写明，本片没有缩小它）。

---

## 5. 复验

```sh
W=$(mktemp -d) && git archive HEAD | tar -x -C "$W" && cd "$W"
python3 game/story/verify-readme.py  # rc=0，14 步 / 25 条
python3 game/story/verify-cites.py   # rc=0，34 / 34
python3 game/story/teeth-readme.py   # rc=0，49/49 各红自己那一句、49/49 executed（约 2 分钟）
```

要自己看 §1 那个洞：把 `README.md:637` 的 `# 49 个变异` 改成 `# 48 个变异`，`verify-readme.py`
现在应当 **rc=1**（改前是 rc=0）。实测原文：`README prints 48 个变异 beside teeth-readme.py, but
the suite has 49`。

---

## 6. 推送回执（SSH，fast-forward，未 force）

```
推前: e7f57e3ac0707e293937707009dc0d709caa3917  refs/heads/master
推后: b5295779e7154522ba2eb337fdda513258c7696d  refs/heads/master
push: e7f57e3..b529577  master -> master
```

本提交只动 4 个文件（`README.md`、`game/story/verify-readme.py`、`game/story/teeth-readme.py`、
本回执）。产品字节未动，可自核：

```sh
git diff --stat e7f57e3 b529577 -- game/src game/dist game/index.html game/style.css game/test   # 空
git ls-remote git@github.com:ZisIsNotZis/monopoly12.git refs/heads/master
```

