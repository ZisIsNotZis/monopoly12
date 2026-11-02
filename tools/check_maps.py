#!/usr/bin/env python3
"""Validate `content/maps.yaml`: schema whitelist, slots, refs, 五带几何.

Sources (no fact is re-invented here):
  - 字段白名单 / 席位名式      -> `content-rules.md` §3.2「地图」行、§4.1
  - 五带切点与四条性质         -> `world.md` §2.1（纯几何 / 半开区间 / 严格递增 / 格数守恒）
  - 签名机制前缀、档位标注、预置清单 -> `content/maps.md`「槽位与数量」
  - `refs.target` 逐字命中     -> `content/effects.yaml` 的组名
  - 幻想三元组查重（闸 3）      -> `content-rules.md` §5.1

Exit 0 = every check passed. Exit 1 = the FAIL lines below the header.
`board:` is checked as a pending field group: `content-rules.md` §3.1 does not
register 地图几何 yet (reported as a base defect, not fixed here).
"""
from __future__ import annotations

import re
import sys

from paths import DATA, load_yaml, no_content, rel

BANDS = ["原点带", "市镇带", "机械带", "潮汐带", "边缘带"]
FACTIONS = ["账房", "地契行会", "工坊", "神庙", "新闻社", "黑市", "道路局", "边陲拓荒者", "竞技场"]
SIG_PREFIX = ["路线", "时间", "经济", "棋盘结构", "初始局面"]
TIERS = [f"T{n}" for n in range(1, 6)]

# content-rules §3.2「地图」行：共用核 ∪ 必填增量 ∪ 可填（禁填 balance.* 与 version）
TOP = {"id", "kind", "slot", "name", "tier", "tags", "relations", "rule", "canon",
       "presentation", "charm", "mastery", "provenance", "refs", "board"}
SUB = {
    "canon": {"带", "faction", "bio", "name_reason", "hints"},
    "rule": {"verbs", "timing", "effects", "axes"},   # axes: content-rules.md §3.5
    "presentation": {"silhouette", "palette", "icon", "lines", "motion"},
    "charm": {"surface", "play", "story", "table", "collection", "identity"},
    "mastery": {"learning_gate"},
    "provenance": {"origin", "references", "author", "status"},
    "board": {"尺寸", "锚点", "max_r", "切点", "带", "带格数", "签名", "签名档",
              "首圈", "预置", "初始局面"},
}
REQUIRED = {"id", "kind", "slot", "name", "tier", "canon", "rule", "refs", "board",
            "presentation", "charm", "provenance"}
REQ_SUB = {
    "canon": {"带", "bio", "name_reason"},
    "rule": {"verbs", "timing", "effects", "axes"},   # axes: content-rules.md §3.5
    "presentation": {"silhouette", "palette"},
    "charm": {"story"},
    "provenance": {"origin", "references", "status"},
    "board": {"尺寸", "锚点", "max_r", "切点", "带", "带格数", "签名", "签名档",
              "首圈", "预置", "初始局面"},
}
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
SLOT_RE = re.compile(r"^map/(T[1-5])/(\d+)$")
BAND_REF_RE = re.compile(r"^(价格带|强度带|时长带)/T[1-5]$")

FAILS: list[str] = []


def fail(where: str, msg: str) -> None:
    FAILS.append(f"FAIL {where}: {msg}")


def effect_groups() -> dict[str, set[str]]:
    """effects.yaml 组名 -> 该组用到的 verb 集合（refs.target 的词表 + 一致性检查）。"""
    groups: dict[str, set[str]] = {}
    for g in load_yaml(DATA / "effects.yaml") or []:
        verbs = {e.get("verb") for e in g.get("effects") or [] if e.get("verb")}
        groups[g["name"]] = verbs
    return groups


def hist(cols: int, rows: int, anchor: list[int]) -> list[int]:
    """r -> 格数。r(c) = 到锚点的网格最短步数（4-邻接，纯几何，world.md §2.1）。"""
    c0, r0 = anchor
    out = [0] * (cols + rows)
    for c in range(cols):
        for r in range(rows):
            out[abs(c - c0) + abs(r - r0)] += 1
    return out


