#!/usr/bin/env python3
"""The README's measured claims vs the evidence beside this script.

`README.md` quotes numbers that come out of a browser run (`walk.json`, `decide-probe-*.json`).
Prose that outlives its evidence is how a record turns into folklore: re-run the story, the layout
moves, and the README keeps saying 445.2. So each cited number is checked **twice** — it must
(a) appear in the README text and (b) equal the value in the JSON. Either side drifting is a FAIL.

    python3 game/story/verify-readme.py                        # repo default
    python3 game/story/verify-readme.py <readme> <story-dir>   # for testing the checker itself

Exit 0 = every cited number reproduced; 1 = at least one drifted (each is printed).
"""
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
README = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'README.md')
STORY = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'game', 'story')
# The debt table lives outside this page. `M12_IMPL` exists ONLY so teeth-readme.py can mutate a
# COPY of it (the table's own structure is now pinned here, and a pin nobody can mutate is a pin
# nobody has tested). Normal runs never set it and read the real document.
IMPL = os.environ.get('M12_IMPL') or os.path.join(ROOT, 'docs', 'IMPLEMENTATION.md')

text = open(README, encoding='utf-8').read()
WALK = json.load(open(os.path.join(STORY, 'walk.json'), encoding='utf-8'))
DIST = os.path.join(ROOT, 'game', 'dist', 'monopoly12.html')
with open(DIST, 'rb') as dist_file:
    payload = dist_file.read()
LIVE_DIST = (len(payload), hashlib.sha256(payload).hexdigest())
WALK_DIST = (WALK['dist_bytes'], WALK['dist_sha256'])  # published 1dfecf7, not the current HTML
PROBE = {v: json.load(open(os.path.join(STORY, f'decide-probe-{v}.json'), encoding='utf-8'))
         for v in ('390x844', '1280x900')}

fails = []


def need(cond, msg):
    if not cond:
        fails.append(msg)


def cited(value, what):
    """The number must be in the README *and* be what the JSON says."""
    s = value if isinstance(value, str) else (f'{value:,}' if isinstance(value, int) and value > 9999 else str(value))
    need(s in text, f'{what}: README does not cite {s}')
    return s


def step(viewport, name):
    hits = [x for x in WALK['steps'] if x['viewport'] == viewport and x['step'] == name]
    assert len(hits) == 1, (viewport, name, len(hits))
    return hits[0]


def check(what, actual, expected):
    """Compare only. Whether the number is *cited* is a separate, explicit `cited()` call:
    a structural expectation (a dict of centres, a geometry tuple) is never printed in prose."""
    need(actual == expected, f'{what}: evidence says {actual}, expects {expected}')


# Keep the independently signed ordinary replay on its original artifact. A fixed-route
# rerun proves the trial build keeps that route and its receipts, not a new blind playtest.
_final = os.path.join(ROOT, 'game', 'story', 'blind-replay', 'final')
_land = os.path.join(STORY, 'road-land')
_rerun = os.path.join(_land, 'ordinary')
with open(os.path.join(_final, 'artifact.sha256'), encoding='utf-8') as _stamp:
    check('signed independent ordinary replay still identifies its release', _stamp.read().strip(),
          '731fb16d7d8105cbdb5d5a1b55a3a58d459a54b12e50d4604540f5f8cc8da2e4  game/dist/monopoly12.html')
with open(os.path.join(_rerun, 'artifact.sha256'), encoding='utf-8') as _stamp:
    check('ordinary replay rerun identifies the current dist', _stamp.read().strip(),
          f'{LIVE_DIST[1]}  game/dist/monopoly12.html')
with open(os.path.join(_final, 'combined.json'), encoding='utf-8') as _f, \
     open(os.path.join(_rerun, 'combined.json'), encoding='utf-8') as _c:
    _base, _now = json.load(_f), json.load(_c)
    # 逐字节全等不再是判据：2026-11-30 有意删掉了结算那句三选一的方向建议（`试试少买一块…`），
    # 而它原本就印在回执的第二行里。现在守的是**这条路线与它算出来的账**：
    #   ① 按下去的每个控件原文逐字相同（与基线等长）；
    #   ② 终局账本那一行逐字相同（19,762 / 19,118 / 16,356 / 16,074）；
    #   ③ 重开回到同一首轮。
    # 附注（账本行）照旧不比对：它是屏幕上的说明文字，这一轮就是要改它。
    need(_now['taps'] == _base['taps'],
         'ordinary replay route changed: ' + json.dumps({'baseline': _base['taps'], 'now': _now['taps']}, ensure_ascii=False))
    # 窄屏资产式先于顶栏出现。按语义定位唯一的终局顶栏，再逐字比较。
    _status = [line for line in _now['receipts'] if '本局已结束' in line]
    check('ordinary replay settlement ledger changed', _status, [_base['receipts'][0]])
    need(any('本局实收租 16,356，付租 16,074' in line for line in _now['receipts']),
         'ordinary replay rent totals changed')
    need(_now.get('reopenedSameOpening') is True and _base.get('reopenedSameOpening') is True,
         'ordinary replay no longer reopens the same opening')
# 2026-12-01（#4501）：这三份**都重跑过** —— 按各自 README 那条命令（`ROAD_STORY=land` /
# `ROAD_STORY=repair-ledger` / 默认 summary），产物只落 `$TMPDIR`，与树里那份逐字段比：
# **每份只有 `artifact` 两格不同**（bytes / sha256），`views` / `pass` / `taps` / 账本行全同。
#
# 那为什么这里钉的仍是**旧值**？因为本片的边界是「四份历史回执的既有字节不改」。所以树里
# 留着原始字节，而这里用**字面常量**钉它自己的身份 —— 与上面 `blind-replay/final` 同一形态。
# 下面那段 NOTE 会把这个状态印出来，不许一份全绿的 checker 暗示它们认当前 dist。
#
# 历史值必须是这里写死的字面量：拿 `road['artifact']` 与 `road['artifact']` 相比是自证。
# （我一度把这三条的理由写成「产生脚本不在树里」，那是错的：来自一次被 SIGKILL 的 `grep -r`。
#   判「树里没有 X」只能在 `git ls-files` 的全量清单上判。重跑命令与逐字段读数在
#   `repair-ledger/4501/RESULT.md` §6。）
HISTORICAL_ARTIFACT = {
    'bytes': 462552,
    'sha256': '0c9ab407fda1dbf365727aeb51f1f048cf3881146fcd933c403e04ee24797448',
}
with open(os.path.join(_land, 'north-replay.json'), encoding='utf-8') as _proof:
    _road = json.load(_proof)
    check('swap/repair replay still carries its recorded release stamp', _road['artifact'],
          HISTORICAL_ARTIFACT)
    check('swap/repair replay passed', _road['pass'], True)
with open(os.path.join(_land, 'replay.json'), encoding='utf-8') as _proof:
    _gap = json.load(_proof)
    check('three-way gap replay still carries its recorded release stamp', _gap['artifact'],
          HISTORICAL_ARTIFACT)
    check('three-way gap replay passed', _gap['pass'], True)
    check('three-way gap replay viewports', sorted(_gap['views']), ['compact', 'desktop'])
    for _view, _arms in _gap['views'].items():
        check(f'{_view} gap rent', {k: v['rent'] for k, v in _arms.items()},
              {'develop': 282, 'repair': 0, 'leave': 0})

with open(os.path.join(STORY, 'repair-ledger', 'final-closure.json'), encoding='utf-8') as _proof:
    _ledger = json.load(_proof)
    check('repair ledger replay still carries its recorded release stamp', _ledger['artifact'],
          HISTORICAL_ARTIFACT)
    check('repair ledger replay passed', _ledger['pass'], True)
    for _view in ('desktop', 'compact'):
        check(f'{_view} repair ledger first settlement balances',
              {k: v['afterSettlement'] for k, v in _ledger[_view].items()},
              {'before-roll': 11618, 'after-move': 11900})

print(f'NOTE: 当前 dist = {LIVE_DIST[1][:12]}…（{LIVE_DIST[0]} B）。')
print('  本检查读取归档回执，不运行浏览器。历史经营回放与盲读只代表各自版本。')

# ---------------- the run as a whole ----------------
need(len(WALK['steps']) == 14, f'walk.json has {len(WALK["steps"])} steps, not 14')
cited(14, 'step count')
need(WALK['text_identical_across_viewports'] is True, 'the two viewports are not text-identical')
need(WALK['diffs'] == [], f'text diffs non-empty: {WALK["diffs"]}')
for v in ('390x844', '1280x900'):
    check(f'{v} action count', WALK['actions'][v], 121)
    need(WALK['offline']['external_requests'][v] == [], f'{v} made external requests')
    need(WALK['dist_unchanged_by_run'][v] is True, f'{v} changed the dist')
check('historical WALK dist bytes', WALK['dist_bytes'], 340492)
cited(340492, 'historical WALK dist bytes')
check('historical WALK sha256', WALK['dist_sha256'],
      '0ff34cad345b9ccae9eb8a9476d2a157ebcc5763b7060a09d6b9e4ec56c5c403')
need(all(x['scrollY'] == 0 for x in WALK['steps']),
     'some step scrolled; "the page was never scrolled" is no longer the measured premise')

# ---------------- the story section quotes the run verbatim ----------------
# Every status bar the README shows must be a status bar the run actually printed, and every
# log line quoted in a blockquote must exist in walk.json. Names/numbers may be abridged with …,
# but a quoted line may not be invented.
statuses = {x['status'] for x in WALK['steps']}
shown = [l for l in text.splitlines() if l.lstrip().startswith('> 顶栏：`')]
need(len(shown) >= 6, f'only {len(shown)} status bar quotes in README')
for l in shown:
    s = l.split('`')[1]
    need(s in statuses, f'README shows a status bar the run never printed: {s}')
logs = {ln for x in WALK['steps'] for ln in x['logLines']}
# Log lines are the observables a reader trusts most, so check **every** quoted span that looks
# like one (「你 …」/「对手 …」/「—— 第 N 天 ——」) inside any blockquote, not only the first span
# of a line — the story quotes several per line.
seen = 0
for line in text.splitlines():
    if not line.lstrip().startswith('>'):
        continue
    for span in re.findall(r'`([^`]+)`', line):
        if span.startswith(('你 ', '对手 ', '—— ')):
            seen += 1
            need(span in logs, f'README quotes a log line the run never printed: {span}')
need(seen >= 13, f'only {seen} log lines quoted; the story used to quote 13')

# ---------------- operability: buttons / direction cells ----------------
clear = sum(1 for x in WALK['steps']
            if x['layout']['buttonsClear']['fullCount'] == x['layout']['buttonsClear']['total'])
check('steps with every button fully in view', clear, 13)
bad = [(x['viewport'], x['step'], x['layout']['buttonsClear']['failingLabels'])
       for x in WALK['steps']
       if x['layout']['buttonsClear']['fullCount'] < x['layout']['buttonsClear']['total']]
need(len(bad) == 1 and bad[0][:2] == ('1280x900', 'rent'),
     f'the only uncovered button should be 1280x900/rent, got {bad}')
if bad:
    need('865.5..904.9' in json.dumps(bad[0][2]), f'button geometry moved: {bad[0][2]}')
cited('865.5–904.9', 'uncovered button geometry')
for v in ('390x844', '1280x900'):
    d = step(v, 'dir')['layout']
    check(f'{v} dir buttons', d['buttonsClear']['total'], 0)
    check(f'{v} dir candidates in band', d['candidatesClear']['inBandCount'], 2)

# ---------------- buy screen, 390x844 ----------------
s = step('390x844', 'decide')
cells = s['layout']['boardCells']
centres = {(c['col'], c['row']): c['cy'] for c in s['layout']['offers']['cells']}
check('390 offers in band', s['layout']['offers']['inBandCount'], 3)
check('390 offer centres', centres, {(5, 2): 445.2, (6, 3): 491.8, (5, 4): 538.5})
for y in (445.2, 491.8, 538.5):
    cited(y, '390 offer centre')
for y in (445.2, 491.8, 538.5):
    cited(y, '390 offer centre')
check('390 band bottom', s['layout']['bar']['top'], 697.3)
check('390 board visible px', s['layout']['boardVisible']['visiblePx'], 311)
check('390 board px', s['layout']['board']['height'], 311)
check('390 board cells in band', cells['centreInBand'], 49)
check('390 board rows in band', cells['rowsInBand'], 7)

# ---------------- buy screen, 1280x900 ----------------
s2 = step('1280x900', 'decide')
centres2 = {(c['col'], c['row']): c['cy'] for c in s2['layout']['offers']['cells']}
check('1280 offers in band', s2['layout']['offers']['inBandCount'], 3)
check('1280 offer centres', centres2, {(5, 2): 592.4, (6, 3): 691.6, (5, 4): 790.6})
for y in (592.4, 691.6, 790.6):
    cited(y, '1280 offer centre')
check('1280 board visible px', s2['layout']['boardVisible']['visiblePx'], 547.5)
cited(547.5, '1280 board visible px')
cited('109.4', '1280 last offer distance to the fold')
check('1280 board px', s2['layout']['board']['height'], 678)
check('1280 board visible ratio', s2['layout']['boardVisible']['ratio'], 0.808)
cited('81%', '1280 board visible ratio as prose')
cells2 = s2['layout']['boardCells']
check('1280 board cells in band', cells2['centreInBand'], 42)
check('1280 board rows in band', cells2['rowsInBand'], 6)
need(s2['layout']['bar']['position'] == 'static', f'1280 action bar is {s2["layout"]["bar"]["position"]}')
cited('bar.position = static', 'action bar placement')

