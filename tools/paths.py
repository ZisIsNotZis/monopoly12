#!/usr/bin/env python3
"""Canonical paths and empty-tree handling shared by every tool.

One home for the docs layout: data lives in `docs/REQUIREMENT/content/`,
rule docs in `docs/REQUIREMENT/`. The migration-source tree under `docs/`
is read-only history — no tool reads it any more.

Run the tools as `python3 tools/<name>.py` so this module is importable.

Canonical is empty until the migration lands, so every reader must exit
cleanly instead of raising: `load_yaml` returns None for a missing file,
`no_content` prints a readable note, and each tool turns that into a
0-item report rather than a traceback.
"""
from __future__ import annotations

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
REQUIREMENT = DOCS / "REQUIREMENT"  # rule .md home
DATA = REQUIREMENT / "content"  # content .yaml home
GENERATED = DATA / "generated"  # table views rendered from .yaml


def rel(path: Path) -> str:
    """Repo-relative posix path for messages."""
    try:
        return path.resolve().relative_to(ROOT).as_posix()
    except ValueError:
        return str(path)


def load_yaml(path: Path):
    """Load a YAML file, or None when the canonical file is not there yet."""
    if not path.exists():
        return None
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def no_content(what=None) -> str:
    """Message for an empty canonical tree (migration not done yet)."""
    where = rel(Path(what)) if what else rel(DATA)
    return f"无内容：{where} 不存在或为空（canonical 尚未迁移）"


def missing(paths) -> list[str]:
    """Repo-relative names of the files that do not exist yet."""
    return [rel(p) for p in paths if not p.exists()]
