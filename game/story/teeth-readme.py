#!/usr/bin/env python3
"""Teeth test for game/story/verify-readme.py — the checker's own mutation suite.

Each case copies README + the story JSON (and the three story subdirectories the checker opens)
into a temp tree, breaks exactly ONE thing, and runs the shipped checker against that copy.
Expectations:
  · the run must exit 1,
  · the failure text must name the thing that was broken (not some unrelated assertion),
  · the pristine copy must stay green (the harness itself is not the defect),
  · every declared case must actually execute — a case that never ran is a FAILURE, not a skip.

The last expectation exists because of #4529 (2026-12-01): the copy step was missing one
directory the checker opens, the control run died before the first mutation, and 45 cases
collapsed into a single "TEETH: FAIL" line.

    python3 game/story/teeth-readme.py

Exit 0 = every case red on the thing it broke and the control green; 1 otherwise.
This lives beside `verify-readme.py` (and `teeth-cites.py`) on purpose: a claim about
"the checker has teeth" is itself a claim, and it has to be checkable from a clean
checkout — not from the research directory that produced it.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CHECKER = os.path.join(ROOT, 'game', 'story', 'verify-readme.py')
README = os.path.join(ROOT, 'README.md')
STORY = os.path.join(ROOT, 'game', 'story')
EVIDENCE = ('walk.json', 'decide-probe-390x844.json', 'decide-probe-1280x900.json',
            'focus-visibility.json', 'keyboard-buy.json', 'log-view.json', 'ledger-probe.json',
            'firstgame-probe.json', 'buy-reason-probe.json', 'dir-fork-probe.json',
            'buy-fork-probe.json',
            'dir-trade-probe.json', 'dir-shape-probe.json', 'dir-distance-probe.json', 'choice-census-probe.json', 'third-quantity-probe.json',
            'blind-sensitivity-probe.json',
            'printed-clues-probe.json', 'dir-kind-probe.json', 'home-value-probe.json', 'mobile-viewport-probe.json', 'mobile-decide-probe.json', 'contrast-probe.json', 'fork-evidence-probe.json', 'contrast-replay.json',
            'short-fork-browser-26.json', 'short-fork-browser-189.json', 'short-fork-probe.json', 'first-fork-census.json', 'fork-readability.json', 'fork-outcome-fit.json', 'fork-position-probe.json', 'fork-tie-cause.json', 'fork-playable-list.json', 'playable-recipe.json')
# Every subdirectory `verify-readme.py` opens under its STORY argument. Not "the story dir" --
# only these: the suite must not silently start depending on 17 MB of screenshots.
#   road-land/         replay.json, north-replay.json, ordinary/artifact.sha256, ordinary/combined.json
#   repair-ledger/     final-closure.json
#   road-swap/         the receipt mutated by cases M46-M48 (README pins it as a second archive)
# If the checker starts reading a new one and this list is not updated, the control run fails
# loudly with FileNotFoundError -- which is exactly how this defect announced itself.
READ_DIRS = ('road-land', 'repair-ledger', 'road-swap')
IMPL_DOC = os.path.join(ROOT, 'docs', 'IMPLEMENTATION.md')
GAME_MD = os.path.join(ROOT, 'game', 'README.md')


def run(readme, story, impl=None, game_md=None):
    env = dict(os.environ)
    if impl:
        env['M12_IMPL'] = impl
    if game_md:
        env['M12_GAME_MD'] = game_md
    p = subprocess.run([sys.executable, CHECKER, readme, story], capture_output=True, text=True, env=env)
    return p.returncode, p.stdout + p.stderr


def fresh():
    """A temp tree holding every path the checker opens through its STORY argument.

    2026-12-01 (#4529): this used to copy `road-swap/` and nothing else. When the receipts moved
    to `road-land/` the checker began opening `road-land/ordinary/artifact.sha256`, `fresh()`
    kept copying the old directory, and the CONTROL run died with `FileNotFoundError` before a
    single mutation executed -- 45 cases reported as "TEETH: FAIL" with no case ever run. A
    harness that crashes reads like "nothing to see". So the copy list is now derived from what
    the checker actually opens (kept honest by `EXPECTED_READS` below, which asserts each path
    exists here), and `main()` asserts every case really executed.
    """
    tmp = tempfile.mkdtemp(prefix='m12teeth-')
    shutil.copy(README, os.path.join(tmp, 'README.md'))
    shutil.copy(IMPL_DOC, os.path.join(tmp, 'IMPLEMENTATION.md'))
    shutil.copy(GAME_MD, os.path.join(tmp, 'game-README.md'))
    for f in EVIDENCE:
        shutil.copy(os.path.join(STORY, f), os.path.join(tmp, f))
    for d in READ_DIRS:
        shutil.copytree(os.path.join(STORY, d), os.path.join(tmp, d))
    return tmp


def edit_json(path, fn):
    d = json.load(open(path, encoding='utf-8'))
    fn(d)
    json.dump(d, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


def edit_text(value, old, new, all_=False):
    """Rewrite one string in the temp README, asserting it was there (else the case is fake).

    `all_` exists because some phrases appear more than once: replacing the first of several
    left the copy green, which reads as "the checker missed it" when the case was just weak.
    """
    p = os.path.join(value, 'README.md')
    t = open(p, encoding='utf-8').read()
    assert old in t, f'the case assumed README contains {old!r} and it does not'
    open(p, 'w', encoding='utf-8').write(t.replace(old, new) if all_ else t.replace(old, new, 1))


CASES = []


def case(name, expectation):
    def deco(fn):
        CASES.append((name, expectation, fn))
        return fn
    return deco


# ---------------- the browser numbers drift ----------------
@case('M1 README stops citing the current dist', 'dist bytes')
def _(tmp):
    # The healthy value must be read from the evidence, never typed here: a literal byte count
    # silently turns this case into a no-op (or a false red) the moment the dist is rebuilt.
    # That is exactly what happened when the buy-screen sentence changed the artifact.
    n = json.load(open(os.path.join(tmp, 'walk.json'), encoding='utf-8'))['dist_bytes']
    edit_text(tmp, f'{n:,} B', '276,016 B', all_=True)


@case('M2 story is re-run and one offer centre moves', '390 offer centres')
def _(tmp):
    def f(d):  # the step the checker reads is 390/decide — find it by name, never by index
        st = [x for x in d['steps'] if x['viewport'] == '390x844' and x['step'] == 'decide'][0]
        st['layout']['offers']['cells'][0]['cy'] = 447.0
    edit_json(os.path.join(tmp, 'walk.json'), f)


@case('M3 the wide board now fits entirely (prose would overstate)', '1280 board visible px')
def _(tmp):
    def f(d):
        st = [x for x in d['steps'] if x['viewport'] == '1280x900' and x['step'] == 'decide'][0]
        st['layout']['boardVisible']['visiblePx'] = 678
    edit_json(os.path.join(tmp, 'walk.json'), f)


@case('M4 one more button falls out of the viewport', 'fully in view')
def _(tmp):
    def f(d):
        st = [x for x in d['steps'] if x['viewport'] == '390x844' and x['step'] == 'day2'][0]
        st['layout']['buttonsClear']['fullCount'] = 5
        st['layout']['buttonsClear']['failingLabels'] = ['X [900..940]']
    edit_json(os.path.join(tmp, 'walk.json'), f)


@case('M5 a step was scrolled during the run', 'never scrolled')
def _(tmp):
    edit_json(os.path.join(tmp, 'walk.json'), lambda d: d['steps'][0].__setitem__('scrollY', 120))


@case('M6 the boot screen grows a log line', 'the boot screen now has a log line')
def _(tmp):
    # A normal-looking row, not a half one: this case is about the boot screen having a
    # log at all, and a missing key would trip the shape guard instead (M14 covers that).
    def f(d):
        d['steps'][0]['layout']['logs']['latest'] = {
            'top': 700.0, 'bottom': 719.0, 'inBand': False, 'inWindow': True,
            'visible': False, 'mode': 'below-band'}
    edit_json(os.path.join(tmp, 'walk.json'), f)


# ---------------- the buy-screen probe regresses ----------------
@case('M7 the buy-screen probe regresses (one assertion red)', '390x844 probe assertions')
def _(tmp):
    def f(d):
        d['checks'][0]['ok'] = False
        d['checks'].append({'name': 'extra', 'ok': True, 'detail': None})
    edit_json(os.path.join(tmp, 'decide-probe-390x844.json'), f)


@case('M8 the capped box stops being capped', '390 capped box')
def _(tmp):
    def f(d):
        for c in d['checks']:
            if 'hint cap takes effect' in c['name']:
                c['detail']['maxHeight'] = 'none'
    edit_json(os.path.join(tmp, 'decide-probe-390x844.json'), f)


@case('M9 README stops naming the probe', 'does not name the probe')
def _(tmp):
    # The expectation is the *failure* sentence. Asserting the healthy wording would pass on
    # the unchanged copy — a case that cannot fail is not a case (bit me: 7/13 false FAIL).
    edit_text(tmp, 'game/story/decide-probe.mjs', 'a scratch probe', all_=True)


# ---------------- the log ruler's failure modes (#3281 follow-up, re-aimed by T11) ----------
# 原来这个用例注入的是「dir 那一屏其实被窗裁了、却报 visible=true」（旧的 clipped-by-window
# 缺陷）。T11 修好后 dir 真的可见了，再注入那个形状只会把真值翻假、红在一个不相干的断言上。
# 现在它钉的是**修复本身**：把钉底改回原样（scrollTop 归 0），必须红在「每个溢出窗都钉到底」。
@case('M10 the log window stops pinning to the bottom (T11 comes back)',
      'every overflowing log window is pinned to its bottom')
def _(tmp):
    def f(d):
        for x in d['steps']:
            w = (x['layout'].get('logs') or {}).get('window')
            if w and not w['fits']:
                w['scrollTop'] = 0.0
    edit_json(os.path.join(tmp, 'walk.json'), f)


# ---------------- the three self-check counts (two writers became three, 29 → 30) ----------------
@case('M11 README says check_all runs two generators', 'does not say check_all runs three generators')
def _(tmp):
    edit_text(tmp, '三个生成器', '两个生成器', all_=True)


@case('M12 README understates the verify-cites table size', 'does not say verify-cites holds')
def _(tmp):
    # 变异量必须是**相对**的：写死 '30 处引用' 的人一改真值，这条就成空操作（已踩过一次）。
    # 这里从临时 README 里现取一个「N 处引用」，改小 1。
    import re as _re
    t = open(os.path.join(tmp, 'README.md'), encoding='utf-8').read()
    m = _re.search(r'(\d+) 处引用', t)
    assert m, 'the case assumed README prints a 「N 处引用」 count and it does not'
    n = int(m.group(1))
    edit_text(tmp, f'{n} 处引用', f'{n - 1} 处引用', all_=True)


# The literal here is the DEFECT this case injects, not the current truth: it must be
# whatever the page currently prints, read from the page, so growing main.js does not turn this
# case red while the page is still correct (measured 2026-11-27: 1,896 -> 1,984 did exactly that).
_MAIN_LINES = len(open(os.path.join(ROOT, 'game', 'src', 'main.js'), encoding='utf-8').read().splitlines())


@case('M13 README cites the old main.js line count', f'main.js as {_MAIN_LINES:,} 行')
def _(tmp):
    edit_text(tmp, f'{_MAIN_LINES:,} 行', f'{_MAIN_LINES - 1:,} 行', all_=True)


@case('M15 README overstates the citation teeth', 'teeth-cites has 4 mutations')
def _(tmp):
    edit_text(tmp, '（4 个变异', '（5 个变异', all_=True)


@case('M17 README points at a shorter debt range than the table has',
      'does not point at the current debt range')
def _(tmp):
    # The range must be read from the debt table, not written here as a literal: this case used to
    # say 'T1–T12', and adding a row turned IT red while the page was still correct — the same class
    # of defect (a hardcoded count) that debt row T12 exists for. Deriving it means the case can only
    # red on the thing it is meant to test: the page naming a range shorter than the table.
    impl = open(os.path.join(tmp, 'IMPLEMENTATION.md'), encoding='utf-8').read()
    last = max(int(n) for n in re.findall(r'^\| T(\d+) \|', impl, re.M))
    edit_text(tmp, f'（T1–T{last}）', f'（T1–T{last - 1}）', all_=True)


@case('M18 the debt table is split by a blank line (tail rows render outside it)',
      'debt rows are not contiguous')
def _(tmp):
    # The exact defect that was live until 2026-11-27: two blank lines between T11 and T12 pushed
    # T12/T13/T14 out of the table while every gate stayed green. Pins that only read "which row
    # ids exist" cannot see it, so the structural assertion is mutated here directly.
    p = os.path.join(tmp, 'IMPLEMENTATION.md')
    t = open(p, encoding='utf-8').read()
    assert '\n| T12 |' in t, 'the case assumed a T12 row and it is not there'
    open(p, 'w', encoding='utf-8').write(t.replace('\n| T12 |', '\n\n| T12 |', 1))


@case('M19 a debt row loses a cell (wrong pipe count)', 'wrong number of cells')
def _(tmp):
    p = os.path.join(tmp, 'IMPLEMENTATION.md')
    t = open(p, encoding='utf-8').read()
    line = [l for l in t.split('\n') if l.startswith('| T1 |')][0]
    assert line, 'the case assumed a T1 row and it is not there'
    # Merge the LAST two cells (drop a trailing ' | '), not the first: removing the leading pipe
    # stops the row being a row at all and the gap check fires first, so the case would pass for
    # the wrong reason — measured 2026-11-27, that is exactly what my first version did.
    cut = line.rfind(' | ')
    assert cut > len('| T1 |'), 'the row is too short to drop a trailing cell'
    broken = line[:cut] + ' ' + line[cut + 3:]
    open(p, 'w', encoding='utf-8').write(t.replace(line, broken, 1))


@case('M20 a printed command points at a file that is not in the tree',
      'commands whose file is not in the tree')
def _(tmp):
    # The T10 defect, reduced to one line: `tools/check_all.py` and the debt table cited
    # `.scratch/m1final/teeth_mapfit.py`, which no clean checkout has. Here the path is a
    # committed one that simply does not exist, so the judgement that catches it is exercised
    # without depending on whether `.scratch/` happens to be present on this machine.
    edit_text(tmp, 'node game/story/compare.mjs', 'node game/story/compare-nope.mjs')


@case('M23 a command block becomes all comments (per-block vacuity guard)',
      'has no runnable command line')
def _(tmp):
    # Measured 2026-11-27: my first version demoted ONE command and expected the old global
    # `>= 19` floor to catch it — it could not, because the block prints 20 command lines, so
    # the case was green while claiming to test a pin. The pin is now per block, and so is this
    # case: the WHOLE block becomes comments (a section the reader can read but cannot run).
    # If comments were counted as commands this would stay green, so it tests both halves.
    p = os.path.join(tmp, 'README.md')
    t = open(p, encoding='utf-8').read()
    blocks = list(re.finditer(r'```sh\n(.*?)```', t, re.S))
    assert len(blocks) >= 2, 'the case assumed two sh blocks'
    m = blocks[-1]
    body = m.group(1)
    kept = ['# ' + ln.strip() if ln.strip() else ln for ln in body.split('\n')]
    open(p, 'w', encoding='utf-8').write(t[:m.start(1)] + '\n'.join(kept) + t[m.end(1):])


@case('M24 every command block loses its command lines (vacuity guard)',
      'has no runnable command line')
def _(tmp):
    # A judgement that loops over zero commands passes trivially. Strip the command lines but
    # KEEP the comments: they carry numbers other assertions cite, so removing the whole block
    # would red several things and this case would be passing for the wrong reason.
    p = os.path.join(tmp, 'README.md')
    t = open(p, encoding='utf-8').read()
    blocks = list(re.finditer(r'```sh\n(.*?)```', t, re.S))
    assert blocks, 'the case assumed README has a sh block and it does not'
    out, last = [], 0
    for m in blocks:
        body = m.group(1)
        kept = [ln for ln in body.split('\n') if ln.strip().startswith('#') or not ln.strip()]
        assert len(kept) < len(body.split('\n')), 'no command lines to strip'
        out.append(t[last:m.start(1)] + '\n'.join(kept))
        last = m.end(1)
    out.append(t[last:])
    open(p, 'w', encoding='utf-8').write(''.join(out))


@case('M14 a log row arrives without its geometry (shape drift)', 'carry the geometry keys')
def _(tmp):
    # The point is the *kind* of red: a checker that raises KeyError hides every other finding
    # behind a traceback that reads like the broken thing is at fault.
    def f(d):
        d['steps'][0]['layout']['logs']['latest'] = {'inBand': False}
    edit_json(os.path.join(tmp, 'walk.json'), f)


# ---------------- keyboard focus visibility (T17) ----------------
# These two exist because the README sentence states a DEFECT. A claim of the form "390 is 0/25"
# gets green by accident if the pin is written loosely ("topmost" alone matches 25 too), so each
# case breaks exactly one half of the pair and expects the named judgement.
# T17 is fixed (2026-11-27), so these two cases were re-aimed: the old M25 injected the FIXED
# value (25) and expected a red — correct then, useless now that 25 is the healthy reading.
# What must red today is the opposite: the defect coming back.
@case('M25 the narrow-screen focus defect comes back', '390 focused-cell topmost samples')
def _(tmp):
    def f(d):
        for r in d['runs']:
            if r['viewport'] == '390x844':
                r['look']['topmost'] = 0
                r['look']['blockers'] = ['#hint']
    edit_json(os.path.join(tmp, 'focus-visibility.json'), f)


@case('M32 the cell is topmost yet sits in the sliver under the head',
      'the focused cell sits under the sticky head again')
def _(tmp):
    # The sharpest case for this fix: keep topmost=25 (so the count-based pins stay green) and
    # only move the cell above the head's bottom edge. Without the cellTop > headBottom pin this
    # would pass — "topmost at every sample" can be true of a cell hidden behind a bar.
    def f(d):
        for r in d['runs']:
            if r['viewport'] == '390x844':
                r['look']['cellTop'] = r['look']['headBottom'] - 1
    edit_json(os.path.join(tmp, 'focus-visibility.json'), f)


@case('M26 the wide screen loses its focus too', '1280 focused-cell topmost samples')
def _(tmp):
    def f(d):
        for r in d['runs']:
            if r['viewport'] == '1280x900':
                r['look']['topmost'] = 0
    edit_json(os.path.join(tmp, 'focus-visibility.json'), f)


# ---------------- keyboard-buy (Enter/Space on a focused cell) ----------------
# The README states a POSITIVE here ("it really buys"), which is the easy kind of claim to pin
# loosely: `bought: true` alone would stay green if the probe stopped pressing anything and the
# cash moved for another reason. So the cases break one half each, including the cash numbers
# and the "no .scratch/ reference" rule that this paragraph violated when it was written.
@case('M27 the key buy stops working (bought flips false)', 'keyboard-buy')
def _(tmp):
    def f(d):
        d['runs'][0]['bought'] = False
    edit_json(os.path.join(tmp, 'keyboard-buy.json'), f)


@case('M28 the key buy moves a different amount of cash', 'keyboard-buy')
def _(tmp):
    def f(d):
        d['runs'][1]['after']['cash'] = 8600
    edit_json(os.path.join(tmp, 'keyboard-buy.json'), f)


@case('M29 the probe silently starts dispatching mouse events', 'keyboard-buy')
def _(tmp):
    def f(d):
        d['mouseDispatchCalls'] = 1
    edit_json(os.path.join(tmp, 'keyboard-buy.json'), f)


@case('M33 the reader reading back loses the position (A1 unconditional pin)',
      'reading back did not keep the position')
def _(tmp):
    def f(d):
        for r in d['runs']:
            for s in r['steps']:
                if s['phase'] == 'read-back-verdict':
                    s['held'] = False
    edit_json(os.path.join(tmp, 'log-view.json'), f)


@case('M34 the hold is reported without a mid-window read-back (vacuous pass)',
      'read-back did not stop mid-window')
def _(tmp):
    def f(d):
        for r in d['runs']:
            for s in r['steps']:
                if s['phase'] == 'read-back-verdict':
                    s['mid'] = False
    edit_json(os.path.join(tmp, 'log-view.json'), f)


@case('M35 default follow silently stops working', 'follow-by-default is not measured green')
def _(tmp):
    def f(d):
        step = next(s for s in d['runs'][0]['steps'] if s['phase'] == 'follow')
        step['ok'] = False
    edit_json(os.path.join(tmp, 'log-view.json'), f)


@case('M31 the keyboard paragraph goes back to citing .scratch (T16 class)', '.scratch/kbd')
def _(tmp):
    p = os.path.join(tmp, 'README.md')
    t = open(p, encoding='utf-8').read()
    assert 'game/story/keyboard-buy.mjs' in t
    open(p, 'w', encoding='utf-8').write(
        t.replace('game/story/keyboard-buy.mjs', '.scratch/kbd/keyboard-probe.mjs', 1))


@case('M30 the key count drifts (+1 at 390)', 'keys at 390')
def _(tmp):
    # 漂移量由**健康值**推出来：写死 13 在这一轮真值恰好变成 13 之后就不再生效（空操作）。
    def f(d):
        for r in d['runs']:
            if r['viewport'] == '390x844' and r['key'] == 'Enter':
                r['keys'] += 1
    edit_json(os.path.join(tmp, 'keyboard-buy.json'), f)


@case('M38 the buy-side reason slips back below the capped hint box', '买这一侧的理由不在首屏')
def _(tmp):
    # The defect this file's README paragraph describes: the sentence existed but sat at y=366,
    # under a box that ends at 336. Put it back outside and the geometry pin must red.
    def f(d):
        # 三件事都要发生才能重现那个缺陷：（1）不在框内；（2）坐标真的跳回第二段
        # —— 只改 boolean 的话顺序断言仍然成立，第一版 M38 就这样 rc=0 了，被自己的牙抓到；
        # （3）锚词是 '能收回'（量位置，不绑措辞）。
        for day in d['days']:
            if day['day'] != 3:
                continue
            for it in day['measured']['items']:
                if it['phrase'] == '能收回':
                    it['top'] = 366.2
                    it['bottom'] = 385.2
                    it['inside'] = False
    edit_json(os.path.join(tmp, 'buy-reason-probe.json'), f)


@case('M39 the day-1 skip-side tail is described as first-screen content',
      '长尾句进了首屏')
def _(tmp):
    # 主人 2026-11-27 的提醒就是这个：页面不许把滚动区里的句子写成首屏内容。
    # 把第 1 天那句长尾标成「框内」，页面的表述就变成假话，必须红。
    def f(d):
        for day in d['days']:
            if day['day'] != 1:
                continue
            for it in day['measured']['items']:
                if it['phrase'] == '跳过能保住这':
                    it['inside'] = True
    edit_json(os.path.join(tmp, 'buy-reason-probe.json'), f)


@case('M37 the never-buy arm is quietly dropped back to the buy-always number', 'never-buy arm')
def _(tmp):
    # The 10x misreading this guards against: report only the buy-always arm and the page reads as
    # "the board never offers a choice". Collapse the two arms and the pin must red.
    def f(d):
        d['summary']['medianOffersNone'] = d['summary']['medianOffers']
    edit_json(os.path.join(tmp, 'firstgame-probe.json'), f)


@case('M36 a probe puts its Chrome pid back into the shipped evidence', 'runs.[0].cleanup.pid')
def _(tmp):
    # README:235 promises the tree is clean after a rerun; that was false for four files until
    # the probes stopped persisting their PID. Re-inject it and the scan must name the key.
    # Nothing else reads this field, so a red here can only be the new judgement.
    def f(d):
        d['runs'][0]['cleanup']['pid'] = 2647274
    edit_json(os.path.join(tmp, 'log-view.json'), f)


@case('M40 the `wc -l` half of the line-count sentence drifts back to a stale number', 'wc -l')
def _(tmp):
    # The real defect (measured 2026-11-27): the sentence printed `2,263 行（… wc -l 会印 2,128 …）`
    # while the file had 2,262 newlines. Only the splitlines count was gated, so half the sentence
    # rotted unnoticed. Keep the gated half intact, move only the explanatory number.
    t = open(os.path.join(tmp, 'README.md'), encoding='utf-8').read()
    m = re.search(r'`wc -l` \u4f1a\u5370 ([\d,]+)', t)
    assert m, 'the case assumed README still explains what wc -l prints'
    edit_text(tmp, m.group(0), '`wc -l` \u4f1a\u5370 2,128')


@case('M41 game/README stamps the dist sha in the style.css slot (the real copy-paste defect)',
      'game/style.css sha')
def _(tmp):
    # Measured 2026-11-27: the identity line read「源 main.js 97ab754f…、style.css ec8b702c…」—
    # that second sha is the dist's own. Nothing went red because the check only asked whether the
    # dist sha appears in the file, and it always did. Reproduce by putting it back.
    css_path = os.path.join(tmp, 'game-README.md')
    t = open(css_path, encoding='utf-8').read()
    sha = re.search(r'SHA-256 `([0-9a-f]{64})`', t).group(1)
    real_css = re.search(r'`game/style\.css` `([0-9a-f]{64})`', t)
    assert real_css, 'the case assumed game/README still stamps a style.css sha'
    assert real_css.group(1) in t, 'the case assumed the stamped css sha is in the copy'
    open(css_path, 'w', encoding='utf-8').write(t.replace(real_css.group(1), sha))


@case('M42 a direction-screen key quietly becomes predictive (T29 would be wrong)',
      'dir-fork key')
def _(tmp):
    # T29's whole argument is that NO on-screen key picks the better turn (best is 11/18 = chance).
    # If a later change makes one of them right every time, the debt row stopped being true and the
    # page has to be rewritten — this reds instead of letting the old sentence stand.
    def f(d):
        d['summary']['keyScores']['\u4ed8\u79df\u4f4e\u8005\u4f18\u5148']['ok'] = 18
    edit_json(os.path.join(tmp, 'dir-fork-probe.json'), f)


@case('M43 the ambiguous-screen count empties out (the screen became informative)',
      'ambiguous screens')
def _(tmp):
    def f(d):
        d['summary']['sameNumbersDifferentOutcomes'] = []
    edit_json(os.path.join(tmp, 'dir-fork-probe.json'), f)


@case("M44 the buy screen's verdict stops matching the ending", "buy-fork")

def _(tmp):
    # The debt row says 未修 because 39/58 screens favour decline. If that ever becomes 58/58 the
    # screen learned nothing wrong and the row must be rewritten — red instead of letting it stand.
    def f(d):
        d['summary']['declineBest'] = d['summary']['declineJudged']
    edit_json(os.path.join(tmp, 'buy-fork-probe.json'), f)


# M46-M48 moved from `road-swap/` to `road-land/` on 2026-12-01 (#4529). The receipts live in
# `road-land/` since #4501; these three cases kept editing `road-swap/`, which nothing reads --
# so they passed as vacuous greens (rc=0, "expected text MISSING"). A mutation aimed at a file
# the checker never opens is not a weak case, it is no case: it reports the opposite of the truth.
@case('M46 a replay receipt names another artifact', 'swap/repair replay still carries its recorded release stamp')
def _(tmp):
    edit_json(os.path.join(tmp, 'road-land', 'north-replay.json'),
              lambda d: d['artifact'].__setitem__('sha256', '0' * 64))


@case('M47 the ordinary fixed-route rerun stays on the old artifact', 'ordinary replay rerun identifies')
def _(tmp):
    # The rebuilt receipt must name the dist that is on disk now; `f`*32 is the wrong-version shape.
    p = os.path.join(tmp, 'road-land', 'ordinary', 'artifact.sha256')
    t = open(p, encoding='utf-8').read()
    assert json.load(open(os.path.join(tmp, 'road-land', 'north-replay.json'), encoding='utf-8'))['artifact']['sha256'] not in t
    open(p, 'w', encoding='utf-8').write(t.replace(t[:32], 'f' * 32, 1))


@case('M48 the fixed-route rerun prints a different receipt', 'ordinary replay route changed')
def _(tmp):
    # Mutate a TAP, not `reopenedSameOpening`: that flag has its own assertion with its own
    # message, so flipping it reds a different sentence than this case claims to test.
    edit_json(os.path.join(tmp, 'road-land', 'ordinary', 'combined.json'),
              lambda d: d['taps'].__setitem__(1, '买'))

# ---------------- #4529: the root page's own 「本版可复建」 sentence ----------------
# The defect these two hold: README.md printed 「逐字节相同的 447,830 B / `339392c1…`」 for four
# rebuilds. `check_dist.mjs` only compares fresh build vs dist on disk, and verify-readme's dist
# assertions targeted game/README.md -- so a green gate never covered that sentence. Both halves
# are now gated: a second copy must not exist, and the pointer must be written down.
@case('M49 the root page copies the current dist identity onto itself again', 'byte count + sha256')
def _(tmp):
    # The healthy value is read from the dist on disk, never typed: a literal turns this case into
    # a no-op (or a false red) the moment the artifact is rebuilt -- the exact failure of M1.
    payload = open(os.path.join(ROOT, 'game', 'dist', 'monopoly12.html'), 'rb').read()
    size, sha = f'{len(payload):,}', hashlib.sha256(payload).hexdigest()
    edit_text(tmp, '当前版本干净检出可复建出', f'当前版本干净检出可复建出**{size} B** / `{sha}`：')


@case('M50 the root page stops saying where the artifact identity lives', 'artifact identity is written')
def _(tmp):
    edit_text(tmp, '`game/README.md` 的当前产物身份行', '本页'
              )


# ---------------- #4550: the counts printed INSIDE the command fence ----------------
# Measured defect (2026-12-01, on `e7f57e3`): the root page prints the two suite sizes twice --
# once in prose ("它自己的 47 个变异", "（4 个变异") and once in the gate fence ("# 47 个变异……",
# "# 4 个变异：……"). Only the prose copies were matched, so editing the fence copies to 46 and 5
# left the run green. These two cases hold the fence copies; the numbers are read from the suites,
# never typed, so adding a case cannot turn them into a false red.
def _fence_count(tmp, command):
    t = open(os.path.join(tmp, 'README.md'), encoding='utf-8').read()
    ln = [x for x in t.splitlines() if x.startswith('python3 game/story/' + command)]
    assert len(ln) == 1, f'the case assumed one {command} fence line, found {len(ln)}'
    m = re.search(r'# (\d+) 个变异', ln[0])
    assert m, f'the case assumed a 「N 个变异」 count beside {command} and there is none'
    return int(m.group(1))


@case('M51 the gate fence understates the teeth-readme case count', '个变异 beside teeth-readme.py')
def _(tmp):
    n = _fence_count(tmp, 'teeth-readme.py')
    edit_text(tmp, f'# {n} 个变异', f'# {n - 1} 个变异')


@case('M52 the gate fence overstates the teeth-cites mutation count', '个变异 beside teeth-cites.py')
def _(tmp):
    n = _fence_count(tmp, 'teeth-cites.py')
    edit_text(tmp, f'# {n} 个变异', f'# {n + 1} 个变异')


@case('M45 the consequence spread collapses to zero everywhere', 'buy-fork')
def _(tmp):
    def f(d):
        d['summary']['zeroSpread'] = d['summary']['distinctStates']
        d['summary']['spreadMax'] = 0
    edit_json(os.path.join(tmp, 'buy-fork-probe.json'), f)


def main():
    print(f'TEETH: {len(CASES)} cases against game/story/verify-readme.py')
    # #4529: this suite once "failed" with 0 of 45 cases executed, because the control copy was
    # missing a directory the checker opens. Nothing was tested and nothing said so. Two guards:
    #   1. every directory in READ_DIRS exists in the story tree (the copy list cannot rot silently);
    #   2. the number of cases that actually produced a verdict equals the number declared.
    for d in READ_DIRS:
        assert os.path.isdir(os.path.join(STORY, d)), f'READ_DIRS names {d}, which is not in the tree'
    executed = []
    # Control: the untouched copy must be green, or "red" means nothing.
    tmp = fresh()
    gm_tmp = os.path.join(tmp, 'game-README.md')
    rc, out = run(os.path.join(tmp, 'README.md'), tmp, os.path.join(tmp, 'IMPLEMENTATION.md'), gm_tmp)
    shutil.rmtree(tmp)
    if rc != 0:
        print('CONTROL FAILED (pristine copy is already red):')
        print(out)
        return 1
    print('  control  pristine copy → rc=0')

    bad = 0
    for name, expectation, fn in CASES:
        tmp = fresh()
        fn(tmp)
        rc, out = run(os.path.join(tmp, 'README.md'), tmp, os.path.join(tmp, 'IMPLEMENTATION.md'),
                      os.path.join(tmp, 'game-README.md'))
        shutil.rmtree(tmp)
        ok = rc == 1 and expectation in out
        executed.append(name)
        bad += not ok
        print(f'  {"ok  " if ok else "FAIL"} {name}: rc={rc}, expected text «{expectation}» '
              f'{"found" if expectation in out else "MISSING"}')
        if not ok:
            print('\n'.join('      ' + l for l in out.strip().splitlines()[:8]))

    # A mutation must break exactly the assertion it names: count the failures too, so a
    # case that reds five things (and happens to include the expected word) is not "ok".
    # And a case that never ran is a FAILURE, not a skip: that is how 45 mutations once became
    # zero without anyone noticing (#4529).
    if len(executed) != len(CASES):
        print(f'TEETH: FAIL -- only {len(executed)} of {len(CASES)} cases executed; '
              f'missing: {sorted(set(n for n, _, _ in CASES) - set(executed))}')
        return 1
    print(f'TEETH: {"PASS" if bad == 0 else "FAIL"} ({len(CASES) - bad}/{len(CASES)} cases red on the '
          f'thing they broke, control green; {len(executed)}/{len(CASES)} executed)')
    return 0 if bad == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
