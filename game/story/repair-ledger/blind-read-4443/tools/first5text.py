#!/usr/bin/env python3
"""Old dist vs new dist: what text differs on days 1-5 of the ordinary game?

The standing claim in the ledger is "the first five days are unchanged except for one
sentence". This measures it instead of asserting it: walk the same seed on both builds,
collect every distinct in-game screen with day <= 5, and diff their `body.innerText`.

Three things this file got wrong once, all caught by running it (2026-12-01):
  * it had no branch for the direction screen, so the walk died on day 3 -- and an earlier
    version died on day 1 -- while the report line still said "first five days". Every
    screen it compared was from day 1. That is the failure this file now refuses to report
    as a pass: `judge()` demands at least two screens from a day after the first, and the
    per-screen `day` is written into the receipt.
  * it wrote its Chrome log into `out/` without creating it, so a fresh checkout crashed
    before measuring anything.
  * it had no negative control. `--selftest` is one: it feeds the judge recorded payloads
    from a walk that stalled, and from a picker with the direction branch removed, and
    requires both to come back red -- no browser needed.

Usage:
    export CHROME_BIN=/path/to/chrome-headless-shell
    python3 first5text.py              # needs page.html and page-old.html next to this file
    python3 first5text.py --selftest   # no browser; proves the judgement can fail
"""
import difflib
import json
import os
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from cdp import Page  # noqa: E402

CHROME = os.environ.get('CHROME_BIN') or os.path.expanduser(
    os.environ.get('M12_CHROME_SUFFIX', '~/.cache/chrome-for-testing/chrome-headless-shell-linux64/chrome-headless-shell'))
OUT = os.path.join(HERE, 'out')
LAST_DAY = 5
# A five-day claim with only day-1 screens behind it is the exact defect this file was fixed
# for, so the judge needs a floor on evidence, not just on the maximum day reached.
MIN_LATER_DAY_SCREENS = 2

VIS = r"""(() => {
  const vis = e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none'
      && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
  return [...document.querySelectorAll('button,a[href]')].filter(vis).map(e => {
    const r = e.getBoundingClientRect();
    return {text: (e.innerText || '').trim().replace(/\s+/g, ' '),
            cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2)};
  });
})()"""

DAY = "(document.getElementById('status').textContent.match(/第\\s*(\\d+)\\s*天/)||[])[1]"

# Recorded verbatim from the two direction screens of seed 1 (2026-12-01). Used by --selftest
# so the "direction branch removed" arm runs against real payloads instead of invented ones.
RECORDED_DIRECTION_KEYS = [
    '↑ →(0,2) 租0 · 候选2',        # day 3 style
    '留 (0,2) · 付租 282 · 可买 (0,1)',   # day 4 style, first button of that screen
    '往南 走 2 步到 (0,4) · 付租 282',    # day 4 style, second button of that screen
]


def wait_page(port, timeout=30):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version', timeout=2).read()
            return True
        except Exception:
            time.sleep(0.3)
    return False


def is_direction_key(text):
    """The direction screen has no ordinary decision key: the only choices are the routes,
    written in two different styles depending on the day. Without this the walk stalls and the
    "five-day" claim silently falls back to day 1."""
    return ('→(' in text and '候选' in text) or text.startswith('往') or text.startswith('留 (')


def pick(btns, with_direction=True):
    """One ordinary-game decision, in the order a cautious player would read them.

    `with_direction=False` exists only so --selftest can turn the branch off; nothing in the
    real walk uses it.
    """
    for pref in ('不买', '结束并掷骰', '掷骰', '结束回合', '继续', '确定'):
        for b in btns:
            if b['text'].startswith(pref):
                return b
    if not with_direction:
        return None
    for b in btns:
        if is_direction_key(b['text']):
            return b
    return None