# ---------------- readability ----------------
sm390 = [x['scrollMax'] for x in WALK['steps'] if x['viewport'] == '390x844']
sm1280 = [x['scrollMax'] for x in WALK['steps'] if x['viewport'] == '1280x900']
check('390 scrollMax', sm390, [421, 610, 610, 728, 849, 795, 611])
check('1280 scrollMax', sm1280, [0, 163, 163, 173, 86, 271, 0])
for v in (86, 163, 173, 271, 421, 610, 611, 728, 795, 849):
    cited(v, 'scrollMax reading')
need(step('390x844', 'boot')['layout']['logs']['latest'] is None,
     'the boot screen now has a log line; the "six screens with logs" sentence is stale')
out390 = [x['step'] for x in WALK['steps']
          if x['viewport'] == '390x844' and x['layout']['logs']['latest']
          and not x['layout']['logs']['latest']['inBand']]
check('390 screens whose latest log is out of band', out390,
      ['roll', 'decide', 'day2', 'dir', 'rent', 'last'])
in1280 = [x['step'] for x in WALK['steps'] if x['viewport'] == '1280x900'
          and x['layout']['logs']['latest'] and x['layout']['logs']['latest']['inBand']]
# T11 修复的物理效果：把窗钉到底会让最新一行**在屏上真的上移**，所以 1280 的 `last`
# 从「几何在带外」变成「几何在带内」。别把这条当成布局变了——`scrollTop` 变了，
# `getBoundingClientRect()` 就跟着变；这也是为什么修前「只看几何」会漏掉 clipped-by-window。
check('1280 screens whose latest log is geometrically in band', in1280,
      ['roll', 'decide', 'dir', 'last'])

# 几何在带内 ≠ 读得到：1280 的 dir 那一行在它自己的日志窗可视区之外（只圆钳在窗里才看得见）。
# 这两条一起钉，是因为 README 把「2/6 可见」与「dir 的 159 px」写成了同一段的分界线；
# 只钉 visible 而不管 mode，量具退回去报 inBand 也仍然绿。
vis1280 = [x['step'] for x in WALK['steps'] if x['viewport'] == '1280x900'
           and x['layout']['logs']['latest'] and x['layout']['logs']['latest']['visible']]
# T11 修好之后（2026-11-27），1280 的 `dir` 与 `last` 也从「读不到」变成「读得到」
# （钉底把最新一行拉进了窗内）⇒ 可见数从 2/6 变 **4/6**，`clipped-by-window` 这个坏法
# 在两档的 14 步里都不再出现。这两条是那次修复的判据本体，不是叙述。
check('1280 screens where the newest log is readable', vis1280, ['roll', 'decide', 'dir', 'last'])
check('no step is clipped by its own log window any more',
      [x['step'] + '@' + x['viewport'] for x in WALK['steps']
       if (x['layout']['logs']['latest'] or {}).get('mode') == 'clipped-by-window'], [])

# 「日志窗每次重绘都钉到底」——修前这 8 个窗全在 0；现在每个都必须 == 上限。
over = [x for x in WALK['steps']
        if x['layout']['logs']['window'] and not x['layout']['logs']['window']['fits']]
check('log windows that overflow', len(over), 8)
check('every overflowing log window is pinned to its bottom',
      [(x['layout']['logs']['window']['scrollTop'], x['layout']['logs']['window']['scrollMax'])
       for x in over],
      [(x['layout']['logs']['window']['scrollMax'], x['layout']['logs']['window']['scrollMax'])
       for x in over])
need(any(x['layout']['logs']['window']['scrollMax'] > 0 for x in over),
     'no log window overflows — the pin assertion above would pass over nothing')
# 钉窗后再滚页面的代价：钉窗会把最新一行上移 `scrollMax - scrollTop`，剩下与可见带比。
# README 用这几个数说「到得了，但要越过整块盘面」，所以在这里逐屏重算。
def need_after_pinning(x):
    L, w = x['layout']['logs'], x['layout']['logs']['window']
    shift = w['scrollMax'] - w['scrollTop']
    return round(max(0.0, (L['latest']['bottom'] - shift) - x['layout']['visibleBand']['bottom']), 1)


# 形状不对要「点名红」，不能抛 KeyError：一抛，后面所有发现都没机会印出来，
# 而「红了」看起来又像是被测那一处坏了。#3296 那一轮我就是被这种假红坑过一次。
geometry = [x for x in WALK['steps'] if x['layout']['logs']['latest']]
missing = [(x['viewport'], x['step'], sorted(k for k in ('bottom', 'top', 'inBand', 'inWindow',
                                                       'visible', 'mode')
                                           if k not in x['layout']['logs']['latest']))
           for x in geometry]
check('latest log rows carry the geometry keys', [m for m in missing if m[2]], [])


# 缺键的行不进重算（那些行已经由上面那条形状断言点名），否则这里先抛 KeyError，
# 后面的发现全部读不到，红色看起来像是「形状断言坏了」。
rows = [x for x in WALK['steps']
        if x['layout']['logs']['latest'] and not [k for k in ('bottom', 'top', 'inBand',
                                                             'inWindow', 'visible', 'mode')
                                                  if k not in x['layout']['logs']['latest']]]
n390 = {x['step']: need_after_pinning(x) for x in rows if x['viewport'] == '390x844'}
check('390 page scroll after pinning the log window', n390,
      {'roll': 529.4, 'decide': 529.4, 'day2': 711.9, 'dir': 638.1, 'rent': 764.9, 'last': 442.4})
for y in (442.4, 638.1, 711.9, 764.9):
    cited(y, 'page scroll after pinning')
# README 说「都到得了」——那就是「所需滚动 ≤ 该屏 scrollMax」。这条要是假的，
# 「钉到底就能读到」就是空话，而上面那串数字看上去仍然合理。
reach390 = [(x['step'], need_after_pinning(x) <= x['scrollMax']) for x in rows
            if x['viewport'] == '390x844']
check('390 pinned rows reachable within page scrollMax', [ok for _, ok in reach390], [True] * len(reach390))
check('1280 dir needs no page scroll once pinned',
      need_after_pinning(step('1280x900', 'dir')), 0.0)
check('1280 last needs no page scroll once pinned',
      need_after_pinning(step('1280x900', 'last')), 0.0)
check('1280 day2 / rent page scroll after pinning',
      [need_after_pinning(step('1280x900', n)) for n in ('day2', 'rent')], [142.3, 240.4])
for y in (142.3, 240.4):
    cited(y, 'page scroll after pinning')
r = step('390x844', 'rent')['layout']['boardVisible']
check('390 rent board visible px', r['visiblePx'], 255.6)
check('390 rent board ratio', r['ratio'], 0.822)

# ---------------- the buy-screen probe ----------------
total = sum(len(d['checks']) for d in PROBE.values())
check('probe assertions', total, 25)
for v, d in PROBE.items():
    need([c['name'] for c in d['checks'] if not c['ok']] == [], f'{v} probe has failing checks')
    need(d['external_requests'] == [], f'{v} probe made external requests')
    check(f'{v} probe assertions', len(d['checks']), 13 if v == '390x844' else 12)

p = PROBE['390x844']
pick = lambda frag: [c for c in p['checks'] if frag in c['name']][0]['detail']  # noqa: E731
check('badge → offer mapping', pick('each badge number'),
      ['③(5,2)=offer#3', '①(6,3)=offer#1', '②(5,4)=offer#2'])
# `cited` is not used here on purpose: the probe prints `③(5,2)=offer#3` while the README
# writes the same mapping as 「①=(6,3)、②=(5,4)、③=(5,2)」. Same fact, different rendering,
# so a substring test would be a false red. The mapping itself is compared above, and the
# README's rendering is checked next.
for pair in ('①`=(6,3)', '②`=(5,4)', '③`=(5,2)'):
    need(pair in text, f'README does not render the badge mapping as {pair}')
check('390 hint sentences at scrollTop=0', pick('readable at scrollTop=0'),
      ['这一次买地的账@48.3', '这一屏列了 3 块@108.7', '【流动性】@169.1',
       '【回本】@189.3', '（「预计可收租 N 次」@511.5(needs scroll)'])
for y in (48.3, 108.7, 169.1, 189.3, 511.5):
    cited(y, 'hint sentence offset')
check('390 footnote geometry', pick('footnote is honestly below'),
      {'footnoteTop': 511.5, 'boxHeight': 240, 'needScrollPx': 380})
for v in (240, 380, 620):
    cited(v, 'hint cap geometry')
check('390 capped box', pick('hint cap takes effect only below 860px'),
      {'hasCapClass': True, 'maxHeight': '240px', 'overflowY': 'auto', 'clientHeight': 240})
cap1280 = [c for c in PROBE['1280x900']['checks']
           if 'hint cap takes effect only below 860px' in c['name']][0]['detail']
check('1280 capped box', cap1280,
      {'hasCapClass': True, 'maxHeight': 'none', 'overflowY': 'visible', 'clientHeight': 278})
cited('max-height: none', 'wide-screen cap is inert')

# ---------------- current release keyboard checks, unlike the archived WALK above ----------------
# Don't accept a plausible geometry receipt from another layout. The two probes use a fresh
# profile and the very same bare file entry we give players.
VIEWPORTS = ('1280x900', '360x640', '390x844')
KBUY = json.load(open(os.path.join(STORY, 'keyboard-buy.json'), encoding='utf-8'))
kb = {(r['viewport'], r['key']): r for r in KBUY['runs']}
check('keyboard-buy run set', sorted(kb), [(v, key) for v in VIEWPORTS for key in ('Enter', 'Space')])
check('keyboard-buy run count', len(KBUY['runs']), 2 * len(VIEWPORTS))
# 1280×900 从 10 个 Tab 变 9 个（2026-12-01，#4465）：侧栏「你」那张卡多了一行常驻的
# 「资产 = 现金 + 存款 + 地价」，卡片变高，日志卡随之下移，键盘走到日志时它已经落在视口带内，
# 于是少按一次 Tab 就能读到那条回执。**是少按一次，不是读不到** —— 同一条记录里
# `reading.buyLogReadable` 仍是 true（`game/story/keyboard-buy.json` 六组全 true）。
# 这不是放宽判据：数量仍然精确相等，只是从 10 变成 9。
READ_KEYS = {'360x640': ['PageDown'] * 2, '390x844': ['PageDown'], '1280x900': ['Tab'] * 9}
need(KBUY['mouseDispatchCalls'] == 0, 'keyboard-buy dispatched a mouse event')
for (v, key), r in kb.items():
    label = f'keyboard-buy {v} {key}'
    need(r['bought'] is True, f'{label} did not buy')
    check(f'{label} cash before', r['before']['cash'], 12200)
    check(f'{label} cash after', r['after']['cash'], 8200)
    check(f'{label} log line', r['buyLogLine'], '你 买下 (5,2)，付 4000，剩现金 8200')
    check(f'keyboard-buy keys at {v} ({key})', r['keys'], 14)
    check(f'{label} Tabs (menu / roll / cell)', (r['toOrdinary'], r['toRoll'], r['toCell']), (1, 3, 7))
    need(r['bareEntry'] is True, f'{label} did not open the public bare file')
    check(f'{label} focus target', r['cell'].split('|')[0], '5,2')
    status = r['receiptAfterPress']['statusCash']
    check(f'{label} visible cash samples', (status['topmost'], status['total'], status['readable']), (9, 9, True))
    steps = r['reading']['steps']
    check(f'{label} keys to read the buy log', [s['key'] for s in steps], READ_KEYS.get(v))
    log = (steps[-1] if steps else r['receiptAfterPress'])['buyLog']
    check(f'{label} visible log samples', (log['topmost'], log['total'], log['readable']), (9, 9, True))
    need(r['reading']['buyLogReadable'] is True, f'{label} could not read the purchase log with keys alone')
    need(r['ext'] == 0, f'{label} made external requests')
    need(r['distSame'] is True, f'{label} changed the dist')
    need(r['cleanup']['aliveAfterKill0'] is False, f'{label} browser survived the kill')
    need(r['cleanup']['profileGone'] is True, f'{label} left a profile behind')
need('game/story/keyboard-buy.mjs' in text, 'README does not name the probe behind the keyboard claim')
need('.scratch/kbd' not in text, 'README still cites .scratch/kbd, which does not ship (§5 T16)')

FOCUS = json.load(open(os.path.join(STORY, 'focus-visibility.json'), encoding='utf-8'))
focus = {r['viewport']: r for r in FOCUS['runs']}
check('focus run viewports', sorted(focus), list(VIEWPORTS))
check('focus run count', len(FOCUS['runs']), len(VIEWPORTS))
need(FOCUS['mode'] == 'baseline', 'focus evidence must be a non-control run')
for label, r in (('focus', FOCUS), ('keyboard-buy', KBUY)):
    check(f'{label} run saw the current dist (bytes, sha256)',
          (r['dist']['bytes'], r['dist']['sha256']), LIVE_DIST)
