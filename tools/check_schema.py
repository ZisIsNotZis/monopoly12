#!/usr/bin/env python3
"""Check every content record's key paths against the §3.2 whitelist.

The whitelist is **parsed from `content-rules.md`**, not copied here: §3.1 is the
field dictionary (its 范围 column says which fields every kind shares), §2 gives
the 14 kinds and their key prefixes, §3.2 gives each kind's 必填增量 / 可填 /
禁填 columns, and the two global rows (rule.axes, board.*) are paragraphs below
that table. A cell token is expanded from the doc — `/` alternatives,
`x.*` subtrees, `隐藏四件套` (§3.3), `其余条件字段`. Parse failure is reported as
「无法解析 §3.2」with the reason; this tool never guesses a whitelist.

Exit codes（与其它检查器同一口径）：0 = 通过（含空树）、1 = 有 FAIL、2 = 白名单读不出来
（那是工具/文档的错误，不是内容缺陷，所以与 1 分开）。

Three judgements, one per disease class (content-rules.md §3.1「无主字段判据」):

1. 用了但不在「必填增量 ∪ 可填」 → FAIL（数据先跑、白名单后补的那三次病：
   地图的 `board`、事件的 `canon.faction`、地点的 `canon.bio`）。
2. 在「禁填」里出现 → FAIL（空值也算出现，§3.2 表头）。
3. 必填增量缺失 → FAIL。

Scope decisions (recorded, not implied):

- **只判叶子键**：`rule` / `canon` / `charm` 这类组前缀是容器，不是字段；它们的
  叶子才进判定。判叶子就等于判「字段」，与 §3.1 的一行一个字段同构。禁填项是例外：
  禁填的组（含空映射）本身即 FAIL，所以 `board: {}` 对非地图也报出来。
- **`versions` 是版本层的信封，不是字段**（§1.2）：角色的字段切成实体层一份、版本层
  各一份，所以版本项的键摊到记录层再判（`charm.play` / `mastery.complexity` 等）。
  `versions` 这个容器键本身不判——§3.1 没有这一行，因为它不是料的一个字段。摊平是
  并集：某版缺、另一版有，这里读作「在」；逐版的效果形状归 `tools/check_effects.py`
  的版本层遍历，逐版必填完整性不在本工具的三类判定里。
- **`board` 子树整组放行**：§3.2「地图」行点的是 `board.*`（§3.1.1 全 11 键），而
  §3.1.1 写明它的实现归 `tools/check_maps.py`。本工具只判「地图可用、其余 13 类禁填」，
  不再判子键形状——同一条事实两个家即违规。
- **整组必填按「组在」判**：`charm.*` / `presentation.*` 这种通配必填，本工具判
  「组出现且至少一格非空」，缺的具体格数另报在「整组缺格」一节（§3.2 机检 1 的内容，
  不参与 exit code：它是数据侧批次，§3.2 给了过渡条款）。
- **数组不递归**：`rule.effects` 的字面量归 §8.2、`refs` 的项归 §3.1.2、
  `board.预置` / `board.初始局面` 的项归 §3.1.1 与 check_maps.py，各有其家。
"""
import re
from collections import defaultdict

from paths import DATA, REQUIREMENT, load_yaml, no_content, rel

RULES = REQUIREMENT / "content-rules.md"


class ParseError(Exception):
    """§3.1 / §3.2 的表没按预期出现：报「无法解析」，不猜一份白名单。"""


# ---------------------------------------------------------------- 文档解析

def _doc():
    if not RULES.exists():
        raise ParseError(f"{rel(RULES)} 不存在")
    return RULES.read_text(encoding="utf-8")


def _block(text, start, end=None):
    """从 `start` 那一行切到 `end` 那一行（不含）。"""
    i = text.find(start)
    if i < 0:
        raise ParseError(f"找不到「{start}」")
    j = text.find(end, i) if end else len(text)
    if j < 0:
        raise ParseError(f"找不到「{end}」")
    return text[i:j]


def _rows(block, ncol):
    """markdown 表格的数据行（去表头分隔行）。"""
    out = []
    for line in block.splitlines():
        line = line.strip()
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.strip("|").split("|")]
        if len(cells) != ncol:
            continue
        if all(re.fullmatch(r":?-{2,}:?", c) for c in cells):
            continue
        out.append(cells)
    return out


def _strip_note(s):
    """去掉格子里的括注与后置说明：
    `provenance.references（含主题卡）` → `provenance.references`；
    `tags（≥1 桶）——整组必填的理由…` → `tags`。"""
    s = re.split(r"——|：|。", s)[0]
    s = re.sub(r"（[^）]*）", "", s)
    s = re.sub(r"\([^)]*\)", "", s)
    s = s.replace("`", "").strip()
    s = re.sub(r"\s*(其余|整组|全 \d+ 键)\s*$", "", s)
    return s.strip()


