#!/usr/bin/env python3
"""Nested reference tooltip with cycle detection."""
import sys
import yaml

R = "docs/migrating/REQUIREMENT/"
EFF = {e["name"]: e for e in yaml.safe_load(open(R + "effects.yaml", encoding="utf-8"))}
CARDS = {c["name"]: c for c in yaml.safe_load(open(R + "cards.yaml", encoding="utf-8"))}


def refs_of(item):
    if item.get("refs"):
        return [r["target"] for r in item["refs"]]
    return list(item.get("ref") or [])


def render(name, path, indent=0):
    pad = "  " * indent
    if name in path:
        print(f"{pad}- {name}（已展开）")
        return
    item = EFF.get(name) or CARDS.get(name)
    if not item:
        print(f"{pad}- {name}（未找到）")
        return
    print(f"{pad}- {name}：{item.get('effect', '')}")
    for r in refs_of(item):
        render(r, path + [name], indent + 1)


if __name__ == "__main__":
    name = sys.argv[1] if len(sys.argv) > 1 else "购地卡"
    render(name, [])