for v, r in focus.items():
    look = r['look']
    width = v.split('x')[0]
    need(r['bareEntry'] is True, f'{v}: focus probe did not open the public bare file')
    check(f'{width} focus target', look['cell'].split('|')[0], '5,2')
    check(f'{width} focus scrollY', look['scrollY'], 0)
    check(f'{width} focused-cell topmost samples', look['topmost'], 25)
    check(f'{width} focused-cell in-viewport samples', look['inViewport'], 25)
    check(f'{width} focused-cell blockers', look['blockers'], ['BUTTON.cell'])
    need(look['cellTop'] > look['headBottom'],
         f'{v}: the focused cell sits under the sticky head again (cellTop '
         f"{look['cellTop']} vs headBottom {look['headBottom']})")
    check(f'{width} head position', look['headPos'], 'static' if v == '1280x900' else 'sticky')
    need(look['focusVisible'] is True, f'{v}: the ring is not even computed')
    check(f'{v} ring', look['outline'], 'solid 3px rgb(27, 110, 168) offset 1px')
    need(r['ext'] == 0, f'{v} focus run made external requests')
    need(r['cleanup']['aliveAfterKill0'] is False, f'{v} browser survived the kill')
    need(r['cleanup']['profileGone'] is True, f'{v} left a profile behind')
for y in (306.4, 319.4, 104):
    cited(y, 'historical keyboard focus geometry')
need('T17' in text, 'README does not name the debt row it points at')
need('--control' in text, 'README does not say how the focus judgement is proven to have teeth')

# ---------------- one stop's ledger (ledger-probe) ----------------
# 主人两次抓到的都是同一种错：**钱不够**被当成**程序出错**。所以这里钉的是账面等式，
# 而不是某个措辞：同一停点的每条可点记录都要满足 实付 + 缺口 = 应收，逐块实付之和
# 必须等于这一停真正付出去的钱，合计行/收款行必须与逐块行同一套数。
LEDGER = json.load(open(os.path.join(STORY, 'ledger-probe.json'), encoding='utf-8'))
need(len(LEDGER['scenarios']) >= 2, 'ledger-probe 至少要覆盖「钱够」与「钱不够」两种局')
for _s in LEDGER['scenarios']:
    _rows = [r for r in _s['rows'] if r['kind'] in ('rent', 'stopTotal', 'credit')]
    need(len(_rows) >= 3, f"现金 {_s['cash']}: 可点记录太少（{len(_rows)}）")
    for _r in _rows:
        check(f"ledger 现金 {_s['cash']} {_r['kind']} 账面", _r['paid'] + _r['short'], _r['due'])
        need(_r['agrees'] is True, f"ledger 现金 {_s['cash']} {_r['kind']} 报了「对不上」")
    check(f"ledger 现金 {_s['cash']} 逐块实付之和", _s['perCellPaidSum'], _s['paidIntoPayee'])
    _total = [r for r in _rows if r['kind'] == 'stopTotal'][0]
    check(f"ledger 现金 {_s['cash']} 合计应收", _total['due'], _s['perCellDueSum'])
    check(f"ledger 现金 {_s['cash']} 合计实付", _total['paid'], _s['perCellPaidSum'])
need('game/story/ledger-probe.mjs' in text, 'README does not name the ledger probe')

# ---------------- prose that points somewhere ----------------
need('game/story/decide-probe.mjs' in text, 'README does not name the probe that backs its strongest claim')
# The debt range is the same class of number (T1–T11 drifted to T1–T12 when a row was added).
# Read the last row id from the table rather than printing it here.
debts = re.findall(r'^\| (T\d+) \|', open(IMPL, encoding='utf-8').read(), re.M)
last_debt = max(int(n[1:]) for n in debts)
need(f'T1–T{last_debt}' in text, f'README does not point at the current debt range T1–T{last_debt}')
check('T1 row is still the first debt', min(int(n[1:]) for n in debts), 1)

# The rows must be CONTIGUOUS and structurally identical, not merely present.
# Measured 2026-11-27: two blank lines between T11 and T12 split the table, so T12/T13/T14
# rendered as stray text outside the table in every Markdown renderer — and every gate stayed
# green, because the regex above only asks which row ids exist, never whether they form a table.
# A reader following a debt id would have found nothing to click.
_impl_lines = open(IMPL, encoding='utf-8').read().split('\n')
_row_ato = [i for i, l in enumerate(_impl_lines) if re.match(r'^\| T\d+ \|', l)]
need([b - a for a, b in zip(_row_ato, _row_ato[1:])] == [1] * (len(_row_ato) - 1),
     'the §5 debt rows are not contiguous: a blank line or prose sits between two rows '
     '(a blank line ends the table, so later rows render outside it)')
_bad_pipes = [(_impl_lines[i].split('|')[1].strip(), _impl_lines[i].count('|'))
              for i in _row_ato if _impl_lines[i].count('|') != 6]
need(not _bad_pipes, f'debt rows with the wrong number of cells (want 6 pipes): {_bad_pipes}')
_ids = [int(re.match(r'^\| (T\d+) \|', _impl_lines[i]).group(1)[1:]) for i in _row_ato]
need(_ids == list(range(1, len(_ids) + 1)),
     f'debt ids are not 1..{len(_ids)} without gaps or duplicates: {_ids}')

# ---------------- the commands this page tells you to run must exist ----------------
# Measured 2026-11-27: shipped prose in `docs/IMPLEMENTATION.md` T10 and in a comment inside
# `tools/check_all.py` cited `.scratch/m1final/teeth_mapfit.py` as the teeth test for
# judgement 4. `.scratch/` never enters the commit, so that evidence could not be followed
# from any clean checkout — and nothing went red, because no gate ever asked whether a
# command *path* printed in the docs exists. `verify-cites.py` checks cited `path:line`
# SOURCE pointers; it never looks at the command block, where the argument is a path.
# Two properties are asserted, both cheap and both broken by the same defect:
#   1. every `node <path>` / `python3 <path>` line inside the `sh` blocks resolves in ROOT;
#   2. none of them lives under `.scratch/` (the research dir is not in the commit).
# `python3 -c` is exempt (no file). Paths resolve against ROOT on purpose: teeth-readme.py
# feeds this checker a temp COPY of README, and command paths are repo-relative, not
# relative to whichever README file was passed in.
_cmd_arg = re.compile(r'(?:node|python3)\s+(\S+)')
_commands = []
block_counts = []
_blocks = list(re.finditer(r'```sh\n(.*?)```', text, re.S))
for _m in _blocks:
    _in_block = 0
    for _ln in _m.group(1).split('\n'):
        _s = _ln.strip()
        if not _s or _s.startswith('#'):
            continue  # a comment's path is prose, not a command
        for _c in _cmd_arg.finditer(_s):
            _commands.append(_c.group(1).rstrip('`'),)
            _in_block += 1
    block_counts.append(_in_block)
_missing = [a for a in _commands if a != '-c' and not os.path.exists(os.path.join(ROOT, a))]
need(not _missing, f'README prints commands whose file is not in the tree: {_missing}')
_scratch_cmds = [a for a in _commands if a.startswith('.scratch') or '/.scratch/' in a]
need(not _scratch_cmds, f'README prints commands inside the uncommitted research dir: {_scratch_cmds}')
# A judgement that loops over zero commands passes trivially, and a section whose whole command
# list became prose leaves the reader nothing to run — so the guard is PER BLOCK, not a total.
# Measured 2026-11-27: a global `>= 19` floor could not see one command demoted in a 20-line
# block, and my first M23 case was green for that reason (the case was wrong, not the pin).
need(all(block_counts), f'an `sh` block has no runnable command line (only prose/comments): '
     f'{block_counts} (README has {len(_blocks)} such blocks)')

# ---------------- prototyper's own page: same rule, and the fence that licenses .scratch ------
# `game/README.md` is the main entry point for the prototype, so it carries the same defect class
# as this page (T16). Measured 2026-11-27: its historical block asked the reader to run
# `node .scratch/660/save-probe.mjs`, which has not shipped since that probe became
# `game/test/save-probe.mjs` (§5 T14) — and it printed `42 条` / `20 条` for suites that had grown
# to 44 / 38. Nothing red, because only this README's command block was ever checked.
# The block is TITLED as dev-only, and `.scratch/` inside it is honest — the defect was that the
# title was prose nobody enforced, and that a *shipped* replacement sat in the same list looking
# like the old one. So: paths must resolve; `.scratch/` is allowed ONLY inside that dev section;
# and the test counts it quotes must match what the suites print.
# Overridable so the mutation suite can point this at a broken copy. Same seam as M12_IMPL:
# a judgement that cannot be fed a defect cannot be shown to have teeth.
GAME_MD = os.environ.get('M12_GAME_MD') or os.path.join(ROOT, 'game', 'README.md')
gtext = open(GAME_MD, encoding='utf-8').read()
_dev_at = gtext.find('历史研发自测')
need(_dev_at > 0, 'game/README.md no longer has the dev-only section its .scratch/ commands need')
_gcmds = []          # (path, inside_dev_section)
for _m in re.finditer(r'```(\w*)\n(.*?)```', gtext, re.S):
    for _ln in _m.group(2).split('\n'):
        _s = _ln.strip()
        if not _s or _s.startswith('#'):
            continue
        for _c in _cmd_arg.finditer(_s):
            _gcmds.append((_c.group(1).rstrip('`'), _m.start() > _dev_at))
need(len(_gcmds) >= 15, f'game/README.md printed only {len(_gcmds)} commands — did a block lose its lines?')
_gmiss = [a for a, _ in _gcmds if a != '-c' and not a.startswith('.scratch')
          and not os.path.exists(os.path.join(ROOT, a))]
need(not _gmiss, f'game/README.md prints commands whose file is not in the tree: {_gmiss}')
_gscratch_out = [a for a, dev in _gcmds if dev is False and a.startswith('.scratch')]
need(not _gscratch_out,
     f'game/README.md prints a .scratch/ command OUTSIDE its dev-only section: {_gscratch_out}')
# "42 条 / 20 条" drifted because the number lived only in prose. Neither suite keeps a list a
# checker can read at runtime — each prints a counter it accumulates — so the honest static pin is
# the REGISTRATION COUNT: how many `t('...')` calls exist. Measured 2026-11-27: those counts are
# 44 and 38, exactly what the suites print, so the number printed in prose can be held to them.
# Boundary to say out loud: a `t()` whose body makes zero assertions would still be counted, so
# this pins "the page agrees with the file", not "every case asserts something".
# Bind each field to its own slot on the current-artifact line. A historical stamp or a
# correct hash copied into the wrong slot cannot satisfy the current check.
_identity = re.search(
    r'^当前双击件：\*\*([\d,]+) B\*\*，SHA-256 `([0-9a-f]{64})`'
    r'（源 `game/src/main\.js` `([0-9a-f]{64})`、`game/style\.css` `([0-9a-f]{64})`）。$',
    gtext, re.M)
need(_identity is not None, 'game/README.md is missing the current artifact identity line')
if _identity:
    _size, _dist_sha, _main_sha, _css_sha = _identity.groups()
    check('game/README current dist bytes', _size, f'{LIVE_DIST[0]:,}')
    check('game/README current dist sha256', _dist_sha, LIVE_DIST[1])
    for _path, _sha in (('game/src/main.js', _main_sha), ('game/style.css', _css_sha)):
        with open(os.path.join(ROOT, _path), 'rb') as _file:
            check(f'game/README current {_path} sha256', _sha, hashlib.sha256(_file.read()).hexdigest())

_history = re.search(r'公开基线 `1dfecf7` 的双击件为 \*\*([\d,]+) B\*\*，SHA-256 `([0-9a-f]{64})`', gtext)
need(_history is not None, 'game/README.md is missing the historical WALK identity line')
if _history:
    check('game/README historical WALK identity', _history.groups(), (f'{WALK_DIST[0]:,}', WALK_DIST[1]))

# ---------------- 根页里那一句「本版可复建」到底说了什么 ----------------
# 2026-12-01 (#4529): this page printed 「逐字节相同的 447,830 B / `339392c1…`」. That number
# entered at `cd985ee` and survived four rebuilds while `check_dist.mjs` kept comparing "fresh
# build vs dist on disk": it never reads prose, so nothing was ever going to red it. Two rules,
# asserted in different directions so neither can absorb the other:
#   1. NEGATIVE: no byte count + 64-hex pair for the CURRENT artifact may be printed here. One
#      place carries the identity (`game/README.md`); a second copy is a second thing to go stale.
#      The historical WALK stamp on line 61 is exempt -- it names its own release (`1dfecf7`) and
#      cannot be mistaken for the current build.
#   2. POSITIVE: the sentence must name the file that carries the identity.
_cur = re.findall(r'\*\*([\d,]+) B\*\* / `([0-9a-f]{64})`', text)
need(_cur == [], f'README.md prints a current-artifact byte count + sha256 ({_cur}); the identity '
                 f'belongs only on game/README.md -- a second copy is a second thing to go stale, '
                 f'and check_dist never reads prose')
need('`game/README.md` 的当前产物身份行' in text,
     'README.md no longer points the reader at the one place the artifact identity is written')