def _spec_names(spec):
    """一个 §3.1 字段格里写出的全部字段名；`a/b/c` 共享前缀。

    `charm.surface/play/story` → charm.surface, charm.play, charm.story
    `presentation.silhouette/palette/icon` → 三个全名
    `refs[].target` → 跳过（数组项的键，家是 §3.1.2）
    """
    spec = spec.replace("`", "").strip()
    if not spec or "[]. " in spec or "[]." in spec:
        return []
    parts = spec.split("/")
    if len(parts) == 1:
        return [parts[0]]
    head = parts[0]
    base = head[: head.rfind(".") + 1] if "." in head else ""
    return [head] + [base + p for p in parts[1:]]


def parse_doc():
    """读 §2 / §3.1 / §3.2 / §3.3 / 两条全局行，返回白名单模型。

    {kind_name: {"prefix": <键族前缀>, "need": [pattern], "may": [pattern],
                 "ban": [pattern]}}，pattern = (prefix, wildcard)。
    """
    text = _doc()

    kinds = {}                      # 键族前缀 → 种类名
    for cells in _rows(_block(text, "## 2 种类登记", "**不登记"), 8):
        if not cells[0].isdigit():
            continue
        m = re.search(r"`([a-z]+)/", cells[2])
        if m:
            # §2 的种类名带括注（`地（地面）`、`地点（设施）`），§3.2 的行名是短名。
            kinds[m.group(1)] = _strip_note(cells[1])
    if len(kinds) != 14:
        raise ParseError(f"§2 解析出 {len(kinds)} 个种类，应为 14（{sorted(kinds)}）")

    # §3.1：字段字典。范围列含「共用」= 对 14 类开放的通用核；「条件」= 只在 §3.2 点名时出现。
    fields, shared = [], []
    for cells in _rows(_block(text, "### 3.1 字段字典", "#### 3.1.1"), 4):
        if "`" not in cells[0]:        # 表头
            continue
        names = _spec_names(cells[0])
        if not names:
            continue
        fields.extend(names)
        if "共用" in cells[2]:
            shared.extend(names)
    if not shared or "id" not in shared or "provenance.status" not in shared:
        raise ParseError(f"§3.1 的「共用」列解析失败（{shared}）")

    # §3.3：隐藏四件套 = 四个字段名，名字从正文抄不了，从这一段取。
    sec33 = _block(text, "### 3.3 隐藏四件套", "### 3.4")
    sent = next((ln for ln in sec33.splitlines() if "四个字段" in ln), "")
    hidden = [h for h in dict.fromkeys(re.findall(r"`([a-z_][a-z_.]*)`", sent))
              if not h.endswith(".md") and "/" not in h]
    if len(hidden) != 4:
        raise ParseError(f"§3.3「四个字段」那一句解析出 {len(hidden)} 个字段名，应为 4"
                         f"（{hidden}）")

    # 组前缀（容器）：从 §3.1 的字段名派生，不另立一份名单。空组容器（`rule: {}`）
    # 靠它认出来，不当字段判。
    prefixes = {f.split(".")[0] for f in fields if "." in f}

    # §3.2：三列表。
    block = _block(text, "### 3.2 每类白名单", "**`board.*` 只对地图开放**")
    table = _rows(block, 4)
    if not table:
        raise ParseError("§3.2 的白名单表一行也没解析出来")
    model = {}
    for cells in table[1:]:
        name = cells[0]
        if name not in kinds.values():
            continue
        ban = _expand(cells[3], fields, hidden)
        spec = {"need": _expand(cells[1], fields, hidden, none=True),
                # 可填列里与禁填列重叠的项扣掉（§3.2「卡的 B6 / B7」段的
                # 「其余条件字段（禁填列除外）」字面如此）。通配项不动：禁填先判。
                "may": [x for x in _expand(cells[2], fields, hidden)
                        if x[1] or not any(_hit(b, x[0]) for b in ban)],
                "ban": ban}
        model[name] = spec
    if len(model) != 14:
        raise ParseError(f"§3.2 解析出 {len(model)} 行，应为 14（缺 {sorted(set(kinds.values()) - set(model))}）")

    # 全局行 1：rule.axes —— 除 #14 外 13 类必填，那一个禁填。
    para = _block(text, "**`rule.axes` 的全局一行", "\n\n")
    m = re.search(r"除 #14 (\S+?)（", para)
    if not m or "必填" not in para:
        raise ParseError("rule.axes 的全局一行解析失败")
    no_axes = m.group(1).strip()
    for name in model:
        if name == no_axes:
            model[name]["ban"].append(("rule.axes", False))
        else:
            model[name]["need"].append(("rule.axes", False))

    # 全局行 2：board.* 只对地图开放，其余 13 类禁填（组本身出现即不合格，空映射也算）。
    para = _block(text, "**`board.*` 只对地图开放**", "\n\n")
    m = re.search(r"只对\s*(\S+?)\s*开放", para)
    if not m:
        raise ParseError("board.*「只对某类开放」解析失败")
    board_ok = m.group(1).strip()
    for name in model:
        if name != board_ok:
            model[name]["ban"].append(("board", True))

    for prefix, name in kinds.items():
        model[name]["prefix"] = prefix
    return dict(fields=fields, shared=shared, hidden=hidden, prefixes=prefixes,
                kinds=kinds, model=model)


