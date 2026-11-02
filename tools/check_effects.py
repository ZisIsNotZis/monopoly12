#!/usr/bin/env python3
"""Validate refs (targets, mod domains, axis coordinates) and print backlinks."""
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

# `mod` 的两处同名不同物（content-rules.md §3.1.2 / §8.2）：
#   - 效果字面量 `rule.effects[].mod`：§8.4 的差项，闭集 = 下面十项，只收项名。
#   - 记录级 `refs[].mod`：3D 的 z 坐标，收整数 0–99；十项项名是旧写法（按表序 1–10 读）。
# 文档是这两条取值域的家（§8.2 / §8.4 / §3.1.2），本文件只是它的读者。
MOD_ITEMS = ("幅度", "时限", "频次", "方向", "范围",
             "选择权", "牌源去向", "作用层", "触发方式", "可见性")
Z_MAX = 99          # §3.1.2：记录级 z 坐标 0–99，0 = 基线
AXIS_VALUES = ("A", "B", "M")   # §3.5：轴坐标每项的闭集
AXIS_MIN, AXIS_MAX = 2, 4       # design.md §2.1：每个种类的设计轴 2–4 条


def load_rows():
    rows = []
    for stem, lname in FILES.items():
        for r in load_yaml(DATA / f"{stem}.yaml") or []:
            r["_list"] = lname
            r["_stem"] = stem
            rows.append(r)
    return rows


def where(r, tail=""):
    return f"{r['_stem']}.yaml:{r.get('slot') or r.get('id')}「{r.get('name')}」{tail}"


def check_mods(rows):
    """记录级 refs[].mod 与效果字面量 mod 的取值域（§3.1.2 / §8.2）。"""
    bad, alias = [], 0
    for r in rows:
        for i, ref in enumerate(r.get("refs") or []):
            w = where(r, f" refs[{i + 1}]")
            extra = set(ref) - {"target", "mod"}
            if extra:
                bad.append(f"{w} 有表外键 {sorted(extra)}（§3.1.2：只有 target / mod）")
            if "mod" not in ref:
                bad.append(f"{w} 缺 mod（§3.1.2：refs 的项必填 target + mod）")
                continue
            m = ref["mod"]
            if isinstance(m, bool) or not isinstance(m, (int, str)):
                bad.append(f"{w} mod={m!r} 类型越域（§3.1.2：整数 0–99，或 §8.4 项名的旧写法）")
            elif isinstance(m, str):
                if m in MOD_ITEMS:
                    alias += 1
                else:
                    bad.append(f"{w} mod={m!r} 越域（§8.4 十项：{'、'.join(MOD_ITEMS)}）")
            elif not 0 <= m <= Z_MAX:
                bad.append(f"{w} mod={m} 越域（§3.1.2：z 坐标 0–{Z_MAX}，0 = 基线）")
        for j, eff in enumerate((r.get("rule") or {}).get("effects") or []):
            if "mod" not in eff:
                continue
            m = eff["mod"]
            if not isinstance(m, str) or m not in MOD_ITEMS:
                bad.append(f"{where(r, f' rule.effects[{j + 1}]')} mod={m!r} 越域"
                           f"（§8.2 / §8.4：效果字面量的 mod 只收十项项名）")
    return bad, alias


def check_axes(rows):
    """rule.axes 的形状、取值域与「同 kind 同 tier 三元组不重复」（§3.5）。"""
    bad, seen, missing = [], {}, 0
    for r in rows:
        rule = r.get("rule") or {}
        axes = rule.get("axes")
        if r.get("kind") == "condition":     # §3.5：占卜条件无设计轴，禁填
            if axes is not None:
                bad.append(f"{where(r)} 占卜条件禁填 rule.axes（§3.5）")
            continue
        if axes is None:
            missing += 1
            continue
        if not isinstance(axes, list) or not AXIS_MIN <= len(axes) <= AXIS_MAX:
            bad.append(f"{where(r)} rule.axes={axes!r} 越域（§3.5：2–{AXIS_MAX} 项，项数 = 该类的轴数）")
            continue
        out = [a for a in axes if not isinstance(a, str) or a not in AXIS_VALUES]
        if out:
            bad.append(f"{where(r)} rule.axes 含域外值 {out}（§3.5：每项 ∈ {'/'.join(AXIS_VALUES)}）")
            continue
        key = (r.get("kind"), r.get("tier"), tuple(axes))
        if key in seen:
            bad.append(f"{where(r)} 与「{seen[key]}」的轴坐标 {axes} 相同"
                       f"（§3.5：同 kind 同 tier 的三元组不许重复）")
        else:
            seen[key] = r.get("name")
    return bad, missing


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

    mod_bad, alias = check_mods(rows)
    axis_bad, axis_missing = check_axes(rows)

    empty = [(r["_list"], r["name"]) for r in rows if not r.get("refs")]
    print(f"effects: {len(EFF)}, items: {len(rows)}")
    print("unknown refs:", unknown or "none")
    print("orphan effects:", [k for k, v in back.items() if not v] or "none")
    print("empty refs:", empty or "none")
    print(f"refs.mod：整数 z 坐标 {sum(1 for r in rows for x in r.get('refs') or [] if isinstance(x.get('mod'), int))} 处、"
          f"§8.4 项名旧写法 {alias} 处")
    print(f"rule.axes：已填 {len(rows) - axis_missing} 条、缺 {axis_missing} 条（§3.5 必填，缺口不是 FAIL）")

    fails = mod_bad + axis_bad
    print("\n## 取值域校验")
    for msg in fails:
        print("FAIL", msg)
    print("mod / 轴坐标：PASS" if not fails else f"mod / 轴坐标：FAIL {len(fails)} 处")

    print("\n## 反向引用")
    for e in EFF:
        if back[e["name"]]:
            names = "、".join(f"{x['_list']}:{x['name']}" for x in back[e["name"]][:8])
            print(f"- {e['name']}：{names}")
    return 1 if fails else 0


if __name__ == "__main__":
    raise SystemExit(main())
