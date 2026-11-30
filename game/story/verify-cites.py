#!/usr/bin/env python3
"""Pin every `path:line` citation in README.md to the text it names.

Why this exists: README cites source by line number (`game/src/main.js:643-644`). Every time
`main.js` grows, those numbers silently point somewhere else -- the prose still reads fine, so
nothing goes red. `verify-readme.py` guards the *measured* numbers (browser output); this guards
the *pointers*.

The method. Each citation carries a **key line**: the one line inside the block that identifies
it, plus the exact text that line must hold. The check is

  * the key text occurs on **exactly one** line of the file (so we know precisely which line
    we mean -- no substring hunting), and
  * that line number is **the one the README prints**, and
  * it falls **inside** the cited range.

Keys are written from what the prose *claims* ("this is where the day is clamped"), not copied
from the file's current contents -- copying today's text would pin today's (possibly already
wrong) numbers and prove nothing. Each entry therefore also records *why* that line is the one.

Completeness runs both ways: the citations README prints must equal the table below. A new
citation without an entry fails, so the guard cannot fall behind the prose; an entry README no
longer prints fails too, so the table cannot rot.

    python3 game/story/verify-cites.py                  # repo default
    python3 game/story/verify-cites.py <readme> <root>  # for testing the checker itself

Exit 0 = every citation points at its key line; 1 = at least one is wrong (each is printed).
"""
import os
import re
import sys

ROOT = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
README = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'README.md')

# No backticks in these two patterns: `parse()` fullmatches them against the *body* of a
# backticked span (the span regex has already consumed the backticks).
CITE = re.compile(r'([A-Za-z0-9_./-]+\.(?:js|mjs|md|css|py|yaml|json)):(\d+)(?:-(\d+))?')
BARE = re.compile(r':(\d+)(?:-(\d+))?')

# README writes spec files by bare name (`balance.md:70`); resolve those to their real paths.
SHORT = {'balance.md': 'docs/REQUIREMENT/balance.md',
         'engine.md': 'docs/REQUIREMENT/engine.md',
         'content-rules.md': 'docs/REQUIREMENT/content-rules.md',
         'world.md': 'docs/REQUIREMENT/world.md',
         'maps.md': 'docs/REQUIREMENT/content/generated/maps.md',
         'tuning.js': 'game/src/tuning.js'}

