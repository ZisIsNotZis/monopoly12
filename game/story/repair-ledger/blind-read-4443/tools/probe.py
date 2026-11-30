#!/usr/bin/env python3
"""Reproduce the blind reader's #4455 finding: the `怎么算的？` control does nothing.

Two questions, in this order:
  1. Is the summary reachable/clickable on the screen the reader pressed it on (day 5)?
  2. On the screen where it IS visible (day 1, 3 candidates), what does pressing it do,
     and does the revealed text answer "what makes up 资产"?

Everything is measured through the real page (file:// single-file dist), real mouse
events at the element's own centre, and byte hashes of the screen before/after.
"""
import base64
import hashlib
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
PORT = int(os.environ.get('CDP_PORT', '9411'))
PAGE = os.path.join(HERE, 'page.html')
OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)

PROBE_JS = r"""(() => {
  const d = document.getElementById('opening-land-details');
  const m = document.getElementById('opening-land-math');
  const s = d && d.querySelector('summary');
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect();
    return {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
            bottom: Math.round(r.bottom), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2)}; };
  const cs = d ? getComputedStyle(d) : null;
  const at = s ? (() => { const r = s.getBoundingClientRect();
    const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return e ? (e.tagName + '#' + (e.id || '') + '.' + (e.className || '')) : null; })() : null;
  return {
    vh: innerHeight, vw: innerWidth, scrollY: Math.round(scrollY),
    docH: document.documentElement.scrollHeight,
    details_present: !!d,
    hidden_attr: d ? d.hasAttribute('hidden') : null,
    prop_hidden: d ? d.hidden : null,
    open: d ? d.open : null,
    display: cs ? cs.display : null,
    visibility: cs ? cs.visibility : null,
    details_box: box(d),
    summary_text: s ? s.textContent.trim() : null,
    summary_box: box(s),
    summary_center_topmost: at,
    math_text: m ? m.textContent : null,
    math_box: box(m),
    body_has_asset_formula: /资产\s*[=＝]/.test(document.body.innerText),
    dock_is_fixed: getComputedStyle(document.getElementById('actions')).position,
    dock_top: Math.round(document.getElementById('actions').getBoundingClientRect().top),
  };
})()"""


def sha(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def wait_page(port, timeout=30):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version', timeout=2).read()
            return True
        except Exception:
            time.sleep(0.3)
    return False


def visible_buttons(p):
    return p.eval(r"""(() => {
      const vis = e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
        return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none'
          && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
      return [...document.querySelectorAll('button,a[href]')].filter(vis).map(e => {
        const r = e.getBoundingClientRect();
        return {text: (e.innerText || '').trim().replace(/\s+/g, ' '),
                cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2)};
      });
    })()""")


def click_text(p, needle, exact=False):
    for b in visible_buttons(p):
        if (b['text'] == needle) if exact else (needle in b['text']):
            p.click_at(b['cx'], b['cy'])
            return b['text']
    raise RuntimeError('no visible button matching ' + needle + ' :: '
                       + json.dumps([b['text'] for b in visible_buttons(p)], ensure_ascii=False))


def shot(p, name):
    path = os.path.join(OUT, name)
    p.shot(path)
    return path


def main():
    prof = os.path.join(HERE, 'profile')
    os.makedirs(prof, exist_ok=True)
    log = open(os.path.join(OUT, 'chrome.log'), 'wb')
    chrome = subprocess.Popen([
        CHROME, '--headless', '--no-sandbox', '--single-process', '--disable-dev-shm-usage',
        '--disable-gpu', f'--remote-debugging-port={PORT}', f'--user-data-dir={prof}',
        'about:blank'], stdout=log, stderr=log)
    report = {'chrome': CHROME, 'port': PORT, 'page_sha256': sha(PAGE)}
    try:
        if not wait_page(PORT):
            report['error'] = 'chrome never opened the debugging port'
            print(json.dumps(report, ensure_ascii=False, indent=1))
            return 1
        p = Page(PORT)
        p.metrics(1280, 900, 1, False)      # the reader's viewport
        p.navigate('file://' + PAGE + '?seed=1')
        time.sleep(0.6)

        # entry screen -> ordinary game
        report['entry_buttons'] = [b['text'] for b in visible_buttons(p)]
        report['clicked'] = [click_text(p, '开始普通局')]
        time.sleep(0.6)

        # day 1: roll, expect 3 candidates (the compactOpening screen)
        s0 = shot(p, 'a-day1-before-roll.png')
        report['clicked'].append(click_text(p, '掷骰', exact=True))
        time.sleep(0.8)
        s1 = shot(p, 'b-day1-buy.png')
        day1 = p.eval(PROBE_JS)
        report['day1'] = day1
        report['day1_buttons'] = [b['text'] for b in visible_buttons(p)]

        # press the summary at its own centre (the element's real rect, not a guess)
        if day1['summary_box']:
            p.click_at(day1['summary_box']['cx'], day1['summary_box']['cy'])
            time.sleep(0.5)
        s2 = shot(p, 'c-day1-after-press.png')
        after = p.eval(PROBE_JS)
        report['day1_after_press'] = after
        report['press_changed_screen'] = sha(s1) != sha(s2)
        report['hashes'] = {'before': sha(s1), 'after': sha(s2)}

        # keyboard path: focus the summary, send Enter
        p.eval("document.querySelector('#opening-land-details summary').focus()")
        for t in ('keyDown', 'keyUp'):
            p.cmd('Input.dispatchKeyEvent', type=t, key='Enter', code='Enter', windowsVirtualKeyCode=13)
        time.sleep(0.5)
        s3 = shot(p, 'd-day1-after-enter.png')
        report['day1_after_enter'] = p.eval(PROBE_JS)
        report['hash_after_enter'] = sha(s3)

        # now advance past day 1: buy nothing → the reader's day-5 situation
        try:
            click_text(p, '不买', exact=True)
        except RuntimeError:
            pass
        for _ in range(8):
            time.sleep(0.4)
            btns = visible_buttons(p)
            texts = [b['text'] for b in btns]
            if any(t == '不买' for t in texts):
                click_text(p, '不买', exact=True)
            elif any(t.startswith('买 ') for t in texts):
                click_text(p, '不买', exact=True)
            elif any('结束并掷骰' in t for t in texts):
                click_text(p, '结束并掷骰')
                time.sleep(0.5)
                if any(t == '掷骰' for t in [b['text'] for b in visible_buttons(p)]):
                    click_text(p, '掷骰', exact=True)
            elif any(t == '掷骰' for t in texts):
                click_text(p, '掷骰', exact=True)
            else:
                break
        s4 = shot(p, 'e-later-day.png')
        later = p.eval(PROBE_JS)
        report['later_day'] = later
        report['later_day_buttons'] = [b['text'] for b in visible_buttons(p)]
        report['later_body_text'] = p.eval('document.body.innerText')[:1500]
        report['later_shots'] = {'e': s4}
        report['entry_shot'] = s0
        print(json.dumps(report, ensure_ascii=False, indent=1))
    finally:
        chrome.terminate()
        try:
            chrome.wait(timeout=10)
        except subprocess.TimeoutExpired:
            chrome.kill()
    return 0


if __name__ == '__main__':
    sys.exit(main())
