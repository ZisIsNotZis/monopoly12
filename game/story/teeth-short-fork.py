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
          'intent-probe.json', 'short-fork-browser-26.json', 'short-fork-browser-189.json', 'short-fork-probe.json', 'first-fork-census.json', 'fork-readability.json', 'fork-outcome-fit.json', 'fork-position-probe.json', 'fork-tie-cause.json', 'fork-playable-list.json', 'playable-recipe.json']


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


@case('R7 the false "ends day 4-5" claim comes back', 'ends on day 4-5')
def _(tmp):
    # Measured: both arms reach a real ending (opponent bankrupt) at days 5 and 11, windows 2 and 8.
    # The old sentence was a probe bug (a click policy that looked for a button the screen never
    # rendered), so the page must not say the game ends that early.
    edit_readme(tmp, '南第 5 天就结束（对手破产）、北走到第 11 天',
                '那局第 4–5 天就结束')


@case('R8 the 189 rent numbers drift off the evidence', '189 rent')
def _(tmp):
    edit_readme(tmp, '北收 2,168', '北收 2,000')


@case('R9 the 200-seed count drifts', '200 contested')
def _(tmp):
    # The statistic the page quotes must come from the shipped JSON; moving one count reds it.
    edit_json(tmp, 'short-fork-probe.json', lambda d: d.__setitem__('forksContested', 26))


@case('R12 the census becomes a "per N games" rate again', 'rate per N games')
def _(tmp):
    # The 20 are GAME DAYS under one fixed policy; nobody timed a player. Putting a rate back
    # in is exactly the overstatement the owner caught.
    edit_readme(tmp, '没法据此刻画', '所以大约每十局一次')


@case('R13 the day split drifts (19 day-2, 1 day-4)', 'census day split')
def _(tmp):
    edit_readme(tmp, '全部落在第 2 天', '分散在好几天')


@case('R11 the census count drifts off the shipped JSON', 'census count')
def _(tmp):
    # The page quotes how often an ORDINARY start shows a trade-off; those four numbers must come
    # from first-fork-census.json, not from memory.
    edit_readme(tmp, '**117 局**', '**110 局**')


@case('R14 the readability table is exaggerated', '那一行与证据不符')
def _(tmp):
    # 18/20 decide from 「预计可收 N 次」; the other 2 are ties. Claiming all 20 would be
    # the same class of overstatement the owner caught in the frequency wording.
    edit_readme(tmp, '| 38 | 13 | 73 | **74.5%** |', '| 38 | 13 | 73 | **95%** |')


@case('R15 the 91.5% is quoted without its coverage', 'without its coverage')
def _(tmp):
    # 91.5% holds on only 47 of 135 forks (82 have identical rent). Quoting it alone is the
    # overstatement; the page must keep the denominator beside it.
    edit_readme(tmp, '| **91.5%** | 47/135', '| **91.5%** | 全部')


@case('R16 the proportions are called a tautology again', 'not a tautology')
def _(tmp):
    # The 6.4% flip rules out a PURE slot bias, but cheap-first occurs only once, so rent and
    # slot remain inseparable. Dropping that caveat turns a caveat into a claim.
    edit_readme(tmp, '仍然是观察结果，不是同义反复', '就是同义反复，不是观察结果')


@case('R17 the early-ending forks are folded into the ten-turn comparison', 'equal-window trade-offs')
def _(tmp):
    # seed 75 (10 vs 2 own turns) and 189 (10 vs 7) end early; comparing "ten turns later" only
    # holds for the other 17. Merging them makes two different outcomes look like one.
    def f(d):
        d['contestedEqualWindow'] = d['separableAndContested']   # claim all 19 are equal-window
    edit_json(tmp, 'first-fork-census.json', f)


@case('R18 the screen is called empty again', 'uninformative for rent-tie forks')
def _(tmp):
    # 76 of the 82 rent-tie forks still differ on expected collections. Saying the whole
    # screen is uninformative erases those and is what the owner caught.
    edit_readme(tmp, '分不开的**只是「付租」这一列**', '屏上没有任何东西能把两者分开')


