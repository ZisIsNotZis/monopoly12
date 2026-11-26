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
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
README = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'README.md')
STORY = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'game', 'story')

text = open(README, encoding='utf-8').read()
WALK = json.load(open(os.path.join(STORY, 'walk.json'), encoding='utf-8'))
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


# ---------------- the run as a whole ----------------
need(len(WALK['steps']) == 14, f'walk.json has {len(WALK["steps"])} steps, not 14')
cited(14, 'step count')
need(WALK['text_identical_across_viewports'] is True, 'the two viewports are not text-identical')
need(WALK['diffs'] == [], f'text diffs non-empty: {WALK["diffs"]}')
for v in ('390x844', '1280x900'):
    check(f'{v} action count', WALK['actions'][v], 121)
    need(WALK['offline']['external_requests'][v] == [], f'{v} made external requests')
    need(WALK['dist_unchanged_by_run'][v] is True, f'{v} changed the dist')
check('dist bytes', WALK['dist_bytes'], 281445)
cited(281445, 'dist bytes')  # the top-of-README identity line: bytes and sha must both be in prose
check('dist sha256', WALK['dist_sha256'],
      '3fe8d9868a6b7466752c60b090c6b7a01cc11cd217bd85498fb9843d9c47b81c')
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
check('1280 offer centres', centres2, {(5, 2): 552.2, (6, 3): 651.3, (5, 4): 750.3})
for y in (552.2, 651.3, 750.3):
    cited(y, '1280 offer centre')
check('1280 board visible px', s2['layout']['boardVisible']['visiblePx'], 587.8)
cited(587.8, '1280 board visible px')
check('1280 board px', s2['layout']['board']['height'], 678)
check('1280 board visible ratio', s2['layout']['boardVisible']['ratio'], 0.867)
cells2 = s2['layout']['boardCells']
check('1280 board cells in band', cells2['centreInBand'], 42)
check('1280 board rows in band', cells2['rowsInBand'], 6)
need(s2['layout']['bar']['position'] == 'static', f'1280 action bar is {s2["layout"]["bar"]["position"]}')
cited('bar.position = static', 'action bar placement')

# ---------------- readability ----------------
sm390 = [x['scrollMax'] for x in WALK['steps'] if x['viewport'] == '390x844']
sm1280 = [x['scrollMax'] for x in WALK['steps'] if x['viewport'] == '1280x900']
check('390 scrollMax', sm390, [421, 610, 610, 728, 828, 795, 611])
check('1280 scrollMax', sm1280, [0, 122, 122, 173, 66, 271, 0])
for v in (421, 610, 728, 828, 795, 611, 122, 173, 271):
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
check('1280 screens whose latest log is in band', in1280, ['roll', 'decide', 'dir'])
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
       '【回本】@189.3', '（「预计可收租 N 次」@451.1(needs scroll)'])
for y in (48.3, 108.7, 169.1, 189.3, 451.1):
    cited(y, 'hint sentence offset')
check('390 footnote geometry', pick('footnote is honestly below'),
      {'footnoteTop': 451.1, 'boxHeight': 240, 'needScrollPx': 320})
for v in (240, 320):
    cited(v, 'hint cap geometry')
check('390 capped box', pick('hint cap takes effect only below 860px'),
      {'hasCapClass': True, 'maxHeight': '240px', 'overflowY': 'auto', 'clientHeight': 240})
cap1280 = [c for c in PROBE['1280x900']['checks']
           if 'hint cap takes effect only below 860px' in c['name']][0]['detail']
check('1280 capped box', cap1280,
      {'hasCapClass': True, 'maxHeight': 'none', 'overflowY': 'visible', 'clientHeight': 238})
cited('max-height: none', 'wide-screen cap is inert')

# ---------------- prose that points somewhere ----------------
need('game/story/decide-probe.mjs' in text, 'README does not name the probe that backs its strongest claim')
need('T1–T9' in text, 'README does not point at the current debt range T1–T9')

if fails:
    print(f'README CLAIMS: FAIL ({len(fails)})')
    for f in fails:
        print('  ·', f)
    sys.exit(1)
print(f'README CLAIMS: PASS ({len(WALK["steps"])} steps, {total} probe assertions; '
      f'{os.path.relpath(README, ROOT)} vs {os.path.relpath(STORY, ROOT)})')
