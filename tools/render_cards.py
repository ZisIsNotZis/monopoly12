#!/usr/bin/env python3
"""Render docs/REQUIREMENT/content/generated/cards.md from content/cards.yaml.

The card table is the reader's view for the two card-level checks in
`content/cards.md`: F1 ("same tier, two cards that differ only in amount") and
F2 ("a tier's five seats all sit on the same axis pole"). Both are decided on
the table, not on the YAML, so it has to carry every record's tier, its three
axis coordinates, and its effects down to `amount`.

Three facts this program must not paper over (`IMPLEMENTATION.md` T1):

- `tier` is `T1`-`T5`. The old `ORDER` was the five tier *names*
  (萌新/标准/热斗/大师/终末), so every group came out empty and the file was
  written as a four-line header while the run still printed "103 cards".
- the record has no `archetype` / `price` / `timing` / `effect` fields. The real
  shape is `rule.timing`, `rule.axes`, `rule.verbs`, `rule.effects`,
  `balance.cost`, `refs[].target` (`content-rules.md` §3.1). There is no
  archetype in the schema, so this view does not invent one: it groups by tier
  (the `card/<id>` key space) and leaves the two axis-shaped checks to the
  axis column.
- a table with fewer rows than the source has records is a defect, not an
  empty result. It exits 1 and writes nothing, like an empty source does.
"""
import sys

from paths import DATA, GENERATED, load_yaml, rel

SRC = DATA / "cards.yaml"
OUT = GENERATED / "cards.md"

# Tier code -> tier name. The names are `content-rules.md` §4.1's `tier` row
# (`T1 萌新 / T2 标准 / T3 热斗 / T4 大师 / T5 终末`); this file does not write
# a second description of what each tier *is*.
TIERS = {"T1": "萌新", "T2": "标准", "T3": "热斗", "T4": "大师", "T5": "终末"}

HEADER = ["卡", "id", "槽", "轴", "时机", "动词", "效果", "价", "引用", "标签"]


def cell(v):
    """A table cell: `—` for absent values so no row reads as an empty gap."""
    s = "" if v is None else str(v)
    return s.replace("|", "｜") or "—"


def axes_cell(rule):
    return "/".join((rule or {}).get("axes") or []) or "—"


def verbs_cell(rule):
    return "、".join((rule or {}).get("verbs") or []) or "—"


def effect_cell(e):
    """One effect as a readable phrase, never a dict repr."""
    head = " ".join(x for x in (e.get("verb", ""), e.get("window", ""), e.get("target", "")) if x)
    body = f"{e.get('op', '')}{e.get('locus', '')}".strip()
    tail = " ".join(x for x in (e.get("amount", ""), e.get("duration", ""), e.get("mod", "")) if x)
    return " ".join(x for x in (head, body, tail) if x) or "—"


def effects_cell(rule):
    return "；".join(effect_cell(e) for e in ((rule or {}).get("effects") or [])) or "—"


def refs_cell(r):
    return "、".join(x.get("target", "—") for x in (r.get("refs") or [])) or "—"


def problem(msg):
    print(f"错误：{msg}未生成任何文件。", file=sys.stderr)
    return 1


def preflight(rows):
    """Refuse to write a table that cannot be read as the source's index."""
    bad = sorted({str(r.get("tier")) for r in rows} - set(TIERS))
    if bad:
        return problem(f"{rel(SRC)} 有表外的 tier 取值 {bad}（合法值 {sorted(TIERS)}），")
    empty = [t for t in TIERS if not any(r.get("tier") == t for r in rows)]
    if empty:
        return problem(f"{rel(SRC)} 的 {empty} 一档没有任何记录（每档下限 5 席，"
                       "`content-rules.md` §4.1），")
    for r in rows:
        if not r.get("name") or not r.get("id"):
            return problem(f"{rel(SRC)} 有记录缺 name 或 id（{r.get('slot') or '?'}），")
    return 0


def render(rows):
    out = ["# Monopoly 12 卡表", "",
           "> 从 `../cards.yaml` 生成，不要手改。合成、框架、删卡记录见 `../../cards-rules.md`。", ""]
    for tier, tier_name in TIERS.items():
        group = [r for r in rows if r.get("tier") == tier]
        out += [f"## {tier} {tier_name}（{len(group)} 张）", ""]
        out += ["| " + " | ".join(HEADER) + " |", "|" + "---|" * len(HEADER)]
        for r in group:
            rule = r.get("rule") or {}
            balance = r.get("balance") or {}
            out.append("| " + " | ".join([
                cell(r.get("name")), cell(r.get("id")), cell(r.get("slot")),
                axes_cell(rule), cell(rule.get("timing")), verbs_cell(rule),
                effects_cell(rule), cell(balance.get("cost")), refs_cell(r),
                "、".join(r.get("tags") or []) or "—",
            ]) + " |")
        out.append("")
    return "\n".join(out)


def main():
    rows = load_yaml(SRC)
    if not rows:
        return problem(f"源文件 {rel(SRC)} 不存在或为空（canonical 尚未迁移），")
    rc = preflight(rows)
    if rc:
        return rc
    text = render(rows)
    written = sum(1 for line in text.splitlines()
                  if line.startswith("| ") and not line.startswith("| 卡 "))
    if written != len(rows):
        return problem(f"写出的表有 {written} 行，源有 {len(rows)} 条记录（表比源少即索引缺条），")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {rel(OUT)}: {len(rows)} cards")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
