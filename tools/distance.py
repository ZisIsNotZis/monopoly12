#!/usr/bin/env python3
"""List matrix, effect graph distance, and 3D check across all content lists."""
from collections import deque

from paths import DATA, load_yaml, no_content, rel

# Axis weights and each list's five values both live in lists.yaml; a weight
# change is a file edit, never a code edit. `axes[*].why` says what each
# weight pulls apart. AXES maps axis -> weight, keeping list_dist unchanged.
_CONFIG = load_yaml(DATA / "lists.yaml") or {}
if not isinstance(_CONFIG, dict):
    _CONFIG = {}
AXES = {axis: spec.get("weight") for axis, spec in (_CONFIG.get("axes") or {}).items()}
LISTS = {row["name"]: row for row in (_CONFIG.get("lists") or [])}
EFF = load_yaml(DATA / "effects.yaml") or []
FILES = {
    "cards": "卡", "roads": "路", "places": "地点", "grounds": "地",
    "events": "事件", "random-events": "随机事件",
    "divination-effects": "占卜效果", "divination-conditions": "占卜条件",
    "buildings": "建筑", "gods": "神仙", "vehicles": "载具", "maps": "地图",
    "characters": "角色", "status": "状态",
}

# `mod` 的闭集 = `content-rules.md` §8.4 的十项，元组下标 + 1 就是该表的表序。
# 文档是这条枚举的家，本元组只是它的读者：加 / 删一项先改 §8.4，再改这里。
# 正典写法只有一个：项名（`方向`）。表序整数（`4`）是 deprecated alias——
# `content/places.yaml` 的头注登记了这套映射，`tools/check_maps.py` 也按 0–10
# 校验 `refs.mod`，所以这里按同一张表把它认成真值（不猜、不静默），同时在报告里
# 打印每个文件的 alias 用量，等 W3e 裁定取值域后一起转正典。`0` 与未填都读作
# 「缺省基线」。越域的值不当数字减，直接报出来 exit 2。
MOD_ITEMS = ("幅度", "时限", "频次", "方向", "范围", "选择权",
             "牌源去向", "作用层", "触发方式", "可见性")
BASE = ""  # 规范形式：缺省基线（未填或写 0），z 轴按 0 计


class ModError(ValueError):
    """`refs[].mod` 的值不在 §8.4 闭集里。"""


def canonical_mod(value, where):
    """§8.4 语义下的规范值：项名原样、0–10 表序（alias）换成项名、0 / 未填读作 BASE。"""
    if value is None or value == "":
        return BASE
    if isinstance(value, bool):  # YAML 的 true/false 不是表序，别让它当 1/0
        raise ModError(f"{where} 的 mod={value!r}，应为 §8.4 的项名或 0–10 表序")
    if isinstance(value, int):
        if value == 0:
            return BASE
        if 1 <= value <= len(MOD_ITEMS):
            return MOD_ITEMS[value - 1]
    if isinstance(value, str) and value in MOD_ITEMS:
        return value
    raise ModError(f"{where} 的 mod={value!r}，不在 §8.4 的十项闭集（项名或 0–10 表序）里")


def is_alias(value):
    """表序整数的写法（deprecated）：0 = 基线、1–10 = 表序。"""
    return isinstance(value, int) and not isinstance(value, bool)


def list_dist(a, b):
    if a == b:
        return 0
    A, B = LISTS[a], LISTS[b]
    return sum(w for k, w in AXES.items() if A[k] != B[k])


adj = {e["name"]: set() for e in EFF}
for e in EFF:
    for r in e.get("ref") or []:
        if r in adj:
            adj[e["name"]].add(r)
            adj[r].add(e["name"])

EDIST = {}
for a in adj:
    dist = {a: 0}
    q = deque([a])
    while q:
        n = q.popleft()
        for m in adj[n]:
            if m not in dist:
                dist[m] = dist[n] + 1
                q.append(m)
    for b, d in dist.items():
        EDIST[(a, b)] = d


def load():
    items = []
    for stem, lname in FILES.items():
        rows = load_yaml(DATA / f"{stem}.yaml") or []
        for r in rows:
            r["_list"] = lname
            r["_src"] = f"{stem}.yaml"
            items.append(r)
    return items


def ref_where(item, i, ref):
    """一条 ref 的可读地址：哪个文件、哪条记录、哪个值。"""
    name = item.get("name") or item.get("id") or "?"
    slot = item.get("slot") or item.get("id") or "?"
    return (f"{item['_src']} 的记录 {slot}「{name}」"
            f"（第 {i + 1} 个 refs 项，target={ref.get('target')}）")


