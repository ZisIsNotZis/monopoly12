#!/usr/bin/env python3
"""Custom migration for characters (3 versions + gender) and status (slots)."""
import re
import yaml

R = "docs/3_REQUIREMENT/"
RULES = [
    ("住院", "改状态·住院·短"), ("入狱", "改状态·入狱"),
    ("跳过", "改状态·跳过"), ("动量", "改状态·动量"),
    ("租金", "改钱·中额"), ("收租", "改钱·中额"), ("支付", "改钱·中额"),
    ("现金", "改钱·中额"), ("免疫", "改状态·护身"), ("护身", "改状态·护身"),
    ("抽", "抽卡"), ("弃", "弃卡"), ("查看", "查看"),
    ("降", "改状态·建筑降级"), ("拆", "改状态·建筑降级"),
    ("升", "改状态·建筑升级"), ("加盖", "改状态·建筑升级"),
    ("移除", "改状态·解除"), ("解除", "改状态·解除"),
    ("神仙", "改状态·神仙"), ("附身", "改状态·神仙"),
    ("残疾", "改状态·残疾"),
]


def tag(text):
    for k, v in RULES:
        if k in text:
            return v
    return None


def cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def migrate_characters():
    text = open(R + "characters.md", encoding="utf-8").read().splitlines()
    gender = {}
    rows = []
    for i, line in enumerate(text):
        if not line.startswith("|"):
            continue
        c = cells(line)
        if len(c) == 5 and c[1] in ("男", "女") and c[3] and c[4] in ("男", "女"):
            gender[c[0]] = c[1]
            gender[c[3]] = c[4]
        if len(c) == 7 and c[1] in ("萌新", "标准", "热斗", "大师", "终末"):
            name = c[0]
            versions = [
                {"level": "低", "tier": c[1], "effect": c[4]},
                {"level": "中", "tier": c[2], "effect": c[5]},
                {"level": "高", "tier": c[3], "effect": c[6]},
            ]
            text_all = " ".join(v["effect"] for v in versions)
            ref = tag(text_all)
            rows.append({
                "name": name,
                "gender": gender.get(name, ""),
                "versions": versions,
                "refs": [{"target": ref, "mod": 0}] if ref else [],
            })
    yaml.safe_dump(rows, open(R + "characters.yaml", "w", encoding="utf-8"),
                   allow_unicode=True, sort_keys=False)
    print("characters", len(rows))


def migrate_status():
    text = open(R + "status.md", encoding="utf-8").read().splitlines()
    rows = []
    for line in text:
        if not line.startswith("|"):
            continue
        c = cells(line)
        if len(c) == 6 and c[1] in ("绑定", "人物", "物理"):
            text_all = c[4]
            ref = tag(text_all)
            rows.append({
                "name": c[0], "slot": c[1], "nature": c[2],
                "duration": c[3], "effect": c[4], "source": c[5],
                "refs": [{"target": ref, "mod": 0}] if ref else [],
            })
    yaml.safe_dump(rows, open(R + "status.yaml", "w", encoding="utf-8"),
                   allow_unicode=True, sort_keys=False)
    print("status", len(rows))


if __name__ == "__main__":
    migrate_characters()
    migrate_status()