for _cmd in ('engine.test.mjs', 'ui.smoke.mjs'):
    _src = open(os.path.join(ROOT, 'game', 'test', _cmd), encoding='utf-8').read()
    _n = len(re.findall(r'^\s*t\(', _src, re.M))
    _claims = re.findall(r'^node game/test/' + re.escape(_cmd) + r'[ \t]+#[ \t]*(\d+) 条', gtext, re.M)
    check(f'game/README {_cmd} count vs registered cases', _claims, [str(_n)])

# ---------------- the self-check counts (drifted once, uncaught) ----------------
# These three are counts of *other gates*, so no evidence JSON holds them: the number in
# the README was simply stale (two writers had become three; 29 citations had become 30;
# main.js had grown past what the prose said) and nothing went red. Each is now read from
# the thing it counts, not retyped.
import ast  # noqa: E402


def assigned(path, name):
    """The literal value of a module-level `name = ...`, read with ast.

    Parsed, not imported: `check_all.py` imports `paths` from its own directory, and
    `verify-cites.py` runs its whole check and sys.exits at import time. A checker that
    executes the thing it is counting is not a checker.
    """
    tree = ast.parse(open(path, encoding='utf-8').read())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(
                isinstance(t, ast.Name) and t.id == name for t in node.targets):
            return ast.literal_eval(node.value)
    raise AssertionError(f'{os.path.basename(path)} has no module-level {name}')

gates_dir = os.path.join(ROOT, 'tools', 'check_all.py')
wrote = len(assigned(gates_dir, 'GENERATORS')) + (1 if assigned(gates_dir, 'GAME_GENERATOR') else 0)
check('generators check_all runs', wrote, 3)
need('三个生成器' in text, 'README does not say check_all runs three generators')
check('entries in verify-cites.py TABLE',
      len(assigned(os.path.join(ROOT, 'game', 'story', 'verify-cites.py'), 'TABLE')), 34)
need('34 处引用' in text, 'README does not say verify-cites holds 34 citations')
with open(os.path.join(ROOT, 'game', 'src', 'main.js'), encoding='utf-8') as fh:
    # splitlines, not wc -l: `game/src/main.js` has no trailing newline, so wc prints one
    # fewer. Citation line numbers are counted the same way (verify-cites.py:203).
    main_lines = len(fh.read().splitlines())
need(f'{main_lines:,} 行' in text, f'README does not cite main.js as {main_lines:,} 行')
# The same sentence also prints the number `wc -l` would show, to explain why the two differ.
# That second number was stale for two rebuilds (said 2,128 while the file had 2,262 lines):
# gating only the splitlines count let half the sentence rot. Measure wc's answer, not a guess.
with open(os.path.join(ROOT, 'game', 'src', 'main.js'), encoding='utf-8') as fh:
    wc_lines = fh.read().count('\n')
check('main.js wc -l line count', wc_lines, main_lines - 1)  # the premise of the sentence
need(f'`wc -l` \u4f1a\u5370 {wc_lines:,}' in text,
     f'README does not say `wc -l` prints {wc_lines:,}')


# The two teeth suites are the same kind of claim ("this checker has teeth"), so the count the
# prose prints is read from the suite. `MUT` is appended to, not a literal, so it gets its own
# reader: count the appends.
def appended_cases(path, name):
    tree = ast.parse(open(path, encoding='utf-8').read())
    return sum(1 for n in ast.walk(tree)
               if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)
               and n.func.attr == 'append' and isinstance(n.func.value, ast.Name)
               and n.func.value.id == name)

toothy = os.path.join(ROOT, 'game', 'story')
cites_cases = appended_cases(os.path.join(toothy, 'teeth-cites.py'), 'MUT')
check('verify-cites teeth cases', cites_cases, 4)
need(f'（{cites_cases} 个变异' in text,
     f'README does not say teeth-cites has {cites_cases} mutations')
# `CASES` is filled at import time by decorators, so the count that matters is the number of
# `@case(...)` calls in the file — read statically, for the same reason nothing else here imports.
teeth_cases = sum(1 for n in ast.walk(ast.parse(open(os.path.join(toothy, 'teeth-readme.py'),
                                                       encoding='utf-8').read()))
                  if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == 'case')
# No fixed total here on purpose: this number counts this very file, so pinning it to a
# constant would just be a third copy — and adding a case would red the suite that holds it.
# What must hold is agreement: the page prints the count the file actually has.
need('log-view.mjs' in text, 'README does not name the log-view probe')
LV = json.load(open(os.path.join(STORY, 'log-view.json'), encoding='utf-8'))
need(len(LV['runs']) == 2, f"log-view runs: {len(LV['runs'])}")
for _r in LV['runs']:
    _fol = [s for s in _r['steps'] if s['phase'] == 'follow']
    _v = [s for s in _r['steps'] if s['phase'] == 'read-back-verdict'][0]
    need(_fol and all(s['ok'] for s in _fol), f"{_r['viewport']}: follow-by-default is not measured green")
    # The two halves of the rule are asserted separately on purpose: a single 'held' flag would
    # stay true for an implementation that restores the scrollTop AND for one that never moved.
    need(_v['mid'] is True, f"{_r['viewport']}: read-back did not stop mid-window (vacuous hold)")
    need(_v['held'] is True, f"{_r['viewport']}: reading back did not keep the position")
    need(_v['rowKept'] is True, f"{_r['viewport']}: the row being read was replaced")
    need(_v['grew'] is True, f"{_r['viewport']}: no new lines arrived (hold untested)")
    need(_r['ext'] == 0, f"{_r['viewport']}: log-view made external requests")
cited(110, 'log-view read-back position')
need(f'自己的 {teeth_cases} 个变异' in text,
     f'README does not say teeth-readme has {teeth_cases} variants')


# The same two numbers are printed a SECOND time inside the command fence (`# 49 个变异…`,
# `# 4 个变异：…`). Until #4550 only the prose copies above were matched, so the fence could say
# any number and the run stayed green: measured on `e7f57e3`, changing the fence to 46
# (teeth-readme) and to 5 (teeth-cites) each left rc=0 / `PASS`, while the same edit to the prose
# copy red'd on its own mutation. A second printed copy of a number with no judge is exactly the
# defect the root page's 447,830 B sentence had -- so both copies are now checked, not just one.
def fence_count(command, actual):
    """The `# N 个变异` printed beside a gate command must equal what that suite really has."""
    hits = [ln for ln in text.splitlines() if ln.startswith('python3 game/story/' + command)]
    need(len(hits) == 1,
         f'README must print the {command} command on exactly one line, found {len(hits)}')
    m = re.search(r'# (\d+) 个变异', hits[0]) if hits else None
    need(m is not None, f'README prints no 「N 个变异」 count beside the {command} command')
    if m:
        need(int(m.group(1)) == actual,
             f'README prints {m.group(1)} 个变异 beside {command}, but the suite has {actual}')


fence_count('teeth-readme.py', teeth_cases)
fence_count('teeth-cites.py', cites_cases)

# ---------------- 买地屏两侧的理由：位置也是判据 ----------------
# README 引了 y=124.5 / y=336 来证明「理由在首屏」。那是几何读数，会跟着文案长度变，
# 所以它必须来自一条随源提交的探针（`game/story/buy-reason-probe.mjs`），不是手抄。
# 这条闸]门的价值在于：下次有人把那句话挪回【回本】之后，y 会跳回 366，这里先红。
BR = json.load(open(os.path.join(STORY, 'buy-reason-probe.json'), encoding='utf-8'))
need(BR.get('fails') == [], f'buy-reason-probe 自己报了失败：{BR.get("fails")}')
# 两天各一条：第 3 天管「买这一侧的理由在首屏」，第 1 天管「跳过侧的判决在框内、长尾句在框外」。
# 后者是主人 2026-11-27 的提醒 —— 页面不许把滚动区里的句子写成首屏内容，所以它也得钉。
_d1 = [d for d in BR['days'] if d['day'] == 1]
_d3 = [d for d in BR['days'] if d['day'] == 3]
need(_d1 and _d3, 'buy-reason-probe 应当同时量第 1 天与第 3 天')
# 探针跑失败时也会写 JSON（`measured: null` + `fails`）。必须**点名**哪一天没量到，
# 不能让下面那行解引用 None 抛一个什么都不说的 TypeError。
# 实测：一次没走到买地屏的运行把证据覆盖成 null，检查器当场崩（master 上修过，这里漏了）。
_missing_days = [d['day'] for d in (_d1[0], _d3[0]) if d.get('measured') is None]
need(not _missing_days,
     f"buy-reason-probe 第 {_missing_days} 天 did not measure anything"
     f"（探针自己报：{BR.get('fails')}）")
_i1 = {x['phrase']: x for x in ((_d1[0].get('measured') or {}).get('items') or [])}
if _i1:
    need(_i1['收不回']['inside'] is True, '第 1 天：跳过侧的判决句不在首屏')
    need(_i1['跳过能保住这']['inside'] is False,
         '第 1 天：长尾句进了首屏 —— README 不能再把它说成滚动内容')
_bm = _d3[0].get('measured') or {'items': [], 'visibleBottom': 0}
_bi = {x['phrase']: x for x in _bm['items']}
if _bi:
    need(_bi['买完现金剩']['inside'] is True, '买地屏首屏看不到「买完现金剩」')
    need(_bi['能收回']['inside'] is True,
         '买这一侧的理由不在首屏（它又被排到框下了）')
    # 顺序也是判据：先现金、后理由、再「这一次买地的账」—— 理由必须与它的参照物相邻。
    need(_bi['买完现金剩']['top'] <= _bi['能收回']['top']
         <= _bi['这一次买地的账']['top'],
         '买地屏第一段的顺序变了：理由不再紧跟「买完现金剩」')
# 这两个字面量是 README 里印的 y 值。差超过 1 px 就说明文案或版式变了，页面必须重写。
for _v, _what in ((124.5, '「买完现金剩」/理由的首屏 y'), (336.4, '提示条限高框的底')):
    need(abs(float(_bm['visibleBottom']) - _v) < 1 if _what.startswith('提示条') else
         abs(float(_bi['买完现金剩']['top']) - _v) < 1,
         f'README 印的 {_what} 已经不是 {_v}')
    cited(_v, _what)
# 第 1 天那两个 y 也印在页面上：判决句在框内、长尾句在框外。
need(abs(float(_i1['收不回']['top']) - 164.8) < 1, '第 1 天判决句的 y 变了')
cited(164.8, '第 1 天跳过侧判决句的 y')

# ---------------- first game: how often the decision appears ----------------
# README:80 quotes 3–4 「买不买」 per 60 stops and **24/56** on the never-buy arm. Both numbers are
# load-bearing: .scratch/buyside's sweep counted 1,641 buy screens over 40 games (41/game) and the
# first reading looked like a 10x contradiction. It was not — those are the two policy arms of the
# same board. Only pinning both keeps that distinction in the page instead of in someone's head.
FG = json.load(open(os.path.join(STORY, 'firstgame-probe.json'), encoding='utf-8'))['summary']
check('firstgame stops (buy-always arm)', FG['medianStops'], 60)
check('firstgame 「买不买」 per game (buy-always arm)', FG['medianOffers'], 3)
check('firstgame 「买不买」 per game (never-buy arm)', FG['medianOffersNone'], 24)
check('firstgame stops (never-buy arm)', FG['medianStopsNone'], 56)
need(f"{FG['medianOffers']}–{FG['medianOffers'] + 1} 次" in text,
     'README does not cite the buy-always arm as 「3–4 次」')
need(f"{FG['medianOffersNone']}/{FG['medianStopsNone']}" in text,
     f"README does not cite the never-buy arm as {FG['medianOffersNone']}/{FG['medianStopsNone']}")
# The two arms must not be the same number: if they ever converge, the sentence above is wrong
# again and somebody has to rewrite it rather than quietly keep quoting the old pair.
need(FG['medianOffers'] != FG['medianOffersNone'],
     'the two arms now report the same offer count — README distinguishes them, so it must be rewritten')

# ---------------- direction screen: can the numbers on it pick the better turn? ----------------
# T29's argument: the direction screen carries no quantity that picks the better turn. THREE
# corrections landed on this probe (opponent-never-buys, then opponent-turn screens mixed into the
# sample with players[0] coordinates). The numbers below are the player-turn-only reading.
DF = json.load(open(os.path.join(STORY, 'dir-fork-probe.json'), encoding='utf-8'))['summary']
check('dir-fork player-turn screens', DF['screens'], 12)
check('dir-fork distinct states', DF['distinctStates'], 10)
check('dir-fork median spread', DF['spreadMedian'], 564)
check('dir-fork max spread', DF['spreadMax'], 14640)
check('dir-fork zero-spread screens', DF['zeroSpread'], 0)
for _key, _want in (('付租低者优先', 6), ('付租高者优先', 4), ('估收高者优先', 5)):
    check(f'dir-fork key「{_key}」 hits', DF['keyScores'][_key]['ok'], _want)
    check(f'dir-fork key「{_key}」 denominator', DF['keyScores'][_key]['n'], 10)
need(len(DF['sameNumbersDifferentOutcomes']) == 2,
     f"dir-fork: {len(DF['sameNumbersDifferentOutcomes'])} ambiguous screens, docs say 2")

