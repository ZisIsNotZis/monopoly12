#!/usr/bin/env python3
"""Reconcile docs/effects.md (index) with the library_ref column in cards.md."""
import re

EFFECTS = "docs/effects.md"
CARDS = "docs/content/cards.md"


def cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def main():
    eff = {}
    for line in open(EFFECTS, encoding="utf-8"):
        if not line.startswith("|"):
            continue
        c = cells(line)
        if c[0] in ("id", "") or set(c[0]) <= set("-: "):
            continue
        eff[c[0]] = c[-1]

    refs, special = {}, []
    for line in open(CARDS, encoding="utf-8"):
        m = re.match(r"^\| (\d+) \| ([^|]+) \|", line)
        if not m:
            continue
        ref = cells(line)[-1]
        if ref == "—":
            special.append(m.group(2).strip())
        else:
            refs[ref] = refs.get(ref, 0) + 1

    print(f"library entries: {len(eff)}")
    print(f"tagged cards: {sum(refs.values())}, special: {len(special)}")
    bad = [r for r in refs if r not in eff]
    print("missing library refs:", bad or "none")
    orphan = [k for k, v in eff.items() if not v or v == "—"]
    print("orphan library entries:", orphan or "none")
    for k, n in sorted(refs.items()):
        print(f"  {k}: {n}")


if __name__ == "__main__":
    main()