@case('R19 the early-ending branch is called worse', 'worse')
def _(tmp):
    # The arm that ends first is the one whose opponent went bankrupt — a win by the rules.
    edit_readme(tmp, '这既不是「更好」也不是「更差」', '那一条路更差')


@case('R20 the rent tie is blamed on the screen instead of the board', 'structurally empty early')
def _(tmp):
    # All 82 ties have zero opponent lots adjacent to BOTH landings. Blaming the screen
    # would send the next fix to copy instead of to the opening position.
    edit_readme(tmp, '付租这一列在最前面几天天然是空的', '付租这一列是屏幕漏印的')


@case('R21 the assets counterevidence is dropped from the playable list', 'FEWER assets')
def _(tmp):
    # cheap-side wins liquid 34/39 but assets only 26/39 (11 losses). Quoting only the
    # flattering number would turn a 87% tendency into a rule.
    edit_readme(tmp, '11 个是相反的', '11 个也是同向的')


@case('R22 the playable list is called "all different" again', 'differ MOSTLY')
def _(tmp):
    # 39 forks, but 2 of them are exact ties — the JSON records same: 2 and the table says so.
    # The owner caught the old sentence; reverting it must red.
    edit_readme(tmp, '手上的钱（现金 + 存款）**多数不同**', '手上的钱（现金 + 存款）**都不同**')


@case('R23 seed 144s end-turn charge is called upkeep', 'RENT actually paid')
def _(tmp):
    # The engine charges this stop's rent when the turn ends (engine.js collectRentNow),
    # and the real-browser log line says "付 现金 80 + 存款 122 = 202 租金". Upkeep is charged
    # at roll time and was already paid — calling the 202 upkeep is a different, wrong story.
    edit_readme(tmp, '**这 202 是按下结束回合时实际付的租金，不是维持费**', '**这 202 是这一轮的维持费**')


@case('R24 the play steps stop being followable', '第一张方向屏就是这一条岔口')
def _(tmp):
    # The owner asked for steps one can actually follow: which candidate to click, which buy key,
    # when to stop reading. Dropping the fork-is-the-first-screen fact makes the steps unstartable.
    edit_readme(tmp, '这三个种子里**第一张方向屏就是这一条岔口**', '这三个种子里会先遇到几次方向屏')


def main():
    tmp = fresh()
    rc, out = run(tmp)
    shutil.rmtree(tmp)
    if rc != 0:
        print('CONTROL FAILED (pristine copy is already red):')
        print(out)
        return 1
    print('  control  pristine copy → rc=0')

    # 第二个对照：**窗口守卫用尽时必须失败**。真的跑到游戏结束就看不出一条分支（游戏先结束），
    # 所以这里把守卫压到 6 步，逼它走「步数用完、游戏还没终局」那条路。退出码必须非 0，
    # 否则「走不到 H 个回合」又会被当成「这一局提前结束」写进读数（主人点名的那件事）。
    env = dict(os.environ)
    env['M12_GUARD'] = '6'
    env['M12_OUT'] = os.path.join(tempfile.mkdtemp(prefix='relguard-'), 'shots')
    gp = subprocess.run([os.environ.get('M12_NODE', 'node'),
                         os.path.join(WT, 'game', 'story', 'short-fork-browser.mjs')],
                        capture_output=True, text=True, env=env, cwd=WT)
    if gp.returncode == 0:
        print('CONTROL FAILED (guard exhausted but the probe still exited 0):')
        print((gp.stdout or '')[-800:])
        return 1
    if 'guard' not in (gp.stderr or '') and '守卫' not in (gp.stderr or ''):
        print('CONTROL FAILED (guard exhausted, but the failure message does not name the guard):')
        print((gp.stderr or '')[-800:])
        return 1
    print('  control  guard exhausted → rc=%d (names the guard)'
          % gp.returncode)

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
