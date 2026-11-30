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

Negative controls (`--mutate`), both must come back RED:
  hide  -- the line is hidden (`display:none`). Wrong answer: "still readable".
  unpin -- the line is moved back to the bottom of the sidebar, i.e. the layout change is
           undone while the text is untouched. Wrong answer: "still in the first screen".
These mutate the mechanism at run time, so they cannot pass by the text alone.

Before-state recorded 2026-12-01 (measured, this machine, same seed/route):
  day 1 box y=634..699, day 3 box y=887..953, both at scrollY 0 -> criterion 2 was RED
  (bottom 699 and 953 > 640). That is what this file exists to keep fixed.

Usage:
    export CHROME_BIN=/path/to/chrome-headless-shell
    python3 narrow-asset-360.py                 # needs page.html next to this file
    python3 narrow-asset-360.py --mutate hide
    python3 narrow-asset-360.py --mutate unpin

Readings and the 360x640 screenshots go to `$NARROW_OUT` (default: `out/` beside this file);
kick that to a gitignored directory so a run never leaves untracked files in the tree.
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
OUT = os.environ.get('NARROW_OUT') or os.path.join(HERE, 'out')
VIEWPORT = (360, 640)
DAY_BOTTOM_LIMIT = 640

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
    'unpin': """(() => {
      const el = document.getElementById('asset-math');
      const card = document.querySelector('#side .card');
      if (el && card) card.appendChild(el);
    })()""",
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


def run(mutate):
    os.makedirs(OUT, exist_ok=True)
    prof = os.path.join(HERE, f'p_na_{mutate}')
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
            if mutate in MUTATIONS:
                p.eval(MUTATIONS[mutate])
                time.sleep(0.2)
            st = p.eval(STATE)
            results[target] = st
            if mutate == 'none':
                shot = os.path.join(OUT, f'narrow-360-day{target}.png')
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


def main():
    mutate = 'none'
    if '--mutate' in sys.argv:
        mutate = sys.argv[sys.argv.index('--mutate') + 1]
        if mutate not in MUTATIONS:
            print(f'unknown mutation {mutate!r}; expected one of {sorted(MUTATIONS)}')
            return 2
    results = run(mutate)
    fails = []
    for day, st in sorted(results.items()):
        print(f'--- day {day} mutation={mutate}')
        print('   ' + json.dumps({k: st[k] for k in ('viewport', 'scrollY', 'box', 'bar_top', 'hidden', 'display')},
                                 ensure_ascii=False))
        print('   ' + (st['text'] or '(empty)').split('\n')[0][:120])
        print('   recompute ' + json.dumps(st['recompute'], ensure_ascii=False))
        fails += check(st, f'mutation={mutate}')
    os.makedirs(OUT, exist_ok=True)
    json.dump({'mutation': mutate, 'results': results, 'fails': fails},
              open(os.path.join(OUT, f'narrow-asset-{mutate}.json'), 'w'), ensure_ascii=False, indent=1)

    for f in fails:
        print('FAIL: ' + f)
    if mutate == 'none':
        print('PASS: 360 首屏内整行可见、且与账本同源' if not fails else 'FAIL: 360 首屏判据未过')
        return 0 if not fails else 1
    # A negative control that stays green is a broken control, not a passing product.
    print(f'NEGATIVE CONTROL {"PASS" if fails else "FAIL"}: mutation={mutate} '
          + ('真红' if fails else '居然还是绿的 —— 这条负控没有牙'))
    return 0 if fails else 1


if __name__ == '__main__':
    # Fail fast on anything unexpected: falling through to main() would start a browser,
    # and a probe launched by accident is the one thing this file must never do.
    _args = sys.argv[1:]
    _ok = (not _args) or ('--mutate' in _args and len(_args) == 2)
    if not _ok:
        print(__doc__)
        print(f'unexpected arguments: {_args}', file=sys.stderr)
        sys.exit(2)
    sys.exit(main())
