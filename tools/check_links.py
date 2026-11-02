#!/usr/bin/env python3
"""Check relative doc links and inline doc/data paths.

Markdown links are always checked. Inline code paths ending in .md/.yaml are
also checked, except for canonical docs that are still unwritten (PENDING).

The migration-source tree under `docs/` is not the live tree, so it is not scanned.
While `docs/REQUIREMENT/` does not exist yet the checker reports 无内容 and
exits 0 instead of failing on every not-yet-migrated file.
"""
from __future__ import annotations

import re
from pathlib import Path

from paths import REQUIREMENT, ROOT, no_content

SCAN = [p for p in (ROOT / "docs").rglob("*.md") if "migrating" not in p.parts]
for extra in (ROOT / "AGENTS.md", ROOT / "README.md"):
    if extra.exists():
        SCAN.append(extra)

PENDING = {
    "docs/PROBLEM.md",
    "docs/README.md",
    "docs/IMPLEMENTATION.md",
    "docs/REQUIREMENT/world.md",
    "docs/REQUIREMENT/balance.md",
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
    if not REQUIREMENT.exists():
        print(no_content(REQUIREMENT))
        print("links: 0 条（跳过检查）")
        return 0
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
