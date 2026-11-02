#!/usr/bin/env python3
"""Check the name layer over every `content/*.yaml`: 撞名 (FAIL) and 近名 (WARN).

Home of the rules: `content-rules.md` §5.1 闸 1 and `world.md` §4.2–4.3.
This file is the reader, not a second home — changing a gate means editing
§5.1 first, then this reader.

闸 1｜撞名（FAIL）。规范化后完全相等即撞名，硬线是三层，按序叠：
  1. 原样；
  2. 去空白与标点（含 NFKC，全角/半角、`·` 之类一并去掉）；
  3. 繁简归一（繁体 → 简体，表见 `TRAD`）；
同一对只在“第一次相等”的那一层报一次，所以 FAIL 行同时说明撞在哪一层。
跨 kind 与同 kind 一视同仁：同 kind 的闸 0 由各 kind 的检查器管，这里只补充
闸 1 的规范化视角。

闸 1 后缀层（WARN）。§5.1 的规范化还写「去器形 / 形制后缀」。这一层不判 FAIL，
只产候选对，理由写在这里（决定是本文的）：形制 / 器形后缀是设计槽（建筑轴 1、
`world.md` §4.2 的构词式，档内靠形制区分），不是可丢的装饰；去掉它以后相等的
对子（`打更棚` / `打更楼`、`设卡处` / `设卡院` / `设卡`、`缴牌棚` / `缴牌条` /
`缴牌处` / `缴牌`）正是「合理同族」的形状。W13e 已把这几族登记为同族命名
（`random-events.yaml` 头注「撞名与同族」），写成 FAIL 会让一个已裁过的结论
反过来堵死闸 1 的出口。落选分支：后缀层也判 FAIL——落选理由是我要在「撞了是
bug」与「重复是浪费」之间守住分界：后者归人工审查（§5.1 闸 1 第二条）。

闸 2｜近名（WARN）。同 kind 内，后缀（末字形制/地形词，无后缀记为 `""`）相同，
且两个词干共享一个 ≥2 字的词根（共同前缀长度 ≥2，位次化的近似）→ 进人工审查：
「同一幻想的两个叫法」还是「合理同族」（`content-rules.md` §5.1 闸 1 第二条）。
只列候选对，不裁结论。

同 id 跨 kind（WARN）。§1.1 允许两个 kind 用同一个 id（键是 `<kind>/<id>`），
但同 id 又同名的两条在引用里几乎没法靠 id 区分，报出来让人复核。

Exit 0 = 无 FAIL（WARN 不影响退出码）。Exit 1 = 有 FAIL。空树 exit 0。
用法：`python3 tools/check_names.py`（`paths.py` 需可导入）。
"""
from __future__ import annotations

import sys
import unicodedata

from paths import DATA, load_yaml, no_content, rel

# 扫描顺序 = 内容树里的种类清单；`effects.yaml` 池里的记录没有 `kind` 字段，
# 用这个表给它一个可读的种类标签（与 `check_effects.py` 的 FILES 同源）。
FILES = {
    "cards": "卡", "roads": "路面", "places": "设施", "grounds": "地面",
    "events": "事件", "random-events": "随机事件",
    "divination-effects": "占卜效果", "divination-conditions": "占卜条件",
    "buildings": "建筑", "gods": "神仙", "vehicles": "载具", "maps": "地图",
    "characters": "角色", "status": "状态", "effects": "效果",
}

# `world.md` §4.2 的后缀池：地名地形后缀、机构体、建筑形制。只收文档点名的
# 字，内容里另用的形制词（如「阁」）等 §4.2 先登记再从这张表加。
SHAPE_SUFFIXES = frozenset(
    "原街镇城关港桥渡坞台谷窟滩"   # 地名：地形后缀
    "行局处所会"                   # 机构：体
    "院楼棚仓塔栈环"               # 建筑：形制
)