# (resolved path, start, end) -> (key line number, exact text of that line, why that line is the one)
TABLE = {
    # -- 「可操作」: the action bar pinned to the viewport bottom below 860px
    ('game/style.css', 404, 414):
        (406, 'position: fixed;', 'the rule that pins #actions on narrow screens'),
    # -- 这些数从哪来: screen number -> generated rule -> spec clause
    ('docs/REQUIREMENT/content/generated/maps.md', 7, 7):
        (7, '| 旧原 | old-flat | map/T1/1 | T1 | 开局 |', 'the old-flat map record the prose quotes'),
    ('docs/REQUIREMENT/balance.md', 70, 70):
        (70, '| **`b` 回合基本收入** | 200 |', 'the b = 200 constant row'),
    ('docs/REQUIREMENT/balance.md', 361, 361):
        (361, '| 回合基本收入 `b` | 200 | 本文 |', 'the default-value table row for b'),
    ('docs/REQUIREMENT/balance.md', 360, 360):
        (360, '| 初始现金 `C0` | 12,000（`价格带/T3` 内）', 'the default-value table row for C0'),
    ('docs/REQUIREMENT/balance.md', 74, 74):
        (74, '| `C0` 默认初始现金 | 12,000 = 60u |', 'the C0 constant row (= b · D)'),
    ('docs/REQUIREMENT/balance.md', 71, 71):
        (71, '| **`D` 默认天数** | 60 |', 'the D = 60 constant row'),
    ('docs/REQUIREMENT/balance.md', 362, 362):
        (362, '| 天数 `D` / 上限 `D_max` | 60 / 120 |', 'the default-value table row for D'),
    ('game/README.md', 100, 100):
        (100, '3. **停下来时决定买不买**', 'the third beat names the 4,000 land+build price'),
    ('docs/REQUIREMENT/engine.md', 256, 257):
        (256, '| **买地** | T3；T6.② |', 'the buy verb row'),
    ('game/src/tuning.js', 97, 124):
        (103, 'export function buildRent({ seats, K, capital, r0 = 0.8 }) {', 'where buildRent is defined'),
    ('game/src/board.js', 149, 149):
        (149, 'roadCells: road.size,', 'where roadCells is produced'),
    ('docs/REQUIREMENT/balance.md', 160, 160):
        (160, 'N_rent = n · (n−1) · D · Adj² / K²', 'the N_rent formula'),
    ('docs/REQUIREMENT/balance.md', 168, 172):
        (169, 'R(h, t) = r₀ · C · h^0.5 · (i(t)/100) / N_rent', 'the R formula'),
    ('docs/REQUIREMENT/balance.md', 307, 307):
        (307, '2. **存款目标 = 1–2 次强制付款。** 一次收租 300–1,200', 'the one-rent design band'),
    ('docs/REQUIREMENT/engine.md', 271, 271):
        (271, '| **收租** | T6.② |', 'the rent-collection verb row'),
    ('docs/REQUIREMENT/balance.md', 266, 266):
        (266, '| 维护费 | 载具价 × 1% / 回合', 'the spec upkeep rule (vehicle price 1%/turn)'),
    ('game/src/tuning.js', 57, 75):
        (63, '// 为什么是 40 不是 10/25', 'the rationale block for upkeepPerLand'),
    ('docs/REQUIREMENT/engine.md', 273, 274):
        (273, '| **抵押** | T3 |', 'the mortgage verb row'),
    ('docs/REQUIREMENT/balance.md', 267, 269):
        (267, '| 抵押额 | 资产估值 × 50% |', 'the 50% mortgage rate'),
    ('game/src/engine.js', 513, 514):
        (513, 'const MORTGAGE_RATE = 0.5;', 'the 50% rate constant'),
    ('game/src/engine.js', 530, 530):
        (530, 'const amount = Math.round(landValue() * MORTGAGE_RATE);', 'where the mortgage payout is computed'),
    ('game/src/engine.js', 548, 548):
        (548, 'const due = Math.round(landValue() * MORTGAGE_RATE * (1 + MORTGAGE_DAY_RATE * days));',
         'where the redeem price is computed'),
    ('game/README.md', 98, 99):
        (98, '为什么不写「还能直行几格」', 'why the cell reports landing spot, not straight-ahead cells'),
    ('game/src/main.js', 1106, 1109):
        (1109, 'const estimates = options.map(c => ({ c, hits:', 'where the 估收 N 次 forecast is computed'),
    # -- 与文档不一致的四处
    ('docs/PRODUCT.md', 1138, 1138):
        (1138, '4. **每个数值变化都能点到底。**', 'the click-through requirement the prototype does not meet'),
    # -- 抵押是陷阱：抵押中的地停收租，但维持费照付（T22）
    ('game/src/engine.js', 488, 488):
        (488, 'if (c && c.owner && c.owner !== undefined && c.owner !== payer.id && !c.mortgaged) n += 1;',
         'a mortgaged lot stops collecting rent'),
    ('game/src/engine.js', 592, 592):
        (592, '原口径按全部持有地计',
         'comment recording the historical rule that counted mortgaged lots'),
    # 「维持费在掷骰时扣、结束回合结的是这一停的租」—— 说明 seed 144 那 202 是什么钱。
    ('game/src/engine.js', 604, 608):
        (604, 'pushLog(g, `${p.name} 付维持费 ${due}（${owned} 块地）`);',
         'upkeep is charged inside rollDice(), i.e. before the buy/end-turn decision'),
    ('game/src/engine.js', 1590, 1591):
        (1591, 'collectRentNow(g);',
         "endTurn() settles THIS STOP's rent — the 202 at seed 144 is rent, not upkeep"),
    ('game/src/main.js', 1219, 1224):
        (1224, 'el.title = `(${c},${r}) ${KIND_NAME[cell.kind] || cell.kind}`;',
         'the owned-cell title that carries only coordinates'),
    ('game/README.md', 93, 103):
        (93, '负责人坐在浏览器前，从按下「掷骰」到这一回合结束，要经历三件事：', 'the three-beat turn text the run contradicts'),
    # 旧判据随 `#4501 B` 改写而换锚：原来钉的 `? `第 ${Math.min(g.day, 60)} 天 · 本局已结束`
    # 已被 `displayDay()` 删掉（行号改准也指不回原文），改钉顶栏取那个派生值的那一行。
    # 语义没变：顶栏「第几天」必须是封顶后的派生值，不允许各处自写 `g.day`。
    ('game/src/main.js', 1445, 1447):
        (1447, 'const shownDay = displayDay(g);',
         'the settled day the status bar prints comes from displayDay() (the 60-vs-61 clamp)'),
    # -- 可读（整屏）: 日志窗每次重绘都钉到底（T11 修好后；修前是「只在推挤/合并时」）
    ('game/src/main.js', 1565, 1568):
        (1568, 'ol.scrollTop = before.atBottom ? max : Math.min(before.scrollTop, max);',
         'the whole rule in one line: follow when the reader was at the bottom, otherwise put his '
         'position back — and capture must happen before innerHTML is cleared'),
}