# T32: is there ever a moment with two live reasons? The screen shows exactly two quantities
# (landing rent, lots buyable). The probe classifies each screen into equal / one-sided / trade-off.
# Trade-off is 0 today and that is the whole point of the debt row — if it ever rises above 0 the
# row must be rewritten (the decision became interesting), so both directions are pinned.
SH = DF['shape']
check('dir-fork equal screens', SH['equal'], 6)
check('dir-fork one-sided screens', SH['dominated'], 2)
check('dir-fork trade-off screens', SH['tradeoff'], 0)
need('真取舍 0' in text or '真取舍 **0**' in text,
     'docs do not state that no real trade-off has been measured')


# T34 was retracted the same day it was written: once only PLAYER-turn screens are counted (the
# earlier run mixed in the opponent's turns while measuring distance from players[0]), there are ZERO
# candidate pairs whose distance differs — so "walking far costs something" has no measurement at
# all. The gate pins the emptiness on purpose: that is the honest state, and a future run producing
# pairs will red here and force the hypothesis to become a finding (or be dropped).
DD = json.load(open(os.path.join(STORY, 'dir-distance-probe.json'), encoding='utf-8'))
check('dir-distance player-turn screens', DD['distinctScreens'], 10)
check('dir-distance distance-differing pairs', DD['nearVsFar']['pairs'], 0)
check('dir-distance trade-off screens', len(DD['tradeoffs']['list']), 0)
# 呼叫方与被呼叫者必须对上：两份文档都得说明只上证据。
_claimed = '无实证支持' in text or '只是假设' in text
_gm_text = open(GAME_MD, encoding='utf-8').read() if False else ''
need(_claimed, 'README does not state that the distance trade-off is only a hypothesis')

# ---------------- buy screen: does its verdict match the ending? ----------------
# T30 was rewritten after supervision found TWO defects in the first probe: the opponent never
# bought, and screens where nothing was affordable were counted as buy decisions (29 of 58). The
# corrected reading is the opposite of the first one: the verdict is right on 23 of 29 affordable
# positions. Pinned both halves — if agreement collapses the debt grows, and if it reaches 29/29 the
# row should be closed rather than kept.
BF = json.load(open(os.path.join(STORY, 'buy-fork-probe.json'), encoding='utf-8'))['summary']
check('buy-fork distinct states', BF['distinctStates'], 29)
check('buy-fork median spread', BF['spreadMedian'], 2360)
check('buy-fork max spread', BF['spreadMax'], 17080)
check('buy-fork zero-spread screens', BF['zeroSpread'], 0)
check('buy-fork "decline" is best', BF['declineBest'], 10)
check('buy-fork screens judged', BF['declineJudged'], 29)
check('buy-fork all-good screens', BF['byScreen']['allGood'], 21)
check('buy-fork all-bad screens', BF['byScreen']['allBad'], 8)
need('23/29' in text, 'README does not cite the 23/29 agreement figure')
need('4,442' in text and '6,722' in text and '3,500' in text and '4,846' in text,
     'README no longer names the six disagreeing positions')

# ---------------- direction screen: the trade sentence (the owner's ask) ----------------
# README §4 quotes the sentence and its position. The sentence is the whole point of that change,
# so both halves are pinned: if the wording drifts the page would quote text the screen no longer
# prints, and if it moves below the bar the claim "不滚就看得见" becomes false.
DT = json.load(open(os.path.join(STORY, 'dir-trade-probe.json'), encoding='utf-8'))
need(DT['hasTrade'] is True, 'the direction screen no longer prints the trade sentence')
need('这一拐' in DT['tradeText'], f"README quotes 这一拐 but the run printed {DT['tradeText']!r}")
need(DT['legs']['money'] and DT['legs']['lots'],
     'the trade sentence lost one of its two legs (money / lots)')
need(DT['scrollY'] == 0, 'the direction screen was scrolled — "不滚就看得见" needs re-measuring')
need(DT['rect']['bottom'] < DT['barTop'],
     'the trade sentence now sits under the action bar')
# The exact figures the page prints for that screen.
check('trade sentence rent gap', '少付 282 租' in DT['tradeText'], True)
check('trade sentence lot gap', '还多 1 块可买' in DT['tradeText'], True)
cited('248.2', 'trade sentence top')
cited('267.2', 'trade sentence bottom')

# ---------------- RELEASE.md: the separately-publishable statement ----------------
# The owner asked for a version that can be published on its own, so the page that *is* that
# statement needs the same treatment as README.md: its identity line must match the historical WALK artifact, and it
# must keep saying that the distance trade-off is only a hypothesis. (I had typed one digit of the
# sha wrong when writing it — this is the gate for exactly that.)
REL = os.path.join(ROOT, 'RELEASE.md')
if os.path.exists(REL):
    _rel = open(REL, encoding='utf-8').read()
    # Keep the current release distinct from archived measurements below it.
    _current = _rel.split('\n## 历史记录', 1)[0]
    with open(os.path.join(ROOT, 'game', 'dist', 'monopoly12.html'), 'rb') as artifact:
        _dist = artifact.read()
    need(f"**{len(_dist):,} B**" in _current, 'current RELEASE.md byte count differs from dist')
    need(hashlib.sha256(_dist).hexdigest() in _current, 'current RELEASE.md SHA-256 differs from dist')
    need(WALK['dist_sha256'] in _rel, 'RELEASE.md does not stamp the historical WALK dist sha')
    need(f"{WALK['dist_bytes']:,}" in _rel, 'RELEASE.md does not stamp the historical WALK dist byte count')
    need('假设' in _rel or '无实证支持' in _rel,
         'RELEASE.md no longer says the distance trade-off is only a hypothesis')
    need('这一拐' in _rel, 'RELEASE.md no longer names the shipped hint sentence')
    # the two probes it tells the reader to run must actually exist
    import re as _re
    for _cmd in _re.findall(r'node (game/story/[\w.-]+\.mjs)', _rel):
        need(os.path.exists(os.path.join(ROOT, _cmd)), f'RELEASE.md tells the reader to run {_cmd}, which is not in the tree')

# T35: the wide-sample census. The point of this row is that the choice IS real but the screen
# cannot inform it, so the load-bearing number is "identical readings but consequential endings".
# Pinned at 600 seeds because a 12-seed run gave me two wrong conclusions in a row (T32/T34).
CC = json.load(open(os.path.join(STORY, 'choice-census-probe.json'), encoding='utf-8'))
check('census seeds', CC['seeds'], 600)
check('census direction screens', CC['dir']['screens'], 600)
check('census identical-reading screens', CC['dir']['identicalReadings'], 316)
check('census identical-but-consequential', CC['dir']['identicalButConsequential'], 315)
check('census buy screens', CC['buy']['screens'], 1546)
check('census buy with consequence', CC['buy']['withConsequence'], 1511)
need('315/316' in text, 'docs do not cite the 315/316 identical-but-consequential figure')

# T36: I measured eight candidate "third quantities" before writing any of them into the screen.
# The load-bearing shape of the answer is: the keys that SEPARATE the pairs are worse than a coin
# flip, and the ones that would be right cannot separate them. Pinned so nobody re-proposes e.g.
# `ground2` (separates all 316, right only 34% — confidently wrong).
TQ = json.load(open(os.path.join(STORY, 'third-quantity-probe.json'), encoding='utf-8'))
check('third-quantity blind screens', TQ['blindScreens'], 316)
check('third-quantity blind but consequential', TQ['consequentialBlind'], 315)
check('third-quantity steps separates', TQ['byKey']['steps'], 0)
check('third-quantity ground2 separates', TQ['byKey']['ground2'], 316)
check('third-quantity ground2 right', TQ['accuracy']['ground2']['right'], 108)
check('third-quantity ground2 judged', TQ['accuracy']['ground2']['judged'], 316)
check('third-quantity myDist right', TQ['accuracy']['myDist']['right'], 77)
# The point of the row: nothing separates AND predicts.
for _k, _a in TQ['accuracy'].items():
    need(not (_a['judged'] > 50 and _a['right'] / max(_a['judged'], 1) > 0.6),
         f'{_k} now separates and predicts well — T36 must be rewritten as a finding')

# T38: the screen ALREADY prints two columns I had left out of "identical" (how many lots cover
# their upkeep, and the best expected rent count). Including them separates 271 of the 316 screens and
# the owner's priority rule picks the better branch 196/271 (72.3%) — better than every new quantity
# in T36. Both numbers pinned; if either moves, T38's recommendation changes.
PC = json.load(open(os.path.join(STORY, 'printed-clues-probe.json'), encoding='utf-8'))
check('printed-clues screens', PC['dirScreens'], 600)
check('printed-clues same rent+lots', PC['sameRentLots'], 316)
check('printed-clues still separable', PC['stillSeparable'], 271)
check('printed-clues separable and consequential', PC['separableAndConsequential'], 270)
check('printed-clues rule judged', PC['ruleJudged'], 270)
check('printed-clues rule right', PC['ruleRight'], 195)
need('72.2%' in text, 'README does not cite the 72.2% hit rate (ties excluded) of the on-screen clues')

# T37: T35's "consequential" figure is CONDITIONAL. Under botPlan() and an always-buy continuation
# it holds at 99.4%, but if the player never buys again it collapses to 19.7% — and only 6.4% of the
# screens differ because of the turn itself rather than the buying that follows. Pinned so a future
# run cannot quietly quote the unconditional version again.
BS = json.load(open(os.path.join(STORY, 'blind-sensitivity-probe.json'), encoding='utf-8'))
check('blind-sensitivity screens', BS['blindScreens'], 157)
check('blind-sensitivity under bot', BS['byPolicy']['bot'], 156)
check('blind-sensitivity under never-buy', BS['byPolicy']['never'], 31)
check('blind-sensitivity under always-buy', BS['byPolicy']['always'], 156)
check('blind-sensitivity lands differ', BS['landsDiffer'], 10)
need('19.7%' in text, 'README does not qualify the consequence figure with the never-buy continuation')

# T39: "label each turn with the kind of choice it is" only covers 9.3% of direction screens.
# The load-bearing part is BOTH numbers: the coverage (56/600) and the fact that a quarter of screens
# (152) get no label at all. If coverage ever jumps, the design note changes; if it drops, worse.
DK = json.load(open(os.path.join(STORY, 'dir-kind-probe.json'), encoding='utf-8'))
check('dir-kind screens', DK['screens'], 600)
check('dir-kind comparable', DK['comparable'], 118)
check('dir-kind comparable and undominated', DK['comparableAndUndominated'], 118)
check('dir-kind dominated', DK['dominated'], 37)
check('dir-kind untagged', DK['untagged'], 152)
check('dir-kind safe count', DK['kindCount']['safe'], 62)
check('dir-kind claim count', DK['kindCount']['claim'], 118)
check('dir-kind home count', DK['kindCount']['home'], 118)
need('19.7%' in text, 'docs do not cite the 19.7% coverage of the kind labels')

# T40: "closer to your own land" is worth money — 67.0% of contested screens under the default
# continuation, 77.4% if the player stops buying. Pinned with the denominators so the rate cannot be
# quoted without the sample it came from.
HV = json.load(open(os.path.join(STORY, 'home-value-probe.json'), encoding='utf-8'))
check('home-value contested screens', HV['screens'], 118)
check('home-value home wins (bot)', HV['byPolicy']['bot']['homeWins'], 71)
check('home-value judged (bot)', HV['byPolicy']['bot']['judged'], 106)
check('home-value home wins (never)', HV['byPolicy']['never']['homeWins'], 48)
check('home-value judged (never)', HV['byPolicy']['never']['judged'], 62)
need('67.0%' in text, 'docs do not cite the 67.0% figure for the home argument')
need('77.4%' in text, 'docs do not cite the 77.4% figure under the never-buy continuation')


# ---------------- the sweep must actually CONTAIN every probe ----------------
# This exists because it happened: `all-gates.sh` lived only in an untracked scratch dir, and for
# several rounds the probe lines I added to it simply did not persist — so "28 gates green" was
# partly "some gates were never run". A green sweep proves nothing about a gate it does not run.
# Now the sweep is tracked (game/story/all-gates.sh) and this judgement cross-checks the two lists:
# every evidence-producing probe under game/story/ must appear in the sweep, and every probe the
# sweep runs must exist. Either mismatch reds.
_SWEEP = os.path.join(ROOT, 'game', 'story', 'all-gates.sh')
if os.path.exists(_SWEEP):
    _sw = open(_SWEEP, encoding='utf-8').read()
    _ran = set(re.findall(r'game/story/([\w.-]+\.mjs)', _sw))
    _probes = {f for f in os.listdir(os.path.join(ROOT, 'game', 'story'))
               if f.endswith('.mjs')}
    # 只要求「随源探针」进闸门；steps/compare 这类是复建用的工具，不算门禁。
    _TOOLS = {'steps.mjs', 'compare.mjs', 'save-probe.mjs',
              'chrome-path.mjs'}   # 共享模块，不是验收入口
    _missing = sorted(p for p in _probes - _ran - _TOOLS)
    need(not _missing, f'这些探针没有进 all-gates.sh（绿了也不代表它们跑过）：{_missing}')
    _ghost = sorted(f for f in _ran if not os.path.exists(os.path.join(ROOT, 'game', 'story', f)))
    need(not _ghost, f'all-gates.sh 里跑着不存在的探针：{_ghost}')

