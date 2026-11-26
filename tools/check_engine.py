#!/usr/bin/env python3
"""Check that content has a host in the engine, and that the engine's own claims still hold.

Why this file exists: every other tool reads *content* and never looks at the engine
side. `check_effects` asks whether a content entry's `window` / `verb` is inside a
domain — a domain the content库 lends to itself. So it answers "is this entry
self-consistent", never "does the thing it names exist in the rules". Six green
tools therefore do not prove the design has no holes, and until now nothing did.

This checker is the missing reader. It parses `engine.md` for the facts the engine
already declares about itself — the verb table (27 rows, `§3.1` says "共 27 个动词"),
the window list (`§5.1` says "不多不少"), the stage table (7), the decision points
(7), the end conditions (4), the five invariants — and then holds the rest of the
docs to them. Everything it reports is a place where one doc asserts a fact the
engine contradicts, or where content needs a host the engine never names.

Rules (each one is loadable/disable-able from `main`):

- E1 `verb_closed`     content `verbs` / `verb` must be a `§3.2` row, a `§3.1`
                       alias (`抽卡` / `改位置` / …) or a `§3.1` atom (`改钱` / …).
- E2 `window_closed`   structured `window` / `effect.window` must be a `§5.1` window.
                       `timing:` is NOT held to it — it carries host points (`建造`).
- E3 `fingerprint`     the six facts `§2.6.2 L3` calls the structural fingerprint
                       (不变量 5 / 阶段 7 / 收束点 4 / 窗口 8 / 动词 27 / 决策点 7)
                       must both count right AND match the numbers L3 itself cites.
- E4 `engine_hosting`  four claims the engine/document set makes about itself:
                       a) `engine.md`'s 语法预留 sentence must agree with the content.
                       b) every `原文这一设施` delegation must land in its target file.
                       c) every 按带抽 / 抽表 mechanism must have a host in §3.2 / §5.1.
                       d) a `W<n>` window declared by content must land on a stage
                          or a §5.1 row (this is what catches `W8`-style drift).

The rules with a live hole (b, c today) are listed in PENDING with a reason and a
trigger — the same audited-exemption shape `check_links.py` uses for its PENDING
entries, so an empty exception list cannot hide behind a green run: a STALE entry
exits 1, exactly like a real defect.

Run as `python3 tools/check_engine.py` so `paths` is importable. Exits 0 when every
rule passes and every pending entry is still live; 1 otherwise.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from paths import DATA, REQUIREMENT, ROOT, load_yaml, no_content, rel

ENGINE = REQUIREMENT / "engine.md"

# The six facts §2.6.2 L3 declares as the structural fingerprint, in its order.
FINGERPRINT = ("不变量", "阶段", "收束点", "窗口", "动词", "决策点")
L3_ROW = r"\|\s*\*\*L3"
L3_RE = (
    r"不变量\s*(\d+)、阶段\s*(\d+)、收束点\s*(\d+)、"
    r"窗口\s*(\d+)、动词\s*(\d+)、决策点\s*(\d+)"
)

# Verbs whose numbers `engine.md` §3.2 delegates to `balance.md`. The 语法预留
# sentence (§3.2, right after the table) claims nothing in content uses them.
RESERVED = ("抵押", "赎回", "改装")

# A mechanism the content layer keeps asserting as already existing ("按带抽一张",
# "按带抽"). If a doc claims this shape of draw, the engine must name a verb or a
# window that performs it — otherwise the claim has no executing subject.
DRAW_TOKENS = ("按带抽", "抽表")

# `原文这一设施` delegations: `<name>这一设施 … 归 `<file>``. A nested `./places.md`
# from content/ resolves against content/ — same bases check_links uses.
FACILITY_RE = re.compile(
    r"(?P<name>[\u4e00-\u9fff]{2,10})这一设施[^。；]{0,80}?归\s*`(?P<target>[^`]+\.(?:md|yaml))`"
)

# A window family token: `W<n>` is a §5.1 window, `T<n>` is a stage anchor (§2.2) and
# is legal wherever a verb's 时机 allows "T3；T6.②". Only the `W` family is held to
# §5.1 — that is the "不多不少" closure sentence.
WINDOW_LIKE = re.compile(r"^(?P<fam>[A-Z])(?P<n>\d+)$")
WINDOW_FAMILY = "W"


@dataclass(frozen=True)
class Pending:
    """One live hole: what is missing, why it is not fixed here, what removes it."""

    rule: str
    reason: str
    trigger: str


# ---------------------------------------------------------------- engine reader
def _lines() -> list[str]:
    return ENGINE.read_text(encoding="utf-8").splitlines()


def section_rows(lines: list[str], heading: str) -> list[str]:
    """Table rows under the `### <heading>` section, up to the next heading."""
    try:
        i = next(k for k, l in enumerate(lines) if re.match(rf"^#{{2,4}} {re.escape(heading)}", l))
    except StopIteration:
        return []
    out: list[str] = []
    started = False
    for line in lines[i:]:
        if re.match(r"^#{2,4} ", line):
            if started:
                break
            started = True
            continue
        if started and line.startswith("|"):
            out.append(line)
    return out


def verbs(lines: list[str]) -> list[str]:
    """§3.2 rows: the bold first cell is the verb name."""
    out = []
    for line in section_rows(lines, "3.2 动词表"):
        m = re.match(r"\| \*\*(.+?)\*\*", line)
        if m:
            out.append(m.group(1))
    return out


def windows(lines: list[str]) -> list[str]:
    """§5.1 rows: the bold first cell starts with `W<n>`."""
    out = []
    for line in section_rows(lines, "5.1 触发窗口清单"):
        m = re.match(r"\| \*\*(W\d)", line)
        if m:
            out.append(m.group(1))
    return out


def stages(lines: list[str]) -> list[str]:
    return [m.group(1) for line in section_rows(lines, "2.2 阶段表")
            if (m := re.match(r"\| \*\*(T\d)", line))]


def _data_rows(rows: list[str]) -> list[str]:
    """Drop the header row and the `|---|` separator from a markdown table."""
    out = []
    for line in rows:
        body = line.strip().strip("|").strip()
        if not body or set(body) <= set("-: |"):
            continue
        if body.startswith("决策点") or body.startswith("阶段"):
            continue
        out.append(line)
    return out


def decision_points(lines: list[str]) -> int:
    """§2.5 is the closed set ("可中断点全集"), so its data rows are the count.

    Counting data rows rather than pattern-matching the 出现在 cell: 出不出响应牌
    sits on 「任意触发窗口（§5.6）」 and carries no `T<n>` token, so a text filter
    silently reports 6 against L3's 7.
    """
    return len(_data_rows(section_rows(lines, "2.5 可中断点全集")))


def invariants(lines: list[str]) -> int:
    """§1.2 numbered list: how many invariants the engine declares."""
    try:
        i = next(k for k, l in enumerate(lines) if l.startswith("### 1.2"))
    except StopIteration:
        return 0
    n = 0
    for line in lines[i + 1:]:
        if re.match(r"^#{2,4} ", line):
            break
        if re.match(r"^\d+\. ", line.strip()):
            n += 1
    return n


def end_conditions(lines: list[str]) -> int:
    """§2.4 收束条件 rows (this table has no bold first cell)."""
    return sum(1 for line in section_rows(lines, "2.4 结束的最后一个回合")
               if re.match(r"^\| (存活|天数|全部|墙钟|任一)", line))


def aliases_and_atoms(lines: list[str]) -> tuple[set[str], set[str]]:
    """§3.1: three content-side names that go straight to a §3.2 row, and six
    atoms that are parts of an effect rather than verbs."""
    try:
        line = next(l for l in lines if "§3.4 的九个名字" in l)
    except StopIteration:
        return set(), set()
    alias_hit = re.search(r"(`[^`]+`(?:\s*/\s*`[^`]+`){2})\s*三个直通本表", line)
    alias = set(re.findall(r"`([^`]+)`", alias_hit.group(1))) if alias_hit else set()
    atom_hit = re.search(r"其余六个——(.*?)——", line)
    atom = set(re.findall(r"`([^`]+)`", atom_hit.group(1))) if atom_hit else set()
    return alias, atom


# ---------------------------------------------------------------- content reader
def _collect(key: str, as_list: bool) -> dict[str, list[str]]:
    """Every value of a content key, with the files that use it."""
    found: dict[str, list[str]] = {}

    def walk(node, name: str) -> None:
        if isinstance(node, dict):
            for k, val in node.items():
                if k == key:
                    vals = val if (as_list and isinstance(val, list)) else [val]
                    for item in vals:
                        if isinstance(item, str):
                            found.setdefault(item, [])
                            if name not in found[item]:
                                found[item].append(name)
                walk(val, name)
        elif isinstance(node, list):
            for item in node:
                walk(item, name)

    for row in sorted(DATA.rglob("*.yaml")):
        walk(load_yaml(row), row.name)
    return found


def content_verbs() -> dict[str, list[str]]:
    found = _collect("verb", False)
    for key, files in _collect("verbs", True).items():
        found.setdefault(key, [])
        for f in files:
            if f not in found[key]:
                found[key].append(f)
    return found


def content_windows() -> dict[str, list[str]]:
    """Structured `window:` only — `timing:` also carries host points (建造).

    `window:` legitimately carries two shapes: a §5.1 window (`W1`) and a stage
    anchor (`T3` / `T4`), because §3.2 lets a verb run "T3；T6.②" as well as "窗口".
    The callers split on the prefix; this function does not decide which is legal.
    """
    return _collect("window", False)


# ---------------------------------------------------------------------- rules
def e1_verb_closed(lines: list[str]) -> list[str]:
    """Content verbs must land on a §3.2 row, a §3.1 alias or a §3.1 atom."""
    names = verbs(lines)
    alias, atom = aliases_and_atoms(lines)
    allowed = set(names) | alias | atom
    bad = []
    for verb, files in sorted(content_verbs().items()):
        if verb not in allowed:
            bad.append(
                f"E1 动词「{verb}」不在 engine.md §3.2 的 {len(names)} 行里，"
                f"也不是 §3.1 的别名 / 原子；出处 {', '.join(sorted(files))}"
            )
    return bad


def e2_window_closed(lines: list[str]) -> list[str]:
    """A `window:` in the `W` family must be one of the §5.1 windows."""
    known = set(windows(lines))
    bad = []
    for win, files in sorted(content_windows().items()):
        m = WINDOW_LIKE.match(win)
        if not m or m.group("fam") != WINDOW_FAMILY:
            continue
        if win not in known:
            bad.append(
                f"E2 窗口「{win}」不在 engine.md §5.1 的闭集 "
                f"({'/'.join(sorted(known))}) 里；出处 {', '.join(sorted(files))}"
            )
    return bad


def e3_fingerprint(lines: list[str]) -> list[str]:
    """§2.6.2 L3 fixes six counts; the counts and L3's own numbers must agree."""
    counted = {
        "不变量": invariants(lines),
        "阶段": len(stages(lines)),
        "收束点": end_conditions(lines),
        "窗口": len(windows(lines)),
        "动词": len(verbs(lines)),
        "决策点": decision_points(lines),
    }
    l3 = next((l for l in lines if re.match(L3_ROW, l)), "")
    m = re.search(L3_RE, l3)
    if not m:
        return ["E3 engine.md §2.6.2 L3 行找不到六个指纹数字（不变量/阶段/收束点/窗口/动词/决策点）"]
    cited = dict(zip(FINGERPRINT, (int(g) for g in m.groups())))
    bad = []
    for name in FINGERPRINT:
        have, said = counted[name], cited[name]
        if have != said:
            bad.append(
                f"E3 指纹「{name}」：engine.md 实际数得 {have}，而 §2.6.2 L3 自己写 {said}（L3 拿这六个数当「结构没变」的凭据，两处不一致就判不了）"
            )
    return bad


