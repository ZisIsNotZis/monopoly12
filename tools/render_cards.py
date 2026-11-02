#!/usr/bin/env python3
"""Render docs/REQUIREMENT/content/generated/cards.md from content/cards.yaml."""
import sys

from paths import DATA, GENERATED, load_yaml, rel

SRC = DATA / "cards.yaml"
OUT = GENERATED / "cards.md"
ORDER = ["萌新", "标准", "热斗", "大师", "终末"]
INTRO = {
    "萌新": "第一次玩。只有常数的加减，没有大起大落。",
    "标准": "现代标准。有比例、有转移、有需要算时机的牌；开始出现整排和全场，但都是按比例、停业、收税，不是直接摧毁。",
    "热斗": "更激烈。整排、多名角色、连锁。",
    "大师": "互撕。改地图、全图削同类、隐藏选择。",
    "终末": "神仙打架。全图清场、破产、延迟大灾。",
}


def main():
    rows = load_yaml(SRC)
    if not rows:
        print(f"错误：源文件 {rel(SRC)} 不存在或为空（canonical 尚未迁移），未生成任何文件。",
              file=sys.stderr)
        return 1
    out = ["# Monopoly 12 卡表", "",
           "> 从 `../cards.yaml` 生成。合成、框架、删卡记录见 `../../cards-rules.md`。", ""]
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
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
    print(f"wrote {rel(OUT)}: {len(rows)} cards")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
