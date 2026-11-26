#!/usr/bin/env python3
"""Validate refs (targets, mod domains, axis coordinates), dedup keys, and print backlinks.

Two shapes carry `rule.effects` (content-rules.md §1.2):

- 扁平记录：`rule.effects` 在记录里一份，地址 = `slot`。
- 角色：实体一条、`versions: [v1, v2, v3]`，`rule.effects` 在**版本层**各一份，
  地址 = `slot#v<n>`（§1.2 的版本键，如 `role/T2/1#v2`）。

两种形状都遍历：`effect_units()` 把每个 `rule.effects` 容器摊成一个单元，取值域 /
`refs` 图 / `mod` 越域逐单元跑，报错带地址与版本键。版本层因此不再漏检。

判重键（`rule.axes`）走 §3.5 的**内容坐标**：`(轴坐标元组, refs 组类)`，带版本种类在
实体层取 `(各版轴坐标按 version 升序的序列, 实体的 refs 组类)`。旧的「同档三元组唯一」
已废：它的键空间是常数（≤ 3^n 个格子），卡每档 20+ 席永远装不下。
"""
from collections import Counter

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

# 效果字面量的封闭取值域（§8.2）。家是 content-rules.md §8.2，本文件是读者，
# 加值 = 改 §8.2（§6.3：加一行 = 结构变更），先改文档再加这里。
WINDOWS = tuple(f"W{i}" for i in range(0, 8)) + tuple(f"T{i}" for i in range(3, 8))
TARGETS = ("自己", "本次触发者", "本格", "前方格", "四邻格", "一块目标格", "图纸形状",
           "地块群", "街道", "一名对手", "全体座位", "区域<n×n>", "无")
OPS = ("加", "减", "设为", "乘")
LOCI = ("现金", "存款", "动量", "朝向", "骰子数", "手牌上限", "租金", "过路费",
        "物价", "证券市值", "等级", "状态剩余", "次数")
DURATIONS = ("立即", "本次窗口", "本回合", "永久")
BANDS = ("价格带", "强度带", "时长带")          # effects.yaml 头注：带引用 = `<带>/T<n>`
BAND_TIERS = tuple(f"T{i}" for i in range(1, 6))
COUNTS = ("一张", "一格", "一块", "一名", "一层", "一条", "一级", "一个", "全部", "每层")
COND_FACTS = ("进入", "被换位", "撞墙", "移动结束", "回合结束", "天界", "收束")
REL_KINDS = ("变种", "组件", "触发")            # §8.3
EDGE_KEYS = {"to", "rel"}
VARIANT_FIELDS = ("verb", "window", "target", "op", "locus", "amount", "duration")

# verb 的域不在这里抄一份 engine.md：它随 effects.yaml 的组走。组是 §8.2 的「已登记
# 动词」在内容侧的那一份清单，组里出现过的 verb 就是已登记名；参数类动词（库内带
# `op` / `locus` 的那些，如 改钱 / 改动量 / 改状态）也由库自己声明，不另立表。
GROUP_VERBS = {g["name"]: {e.get("verb") for e in g.get("effects") or []} for g in EFF}
VERBS = set().union(*GROUP_VERBS.values()) if GROUP_VERBS else set()
PARAM_VERBS = {e.get("verb") for g in EFF for e in g.get("effects") or [] if "op" in e}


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


def loc(unit, tail=""):
    """单元的可读地址：扁平记录 = `where`；版本层写版本键（§1.2），如
    `characters.yaml:「摆渡抽头」 role/T2/1#v2 rule.effects[1]`。"""
    r = unit["row"]
    if unit["ver"]:
        return f"{r['_stem']}.yaml:「{r.get('name')}」 {unit['addr']}{tail}"
    return f"{where(r)}{tail}"


def addr(r, ver=None):
    """记录的可读地址；版本层带 `#v<n>`（§1.2 的版本键）。"""
    base = str(r.get("slot") or r.get("id") or "?")
    return f"{base}#{ver}" if ver else base


