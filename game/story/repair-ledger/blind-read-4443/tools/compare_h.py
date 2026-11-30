#!/usr/bin/env python3
"""Old dist (HEAD) vs new dist: page height and geometry at 1280x900 and 360x640."""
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

PROBE = r"""(() => {
  const R = (sel) => { const e = document.querySelector(sel); if (!e) return null;
    const r = e.getBoundingClientRect();
    return {y: Math.round(r.y), h: Math.round(r.height), bottom: Math.round(r.bottom)}; };
  return {
    docH: document.documentElement.scrollHeight, vh: innerHeight, scrollY: Math.round(scrollY),
    app: R('#app'), side: R('#side'), boardPane: R('#board-pane'), board: R('#board'),
    dock: R('#actions'), mine: R('.card'),
  };
})()"""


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


def click_text(p, needle, exact=False):
    for b in buttons(p):
        if (b['text'] == needle) if exact else (needle in b['text']):
            p.click_at(b['cx'], b['cy'])
            return b['text']
    raise RuntimeError('no button ' + needle)


def run_one(page_path, label, port):
    prof = os.path.join(HERE, f'profile_{label}')
    os.makedirs(prof, exist_ok=True)
    log = open(os.path.join(OUT, f'chrome_{label}.log'), 'wb')
    ch = subprocess.Popen([
        CHROME, '--headless', '--no-sandbox', '--single-process', '--disable-dev-shm-usage',
        '--disable-gpu', f'--remote-debugging-port={port}', f'--user-data-dir={prof}',
        'about:blank'], stdout=log, stderr=log)
    try:
        assert wait_page(port), 'no debug port'
        p = Page(port)
        out = {}
        for w, h, mobile, tag in ((1280, 900, False, '1280'), (360, 640, True, '360')):
            p.metrics(w, h, 2 if mobile else 1, mobile)
            p.navigate('file://' + page_path + '?seed=1')
            time.sleep(0.7)
            p.eval('localStorage.clear()')
            click_text(p, '普通局')
            time.sleep(0.7)
            click_text(p, '掷骰', exact=True)
            time.sleep(0.9)
            out[tag + '_day1'] = p.eval(PROBE)
            try:
                click_text(p, '买 ')
            except RuntimeError:
                pass
            time.sleep(0.9)
            for _ in range(10):
                texts = [b['text'] for b in buttons(p)]
                if any(t == '不买' or t.startswith('买 ') for t in texts):
                    click_text(p, '不买', exact=True)
                elif any('结束并掷骰' in t for t in texts):
                    click_text(p, '结束并掷骰')
                elif any(t == '掷骰' for t in texts):
                    click_text(p, '掷骰', exact=True)
                else:
                    break
                time.sleep(0.45)
            out[tag + '_mid'] = p.eval(PROBE)
        return out
    finally:
        ch.terminate()
        try:
            ch.wait(timeout=10)
        except subprocess.TimeoutExpired:
            ch.kill()


def main():
    old = os.path.join(HERE, 'page-old.html')
    new = os.path.join(HERE, 'page.html')
    res = {'old': run_one(old, 'old', 9421), 'new': run_one(new, 'new', 9422)}
    for tag in ('1280_day1', '1280_mid', '360_day1', '360_mid'):
        print('===', tag)
        for which in ('old', 'new'):
            print('  ', which, json.dumps(res[which][tag], ensure_ascii=False))
    print(json.dumps(res, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    sys.exit(main())