# 繁体 → 简体。只收常见字，够覆盖名字层；缺的字不会造成假 FAIL，只会漏一次
# 繁简归一（补表 = 在这张表加一行，不另立第二处）。
TRAD = str.maketrans({
    "樓": "楼", "閣": "阁", "館": "馆", "帳": "账", "賬": "账", "櫃": "柜",
    "橋": "桥", "鎮": "镇", "關": "关", "灘": "滩", "園": "园", "環": "环",
    "棧": "栈", "倉": "仓", "廠": "厂", "場": "场", "號": "号", "證": "证",
    "單": "单", "條": "条", "簽": "签", "貼": "贴", "壇": "坛", "遷": "迁",
    "錢": "钱", "莊": "庄", "買": "买", "賣": "卖", "費": "费", "價": "价",
    "貨": "货", "貝": "贝", "車": "车", "馬": "马", "騎": "骑", "輪": "轮",
    "臺": "台", "檯": "台", "灣": "湾", "縣": "县", "區": "区", "東": "东",
    "舊": "旧", "斷": "断", "設": "设", "計": "计", "記": "记", "認": "认",
    "轉": "转", "過": "过", "進": "进", "開": "开", "閉": "闭", "門": "门",
    "陣": "阵", "隊": "队", "員": "员", "會": "会", "業": "业", "產": "产",
    "權": "权", "稅": "税", "銀": "银", "鐵": "铁", "鋼": "钢", "龍": "龙",
    "鳳": "凤", "鳥": "鸟", "魚": "鱼", "誰": "谁", "頭": "头", "腳": "脚",
    "臉": "脸", "體": "体", "髮": "发", "鬥": "斗", "亂": "乱", "隻": "只",
    "雙": "双", "對": "对", "應": "应", "該": "该", "實": "实", "際": "际",
    "與": "与", "為": "为", "無": "无", "萬": "万", "億": "亿", "點": "点",
    "數": "数", "據": "据", "氣": "气", "風": "风", "雲": "云", "電": "电",
    "聲": "声", "聞": "闻", "見": "见", "親": "亲", "嚴": "严", "麗": "丽",
    "齊": "齐", "劃": "划", "則": "则", "剛": "刚", "創": "创", "務": "务",
    "動": "动", "勞": "劳", "勢": "势", "勵": "励", "醫": "医", "釋": "释",
    "鎖": "锁", "鑰": "钥", "鑿": "凿", "鹽": "盐", "麥": "麦", "黨": "党",
    "齡": "龄", "龜": "龟", "術": "术", "學": "学", "覺": "觉", "牆": "墙",
    "圓": "圆", "圖": "图", "團": "团", "國": "国",
    "請": "请", "讀": "读", "寫": "写", "說": "说", "話": "话",
    "語": "语", "調": "调", "議": "议", "讓": "让", "護": "护",
    "還": "还", "這": "这", "麼": "么", "兩": "两", "並": "并",
    "從": "从", "來": "来", "時": "时", "間": "间", "問": "问",
    "題": "题", "遞": "递", "運": "运", "遊": "游", "戲": "戏",
    "樂": "乐", "陽": "阳", "陰": "阴", "歲": "岁", "歷": "历",
    "續": "续", "緣": "缘", "邊": "边", "遠": "远", "選": "选",
    "擇": "择", "錯": "错", "鐘": "钟", "鏡": "镜", "閘": "闸",
    "闆": "板", "鬧": "闹", "靜": "静", "響": "响", "須": "须",
    "順": "顺", "項": "项", "領": "领", "顯": "显", "飛": "飞",
    "飯": "饭", "驗": "验", "駛": "驶", "準": "准", "範": "范",
})

# 闸 1 的硬线三层（相等即 FAIL）；第 4 条是 §5.1 后缀层的规范化，只用产出候选。
LAYERS = ("原样", "去空白标点", "繁简归一", "去形制后缀")
HARD_LAYERS = LAYERS[:3]


def clean(name: str) -> str:
    """去空白与标点（含 NFKC）。"""
    s = unicodedata.normalize("NFKC", name)
    return "".join(ch for ch in s
                   if not (ch.isspace() or unicodedata.category(ch).startswith(("P", "Z"))))


def shape_suffix(name: str) -> str:
    """末字是 §4.2 的后缀池里的字才叫后缀，否则记空串；去完至少留 2 字。"""
    return name[-1] if len(name) >= 3 and name[-1] in SHAPE_SUFFIXES else ""


def strip_suffix(name: str) -> str:
    return name[:-1] if shape_suffix(name) else name


def levels(name: str) -> list[str]:
    """四条规范化按序叠加，`levels(n)[i]` 是第 i 层的结果。"""
    s0 = name.strip()
    s1 = clean(s0)
    s2 = s1.translate(TRAD)
    s3 = strip_suffix(s2)
    return [s0, s1, s2, s3]


