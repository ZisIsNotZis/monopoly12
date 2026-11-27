#!/usr/bin/env python3
"""Teeth test for game/story/verify-cites.py.

Each mutation must produce exactly ONE new failure, and it must be the failure for the thing
that was mutated. A mutation that reds two things, or reds the wrong reason, is a broken test --
it means the checker cannot tell the reader which pointer is wrong.
"""
import os
import shutil
import subprocess
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CHECK = os.path.join(ROOT, 'game/story/verify-cites.py')
README = os.path.join(ROOT, 'README.md')
base = open(README, encoding='utf-8').read()


def run(rm):
    tmp = tempfile.mkdtemp(prefix='m12teeth-')
    try:
        shutil.copytree(ROOT, os.path.join(tmp, 'r'), ignore=shutil.ignore_patterns(
            '.scratch', '.git', '.praxis2', 'node_modules'))
        r = os.path.join(tmp, 'r')
        open(os.path.join(r, 'README.md'), 'w', encoding='utf-8').write(rm)
        out = subprocess.run(['python3', CHECK, os.path.join(r, 'README.md'), r],
                             capture_output=True, text=True)
        return out.stdout + out.stderr
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


green = run(base)
assert 'CITATIONS: PASS' in green, green
print('CONTROL\n  PASS: baseline green')

MUT = []

# 1. the cited line number is off by one -> the range has moved
MUT.append(('range moved by 1', base.replace('main.js:644-645', 'main.js:643-645'),
            'the cited range has moved'))

# 2. a citation with no table entry -> the guard cannot fall behind the prose
MUT.append(('new citation, no entry', base.replace(
    '`game/src/board.js:149`', '`game/src/board.js:149`、`game/src/main.js:9`'),
    'main.js: README cites 9-9 with no table entry'))

# 3. a table entry no longer cited -> the table must not rot
MUT.append(('citation removed from prose', base.replace('`game/src/board.js:149`。', '。')
            .replace('`game/src/board.js:149`', ''),
            'that README no longer cites'))

# 4. the cited range shrinks so it no longer covers the key line
MUT.append(('range too narrow', base.replace('main.js:804-809', 'main.js:804-806'),
            'the cited range has moved'))


def expected_kinds(text):
    return [ln.strip() for ln in text.splitlines() if ln.strip().startswith('·')]


baseline_lines = set(expected_kinds(green))
fails = 0
for name, mutated, want in MUT:
    if mutated == base:
        print(f'  !! {name}: mutation did not change anything')
        fails += 1
        continue
    out = run(mutated)
    lines = expected_kinds(out)
    new = [l for l in lines if l not in baseline_lines]
    ok = 'CITATIONS: FAIL' in out and len(new) == 1 and want in new[0]
    print(f'  {"ok " if ok else "RED"} {name}: {len(new)} new failure(s)')
    if not ok:
        fails += 1
        for l in new:
            print('      ', l)
    else:
        print('       ->', new[0][:120])

if fails:
    print(f'\nTEETH: FAIL ({fails}) ({len(MUT)} mutations)')
    # 退出码本身就是判据：原先这里只印 FAIL 不 exit，门禁读 rc=0 当成绿。
    raise SystemExit(1)
print(f'\nTEETH: PASS ({len(MUT)} mutations, each reds only its own reason)')