def walk(page_path, label, port):
    os.makedirs(OUT, exist_ok=True)
    prof = os.path.join(HERE, f'p5t_{label}')
    os.makedirs(prof, exist_ok=True)
    log = open(os.path.join(OUT, f'chrome5t_{label}.log'), 'wb')
    ch = subprocess.Popen([
        CHROME, '--headless', '--no-sandbox', '--single-process', '--disable-dev-shm-usage',
        '--disable-gpu', f'--remote-debugging-port={port}', f'--user-data-dir={prof}',
        'about:blank'], stdout=log, stderr=log)
    try:
        assert wait_page(port), 'no debug port'
        p = Page(port)
        p.metrics(1280, 900, 1, False)
        p.navigate('file://' + page_path + '?seed=1')
        time.sleep(0.8)
        p.eval('localStorage.clear()')
        time.sleep(0.2)

        screens, seen = [], set()

        def grab():
            day = p.eval(DAY)
            if not day or int(day) > LAST_DAY:
                return
            txt = p.eval('document.body.innerText')
            if txt not in seen:
                seen.add(txt)
                screens.append({'index': len(screens), 'day': int(day), 'text': txt})

        # the mode card counts as a screen; the ledger's table is about what a player sees
        grab()
        for b in p.eval(VIS):
            if '普通局' in b['text']:
                p.click_at(b['cx'], b['cy'])
                break
        time.sleep(0.8)
        grab()
        stalled, route = None, []
        for i in range(200):
            day = p.eval(DAY)
            if day and int(day) > LAST_DAY:
                break
            chosen = pick(p.eval(VIS))
            if not chosen:
                stalled = f'iteration {i}, day {day}'
                break
            route.append({'day': int(day), 'key': chosen['text'][:40]})
            p.click_at(chosen['cx'], chosen['cy'])
            time.sleep(0.45)
            grab()
        print(f'  [{label}] route: ' + ' -> '.join(f'd{r["day"]}:{r["key"]}' for r in route))
        return screens, stalled, route
    finally:
        ch.terminate()
        try:
            ch.wait(timeout=10)
        except subprocess.TimeoutExpired:
            ch.kill()
        log.close()


def judge(old, new, stalls):
    """Pure: what is wrong with this pair of walks? Empty list = the reading counts.

    `stalls` is a dict {'old': str|None, 'new': str|None}.
    """
    fails = []
    for label, screens in (('old', old), ('new', new)):
        if stalls.get(label):
            fails.append(f'{label} walk stalled at {stalls[label]}')
        covered = {s['day'] for s in screens}
        if max(covered, default=0) < LAST_DAY:
            fails.append(f'{label} walk only reached days {sorted(covered)}; '
                         f'a day-1..{LAST_DAY} claim needs day {LAST_DAY}')
        later = [s for s in screens if s['day'] > 1]
        if len(later) < MIN_LATER_DAY_SCREENS:
            fails.append(f'{label} has only {len(later)} screen(s) after day 1 '
                         f'(floor {MIN_LATER_DAY_SCREENS}); '
                         f'the old bug printed a five-day claim from day-1 screens alone')
    if len(old) != len(new):
        fails.append(f'screen counts differ: old {len(old)} vs new {len(new)} -- not the same route')
    return fails


def report(old, new, stalls):
    same, differing = 0, []
    for a, b in zip(old, new):
        if a['text'] == b['text']:
            same += 1
            continue
        diff = list(difflib.unified_diff(a['text'].split('\n'), b['text'].split('\n'),
                                         'old', 'new', lineterm='', n=1))
        differing.append({'index': a['index'], 'day': a['day'],
                          'added': [ln[1:] for ln in diff
                                    if ln.startswith('+') and not ln.startswith('+++')
                                    and ln.strip() != '+']})
        print(f'--- screen {a["index"]} day {a["day"]} DIFFERS')
        for line in diff:
            print('    ' + line[:160])
    print(f'identical screens: {same} / {min(len(old), len(new))}')
    print('added lines per differing screen:',
          [(d['day'], d['added']) for d in differing])
    return same, differing


