# 4625 · 索引 pin 落后于本仓 HEAD（`04cba6f` → `01c0c8b`）

`63660a0` 把 monopoly12 那一行的 ① 改对了（数字换成 `634..699` / `887..953`、
「未重测」换成「已重测」、点明 `658/822` 无出处）。**但那一行的 pin 还是 `04cba6f`**
（`git ls-files --stage monopoly12` = `160000 04cba6f…`，与行内 `tree/04cba6f…` 一致，
所以那条测试是绿的 —— 它只核「pin 与 gitlink 一致」，不核 pin 是否落后）。

后果：读者从索引点进 `blind-read-4443/RESULT.md` 时，看到的是**没有那条勘误的版本**
（`git show 04cba6f:…/RESULT.md | grep 勘误` → 0），而索引正文刚刚让人去看勘误；
同时读不到 `narrow-asset-360.py` 的那些修正（有牙的负控、`--viewport`、忽略的落盘目录）。
这不是「文档写错了」，是**索引指向的字节比索引自己的叙述旧**。

## 改法（两处必须同时动，否则先红的是 gitlink 测试）

1. `PROJECTS.md` 那行：`[04cba6f](https://github.com/ZisIsNotZis/monopoly12/tree/04cba6fadb8d53dd59f25a319ad24362d7b79dcd)`
   → `[01c0c8b](https://github.com/ZisIsNotZis/monopoly12/tree/01c0c8ba19d8eaa9bd708a73499c415ca8f8b2c7)`
2. `git -C monopoly12 checkout 01c0c8b`（或 `git submodule update` 后让 gitlink 跟上），
   然后 `git add PROJECTS.md monopoly12` —— **`git add` 必须带上那个子模块路径**，
   否则只改了文字、gitlink 还停在 `04cba6f`，测试会点名不一致。

改完请跑 **`python3 -m unittest tests.test_project_index`**（当前 `OK (skipped=1)`，改后仍应 OK）。
注意**不要**用 `python3 tests/test_project_index.py`：那个文件没有 `unittest.main()`，
那样调用一条测试都不跑、永远 rc=0 —— 见同目录 [INDEX-GATE-NOTE.md](INDEX-GATE-NOTE.md) 第 1 条。

## 我核过的事实

- 远端 `master` = `01c0c8ba19d8eaa9bd708a73499c415ca8f8b2c7`（`git ls-remote` 原文），
  与本地 HEAD 逐位相同；索引 gitlink 是 `04cba6fadb8d53dd59f25a319ad24362d7b79dcd`。
- `01c0c8b` 是 `04cba6f` 的**单亲快进**后代，只动 4 个文件（判据/文档，无产品、无 dist、无测试）。
- `01c0c8b` 的五门我都在 `git archive 01c0c8b` 的干净树里跑过、全 rc=0：
  `verify-readme` 14 步 25 断言、`verify-cites` 34/34、`teeth-cites` 4 个变异、
  `teeth-readme` 49/49（49 个都已执行）、`check_dist` 同源。

## 这不是新的开放项

①② 两条仍原样开着；本文件只关于「索引 pin 比索引正文旧」这一处可机械核对的不一致。