def effect_units(rows, bad):
    """每个 `rule.effects` 容器摊成一个单元：{addr, effs, row, ver}。

    扁平记录一份；`versions:` 的记录逐版一份（§1.2：版本层各写 `rule.effects`）。
    `versions` 形状坏了记进 bad，不静默跳过。
    """
    units = []
    for r in rows:
        flat = (r.get("rule") or {}).get("effects")
        if flat is not None:
            units.append({"addr": addr(r), "effs": flat, "row": r, "ver": None})
        vers = r.get("versions")
        if vers is None:
            continue
        if not isinstance(vers, list) or not vers:
            bad.append(f"{where(r)} versions={vers!r} 越域（§1.2：非空的版本数组）")
            continue
        for v in vers:
            if not isinstance(v, dict) or not v.get("version"):
                bad.append(f"{where(r)} 版本项 {v!r} 缺 version（§1.2：版本键 role/<id>#v<n>）")
                continue
            ver = str(v["version"])
            effs = (v.get("rule") or {}).get("effects")
            if effs is not None and not isinstance(effs, list):
                bad.append(f"{where(r, f' {addr(r, ver)}')} rule.effects={effs!r} 越域"
                           f"（§8.1：效果是字面量数组）")
                continue
            units.append({"addr": addr(r, ver), "effs": effs or [],
                          "row": r, "ver": ver})
    return units


def band_ref(value):
    """`<带>/T<n>`，n = T1–T5（effects.yaml 头注；带的家是 balance.md）。"""
    return isinstance(value, str) and value in {f"{b}/{t}" for b in BANDS for t in BAND_TIERS}


def check_effect(unit, j, eff):
    """一条效果字面量的取值域与 `refs` 图（§8.2 / §8.3 / §8.4）。返回问题列表。"""
    at = loc(unit, f" rule.effects[{j + 1}]")
    out = []
    if not isinstance(eff, dict):
        return [f"{at} 不是字面量（§8.1：效果是一个对象）"]

    for key in ("verb", "window", "target"):
        if eff.get(key) in (None, ""):
            out.append(f"{at} 缺 {key}（§8.2：verb / window / target 必填）")
    verb = eff.get("verb")
    # VERBS 为空 = effects.yaml 还没迁移；组是 verb 的域，没有它就只能跳过，不能全判 FAIL。
    if VERBS and verb not in (None, "") and verb not in VERBS:
        out.append(f"{at} verb={verb!r} 越域（§8.2 / §8.5：只在 effects.yaml 已登记的动词里）")
    win = eff.get("window")
    if win not in (None, "") and win not in WINDOWS:
        out.append(f"{at} window={win!r} 越域（§8.2：W0–W7 或 T3–T7）")
    tgt = eff.get("target")
    if tgt not in (None, "") and tgt not in TARGETS:
        out.append(f"{at} target={tgt!r} 越域（§8.2 封闭枚举）")

    has_op, has_locus = "op" in eff, "locus" in eff
    if has_op != has_locus:
        out.append(f"{at} op / locus 只填了一个（§8.2：参数类两者同进同出）")
    elif not has_op and verb in PARAM_VERBS:
        out.append(f"{at} verb={verb!r} 是参数类，缺 op + locus（§8.2）")
    if has_op and eff["op"] not in OPS:
        out.append(f"{at} op={eff['op']!r} 越域（§8.2：{'/'.join(OPS)}）")
    if has_locus and eff["locus"] not in LOCI:
        out.append(f"{at} locus={eff['locus']!r} 越域（§8.2 封闭枚举，加一行 = 结构变更）")

    amount = eff.get("amount")
    if amount in (None, ""):
        out.append(f"{at} 缺 amount（§8.2：带引用或离散计数）")
    elif not (band_ref(amount) or amount in COUNTS):
        out.append(f"{at} amount={amount!r} 越域（§8.2：{'/'.join(BANDS)}/T1–T5，"
                   f"或离散计数 {'、'.join(COUNTS)}；裸数字 = FAIL）")
    dur = eff.get("duration")
    if dur in (None, ""):
        out.append(f"{at} 缺 duration（§8.2：立即 / 本次窗口 / 本回合 / 永久 / 带引用）")
    elif not (dur in DURATIONS or band_ref(dur)):
        out.append(f"{at} duration={dur!r} 越域（§8.2：{'/'.join(DURATIONS)}，或 <时长带>/T<n>）")

    if "mod" in eff and (not isinstance(eff["mod"], str) or eff["mod"] not in MOD_ITEMS):
        out.append(f"{at} mod={eff['mod']!r} 越域（§8.4：只收十项项名）")

    cond = eff.get("cond")
    if cond not in (None, ""):
        # `condition/<id>` 键要解到 #14 的记录；该种类还没有内容，解键这一步只能是缺口，
        # 先只验形态（§8.2：触发事实枚举，或 condition/<id> 的键）。
        if not (isinstance(cond, str) and (cond in COND_FACTS or cond.startswith("condition/"))):
            out.append(f"{at} cond={cond!r} 越域（§8.2：触发事实枚举，或 condition/<id>）")

    out.extend(check_effect_refs(unit, j))
    return out


