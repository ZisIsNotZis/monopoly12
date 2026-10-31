#!/usr/bin/env python3
"""List distance matrix, effect graph distance, and 3D card distance check."""
import yaml
from collections import deque

R = "docs/3_REQUIREMENT/"
AXES = {"acquisition": 6, "trigger": 1, "duration": 2, "cost": 3, "info": 1}
LISTS = {x["name"]: x for x in yaml.safe_load(open(R + "lists.yaml", encoding="utf-8"))}
EFF = yaml.safe_load(open(R + "effects.yaml", encoding="utf-8"))
CARDS = yaml.safe_load(open(R + "cards.yaml", encoding="utf-8"))
ENAMES = {e["name"] for e in EFF}


def list_dist(a, b):
    A, B = LISTS[a], LISTS[b]
    return sum(w for k, w in AXES.items() if A[k] != B[k])


# effect graph
adj = {e["name"]: set() for e in EFF}
for e in EFF:
    for r in e.get("ref") or []:
        if r in adj:
            adj[e["name"]].add(r)
            adj[r].add(e["name"])


def eff_dist(a, b):
    if a == b:
        return 0
    if a not in adj or b not in adj:
        return 99
    q, seen = deque([(a, 0)]), {a}
    while q:
        n, d = q.popleft()
        for m in adj[n]:
            if m == b:
                return d + 1
            if m not in seen:
                seen.add(m)
                q.append((m, d + 1))
    return 99


def card_dist(a, b):
    best = None
    for ra in a.get("refs") or []:
        for rb in b.get("refs") or []:
            x = eff_dist(ra["target"], rb["target"])
            y = list_dist("卡", "卡")
            z = abs(int(ra.get("mod", 0)) - int(rb.get("mod", 0)))
            cand = (x + y + z, x, y, z)
            if best is None or cand < best:
                best = cand
    return best


def main():
    names = sorted(LISTS)
    print("## 列表距离矩阵")
    print("| | " + " | ".join(names) + " |")
    print("|---|" + "---|" * len(names))
    for a in names:
        print(f"| {a} | " + " | ".join("—" if a == b else str(list_dist(a, b)) for b in names) + " |")

    errors, warnings = [], []
    for i, a in enumerate(CARDS):
        for b in CARDS[i + 1:]:
            d = card_dist(a, b)
            if not d:
                continue
            total, x, y, z = d
            if total == 0:
                errors.append((a["name"], b["name"], x, y, z))
            elif total == 1 and z == 0:
                warnings.append((a["name"], b["name"], x, y, z))

    print(f"\n## 卡片 3D 检查：{len(CARDS)} 张，错误 {len(errors)}，警告 {len(warnings)}")
    for e in errors[:20]:
        print("ERROR", e)
    for w in warnings[:20]:
        print("WARN", w)
    if not errors:
        print("cards pass: no exact duplicate (effect, list, mod).")


if __name__ == "__main__":
    main()
