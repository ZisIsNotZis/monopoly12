#!/usr/bin/env python3
"""360x640: is the asset equation readable without scrolling, and does it match the ledger?

Criterion (fixed before the layout changed, 2026-12-01):
  For day 1 and day 3, at 360x640 with `scrollY == 0`:
    1. `#asset-math` has a non-zero box and is not `hidden`   (it is present and rendered)
    2. its whole box satisfies `getBoundingClientRect().bottom <= 640`   (the whole line is in
       the first screen -- "in the first screen" means the full line, not just its top)
    3. its bottom does not run under the fixed action bar (`bottom <= bar.top`) on narrow
       screens, because text hidden behind the bar is not readable either
    4. the asset number printed in it equals an independent recomputation done from the
       sidebar cells only -- cash + deposit + (lots x 4,000) - (mortgage debt), where the
       counts and the debt come from the same text the player reads. The page's own
       function is never called, so "screen says X, engine says X" is a real check.

Negative controls (`--mutate`). A control PASSES only when it produces at least one
failure the healthy arm did NOT already produce -- see `main()`; failing on a screen that was
already red proves nothing, which is how the original `unpin` arm slipped through:
  hide  -- the line is hidden (`display:none`). Wrong answer: "still readable". VERIFIED red.
  unpin -- (VOID, kept as a tombstone) it used to claim it moved the line "back to the bottom
           of the sidebar". It never moved anything: `#asset-math` is already the last child
           of `#side .card` (`index.html:82`, no `order:` rule in `style.css`), so
           `card.appendChild(el)` re-appends it in place. Measured 2026-12-01: parent chain,
           sibling index and box are identical before and after, and at a viewport where the
           criterion is green (1280x900) the arm stays green. Run it and it now reports
           NO TEETH instead of a false pass.
  drop  -- inserts 320px above the sidebar: the line keeps its text and stays rendered, only
           its distance from the top changes. This is the arm that can fail: measured
           1280x900 green -> red (bottom 196 becomes 1001 on day 1 and 1146 on day 3); at
           360x640 the already-red screen gets new failures too (699 -> 1037, 953 -> 1291).
           The mutation is applied for the reading and then undone, so both arms walk the
           same game -- left in place it changes the route as well (day 3 then reads 12,000
           instead of 12,600) and the two arms would no longer be measuring the same thing.
These mutate the mechanism at run time, so they cannot pass by the text alone.

Before-state recorded 2026-12-01 (measured, this machine, same seed/route):
  day 1 box y=634..699, day 3 box y=887..953, both at scrollY 0 -> criterion 2 was RED
  (bottom 699 and 953 > 640). That is what this file exists to keep fixed.

  ERRATUM 2026-12-01: this paragraph said "recorded 2026-12-01" in a commit made on
  2026-11-30 23:02 +0800 (`633cc42`), whose message says "It has not been run against a
  browser yet" -- both cannot be true. The numbers are right (re-run 2026-12-01 on the
  467,788 B dist: 634..699 and 887..953, and the 360x640 screenshots come out byte-identical
  to the 4f3095e build), but they were not produced by this file before it was committed.
  `RESULT.md` quotes a different pair (658/822) that no measurement reproduces; see the
  erratum there. The two agree on the conclusion (both below 640), so criterion 2 stays RED.

  COVERAGE: at 360x640 this criterion is red by definition of the open item, so no
  `--mutate` arm can demonstrate teeth here -- a red screen cannot get redder. Run at a
  viewport where the criterion is green to see the fold check itself go green -> red:
      python3 narrow-asset-360.py --viewport 1280x900 --mutate drop

Usage:
    export CHROME_BIN=/path/to/chrome-headless-shell
    python3 narrow-asset-360.py                                  # needs page.html beside this file
    python3 narrow-asset-360.py --viewport 1280x900              # same criterion, taller screen
    python3 narrow-asset-360.py --mutate hide
    python3 narrow-asset-360.py --viewport 1280x900 --mutate drop

Readings and the screenshots go to `$NARROW_OUT` (default: `.tmp/narrow-asset-360/` inside the
repo). That default is ignored by `.gitignore` (`/.tmp/`), because the previous default
(`out/` beside this file) plus the `p_na_*/` browser profiles were NOT ignored -- `git status`
showed them as untracked, which is how they once landed in a review diff.
"""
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
PAGE = os.path.join(HERE, 'page.html')
# Scratch output goes under the repo's ignored `.tmp/` by default: shipping a probe that
# writes into the tracked tree is how untracked junk ends up in a clean-checkout diff.
OUT = os.environ.get('NARROW_OUT') or os.path.join(HERE, '..', '..', '..', '..', '..', '.tmp', 'narrow-asset-360')
VIEWPORT = (360, 640)
# The fold is the viewport, not a constant: `--viewport 1280x900` has to move this too,
# otherwise "below the fold" would still mean "below 640" on a 900px screen.
DAY_BOTTOM_LIMIT = VIEWPORT[1]

