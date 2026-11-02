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
            items.append(r)
    return items


def item_dist(a, b):
    best = None
    for ra in a.get("refs") or []:
        for rb in b.get("refs") or []:
            x = EDIST.get((ra["target"], rb["target"]), 99)
            y = list_dist(a["_list"], b["_list"])
            z = abs(int(ra.get("mod", 0)) - int(rb.get("mod", 0)))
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
        print("\n## 3D 检查：0 条，错误 0，近邻 0")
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
    print("## 列表距离矩阵")
    print("| | " + " | ".join(names) + " |")
    print("|---|" + "---|" * len(names))
    for a in names:
        print(f"| {a} | " + " | ".join("—" if a == b else str(list_dist(a, b)) for b in names) + " |")

    items = load()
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

    print(f"\n## 3D 检查：{len(items)} 条，错误 {len(errors)}，近邻 {len(related)}")
    for e in errors[:30]:
        print("ERROR", e)
    for r in related[:60]:
        print("RELATED", r)
    print("cards pass" if not errors else "fix the errors above")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