def e4a_reserved_claim(lines: list[str]) -> list[str]:
    """The 语法预留 sentence claims no content entry uses 抵押 / 赎回 / 改装.

    The claim is about *structured* use: a content effect or a record `verbs:` list
    naming the verb. Prose that merely mentions the verb (拆房's 前置「楼在抵押中
    时拆不动」) does not make the verb a host — it references the word, not the row.
    """
    claim = next((l for l in lines if "语法预留" in l and "没有内容条目引用" in l), "")
    if not claim:
        return []  # claim withdrawn => nothing to hold it to
    used = content_verbs()
    bad = []
    for verb in RESERVED:
        if verb in used:
            bad.append(
                f"E4a engine.md 说「抵押与改装目前没有内容条目引用」但 {verb} 被内容条目当动词用了：{', '.join(sorted(used[verb]))}"
            )
    return bad


def e4b_facility(lines: list[str]) -> list[str]:
    """Every `X这一设施 … 归 `<file>`` must have a hit for X in that file."""
    bad = []
    for path in sorted(ROOT.joinpath("docs").rglob("*.md")):
        if "migrating" in path.parts:
            continue
        text = path.read_text(encoding="utf-8")
        for m in FACILITY_RE.finditer(text):
            name, target = m.group("name"), m.group("target")
            dest = (path.parent / target).resolve()
            if not dest.exists():
                bad.append(f"E4b {rel(path)} 把「{name}」指给 {target}，但那文件不存在")
                continue
            if name not in dest.read_text(encoding="utf-8"):
                bad.append(
                    f"E4b {rel(path)}：「{name}这一设施出现在哪些档位归 {target}」，但 {rel(dest)} 里 0 处提到「{name}」"
                )
    return bad