VIS = r"""(() => {
  const vis = e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none'
      && r.bottom > 0 && r.top < innerHeight; };
  return [...document.querySelectorAll('button,a[href]')].filter(vis).map(e => {
    const r = e.getBoundingClientRect();
    return {text: (e.innerText || '').trim().replace(/\s+/g, ' '),
            cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2)};
  });
})()"""

DAY = "(document.getElementById('status').textContent.match(/第\\s*(\\d+)\\s*天/)||[])[1]"

# Reads only what the player can read: the sidebar cells and the sentence itself.
STATE = r"""(() => {
  const el = document.getElementById('asset-math');
  const num = (id) => { const e = document.getElementById(id); if (!e) return null;
    return Number((e.textContent || '0').replace(/[^0-9-]/g, '')) || 0; };
  const bar = document.getElementById('actions');
  const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect();
    return {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width),
            h: Math.round(r.height), bottom: Math.round(r.bottom)}; };
  const cs = el ? getComputedStyle(el) : null;
  const text = el ? el.textContent : '';
  const landM = /地价\s*([\d,]+)（(\d+)\s*块\s*×\s*([\d,]+)）/.exec(text);
  const debtM = /抵押的债\s*([\d,]+)/.exec(text);
  const shownM = /资产 =\s*[^=]*=\s*([\d,]+)。/.exec(text);
  const n = (s) => (s ? Number(String(s).replace(/,/g, '')) : 0);
  const csBar = bar ? getComputedStyle(bar) : null;
  return {
    viewport: [innerWidth, innerHeight],
    scrollY: Math.round(window.scrollY || 0),
    day: (document.getElementById('status').textContent.match(/第\s*(\d+)\s*天/) || [])[1] || null,
    el_exists: !!el, hidden: el ? !!el.hidden : null,
    display: cs ? cs.display : null,
    box: R(el),
    bar_top: (csBar && csBar.position === 'fixed') ? Math.round(bar.getBoundingClientRect().top) : null,
    text,
    recompute: {
      cash: num('you-cash'), deposit: num('you-deposit'),
      land: landM ? n(landM[1]) : 0, lots: landM ? Number(landM[2]) : 0,
      debt: debtM ? n(debtM[1]) : 0,
      shown: shownM ? n(shownM[1]) : null,
    },
  };
})()"""

MUTATIONS = {
    'hide': "document.getElementById('asset-math').style.display = 'none'",
    # Put it back where it was before the narrow-screen change: last child of the first
    # sidebar card. The text is untouched -- only the mechanism is undone.
    # VOID: kept so the history is readable, not because it does anything. `#asset-math`
    # is already the last child of `#side .card`, so this re-appends it in place. The teeth
    # check in main() is what turns it into a reported NO TEETH instead of a false pass.
    'unpin': """(() => {
      const el = document.getElementById('asset-math');
      const card = document.querySelector('#side .card');
      if (el && card) card.appendChild(el);
    })()""",
    # The arm that can actually fail: nothing about the line changes, only how far down it
    # sits. Inserted above the sidebar so both layouts (side-by-side, and stacked-on-narrow)
    # move together.
    'drop': """(() => {
      const side = document.getElementById('side');
      if (!side || !side.parentElement) return false;
      const d = document.createElement('div');
      d.id = 'probe-drop-spacer';
      d.style.height = '320px';
      side.parentElement.insertBefore(d, side);
      return true;
    })()""",
}

REVERT = {
    'hide': "document.getElementById('asset-math').style.removeProperty('display')",
    # `unpin` is a no-op by construction, so there is nothing to undo.
    'unpin': 'true',
    'drop': "document.getElementById('probe-drop-spacer')?.remove()",
}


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
    return ('→(' in text and '候选' in text) or text.startswith('往') or text.startswith('留 (')


def pick(btns):
    for pref in ('不买', '结束并掷骰', '掷骰', '结束回合', '继续', '确定'):
        for b in btns:
            if b['text'].startswith(pref):
                return b
    for b in btns:
        if is_direction_key(b['text']):
            return b
    return None


