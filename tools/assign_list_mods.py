#!/usr/bin/env python3
"""Assign mod = rank within the competitor component for migrated lists."""
import yaml
from collections import defaultdict

R = "docs/3_REQUIREMENT/"
STEMS = ["roads", "places", "grounds", "events", "random-events",
         "divination-effects", "buildings", "gods", "vehicles",
         "characters", "status"]
TIER = {"萌新": 0, "标准": 1, "热斗": 2, "大师": 3, "终末": 4}
EFF = yaml.safe_load(open(R + "effects.yaml", encoding="utf-8"))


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


comp = components()
for stem in STEMS:
    p = f"{R}{stem}.yaml"
    rows = yaml.safe_load(open(p, encoding="utf-8"))
    groups = defaultdict(list)
    for r in rows:
        refs = r.get("refs") or []
        if refs:
            r["_ref"] = refs[0]["target"]
            groups[comp.get(r["_ref"], r["_ref"])].append(r)
    for key, group in groups.items():
        group.sort(key=lambda r: (TIER.get(r.get("档位") or r.get("tier"), 9), r.get("name", "")))
        for i, r in enumerate(group):
            r["refs"] = [{"target": r["_ref"], "mod": i}]
            r.pop("_ref", None)
    for r in rows:
        r.pop("_ref", None)
    yaml.safe_dump(rows, open(p, "w", encoding="utf-8"), allow_unicode=True, sort_keys=False)
    print(stem, len(rows))
