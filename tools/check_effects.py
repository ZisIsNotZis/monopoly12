#!/usr/bin/env python3
"""Validate library refs and print backlinks. No semantic distance: that is a design judgement."""
import yaml

EFF = yaml.safe_load(open("docs/3_REQUIREMENT/effects.yaml", encoding="utf-8"))
CARDS = yaml.safe_load(open("docs/3_REQUIREMENT/cards.yaml", encoding="utf-8"))
NAMES = {e["name"] for e in EFF}

unknown = []
back = {e["name"]: [] for e in EFF}
for c in CARDS:
    refs = [x["target"] for x in (c.get("refs") or [])] if c.get("refs") else (c.get("ref") or [])
    for r in refs:
        if r not in NAMES:
            unknown.append((c["name"], r))
        else:
            back[r].append(c)

print(f"effects: {len(EFF)}, cards: {len(CARDS)}")
print("unknown refs:", unknown or "none")
orphan = [k for k, v in back.items() if not v]
print("orphan effects:", orphan or "none")

print("\n## 反向引用（同一效果下的卡）")
for e in EFF:
    cards = back[e["name"]]
    if not cards:
        continue
    print(f"\n### {e['name']}（{e['tier']}）")
    for c in cards:
        print(f"- {c['name']}（{c['tier']}，{c['price']}，{c['timing']}）：{c['note']}")
