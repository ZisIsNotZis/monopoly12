#!/usr/bin/env python3
"""Render a per-type view from docs/effects.md, plus type distance and core groups."""
import itertools
from collections import defaultdict

SRC = "docs/effects.md"
OUT = "docs/content/cards-pilot.md"
TIERS = ["萌新", "标准", "热斗", "大师", "终末"]
AXES = {"获取": 6, "时机": 1, "持续": 2, "代价": 3, "信息": 1}


def load():
    rows, header = [], None
    for line in open(SRC, encoding="utf-8"):
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if cells[0] == "id":
            header = cells
            continue
        if all(set(c) <= set("-: ") for c in cells):
            continue
        if header:
            rows.append(dict(zip(header, cells)))
    return rows


def diff_vector(a, b):
    return [k for k in AXES if a.get(k) != b.get(k)]


def diff_detail(a, b, include_result=False):
    parts = [f"{k}（{a.get(k)}→{b.get(k)}）" for k in AXES if a.get(k) != b.get(k)]
    if include_result and a.get("结果") != b.get("结果"):
        parts.append(f"结果（{a.get('结果')}→{b.get('结果')}）")
    return parts


def distance(a, b):
    return sum(AXES[k] for k in diff_vector(a, b))


def core(r):
    return (r["动词"], r["目标"])


def main():
    rows = load()
    cards = [r for r in rows if r["类型"] == "卡"]

    # same-core groups
    groups = defaultdict(list)
    for r in rows:
        groups[core(r)].append(r)

    out = ["# 卡牌视图（试点）", "", "> 从 `docs/effects.md` 生成，不要手改。", ""]
    for tier in TIERS:
        tier_cards = [r for r in cards if r["档位"] == tier]
        if not tier_cards:
            continue
        out += [f"## {tier}", ""]
        for r in tier_cards:
            peers = [x["名"] for x in groups[core(r)] if x is not r]
            peer = "、".join(peers) if peers else "无同核心竞品"
            out.append(
                f"- **{r['名']}**（{r['价']}）— {r['动词']} · {r['目标']} · {r['结果']}。"
                f"同核心：{peer}。差异：{r['差异']}。"
            )
        out.append("")

    # type distance matrix using first row of each type
    reps = {}
    for r in rows:
        reps.setdefault(r["类型"], r)
    types = list(reps)
    out += ["## 类型距离向量（代表行）", "", "| 类型 | " + " | ".join(types) + " |"]
    out.append("|---|" + "---|" * len(types))
    for a in types:
        vals = []
        for b in types:
            if a == b:
                vals.append("—")
            else:
                detail = "、".join(diff_detail(reps[a], reps[b]))
                vals.append(detail + f"（{distance(reps[a], reps[b])}）")
        out.append(f"| {a} | " + " | ".join(vals) + " |")
    out.append("")

    # core groups with more than one member
    out += ["## 同核心组", ""]
    for k, members in groups.items():
        if len(members) > 1:
            names = "、".join(m["名"] for m in members)
            detail = []
            for x, y in itertools.combinations(members, 2):
                detail.append(f"{x['名']} vs {y['名']}：{'、'.join(diff_detail(x, y, True))}")
            out.append(f"- {k[0]} · {k[1]}：{names}；" + "；".join(detail))
    out.append("")

    open(OUT, "w", encoding="utf-8").write("\n".join(out))
    print(f"wrote {OUT}: {len(rows)} rows")


if __name__ == "__main__":
    main()