def selftest():
    """Browser-free negative controls: each arm must make judge() red."""
    day1_only = [{'index': i, 'day': 1, 'text': f's{i}'} for i in range(3)]
    real_ok = [{'index': 0, 'day': 1, 'text': 'mode card'},
               {'index': 1, 'day': 1, 'text': 'a'},
               {'index': 2, 'day': 2, 'text': 'b'},
               {'index': 3, 'day': 3, 'text': 'c'},
               {'index': 4, 'day': 4, 'text': 'd'},
               {'index': 5, 'day': 5, 'text': 'e'}]
    arms = []

    # Control: the healthy shape must be green, or the negative controls prove nothing.
    arms.append(('healthy walk (day 1..5, 5 later screens)',
                 judge(real_ok, real_ok, {'old': None, 'new': None}), []))

    # M1: the original defect -- every screen is from day 1, walk reported as "five days".
    arms.append(('M1 walk stalled on day 1, day-1 screens only',
                 judge(day1_only, day1_only, {'old': 'iteration 4, day 1', 'new': None}), None))

    # M2: direction branch removed -- pick() returns None on the recorded day-3/day-4 keys,
    # so the walk cannot proceed past day 3. Uses the real payloads, not invented ones.
    recorded = [{'text': t} for t in RECORDED_DIRECTION_KEYS]
    no_branch = pick(recorded, with_direction=False)
    with_branch = pick(recorded, with_direction=True)
    stalled_at_day3 = [{'index': i, 'day': 1, 'text': f's{i}'} for i in range(3)] + \
                      [{'index': 3, 'day': 2, 'text': 'x'}, {'index': 4, 'day': 3, 'text': 'y'}]
    arms.append(('M2 direction branch removed (recorded keys -> pick() is None)',
                 ([] if no_branch is not None else ['picker returns nothing on a direction screen'])
                 + judge(stalled_at_day3, stalled_at_day3, {'old': 'iteration 7, day 3', 'new': None}),
                 None))

    # M3: a walk that reached day 5 but with a single screen after day 1 -- the "one lucky
    # later screen" case the floor exists for.
    thin = [{'index': 0, 'day': 1, 'text': 'a'}, {'index': 1, 'day': 1, 'text': 'b'},
            {'index': 2, 'day': 5, 'text': 'c'}]
    arms.append(('M3 reached day 5 with only 1 screen after day 1',
                 judge(thin, thin, {'old': None, 'new': None}), None))

    ok = True
    print(f'direction pick with branch: {with_branch["text"] if with_branch else None}')
    print(f'direction pick without branch: {no_branch}')
    for name, fails, expect in arms:
        if expect == []:
            good = not fails
        else:
            good = bool(fails)
        print(f'{"PASS" if good else "FAIL"}  {name}')
        for f in fails:
            print(f'      red: {f}')
        if not good:
            ok = False
    if with_branch is None:
        print('FAIL  the real picker must find a recorded direction key')
        ok = False
    print('SELFTEST PASS: 健康臂绿、三条变异臂各自真红' if ok else 'SELFTEST FAIL')
    return 0 if ok else 1


def main():
    old, old_stall, old_route = walk(os.path.join(HERE, 'page-old.html'), 'old', 9441)
    new, new_stall, new_route = walk(os.path.join(HERE, 'page.html'), 'new', 9442)
    print(f'old screens: {len(old)} days={sorted({s["day"] for s in old})}')
    print(f'new screens: {len(new)} days={sorted({s["day"] for s in new})}')
    same, differing = report(old, new, {'old': old_stall, 'new': new_stall})
    fails = judge(old, new, {'old': old_stall, 'new': new_stall})

    json.dump({'old': old, 'new': new,
               'stalled': [old_stall, new_stall],
               'route': {'old': old_route, 'new': new_route},
               'screens': [{'index': s['index'], 'day': s['day']} for s in new],
               'identical': same, 'differing': differing, 'fails': fails},
              open(os.path.join(OUT, 'first5text.json'), 'w'), ensure_ascii=False, indent=1)

    for f in fails:
        print('FAIL: ' + f)
    print('PASS: 两个构建走到同一条路线、同一批屏，且证据覆盖第 1 天之后'
          if not fails else 'FAIL: 这条读数不算数')
    return 1 if fails else 0


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    sys.exit(selftest() if '--selftest' in sys.argv else main())