def annotate_mods(items):
    """给每条 ref 补规范的 `_mod`；返回 (越域信息, 缺 mod 记录, alias 用量按文件)。"""
    bad, missing, alias = [], [], {}
    for item in items:
        gaps_here = False
        for i, ref in enumerate(item.get("refs") or []):
            if "mod" not in ref or ref["mod"] in (None, ""):
                gaps_here = True
                ref["_mod"] = BASE
                continue
            if is_alias(ref["mod"]) and 0 <= ref["mod"] <= len(MOD_ITEMS):
                alias[item["_src"]] = alias.get(item["_src"], 0) + 1
            try:
                ref["_mod"] = canonical_mod(ref["mod"], ref_where(item, i, ref))
            except ModError as e:
                bad.append(str(e))
                ref["_mod"] = BASE
        if gaps_here:
            missing.append((item["_list"], item.get("slot") or item.get("id"),
                            item.get("name"), item["_src"]))
    return bad, missing, alias


def item_dist(a, b):
    best = None
    for ra in a.get("refs") or []:
        for rb in b.get("refs") or []:
            x = EDIST.get((ra["target"], rb["target"]), 99)
            y = list_dist(a["_list"], b["_list"])
            # z 轴是 §8.4 的枚举：同项 = 0，异项 = 1；任一侧缺 mod（基线）就没有
            # 「差在哪一性质上」的证据，按 0 计并在「缺 mod」清单里点名。
            ma, mb = ra.get("_mod", BASE), rb.get("_mod", BASE)
            z = 0 if ma == BASE or mb == BASE or ma == mb else 1
            cand = (x + y + z, x, y, z)
            if best is None or cand < best:
                best = cand
    return best


def missing_axes():
    """(list, axis) pairs whose value is absent or empty in lists.yaml."""
    return [
        (name, axis)
        for name, row in LISTS.items()
        for axis in AXES
        if row.get(axis) in (None, "")
    ]


def main():
    names = sorted(LISTS)
    if not names:
        print(no_content(DATA / "lists.yaml"))
        print("\n## 3D 检查：0 条，错误 0，近邻 0，缺 mod 0")
        return 0
    gaps = missing_axes()
    if gaps:
        for name, axis in gaps:
            print(f"缺字段：list「{name}」缺轴「{axis}」的取值，在 {rel(DATA / 'lists.yaml')} 补齐")
        return 2
    no_weight = [axis for axis, weight in AXES.items() if weight is None]
    if no_weight:
        print(f"缺权重：轴 {no_weight} 在 {rel(DATA / 'lists.yaml')} 的 axes 下没有 weight")
        return 2

    items = load()
    bad_mod, no_mod, alias = annotate_mods(items)
    if alias:
        used = "、".join(f"{src} {n} 处" for src, n in sorted(alias.items()))
        print(f"mod 别名用量（0–10 表序，正典是 §8.4 项名，待裁定后转正）：{used}")
    if bad_mod:
        for msg in bad_mod:
            print("MOD", msg)
        print(f"\nmod 越域：{len(bad_mod)} 处（共加载 {len(items)} 条）。取值域是"
              f" {rel(DATA.parent / 'content-rules.md')}"
              f" §8.4 的十项闭集（项名或 0–10 表序，0 = 基线）")
        return 2

    print("## 列表距离矩阵")
    print("| | " + " | ".join(names) + " |")
    print("|---|" + "---|" * len(names))
    for a in names:
        print(f"| {a} | " + " | ".join("—" if a == b else str(list_dist(a, b)) for b in names) + " |")

    errors, related = [], []
    for i, a in enumerate(items):
        for b in items[i + 1:]:
            d = item_dist(a, b)
            if not d:
                continue
            total, x, y, z = d
            if total == 0:
                errors.append((a["_list"], a["name"], b["_list"], b["name"]))
            elif total == 1 and z == 0:
                related.append((a["_list"], a["name"], b["_list"], b["name"]))

    print(f"\n## 3D 检查：{len(items)} 条，错误 {len(errors)}，近邻 {len(related)}，缺 mod {len(no_mod)}")
    for e in errors[:30]:
        print("ERROR", e)
    for r in related[:60]:
        print("RELATED", r)
    if no_mod:
        print(f"\n## 缺 mod：{len(no_mod)} 条（z 轴按基线 0 计，不静默）")
        for lst, slot, name, src in no_mod:
            print("NOMOD", (lst, slot, name, src))
    print("cards pass" if not errors else "fix the errors above")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