def check_board(m: dict, refs_name: str) -> None:
    b = m["board"]
    size = b["尺寸"] or {}
    cols, rows = size.get("列"), size.get("行")
    if not isinstance(cols, int) or not isinstance(rows, int) or cols < 3 or rows < 3:
        fail(refs_name, "board.尺寸 的 列/行 必须是 ≥3 的整数")
        return
    anchor = b["锚点"] or []
    if (not isinstance(anchor, list) or len(anchor) != 2
            or not all(isinstance(x, int) for x in anchor)
            or not (0 <= anchor[0] < cols and 0 <= anchor[1] < rows)):
        fail(refs_name, f"board.锚点 必须是 [列, 行]，落在 {cols}×{rows} 内")
        return

    h = hist(cols, rows, anchor)
    max_r = max(i for i, n in enumerate(h) if n)
    if b["max_r"] != max_r:
        fail(refs_name, f"board.max_r={b['max_r']} 与实测曼哈顿最远距离 {max_r} 不等（切点必须纯几何）")

    cuts = b["切点"]
    if not isinstance(cuts, list) or len(cuts) > 4:
        fail(refs_name, "board.切点 必须是 0–4 个整数的列表")
        return
    if any(not isinstance(t, int) for t in cuts):
        fail(refs_name, "board.切点 的元素必须是整数")
        return
    if any(cuts[i] >= cuts[i + 1] for i in range(len(cuts) - 1)):
        fail(refs_name, f"board.切点 {cuts} 不是严格递增")
    if any(t < 1 or t > max_r for t in cuts):
        fail(refs_name, f"board.切点 {cuts} 越界：每个 t 必须满足 1 ≤ t ≤ max_r={max_r}")

    bands = b["带"]
    if not isinstance(bands, list) or len(bands) != len(cuts) + 1:
        fail(refs_name, f"board.带 必须有 len(切点)+1={len(cuts) + 1} 项（切点把 r 切成同样多段）")
        return
    if any(x not in BANDS for x in bands):
        fail(refs_name, f"board.带 {bands} 含五带枚举以外的值")
    if len(set(bands)) != len(bands):
        fail(refs_name, f"board.带 {bands} 有重复名")
    if len(bands) > 2:
        fail(refs_name, f"board.带 {bands} 跨 {len(bands)} 带；world.md §2.1 上限是两带")
    if m["canon"].get("带") not in bands:
        fail(refs_name, f"canon.带={m['canon'].get('带')} 不在 board.带 {bands} 之内（主带必须是图内的一带）")

    # 半开区间 [t_i, t_{i+1}) 切分 r，逐段格数守恒
    edges = [0] + list(cuts) + [max_r + 1]
    counted = [sum(h[edges[i]:edges[i + 1]]) for i in range(len(edges) - 1)]
    if b["带格数"] != counted:
        fail(refs_name, f"board.带格数 {b['带格数']} 与半开区间实算 {counted} 不等")
    if sum(counted) != cols * rows:
        fail(refs_name, f"格数不守恒：{sum(counted)} ≠ {cols}×{rows}")

    sig = b["签名"]
    if not isinstance(sig, str) or not sig.strip():
        fail(refs_name, "board.签名 不能为空（一条图一条签名机制）")
    else:
        head = sig.split("：", 1)[0]
        used = [p for p in SIG_PREFIX if p in head]
        if not used:
            fail(refs_name, f"board.签名「{sig}」没有以五类前缀开头：{SIG_PREFIX}")
        if len(used) > 2:
            fail(refs_name, f"board.签名 前缀拼了 {len(used)} 类，上限 1 + 附加 1 类")

    if b["签名档"] not in TIERS:
        fail(refs_name, f"board.签名档={b['签名档']} 不在 T1–T5")
        return

    ground_n = 0
    for p in b["预置"]:
        if set(p) - {"kind", "块", "数量", "档", "待绑定", "id"}:
            fail(refs_name, f"board.预置 有白名单外的键 {sorted(set(p) - {'kind', '块', '数量', '档', '待绑定', 'id'})}")
        if p.get("kind") not in {"road", "ground", "site", "building", "event"}:
            fail(refs_name, f"board.预置 的 kind={p.get('kind')} 不在已有块种类内")
        if p.get("档") not in TIERS:
            fail(refs_name, f"board.预置「{p.get('块')}」缺 T1–T5 的 档")
        if not isinstance(p.get("数量"), int) or p["数量"] < 1:
            fail(refs_name, f"board.预置「{p.get('块')}」的 数量 必须是 ≥1 的整数")
            continue
        if p.get("kind") == "ground":
            ground_n += p["数量"]
            if p.get("档") and TIERS.index(p["档"]) > TIERS.index(m["tier"]):
                fail(refs_name, f"特殊地面「{p.get('块')}」档 {p['档']} 高于地图档 {m['tier']}")
    if ground_n and not 2 <= ground_n <= 4:
        fail(refs_name, f"特殊地面合计 {ground_n} 块；content/maps.md 要求每张 2–4 块")

    # 地图档 = 签名档与预置档里最高的一条（档位标注槽）
    top = max([b["签名档"]] + [p["档"] for p in b["预置"] if p.get("档") in TIERS],
              key=TIERS.index)
    if top != m["tier"]:
        fail(refs_name, f"tier={m['tier']} 与标注里最高的档 {top} 不一致（档位 = 最高标注）")

    init = b["初始局面"] or {}
    for k in ("起始格", "现金", "手牌", "载具", "朝向"):
        if k not in init:
            fail(refs_name, f"board.初始局面 缺「{k}」（content/maps.md 初始局面槽）")
    if set(init) - {"起始格", "现金", "手牌", "载具", "朝向"}:
        fail(refs_name, f"board.初始局面 有白名单外的键 {sorted(set(init) - {'起始格', '现金', '手牌', '载具', '朝向'})}")
    st = init.get("起始格")
    if (not isinstance(st, list) or len(st) != 2 or not all(isinstance(x, int) for x in st)
            or not (0 <= st[0] < cols and 0 <= st[1] < rows)):
        fail(refs_name, f"board.初始局面.起始格={st} 必须是落在 {cols}×{rows} 内的 [列, 行]")
    if "现金" in init and not BAND_REF_RE.match(str(init["现金"])):
        fail(refs_name, f"board.初始局面.现金={init['现金']} 不是带引用（不写裸数字）")
    if "手牌" in init and not isinstance(init["手牌"], int):
        fail(refs_name, "board.初始局面.手牌 必须是整数张数")
    if "朝向" in init and init["朝向"] not in {"东", "南", "西", "北"}:
        fail(refs_name, f"board.初始局面.朝向={init['朝向']} 不在 东南西北")


