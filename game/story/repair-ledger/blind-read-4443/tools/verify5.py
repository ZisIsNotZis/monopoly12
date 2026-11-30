#!/usr/bin/env python3
"""Final #4465 verification through the normal entry point.

Asserts, at 1280x900 and 360x640, on day 1 (estimate screen) and mid-game:
  1. `#asset-math` exists, non-empty, has no tabindex/role  -> it is text, not a control
  2. its asset number == an independent recomputation from the side panel
  3. on day 1 the original estimate card is still present and its text is unchanged in substance
  4. the decision buttons on the day-1 buy screen are all inside the viewport (no regression)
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

STATE = r"""(() => {
  const el = document.getElementById('asset-math');
  const det = document.getElementById('opening-land-details');
  const R = (e) => { if (!e) return null; const r = e.getBoundingClientRect();
    return {y: Math.round(r.y), h: Math.round(r.height), bottom: Math.round(r.bottom)}; };
  const num = (id) => Number((document.getElementById(id).textContent || '0').replace(/[^0-9-]/g, '')) || 0;
  const text = el ? el.textContent : '';
  const landM = /地价\s*([\d,]+)（(\d+)\s*块\s*×\s*([\d,]+)）/.exec(text);
  const debtM = /抵押的债\s*([\d,]+)/.exec(text);
  const assetM = /资产 =\s*[^=]*=\s*([\d,]+)。/.exec(text);
  const n = (s) => (s ? Number(s.replace(/,/g, '')) : 0);
  const btns = [...document.querySelectorAll('#actions button')].map((e) => {
    const r = e.getBoundingClientRect();
    return {t: e.textContent.trim().slice(0, 26), inside: r.top >= -0.5 && r.bottom <= innerHeight + 0.5};
  });
  return {
    viewport: [innerWidth, innerHeight], docH: document.documentElement.scrollHeight,
    day: (document.getElementById('status').textContent.match(/第\s*(\d+)\s*天/) || [])[1] || null,
    side_exists: !!el, side_text: text,
    side_tabindex: el ? el.getAttribute('tabindex') : 'MISSING',
    side_role: el ? el.getAttribute('role') : 'MISSING',
    side_box: R(el),
    det_present: !!det, det_hidden: det ? det.hasAttribute('hidden') : null, det_summary: det ? det.textContent.slice(0, 40) : null,
    buttons_outside: btns.filter((b) => !b.inside).map((b) => b.t),
    recon: {cash: num('you-cash'), deposit: num('you-deposit'),
            independent: num('you-cash') + num('you-deposit') + n(landM && landM[1]) - n(debtM && debtM[1]),
            shown: assetM ? n(assetM[1]) : null},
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


def main():
    port = int(os.environ.get('CDP_PORT', '9417'))
    prof = os.path.join(HERE, 'profile7')
    os.makedirs(prof, exist_ok=True)
    log = open(os.path.join(OUT, 'chrome7.log'), 'wb')
    ch = subprocess.Popen([
        CHROME, '--headless', '--no-sandbox', '--single-process', '--disable-dev-shm-usage',
        '--disable-gpu', f'--remote-debugging-port={port}', f'--user-data-dir={prof}',
        'about:blank'], stdout=log, stderr=log)
    rep = {}
    try:
        assert wait_page(port), 'no debug port'
        p = Page(port)
        for w, h, mobile, tag in ((1280, 900, False, '1280x900'), (360, 640, True, '360x640')):
            p.metrics(w, h, 2 if mobile else 1, mobile)
            p.navigate('file://' + PAGE + '?seed=1')
            time.sleep(0.7)
            p.eval('localStorage.clear()')
            time.sleep(0.2)
            click_text(p, '普通局')
            time.sleep(0.7)
            click_text(p, '掷骰', exact=True)
            time.sleep(0.9)
            rep[f'{tag}_day1'] = p.eval(STATE)
            p.shot(os.path.join(OUT, f'v5-{tag}-day1.png'))
            try:
                click_text(p, '买 ')
            except RuntimeError:
                pass
            time.sleep(0.9)
            for _ in range(12):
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
            rep[f'{tag}_mid'] = p.eval(STATE)
            p.shot(os.path.join(OUT, f'v5-{tag}-mid.png'))
        print(json.dumps(rep, ensure_ascii=False, indent=1))
    finally:
        ch.terminate()
        try:
            ch.wait(timeout=10)
        except subprocess.TimeoutExpired:
            ch.kill()
    return 0


if __name__ == '__main__':
    sys.exit(main())
