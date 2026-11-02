#!/usr/bin/env python3
"""Generate table views from YAML and strip the old main tables from source notes."""
import os
import re
import yaml

R = "docs/migrating/REQUIREMENT/"
GEN = R + "generated/"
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
    open(GEN + stem + ".md", "w", encoding="utf-8").write("\n".join(out))


def render_characters(rows):
    out = ["# 角色（表）", "", "> 从 `../characters.yaml` 生成，不要手改。", "",
           "| 角色 | 性别 | 低 | 中 | 高 | 引用 |", "|---|---|---|---|---|---|"]
    for r in rows:
        v = {x["level"]: f"{x['tier']}：{x['effect']}" for x in r["versions"]}
        out.append(f"| {r['name']} | {r.get('gender','')} | {v.get('低','')} | {v.get('中','')} | {v.get('高','')} | {refs_cell(r)} |")
    open(GEN + "characters.md", "w", encoding="utf-8").write("\n".join(out) + "\n")


def add_roads_kind():
    lines = open(R + "roads.md", encoding="utf-8").read().splitlines()
    kind, m = None, {}
    for line in lines:
        if line.startswith("## "):
            kind = line[3:].strip()
        mm = re.match(r"^\| ([^|]+) \|", line)
        if mm and kind in ("一次性路面块", "永久路面块"):
            m[mm.group(1).strip()] = kind
    rows = yaml.safe_load(open(R + "roads.yaml", encoding="utf-8"))
    for r in rows:
        if r["name"] in m:
            r["kind"] = m[r["name"]]
    yaml.safe_dump(rows, open(R + "roads.yaml", "w", encoding="utf-8"),
                   allow_unicode=True, sort_keys=False)


def strip_source(stem, name_key):
    p = R + stem + ".md"
    lines = open(p, encoding="utf-8").read().splitlines()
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
    header = f"> 数据表见 `generated/{stem}.md`；源数据见 `{stem}.yaml`。本文只保留设计说明。\n"
    text = "\n".join(out)
    if "数据表见" not in text:
        text = header + "\n" + text
    open(p, "w", encoding="utf-8").write(text + "\n")


def main():
    add_roads_kind()
    for stem, name_key in LISTS.items():
        rows = yaml.safe_load(open(R + stem + ".yaml", encoding="utf-8"))
        if stem == "characters":
            render_characters(rows)
        else:
            render_generic(stem, name_key, rows)
        strip_source(stem, name_key)
        print(stem, len(rows))


if __name__ == "__main__":
    main()