def check(st, label):
    """Pure: the four criteria for one screen. Returns list of failure strings."""
    fails = []
    tag = f'{label} day {st.get("day")}'
    if not st['el_exists']:
        fails.append(f'{tag}: #asset-math is not in the page at all')
        return fails
    if st['hidden'] or st['display'] == 'none':
        fails.append(f'{tag}: #asset-math is hidden (hidden={st["hidden"]}, display={st["display"]})')
        return fails
    box = st['box'] or {}
    if not box.get('w') or not box.get('h'):
        fails.append(f'{tag}: #asset-math has no box {box}')
        return fails
    if st['scrollY'] != 0:
        fails.append(f'{tag}: page is scrolled (scrollY={st["scrollY"]}); criterion is about the unscrolled screen')
    if box['bottom'] > DAY_BOTTOM_LIMIT:
        fails.append(f'{tag}: asset line bottom {box["bottom"]} > {DAY_BOTTOM_LIMIT} -- below the fold')
    if st.get('bar_top') is not None and box['bottom'] > st['bar_top']:
        fails.append(f'{tag}: asset line bottom {box["bottom"]} runs under the action bar (top {st["bar_top"]})')
    rc = st['recompute']
    if rc['shown'] is None:
        fails.append(f'{tag}: the sentence has no parseable "资产 = ... = N" clause: {st["text"][:80]!r}')
    else:
        expected = rc['cash'] + rc['deposit'] + rc['land'] - rc['debt']
        if rc['shown'] != expected:
            fails.append(f'{tag}: sentence says {rc["shown"]}, recomputed from cells {expected} '
                         f'(cash {rc["cash"]} + deposit {rc["deposit"]} + land {rc["land"]} - debt {rc["debt"]})')
    return fails


def run(mutate, shots=False):
    os.makedirs(OUT, exist_ok=True)
    tag = f'{mutate}-{VIEWPORT[0]}x{VIEWPORT[1]}'
    # Profiles go under the ignored output dir as well: a profile left beside this file is
    # untracked junk in a clean checkout.
    prof = os.path.join(OUT, f'p_na_{tag}')
    os.makedirs(prof, exist_ok=True)
    log = open(os.path.join(OUT, f'narrow-asset-{mutate}.log'), 'wb')
    ch = subprocess.Popen([
        CHROME, '--headless', '--no-sandbox', '--single-process', '--disable-dev-shm-usage',
        '--disable-gpu', '--remote-debugging-port=9491', f'--user-data-dir={prof}', 'about:blank'],
        stdout=log, stderr=log)
    try:
        assert wait_page(9491), 'no debug port'
        p = Page(9491)
        p.metrics(VIEWPORT[0], VIEWPORT[1], 2, True)
        p.navigate('file://' + PAGE + '?seed=1')
        time.sleep(0.9)
        p.eval('localStorage.clear()')
        time.sleep(0.2)
        for b in p.eval(VIS):
            if '普通局' in b['text']:
                p.click_at(b['cx'], b['cy'])
                break
        time.sleep(0.9)
        results = {}
        for target in (1, 3):
            for _ in range(80):
                d = p.eval(DAY)
                if d and int(d) >= target:
                    break
                c = pick(p.eval(VIS))
                if not c:
                    break
                p.click_at(c['cx'], c['cy'])
                time.sleep(0.45)
            p.eval('scrollTo(0,0)')
            time.sleep(0.25)
            applied = None
            if mutate in MUTATIONS:
                # Applied ONLY around the reading, then undone: leaving it in place would
                # change the route too (measured: day 3 then reads 12,000 instead of
                # 12,600), and the two arms would be measuring different games.
                applied = p.eval(MUTATIONS[mutate])
                time.sleep(0.2)
            st = p.eval(STATE)
            st['mutation_applied'] = applied
            if mutate in REVERT:
                p.eval(REVERT[mutate])
                time.sleep(0.15)
            results[target] = st
            if shots:
                shot = os.path.join(OUT, f'narrow-{VIEWPORT[0]}x{VIEWPORT[1]}-day{target}.png')
                try:
                    p.shot(shot)
                except Exception as exc:      # screenshot is evidence, not the criterion
                    print(f'  (screenshot failed: {exc})')
        return results
    finally:
        ch.terminate()
        try:
            ch.wait(timeout=10)
        except subprocess.TimeoutExpired:
            ch.kill()
        log.close()


def _open(name):
    """Write a reading into OUT, creating it first; returns a writable file object."""
    os.makedirs(OUT, exist_ok=True)
    return open(os.path.join(OUT, name), 'w')


