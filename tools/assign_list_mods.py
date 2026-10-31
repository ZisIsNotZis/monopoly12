#!/usr/bin/env python3
"""Rank mods within each (list, effect) group so no two entries collide at (0,0,0)."""
import yaml
from collections import defaultdict

R = "docs/3_REQUIREMENT/"
STEMS = ["roads", "places", "grounds", "events", "random-events",
         "divination-effects", "buildings", "gods", "vehicles",
         "characters", "status"]
TIER = {"萌新": 0, "标准": 1, "热斗": 2, "大师": 3, "终末": 4}

for stem in STEMS:
    p = f"{R}{stem}.yaml"
    rows = yaml.safe_load(open(p, encoding="utf-8"))
    groups = defaultdict(list)
    for r in rows:
        refs = r.get("refs") or []
        if refs and refs[0].get("target"):
            groups[refs[0]["target"]].append(r)
    for target, group in groups.items():
        group.sort(key=lambda r: (TIER.get(r.get("档位") or r.get("tier"), 9), r.get("name", "")))
        for i, r in enumerate(group):
            r["refs"] = [{"target": target, "mod": i}]
    yaml.safe_dump(rows, open(p, "w", encoding="utf-8"), allow_unicode=True, sort_keys=False)
    print(stem, len(rows))
