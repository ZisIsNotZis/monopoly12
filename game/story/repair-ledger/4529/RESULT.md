# #4529：三个门各自红着，README 首页那句是假的

三件都是上一片（#4529 前身的那一次交付 `e5a2bc7`）**发现但没被授权修**的东西。它们的共同形态不是「代码坏了」，而是**读的人照着文档做，做不出来**。本页按片分开：改前读数 → 改了什么 → 改后读数 → 这个门现在能声称什么。

所有读数都取自 `git archive <ref> | tar -x` 的干净导出，不以工作树为准。基线导出：`e5a2bc7`。

---

## 0. 先看三个数

| 门 | 改前（`e5a2bc7` 干净导出） | 改后（同法复验） |
| --- | --- | --- |
| `game/story/verify-cites.py` | **rc=1**，14 条红 | **rc=0**，34 块 / 34 条引用全中 |
| `game/story/teeth-readme.py` | **rc=1**，控制组就红了：`FileNotFoundError`，**45 个变异一个都没执行** | **rc=1→rc=0**：47/47 各红自己那一句，控制组绿，且自报 `47/47 executed` |
| 根 `README.md:644` 那句「逐字节相同」 | 抄的是 `cd985ee` 那版的 **447,830 B**，盘上是 **467,788 B** —— 对复现者是假的，且没有门在管 | 不再抄字节数，指名唯一出处；新加的两条判据各带一个变异 |

---

## 1. 片一：`verify-cites.py`（真产品红）

### 1.1 14 条红分成两类，处理方式不同

判据本身没动：「原文在文件里只出现一次 + 就在本页印的那个行号上 + 落在范围内」三条照旧，也没靠全局调行号刷绿。

**(a) 纯行号漂移（12 条）** —— 原文还在文件里，只是被前面的改动推走了。把 README 印的行号与表里的键改准：

| 引用 | 旧 | 新 | 为什么推走 |
| --- | --- | --- | --- |
| `game/README.md:91-101` | 91 | 93-103 | `game/README.md` 前面加了段落 |
| `game/README.md:96-97` | 96 | 98-99 | 同上 |
| `game/README.md:98` | 98 | 100 | 同上 |
| `engine.js:466` | 466 | 488 | `#1784` 抵押条件与注释 |
| `engine.js:491-492` | 491 | 513-514 | 抵押块前置说明扩写 |
| `engine.js:508` | 508 | 530 | 同段下移 |
| `engine.js:526` | 526 | 548 | 同上 |
| `engine.js:570` | 570 | 592 | 维持费块说明扩写 |
| `engine.js:582-586` | 582 | 604-608 | 同上 |
| `engine.js:1568-1569` | 1568 | 1590-1591 | `endTurn()` 之前长出新函数 |
| `main.js:1104-1112` | 1104 | 1106-1109 | 估收那段的上下几行变了 |
| `main.js:1219-1223` | 1219 | 1219-1224 | 关键行 `el.title = ...KIND_NAME...` 落到 1224，范围扩一格 |
| `main.js:1561-1564` | 1561 | 1565-1568 | 日志窗那段注释变长 |

> 表里列 13 行是因为 `engine.js:491-492`、`:508`、`:526` 是同一条 README 句子里的三个反引号片段（一个表项键 + 两个裸 `:NN`），共 12 个引用被这一类修好；第 13 个（`main.js:1561-1564`）在同一次里一起改。

**(b) 引用指向的原文已经不存在（1 条）** —— `main.js:1442-1445` 钉的是

```
? `第 ${Math.min(g.day, 60)} 天 · 本局已结束
```

这句话在 `#4501 B` 里被删掉，改成了走 `displayDay()`。**改行号救不回来**：文件里已经没有这串字。所以这一条按「重新选一条能承担同一语义的关键行」处理：

- 新锚：`main.js:1445-1447`，关键行 1447 = `const shownDay = displayDay(g);`
- 语义没变：顶栏那个「第几天」必须是封顶后的派生值，不允许各处自写 `g.day`
- 表里写了原因（两行注释），README 正文 §4 的删除线那一段也补了一句「这条引用随这次改动换了锚」，写明**为什么不能只是改行号**。

**为什么不直接删掉这条引用**：正文里那一段（终局顶栏 60 / 引擎 61）是 #4501 结清的缺陷记录，删掉引用会让「当时那个 bug 长什么样」失去可核对的锚；而给「删除引用」补一条牙得先改 `verify-readme.py` 里钉 34 条的那个数，代价更大、收益更小。

### 1.2 完成标准的两半边

- 干净导出里 `verify-cites.py` **rc=0**：`README CITATIONS: PASS (34 cited blocks, 34 citations; each key line unique, on the cited line, inside its range)`
- `teeth-cites.py` **仍全红臂真红**：`TEETH: PASS (4 mutations, each reds only its own reason)`，其中包括「行号差 1」「新增引用无条目」「删掉引用留空条目」「范围收窄」四条，每条的失败原文都指名它自己那一条。