def check_effect_refs(unit, j):
    """效果级 `refs` 图（§8.3）：`to` 命中、下标界、自指、`rel` 枚举、变种对逐字段、无环。"""
    eff = unit["effs"][j]
    edges = eff.get("refs")
    if edges is None:
        return []
    at = loc(unit, f" rule.effects[{j + 1}] refs")
    if not isinstance(edges, list):
        return [f"{at}={edges!r} 越域（§8.3：边是数组）"]
    out, n = [], len(unit["effs"])
    for k, edge in enumerate(edges):
        w = f"{at}[{k + 1}]"
        if not isinstance(edge, dict):
            out.append(f"{w}={edge!r} 越域（§8.3：边是 {{to, rel}}）")
            continue
        extra = set(edge) - EDGE_KEYS
        if extra:
            out.append(f"{w} 有表外键 {sorted(extra)}（§8.3：只有 to / rel）")
        to, rel = edge.get("to"), edge.get("rel")
        target = None
        if not isinstance(to, str) or not (to.startswith("#e") and to[2:].isdigit()):
            out.append(f"{w} to={to!r} 非法（§8.3：字面形式 #e<n>，不带记录键前缀）")
        else:
            target = int(to[2:])
            if not 1 <= target <= n:
                out.append(f"{w} to={to!r} 悬空（§8.3：1 ≤ n ≤ {n}）")
                target = None
            elif target == j + 1:
                out.append(f"{w} to={to!r} 自指（§8.3：n ≠ 本效果下标）")
        if rel not in REL_KINDS:
            out.append(f"{w} rel={rel!r} 越域（§8.3：{'/'.join(REL_KINDS)}）")
        elif rel == "变种" and target is not None:
            other = unit["effs"][target - 1]
            if not isinstance(other, dict):
                continue
            same = all(eff.get(f) == other.get(f) for f in VARIANT_FIELDS)
            if not same:
                out.append(f"{w} rel=变种 但两端 {VARIANT_FIELDS} 不逐字段相等（§8.3 第 5 条）")
            elif eff.get("mod") == other.get("mod"):
                out.append(f"{w} rel=变种 但两端 mod 相同（§8.3 第 5 条：变种靠 mod 不同）")
    out.extend(cycle_errors(unit, j))
    return out


def cycle_errors(unit, j):
    """`组件` / `触发` 边不许成环（§8.3）：从本效果出发做一次 DFS 回看。"""
    at = loc(unit, f" rule.effects[{j + 1}] refs")
    graph = {}
    for src in range(len(unit["effs"])):
        eff = unit["effs"][src]
        if not isinstance(eff, dict):
            continue
        dsts = []
        for edge in eff.get("refs") or []:
            if not isinstance(edge, dict) or edge.get("rel") not in ("组件", "触发"):
                continue
            to = edge.get("to")
            if isinstance(to, str) and to.startswith("#e") and to[2:].isdigit():
                k = int(to[2:])
                if 1 <= k <= len(unit["effs"]):
                    dsts.append(k - 1)
        graph[src] = dsts

    def reaches(start, node, seen):
        for nxt in graph.get(node, ()):
            if nxt == start:
                return True
            if nxt not in seen:
                seen.add(nxt)
                if reaches(start, nxt, seen):
                    return True
        return False

    if reaches(j, j, {j}):
        return [f"{at} 的 组件 / 触发 边成环（§8.3：这两类边拓扑可排）"]
    return []


