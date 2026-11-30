#!/usr/bin/env python3
"""Two questions about the `怎么算的？` panel, measured on the real page.

A. Is it a dead handler, or a control that is simply not on the screen?
   -> on a mid-game screen, is `#opening-land-details` display:none (hidden attr) and 0x0?
B. If it were shown on every screen, what would it cost the layout?
   -> flip `hidden=false` at 360x640 and 1280x900 and count board cells that end up
      under the fixed action dock / outside the viewport.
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
OUT = os.path.join(HERE, 'out')

MEASURE_JS = r"""(() => {
  const cells = [...document.querySelectorAll('#board .cell')];
  const dock = document.getElementById('actions');
  const dr = dock.getBoundingClientRect();
  const fixed = getComputedStyle(dock).position === 'fixed';
  const limit = fixed ? dr.top : innerHeight;
  const vis = cells.filter(c => { const r = c.getBoundingClientRect();
    return r.width > 0 && r.height > 0; });
  const clipped = cells.filter(c => { const r = c.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && (r.bottom > limit + 0.5 || r.top < 0); });
  const d = document.getElementById('opening-land-details');
  const r = d ? d.getBoundingClientRect() : null;
  return {
    viewport: [innerWidth, innerHeight],
    dock_fixed: fixed, dock_top: Math.round(dr.top),
    doc_h: document.documentElement.scrollHeight,
    board_cells: cells.length, board_cells_visible: vis.length,
    clipped_by_dock: clipped.length,
    board_bottom: Math.round(document.getElementById('board').getBoundingClientRect().bottom),
    details_hidden: d ? d.hasAttribute('hidden') : null,
    details_box: r ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] : null,
    details_bottom: r ? Math.round(r.bottom) : null,
    details_in_view: r ? (r.height > 0 && r.bottom <= Math.min(limit, innerHeight) + 0.5) : null,
    hint_h: Math.round(document.getElementById('hint').getBoundingClientRect().height),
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
    raise RuntimeError('no visible button matching ' + needle)


def main():
    port = int(os.environ.get('CDP_PORT', '9412'))
    prof = os.path.join(HERE, 'profile2')
    os.makedirs(prof, exist_ok=True)
    log = open(os.path.join(OUT, 'chrome2.log'), 'wb')
    chrome = subprocess.Popen([
        CHROME, '--headless', '--no-sandbox', '--single-process', '--disable-dev-shm-usage',
        '--disable-gpu', f'--remote-debugging-port={port}', f'--user-data-dir={prof}',
        'about:blank'], stdout=log, stderr=log)
    report = {}
    try:
        assert wait_page(port), 'chrome never opened the debugging port'
        p = Page(port)
        p.navigate('file://' + PAGE + '?seed=1')
        time.sleep(0.5)
        click_text(p, '开始普通局')
        time.sleep(0.5)
        click_text(p, '掷骰', exact=True)
        time.sleep(0.7)
        click_text(p, '不买', exact=True)
        time.sleep(0.7)

        for w, h, tag in ((360, 640, '360'), (1280, 900, '1280')):
            p.metrics(w, h, 1, w < 700)
            time.sleep(0.4)
            p.eval('scrollTo(0,0)')
            time.sleep(0.2)
            before = p.eval(MEASURE_JS)
            p.shot(os.path.join(OUT, f'midgame-{tag}-before.png'))
            # would the panel be usable if shown on this screen?
            p.eval("document.getElementById('opening-land-details').hidden = false")
            time.sleep(0.3)
            p.eval('scrollTo(0,0)')
            time.sleep(0.2)
            after = p.eval(MEASURE_JS)
            p.shot(os.path.join(OUT, f'midgame-{tag}-panel-shown.png'))
            p.eval("document.getElementById('opening-land-details').hidden = true")
            time.sleep(0.2)
            report[tag] = {'before_hidden': before, 'if_shown': after}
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