def check_record(m: dict, seen: dict, groups: dict[str, set[str]]) -> list[str]:
    rid = m.get("id", "?")
    where = f"map/{rid}"
    keys = set(m)
    if keys - TOP:
        fail(where, f"白名单外的键 {sorted(keys - TOP)}（content-rules §3.1「不在表内的字段一律不存在」）")
    if REQUIRED - keys:
        fail(where, f"缺共用核 / 必填字段 {sorted(REQUIRED - keys)}")
    for blk, allowed in SUB.items():
        v = m.get(blk)
        if not isinstance(v, dict):
            if blk in REQUIRED:
                fail(where, f"{blk} 必须是映射")
            continue
        if set(v) - allowed:
            fail(where, f"{blk} 有 {blk} 白名单外的键 {sorted(set(v) - allowed)}")
        if REQ_SUB.get(blk, set()) - set(v):
            fail(where, f"{blk} 缺必填键 {sorted(REQ_SUB.get(blk, set()) - set(v))}")
    if "balance" in m or "version" in m:
        fail(where, "地图禁填 balance.* 与 version")

    if m.get("kind") != "map":
        fail(where, f"kind={m.get('kind')} ≠ map")
    slot = m.get("slot", "")
    sm = SLOT_RE.match(slot)
    if not sm:
        fail(where, f"slot「{slot}」不符合 §4.1 的 map/T<n>/<k>")
    elif sm.group(1) != m.get("tier"):
        fail(where, f"slot 档 {sm.group(1)} 与 tier={m.get('tier')} 不一致")
    if not ID_RE.match(rid):
        fail(where, f"id「{rid}」不是 ASCII slug")
    if rid in seen:
        fail(where, "id 与本文件另一条重复")
    seen[rid] = 1

    if len(m.get("name", "")) not in (2, 3, 4):
        fail(where, f"name「{m.get('name')}」不在 world.md §4.2 地名的 2–4 字预算内")

    rule = m.get("rule") or {}
    refs = m.get("refs") or []
    if bool(rule.get("verbs")) != bool(rule.get("effects")) or bool(rule["effects"]) != bool(refs):
        fail(where, "rule.verbs / rule.effects / refs 三者必须同时为空或同时非空")
    for v in rule.get("verbs") or []:
        for eff in rule.get("effects") or []:
            if eff.get("verb") == v:
                break
        else:
            fail(where, f"rule.verbs 的「{v}」在 rule.effects 里没有对应字面量")
    for eff in rule.get("effects") or []:
        for k in ("verb", "window", "target", "amount", "duration"):
            if k not in eff:
                fail(where, f"rule.effects 的字面量缺必填「{k}」（§8.2）")
        for k in ("amount", "duration"):
            v = eff.get(k)
            # `amount` / `duration` 只允许带引用或离散枚举（§8.2）：带引用自带 T<n>，先放过
            if isinstance(v, str) and BAND_REF_RE.match(v):
                continue
            if isinstance(v, (int, float)) or (isinstance(v, str) and re.search(r"\d", v)):
                fail(where, f"rule.effects.{k}={v} 疑似裸数字（只写带引用或离散枚举）")
    for r in refs:
        if set(r) != {"target", "mod"}:
            fail(where, f"refs 的项只能是 {target:…, mod:…}，得到 {sorted(r)}")
            continue
        if r["target"] not in groups:
            fail(where, f"refs.target「{r['target']}」不在 effects.yaml 的组名里（逐字命中）")
        elif rule.get("verbs") and not (groups[r["target"]] & set(rule["verbs"])):
            fail(where, f"refs.target「{r['target']}」的 verb 与 rule.verbs 无交集")
        if not isinstance(r["mod"], int) or not 0 <= r["mod"] <= 10:
            fail(where, f"refs.mod={r['mod']} 不在 0–10")

    canon = m.get("canon") or {}
    if canon.get("带") not in BANDS:
        fail(where, f"canon.带={canon.get('带')} 不在五带枚举")
    if "faction" in canon and canon["faction"] not in FACTIONS:
        fail(where, f"canon.faction={canon['faction']} 不在九势力")
    prov = m.get("provenance") or {}
    refs_triple = prov.get("references") or []
    if not refs_triple:
        fail(where, "provenance.references 必填（含主题卡，§3.2）")
    for t in refs_triple:
        parts = str(t).split("/")
        if len(parts) != 3 or parts[0] not in BANDS or parts[1] not in FACTIONS or not parts[2]:
            fail(where, f"provenance.references「{t}」不是 <带>/<势力>/<母题> 三元组")
    if refs_triple and all(isinstance(t, str) for t in refs_triple):
        if not any(t.split("/")[0] == canon.get("带") for t in refs_triple):
            fail(where, "provenance.references 没有一条与 canon.带 同带（闸 3 的三元组要能对上）")
    if prov.get("status") not in {"draft", "reviewed", "accepted"}:
        fail(where, f"provenance.status={prov.get('status')} 不在 draft/reviewed/accepted")
    return [str(t) for t in refs_triple]