# A gate that passes M12_EXPECT to a probe which ignores it runs but proves nothing — that happened
# twice (printed-clues, home-value). So: every sweep line that passes M12_EXPECT must point at a
# probe whose source actually reads that variable, and it must compare SOMETHING.
if os.path.exists(_SWEEP):
    _sw2 = open(_SWEEP, encoding='utf-8').read()
    for _l in _sw2.split('\n'):
        if 'M12_EXPECT=' not in _l:
            continue
        _m = re.search(r'game/story/([\w.-]+\.mjs)', _l)
        if not _m:
            continue
        _src = open(os.path.join(ROOT, 'game', 'story', _m.group(1)), encoding='utf-8').read()
        need('M12_EXPECT' in _src,
             f'{_m.group(1)} 被传了 M12_EXPECT 却从不读它 —— 这条门禁在空转')
        need('process.exit(1)' in _src and 'DRIFT' in _src,
             f'{_m.group(1)} 读了 M12_EXPECT 却没有「不一致就退出 1」的判定')


# Real-mobile re-check of the buy screen. Every "390 shows all three lots" claim was measured in a
# DESKTOP window resized to 390; after the viewport fix the real-phone layout is single-column, so
# the claim had to be re-measured with mobile:true. Pinned because the whole point is that these two
# modes are not interchangeable (T41).
MD = json.load(open(os.path.join(STORY, 'mobile-decide-probe.json'), encoding='utf-8'))
check('mobile decide inner width', MD['innerWidth'], 390)
check('mobile decide offers', MD['offers'], 3)
check('mobile decide lots in band', sum(1 for l in MD['lots'] if l['inBand']), 3)
check('mobile decide lots hittable', sum(1 for l in MD['lots'] if l['hitSelf']), 3)
check('mobile decide real purchase', MD['click']['bought'], True)
check('mobile decide cash after', MD['click']['cashAfter'], 8200)
need('451' in text and '548' in text,
     'README does not cite the real-mobile lot centres (451 / 548)')

# The owner caught RELEASE.md contradicting itself: the intro said "this version ships one thing"
# while a later section called the hint "the only new thing" — yet the same commit also shipped the
# mobile entry. A release note that miscounts what it contains is worse than none, so the count and
# the wording are now cross-checked.
if os.path.exists(REL):
    _rel2 = open(REL, encoding='utf-8').read()
    _bullets = re.findall(r'^\d\. \*\*', _rel2, re.M)
    if len(_bullets) >= 2:
        need('唯一的新东西' not in _rel2,
             'RELEASE.md 开头列了多件事，正文却还说「唯一的新东西」')
        # 按**实际条数**校验，不写死「两件」—— 这条判据第一次就是靠写死的词才没抓到
        # RELEASE.md 从两件变成三件。中文数字只有一个到三就够用（再多就该改写格式了）。
        _ZH = {1: '一件', 2: '两件', 3: '三件', 4: '四件', 5: '五件'}
        _want = _ZH.get(len(_bullets))
        if _want:
            need(_want in _rel2,
                 f'RELEASE.md 列了 {len(_bullets)} 件事，开头却没说「{_want}」')

# T42: the owner played both arms of one direction screen with real touch and both finished —
# so that fork really does serve two plans (south wins on assets at day 60; north forces a
# bankruptcy on day 8). The probe pins the population of such forks so the claim cannot quietly rot.
CR = json.load(open(os.path.join(STORY, 'contrast-probe.json'), encoding='utf-8'))
check('contrast seeds', CR['seeds'], 600)
check('contrast fork count', CR['cases'], 433)
check('contrast top fork seed', CR['top'][0]['seed'], 25)
check('contrast top fork spread', CR['top'][0]['spread'], 14640)
need('18,732' in text and '13,680' in text,
     'docs do not cite the owner-run contrast pair (18,732 / 13,680)')

# T43: within a SAME-LENGTH window, the only quantity that both separates the arms and predicts
# the better ending is "did you buy within 5 of your turns" (133/133). Notably `assetsAt10` looks
# even better (99.2%) but agrees with the final ranking 492/496 — it is just the ending in advance.
# Both facts pinned: the good one so it is not lost, the leak so nobody sells it as a reason.
FE = json.load(open(os.path.join(STORY, 'fork-evidence-probe.json'), encoding='utf-8'))
check('fork-evidence bought5 separates', FE['byKey']['bought5']['separates'], 133)
check('fork-evidence bought5 judged', FE['byKey']['bought5']['judged'], 133)
check('fork-evidence bought5 right', FE['byKey']['bought5']['right'], 133)
check('fork-evidence cashAt10 right', FE['byKey']['cashAt10']['right'], 137)
check('fork-evidence cashAt10 judged', FE['byKey']['cashAt10']['judged'], 273)
check('fork-evidence assetsAt10 agrees with final', FE['a10Agrees'], 492)
check('fork-evidence assetsAt10 judged', FE['a10Judged'], 496)
# NOTE: these two used to pin 0 (my reading bug: wrong regex + no window clamp). The owner caught it;
# the corrected reading is what is pinned now, and the paid/taken asymmetry is the interesting part.
check('fork-evidence rentTaken separates', FE['byKey']['rentTaken']['separates'], 567)
check('fork-evidence rentTaken right', FE['byKey']['rentTaken']['right'], 538)
check('fork-evidence rentTaken judged', FE['byKey']['rentTaken']['judged'], 539)
check('fork-evidence rentPaid separates', FE['byKey']['rentPaid']['separates'], 596)
check('fork-evidence rentPaid right', FE['byKey']['rentPaid']['right'], 74)
need('538/539' in text, 'docs do not cite the 538/539 received-rent figure')

# T42's contrast was run by the OWNER on real touch, so the only evidence is his receipt. It used to
# live under /var/tmp (host temp, disappears); it is now in the repo and this judgement keeps it
# readable AND re-checkable: the numbers the docs quote must be in that file.
_RC = os.path.join(ROOT, 'game', 'story', 'contrast-receipt', 'operator-seed25-receipt.json')
need(os.path.exists(_RC), 'contrast receipt is not in the repo (it was under /var/tmp before)')
if os.path.exists(_RC):
    _rc = json.load(open(_RC, encoding='utf-8'))
    _by = {r['branch']: r for r in _rc}
    need(set(_by) == {'南', '北'}, f'receipt branches changed: {sorted(_by)}')
    for _b, _want in (('南', '18,732'), ('北', '13,680')):
        need(_want in _by[_b]['status'],
             f'receipt for {_b} does not contain {_want} (docs quote it)')
    # 两支都赢是这份回执的事实，文档里不许再说「胜负不同」
    need('资产判' in _by['南']['hint'] or '赢（资产' in _by['南']['hint'],
         'south arm no longer reads as an asset win')
    need('破产' in _by['北']['hint'], 'north arm no longer reads as a bankruptcy')
    need('胜负不同' not in text, 'docs claim 胜负不同, but both arms won')

# The receipt under contrast-receipt/ is an ARCHIVE (its operator script points at another project's
# playwright and a root-level game.html that does not exist), so a fresh checkout needs a runnable
# entry. contrast-replay.mjs is that entry: shipped page + CHROME_BIN. Pinned so the "you can re-run
# this" claim stays true, and so the archived script is never silently presented as runnable.
_CREC = os.path.join(ROOT, 'game', 'story', 'contrast-receipt')
need(os.path.exists(os.path.join(_CREC, 'README.md')),
     'contrast-receipt has no README saying what is archive vs runnable')
if os.path.exists(os.path.join(_CREC, 'README.md')):
    _crm = open(os.path.join(_CREC, 'README.md'), encoding='utf-8').read()
    need('归档原稿' in _crm and 'contrast-replay.mjs' in _crm,
         'contrast-receipt/README.md must mark the operator script as archive AND name the runnable entry')
    _op = open(os.path.join(_CREC, 'operator-play.mjs'), encoding='utf-8').read()
    # 原稿里的本机路径已被清掉（见下面的发布内容扫描）；这里只需确认它仍指向随源产物，
    # 而不是根目录那个并不存在的 game.html。
    need('game/dist/monopoly12.html' in _op,
         'the archived operator script no longer points at the shipped page')
CRP = json.load(open(os.path.join(STORY, 'contrast-replay.json'), encoding='utf-8'))
check('contrast-replay reaches the fork', bool(CRP['arms']['南']['fork']['hint']), True)
# 这两条是主人指出来的洞：先前两支 assets 都是 null，检查却整体 OK。
check('contrast-replay south assets', CRP['arms']['南']['assets'], 18732)
check('contrast-replay north assets', CRP['arms']['北']['assets'], 13680)
need(CRP['arms']['南']['assets'] is not None and CRP['arms']['北']['assets'] is not None,
     'contrast-replay reported null assets — a reading failure must not pass as evidence')
need(CRP['arms']['南']['timedOut'] is False and CRP['arms']['北']['timedOut'] is False,
     'a contrast-replay arm hit its time budget; the run has no conclusion')
check('contrast-replay both arms finished', CRP['checks']['两支都到终局'], True)
check('contrast-replay first buys differ', CRP['checks']['两支首买不同'], True)
check('contrast-replay outcomes differ', CRP['checks']['两支结局不同'], True)

# No builder-machine paths in the files that actually SHIP. The owner caught two holes in my earlier
# version: (a) it skipped the checker itself, so this very block's examples went un-scanned;
# (b) it walked the directory and white-listed dev notes by name, which is a rule that can rot.
# The honest rule is: scan exactly what the release contains — `git ls-files` — and nothing else.
# Dev notes are not in that list, so they need no whitelist.
# NOTE: this block must not contain a literal machine path either (it is scanned like everything
# else); the marks are assembled from fragments for that reason.
_LOCAL_MARKS = ('/mnt' + '/d/vibe/', '/home' + '/z/', '/var' + '/tmp/', '.' + 'anim-linux-deps',
                'hyper' + 'maker')
