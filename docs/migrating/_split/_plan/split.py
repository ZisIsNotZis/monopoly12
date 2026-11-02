#!/usr/bin/env python3
"""W0.2 源切片工具：从 TSV 计划生成切片 + 自检。

用法（在仓库根跑）：
    python3 docs/migrating/_split/_plan/split.py build <stem>
    python3 docs/migrating/_split/_plan/split.py check <stem>

正文永远来自源文件的字符区间切片 —— 工具从不改写文字，只加 front-matter。
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys

PLAN = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(PLAN, "..", "..", "..", ".."))
SPLIT = os.path.join(ROOT, "docs", "migrating", "_split")

SRC_OF = {
    "PRODUCT": "docs/migrating/PRODUCT.md",
    "USECASE": "docs/migrating/USECASE.md",
    "design": "docs/migrating/REQUIREMENT/design.md",
    "engine": "docs/migrating/REQUIREMENT/engine.md",
    "content": "docs/migrating/REQUIREMENT/content.md",
    "cards-rules": "docs/migrating/REQUIREMENT/cards-rules.md",
    "world": "docs/migrating/REQUIREMENT/world.md",
}

FACES = [f"A{i}" for i in range(1, 7)] + [f"B{i}" for i in range(1, 9)] + \
        ["C1", "C2", "C3", "D1", "D2", "D3", "E1"]

# 要素 → 种类（照 docs/META.md 的段表）
KIND = {
    "基座.判据": None, "基座.世界": None, "基座.身份与差异": None,
    "基座.玩法语法": None, "基座.风格": None,
    "P0.打开标签/URL/首帧": "流", "P0.资源加载": "流", "P0.音频解锁": "声",
    "P0.首启检测": "流", "P0.浏览器不支持/首帧失败": "屏",
    "P1.标题画面": "屏", "P1.标题/Logo/fan声明": "屏", "P1.主菜单": "屏",
    "P1.设置": "屏", "P1.音频系统": "声", "P1.帮助/规则/词汇/Codex入口": "屏",
    "P1.制作名单/许可/fan声明": "屏", "P1.档案/解锁总览入口": "屏",
    "P1.退出/返回/保存确认": "流", "P1.语言占位": "屏",
    "P2.模式选择": "屏", "P2.模式定义": "流", "P2.人数/队伍/座位": "屏",
    "P2.AI配置": "屏", "P2.角色选择": "屏", "P2.地图选择": "屏",
    "P2.档位/难度/公开秘密/局长": "屏", "P2.种子": "屏+流",
    "P2.房规/自定规则": "屏+流", "P2.开局摘要与确认": "屏",
    "P2.开局失败/取消/返回": "流", "P2.继续/读档入口": "屏",
    "P3.棋盘/HUD": "屏", "P3.回合/阶段状态机": "流", "P3.骰子/移动/方向": "流",
    "P3.买地/建造/升级/合成": "流", "P3.卡/手牌/响应/合成": "流",
    "P3.状态/神仙/NPC": "物", "P3.银行/股票/乐透/物价": "流", "P3.地图机制": "流",
    "P3.AI回合": "流", "P3.暂停/局内菜单/恢复": "流", "P3.局内存档/检查点": "档",
    "P3.局内设置/无障碍": "屏", "P3.错误恢复": "流", "P3.热座交接/隐私": "流",
    "P3.观战/回放": "流", "P3.历史/\"为什么\"日志": "屏", "P3.提示/图鉴链接": "屏",
    "P3.回合节奏/计时": "流", "P3.速度/自动播放/跳过": "控",
    "P3.淘汰/投降/超时": "流", "P3.中途离开座位/中途加入": "流",
    "P4.结果/赢家/平局/超时": "屏", "P4.统计/复盘": "屏", "P4.奖励/解锁": "档",
    "P4.成就判定": "档", "P4.图鉴解锁": "档", "P4.结局/Epilogue": "屏",
    "P4.再来一局/继续战役": "屏", "P4.分享/导出": "档", "P4.中途放弃/退出": "流",
    "P5.存档槽/自动存档/导入导出/版本迁移": "档", "P5.刷新/关闭/恢复": "流",
    "P5.设置持久化": "档", "P5.成就/解锁树": "档",
    "P5.收藏/画廊/图鉴/Codex": "屏", "P5.档案/统计": "屏",
    "P5.战役进度/每日与种子历史/挑战列表/本地记录": "档", "P5.回放库": "档",
    "P5.New Game+": "流", "P5.编辑器：地图/剧本/AI脚本": "屏+流",
    "P5.自定义内容/mod导入导出/分享码/验证": "档",
}

# 面在该种类下为「－」的格子（META 面表）
NA = {
    "屏": {"A1", "A2", "A4"},
    "流": {"A4", "B6", "B7"},
    "物": {"A5", "A6", "B3"},
    "档": {"A2", "A3", "B5", "B7"},
    "声": {"A1", "A2", "A5", "A6", "B1", "B3", "B7", "B8"},
    "控": {"A1", "A2", "A4", "B7"},
    "料": {"A6", "B3", "B5", "B8"},
}


def rows(stem):
    path = os.path.join(PLAN, f"{stem}.tsv")
    out = []
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            if line.startswith("#") or not line.strip():
                continue
            s, a, b, title, el, home, lvl, must, absd = (line.rstrip("\n").split("\t") + [""] * 9)[:9]
            out.append({"slot": s, "start": int(a), "end": int(b), "title": title,
                        "element": el, "out": home, "level": lvl,
                        "must": must, "absorbed": absd})
    return out


def body_of(text, start, end):
    """字符偏移切片：1 基行号，区间半开 [start, end)。end 超出即到 EOF。"""
    off = [0]
    for line in text.split("\n"):
        off.append(off[-1] + len(line) + 1)
    lo = off[start - 1]
    hi = min(off[end - 1], len(text)) if end - 1 < len(off) else len(text)
    return text[lo:hi]


def cmd_build(stem):
    src = SRC_OF[stem]
    text = open(os.path.join(ROOT, src), encoding="utf-8").read()
    meta_path = os.path.join(PLAN, f"{stem}.meta.json")
    meta = json.load(open(meta_path, encoding="utf-8"))
    outdir = os.path.join(SPLIT, stem)
    os.makedirs(outdir, exist_ok=True)
    written = 0
    for r in rows(stem):
        m = meta.get(r["slot"]) or {}
        faces = m.get("face") or []
        note = m.get("note") or ""
        if r["must"]:
            note = r["must"]
        if not faces:
            sys.exit(f"缺 face: {stem}/{r['slot']}")
        if not note.strip():
            sys.exit(f"缺 note: {stem}/{r['slot']}")
        if "\n" in note or "\n" in str(faces):
            sys.exit(f"note/face 必须单行: {stem}/{r['slot']}")
        bad = [f for f in faces if f not in FACES]
        if bad:
            sys.exit(f"面编号非法 {bad}: {stem}/{r['slot']}")
        kind = KIND.get(r["element"], "UNKNOWN")
        if kind == "UNKNOWN":
            sys.exit(f"element 不在 META 词表: {r['element']}")
        if kind and not r["element"].startswith("基座."):
            na = set()
            for k in kind.split("+"):
                na |= NA[k]
            wrong = [f for f in faces if f in na]
            if wrong:
                sys.exit(f"面在该种类下是「－」{wrong}（{r['element']} = {kind}）: {stem}/{r['slot']}")
        fm = ("---\n"
              f"src: {src}#{r['title']}\n"
              f"out: {r['out']}\n"
              f"element: {r['element']}\n"
              f"face: [{', '.join(faces)}]\n"
              f"level: {r['level']}\n"
              f"note: {note}\n"
              "---\n")
        body = body_of(text, r["start"], r["end"])
        if r["absorbed"] and not r["absorbed"].strip() == "":
            pass
        with open(os.path.join(outdir, r["slot"]), "w", encoding="utf-8") as fh:
            fh.write(fm + body)
        written += 1
    print(f"build {stem}: {written} 片 → docs/migrating/_split/{stem}/")


def strip_fm(t):
    if not t.startswith("---\n"):
        raise SystemExit("切片没有 front-matter 开头")
    i = t.index("\n---\n", 3)
    return t[i + 5:], t[4:i]


def cmd_check(stem):
    src = SRC_OF[stem]
    r = subprocess.run(["git", "show", f"HEAD:{src}"], cwd=ROOT,
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"git show 失败：{src}")
    expect = r.stdout
    outdir = os.path.join(SPLIT, stem)
    files = sorted(f for f in os.listdir(outdir) if re.match(r"^\d\d-.*\.md$", f))
    got, problems, bodies = [], [], []
    for f in files:
        t = open(os.path.join(outdir, f), encoding="utf-8").read()
        body, fm = strip_fm(t)
        keys = [ln.split(":", 1)[0] for ln in fm.split("\n") if ":" in ln]
        if keys != ["src", "out", "element", "face", "level", "note"]:
            problems.append(f"{f}: front-matter 键 {keys}")
        for ln in fm.split("\n"):
            k, _, v = ln.partition(":")
            if k in ("src", "out", "element", "face", "level", "note") and not v.strip():
                problems.append(f"{f}: 空值 {k}")
        lvl = dict(ln.split(":", 1) for ln in fm.split("\n") if ":" in ln).get("level", "")
        if lvl.strip() not in ("element", "entry"):
            problems.append(f"{f}: level={lvl}")
        bodies.append(body)
        got.append(body)
    joined = "".join(got)
    ok_bytes = joined == expect
    dup = len(bodies) != len(set(bodies))
    print(f"check {stem}: files={len(files)} bytes_ok={ok_bytes} "
          f"({len(joined)}/{len(expect)}) dup_body={dup}")
    for p in problems:
        print("  PROBLEM", p)
    if not ok_bytes:
        for i, (a, b) in enumerate(zip(joined, expect)):
            if a != b:
                print(f"  首个差异 @char {i}: got={joined[i:i+40]!r} exp={expect[i:i+40]!r}")
                break
    return 0 if ok_bytes and not problems and not dup else 1


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    if sys.argv[1] == "build":
        cmd_build(sys.argv[2])
    elif sys.argv[1] == "check":
        sys.exit(cmd_check(sys.argv[2]))
    else:
        sys.exit(__doc__)
