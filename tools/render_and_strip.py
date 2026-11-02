#!/usr/bin/env python3
"""Generate table views from content YAML and strip the old main tables from rule docs.

Writes `docs/REQUIREMENT/content/generated/<stem>.md` and rewrites the
matching `docs/REQUIREMENT/<stem>.md`. It mutates the design tree, so it first
checks that every canonical source exists and aborts without writing anything
when the tree is not migrated yet.
"""
import re
import sys

import yaml

from paths import DATA, GENERATED, REQUIREMENT, load_yaml, rel

LISTS = {
    "roads": "路面块", "places": "设施", "grounds": "地面", "events": "事件块",
    "random-events": "事件", "divination-effects": "效果",
    "divination-conditions": "条件", "buildings": "建筑", "gods": "神仙",
    "vehicles": "载具", "maps": "地图", "characters": "角色", "status": "状态",
}


def cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def refs_cell(r):
    return "、".join(x["target"] for x in (r.get("refs") or [])) or "—"


def render_generic(stem, name_key, rows):
    keys = ["name"] + [k for k in rows[0] if k not in ("name", "refs", "versions", "kind")]
    out = [f"# {name_key}（表）", "", f"> 从 `../{stem}.yaml` 生成，不要手改。", ""]
    groups = [("", rows)]
    if "kind" in rows[0]:
        kinds = []
        for r in rows:
            if r.get("kind") not in kinds:
                kinds.append(r.get("kind"))
        groups = [(k, [r for r in rows if r.get("kind") == k]) for k in kinds]
    for kind, group in groups:
        if kind:
            out += [f"## {kind}", ""]
        header = [name_key] + keys[1:] + ["引用"]
        out += ["| " + " | ".join(header) + " |",
                "|" + "---|" * len(header)]
        for r in group:
            out.append("| " + " | ".join(str(r.get(k, "")) for k in keys) + f" | {refs_cell(r)} |")
        out.append("")
    (GENERATED / f"{stem}.md").write_text("\n".join(out), encoding="utf-8")


def render_characters(rows):
    out = ["# 角色（表）", "", "> 从 `../characters.yaml` 生成，不要手改。", "",
           "| 角色 | 性别 | 低 | 中 | 高 | 引用 |", "|---|---|---|---|---|---|"]
    for r in rows:
        v = {x["level"]: f"{x['tier']}：{x['effect']}" for x in r["versions"]}
        out.append(f"| {r['name']} | {r.get('gender','')} | {v.get('低','')} | {v.get('中','')} | {v.get('高','')} | {refs_cell(r)} |")
    (GENERATED / "characters.md").write_text("\n".join(out) + "\n", encoding="utf-8")


def add_roads_kind():
    p = REQUIREMENT / "roads.md"
    lines = p.read_text(encoding="utf-8").splitlines()
    kind, m = None, {}
    for line in lines:
        if line.startswith("## "):
            kind = line[3:].strip()
        mm = re.match(r"^\| ([^|]+) \|", line)
        if mm and kind in ("一次性路面块", "永久路面块"):
            m[mm.group(1).strip()] = kind
    rows = load_yaml(DATA / "roads.yaml") or []
    for r in rows:
        if r["name"] in m:
            r["kind"] = m[r["name"]]
    (DATA / "roads.yaml").write_text(
        yaml.safe_dump(rows, allow_unicode=True, sort_keys=False), encoding="utf-8")


def strip_source(stem, name_key):
    p = REQUIREMENT / f"{stem}.md"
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
    header = (f"> 数据表见 `content/generated/{stem}.md`；"
              f"源数据见 `content/{stem}.yaml`。本文只保留设计说明。\n")
    text = "\n".join(out)
    if "数据表见" in text:
        text = re.sub(r"^> 数据表见.*$", header.strip(), text, count=1, flags=re.M)
    else:
        text = header + "\n" + text
    p.write_text(text + "\n", encoding="utf-8")


def preflight() -> list[str]:
    problems = []
    for stem in LISTS:
        for p in (DATA / f"{stem}.yaml", REQUIREMENT / f"{stem}.md"):
            if not p.exists():
                problems.append(rel(p))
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