# `.txt` 是 2026-12-01 补的：实测（`#4501`）把带本机标记的 `.txt` 塞进索引，扫描 **rc=0**
# —— 它漏了，而 `.md` 同内容 rc=1。tracked `.txt` 当时是 0 个，所以「加完立即绿」不算证据，
# 红臂才是：塞一个含标记的 `.txt` 进索引 → 必须 rc=1 且点名该文件；取回 → rc=0。
_TEXT_EXT = ('.md', '.mjs', '.js', '.py', '.json', '.sh', '.css', '.html', '.txt')
_tracked = []
try:
    import subprocess as _sp
    _out = _sp.run(['git', 'ls-files'], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    _tracked = [x for x in _out.split('\n') if x.strip()]
except Exception:
    # 没有 git（例如从 tar 解出的树）时退回遍历，但**不跳过任何文件**。
    for _root, _dirs, _files in os.walk(ROOT):
        if any(x in _root for x in ('.git', '.scratch', '.tmp', '.praxis2', 'node_modules')):
            continue
        for _f in _files:
            _tracked.append(os.path.relpath(os.path.join(_root, _f), ROOT))
_leaks = []
for _rel in _tracked:
    if not _rel.endswith(_TEXT_EXT):
        continue
    _p = os.path.join(ROOT, _rel)
    if not os.path.exists(_p):
        continue
    try:
        _txt = open(_p, encoding='utf-8').read()
    except (UnicodeDecodeError, OSError):
        continue
    for _m in _LOCAL_MARKS:
        if _m in _txt:
            _leaks.append(f'{_rel}: {_m}')
need(not _leaks, f'发布内容里出现本机路径：{sorted(set(_leaks))[:5]}')

# "换浏览器只改一处" is a maintenance claim the owner asked for; until now 13 probe files each
# carried their own copy of the resolution rule (and leaked machine paths with it). Gate: exactly one
# file may define it, and every browser probe must import that one.
_CHROME_DEF = []
_STORY = os.path.join(ROOT, 'game', 'story')
for _f in sorted(os.listdir(_STORY)):
    if not _f.endswith('.mjs'):
        continue
    _txt = open(os.path.join(_STORY, _f), encoding='utf-8').read()
    if 'function findChrome' in _txt:
        _CHROME_DEF.append(_f)
check('files defining findChrome', _CHROME_DEF, ['chrome-path.mjs'])
_USERS = [f for f in sorted(os.listdir(_STORY))
          if f.endswith('.mjs') and f != 'chrome-path.mjs'
          and 'chrome.launch' in open(os.path.join(_STORY, f), encoding='utf-8').read()]
for _u in _USERS:
    _txt = open(os.path.join(_STORY, _u), encoding='utf-8').read()
    need("from './chrome-path.mjs'" in _txt,
         f'{_u} 启动浏览器却不 import 共享的 chrome-path.mjs —— 换浏览器就要改两处')

# ---------------- shipped evidence must not embed per-run values ----------------
# README:235 tells the reader that group 3 rewrites `game/story/` in place and that "今天跑完逐字节相同，
# 所以 git status 应该干净". That sentence was FALSE for four files: each probe persisted its Chrome PID
# under `cleanup.pid`, so simply following the instructions dirtied the tree and the reader would think
# they had broken something. The cleanup judgement never needed the number ("is the process gone" is
# `aliveAfterKill0`), it was printed to the terminal for a human and copied into the artifact.
#
# This is the gate for that class: any key whose value changes from one run to the next must not be in a
# committed evidence file. Deliberately narrow — a whitelist cannot be written here — so it names the
# known offenders by key and checks values that are obviously run-scoped (PID, port, tmp path).
_RUNSCOPED = {'pid', 'chromePid', 'port', 'devtoolsPort', 'profile', 'profileDir', 'tmpdir'}
_evidence = sorted(f for f in os.listdir(STORY) if f.endswith('.json'))
_leaks = []
for _f in _evidence:
    def _walk(node, path):
        if isinstance(node, dict):
            for k, v in node.items():
                if k in _RUNSCOPED:
                    _leaks.append(f'{_f}: {path}{k}')
                _walk(v, f'{path}{k}.')
        elif isinstance(node, list):
            for i, v in enumerate(node):
                _walk(v, f'{path}[{i}].')
    _walk(json.load(open(os.path.join(STORY, _f), encoding='utf-8')), '')
# The scan must not pass over nothing: at least one evidence file has to carry a browser cleanup
# block, which is the only place a per-run value can hide today. A file count would be the wrong
# yardstick — teeth-readme copies a subset of the directory into its temp tree.
need(any('cleanup' in json.dumps(json.load(open(os.path.join(STORY, f), encoding='utf-8')))
         for f in _evidence),
     'no evidence file carries a browser cleanup block — the per-run scan below is vacuous')
need(not _leaks,
     '证据文件里带着每次运行都变的过程量（重跑会让 git status 变脏，与 README:235 相反）：'
     + ', '.join(_leaks[:6]))
# T48: README §8b walks the reader through a five-minute trade-off. Its numbers come from a real
# browser run on THIS build, so they are read from the JSON beside the probe and checked twice:
# present in the README, and equal to the evidence. Both are load-bearing — dropping the "cash +
# deposit" half makes the section read as a clean win for one arm.
SF = json.load(open(os.path.join(STORY, 'short-fork-browser-26.json'), encoding='utf-8'))
need(SF['samePosition'] is True, 'short-fork browser run did not fork from one position')
need(SF.get('sameHint') is True, 'the two arms did not see the same hint')
_sf = {a['dir']: a for a in SF['arms']}
need(len(_sf) == 2, f'short-fork run has {len(_sf)} arms, not 2')
check('short-fork south rent', _sf['南']['rentIn'], 4905)
check('short-fork north rent', _sf['北']['rentIn'], 3270)
check('short-fork south assets', _sf['南']['end']['assets'], 16797)
check('short-fork north assets', _sf['北']['end']['assets'], 13887)
check('short-fork south lands', _sf['南']['end']['lands'], 3)
check('short-fork north lands', _sf['北']['end']['lands'], 2)
check('short-fork south liquid', _sf['南']['end']['liquid'], 4797)
check('short-fork north liquid', _sf['北']['end']['liquid'], 5887)
for _v in ('4,905', '3,270', '16,797', '13,887', '4,797', '5,887'):
    cited(_v, f'short-fork number {_v}')
# The window must be measured AFTER the fork. A whole-log sum would fold in the previous turn's
# rent and silently inflate both arms (that was a real defect in the probe's first version).
for _a in SF['arms']:
    need(_a['rentBefore'] == 0,
         f"rent collected BEFORE the fork is not zero ({_a['dir']}: {_a['rentBefore']})")
need('分叉之后' in text, 'README no longer says the rent figure is measured after the fork')
need('两条付租都是 0' in text, 'README no longer quotes the screen sentence it claims to quote')
need(SF['hint'].count('两条付租都是 0') == 1,
     'the quoted screen sentence is not in the run the section cites')
# The instruction must match the page: one click on 买 hands the turn over, and buying both day-1
# lots is impossible (buying one ends the turn). Measured in this build.
need('两块都买' not in text, 'README tells the reader to buy both day-1 lots (impossible)')
need('不需要按「结束回合」' in text,
     'README no longer says the 买 click itself ends the turn (the page has no 结束回合 step there)')
# The two-account rule the section states, read back off the engine instead of trusted from prose.
ENGINE_JS = os.environ.get('M12_ENGINE') or os.path.join(ROOT, 'game', 'src', 'engine.js')
_eng = open(ENGINE_JS, encoding='utf-8').read()
for _why, _pat in (
        ('ordinary buy only spends cash', r'return p\.cash \+ \(g\.roadCollapse \? p\.deposit : 0\);'),
        ('buy rejects short funds', r'if \(purchaseFunds\(g, p\) < cost\) return false;'),
        ('dig only spends cash', r'if \(p\.cash < ECON\.digCost\)'),
        ('redeem only spends cash', r'if \(p\.cash < due\) return \{ ok: false'),
        ('rent accepts cash+deposit', r'const have = payer\.cash \+ payer\.deposit;'),
        ('upkeep accepts cash+deposit', r'\} else if \(p\.cash \+ p\.deposit >= due\) \{')):
    need(re.search(_pat, _eng) is not None,
         f'README 写的两本账规则不再成立：{_why}')
need('存款不能买地' in text, 'README no longer tells the reader that deposit cannot buy land')
# seed 189 is quoted too, and the first version of this section said "that game ends day 4-5".
# MEASURED: both arms run to a real ending (opponent bankrupt) at days 5 and 11, so the windows are
# 2 and 8 own turns — the rent difference is a length artifact, not a same-window comparison.
# Pinned so the corrected wording cannot silently revert to the old false claim.
SF9 = json.load(open(os.path.join(STORY, 'short-fork-browser-189.json'), encoding='utf-8'))
_sf9 = {a['dir']: a for a in SF9['arms']}
check('189 south own turns', _sf9['南']['ownTurns'], 2)
check('189 north own turns', _sf9['北']['ownTurns'], 8)
check('189 south end day', _sf9['南']['end']['day'], 5)
check('189 north end day', _sf9['北']['end']['day'], 11)
check('189 south rent', _sf9['南']['rentIn'], 640)
check('189 north rent', _sf9['北']['rentIn'], 2168)
for _a in SF9['arms']:
    need(_a['end']['over'] is True, f"seed 189 arm {_a['dir']} did not reach a real ending")
need(SF9['windowTruncated'] is True, 'seed 189 is no longer a truncated-window case')
need('第 4–5 天就结束' not in text,
     'README repeats the false claim that the seed-189 game ends on day 4-5 '
     '(measured: days 5 and 11, windows 2 and 8)')
need('不是同一个十回合里的差价' in text,
     'README no longer warns that the seed-189 rent difference is a length artifact')
for _v in ('640', '2,168'):
    cited(_v, f'189 rent {_v}')

# The 200-seed distribution the page quotes ("不是随便走都有"). It lives in the shipped JSON, so every
# number on the page is read back from it. Measured 2026-11-28 on the published build: 186 forks,
# 111 same-window, 110 both-cashed-out, 99 differing, 25 contested, 74 dominated (25+74=99).
SF200 = json.load(open(os.path.join(STORY, 'short-fork-probe.json'), encoding='utf-8'))
check('200 seeds', len(SF200['seeds']), 200)
check('200 forks', SF200['forksSeen'], 186)
check('200 same-window', SF200['forksEqualWindow'], 111)
check('200 both cashed out', SF200['forksEqualWindowCashedOut'], 110)
check('200 differing', SF200['forksCashedOutAndDifferent'], 99)
check('200 contested', SF200['forksContested'], 25)
check('200 dominated', SF200['forksDominated'], 74)
need(SF200['forksContested'] + SF200['forksDominated'] == SF200['forksCashedOutAndDifferent'],
     'the claimed split no longer adds up: contested + dominated must equal the differing set')
for _v in ('186', '111', '110', '99', '25', '74'):
    cited(_v, f'200-seed count {_v}')
need('25+74=99' in text, 'README no longer shows why 74 is out of 99 and not out of 186')
need('13%' in text, 'README no longer distinguishes the 186 denominator (13%)')

# The first-screen census (how often an ORDINARY start shows a trade-off on its very first
# direction screen). Every number the page quotes is read back from the shipped JSON.
FF = json.load(open(os.path.join(STORY, 'first-fork-census.json'), encoding='utf-8'))
check('census seeds', FF['seeds'], 200)   # this JSON records the COUNT here, not the list
check('census games with a direction screen', FF['gamesWithADirectionScreen'], 173)
check('census screen-separable', len(FF['separable']), 135)
check('census separable and both cashed out', FF['separableAndBothCashedOut'], 117)
check('census separable and contested', FF['separableAndContested'], 19)   # was 20; seed 118
      # was an exact three-way tie mis-labelled "each wins one" until the dominance test
      # was taught to exclude identical arms
check('census excluded exact ties', len(FF['excludedExactTies']), 1)
check('census excluded tie is seed 118', FF['excludedExactTies'][0]['seed'], 118)
# Two different outcomes, must stay separated: 17 forks are two arms over the SAME ten-turn
# window; 2 end early (one arm stops at its 2nd / 7th own turn). Comparing 'ten turns later'
# only makes sense for the first group.
check('census equal-window trade-offs', FF['contestedEqualWindow'], 17)
# Inside the rent-tie group, rent is the ONLY quantity that cannot separate: pin what does.
_ties = [r for r in FF['separable'] if r['screen'][0]['rent'] == r['screen'][1]['rent']]
check('rent-tie forks', len(_ties), 82)
check('rent-tie with hits differing', sum(
    1 for r in _ties if None not in [x['hits'] for x in r['screen']]
    and r['screen'][0]['hits'] != r['screen'][1]['hits']), 76)
check('rent-tie with count differing', sum(
    1 for r in _ties if r['screen'][0]['count'] != r['screen'][1]['count']), 25)
check('rent-tie with neither differing', sum(
    1 for r in _ties if r['screen'][0]['count'] == r['screen'][1]['count']
    and (None in [x['hits'] for x in r['screen']]
         or r['screen'][0]['hits'] == r['screen'][1]['hits'])), 0)

check('census early-ending forks', len(FF['endsEarly']), 2)
need(sorted(f['seed'] for f in FF['endsEarly']) == [75, 189],
     'the early-ending set changed; README names seed 75 and 189')
for _f in FF['endsEarly']:
    # ownTurns is a flat [a, b], not a list of arm objects
    need(isinstance(_f['ownTurns'], list) and len(_f['ownTurns']) == 2
         and all(isinstance(x, int) for x in _f['ownTurns']),
         f"seed {_f['seed']}: ownTurns is not recorded as two ints, so 'ends early' is invisible")

for _v in ('173', '135', '117', '20'):
    cited(_v, f'census count {_v}')
# Day distribution of those 20: 19 on day 2, 1 on day 4. The page must NOT present them as a rate
# per N games or per "five minutes" — the census counts GAME DAYS under one fixed policy and no
# wall-clock timing was measured. Pinned so the stronger claim cannot creep back in.
_cd = {}
for _p in FF['playable']:
    _cd[_p['day']] = _cd.get(_p['day'], 0) + 1
check('census day-2 trade-offs', _cd.get(2), 19)   # ALL of them: the day-4 row was the tie
check('census day-4 trade-offs', _cd.get(4), None)   # seed 118 was the exact tie, now excluded
need(sum(_cd.values()) == FF['separableAndContested'],
     'the per-day split no longer sums to the contested total')
for _v in ('全部落在第 2 天',):
    cited(_v, f'census day split {_v}')
need('没法据此刻画' in text,
     'README dropped the caveat that the census counts game days, not player minutes')
need('不是人打的' in text,
     'README no longer says the continuation was one fixed policy, not human play')
need('每十局一次' not in text,
     'README again turns the census into a rate per N games (unmeasured: it counts game days)')


# Readability across the FULL separable sample (not the 20 trade-offs): the first version used only
# the 20, happened to be almost all "hits differ by 1", and concluded hits was the load-bearing
# number. Wrong. Measured on 135 (11 excluded because both arms collect the same rent — there is no
# better branch, so counting them as "right" is a false green).
FR = json.load(open(os.path.join(STORY, 'fork-readability.json'), encoding='utf-8'))
check('readability forks', FR['forks'], 135)   # separable forks, unchanged by the tie fix
check('readability usable forks', FR['usableForks'], 124)
check('readability readable any', FR['readable'], 100)
check('readability via rent right', FR['perQuantity']['rent']['right'], 38)
check('readability via rent wrong', FR['perQuantity']['rent']['wrong'], 13)
check('readability via hits right', FR['perQuantity']['hits']['right'], 62)
check('readability via hits wrong', FR['perQuantity']['hits']['wrong'], 20)
check('readability via count right', FR['perQuantity']['count']['right'], 48)
check('readability via count wrong', FR['perQuantity']['count']['wrong'], 27)
# 百分比**从计数推出来**再核对，而不是直接找字符串：`cited('75.6%')` 会因为在别处也出现
# 而永远通过 —— 我把表格某一格改坏时它照样绿（R14 就是这么假绿的）。
# 每个量**整行**都要与证据一致：右/错/相等三个数与推出来的百分数必须在同一行里。
# 只判断「这个百分数在页面上出现过」不够——`75.6%` 在别处还有一处，把表格那一格改坏照样绿
# （R14 连续三次假绿都是这个原因）。
for _q, _label in (('rent', '落点要付的租'), ('hits', '预计可收 N 次'), ('count', '可买块数')):
    _c = FR['perQuantity'][_q]
    _r, _w, _t = _c['right'], _c['wrong'], _c['tie']
    _acc = f'{100 * _r / (_r + _w):.1f}%'
    _row = f'| {_r} | {_w} | {_t} | **{_acc}** |'
    need(_row in text, f'README 的 {_label} 那一行与证据不符：应为 {_row.strip()}')
need(f"{100 * FR['readable'] / FR['usableForks']:.1f}%" in text,
     'README does not show the any-quantity rate computed from the shipped counts')
# The retired claim: 18/20 came from a 20-fork sample that was almost all delta=1 noise.
# 允许**提及**那个被撤回的数字（撤回本身要能读到），但不许再把它当成结论：
# 只要出现 18/20，就必须同时出现「不成立」，否则就是又把旧结论写回去了。
if '18/20' in text:
    need('那个结论不成立' in text,
         'README cites 18/20 without retracting it (it came from the 20-fork sample, almost all '
         'of which were "hits differ by 1" noise)')
need('抽样假象' in text, 'README no longer says the earlier 18/20 was a sampling artifact')
need('没有一个是承重的' in text,
     'README no longer states that none of the three printed quantities is decisive')
need('这不是胜率' in text, 'README dropped the "not a win rate" caveat')

# Which OUTCOME the printed numbers predict. Asking only about rent made every quantity look
# useless; asking about the money left in hand changes the answer — but that signal exists on far
# fewer forks (82 of 135 have identical rent). Both facts are pinned together so neither can be
# quoted alone.
FO = json.load(open(os.path.join(STORY, 'fork-outcome-fit.json'), encoding='utf-8'))
check('outcome-fit forks', FO['forks'], 135)
check('outcome-fit liquid via rent right', FO['byOutcome']['liquid']['rent']['right'], 43)
check('outcome-fit liquid via rent wrong', FO['byOutcome']['liquid']['rent']['wrong'], 4)
check('outcome-fit liquid via rent tie', FO['byOutcome']['liquid']['rent']['tie'], 82)
check('outcome-fit rent via hits right', FO['byOutcome']['rent']['hits']['right'], 62)
check('outcome-fit assets via rent right', FO['byOutcome']['assets']['rent']['right'], 36)
for _v in ('91.5%', '76.6%', '75.6%'):
    cited(_v, f'outcome accuracy {_v}')
# 盯住**表格里的那一格**：覆盖率必须与 91.5% 同行出现，光在说明句里出现不算。
need('| **91.5%** | 47/135' in text,
     'README quotes the 91.5% without its coverage in the same table row (47 of 135 forks)')
need('82 个两臂的租完全相同' in text, 'README no longer explains why rent cannot separate 82 forks')

# WHY rent ties: structural, not a display gap. Rent = (opponent's lots adjacent to the landing) x
# unit price, so a tie means BOTH landings have zero opponent-neighbours. Pinned so the page cannot
# drift into "the screen forgot to show it".
TC = json.load(open(os.path.join(STORY, 'fork-tie-cause.json'), encoding='utf-8'))
check('tie-cause forks', TC['forks'], 135)
check('tie-cause ties', TC['rentTies'], 82)
check('tie-cause differs', TC['rentDiffers'], 53)
check('tie-cause all ties have zero adjacent opponent lots', TC['tiesOppAdjacentBothZero'], 82)
check('tie-cause opponent owns nothing', TC['tiesWhereOpponentOwnsNothing'], 57)
for _v in ('57 个',):
    cited(_v, f'tie-cause {_v}')
need('付租这一列在最前面几天天然是空的' in text,
     'README must say the rent column is structurally empty early, not that the screen omitted it')

# The playable list: the cheap side wins on liquid cash 34 of 39 times, but on scored assets only
# 26 of 39 (11 losses). Both are pinned so the page cannot quote the flattering one alone.
PL = json.load(open(os.path.join(STORY, 'fork-playable-list.json'), encoding='utf-8'))
check('playable forks', PL['usableForks'], 39)
check('playable list length', len(PL['list']), 39)   # the FULL list, not just the counterexamples
check('playable cheap liquid more', PL['cheapSideLiquid']['more'], 34)
check('playable cheap liquid less', PL['cheapSideLiquid']['less'], 3)
check('playable cheap liquid tie', PL['cheapSideLiquid']['same'], 2)
check('playable cheap assets more', PL['cheapSideAssets']['more'], 26)
check('playable cheap assets less', PL['cheapSideAssets']['less'], 11)
# 只钉 `**11** 个` 是不够的：这个串在页面上出现不止一次，把承载结论的那半句改掉照样绿
# （R21 就是这样空转过一次）。所以要钉住**整句断言**。
need('11 个是相反的' in text,
     'README must state that in 11 of the 39 forks the cheap side ends with FEWER assets')
# 表格的列名必须写出**读数时点**：主人离线实点发现南侧结算前 1,562、结束回合后 1,360。
need('第十回合掷完后' in text,
     'the playable table must label WHEN the cash is read (after the 10th own turn rolled)')
need('1,360' in text,
     "README must carry the owner's settle-before/after reading for seed 144 (1,562 -> 1,360)")

# 主人两次纠正同一处口径，都是「正文比实测多说了一句」：
#   · 开口那句原来写「手上的钱确实不同」，可 39 条里有 2 条两臂完全相同（JSON 已记 `same: 2`）；
#   · seed 144 结算那 202 我写成「维持费」，而真机流水是「付 租金」（维持费在掷骰时就扣了）。
# 两处都钉成**整句**，并禁止旧说法回来。
need('手上的钱（现金 + 存款）**多数不同**' in text,
     'README must say the 39 forks differ MOSTLY, not that all of them differ (2 are exact ties)')
# 只禁**加粗的那句断言**：README 正文里有一句「所以这句不能写成「都不同」」在讲这个错误，
# 拿裸串做判据会被它自己满足（今天已经踩过三次同类假绿）。
need('**都不同**' not in text,
     'README must not claim all 39 arms differ: 2 of them are exact ties')
need('**这 202 是按下结束回合时实际付的租金，不是维持费**' in text,
     'seed 144: the 202 charged when pressing end-turn is RENT actually paid, not upkeep')
need('维持费会从现金里扣掉' not in text,
     'README must not say the end-turn charge is upkeep (the engine charges this stop rent)')
# 「照这条走才能走到表里的金额」：步骤必须写出方向怎么选、买地怎么按、什么时候停手。
# 只写「照常掷骰」是不够的 —— 主人要求的正是可照走的步骤。
for _v in ('第一张方向屏就是这一条岔口',
           '点**第一颗买键**',
           '数满你自己的十次「掷骰」就停手',
           '**两者相加**才是表里的数',
           '| 便宜侧现金 + 存款（第十回合掷完后） |'):
    need(_v in text, f'README play steps must be followable: missing {_v!r}')
# 三个种子分叉前 0 张方向屏、分叉后读数日子（12/143 第 12 天、144 第 13 天）由
# game/story/playable-recipe.json 钉住；这里只钉「README 里写出来的日子」与那份证据一致。
need('node game/story/playable-recipe.mjs' in text,
     'README must point at the probe that reproduces the play steps (otherwise the steps rot silently)')
need('seed 12 / 143 是**第 12 天**，seed 144 是**第 13 天**' in text,
     'README must state the day each arm is read, matching playable-recipe.json')
_RC = json.load(open(os.path.join(STORY, 'playable-recipe.json'), encoding='utf-8'))['seeds']
check('recipe seeds', sorted(r['seed'] for r in _RC), [12, 143, 144])
for _r in _RC:
    check(f"recipe seed {_r['seed']} pre-fork dir screens", _r['preForkDirScreens'], 0)
    for _arm, _a in _r['arms'].items():
        # 表里的数 = 读数那一刻的现金 + 存款；两臂之和必须真的等于表里的两个金额。
        check(f"recipe seed {_r['seed']} {_arm} liquid", _a['liquid'], _a['cash'] + _a['deposit'])
    # 表里印的那两个数 = 两臂读数之和；写死在这里，改坏证据或改坏表都会红。
    _want = {12: (1695, 4140), 143: (3422, 5762), 144: (1198, 1562)}[_r['seed']]
    _got = tuple(sorted(a['liquid'] for a in _r['arms'].values()))
    check(f"recipe seed {_r['seed']} printed pair", _got, _want)

for _v in ('**34**', '**3**', '完全打平 2 个', '26 个', '**11** 个'):
    need(_v in text, f'README must cite the pinned playable figure {_v}')
# Window semantics: the measurement stops after the 10th own turn ROLLED, before that turn's
# buy/end-turn decision. Calling it "ten turns played" overstates what was measured.
need('刚掷完骰、还没做' in text,
     'README must state the window stops after the 10th own turn rolled, before that decision')
need('不是**「十回合全部结算完」' in text.replace('**', '**'),
     'README must say the window is NOT "ten turns fully settled"')
need('都走满十回合' not in text,
     'README must not say "played ten full turns": the window stops before the 10th turn decision')
for _s in (12, 143, 144):
    need(f'| {_s} |' in text, f'README no longer lists the counterexample seed {_s}')
need('两处落点的四邻里，对手的地各为 0 块' in text,
     'README must give the mechanism of the tie (zero opponent lots adjacent to either landing)')

# The 82 rent-tie forks are NOT screen-empty: 76 of them differ on expected collections and 25 on
# lot count. Saying "nothing on the screen separates them" would erase those. Both the scoping and
# the counts are pinned, and the strong claim is forbidden.
_ties2 = [r for r in FF['separable'] if r['screen'][0]['rent'] == r['screen'][1]['rent']]
check('rent-tie forks count', len(_ties2), 82)
_hd = sum(1 for r in _ties2 if None not in [x['hits'] for x in r['screen']]
          and r['screen'][0]['hits'] != r['screen'][1]['hits'])
_cd = sum(1 for r in _ties2 if r['screen'][0]['count'] != r['screen'][1]['count'])
check('rent-tie differing on hits', _hd, 76)
check('rent-tie differing on count', _cd, 25)
for _v in ('76 个', '25 个'):
    cited(_v, f'rent-tie composition {_v}')
need('分不开的**只是「付租」这一列**' in text,
     'README must scope the rent-tie claim to the rent column (76 of 82 still differ on hits)')
# 那句话只在**引述它错误**时允许出现，紧跟着必须是这句纠正；否则就是在断言。
need(text.count('屏上没有任何东西能把两者分开') <= 1 and
     ('屏上没有任何东西能把两者分开' not in text
      or '会把这 76 条现成的线索一起抹掉' in text),
     'README asserts the whole screen is uninformative for rent-tie forks')

# Early endings are neither better nor worse: the arm that ends first is the one whose OPPONENT
# went bankrupt, which the engine scores as a win. Pin the neutral wording and forbid "worse".
need('这既不是「更好」也不是「更差」' in text,
     'README must not call the early-ending branch worse: that arm wins by the engine rule')
need('另一条路更差' not in text, 'README calls the early-ending branch "worse"')


# Position vs rent: is "the cheap branch wins" just "the second candidate wins"?
# Measured: the two groups skew OPPOSITE ways (75.6% vs 6.4%), which rules out a pure slot bias;
# but the cheap branch is first only ONCE, so the two cannot be separated by observation here.
# Both halves are pinned — quoting the flip without that ceiling would overstate it.
FP = json.load(open(os.path.join(STORY, 'fork-position-probe.json'), encoding='utf-8'))
check('position rent-differs', FP['rentDiffers'], 53)
check('position rent-ties', FP['rentTies'], 82)
check('position low-rent wins', FP['lowRentWins'], 43)
check('position low-rent loses', FP['lowRentLoses'], 4)
check('position cheap-first count', FP['crossLowRentIndexWinnerIndex'].get('low=0 win=1'), 1)
need('91.5%' in text, 'README does not cite the 91.5% low-rent win rate')
need('6.4%' in text, 'README does not cite the 6.4% figure that rules out a slot bias')
# The grouping variable IS "does rent differ", so the two proportions differ by construction —
# that is a tautology, not causal evidence. Pin the three facts, and forbid the causal claim.
# The split IS by rent, but the differing winner proportions are an OBSERVATION, not a tautology
# (the split does not presuppose which group favours the first slot). And the two denominators must
# both be shown: 3/53 counts the 6 ties as losses; 3/47 is the honest rate among decided forks.
need('仍然是观察结果，不是同义反复' in text,
     'README must call the differing proportions an observation, not a tautology')
for _t in ('62/82（75.6%）', '3/53（5.7%）', '3/47（6.4%）', '第 1 位只有 1 次'):
    need(_t in text, f'README must state the pinned fact {_t}')
need('同义反复' not in text.replace('不是同义反复', ''),
     'README must not claim the proportions are tautological')
need('不能排除更复杂的、与位置相关的解释' in text,
     'README must admit a position-related explanation cannot be excluded by this observation')
need('分不出「租金」与「位置」谁在起作用' in text,
     'README must say these data cannot separate rent from slot order')
need('既没证实也没证伪' in text,
     'README must say whether the player can choose by rent is neither proven nor disproved')
need('驱动因素是租金差' not in text,
     'README must not claim rent is THE driver: cheap-first occurs once, so rent and slot are '
     'collinear in this batch')

need('不能当成' in text,
     'README must not present rent→cash as evidence that the player can pick a better route')








if fails:
    print(f'README CLAIMS: FAIL ({len(fails)})')
    for f in fails:
        print('  ·', f)
    sys.exit(1)
print(f'README CLAIMS: PASS ({len(WALK["steps"])} steps, {total} probe assertions; '
      f'{os.path.relpath(README, ROOT)} vs {os.path.relpath(STORY, ROOT)})')