def check_axes(units):
    """rule.axes 的形状、取值域与判重（§3.5）。

    判重键 = §3.5 的**内容坐标**：`(轴坐标元组, refs 组类)`，组类 = `refs[].target`
    去重排序后的元组（空 refs = 空元组）。按记录形状分两种口径：

    - 扁平记录：同 kind 同 tier 内内容坐标不许重复；
    - 带 `versions:` 的记录（§1.2 的角色）：同 kind 同 tier 的**不同实体**，其
      `(各版轴坐标按 version 升序的序列, 实体 refs 组类)` 不许完全相同；同一实体的
      三版之间不比（差由 `content/characters.md` 的轴步进管）。

    键空间为什么够用：轴坐标一侧 ≤ 3^n，组类一侧 ≤ 2^G（G = effects.yaml 的组数），
    保守下界 3^n × (1+G) 随 G 线性增长；卡 T3 的 83 席在 27 × 34 = 918 之内。
    旧口径「同档三元组唯一」的键空间是常数，卡写到第 13 张必撞，故废弃。
    """
    bad, missing = [], 0
    flat_seen = {}      # (kind, tier, axes, 组类) -> {addr, name, axes, cls}
    versioned = {}      # id(row) -> {row, parts: [(version, axes)], cls, valid}
    for unit in units:
        r, axes = unit["row"], unit["axes"]
        kind, tier = r.get("kind"), r.get("tier")
        if kind == "condition":     # §3.5：占卜条件无设计轴，禁填
            if axes is not None:
                bad.append(f"{loc(unit)} 占卜条件禁填 rule.axes（§3.5）")
            continue
        slot = None
        if r.get("versions"):
            slot = versioned.setdefault(
                id(r), {"row": r, "parts": [], "cls": group_class(r), "valid": True})
        if axes is None:
            missing += 1
            if slot is not None:
                slot["valid"] = False
            continue
        if not isinstance(axes, list) or not AXIS_MIN <= len(axes) <= AXIS_MAX:
            bad.append(f"{loc(unit)} rule.axes={axes!r} 越域"
                       f"（§3.5：2–{AXIS_MAX} 项，项数 = 该类的轴数）")
            if slot is not None:
                slot["valid"] = False
            continue
        out = [a for a in axes if not isinstance(a, str) or a not in AXIS_VALUES]
        if out:
            bad.append(f"{loc(unit)} rule.axes 含域外值 {out}"
                       f"（§3.5：每项 ∈ {'/'.join(AXIS_VALUES)}）")
            if slot is not None:
                slot["valid"] = False
            continue
        if slot is not None:            # 带版本：先收进本实体的签名，跨实体才比
            slot["parts"].append((unit["ver"], tuple(axes)))
            continue
        cls = group_class(r)
        key = (kind, tier, tuple(axes), cls)
        owner = flat_seen.get(key)
        if owner is None:
            flat_seen[key] = {"addr": unit["addr"], "name": r.get("name"),
                              "axes": tuple(axes), "cls": cls}
        elif owner["name"] != r.get("name"):      # 不同实体才比
            same = []
            if owner["axes"] == tuple(axes):
                same.append(f"轴坐标 {show_axes(axes)}")
            if owner["cls"] == cls:
                same.append(f"refs 组类 {show_class(cls)}")
            bad.append(f"{loc(unit)} 与「{owner['name']} {owner['addr']}」内容坐标相同"
                       f"（撞在分量：{'、'.join(same)}）"
                       f"（§3.5：同 kind 同 tier 的内容坐标不许重复）")

    # 带版本种类：按实体签名判重（同一实体的三版之间不比）
    sig_seen = {}       # (kind, tier, 版本序列, 组类) -> {addr, name, sig, cls}
    for entry in versioned.values():
        if not entry["valid"]:          # 形状 / 缺填已报，签名不完整就不比
            continue
        r = entry["row"]
        sig = tuple(sorted(entry["parts"]))
        cls = entry["cls"]
        key = (r.get("kind"), r.get("tier"), sig, cls)
        owner = sig_seen.get(key)
        if owner is None:
            sig_seen[key] = {"addr": addr(r), "name": r.get("name"),
                             "sig": dict(sig), "cls": cls}
        elif owner["name"] != r.get("name"):
            same = [f"{v} 的轴坐标 {show_axes(a)}" for v, a in sig
                    if owner["sig"].get(v) == a]
            if owner["cls"] == cls:
                same.insert(0, f"refs 组类 {show_class(cls)}")
            bad.append(f"{addr(r)}「{r.get('name')}」与「{owner['name']} {owner['addr']}」"
                       f"内容坐标相同（撞在分量：{'、'.join(same)}）"
                       f"（§3.5：同 kind 同 tier 的不同实体不许同内容坐标）")
    return bad, missing