def e4c_draw_host(lines: list[str]) -> list[str]:
    """A 按带抽 / 抽表 mechanism asserted in content needs a host in engine.md."""
    body = ENGINE.read_text(encoding="utf-8")
    # The claim is about a *mechanism*, not about both spellings: if the engine hosts
    # 抽表 under either name, the mechanism has an executing subject and there is
    # nothing to report. Only "no host token at all" is the hole.
    if any(t in body for t in DRAW_TOKENS):
        return []
    missing = list(DRAW_TOKENS)
    docs: dict[str, int] = {}
    for path in sorted(ROOT.joinpath("docs").rglob("*")):
        if path.suffix not in (".md", ".yaml") or "migrating" in path.parts:
            continue
        if path == ENGINE:
            continue
        text = path.read_text(encoding="utf-8")
        hits = sum(text.count(t) for t in missing)
        if hits:
            docs[rel(path)] = hits
    if not docs:
        return []
    where = "、".join(f"{k}({v})" for k, v in sorted(docs.items())[:6])
    return [
        f"E4c 内容层反复声称「{'/'.join(missing)}」已存在，但 engine.md 全零处："
        "§3.2 无抽表动词、§5.1 无抽表窗口 ⇒ 这句话没有执行主体。"
        f"声称处共 {sum(docs.values())} 句（{where} 等）"
    ]


