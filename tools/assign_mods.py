#!/usr/bin/env python3
"""Convert cards.yaml ref -> refs[{target, mod}]. mod = rank within the same effect group."""
import yaml
from collections import defaultdict

P = "docs/3_REQUIREMENT/cards.yaml"
TIER = {"萌新": 0, "标准": 1, "热斗": 2, "大师": 3, "终末": 4}

rows = yaml.safe_load(open(P, encoding="utf-8"))
groups = defaultdict(list)
for r in rows:
    ref = r.get("ref") or []
    if ref:
        groups[ref[0]].append(r)

for target, group in groups.items():
    group.sort(key=lambda r: (TIER.get(r.get("tier"), 9),
                              int(str(r.get("price", "0")).replace(",", "") or 0),
                              r.get("name", "")))
    for i, r in enumerate(group):
        r["refs"] = [{"target": target, "mod": i}]

for r in rows:
    if "refs" not in r:
        r["refs"] = []
    r.pop("ref", None)

yaml.safe_dump(rows, open(P, "w", encoding="utf-8"), allow_unicode=True, sort_keys=False)
print(f"assigned mods for {len(groups)} effect groups, {len(rows)} cards")