def group_class(r):
    """`refs` 组类：`refs[].target` 去重排序（§3.5）；空 refs = 空元组。"""
    refs = r.get("refs") or []
    return tuple(sorted({x.get("target") for x in refs
                         if isinstance(x, dict) and x.get("target")}))


def show_class(cls):
    return "(" + "、".join(cls) + ")" if cls else "()"


def show_axes(axes):
    return "".join(axes) if isinstance(axes, (list, tuple)) else repr(axes)


def axis_units(rows):
    """轴坐标的单元：扁平记录一个，`versions:` 的记录逐版一个（§1.2：版本层各一份）。"""
    units = []
    for r in rows:
        vers = r.get("versions")
        if isinstance(vers, list) and vers:
            for v in vers:
                if not isinstance(v, dict) or not v.get("version"):
                    continue
                units.append({"row": r, "addr": addr(r, str(v["version"])),
                              "ver": str(v["version"]),
                              "axes": (v.get("rule") or {}).get("axes")})
        else:
            units.append({"row": r, "addr": addr(r), "ver": None,
                          "axes": (r.get("rule") or {}).get("axes")})
    return units


def check_mods(rows):
    """记录级 refs[].mod 的取值域（§3.1.2 / §8.2）。"""
    bad, alias = [], 0
    for r in rows:
        for i, ref in enumerate(r.get("refs") or []):
            w = where(r, f" refs[{i + 1}]")
            extra = set(ref) - {"target", "mod"}
            if extra:
                bad.append(f"{w} 有表外键 {sorted(extra)}（§3.1.2：只有 target / mod）")
            if "target" not in ref:
                bad.append(f"{w} 缺 target（§3.1.2：refs 的项必填 target + mod）")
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
    return bad, alias


def check_hit(unit, refs):
    """版本层效果的「refs 命中」：版本的 `rule.effects` 要落在实体 refs 命中的组里。

    characters.yaml 头注第 3 条：`refs` 是三个版本命中组的并集，版本层各自写
    `rule.effects`（§1.2），两边逐组对应。所以一条版本效果的 verb 必须出现在某个命中组
    的动词集里；不在 = 这一版用了实体 refs 没声明的组。
    """
    out = []
    hit = set()
    if not VERBS:       # 同上：命中组来自 effects.yaml，库空则无从判
        return out
    for t in refs:
        hit |= GROUP_VERBS.get(t, set())
    for j, eff in enumerate(unit["effs"]):
        if not isinstance(eff, dict):
            continue
        verb = eff.get("verb")
        if verb in (None, "") or verb in hit:
            continue
        out.append(f"{loc(unit, f' rule.effects[{j + 1}]')} "
                   f"verb={verb!r} 未被实体 refs 命中（characters.yaml 头注：refs = "
                   f"三版命中组的并集；命中组 {refs} 的动词集里没有它）")
    return out


