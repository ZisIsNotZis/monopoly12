#!/usr/bin/env python3
"""Teeth for game/test/negctl-660.mjs's N2-a predicate.

The disease this guards: `ok: r.code !== 0 && /N2/.test(r.out)` was satisfied by a
*healthy* probe, because save-probe then shipped with its own C4 red (rc=1) and its
healthy output already printed the passing case line `ok  N2：moving 不是检查点…`.
The negative control was green with no mutation at all.

Cases (measured 2026-11-27):
  A0  healthy probe            -> tightened predicate FALSE (no N2 red)
  A0b PRE-FIX copy (C4 red)    -> loose predicate TRUE  (reproduces the fake-green)
  A0c same copy                -> tightened predicate still FALSE (no fake-green)
  A1  isCheckpoint -> true     -> TRUE (real N2 red)
  A2  checkpoint() stops consulting isCheckpoint -> TRUE
      (note: `isCheckpoint -> false` is NOT a valid mutation here: both of N2's
       asserts expect `false`, so N2 keeps passing and other cases red instead)
  B0  the anchor the control replaces exists exactly once
  Z0  the shipped save.js is never written (sha before == after)
  Z1  no temp dirs left behind

All mutations run on a temp copy of the tree.
"""
import hashlib, os, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
NODE = os.environ.get('M12_NODE', 'node')
SAVE = os.path.join(ROOT, 'game', 'src', 'save.js')

fails, passes = [], []

def case(name, cond, detail=''):
    (passes if cond else fails).append(name)
    print(('  ok   ' if cond else 'FAIL   ') + name + ((('  -> ' + detail) if detail else '')))

def predicate(out):
    """Exactly what negctl-660.mjs N2-a now asserts."""
    return any(l.startswith('FAIL') and 'N2' in l for l in out.split('\n'))

def old_predicate(out, rc):
    """What it asserted before my fix; kept only to demonstrate the fake-green."""
    return rc != 0 and 'N2' in out

def probe(path):
    r = subprocess.run([NODE, 'game/test/save-probe.mjs'], cwd=path, capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr

def copy_tree():
    tmp = tempfile.mkdtemp(prefix='t14mut-')
    dst = os.path.join(tmp, 'repo')
    shutil.copytree(ROOT, dst, ignore=shutil.ignore_patterns('.git', '.scratch', '.tmp', '.praxis2', 'node_modules'))
    return tmp, dst

src = open(SAVE, encoding='utf-8').read()
orig_sha = hashlib.sha256(src.encode()).hexdigest()

# ---------------- A0: healthy tree ----------------
rc, out = probe(ROOT)
case('A0 健康探针不满足收紧后的判据（rc=%d，FAIL 行 %d）' % (rc, sum(1 for l in out.split('\n') if l.startswith('FAIL'))),
     not predicate(out), 'a FAIL line naming N2 appeared with no mutation')

# ---------------- A0b / A0c: reproduce the pre-fix state ----------------
# The fake-green needed a second defect (C4 red) to supply rc≠0. This matters as prevention:
# fixing C4 removed the symptom, but the loose predicate would go blind again the moment
# ANY case in the probe reddened for an unrelated reason.
try:
    tmp, dst = copy_tree()
    p = os.path.join(dst, 'game', 'test', 'save-probe.mjs')
    s = open(p, encoding='utf-8').read()
    start = s.index('  // 先换一天')
    end = s.index('  const first = save.snapshot(a);')
    open(p, 'w', encoding='utf-8').write(s[:start] + '  save.checkpoint(a);\n' + s[end:])
    prc, pout = probe(dst)
    case('A0b 有 C4 红时旧判据在健康探针上为真（复现原来的假绿）', old_predicate(pout, prc), 'rc=%d' % prc)
    case('A0c 同一健康探针上收紧后的判据仍为假', not predicate(pout), 'tightened predicate went true without an N2 red')
finally:
    shutil.rmtree(tmp, ignore_errors=True)

# ---------------- B0: the control's anchor ----------------
anchor = "export function isCheckpoint(g) {\n  return g.phase === 'idle' || g.phase === 'decide';\n}"
case('B0 负对照要替换的那段原文在 save.js 里恰出现一次', src.count(anchor) == 1, 'count=%d' % src.count(anchor))

# ---------------- A1 / A2: mutations ----------------
PHASES_LIT = "const PHASES = new Set(['idle', 'decide']);"
case('B1 validate() 的 PHASES 字面量在 save.js 里恰出现一次', src.count(PHASES_LIT) == 1,
     'count=%d' % src.count(PHASES_LIT))

MUTS = [
    ('A1 isCheckpoint 恒 true', [(anchor, "export function isCheckpoint(g) {\n  return true;\n}")]),
    # A2 needs TWO places: save.js deliberately defends in depth — dropping the isCheckpoint gate
    # alone is masked by validate()'s PHASES check (save.js:162), and the write is then refused for
    # a different reason. Measured: one-place removal -> probe still 8 ok / 0 fail; adding 'moving'
    # to PHASES as well -> `FAIL  N2：moving 不是检查点，checkpoint 拒写` (rc=1).
    ('A2 两处同改（绕过 isCheckpoint 且 validate 接受 moving）',
     [("  if (!isCheckpoint(g)) return false;\n", ""),
      (PHASES_LIT, "const PHASES = new Set(['idle', 'decide', 'moving']);")]),
]
for label, edits in MUTS:
    tmp = None
    try:
        tmp, dst = copy_tree()
        p = os.path.join(dst, 'game', 'src', 'save.js')
        s = open(p, encoding='utf-8').read()
        for old, new in edits:
            assert s.count(old) == 1, 'anchor not unique in copy: %r' % old[:40]
            s = s.replace(old, new)
        open(p, 'w', encoding='utf-8').write(s)
        mrc, mout = probe(dst)
        case('%s ⇒ 判据为真' % label, predicate(mout),
             'rc=%d FAIL=%s' % (mrc, [l for l in mout.split('\n') if l.startswith('FAIL')]))
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)

# ---------------- Z: the shipped file is never touched ----------------
case('Z0 真件 save.js 跑前跑后逐字节相同',
     hashlib.sha256(open(SAVE, encoding='utf-8').read().encode()).hexdigest() == orig_sha)
left = [d for d in os.listdir(tempfile.gettempdir()) if d.startswith('t14mut-')]
case('Z1 临时目录残留 0', not left, str(left))

print()
print('TEETH: %s（%d ok / %d total）' % ('PASS' if not fails else 'FAIL', len(passes), len(passes) + len(fails)))
sys.exit(1 if fails else 0)
