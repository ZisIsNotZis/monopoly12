# W0.2 源切片 · 操作规则（worker 必读）

**一个 worker 只处理一个 stem（一个源文件）。** 你的 dispatch 会告诉你 stem 是哪个。

## 你在做什么

把 `docs/migrating/` 里的一个旧文件，按 META 的要素切成可独立派发的切片，放在
`docs/migrating/_split/<stem>/<slot>.md`。**切片正文是原文照搬，一字不改**：不加标题、
不总结、不删空行、不重排表格、不改链接（哪怕链接已失效）、不改标点。你只加 front-matter。

切分边界（哪个标题到哪个标题）已经由 manager 定好，写在
`docs/migrating/_split/_plan/<stem>.tsv` 里：

```
slot    start  end   title  element  out  level  must_note  absorbed_parent
```

- `start`/`end` 是源文件的 1 基行号，区间半开 `[start, end)`；正文 = 源文件这一段字符。
- `element` / `out` / `level` 是定好的，**照抄，不许改**。`out` 为 `?` 表示两个候选家都不确定。
- `must_note` 非空时，`note` 必须原样写这句话（待定切片都这样）。
- `absorbed_parent` 非空表示这段正文开头含着上级标题（如 `## 交互`），照搬即可，
  并在 `note` 里说明一句“含上级 ## 交互”。

## 你的产出

1. `docs/migrating/_split/_plan/<stem>.meta.json`：**覆盖 TSV 里每一个 slot**，形如

   ```json
   {"01-形态.md": {"face": ["A5", "B6", "B2"], "note": "桌面形态：全屏近方形棋盘 + 桌沿 HUD + 抽屉"}}
   ```

2. 跑工具生成切片：

   ```bash
   python3 docs/migrating/_split/_plan/split.py build <stem>
   ```

   （工具按 TSV 的字符区间取正文，拼 front-matter，写 `_split/<stem>/<slot>.md`。）

3. 自检到 exit 0：

   ```bash
   python3 docs/migrating/_split/_plan/split.py check <stem>
   ```

   `bytes_ok=True` 表示**把全部切片去掉 front-matter 拼起来 == 原文件逐字节相等**。
   不通过就修 `meta.json`（或检查 TSV 是否和你的判断冲突 → 报给 manager，别自己改 TSV）。

4. 全片通过后删除源文件（`git rm` 不必，直接 `rm` 即可；**不许 commit**）。

## face 怎么填

- 只有一个来源：`docs/META.md` 的「面：5 组 21 个」表，编号 `A1–A6 / B1–B8 / C1–C3 / D1–D3 / E1`。
- 判据是「**这一段正文真正回答了哪些面**」，不是把该种类允许的格子全抄一遍。3–6 个最常见。
- **该种类在这一面是 `－` 的格子绝不能写**（例如 物 没有 A5/A6/B3；流 没有 A4/B6/B7；
  屏 没有 A1/A2/A4；声 没有 A1/A2/A5/A6/B1/B3/B7/B8）。工具会拒绝并报错。
- `element` 以 `基座.` 开头的（判据 / 世界 / 身份与差异 / 玩法语法 / 风格）不按单一种类算，
  挑这段正文真正回答的面即可，同样不许写不沾边的面。
- 面名必须写成 `face: [A1, B7]` 形式（工具自动生成，你不用管格式）。

## note 怎么写

一句话，说「这一段是什么」，用中文，单行，不超过 40 字，不加句号结尾也可以。
写事实（“热座交接的遮屏与不可跳过的确认”），不写评价（“很好的设计”）。

## 禁止

- 改 `docs/META.md`、`docs/MILESTONE.md`、`docs/INDEX.md`，或任何 canonical 文件
  （`docs/PRODUCT.md`、`docs/USECASE.md`、`docs/REQUIREMENT/*.md` 一个都不许建、不许写）。
- 改别人的 `<stem>.tsv` / `<stem>.meta.json` / 别的 `_split/<stem>/` 目录。
- 合并、改写、润色、补写、删减正文。正文只能来自源文件的字符区间。
- `git commit`、`git add`、改 `_plan/split.py`。

## 交回来的报告（一次说清，不要中途播报）

- stem、切片数、`check` 的字节对照结果（`bytes_ok`、字符数/字节数的源 vs 切片总和）
- `out=?` 的 slot 清单
- 你自己对边界或 element 有异议的地方（有就一行一条，没有就写“无”）
- 源文件已删 / 未删
