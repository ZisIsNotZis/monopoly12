#!/usr/bin/env python3
"""Generate table views from content YAML and strip the old main tables from rule docs.

Writes `docs/REQUIREMENT/content/generated/<stem>.md` and, only when a design
doc still carries the pointer line, keeps that pointer accurate in
`docs/REQUIREMENT/content/<stem>.md`. It mutates the docs tree, so it first
checks that every canonical source exists and aborts without writing anything
when the tree is not migrated yet.

Three facts about the canonical tree this program must not paper over:

- the data home is `paths.DATA` (`docs/REQUIREMENT/content/`), not the rule-doc
  home; the preflight used to look in the rule-doc home and every run aborted
  (`IMPLEMENTATION.md` T2);
- three of the thirteen stems are **yaml-only** (they never had a design doc),
  so the preflight cannot demand a `.md` for them (`YAML_ONLY` below);
- the design docs are already stripped. This program does **not** insert a
  `> 数据表见 …` pointer into a doc that does not have one: adding a line to ten
  hand-written documents is an editorial change, not a generation step.
"""
import re
import sys

import yaml

from paths import DATA, GENERATED, load_yaml, rel

LISTS = {
    "roads": "路面块", "places": "设施", "grounds": "地面", "events": "事件块",
    "random-events": "事件", "divination-effects": "效果",
    "divination-conditions": "条件", "buildings": "建筑", "gods": "神仙",
    "vehicles": "载具", "maps": "地图", "characters": "角色", "status": "状态",
}

# Stems with no design doc in the canonical tree: data only, nothing to strip.
# Named here so the preflight stays a statement of fact instead of quietly
# skipping whatever happens to be missing.
YAML_ONLY = ("random-events", "divination-effects", "divination-conditions")

# The doc sits in `content/` itself, so the neighbours are `generated/` and `<stem>.yaml` —
# the same relative shape the migration reference (`docs/migrating/REQUIREMENT/`) uses.
POINTER = "> 数据表见 `generated/{stem}.md`；源数据见 `{stem}.yaml`。本文只保留设计说明。"


def cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def refs_cell(r):
    return "、".join(x.get("target", "—") for x in (r.get("refs") or [])) or "—"


def effect_cell(e):
    """One effect as a readable phrase, not a dict repr."""
    head = " ".join(x for x in (e.get("verb", ""), e.get("window", ""), e.get("target", "")) if x)
    body = f"{e.get('op', '')}{e.get('locus', '')}".strip()
    tail = " ".join(x for x in (e.get("amount", ""), e.get("duration", ""), e.get("mod", "")) if x)
    return " ".join(x for x in (head, body, tail) if x) or "—"


def effects_cell(rule):
    """All effects of one record, joined; a record with none reads `—`."""
    eff = (rule or {}).get("effects") or []
    return "；".join(effect_cell(e) for e in eff) or "—"


def verbs_cell(rule):
    return "、".join((rule or {}).get("verbs") or []) or "—"


def cell(v):
    """A table cell: `—` for absent values so no row reads as an empty gap."""
    s = "" if v is None else str(v)
    return s.replace("|", "｜") or "—"


HEADER = ["id", "槽", "档", "时机", "动词", "效果", "约束", "引用"]


def render_generic(stem, name_key, rows):
    out = [f"# {name_key}（表）", "", f"> 从 `../{stem}.yaml` 生成，不要手改。", ""]
    header = [name_key] + HEADER
    out += ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    for r in rows:
        rule = r.get("rule") or {}
        row = [
            cell(r.get("name")), cell(r.get("id")), cell(r.get("slot")),
            cell(r.get("tier")), cell(rule.get("timing")),
            verbs_cell(rule), effects_cell(rule), cell(rule.get("constraints")), refs_cell(r),
        ]
        out.append("| " + " | ".join(row) + " |")
    out.append("")
    (GENERATED / f"{stem}.md").write_text("\n".join(out), encoding="utf-8")


