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
  `docs/REQUIREMENT/engine.md` are the same entry.

Everything else that resolves to nothing is a broken link: it is printed and
the checker exits 1.

PENDING is a temporary exemption with a lifecycle (`content-rules.md` §9), so
the checker audits it on every run instead of trusting it:

- each entry carries a reason class (`待写` / `待生成` / `待迁移`) and a
  trigger condition — the event that makes it resolvable — so a reader knows
  when the entry must go;
- an entry whose file exists is STALE: the exemption is no longer needed and
  must be deleted in the same commit that landed the file (§9.1 rule 2);
- more than two entries of one reason class is a defect: the table is turning
  into a dumping ground (§9.1 rule 3).

Either defect is printed and exits 1 — a green `links ok` does not prove the
table is clean, because the exemption is exactly what kept it green.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from paths import REQUIREMENT, ROOT, no_content, rel

SCAN = [p for p in (ROOT / "docs").rglob("*.md") if "migrating" not in p.parts]
for extra in (ROOT / "AGENTS.md", ROOT / "README.md"):
    if extra.exists():
        SCAN.append(extra)

# Reason classes a PENDING entry may declare (§9.1 rule 1) — closed set.
REASONS = ("待写", "待生成", "待迁移")

# One reason class may hold at most this many entries (§9.1 rule 3①).
MAX_PER_REASON = 2


@dataclass(frozen=True)
class Pending:
    """One exemption: why the file is not there, and what will make it appear."""

    reason: str  # one of REASONS
    trigger: str  # the event that makes this entry resolvable, hence deletable


# Canonical files that are not there yet. Keyed by repo-relative path after
# resolution, not by the literal text of the reference. Every entry says why it
# is missing *and* what makes it deletable — the checker re-checks both.
PENDING: dict[str, Pending] = {
    "docs/README.md": Pending(
        "待写",
        "M1 通过后的发布步骤（MILESTONE.md「唯一里程碑」：发布才写 README）",
    ),
    "docs/REQUIREMENT/content/generated/status.md": Pending(
        "待生成",
        "tools/render_and_strip.py 的 preflight 改到 paths.py 的 DATA 并跑过"
        "一次（IMPLEMENTATION.md T2）",
    ),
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
    """True when a candidate is a canonical file that is not written yet.

    A stale entry does not exempt anything: its file exists, so the caller's
    `exists()` test already passed; `audit()` reports it separately.
    """
    for p in paths:
        try:
            key = p.resolve().relative_to(ROOT).as_posix()
        except ValueError:
            continue
        if key in PENDING and not (ROOT / key).exists():
            return True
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


def counts(pending: dict[str, Pending]) -> Counter:
    return Counter(p.reason for p in pending.values())


def audit(pending: dict[str, Pending]) -> list[str]:
    """Defects in the PENDING table itself: stale entries and overfull classes.

    §9.1 rule 2 (landed ⇒ delisted) and rule 3 (two defect lines). Both are
    defects, so both are reported and the checker exits 1.
    """
    problems: list[str] = []
    for key in sorted(pending):
        entry = pending[key]
        if entry.reason not in REASONS:
            problems.append(
                f"{key}: 理由类「{entry.reason}」不在闭集 {'/'.join(REASONS)} 里"
            )
        if not entry.trigger.strip():
            problems.append(
                f"{key}: 没有触发条件（§9.1 规则 1）——只说「{entry.reason}」的条目不成立，"
                "它没说什么时候该删"
            )
        if (ROOT / key).exists():
            problems.append(
                f"STALE {key} —— 文件已存在，仍列着「{entry.reason}」；"
                "按 §9.1 规则 2 同一次提交注销"
            )
    for reason, n in sorted(counts(pending).items()):
        if n > MAX_PER_REASON:
            problems.append(
                f"理由类「{reason}」{n} 条 > {MAX_PER_REASON}（§9.1 规则 3①）："
                "这一类缺的是一条该进路线图的批次，不是一两个文件"
            )
    return problems


def report_pending(pending: dict[str, Pending]) -> None:
    """One line per live exemption: path, reason class, trigger condition."""
    if not pending:
        print("pending: 0 条未计")
        return
    tally = "，".join(f"{reason} {n}" for reason, n in sorted(counts(pending).items()))
    print(f"pending: {len(pending)} 条未计（{tally}）")
    for key in sorted(pending):
        entry = pending[key]
        print(f"  {key}  [{entry.reason}] {entry.trigger}")


def main() -> int:
    problems = audit(PENDING)
    status = 1 if problems else 0
    for p in problems:
        print("pending defect: " + p)
    if not REQUIREMENT.exists():
        print(no_content(REQUIREMENT))
        print("links: 0 条（跳过检查）")
        report_pending(PENDING)
        return status
    bad: list[str] = []
    for path in SCAN:
        bad += check(path)
    if bad:
        print("missing links:")
        for b in bad:
            print("  " + b)
        status = 1
    else:
        print(f"links ok ({len(SCAN)} files)")
    report_pending(PENDING)
    return status


if __name__ == "__main__":
    raise SystemExit(main())