def main():
    rows = load_rows()
    if not EFF and not rows:
        print(no_content())
        print("effects: 0, items: 0")
        return 0

    unknown, back = [], {e["name"]: [] for e in EFF}
    unknown, back = [], {e["name"]: [] for e in EFF}
    # 悬空的 `refs` 目标是**内容缺陷**，不是统计信息：content-rules.md §3.1.2 写死
    # 「解不到组 = 悬空 = FAIL」。这条曾经只 print 不进 `fails`，于是把卡片的
    # `refs[].target` 改成不存在的组、重生成生成物后，六个检查器与
    # `tools/check_all.py` 全绿（`.scratch/gates` 的 R1a 变异）。判词点名地址与坏目标。
    ref_bad = []
    for r in rows:
        for i, ref in enumerate(r.get("refs") or []):
            t = ref.get("target")
            if t is None:              # 缺 target 由 check_mods 报，这里不重复也不崩
                continue
            if t not in NAMES:
                unknown.append((r["_list"], r["name"], t))
                ref_bad.append(
                    f"{where(r, f' refs[{i + 1}]')} target={t} 不在 effects.yaml 的组名里"
                    f"（content-rules.md §3.1.2：解不到组 = 悬空 = FAIL）")
            else:
                back[t].append(r)

    shape_bad = []
    units = effect_units(rows, shape_bad)
    axes_units = axis_units(rows)
    axis_bad, axis_missing = check_axes(axes_units)
    mod_bad, alias = check_mods(rows)

    # 每个 `rule.effects` 容器跑同一条取值域校验：扁平记录与版本层只有地址不同，
    # 校验逻辑一个家（在此以前版本层整层漏检，只验过实体层 refs 与 rule.axes）。
    eff_bad, hit_bad, ver_units, ver_effs, flat_effs = [], [], [], 0, 0
    for unit in units:
        if unit["ver"] is None:
            flat_effs += len(unit["effs"])
        else:
            ver_units.append(unit)
            ver_effs += len(unit["effs"])
        for j, eff in enumerate(unit["effs"]):
            eff_bad.extend(check_effect(unit, j, eff))
        if unit["ver"] is not None:      # 版本层才比「命中实体 refs 的组」
            refs = [x["target"] for x in unit["row"].get("refs") or []]
            hit_bad.extend(check_hit(unit, refs))

    empty = [(r["_list"], r["name"]) for r in rows if not r.get("refs")]
    print(f"effects: {len(EFF)}, items: {len(rows)}")
    print("unknown refs:", unknown or "none")
    print("orphan effects:", [k for k, v in back.items() if not v] or "none")
    print("empty refs:", empty or "none")
    print(f"refs.mod：整数 z 坐标 {sum(1 for r in rows for x in r.get('refs') or [] if isinstance(x.get('mod'), int))} 处、"
          f"§8.4 项名旧写法 {alias} 处")
    print(f"rule.axes：已填 {len(axes_units) - axis_missing} 个单元、"
          f"缺 {axis_missing} 个（§3.5 必填，缺口不是 FAIL）")
    print(f"效果字面量：扁平记录 {flat_effs} 条、版本层 {ver_effs} 条（{len(ver_units)} 个版本）"
          f"逐条机检（§1.2：版本键 role/<id>#v<n>）")

    # 悬空目标排最前：它是最上游的错，后面几条常常只是它的回声（版本层的
    # `check_hit` 会因为命中组的动词集变空而连带红）。
    fails = ref_bad + shape_bad + mod_bad + axis_bad + eff_bad + hit_bad
    print("\n## refs 目标与取值域校验")
    for msg in fails:
        print("FAIL", msg)
    print("refs 目标 / mod / 轴坐标 / 版本层效果：PASS" if not fails
          else f"refs 目标 / mod / 轴坐标 / 版本层效果：FAIL {len(fails)} 处")

    print("\n## 版本层")
    for unit in ver_units:
        n = len(unit["effs"])
        print(f"- {unit['addr']}：rule.effects {n} 条")
    print(f"版本层效果：{ver_effs} 条（{len(ver_units)} 个版本）"
          f"{'PASS' if not (eff_bad or hit_bad) else f'FAIL {len(eff_bad) + len(hit_bad)} 处'}")

    print("\n## 反向引用")
    for e in EFF:
        if back[e["name"]]:
            names = "、".join(f"{x['_list']}:{x['name']}" for x in back[e["name"]][:8])
            print(f"- {e['name']}：{names}")
    return 1 if fails else 0


if __name__ == "__main__":
    raise SystemExit(main())