def render_characters(rows):
    """Characters carry `versions`, not the `level/tier/effect` triple."""
    out = ["# 角色（表）", "", "> 从 `../characters.yaml` 生成，不要手改。", "",
           "| 角色 | id | 槽 | 档 | 版本 | 动词 | 效果 | 引用 |",
           "|---|---|---|---|---|---|---|---|"]
    for r in rows:
        versions = r.get("versions") or []
        head = [cell(r.get("name")), cell(r.get("id")), cell(r.get("slot")),
                cell(r.get("tier"))]
        if not versions:
            out.append("| " + " | ".join(head + ["—", "—", "—", refs_cell(r)]) + " |")
            continue
        for i, v in enumerate(versions):
            rule = v.get("rule") or {}
            out.append("| " + " | ".join([
                head[0] if i == 0 else "", head[1] if i == 0 else "",
                head[2] if i == 0 else "", head[3] if i == 0 else "",
                str(v.get("version", "")), verbs_cell(rule), effects_cell(rule),
                refs_cell(r) if i == 0 else "",
            ]) + " |")
    (GENERATED / "characters.md").write_text("\n".join(out) + "\n", encoding="utf-8")


def add_roads_kind():
    """Copy the one-shot / forever split from the design doc into roads.yaml.

    The canonical design doc has no such table, so the normal path is "find
    nothing, write nothing". Rewriting roads.yaml when nothing was found would
    drop the 40-line comment header that carries the file's own rules.
    """
    p = DATA / "roads.md"
    if not p.exists():
        return
    lines = p.read_text(encoding="utf-8").splitlines()
    kind, m = None, {}
    for line in lines:
        if line.startswith("## "):
            kind = line[3:].strip()
        mm = re.match(r"^\| ([^|]+) \|", line)
        if mm and kind in ("一次性路面块", "永久路面块"):
            m[mm.group(1).strip()] = kind
    if not m:
        return
    rows = load_yaml(DATA / "roads.yaml") or []
    for r in rows:
        if r["name"] in m:
            r["kind"] = m[r["name"]]
    (DATA / "roads.yaml").write_text(
        yaml.safe_dump(rows, allow_unicode=True, sort_keys=False), encoding="utf-8")


def strip_source(stem, name_key):
    """Keep an existing pointer line accurate; never insert one."""
    p = DATA / f"{stem}.md"
    if not p.exists():
        return
    lines = p.read_text(encoding="utf-8").splitlines()
    out, i = [], 0
    while i < len(lines):
        if i + 1 < len(lines) and lines[i].startswith("|") and re.match(r"^\|[-| :]+\|$", lines[i + 1]):
            c = cells(lines[i])
            if c and c[0] == name_key and len(c) > 1 and c[1] in ("档位", "低档", "槽", "性别"):
                i += 2
                while i < len(lines) and lines[i].startswith("|"):
                    i += 1
                continue
        out.append(lines[i])
        i += 1
    text = "\n".join(out)
    if "数据表见" not in text:
        return  # nothing to keep in sync: the doc is already design-only
    text = re.sub(r"^> 数据表见.*$", POINTER.format(stem=stem), text, count=1, flags=re.M)
    if text != "\n".join(lines):
        p.write_text(text + "\n", encoding="utf-8")


def preflight() -> list[str]:
    problems = []
    for stem in LISTS:
        src = DATA / f"{stem}.yaml"
        if not src.exists():
            problems.append(rel(src))
        if stem in YAML_ONLY:
            continue
        doc = DATA / f"{stem}.md"
        if not doc.exists():
            problems.append(rel(doc))
    return problems


def main():
    problems = preflight()
    if problems:
        print("错误：canonical 尚未迁移或缺少源文件，未写入任何文件。缺：", file=sys.stderr)
        for p in problems:
            print("  " + p, file=sys.stderr)
        return 1
    GENERATED.mkdir(parents=True, exist_ok=True)
    add_roads_kind()
    for stem, name_key in LISTS.items():
        rows = load_yaml(DATA / f"{stem}.yaml") or []
        if stem == "characters":
            render_characters(rows)
        else:
            render_generic(stem, name_key, rows)
        strip_source(stem, name_key)
        print(stem, len(rows))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
