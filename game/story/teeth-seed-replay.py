#!/usr/bin/env python3
"""`seed-replay.mjs` 的牙齿测试：三条变异，每条只该红它自己那一项。

一条永远绿的检查，在证据上与没有检查没有区别。这个文件把「它能红」做成可复跑的判断：

  M1 地址里不带种子      ⇒ 只有「页面种子卡 = 标记 / 盘面 / 第一掷」变红，退出 1
  M2 把第一掷的比对数改错 ⇒ 只有「第一掷 = node 侧同种子」变红，退出 1
  M3 把动作全部掐掉      ⇒ 只有「真的走过了自己的回合 / 遇到岔口」变红，退出 1

做法：把探针复制到临时目录、按字面替换注入变异、实跑一次，读回执里的 `checks` 与退出码。
**不碰**仓库里的真件（真件 sha 在跑前跑后各记一次，必须相同）。

    TMPDIR=/tmp python3 game/story/teeth-seed-replay.py
    TMPDIR=/tmp python3 game/story/teeth-seed-replay.py --control   # 不注入变异，必须 0 退出且全 ok
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SRC = HERE / 'seed-replay.mjs'
CONTROL = '--control' in sys.argv
SEED = '9'


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(work: Path, label: str, mutate=None):
    """复制探针到 work（保持 ../src 相对路径可用），可选注入变异，实跑一次。"""
    game = work / 'game'
    (game / 'story').mkdir(parents=True, exist_ok=True)
    if not (game / 'src').exists():
        (game / 'src').symlink_to(ROOT / 'game' / 'src', target_is_directory=True)
    if not (game / 'dist').exists():
        (game / 'dist').symlink_to(ROOT / 'game' / 'dist', target_is_directory=True)
    # 探针从**自己所在目录** import `chrome-path.mjs`：临时目录里必须有它，否则
    # ERR_MODULE_NOT_FOUND —— 而那会让 control 臂看起来像「检查失败了」。
    link = game / 'story' / 'chrome-path.mjs'
    if not link.exists():
        link.symlink_to(HERE / 'chrome-path.mjs')
    dst = game / 'story' / 'seed-replay.mjs'
    text = SRC.read_text(encoding='utf-8')
    if mutate:
        before = text
        text = mutate(text)
        if text == before:
            raise SystemExit(f'{label}: 变异没有匹配到任何字面（这条牙齿是空的）')
    dst.write_text(text, encoding='utf-8')

    out = work / f'receipt-{label}.json'
    env = {**os.environ, 'TMPDIR': os.environ.get('TMPDIR', '/tmp'),
           'M12_SEED': SEED, 'M12_OUT': str(out),
           'M12_SHOTS': str(work / 'shots')}
    proc = subprocess.run([os.environ.get('M12_NODE', 'node'), str(dst)],
                          cwd=str(ROOT), env=env, capture_output=True, text=True, timeout=600)
    receipt = json.loads(out.read_text(encoding='utf-8')) if out.exists() else None
    fails = sorted(c['why'] for c in (receipt or {}).get('checks', []) if not c['done'])
    return {'label': label, 'rc': proc.returncode, 'fails': fails,
            'ok': (receipt or {}).get('ok'), 'error': (receipt or {}).get('error'),
            'writeError': (receipt or {}).get('receiptWriteError'),
            'nChecks': len((receipt or {}).get('checks') or []),
            'stderr': proc.stderr[-600:]}


MUTATIONS = {
    # ① 地址里不带种子：正是 forkask-browser 原来的 bug。
    'no-seed-in-url': lambda t: t.replace(
        "const url = 'file://' + HTML + (DROP_SEED ? '' : '?seed=' + SEED);",
        "const url = 'file://' + HTML;"),
    # ② 把第一掷的期望值改坏：模拟「骰序与种子无关」。
    'wrong-dice': lambda t: t.replace(
        '  receipt.proof.diceExpected = want.diceKey;',
        "  receipt.proof.diceExpected = want.diceKey;\n  want.diceKey = '1+1';"),
    # ③ 一个动作也不做：模拟「探针跑完了，但什么也没验」。
    'no-actions': lambda t: t.replace('    await doAction(lastAct);', '    await delay(20);'),
}
EXPECT = {
    'no-seed-in-url': {'页面种子卡 = 标记', '盘面逐格 = node 侧同种子', '第一掷 = node 侧同种子'},
    'wrong-dice': {'第一掷 = node 侧同种子'},
    # 点完不生效：局面没动 ⇒ 「走过回合 / 遇到岔口 / 走到第 5 天」全都没证据；
    # 第一掷也永远等不到（日志不长）。这四条都该红，别的（盘面/种子卡/溢出/离线）不受影响。
    'no-actions': {'真的走过了自己的回合', '真的遇到过岔口/停不停那一屏',
                   '第一掷 = node 侧同种子', '至少走到第 5 天'},
}

before = sha(SRC)
print(f'source sha before: {before[:16]}…')
failures = []
with tempfile.TemporaryDirectory(prefix='m12-teeth-seed-') as tmp:
    tmp = Path(tmp)
    if CONTROL:
        r = run(tmp / 'control', 'control')
        ok = r['rc'] == 0 and r['ok'] is True and not r['fails']
        print(f"rc={r['rc']}  control  全绿={not r['fails']}  checks={r['nChecks']}"
              f"  error={r['error']}  writeError={r['writeError']}  {'PASS' if ok else 'FAIL'}")
        if not ok and r['stderr']:
            print('  stderr: ' + r['stderr'].replace('\n', ' | '))
        if not ok:
            failures.append(('control', r))
    else:
        for label, fn in MUTATIONS.items():
            r = run(tmp / label, label, fn)
            want = EXPECT[label]
            got = set(r['fails'])
            ok = r['rc'] != 0 and want <= got and got <= want
            print(f"rc={r['rc']}  {label:16s} 红={sorted(got)}  "
                  f"{'PASS' if ok else 'FAIL'}")
            if not ok:
                # 变异没红最常见的两个原因：替换没命中（牙齿是空的），或红的不是那一条。
                print(f"  want={sorted(want)} got={sorted(got)} error={r['error']} checks={r['nChecks']}")
            if not ok:
                failures.append((label, r))

after = sha(SRC)
print(f'source sha after:  {after[:16]}…  真件未改={before == after}')
if before != after:
    failures.append(('source-mutated', {'label': 'source-mutated'}))

print(f'\nTEETH: {"PASS" if not failures else "FAIL"}'
      + ('' if not failures else f' —— {[f[0] for f in failures]}'))
sys.exit(0 if not failures else 1)