---

## 2. 片二：`teeth-readme.py` 自己跑死了

### 2.1 病

`fresh()` 只把 `road-swap/` 拷进临时树，而 `verify-readme.py` 现在读 `road-land/ordinary/artifact.sha256`。于是**控制组**（未改动的副本）先死在 `FileNotFoundError`，`main()` 直接 `return 1`——45 个变异**一个都没执行**，而输出长得像「这套牙红了」。

改前实测（干净导出）：

```
TEETH: 45 cases against game/story/verify-readme.py
CONTROL FAILED (pristine copy is already red):
Traceback (most recent call last):
  File ".../game/story/verify-readme.py", line 73, in <module>
    with open(os.path.join(_rerun, 'artifact.sha256'), encoding='utf-8') as _stamp:
FileNotFoundError: .../m12teeth-XXXX/road-land/ordinary/artifact.sha256
```

**这个病比那 14 条红更值得防**：一个自检脚本出错，读起来像「没什么可看」。

### 2.2 修法（三条，缺一不可）

1. **拷全被读的路径**。`READ_DIRS = ('road-land', 'repair-ledger', 'road-swap')`，`fresh()` 逐个 `copytree`。列表旁边的注释写明每一项为什么在这（哪份回执、哪个变异用它），不是「反正整目录拷一遍」——story 目录 17 MB，多数是截图。
2. **列表不能静默腐坏**：`main()` 开头断言 `READ_DIRS` 里每个目录都真的在树里；不在就 `AssertionError`，不是悄悄跳过。
3. **执行数必须等于声明数**：`executed` 逐条记账，跑完对不上就 `TEETH: FAIL -- only N of M cases executed; missing: [...]` 并 **rc=1**。这条是给「以后又有人加一道门、又忘了拷一个目录」准备的。

### 2.3 修完之后暴出来的第二个病：三个变异在打空气

拷全之后 45 条里 **M46 / M47 / M48 三条 `rc=0`**（不是红、也不是崩，是「变异了但没有任何东西变红」）。原因：这三条的路径还指着 `road-swap/`，而 `verify-readme.py` 自从回执搬到 `road-land/` 之后就不读 `road-swap/` 了。

**这比「弱变异」更糟**：它不是没测到，是**报了相反的结果**——一份「通过」的输出，指向一份没人读的文件。

修法：三条一起改指 `road-land/` 的真回执（`north-replay.json` 的 `artifact`、`ordinary/artifact.sha256`、`ordinary/combined.json` 的 `taps`），并写清为什么搬。**M48 的期望串还是错的**（写的是 `ordinary replay route or settlement receipt changed`，检查器实际印的是 `ordinary replay route changed`）—— 那是把期望当成了事实，第一次跑就红在这一条上，改的是期望不是检查器。

### 2.4 改后读数与两条负对照

```
TEETH: 47 cases against game/story/verify-readme.py
  control  pristine copy → rc=0
  ... 47 行 ok ...
TEETH: PASS (47/47 cases red on the thing they broke, control green; 47/47 executed)
```

**负对照 A（把「拷全」退回去）**：把 `READ_DIRS` 改回 `('road-swap',)` 再跑 —— `CONTROL FAILED` + 同样的 `FileNotFoundError`，rc=1。即「病还在时，这套牙自己会说是它自己病了」，而不是像改前那样把 45 个变异折成一行 `TEETH: FAIL`。

**负对照 B（少跑一条）**：把 `CASES` 的最后一条从循环里摘掉再跑 ——

```
TEETH: FAIL -- only 46 of 47 cases executed; missing: ['M45 the consequence spread collapses to zero everywhere']
rc=1
```

即「执行数 == 声明数」这条自检本身有牙。

### 2.5 这条路径现在能声称什么

- 能：`teeth-readme.py` 的**每一条**变异都真的跑过，且每一条红的都是它自己那句话；控制组绿；实际执行数等于声明数。
- 不能：不能说「这套牙覆盖了 `verify-readme.py` 的每一句判据」。它覆盖的是 47 个具名缺陷，**没变异过的判据仍然没有反证**（这条边界改了之前就存在，本片没有缩小它）。

---

## 3. 片三：`README.md:644`

### 3.1 病

原句：

> 当前版本干净检出可复建出**逐字节相同的 447,830 B / `339392c1…`**（`check_dist` 判的就是这一件事）。

盘上 dist 是 **467,788 B / `8b1d685e…`**。`git log -S'447,830' -- README.md` 显示这串字从 `cd985ee` 进来后，**四次重建都没动过**。