fails = []
text = open(README, encoding='utf-8').read()


def resolve(path):
    """README writes both `game/src/tuning.js` and the bare `tuning.js`; both must land on one file."""
    if path in SHORT:
        return SHORT[path]
    base = os.path.basename(path)
    if base in SHORT:
        return SHORT[base]
    return path


def parse():
    """Every citation README actually prints, with short names resolved.

    Scans backticked spans in document order, carrying the last full path forward. A bare
    `:NN` therefore resolves against the citation *before it on the line* -- previously the
    second loop used the line's *last* full path, which silently moved `:168-172` from
    `balance.md` onto a later `engine.md`.
    """
    found = set()
    for line in text.splitlines():
        last = None
        for span in re.finditer(r'`([^`]+)`', line):
            body = span.group(1)
            m = CITE.fullmatch(body)
            if m:
                last = resolve(m.group(1))
                found.add((last, int(m.group(2)), int(m.group(3) or m.group(2))))
                continue
            m = BARE.fullmatch(body)
            if m and last:
                found.add((last, int(m.group(1)), int(m.group(2) or m.group(1))))
    return found


# ---- 1. every citation the README prints must match a table entry, one to one ----
# Pair per path by best overlap rather than by exact (path, a, b) key. With exact keys, a
# citation whose *range* moved looked like "a new citation appeared" plus "an entry went
# unused" -- two messages, both wrong advice. Here it is one message saying the range moved.
found = parse()
by_path_found = {}
by_path_table = {}
for c in found:
    by_path_found.setdefault(c[0], []).append(c)
for c in TABLE:
    by_path_table.setdefault(c[0], []).append(c)

for path in sorted(set(by_path_found) | set(by_path_table)):
    pending_f = list(by_path_found.get(path, []))
    pending_t = list(by_path_table.get(path, []))
    for c in list(pending_f):
        if c in pending_t:
            pending_f.remove(c)
            pending_t.remove(c)
    while pending_f and pending_t:
        best = max(((f, t) for f in pending_f for t in pending_t),
                   key=lambda p: min(p[0][2], p[1][2]) - max(p[0][1], p[1][1]))
        f, t = best
        if min(f[2], t[2]) - max(f[1], t[1]) < 0:
            break
        pending_f.remove(f)
        pending_t.remove(t)
        fails.append(f'{path}: README cites {f[1]}-{f[2]} but the table expects {t[1]}-{t[2]} '
                     f'-- the cited range has moved')
    for f in pending_f:
        fails.append(f'{path}: README cites {f[1]}-{f[2]} with no table entry '
                     f'(add one in game/story/verify-cites.py)')
    for t in pending_t:
        fails.append(f'{path}: the table has an entry for {t[1]}-{t[2]} that README no longer '
                     f'cites (drop it so the table cannot rot)')

# ---- 2. each key text is unique, sits on the line the README prints, and is inside the range ----
for (path, a, b) in sorted(TABLE):
    key_line, key_text, why = TABLE[(path, a, b)]
    full = os.path.join(ROOT, path)
    if not os.path.exists(full):
        fails.append(f'{path}: README cites it but the file does not exist')
        continue
    src = open(full, encoding='utf-8').read().splitlines()
    if b > len(src):
        fails.append(f'{path}:{a}-{b} is past EOF ({len(src)} lines)')
        continue
    hits = [i + 1 for i, ln in enumerate(src) if key_text in ln]
    if not hits:
        fails.append(f'{path}:{a}-{b}: the key line ({why}) is not in the file any more; '
                     f'expected {key_text!r}')
    elif len(hits) > 1:
        fails.append(f'{path}:{a}-{b}: the key text {key_text!r} is on {len(hits)} lines '
                     f'{hits[:6]}; it must identify one line')
    elif hits[0] != key_line:
        fails.append(f'{path}:{a}-{b}: {why} is on line {hits[0]}, not {key_line} -- '
                     f'the cited range has moved')
    elif not (a <= hits[0] <= b):
        fails.append(f'{path}:{a}-{b} does not cover {why} (line {hits[0]})')

if fails:
    print(f'README CITATIONS: FAIL ({len(fails)})')
    for f in fails:
        print('  ·', f)
    sys.exit(1)
print(f'README CITATIONS: PASS ({len(TABLE)} cited blocks, {len(found)} citations; '
      f'each key line unique, on the cited line, inside its range)')
