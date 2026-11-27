"""Feed the release-base checker a few deliberate defects; each must red on its own reason.

Run from the repo root: `python3 game/story/teeth-short-fork.py`.
Uses M12_ENGINE for the rule pin (the same seam verify-readme uses everywhere else).
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

WT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
STORY = os.path.join(WT, 'game', 'story')
CHECKER = os.path.join(STORY, 'verify-readme.py')

# what the checker copies from the story dir
NEEDED = ['walk.json', 'decide-probe-390x844.json', 'decide-probe-1280x900.json',
          'focus-visibility.json', 'keyboard-buy.json', 'log-view.json', 'ledger-probe.json',
          'firstgame-probe.json', 'buy-reason-probe.json', 'dir-fork-probe.json',
          'buy-fork-probe.json', 'dir-trade-probe.json', 'dir-shape-probe.json',
          'dir-distance-probe.json', 'choice-census-probe.json', 'third-quantity-probe.json',
          'printed-clues-probe.json', 'dir-kind-probe.json', 'home-value-probe.json',
          'blind-sensitivity-probe.json', 'mobile-viewport-probe.json', 'mobile-decide-probe.json',
          'contrast-probe.json', 'contrast-replay.json', 'fork-evidence-probe.json',
          'intent-probe.json', 'short-fork-browser-26.json']


def fresh():
    tmp = tempfile.mkdtemp(prefix='relteeth-')
    shutil.copy(os.path.join(WT, 'README.md'), os.path.join(tmp, 'README.md'))
    shutil.copy(os.path.join(WT, 'docs', 'IMPLEMENTATION.md'), os.path.join(tmp, 'IMPLEMENTATION.md'))
    shutil.copy(os.path.join(WT, 'game', 'README.md'), os.path.join(tmp, 'game-README.md'))
    for f in NEEDED:
        src = os.path.join(STORY, f)
        if os.path.exists(src):
            shutil.copy(src, os.path.join(tmp, f))
    return tmp


def run(tmp, engine=None):
    env = dict(os.environ)
    if engine:
        env['M12_ENGINE'] = engine
    p = subprocess.run([sys.executable, CHECKER, os.path.join(tmp, 'README.md'), tmp],
                       capture_output=True, text=True, env=env)
    return p.returncode, p.stdout + p.stderr


def edit_readme(tmp, old, new):
    p = os.path.join(tmp, 'README.md')
    t = open(p, encoding='utf-8').read()
    assert old in t, f'the case assumed README has {old!r}'
    open(p, 'w', encoding='utf-8').write(t.replace(old, new, 1))


def edit_json(tmp, name, fn):
    p = os.path.join(tmp, name)
    d = json.load(open(p, encoding='utf-8'))
    fn(d)
    json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


CASES = []


def case(name, expect):
    def deco(fn):
        CASES.append((name, expect, fn))
        return fn
    return deco


@case('R1 rent number drifts off the evidence', 'short-fork number')
def _(tmp):
    edit_readme(tmp, '往南 **4,905**', '往南 **4,006**')


@case('R2 the liquidity half is dropped (reads as a clean win)', 'short-fork number 5,887')
def _(tmp):
    edit_readme(tmp, '北 **5,887**', '北 **5,000**')


@case('R3 the walkthrough says buy both day-1 lots', 'buy both day-1 lots')
def _(tmp):
    edit_readme(tmp, '点 **`买 (1,4)`**', '两块都买（`买 (1,4)`、`买 (1,2)`）')


@case('R4 the section stops saying the click ends the turn', '买 click itself ends the turn')
def _(tmp):
    edit_readme(tmp, '**不需要按「结束回合」**', '**然后再按结束回合**')


@case('R5 evidence keeps pre-fork rent (window is wrong)', 'BEFORE the fork')
def _(tmp):
    def f(d):
        d['arms'][0]['rentBefore'] = 282
    edit_json(tmp, 'short-fork-browser-26.json', f)


@case('R6 buy() starts accepting deposit', '两本账规则')
def _(tmp):
    src = open(os.path.join(WT, 'game', 'src', 'engine.js'), encoding='utf-8').read()
    old = 'if (p.cash < cost) return false;'
    assert old in src
    dst = os.path.join(tmp, 'engine.js')
    open(dst, 'w', encoding='utf-8').write(
        src.replace(old, 'if (p.cash + p.deposit < cost) return false;', 1))
    return dst


def main():
    tmp = fresh()
    rc, out = run(tmp)
    shutil.rmtree(tmp)
    if rc != 0:
        print('CONTROL FAILED (pristine copy is already red):')
        print(out)
        return 1
    print('  control  pristine copy → rc=0')

    bad = 0
    for name, expect, fn in CASES:
        tmp = fresh()
        engine = fn(tmp) or None
        rc, out = run(tmp, engine)
        shutil.rmtree(tmp)
        ok = rc == 1 and expect in out
        bad += not ok
        print(f'  {"ok  " if ok else "FAIL"} {name}: rc={rc}, expected «{expect}» '
              f'{"found" if expect in out else "MISSING"}')
        if not ok:
            print('\n'.join('      ' + l for l in out.strip().splitlines()[:8]))

    if bad:
        print(f'TEETH: FAIL ({len(CASES) - bad}/{len(CASES)})')
        return 1
    print(f'TEETH: PASS ({len(CASES)}/{len(CASES)} cases red on the thing they broke, control green)')
    return 0


sys.exit(main())
