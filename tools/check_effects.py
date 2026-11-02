#!/usr/bin/env python3
"""Validate refs and print backlinks across all content lists."""
from paths import DATA, load_yaml, no_content

EFF = load_yaml(DATA / "effects.yaml") or []
NAMES = {e["name"] for e in EFF}
FILES = {
    "cards": "卡", "roads": "路面", "places": "设施", "grounds": "地面",
    "events": "事件", "random-events": "随机事件",
    "divination-effects": "占卜效果", "divination-conditions": "占卜条件",
    "buildings": "建筑", "gods": "神仙", "vehicles": "载具", "maps": "地图",
    "characters": "角色", "status": "状态",
}


def load_rows():
    rows = []
    for stem, lname in FILES.items():
        for r in load_yaml(DATA / f"{stem}.yaml") or []:
            r["_list"] = lname
            rows.append(r)
    return rows


def main():
    rows = load_rows()
    if not EFF and not rows:
        print(no_content())
        print("effects: 0, items: 0")
        return 0

    unknown, back = [], {e["name"]: [] for e in EFF}
    for r in rows:
        for ref in r.get("refs") or []:
            t = ref["target"]
            if t not in NAMES:
                unknown.append((r["_list"], r["name"], t))
            else:
                back[t].append(r)

    empty = [(r["_list"], r["name"]) for r in rows if not r.get("refs")]
    print(f"effects: {len(EFF)}, items: {len(rows)}")
    print("unknown refs:", unknown or "none")
    print("orphan effects:", [k for k, v in back.items() if not v] or "none")
    print("empty refs:", empty or "none")
    print("\n## 反向引用")
    for e in EFF:
        if back[e["name"]]:
            names = "、".join(f"{x['_list']}:{x['name']}" for x in back[e["name"]][:8])
            print(f"- {e['name']}：{names}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
