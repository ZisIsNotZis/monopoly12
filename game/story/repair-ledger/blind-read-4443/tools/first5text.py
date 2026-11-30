#!/usr/bin/env python3
"""Old dist vs new dist: what text differs on the first five days of the ordinary game?

The standing claim in the ledger is "the first five days are unchanged". This measures it
instead of asserting it: for each distinct screen in days 1-5, capture the body text and
diff old vs new.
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


def wait_page(port, timeout=30):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/json/version', timeout=2).read()
            return True
        except Exception:
            time.sleep(0.3)
    return False


def buttons(p):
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


def click(p, needle, exact=False):
    for b in buttons(p):
        if (b['text'] == needle) if exact else (needle in b['text']):
            p.click_at(b['cx'], b['cy'])
            return True
    return False


def walk(page_path, label, port):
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
        time.sleep(0.6)
        p.eval('localStorage.clear()')
        time.sleep(0.2)
        click(p, '普通局')
        time.sleep(0.6)
        screens, seen = [], set()
        for _ in range(80):
            day = p.eval("(document.getElementById('status').textContent.match(/第\\s*(\\d+)\\s*天/)||[])[1]")
            if not day or int(day) > 5:
                break
            txt = p.eval("document.body.innerText")
            if txt not in seen:
                seen.add(txt)
                screens.append({'day': int(day), 'text': txt})
            # deterministic route: decline everything, otherwise roll / end turn
            if click(p, '不买', exact=True):
                pass
            elif click(p, '结束并掷骰'):
                pass
            elif click(p, '掷骰', exact=True):
                pass
            elif click(p, '结束回合', exact=True):
                pass
            else:
                break
            time.sleep(0.4)
        return screens
    finally:
        ch.terminate()
        try:
            ch.wait(timeout=10)
        except subprocess.TimeoutExpired:
            ch.kill()


def main():
    old = walk(os.path.join(HERE, 'page-old.html'), 'old', 9441)
    new = walk(os.path.join(HERE, 'page.html'), 'new', 9442)
    print(f'old screens: {len(old)}, new screens: {len(new)}')
    same = 0
    for i, (a, b) in enumerate(zip(old, new)):
        if a['text'] == b['text']:
            same += 1
            continue
        print(f'--- screen {i} day {a["day"]} DIFFERS')
        for line in difflib.unified_diff(a['text'].split('\n'), b['text'].split('\n'),
                                         'old', 'new', lineterm='', n=1):
            print('    ' + line[:160])
    print(f'identical screens: {same} / {min(len(old), len(new))}')
    json.dump({'old': old, 'new': new}, open(os.path.join(OUT, 'first5text.json'), 'w'),
              ensure_ascii=False, indent=1)


if __name__ == '__main__':
    sys.exit(main())
