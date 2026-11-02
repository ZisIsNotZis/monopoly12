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

# 记录级 `refs[].mod` 是 3D 的 z 坐标：整数 0–99，0 = 基线。它的家在
# `content-rules.md` §3.1.2；§8.4 的十项是**效果级** `rule.effects[].mod`，
# 另一个字段，与本工具无关，这里不再登记它。
Z_MIN, Z_MAX = 0, 99
# §3.1.2「旧写法」：项名读到即按 §8.4 表序当 1–10 的 z。现存 13 条路仍这么写，
# 迁移前这里认，只为读得懂它们；正典只有整数一种，项名不是第二个取值域。
LEGACY_NAMES = ("幅度", "时限", "频次", "方向", "范围", "选择权",
                "牌源去向", "作用层", "触发方式", "可见性")
BASE = 0  # 缺省基线：未填读作 z=0


class ModError(ValueError):
    """`refs[].mod` 不是整数，或不在 0–99 里。"""


def z_coord(value, where):
    """把 `refs[].mod` 读成 z 坐标（整数 0–99）；非整数 / 域外 → ModError。"""
    if value is None or value == "":
        return BASE
    if isinstance(value, bool):  # YAML 的 true/false 不是坐标
        raise ModError(f"{where} 的 mod={value!r}，应为整数 {Z_MIN}–{Z_MAX}")
    if isinstance(value, int):
        if Z_MIN <= value <= Z_MAX:
            return value
        raise ModError(f"{where} 的 mod={value!r}，不在 z 坐标域 {Z_MIN}–{Z_MAX} 里")
    if isinstance(value, str) and value in LEGACY_NAMES:
        return LEGACY_NAMES.index(value) + 1  # §3.1.2 旧写法，迁移前照读
    raise ModError(f"{where} 的 mod={value!r}，应为整数 {Z_MIN}–{Z_MAX}")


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
    """给每条 ref 补 z 坐标 `_mod`；返回 (域外信息, 缺 mod 记录)。"""
    bad, missing = [], []
    for item in items:
        gaps_here = False
        for i, ref in enumerate(item.get("refs") or []):
            if "mod" not in ref or ref["mod"] in (None, ""):
                gaps_here = True
                ref["_mod"] = BASE
                continue
            try:
                ref["_mod"] = z_coord(ref["mod"], ref_where(item, i, ref))
            except ModError as e:
                bad.append(str(e))
                ref["_mod"] = BASE
        if gaps_here:
            missing.append((item["_list"], item.get("slot") or item.get("id"),
                            item.get("name"), item["_src"]))
    return bad, missing


def item_dist(a, b):
    best = None
    for ra in a.get("refs") or []:
        for rb in b.get("refs") or []:
            x = EDIST.get((ra["target"], rb["target"]), 99)
            y = list_dist(a["_list"], b["_list"])
            # z 是记录的 z 坐标（§3.1.2）：同格 = 0，不同格 = 1。不相减——11 与
            # 52 是两格，不是「相差 41」。缺 mod 读作基线 0，并在「缺 mod」清单里点名。
            ma, mb = ra.get("_mod", BASE), rb.get("_mod", BASE)
            z = 0 if ma == mb else 1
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
    bad_mod, no_mod = annotate_mods(items)
    if bad_mod:
        for msg in bad_mod:
            print("MOD", msg)
        print(f"\nmod 越域：{len(bad_mod)} 处（共加载 {len(items)} 条）。记录级"
              f" `refs[].mod` 是 {rel(DATA.parent / 'content-rules.md')}"
              f" §3.1.2 的整数 z 坐标 {Z_MIN}–{Z_MAX}（0 = 基线）")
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
