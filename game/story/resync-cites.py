#!/usr/bin/env python3
"""Re-aim README's `path:line` citations after a source edit, and report what moved.

Why this exists: every time `game/src/main.js` grows, four citations drift, and fixing them
by hand costs three round-trips (fix README -> checker says the TABLE moved -> fix the table).
`verify-cites.py` already knows the right answer (it prints "it is on line N, not M"), so this
script asks it and applies the answer, keeping each citation's WIDTH so ranges stay ranges.

    python3 game/story/resync-cites.py [--dry]

It never invents an anchor: the key line comes from the checker's own table, and every move is
asserted to be a real substring of the citation it replaces.
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
README = ROOT / 'README.md'
TABLE = ROOT / 'game/story/verify-cites.py'
cmd = [sys.executable, str(ROOT / 'game/story/verify-cites.py')]
dry = '--dry' in sys.argv

out = subprocess.run(cmd, capture_output=True, text=True)
if 'CITATIONS: PASS' in out.stdout:
    print('citations already in sync')
    raise SystemExit(0)

# "game/src/main.js:551-557: ... is on line 555, not 552 -- the cited range has moved"
MOVED = re.compile(r'·\s+(\S+):(\d+)(?:-(\d+))?:\s.*?is on line (\d+), not (\d+)')
moves = []
for line in (out.stdout + out.stderr).splitlines():
    m = MOVED.search(line)
    if m:
        path, lo, hi, newline, _old = m.groups()
        moves.append((path, int(lo), int(hi) if hi else int(lo), int(newline)))
if not moves:
    print('no mechanical moves found; remaining failures need a human:')
    print(out.stdout)
    raise SystemExit(1)

text = README.read_text(encoding='utf-8')
table = TABLE.read_text(encoding='utf-8')
for path, lo, hi, newline in moves:
    width = hi - lo
    old_cite = f'{path}:{lo}' + (f'-{hi}' if width else '')
    new_cite = f'{path}:{newline}' + (f'-{newline + width}' if width else '')
    if old_cite not in text:
        print(f'skip: {old_cite} not in README')
        continue
    print(f'{old_cite} -> {new_cite}')
    text = text.replace(old_cite, new_cite)
    # 表里那一行有**两个**要动的地方，缺一个都还是红：
    #   ① 外层的范围键 `('path', lo, hi):`（不动它 checker 会说「表里有一条没人引」）
    #   ② 元组里的**锚行号** `(oldLine, '关键行原文', ...)`（不动它 checker 会说
    #      「关键行在 N 行，不在 M 行」—— 就是本轮先看到的那句）。
    old_key = f"('{path}', {lo}, {hi})"
    new_key = f"('{path}', {newline}, {newline + width})"
    if old_key in table:
        table = table.replace(old_key, new_key)
        # 只改紧跟在这个键后面的那一行元组，别碰别处同名的数字
        head, _, tail = table.partition(new_key)
        m2 = re.search(r'\(\s*' + str(lo) + r'(\s*,)', tail)
        if m2:
            tail = tail[:m2.start()] + f'({newline}' + m2.group(1) + tail[m2.end():]
        else:
            print(f'  warn: anchor line {lo} not found inside {new_key}')
        table = head + new_key + tail
    else:
        print(f'  warn: table key {old_key} not found')

if dry:
    print('(dry run; nothing written)')
    raise SystemExit(0)
README.write_text(text, encoding='utf-8')
TABLE.write_text(table, encoding='utf-8')

after = subprocess.run(cmd, capture_output=True, text=True)
print(after.stdout.strip() or after.stderr.strip())
raise SystemExit(0 if 'CITATIONS: PASS' in after.stdout else 1)
