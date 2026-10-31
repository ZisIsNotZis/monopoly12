#!/usr/bin/env python3
"""Convert main enumeration tables (those with a 档位 column) to YAML."""
import os
import re
import yaml

R = "docs/3_REQUIREMENT/"
SKIP = {"cards.md", "cards-rules.md", "design.md", "engine.md"}
LIST = {
    "roads": "路面", "places": "设施", "grounds": "地面", "events": "事件",
    "random-events": "随机事件", "divination-effects": "占卜效果",
    "divination-conditions": "占卜条件", "buildings": "建筑", "gods": "神仙",
    "vehicles": "载具", "maps": "地图",
}


def cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def parse(path):
    lines = open(path, encoding="utf-8").read().splitlines()
    rows, i = [], 0
    while i < len(lines) - 1:
        if not lines[i].startswith("|") or not re.match(r"^\|[-| :]+\|$", lines[i + 1]):
            i += 1
            continue
        header = cells(lines[i])
        if "档位" not in header or header[0] == "档位":
            i += 2
            continue
        j = i + 2
        while j < len(lines) and lines[j].startswith("|"):
            c = cells(lines[j])
            if len(c) == len(header):
                row = {header[0] if k == 0 else k: v for k, v in zip(header, c)}
                row["name"] = row.pop(header[0])
                row["refs"] = []
                rows.append(row)
            j += 1
        i = j
    return rows


def main():
    for fn in sorted(os.listdir(R)):
        if not fn.endswith(".md") or fn in SKIP:
            continue
        stem = fn[:-3]
        if stem not in LIST:
            continue
        rows = parse(R + fn)
        if not rows:
            print("skip", fn)
            continue
        with open(f"{R}{stem}.yaml", "w", encoding="utf-8") as f:
            yaml.safe_dump(rows, f, allow_unicode=True, sort_keys=False)
        print(f"{fn}: {len(rows)} rows -> {stem}.yaml")


if __name__ == "__main__":
    main()
