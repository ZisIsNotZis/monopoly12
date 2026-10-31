#!/usr/bin/env python3
"""Assign mod = rank within the competitor component (not just the same effect)."""
import yaml
from collections import defaultdict

P = "docs/3_REQUIREMENT/cards.yaml"
EFF = yaml.safe_load(open("docs/3_REQUIREMENT/effects.yaml", encoding="utf-8"))
TIER = {"萌新": 0, "标准": 1, "热斗": 2, "大师": 3, "终末": 4}


def price(r):
    s = str(r.get("price", "0")).replace(",", "")
    return int(s) if s.isdigit() else 0


def components():
    adj = {e["name"]: set() for e in EFF}
    for e in EFF:
        for r in e.get("ref") or []:
            if r in adj:
                adj[e["name"]].add(r)
                adj[r].add(e["name"])
    comp, cid = {}, 0
    for n in adj:
        if n in comp:
            continue
        q = [n]
        comp[n] = cid
        while q:
            x = q.pop()
            for y in adj[x]:
                if y not in comp:
                    comp[y] = cid
                    q.append(y)
        cid += 1
    return comp


rows = yaml.safe_load(open(P, encoding="utf-8"))
comp = components()
groups = defaultdict(list)
for r in rows:
    refs = r.get("refs") or []
    if refs:
        r["_ref"] = refs[0]["target"]
        groups[comp.get(r["_ref"], r["_ref"])].append(r)

for key, group in groups.items():
    group.sort(key=lambda r: (TIER.get(r.get("tier"), 9), price(r), r.get("name", "")))
    for i, r in enumerate(group):
        r["refs"] = [{"target": r["_ref"], "mod": i}]
        r.pop("_ref", None)

for r in rows:
    if "refs" not in r:
        r["refs"] = []
    r.pop("_ref", None)
yaml.safe_dump(rows, open(P, "w", encoding="utf-8"), allow_unicode=True, sort_keys=False)
print(f"cards: {len(rows)}")
