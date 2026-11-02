#!/usr/bin/env python3
"""Render docs/migrating/REQUIREMENT/generated/cards.md from cards.yaml."""
import yaml

SRC = "docs/migrating/REQUIREMENT/cards.yaml"
OUT = "docs/migrating/REQUIREMENT/generated/cards.md"
ORDER = ["萌新", "标准", "热斗", "大师", "终末"]
INTRO = {
    "萌新": "第一次玩。只有常数的加减，没有大起大落。",
    "标准": "现代标准。有比例、有转移、有需要算时机的牌；开始出现整排和全场，但都是按比例、停业、收税，不是直接摧毁。",
    "热斗": "更激烈。整排、多名角色、连锁。",
    "大师": "互撕。改地图、全图削同类、隐藏选择。",
    "终末": "神仙打架。全图清场、破产、延迟大灾。",
}


def main():
    rows = yaml.safe_load(open(SRC, encoding="utf-8"))
    out = ["# Monopoly 12 卡表", "",
           "> 从 `../cards.yaml` 生成。合成、框架、删卡记录见 `../cards-rules.md`。", ""]
    for tier in ORDER:
        group = [r for r in rows if r["tier"] == tier]
        if not group:
            continue
        out += [f"## {tier}", "", INTRO.get(tier, ""), ""]
        arches = []
        for r in group:
            if r["archetype"] not in arches:
                arches.append(r["archetype"])
        for arch in arches:
            out += [f"### {arch}", "",
                    "| 卡 | 价 | 时机 | 效果 | 引用 | 备注 |",
                    "|---|---|---|---|---|---|"]
            for r in group:
                if r["archetype"] != arch:
                    continue
                refs = [x["target"] for x in (r.get("refs") or [])]
                ref = "、".join(refs) or "—"
                out.append(f"| {r['name']} | {r['price']} | {r['timing']} | {r['effect']} | {ref} | {r.get('note','')} |")
            out.append("")
    open(OUT, "w", encoding="utf-8").write("\n".join(out) + "\n")
    print(f"wrote {OUT}: {len(rows)} cards")


if __name__ == "__main__":
    main()