def screen_key(fail):
    """`screen day 1: reason` -> `('day 1', reason)`.

    The label is dropped on purpose: the healthy arm and a control arm are labelled
    differently by construction, and comparing labels would make every control look new.
    """
    _label, _, rest = fail.partition(':')
    when, _, reason = rest.strip().partition(': ')
    return (when.strip(), reason.strip())


def main():
    global VIEWPORT, DAY_BOTTOM_LIMIT
    args = sys.argv[1:]
    mutate = 'none'
    if '--mutate' in args:
        mutate = args[args.index('--mutate') + 1]
        if mutate not in MUTATIONS:
            print(f'unknown mutation {mutate!r}; expected one of {sorted(MUTATIONS)}')
            return 2
    if '--viewport' in args:
        raw = args[args.index('--viewport') + 1]
        try:
            w, h = (int(x) for x in raw.lower().split('x'))
        except Exception:
            print(f'--viewport wants WxH, e.g. 1280x900; got {raw!r}')
            return 2
        VIEWPORT = (w, h)
        DAY_BOTTOM_LIMIT = h

    shots = mutate == 'none'      # screenshots only for the healthy arm
    # The healthy arm is ALWAYS measured first, controls included: without it there is
    # nothing to compare a control against, and every control failure would look new.
    base_results = run('none', shots=mutate == 'none')
    base_fails = []
    for day, st in sorted(base_results.items()):
        base_fails += check(st, 'screen')
    json.dump({'viewport': list(VIEWPORT), 'mutation': 'none', 'results': base_results,
               'fails': base_fails},
              _open(f'narrow-asset-baseline-{VIEWPORT[0]}x{VIEWPORT[1]}.json'),
              ensure_ascii=False, indent=1)
    if mutate != 'none':
        print(f'baseline at {VIEWPORT[0]}x{VIEWPORT[1]}: '
              + (f'{len(base_fails)} failure(s) before any mutation' if base_fails else 'GREEN'))

    results = run(mutate, shots)
    fails = []
    for day, st in sorted(results.items()):
        print(f'--- {VIEWPORT[0]}x{VIEWPORT[1]} day {day} mutation={mutate} fold={DAY_BOTTOM_LIMIT}')
        print('   ' + json.dumps({k: st[k] for k in ('viewport', 'scrollY', 'box', 'bar_top', 'hidden', 'display')},
                                 ensure_ascii=False))
        print('   ' + (st['text'] or '(empty)').split('\n')[0][:120])
        print('   recompute ' + json.dumps(st['recompute'], ensure_ascii=False))
        fails += check(st, 'screen')
    json.dump({'viewport': list(VIEWPORT), 'mutation': mutate, 'results': results, 'fails': fails},
              _open(f'narrow-asset-{mutate}-{VIEWPORT[0]}x{VIEWPORT[1]}.json'),
              ensure_ascii=False, indent=1)

    for f in fails:
        print('FAIL: ' + f)
    if mutate == 'none':
        print('PASS: 360 首屏内整行可见、且与账本同源' if not fails else 'FAIL: 360 首屏判据未过')
        return 0 if not fails else 1

    # A negative control only has teeth if it produces a failure the healthy arm did NOT
    # already produce. Otherwise its "red" is the baseline's redness, and it would pass on
    # any tree -- including one where the mechanism it claims to undo does not exist.
    new = [k for k in (screen_key(f) for f in fails) if k not in {screen_key(f) for f in base_fails}]
    print(f'NEGATIVE CONTROL {"PASS" if new else "FAIL"}: mutation={mutate} at '
          f'{VIEWPORT[0]}x{VIEWPORT[1]} '
          + (f'真红（{len(new)} 条基线没有的失败）' if new else
             '没有牙 —— 它的失败在健康臂上已经全部存在，所以它证明不了任何事'))
    return 0 if new else 1


if __name__ == '__main__':
    # Fail fast on anything unexpected: falling through to main() would start a browser,
    # and a probe launched by accident is the one thing this file must never do.
    _args = sys.argv[1:]
    _pairs = [('--mutate', 2), ('--viewport', 2)]
    _ok = (len(_args) % 2 == 0 and all(
        _args[i] in dict(_pairs) and i + 1 < len(_args) for i in range(0, len(_args), 2)))
    if not _ok:
        print(__doc__)
        print(f'unexpected arguments: {_args}', file=sys.stderr)
        sys.exit(2)
    sys.exit(main())