def _expand(cell, fields, hidden, none=False):
    """白名单格子 → pattern 列表。`none=True` 时把「暂无 / —」读作空集。"""
    if none and (not cell.strip() or cell.strip() in ("—", "-", "无")):
        return []
    cell = re.sub(r"（[^）]*）", "", cell)
    cell = re.sub(r"\([^)]*\)", "", cell)
    cell = re.split(r"——|：|。", cell)[0]
    pats = []
    for raw in re.split(r"[、，,]", cell):
        tok = raw.replace("`", "")
        tok = re.sub(r"\s*(其余|整组|全 \d+ 键)\s*$", "", tok).strip()
        if not tok:
            continue
        if tok == "隐藏四件套":
            pats += [(h, False) for h in hidden]
            continue
        if tok.startswith("其余条件字段"):
            # 卡的「其余条件字段（禁填列除外）」：§3.1 里范围=条件的字段全放行，禁填列另行判。
            pats += [(f, False) for f in fields if f not in hidden]
            continue
        if tok.endswith(".*"):
            pats.append((tok[:-2], True))
            continue
        for name in _spec_names(tok) or [tok]:
            pats.append((name, False))
    return pats


def _hit(pat, path):
    prefix, wild = pat
    return path == prefix or (wild and path.startswith(prefix + "."))


def _empty(v):
    return v is None or v == "" or v == {} or v == []


# ---------------------------------------------------------------- 记录遍历

def load_records(kinds):
    """{种类名: [record]}；不是 14 类之一的文件（effects / lists）跳过并说明。"""
    out, skipped = defaultdict(list), []
    for path in sorted(DATA.glob("*.yaml")):
        data = load_yaml(path)
        if not isinstance(data, list) or not data:
            skipped.append((path.name, "不是记录数组"))
            continue
        kind = data[0].get("kind") if isinstance(data[0], dict) else None
        if kind not in kinds:
            skipped.append((path.name, f"kind={kind!r} 不在 §2 的 14 类里"))
            continue
        for r in data:
            if isinstance(r, dict):
                out[kinds[kind]].append(r)
    return out, skipped


def walk(node, pre, acc):
    """记录 → {键路径: 值}。只递归映射；数组是值（其项归各自的家）。"""
    for k, v in node.items():
        p = f"{pre}{k}"
        acc[p] = v
        if isinstance(v, dict):
            walk(v, p + ".", acc)


def paths_of(rec):
    """记录的键路径；角色的版本层摊到记录层（§1.2：字段一层一份）。"""
    acc = {}
    walk(rec, "", acc)
    vers = acc.pop("versions", None)     # 信封，不是字段
    if isinstance(vers, list):
        for v in vers:
            if isinstance(v, dict):
                walk(v, "", acc)
    return acc


def addr(rec):
    return str(rec.get("slot") or rec.get("id") or "?")


# ---------------------------------------------------------------- 判定

def _note(bucket, key, ep):
    """同一 (判定, 种类, 字段) 聚成一条：条数 + 前三个地址。"""
    b = bucket.setdefault(key, {"n": 0, "examples": []})
    b["n"] += 1
    if len(b["examples"]) < 3:
        b["examples"].append(ep)