def _timing_windows() -> set[str]:
    """`timing:` values that look like a window family, i.e. `W<n>`-shaped."""
    return {v for v in _collect("timing", False) if WINDOW_LIKE.match(v)}


def e4d_window_host(lines: list[str]) -> list[str]:
    """A `W<n>` used by content must exist as a §5.1 row."""
    known = set(windows(lines))
    bad = []
    for win in sorted(set(content_windows()) | _timing_windows()):
        m = WINDOW_LIKE.match(win)
        if not m or m.group("fam") != WINDOW_FAMILY:
            continue
        if win not in known:
            bad.append(
                f"E4d 窗口「{win}」被内容用到，但 §5.1 只有 {'/'.join(sorted(known))}；新窗口 = 新机制（§5.1「不多不少」），改设计才能加"
            )
    return bad


RULES = (
    ("E1 verb_closed", e1_verb_closed),
    ("E2 window_closed", e2_window_closed),
    ("E3 fingerprint", e3_fingerprint),
    ("E4a reserved", e4a_reserved_claim),
    ("E4b facility", e4b_facility),
    ("E4c draw_host", e4c_draw_host),
    ("E4d window_host", e4d_window_host),
)


# ------------------------------------------------------------ live exceptions
# Holes this checker can see but must not fix (each needs a design decision).
# Same shape as check_links.py's PENDING: reason + trigger, so the table stays
# auditable and cannot quietly become a way to keep the run green.
PENDING: dict[str, Pending] = {
    "E4c draw_host": Pending(
        rule="E4c",
        reason="按带抽 / 抽表 在内容侧被当成既有机制在用（random-events.yaml 每条头注、"
               "content-rules.md §3.2 随机事件行、lists.yaml），而 engine.md 里 0 处："
               "§3.2 没有抽表动词，§5.1 没有抽表窗口。补宿主是改设计（占卜要不要单独"
               "窗口、抽表算不算第 28 个动词），归用户裁定，不在本轮授权内。",
        trigger="engine.md 的 §3.2 或 §5.1 出现抽表 / 按带抽 的宿主行（一行新动词、一个"
                "窗口，或把抽表写进某个既有窗口的结算项都算）——那天这一条自动变 STALE"
                "并被要求删除，说明洞已堵上。",
    ),
    "E4b facility": Pending(
        rule="E4b",
        reason="vehicles.md:94 把「改装厂」这一设施指给 places.md，而 places.md 与 "
               "places.yaml 里 0 处提到它。补一条设施 = 改设计（新内容条目 + 档位覆盖），"
               "撤指路 = 改内容文档，两边都要设计者点头。",
        trigger="places.md 或 places.yaml 出现「改装厂」；或 vehicles.md 撤掉这句指路。"
                "两种解法都让这一条不再成立，届时删除本项。",
    ),
}


