"""log-view.mjs 的牙齿：把两条行为各自弄坏，必须红在各自那一条上。

    python3 game/story/teeth-log-view.py

做法：整树复制到临时目录（`check_all.py` 的 ROOT 来自 __file__，所以副本里跑到的就是副本的
`game/`），在副本里改 main.js 的日志窗那一段，再在副本里跑 log-view。

四条变异：
  A1 无条件钉底（= 我第一版）      ⇒ 回看位置被弹走（held 红）
  A2 一律不钉底（= 修前）          ⇒ 默认跟随红
  A3 还原时把 scrollTop 设成 0     ⇒ 回看位置红（这种"看起来还原了"的写法最容易混过去）
  A4 不还 scrollTop（靠 innerHTML 归零）⇒ 回看位置红
对照组：原样必须绿。
真件从不被打开写入：跑前跑后核 main.js 与 dist 的 sha。
"""
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
NODE = shutil.which('node') or 'node'

ANCHOR_PIN = "ol.scrollTop = before.atBottom ? max : Math.min(before.scrollTop, max);"

CASES = [
    ('A1 unconditional pin (my first version)',
     ANCHOR_PIN, "ol.scrollTop = max;",
     '位置被弹走'),
    ('A2 never pin (the pre-fix behaviour)',
     ANCHOR_PIN, "ol.scrollTop = Math.min(before.scrollTop, max);",
     '默认跟随'),
    ('A3 "restore" that actually goes to the top',
     ANCHOR_PIN, "ol.scrollTop = before.atBottom ? max : 0;",
     '位置被弹走'),
    ('A4 no restore at all (innerHTML already zeroed it)',
     ANCHOR_PIN, "ol.scrollTop = max;",
     '位置被弹走'),
]


def sha(p):
    return hashlib.sha256(open(p, 'rb').read()).hexdigest()


def main():
    main_js = os.path.join(ROOT, 'game', 'src', 'main.js')
    dist = os.path.join(ROOT, 'game', 'dist', 'monopoly12.html')
    before = (sha(main_js), sha(dist))
    src = open(main_js, encoding='utf-8').read()
    if src.count(ANCHOR_PIN) != 1:
        print(f'TEETH-LOGVIEW: FAIL — anchor appears {src.count(ANCHOR_PIN)} times, expected 1')
        return 1

    bad = 0
    tmproot = os.environ.get('M12_TMP') or os.environ.get('TMPDIR') or os.path.join(ROOT, '.tmp')
    os.makedirs(tmproot, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='logview-', dir=tmproot)
    try:
        tree = os.path.join(tmp, 'tree')
        shutil.copytree(ROOT, tree, ignore=shutil.ignore_patterns('.git', '.scratch', '.tmp', '.praxis2', 'node_modules'))

        def run():
            env = dict(os.environ)
            env.setdefault('CHROME_BIN', '')  # 由调用方给；没给时探针自己找
            env['TMPDIR'] = os.path.abspath(tmproot)
            p = subprocess.run([NODE, os.path.join(tree, 'game', 'story', 'log-view.mjs')],
                               capture_output=True, text=True, env=env, cwd=tree, timeout=400)
            return p.returncode, p.stdout + p.stderr

        # 对照组：原样必须绿
        rc, out = run()
        ok = rc == 0 and 'LOG-VIEW: ok' in out
        bad += not ok
        print(f'  {"ok  " if ok else "FAIL"} control (untouched copy): rc={rc}')

        target = os.path.join(tree, 'game', 'src', 'main.js')
        for name, old, new, expect in CASES:
            t = open(target, encoding='utf-8').read()
            assert t.count(old) == 1, name
            open(target, 'w', encoding='utf-8').write(t.replace(old, new))
            rc, out = run()
            # 副本里的产物也要重建，否则跑的还是旧 dist —— 这正是"改了源码没重建"的假红/假绿。
            subprocess.run([NODE, os.path.join(tree, 'game', 'tools', 'build_onefile.mjs')],
                           capture_output=True, text=True, cwd=tree)
            rc, out = run()
            hit = rc == 1 and expect in out
            bad += not hit
            first = [l for l in out.splitlines() if l.strip().startswith('·')][:2]
            print(f'  {"ok  " if hit else "FAIL"} {name}: rc={rc}, expected «{expect}» '
                  f'{"found" if hit else "MISSING"} {first}')
            open(target, 'w', encoding='utf-8').write(t)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    after = (sha(main_js), sha(dist))
    leak = before != after
    print(f'  {"ok  " if not leak else "FAIL"} real files unchanged (main.js, dist): {not leak}')
    bad += leak
    print(f'TEETH-LOGVIEW: {"PASS" if bad == 0 else "FAIL"} ({len(CASES) + 2 - bad}/{len(CASES) + 2})')
    return 0 if bad == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