def check(model, shared, prefixes, fields, records):
    """三类判定。返回 (issues, gaps, stats)：

    - issues[(类别, 种类, 字段)] = {n, examples} —— 参与 exit code 的三类判定。
    - gaps[(种类, 组)] = {n, missing} —— §3.2 机检 1 的整组缺格，缺口不判 FAIL。
    """
    issues, gaps = {}, {}
    stats = {"records": 0, "paths": 0, "kinds": 0}

    # 通配必填组要的全名从 §3.1 的字段字典取（charm 六格 / presentation 五键）。
    group_keys = defaultdict(list)
    for f in fields:
        if "." in f and not f.endswith(".*"):
            group_keys[f.split(".")[0]].append(f)

    for name, recs in sorted(records.items()):
        spec = model[name]
        stats["kinds"] += 1
        stats["records"] += len(recs)
        for rec in recs:
            paths = paths_of(rec)
            stats["paths"] += len(paths)
            ep = f"{addr(rec)}「{rec.get('name')}」"

            # 1) 禁填：出现即不合格，空值也算出现；禁填的组只报最浅的一条。
            banned = set()
            for p in sorted(paths):
                pat = next((x for x in spec["ban"] if _hit(x, p)), None)
                if not pat:
                    continue
                if any(p.startswith(b + ".") for b in banned):
                    continue
                banned.add(p)
                _note(issues, ("禁填", name, p), ep)

            # 2) 用了但不在「必填增量 ∪ 可填」（§3.1「不在表内的字段一律不存在」）。
            allowed = spec["need"] + spec["may"] + [(f, False) for f in shared]
            for p in sorted(paths):
                if p in banned or any(p.startswith(b + ".") for b in banned):
                    continue
                v = paths[p]
                if isinstance(v, dict) and any(q.startswith(p + ".") for q in paths):
                    continue        # 容器：叶子才判
                if "." not in p and p in prefixes and _empty(v):
                    continue        # 空组容器（如 `rule: {}`）：不是字段
                if any(_hit(x, p) for x in allowed):
                    continue
                _note(issues, ("未登记", name, p), ep)

            # 3) 必填增量缺失（通配组：组得在，且至少一格非空）。共用核也算必填
            #    （§3.2 抬头：「共用核」= 14 类必填、下面不再重复），但该类禁填的那几个
            #    （不分档两类的 `tier`）以禁填为准，不在此重复报。
            need = spec["need"] + [(f, False) for f in shared
                                   if not any(_hit(x, f) for x in spec["ban"])]
            for prefix, wild in need:
                if not wild:
                    if not any(_hit((prefix, False), p) for p in paths):
                        _note(issues, ("缺必填", name, prefix), ep)
                    continue
                got = [p for p in paths
                       if p.startswith(prefix + ".") and not _empty(paths[p])]
                if not got:
                    _note(issues, ("缺必填", name, prefix + ".*"), ep)
                    continue
                miss = [w for w in group_keys.get(prefix, []) if w not in paths]
                if miss:
                    g = gaps.setdefault((name, prefix + ".*"), {"n": 0, "missing": miss})
                    g["n"] += 1
    return issues, gaps, stats


def main():
    if not DATA.exists():
        print(no_content())
        print("schema: 0 kinds, 0 records")
        return 0
    try:
        doc = parse_doc()
    except ParseError as e:
        print(f"无法解析 §3.2：{e}")
        print("schema: 未判定（白名单没读全，本工具不猜）")
        return 2

    records, skipped = load_records(doc["kinds"])
    if not records:
        print(no_content())
        print("schema: 0 kinds, 0 records")
        return 0

    issues, gaps, stats = check(doc["model"], doc["shared"], doc["prefixes"],
                                doc["fields"], records)

    per = defaultdict(int)          # 类别 → 命中的记录数
    for (cat, _kind, _path), b in issues.items():
        per[cat] += b["n"]
    n_rec_uns = len({(k, p) for (c, k, p) in issues if c == "未登记"})

    print(f"schema: {stats['kinds']} kinds, {stats['records']} records, "
          f"{stats['paths']} key paths")
    print(f"白名单：§2 的 14 类、§3.2 的 14 行解析成功；"
          f"通用核 {len(doc['shared'])} 个字段取自 §3.1 的「共用」列")
    for fname, why in skipped:
        print(f"skip: {fname}（{why}）")
    print(f"未登记字段：{n_rec_uns} 个字段 / {per['未登记']} 条记录、"
          f"禁填字段：{per['禁填']} 条记录、必填增量缺失：{per['缺必填']} 条记录")

    print("\n## 判定")
    for cat in ("未登记", "禁填", "缺必填"):
        why = {"未登记": "§3.1「不在表内的字段一律不存在」；不在该类的必填增量 ∪ 可填里",
               "禁填": "§3.2 该类的禁填列；空值也算出现",
               "缺必填": "§3.2 该类的必填增量（共用核 §3.2 抬头也算必填）"}[cat]
        for (c, kind, path), b in sorted(issues.items()):
            if c != cat:
                continue
            print(f"FAIL {cat}｜{kind}｜{path}（{b['n']} 条；例 "
                  f"{'、'.join(b['examples'])}）— {why}")
    print("schema：PASS" if not issues
          else f"schema：FAIL {len(issues)} 项（未登记 {per['未登记']}、"
               f"禁填 {per['禁填']}、缺必填 {per['缺必填']} 条记录）")

    print(f"\n## 整组缺格（§3.2 机检 1，缺口不判 FAIL）：{len(gaps)} 组")
    for (kind, group), g in sorted(gaps.items()):
        print(f"- {kind} {group}：{g['n']} 条记录缺 {len(g['missing'])} 格 —— "
              f"{'、'.join(g['missing'])}")
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
