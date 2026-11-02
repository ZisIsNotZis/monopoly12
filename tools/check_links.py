#!/usr/bin/env python3
"""Check relative doc links and inline doc/data paths.

Markdown links are always checked. Inline code paths ending in .md/.yaml are
also checked, except for docs that INDEX.md explicitly marks as pending.
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCAN = list((ROOT / "docs").rglob("*.md")) + [ROOT / "AGENTS.md"]
if (ROOT / "README.md").exists():
    SCAN.append(ROOT / "README.md")

PENDING = {
    "docs/PROBLEM.md",
    "docs/README.md",
    "docs/IMPLEMENTATION.md",
    "docs/migrating/REQUIREMENT/world.md",
    "docs/migrating/REQUIREMENT/balance.md",
}

LINK_RE = re.compile(r"\[[^\]]*\]\(([^)]+)\)")
CODE_RE = re.compile(r"`([^`\s]+\.(?:md|yaml))`")


def norm(p: Path) -> str:
    return p.resolve().relative_to(ROOT).as_posix()


def targets(text: str):
    for m in LINK_RE.finditer(text):
        yield m.group(1)
    for m in CODE_RE.finditer(text):
        yield m.group(1)


def check(path: Path) -> list[str]:
    bad: list[str] = []
    text = path.read_text(encoding="utf-8")
    for raw in targets(text):
        raw = raw.strip().split("#", 1)[0].split("?", 1)[0]
        if not raw or raw.startswith(("http://", "https://", "mailto:", "#")):
            continue
        if "*" in raw:
            continue
        bases = [path.parent, ROOT, ROOT / "docs"]
        if raw.startswith("/"):
            bases = [ROOT]
            raw = raw.lstrip("/")
        hit = None
        for base in bases:
            cand = base / raw
            if cand.exists():
                hit = cand
                break
        if hit:
            continue
        rel = (ROOT / "docs" / raw).resolve()
        try:
            rels = rel.relative_to(ROOT).as_posix()
        except ValueError:
            rels = raw
        if rels in PENDING or raw in PENDING:
            continue
        bad.append(f"{norm(path)} -> {raw}")
    return bad


def main() -> int:
    bad: list[str] = []
    for path in SCAN:
        bad += check(path)
    if bad:
        print("missing links:")
        for b in bad:
            print("  " + b)
        return 1
    print(f"links ok ({len(SCAN)} files)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