def audit(pending: dict[str, Pending]) -> list[str]:
    """A pending entry with no reason or no trigger is not a valid exemption."""
    problems: list[str] = []
    for key in sorted(pending):
        entry = pending[key]
        if not entry.reason.strip():
            problems.append(f"{key}: 没有理由，不能当豁免")
        if not entry.trigger.strip():
            problems.append(f"{key}: 没有触发条件——它没说什么时候该删")
    return problems


def main() -> int:
    if not ENGINE.exists():
        print(no_content(ENGINE))
        print("engine: 0 条（跳过检查）")
        return 0
    lines = _lines()
    findings: list[str] = []
    fired: set[str] = set()
    for name, rule in RULES:
        bad = rule(lines)
        if not bad:
            print(f"  PASS  {name}")
            continue
        if name in PENDING:
            fired.add(name)
            print(f"  PEND  {name}（{len(bad)} 处；已在 PENDING 记账）")
            continue
        print(f"  FAIL  {name}")
        findings.extend(bad)

    # A pending entry that no longer fires has been fixed — demand its removal.
    for name in sorted(PENDING):
        if name not in fired:
            findings.append(
                f"STALE {name} —— 该条已不再触发，说明洞已堵上；"
                "按本文件 PENDING 的约定删掉这一项（与 check_links.py 同规则）"
            )
    findings.extend(audit(PENDING))

    if findings:
        print()
        for line in findings:
            print("  " + line)
        return 1

    print()
    print(f"engine ok（{len(RULES)} 条规则；{len(PENDING)} 条在 PENDING 记账）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
