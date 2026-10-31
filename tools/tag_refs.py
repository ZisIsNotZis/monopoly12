#!/usr/bin/env python3
"""First-pass ref tagging for migrated lists. Approximate; refine by hand."""
import os
import yaml

R = "docs/3_REQUIREMENT/"
KEYS = {
    "roads": ["效果"], "places": ["进入时"], "grounds": ["盖房时"],
    "events": ["移动结束时在四邻"], "random-events": ["效果"],
    "divination-effects": ["效果"], "buildings": ["功能"],
    "gods": ["附身时", "附身期间", "移动结束后"],
    "vehicles": ["撞墙响应", "它解决的问题"],
}
RULES = [
    ("住院", "改状态·住院·短"), ("入狱", "改状态·入狱"),
    ("跳过", "改状态·跳过"), ("梦游", "改状态·跳过"),
    ("朝向", "改朝向"), ("地雷", "换块·陷阱"), ("炸药", "换块·陷阱"),
    ("传送", "换块·传送"), ("搬家", "换块·搬家"), ("转盘", "换块·转盘"),
    ("换位", "换位"), ("收费站", "换块·收费"), ("停业", "加持续·停业"),
    ("涨价", "加持续·涨价"), ("租金 ×2", "加持续·涨价"),
    ("不能用卡", "加持续·封口"), ("状态剩余", "加持续·状态"),
    ("抽", "抽卡"), ("弃", "弃卡"), ("查看", "查看"),
    ("按图纸", "改归属·整片"), ("占为己有", "改归属·单栋"),
    ("买", "改归属·单栋"), ("卖", "改归属·单栋"), ("归属", "改归属·单栋"),
    ("降", "改状态·建筑降级"), ("拆", "改状态·建筑降级"),
    ("升", "改状态·建筑升级"), ("加盖", "改状态·建筑升级"),
    ("移除", "改状态·解除"), ("解除", "改状态·解除"),
    ("神仙", "改状态·神仙"), ("附身", "改状态·神仙"),
    ("护身", "改状态·护身"), ("免疫", "改状态·护身"),
    ("残疾", "改状态·残疾"), ("挖掘", "增块·路"), ("虚空 →", "增块·路"),
    ("断桥", "删块"), ("变回虚空", "删块"), ("领域", "领域"),
    ("回收", "回收"), ("回响", "回响"), ("引爆", "触发"),
    ("支付", "改钱·中额"), ("钱", "改钱·中额"), ("现金", "改钱·中额"),
    ("存款", "改钱·中额"), ("动量", "改动量·动量"),
]


def main():
    for stem, keys in KEYS.items():
        p = f"{R}{stem}.yaml"
        if not os.path.exists(p):
            continue
        rows = yaml.safe_load(open(p, encoding="utf-8"))
        for r in rows:
            if r.get("refs"):
                continue
            text = " ".join(str(r.get(k, "")) for k in keys if r.get(k))
            for kw, target in RULES:
                if kw in text:
                    r["refs"] = [{"target": target, "mod": 0}]
                    break
        yaml.safe_dump(rows, open(p, "w", encoding="utf-8"), allow_unicode=True, sort_keys=False)
        print(stem, len(rows))


if __name__ == "__main__":
    main()
