#!/usr/bin/env python3
"""Nested reference tooltip with cycle detection."""
import sys

from paths import DATA, load_yaml, no_content

EFF = {e["name"]: e for e in (load_yaml(DATA / "effects.yaml") or [])}
CARDS = {c["name"]: c for c in (load_yaml(DATA / "cards.yaml") or [])}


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


def main():
    if not EFF and not CARDS:
        print(no_content())
        return 0
    name = sys.argv[1] if len(sys.argv) > 1 else "购地卡"
    render(name, [])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
