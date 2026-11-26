#!/usr/bin/env python3
"""Teeth test for `check_all.py`'s judgement ④ (the game-side generator vs its output).

Judgement ④ claims one thing: `game/src/mapfit.js` equals what `gen_mapfit.py`
writes from `game/tools/mapfit-input.json`. A claim like that is worthless
unless it can actually go red, and red *for its own reason* — so this script
proves both halves:

  CONTROL  untouched copy                     -> rc=0, green
  A1       hand-edit the output table          -> rc=1, exactly ONE red, it is ④
  A2       move the input, output not rebuilt  -> rc=1, exactly ONE red, it is ④

"Exactly one red" is the load-bearing assertion, not a formality. ④ cannot
observe *which side* moved — input or output — so a mutation that moved both
would be indistinguishable from a healthy pair, and a mutation that moved
something else (a checker, a generated view) must not be able to hide behind
④'s message. If a second red ever appears here, the gate has started reporting
two things with one symptom.

Why this one runs on copies only: the previous version of this teeth test
(`.scratch/m1final/teeth_mapfit.py`) mutated the REAL `game/src/mapfit.js`
and restored it in a `finally`. That works, but "restore in a finally" is a
promise, not a guarantee — a `SIGINT` or a full disk in that window leaves a
committed artifact hand-edited, and the doc that cited it could not be
followed by anyone who did not have the `.scratch/` directory. Here the repo
is copied to a temp tree first and `check_all.py` is run *inside* that copy,
where `ROOT` resolves from `__file__`, so the real files are never opened for
writing. The sha check at the end is therefore a leak detector, not a
restoration step.

Both mutations are aimed at ONE record (`old-flat`), and each is written the
way the file is actually read: the input is a JSON tree, so it is edited as a
field (a text anchor for it is not unique — `"step": 2,` occurs 21 times);
the output is generated text with no structure, so it is edited through an
anchor whose uniqueness is asserted before use.

Run from anywhere:  python3 tools/teeth-mapfit.py
"""
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = "game/src/mapfit.js"
INP = "game/tools/mapfit-input.json"
MAP = "old-flat"

RED_BEGIN = "红色（判据未过）："
# Judgement ④'s own sentence, minus the file names it interpolates.
RED_MEANS = "与「从 game/tools/mapfit-input.json 重生成」的结果不同"


def sha_of(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


real = {p: sha_of(ROOT / p) for p in (OUT, INP)}


def copy_repo(dest: Path) -> None:
    shutil.copytree(ROOT, dest, ignore=shutil.ignore_patterns(
        ".scratch", ".git", ".praxis2", "node_modules", "__pycache__", "*.pyc"))


def reds(stdout: str) -> list[str]:
    """The problem lines check_all prints under its red heading."""
    if RED_BEGIN not in stdout:
        return []
    tail = stdout.split(RED_BEGIN, 1)[1]
    return [ln[2:] for ln in tail.splitlines() if ln.startswith("  ") and ln[2:].strip()]


def mutate_output(tree: Path) -> None:
    """One digit inside the committed table, in the record named above."""
    target = tree / OUT
    anchor = f'"{MAP}": {{ usable: true, step: 2,'
    text = target.read_text(encoding="utf-8")
    assert text.count(anchor) == 1, f"output anchor not unique ({text.count(anchor)}x)"
    target.write_text(text.replace(anchor, anchor.replace("step: 2", "step: 3")),
                      encoding="utf-8")


def mutate_input(tree: Path) -> None:
    """The same record's source field, output left stale.

    A JSON round-trip at `indent=1` reproduces this file byte-for-byte (verified:
    sha b53c4ce5… either way), so this changes exactly one number and nothing
    else — no reformatting can be mistaken for the defect under test.
    """
    target = tree / INP
    data = json.loads(target.read_text(encoding="utf-8"))
    for m in data["detail"]:
        if m["id"] == MAP:
            assert m["pick"]["step"] == 2, f"{MAP} step moved; the mutation is stale"
            m["pick"]["step"] = 3
            break
    else:
        raise AssertionError(f"{MAP} not in detail")
    target.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")


def run_case(pristine: Path, name: str, mutate) -> tuple[int, str]:
    work = Path(tempfile.mkdtemp(prefix="m12teeth-mapfit-"))
    try:
        shutil.rmtree(work)
        copy_repo(work)
        if mutate:
            mutate(work)
        r = subprocess.run([sys.executable, "tools/check_all.py"], cwd=str(work),
                           capture_output=True, text=True)
        return r.returncode, r.stdout + r.stderr
    finally:
        shutil.rmtree(work, ignore_errors=True)


fails = []


def need(cond: bool, what: str) -> None:
    print(("  ok   " if cond else "  FAIL ") + what)
    if not cond:
        fails.append(what)


pristine = Path(tempfile.mkdtemp(prefix="m12teeth-pristine-"))
try:
    shutil.rmtree(pristine)
    copy_repo(pristine)

    print("CONTROL — untouched copy must be green")
    rc, out = run_case(pristine, "control", None)
    need(rc == 0, f"control rc=0 (got {rc})")
    need("pipeline ok" in out, "control prints pipeline ok")
    need(not reds(out), f"control prints no red (got {len(reds(out))})")

    for name, mut in (("A1 — output hand-edited", mutate_output),
                      ("A2 — input moved, output stale", mutate_input)):
        print(f"{name} must red judgement ④ and nothing else")
        rc, out = run_case(pristine, name, mut)
        got = reds(out)
        need(rc == 1, f"{name}: rc=1 (got {rc})")
        need(len(got) == 1, f"{name}: exactly one red (got {len(got)})")
        need(bool(got) and RED_MEANS in got[0], f"{name}: the red is judgement ④'s own sentence")
        if len(got) != 1 or not (got and RED_MEANS in got[0]):
            for ln in got:
                print("        " + ln)
finally:
    shutil.rmtree(pristine, ignore_errors=True)

print()
print("Real files must never have been opened for writing:")
leaked = [p for p, want in real.items() if sha_of(ROOT / p) != want]
need(not leaked, "game/src/mapfit.js and mapfit-input.json unchanged" if not leaked
     else f"REAL FILE CHANGED: {leaked}")

print()
if fails:
    print(f"TEETH: FAIL ({len(fails)} red)")
    sys.exit(1)
print("TEETH: PASS (control green, both mutations red — each on judgement ④ alone)")