为什么一直没红：`check_dist.mjs` 只比「新构建 vs 盘上」（`bytes.same`），从不读一句话；`verify-readme.py` 的 dist 断言（`LIVE_DIST`）打的是 `game/README.md` 的「当前双击件」行，不是根页这一句。**所以绿门从来不覆盖它**。

### 3.2 改法（选 B：不点名字节数，指名出处）

改成：

> 当前版本干净检出可复建出**逐字节相同的一份单页**；它的字节数与 SHA-256 只在 `game/README.md` 的当前产物身份行 写一份，本页不重抄……（并写明：原来抄的是 `cd985ee` 那一版的 447,830 B，四个构建之后仍没人红）

**为什么选 B 不选 A（把数字改成 467,788）**：A 只是把「今天这个数」抄第二遍。`verify-readme.py` 已经把 `game/README.md` 的字节数与两个源文件 sha 都钉在 `LIVE_DIST` 上，再加一份就是**同一事实的第三个副本**——而这次的事故正是「副本各自过期」。写一次、指名它，是唯一不会重演的形状。

### 3.3 牙（不新增 checker，加在已有的那家子）

加在 `verify-readme.py` 里两条判据，**方向相反**，谁也吃不掉谁：

1. **否定**：根页不许出现「字节数 + 64 位十六进制」这种当前产物身份对 —— `**([\d,]+) B** / `([0-9a-f]{64})``。历史回执 `1dfecf7` 的那一句豁免（它自己写了版本号，不会被误读成当前构建）。
2. **肯定**：根页必须指名 `game/README.md` 的当前产物身份行 —— 光删不写，读者就不知道去哪看。

对应两个变异（`teeth-readme.py`）：

- **M49** 把当前 dist 的字节数与 sha 抄回根页 → 红在「byte count + sha256」。健康值从盘上现读、不写死（写死就会像 M1 那样在 dist 重建后变成空操作）。
- **M50** 把「`game/README.md` 的当前产物身份行」这个指路句改掉 → 红在「artifact identity is written」。

因为加了两条变异，根页印的「45 个变异」也跟着改成 **47**；那个数由 `verify-readme.py` 从 `teeth-readme.py` 里静态数 `@case(...)` 得到，不是手抄（本次实测：改完代码没改文档时它先红，红在 `README does not say teeth-readme has 47 variants`）。

### 3.4 这条路径现在能声称什么

- 能：根页不再有第二份产物身份；如果哪天有人又抄一遍，M49 会红；如果指路句被删，M50 会红。**「复建 == 盘上」这个事实本身**仍然由 `check_dist.mjs` 的重建字节比对保证（本片在干净导出里跑过，rc=0）。
- 不能：不能声称「根页所有数字都被钉住了」。本片只钉了这一句；其余数字由各自的门管（`verify-readme.py` 钉的是浏览器读数与自检计数）。

---

## 4. 改动清单

| 文件 | 改了什么 |
| --- | --- |
| `README.md` | 13 处 `path:line` 引用改准（片一 a）；§4 那句删除线引用换锚 + 一句为什么（片一 b）；`teeth-readme` 的变异数 45→47（两处）；644 那句改写成「指名出处」 |
| `game/story/verify-cites.py` | 表里 13 个键 + 关键行改准；`main.js:1442-1445` 换成 `1445-1447` 并在表里写明换锚原因 |
| `game/story/teeth-readme.py` | `READ_DIRS` + `fresh()` 拷全；`main()` 加「目录在树里」「执行数 == 声明数」两条自检；M46-M48 改指 `road-land/`（M48 期望串改正）；新增 M49 / M50；文档串同步 |
| `game/story/verify-readme.py` | 新增根页两条判据（否定 + 肯定），就在「历史 WALK 身份」那条之后 |

**没动的**：`steps.mjs`、任何回执 JSON、`walk.json`、`dial.json`、其他人的 ` M`。`game/dist/` 未重建（字节不变，`check_dist` 在干净导出里 rc=0）。

---

## 5. 复验怎么自己跑

```sh
W=$(mktemp -d) && git archive HEAD | tar -x -C "$W" && cd "$W"
python3 game/story/verify-cites.py   # rc=0，34 块 / 34 条
python3 game/story/teeth-cites.py    # rc=0，4/4
python3 game/story/verify-readme.py  # rc=0，14 步 / 25 条断言
python3 game/story/teeth-readme.py   # rc=0，47/47 + 47/47 executed（约 2 分钟）
node game/tools/check_dist.mjs       # rc=0，重建 == 盘上
```

`teeth-readme.py` 从约 1 秒变成约 2 分钟：原因是 `fresh()` 现在每个用例都要拷 `road-land/` / `repair-ledger/` / `road-swap/` 三棵子树。根页那行注释已按实测更新。