def main() -> int:
    path = DATA / "maps.yaml"
    rows = load_yaml(path)
    if not rows:
        print(no_content(path))
        return 0
    if not isinstance(rows, list):
        print(f"FAIL {rel(path)}: 顶层必须是记录列表")
        return 1
    groups = effect_groups()
    seen: dict[str, int] = {}
    triples: dict[str, str] = {}
    names: dict[str, str] = {}
    bands: set[str] = set()
    for m in rows:
        tri = check_record(m, seen, groups)
        names[m.get("name", "?")] = m.get("id", "?")
        bands.add((m.get("canon") or {}).get("带"))
        for t in tri:
            if t in triples:
                fail(f"map/{m.get('id')}", f"幻想三元组「{t}」与 map/{triples[t]} 相同（§5.1 闸 3）")
            triples[t] = m.get("id")
        if isinstance(m.get("board"), dict):
            check_board(m, f"map/{m.get('id')}")
    if len(names) != len(rows):
        fail("maps.yaml", "同 kind 内 name 不唯一（§5.1 闸 0）")
    for m in rows:
        for other in rows:
            if other is not m and other.get("name") == m.get("name"):
                fail(f"map/{m.get('id')}", f"name「{m.get('name')}」与 map/{other.get('id')} 撞名")

    print(f"maps: {len(rows)} 条；带覆盖 {len(bands)}/5（{'、'.join(sorted(bands))}）")
    print(f"refs 组名逐字命中 effects.yaml：{len(groups)} 个组可用")
    if FAILS:
        for f in FAILS:
            print(f)
        print(f"\n{len(FAILS)} 条 FAIL")
        return 1
    print("maps pass")
    return 0


if __name__ == "__main__":
    sys.exit(main())