# 记录级标签：`<stem>.yaml:<kind>/<id>「name」`。effects.yaml 的记录没有 kind，
# 用 FILES 的标签，地址退化为 `<stem>.yaml:effect/<id>` 的读法。
def addr(r) -> str:
    return f"{r['_stem']}.yaml:{r['_kind']}/{r.get('id') or '?'}「{r['name']}」"


def load_rows() -> list[dict]:
    rows = []
    for stem, label in FILES.items():
        data = load_yaml(DATA / f"{stem}.yaml")
        if not isinstance(data, list):
            continue
        for r in data:
            if not isinstance(r, dict) or not isinstance(r.get("name"), str):
                continue
            r["_stem"] = stem
            r["_kind"] = str(r.get("kind") or label)
            r["_norm"] = levels(r["name"])
            r["_suffix"] = shape_suffix(r["_norm"][2])
            r["_stemmed"] = strip_suffix(r["_norm"][2])
            rows.append(r)
    return rows


def lcp_len(a: str, b: str) -> int:
    """共同前缀长度（= 同位置同词的槽位词根；名字短，直接比）。

    闸 2 只认位次化的词根：构词式里同位置的词根才会在名字的同一段出现，
    所以「共同前缀」是它的可算近似。末位的形制后缀已经单独比过（`shape_suffix`）。
    """
    n = 0
    for ca, cb in zip(a, b):
        if ca != cb:
            break
        n += 1
    return n


def main() -> int:
    if not DATA.exists():
        print(no_content())
        return 0
    rows = load_rows()
    if not rows:
        print(f"无内容：{rel(DATA)} 下没有带 name 的记录")
        return 0

    fails: list[str] = []
    suffix_warns: list[str] = []
    fail_pairs: set[tuple[int, int]] = set()
    for i, a in enumerate(rows):
        la = a["_norm"]
        for j in range(i + 1, len(rows)):
            b = rows[j]
            lb = b["_norm"]
            hit = next((k for k in range(len(HARD_LAYERS)) if la[k] and la[k] == lb[k]), None)
            if hit is not None:
                fails.append(f"FAIL 撞名（{LAYERS[hit]}）：{addr(a)} ↔ {addr(b)}"
                             + ("" if hit == 0 else f"（归一为「{la[hit]}」）"))
                fail_pairs.add((i, j))
            elif la[3] and la[3] == lb[3]:
                suffix_warns.append(f"WARN 同干异缀（去形制后缀后相等「{la[3]}」）："
                                    f"{addr(a)} ↔ {addr(b)}")

    warns: list[str] = []
    for i, a in enumerate(rows):
        for j in range(i + 1, len(rows)):
            b = rows[j]
            if a["_kind"] != b["_kind"] or (i, j) in fail_pairs:
                continue
            if a["_suffix"] != b["_suffix"]:
                continue
            common = lcp_len(a["_stemmed"], b["_stemmed"])
            if common >= 2:
                warns.append(f"WARN 近名（共享 {common} 字词根）：{addr(a)} ↔ {addr(b)}")

    by_id: dict[str, list[dict]] = {}
    for r in rows:
        if r.get("id"):
            by_id.setdefault(str(r["id"]), []).append(r)
    for rid, group in sorted(by_id.items()):
        if len({r["_kind"] for r in group}) < 2:
            continue
        for i, a in enumerate(group):
            for b in group[i + 1:]:
                if a["name"] == b["name"]:
                    warns.append(f"WARN 同 id 跨 kind 同名：{addr(a)} ↔ {addr(b)}"
                                 f"（id={rid}，引用极易误引）")

    kinds = {}
    for r in rows:
        kinds[r["_kind"]] = kinds.get(r["_kind"], 0) + 1
    print(f"names: {len(rows)} 条，{len(kinds)} 个 kind")
    print("  " + "、".join(f"{k} {v}" for k, v in kinds.items()))
    print("规范化层（FAIL 看前三层，后缀层只产候选）：" + " → ".join(LAYERS))

    for msg in fails:
        print(msg)
    for msg in suffix_warns:
        print(msg)
    for msg in warns:
        print(msg)

    print(f"\n闸 1 撞名：FAIL {len(fails)} 对" if fails else "\n闸 1 撞名：PASS")
    print(f"闸 1 后缀层：WARN {len(suffix_warns)} 对" if suffix_warns
          else "闸 1 后缀层：none")
    print(f"闸 2 近名 + 同 id：WARN {len(warns)} 对" if warns
          else "闸 2 近名 + 同 id：none")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
