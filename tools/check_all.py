#!/usr/bin/env python3
"""One command for the content pipeline: checkers green, generators reproducible, generated/ in sync.

This is `IMPLEMENTATION.md` §5 T4 — "生成物与检查器的判据没有闸门". Until it
existed, §4.2's exit codes and §4.3's "重跑生成器后差异为 0" were prose: a
hand-edited `generated/*.md`, or a `content/*.yaml` change that never made it
into the view, was invisible to every green run in the repo.

Three judgements, all about the *committed* tree being the truth:

1. every checker exits 0 on this tree (`CHECKERS`);
2. the generators, run on a **copy** of the tree, reproduce `content/generated/`
   byte for byte. A missing file, an extra file, or one changed byte is a
   defect: §4.3 says generated files may only differ when `content/*.yaml`
   differs, and "手改生成物" has no other way to show up;
3. the generators do not touch a source file. §4.3: only `generated/` may
   change, so a generator that rewrites `roads.yaml` in passing is a defect
   even when the table it wrote is perfect.

Why a copy instead of running here: the generators write into the tree
(`render_and_strip.py` also keeps pointer lines in sync, and `add_roads_kind()`
can rewrite `roads.yaml`). Running them here would let a gate that is supposed
to be a reader mutate the very files it judges — a red run would leave the tree
changed, and a second run would judge the first run's output.

Two false greens this file used to have, both found by mutating it and both
fixed here (`.scratch/gates/RESULT.md`, A4/A5):

- **the copy seeded `generated/` with the library's own files**, so judgement 2
  compared the library against itself and the "orphan in the library" branch was
  unreachable dead code. The copy now starts *without* `generated/`; both
  generators `mkdir(parents=True, exist_ok=True)`, exactly as a fresh clone
  behaves. What judgement 2 compares is therefore **what the generators wrote**.
- **judgement 3 hashed the real tree on both sides** while the generators ran
  with `cwd=tmp`, which can never touch it: `before == after` was a tautology
  that reported "源文件未变" for a generator that dirtied the copy. The snapshot
  is now taken inside `tmp`.

    python3 tools/check_all.py            # human
    python3 tools/check_all.py --keep     # keep the temp tree, print its path

Exits 0 when every judgement passes, 1 on any red, 2 when the gate itself cannot
run (missing python/yaml, unreadable tree).
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from paths import DATA, GENERATED, ROOT, rel

# §4.2's checker table. Order matters only for reading the output: the link and
# engine checks are the cheap ones that explain most content breakage.
CHECKERS = (
    "check_links.py",
    "check_effects.py",
    "check_schema.py",
    "check_maps.py",
    "check_names.py",
    "check_engine.py",
)

# The two writers of §4.1. Both rewrite `content/generated/` from
# `content/*.yaml`; neither may be skipped, because each owns a disjoint set of
# files (cards.md belongs to render_cards.py alone).
GENERATORS = ("render_and_strip.py", "render_cards.py")

# Never copied into the temp tree. `generated` is the output being judged (see
# `copy_tree`); `game/` is the playable artifact, whose gate is
# `game/tools/check_dist.mjs` and whose absence from the copy would break the
# `game/README.md` link in `README.md`; `.scratch/` is research evidence.
SKIP_DIRS = {".git", ".scratch", ".praxis2", "game", "__pycache__", "node_modules"}
GENERATED_DIR = "generated"
COPY = ("docs", "tools", "README.md", "AGENTS.md", "game/README.md")

# Marks that can *start* a verdict line. Reds only: `FAIL …`, `STALE: …`, `PEND  …`.
# A substring search also matches section headers and healthy prose, which is the
# bug `verdict_of` now avoids (`.scratch/gates/verify/RESULT.md`).
VERDICT_MARKS = ("FAIL", "STALE", "PEND")


def run(argv, cwd):
    return subprocess.run(argv, cwd=str(cwd), capture_output=True, text=True)


def verdict_of(text: str) -> str:
    """One line that says what the checker concluded, for the summary.

    Two bugs were found by mutating this gate, and both quoted healthy lines as
    verdicts (`.scratch/gates/verify/RESULT.md`):

    1. a substring match takes the healthy line about `rule.axes` for a red,
       because that line contains the word FAIL;
    2. section headers (`## 整组缺格 …`, `规范化层（FAIL …）`) are not verdicts
       but carry the word, so a green run summarised check_schema as a heading.

    So: reds are lines that *start* with the mark; greens are the summary lines
    the checkers actually print (`schema：PASS`, `闸 1 撞名：PASS`, `maps pass`,
    `links ok (n files)`, `status 19`); anything else falls back to the last line.
    """
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines:
        return "(无输出)"
    for mark in VERDICT_MARKS:                      # reds: anchored only
        for ln in lines:
            if ln.startswith(mark):
                return ln
    for ln in lines:                                 # greens: summary-shaped
        if ("：PASS" in ln or " PASS" in ln or ln.endswith("pass")
                or ln.startswith("links ok")):
            return ln
    return lines[-1]


def copy_tree() -> Path:
    """A copy of the tree to run the generators in. `content/generated/` is absent.

    Two independent reasons, both found by mutating this gate:

    1. seeding it with the library's files would make judgement 2 compare the
       library against the library, and the orphan branch could never fire;
    2. what judgement 2 must judge is *what the generators write*, so the copy
       starts in the same state a fresh clone is in: output directory absent.

    Everything the generators **read** is here — `content/*.yaml`, `content/*.md`
    (preflight and pointer sync), and `tools/`.
    """
    tmp = Path(tempfile.mkdtemp(prefix="m12gate-"))
    for name in COPY:
        src = ROOT / name
        if not src.exists():
            continue
        dst = tmp / name
        if src.is_dir():
            shutil.copytree(
                src, dst,
                ignore=shutil.ignore_patterns(*SKIP_DIRS, GENERATED_DIR),
            )
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
    return tmp


def snapshot(base: Path, files) -> dict[str, str]:
    """Hash `files` as they are inside `base` — the tree the generators run in."""
    import hashlib

    out: dict[str, str] = {}
    for p in files:
        q = base / rel(p)
        if q.exists():
            out[rel(p)] = hashlib.sha256(q.read_bytes()).hexdigest()
    return out


def judge_checkers() -> list[str]:
    bad: list[str] = []
    for name in CHECKERS:
        r = run([sys.executable, f"tools/{name}"], ROOT)
        tail = r.stdout.strip() or r.stderr.strip()
        verdict = verdict_of(tail)
        if r.returncode != 0:
            bad.append(f"{name} rc={r.returncode} 判词：{verdict}")
        else:
            print(f"  ok  {name:20s} {verdict[:110]}")
    return bad


def judge_generation(tmp: Path) -> list[str]:
    """Regenerate in `tmp` and compare what those generators actually wrote."""
    bad: list[str] = []

    # Judgement 3 is hashed **in the copy**, where the generators run. See the
    # module docstring: hashing the real tree made this a tautology.
    sources = sorted(DATA.glob("*.yaml")) + sorted(DATA.glob("*.md"))
    before = snapshot(tmp, sources)
    replaced = [rel(p) for p in sources if p.exists() and rel(p) not in before]
    if replaced:
        return [f"副本缺源文件（判不了「源是否被改」）：{'、'.join(replaced)}"]

    for name in GENERATORS:
        r = run([sys.executable, f"tools/{name}"], tmp)
        tail = r.stdout.strip() or r.stderr.strip()
        verdict = verdict_of(tail)
        if r.returncode != 0:
            bad.append(f"{name} rc={r.returncode} 判词：{verdict}")
            return bad  # a red generator explains any diff below; don't pile on
        print(f"  ok  {name:20s} {verdict[:110]}")

    tmp_gen = tmp / rel(GENERATED)
    if not tmp_gen.is_dir():
        return bad + [f"生成器跑完，{rel(GENERATED)} 仍不存在"]
    if not GENERATED.is_dir():
        return bad + [f"库里 {rel(GENERATED)} 不存在（生成物必须进库，§4.3）"]

    # The writers' own report: the copy started without this directory, so every
    # name here was produced by a generator.
    wrote = {p.name for p in tmp_gen.iterdir() if p.is_file()}
    have = {p.name for p in GENERATED.iterdir() if p.is_file()}
    for n in sorted(wrote | have):
        a, b = GENERATED / n, tmp_gen / n
        if not a.exists():
            bad.append(f"generated/{n} 生成器会写出、但库里没有（生成物未进库）")
        elif not b.exists():
            bad.append(f"generated/{n} 库里有、生成器写不出（手改过的孤儿文件）")
        elif a.read_bytes() != b.read_bytes():
            bad.append(f"generated/{n} 与重生成结果不同（生成物落后于源，或有人手改过）")

    after = snapshot(tmp, sources)
    changed = sorted(k for k, v in before.items() if after.get(k) != v)
    gone = sorted(k for k in before if k not in after)
    if changed or gone:
        detail = "、".join(changed + [f"{k}（生成器删掉了）" for k in gone])
        bad.append("生成器改动了源文件（§4.3 只允许生成物变化）：" + detail)
    else:
        print(f"  ok  源文件未变            {len(before)} 个 .yaml/.md 逐字节相同（在副本里比）")
    return bad


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--keep", action="store_true", help="保留临时树并打印路径")
    args = ap.parse_args()

    if not GENERATED.is_dir():
        print(f"错误：{rel(GENERATED)} 不存在。生成物必须进库（IMPLEMENTATION.md §4.3）。")
        return 1

    problems: list[str] = []
    print("检查器：")
    problems += judge_checkers()
    print("生成器 vs 库里的生成物（在整树副本里跑）：")
    tmp = copy_tree()
    try:
        problems += judge_generation(tmp)
    finally:
        if args.keep:
            print(f"临时树：{tmp}")
        else:
            shutil.rmtree(tmp, ignore_errors=True)

    if problems:
        print("\n红色（判据未过）：")
        for p in problems:
            print("  " + p)
        return 1
    print(f"\npipeline ok（{len(CHECKERS)} 个检查器 + {len(GENERATORS)} 个生成器；生成物与源同步）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
