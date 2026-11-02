#!/usr/bin/env python3
"""Check relative doc links and inline doc/data paths.

Markdown links are always checked. Inline code paths ending in .md/.yaml are
also checked.

A target resolves when it exists under one of the candidate bases: the linking
file's directory, the repo root, `docs/`, `docs/REQUIREMENT/` and
`docs/REQUIREMENT/content/`. Those bases are what makes a bare cross-reference
inside one document set — `engine.md`, `balance.md`, `places.yaml` — resolve to
its canonical file instead of looking broken.

The migration-source tree under `docs/` is not the live tree: it is not scanned,
and a reference into it does not count as resolved (it is deleted once
consumed).

Two classes of target are not reported:

- placeholder paths — `<kind>.md`, `content/<kind>-<family>.md`,
  `content/{characters,maps}.md` — they name a pattern, not a file;
- canonical docs that are not written yet (PENDING), decided on the resolved
  repo-relative path, so `engine.md` from `docs/META.md` and
  `docs/REQUIREMENT/engine.md` are the same entry. Each entry says why it is
  missing, so nobody reads the list as a permanent exemption.

Everything else that resolves to nothing is a broken link: it is printed and
the checker exits 1.
"""
from __future__ import annotations

import re
from collections import Counter
from pathlib import Path

from paths import REQUIREMENT, ROOT, no_content, rel

SCAN = [p for p in (ROOT / "docs").rglob("*.md") if "migrating" not in p.parts]
for extra in (ROOT / "AGENTS.md", ROOT / "README.md"):
    if extra.exists():
        SCAN.append(extra)

# Canonical files that are not there yet. Keyed by repo-relative path after
# resolution, not by the literal text of the reference.
PENDING = {
    # 待写：canonical 已定，文件还没写。
    "docs/USECASE.md": "待写",
    "docs/PROBLEM.md": "待写",
    "docs/IMPLEMENTATION.md": "待写",
    "docs/README.md": "待写",
    "docs/REQUIREMENT/balance.md": "待写",
    # 待迁移：源还在 docs/migrating/，W5c 才落到 content/。
    "docs/REQUIREMENT/content/places.yaml": "待迁移",
    # 待生成：派生视图，render_and_strip 跑过才有。
    "docs/REQUIREMENT/content/generated/status.md": "待生成",
}

# A placeholder names a family of files, never one file.
PLACEHOLDER_CHARS = "<>{}*"

LINK_RE = re.compile(r"\[[^\]]*\]\(([^)]+)\)")
CODE_RE = re.compile(r"`([^`\s]+\.(?:md|yaml))`")


def targets(text: str):
    for m in LINK_RE.finditer(text):
        yield m.group(1)
    for m in CODE_RE.finditer(text):
        yield m.group(1)


def candidates(path: Path, raw: str) -> list[Path]:
    """Every place `raw` may legitimately point at, from this file."""
    if raw.startswith("/"):
        return [ROOT / raw.lstrip("/")]
    bases = [
        path.parent,
        ROOT,
        ROOT / "docs",
        ROOT / "docs/REQUIREMENT",
        ROOT / "docs/REQUIREMENT/content",
    ]
    return [base / raw for base in bases]


def pending_hit(paths) -> bool:
    """True when a candidate is a canonical file that is not written yet."""
    for p in paths:
        try:
            if p.resolve().relative_to(ROOT).as_posix() in PENDING:
                return True
        except ValueError:
            continue
    return False


def check(path: Path) -> list[str]:
    bad: list[str] = []
    text = path.read_text(encoding="utf-8")
    for raw in targets(text):
        raw = raw.strip().split("#", 1)[0].split("?", 1)[0]
        if not raw or raw.startswith(("http://", "https://", "mailto:", "#")):
            continue
        if any(c in raw for c in PLACEHOLDER_CHARS):
            continue
        cands = candidates(path, raw)
        if any(c.exists() for c in cands):
            continue
        if pending_hit(cands):
            continue
        bad.append(f"{rel(path)} -> {raw}")
    return bad


def pending_summary() -> str:
    """Why each PENDING entry is missing, so the list is read as temporary."""
    counts = Counter(PENDING.values())
    return "，".join(f"{n} 条{why}" for why, n in sorted(counts.items()))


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
    print(f"pending: {len(PENDING)} 条未计（{pending_summary()}）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
