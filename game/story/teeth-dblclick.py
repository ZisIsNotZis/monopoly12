#!/usr/bin/env python3
"""Teeth for game/story/dblclick-probe.mjs — the probe's own mutation suite.

Each case breaks exactly ONE thing in a COPY of the probe and runs it against the real artifact:
  · the run must exit 1 and every FAIL line must be about the thing that was broken
    (a mutation may red several lines, but only from ONE cause);
  · green-on-green cases must stay green (dropping one of three redundant assertions, or the
    dist-untouched line, does not change the verdict);
  · the shipped artifact must never be written — a broken copy is fed via PROBE_HTML.

    python3 game/story/teeth-dblclick.py     (offline; ~30 s; exit 1 if any case is wrong)

This lives beside the probe on purpose: "this gate has teeth" is itself a claim, and it has to be
checkable from a clean checkout, not from the research directory that produced it.
"""
import subprocess, tempfile, sys, shutil, os, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
started_at = time.time() - 1   # so this run's own profile dirs are distinguishable from older ones
PROBE = ROOT / 'game/story/dblclick-probe.mjs'
NODE = os.environ.get('NODE_BIN') or shutil.which('node') \
    or '/home/z/.fnm/node-versions/v24.22.3/installation/bin/node'
EXPECT = 'DBLCLICK-PROBE: PASS'

def run(probe_path, html=None):
    e = dict(os.environ)
    # Never inherit PROBE_HTML: the guard case below must run with it UNSET, and a caller who
    # happens to have it exported would otherwise silently redirect the gate to their copy.
    e.pop('PROBE_HTML', None)
    if html: e['PROBE_HTML'] = str(html)
    p = subprocess.run([NODE, str(probe_path)], capture_output=True, text=True, timeout=180,
                       cwd=str(ROOT), env=e)
    out = p.stdout + p.stderr
    note_profiles(out)
    return p.returncode, out

def fails_of(out):
    return [ln[5:].strip() for ln in out.splitlines() if ln.startswith('FAIL ')]

# 探针在 cleanup 行里报出它自己创建的 profile 目录。只把它登记下来 —— 清理只针对本进程
# 真实创建的那几个，不再按名字/时间扫整个临时目录（主人 2026-11-27 指出的越界删除）。
import re as _re
created_profiles = []
PROFILE_RE = _re.compile(r'cleanup\s*:\s*pid=\d+ alive=\S+ profile=(\S+)')

def note_profiles(out):
    for m in PROFILE_RE.finditer(out or ''):
        p = Path(m.group(1))
        if p not in created_profiles:
            created_profiles.append(p)

# "only its own": a mutation may red SEVERAL assertions, but every one of them must be about the
# SAME broken thing. The resume case legitimately reds three lines (day, top bar, log) because one
# cause (no save) makes all three false — demanding exactly one red line would forbid the honest
# cluster and push me to delete useful assertions. What must never happen is an UNRELATED red.
OWN_GROUPS = {
  'must resume the saved game': 'resume',
  'resumed top bar should read': 'resume',
  'resumed screen should show': 'resume',
  'profile dir not removed': 'cleanup',
  'chrome still alive': 'cleanup',
  'dist must be untouched': 'dist',
  # 2026-11-27：主人指出的漏报 —— 「第二次打开没真的发生」时必须红在**这一句话**上。
  '读到的还是旧文档': 'stale-document',
}
def group_of(f):
    for k, g in OWN_GROUPS.items():
        if k in f: return g
    return 'other:' + f[:40]

results = []
def report(name, rc, out, want, expect_fail=True):
    fails = fails_of(out)
    if expect_fail:
        own = [f for f in fails if want in f]
        unrelated = [f for f in fails if group_of(f) != group_of(want)]
        ok = rc == 1 and bool(own) and not unrelated
    else:
        ok = rc == 0 and EXPECT in out
    print(f'  {"ok  " if ok else "BAD "} {name}: rc={rc} failures={len(fails)} (one cause: {sorted({group_of(f) for f in fails})})')
    for f in fails: print(f'         · {f[:140]}')
    if not ok and not fails:
        print('         no FAIL lines; process tail:')
        for l in out.strip().splitlines()[-6:]: print('         | ' + l)
    results.append(ok)

# Mutants must sit BESIDE the real gate (same directory) so `join(HERE,'..','dist')` resolves to
# game/dist just as it does for the real gate. A subdirectory would silently change the target.
created = []
artdir = Path(tempfile.mkdtemp(prefix='m1teeth-art-'))
def write_mutant(fname, text):
    p = ROOT / 'game/story' / ('_teeth_' + fname)
    p.write_text(text, encoding='utf-8')
    created.append(p)
    return p
try:
    src = PROBE.read_text(encoding='utf-8')

    rc, out = run(PROBE)
    ctrl = rc == 0 and EXPECT in out
    print(f'  {"ok  " if ctrl else "BAD "} control (real gate): rc={rc}')
    if not ctrl:
        # 2026-11-27：这里原先只印最后一行（「DBLCLICK-PROBE: FAIL」），而那正是最没信息的一行。
        # 主人问「是候选坏了还是验收偶发」时我手里只有这一句 —— 证据在终端上被丢掉了。
        _fails = fails_of(out)
        for _f in _fails[:6]:
            print('         · ' + _f[:160])
        if not _fails:
            for _l in out.strip().splitlines()[-8:]:
                print('         | ' + _l[:160])
    results.append(ctrl)
    # 控制失败就**停下来**：八个变异都建立在「真门禁是绿的」之上，继续跑只会把一次偶发
    # 连坐成一串 BAD，看起来像候选整体坏了。
    if not ctrl and os.environ.get('TEETH_STRICT_CONTROL', '1') == '1':
        print('TEETH-DBLCLICK: ABORT — 对照组（真门禁）红了，后面的变异结果不可解释')
        raise SystemExit(1)

    def mutant(name, text, want, html=None, needle=None, expect_fail=True):
        p = write_mutant(name.split()[0] + '.mjs', text)
        if needle is not None: assert needle in text, f'{name}: mutation did not apply'
        rc, out = run(p, html)
        report(name, rc, out, want, expect_fail=expect_fail)

    mutant('M1 second open clears storage', src.replace(
        "  await openOnce('secondOpen');",
        "  await ev('localStorage.clear(); 1');\n  await openOnce('secondOpen');"),
        'must resume the saved game', needle="localStorage.clear(); 1');\n  await openOnce('secondOpen');")

    # A helper that deletes a whole two-line assertion (call + its template-literal message).
    def drop(text, first_line_fragment, tag):
        i = text.index(first_line_fragment)
        j = text.index(';', text.index('`', i)) + 1          # end of the message + semicolon
        while text[j] != '\n': j += 1                        # to end of that physical line
        return text[:i] + f'  // {tag}\n' + text[j + 1:]

    # M2 is a DEPTH control, not a hole: dropping any ONE of the three resume assertions still
    # leaves two that carry the claim, so the gate stays green. That is defence in depth.
    m2 = src
    for frag, tag in [("ok(out.secondOpen.day === 2", 'M2a: day assertion gone'),
                      ("ok(out.secondOpen.status.includes('现金 8,200')", 'M2b: top bar gone'),
                      ("ok(out.secondOpen.logTop.length > 0", 'M2c: log gone')]:
        m2 = drop(m2, frag, tag)
    mutant('M2 any one resume assertion dropped (stays green: depth)', m2, None, expect_fail=False)

    # M2d: drop ALL three AND make the second open a fresh game -> only then can a new game pass.
    m2d = src
    for frag, tag in [("ok(out.secondOpen.day === 2", 'M2d: day assertion gone'),
                      ("ok(out.secondOpen.status.includes('现金 8,200')", 'M2d: top bar gone'),
                      ("ok(out.secondOpen.logTop.length > 0", 'M2d: log gone')]:
        m2d = drop(m2d, frag, tag)
    m2d = m2d.replace("  await openOnce('secondOpen');",
                      "  await ev('localStorage.clear(); 1');\n  await openOnce('secondOpen');")
    assert "localStorage.clear(); 1');\n  await openOnce('secondOpen');" in m2d
    mutant('M2d all three resume assertions gone + fresh open (this MUST pass)', m2d, None, expect_fail=False)

    html = (ROOT / 'game/dist/monopoly12.html').read_text(encoding='utf-8')
    n = html.count('ls.setItem')
    broken = artdir / 'dist-nosave.html'
    broken.write_text(html.replace('ls.setItem', 'void 0 && ls.setItem'), encoding='utf-8')
    assert n >= 3, f'expected >=3 ls.setItem sites in dist, found {n}'
    mutant(f'M3 artifact never saves ({n} setItem sites neutralised)', src,
           'must resume the saved game', html=broken)

    # The cleanup assertion must read the FILESYSTEM: neutralising the removal has to red it even
    # though nothing else in the probe changes. (If it could be satisfied by a boolean the probe
    # sets itself, this case would stay green — that is the hole this case exists to guard.)
    mutant('M4 profile left behind (rm neutralised)', src.replace(
        "    try { await rm(profile, { recursive: true, force: true }); } catch {}",
        "    // M4: rm neutralised — the profile deliberately stays on disk"),
        'profile dir not removed', needle='M4: rm neutralised')

    # M5 is a GREEN-ON-GREEN probe: dropping the dist-untouched assertion must still PASS, which
    # proves the assertion (not some incidental side effect) is what makes that line matter.
    p5 = write_mutant('M5.mjs', src.replace(
        "ok(after === before, `dist must be untouched by the probe, ${before} -> ${after}`);",
        "// M5: dist check removed"))
    assert 'M5: dist check removed' in p5.read_text(encoding='utf-8')
    rc, out = run(p5); report('M5 dist-untouched assertion dropped (must still be green)', rc, out, None, expect_fail=False)

    # M6: the artifact CHANGES DURING the run => exactly the dist-untouched assertion must red.
    # (Tampering BEFORE the run proves nothing: `before` is read from that same artifact, so a
    #  whole-run swap stays self-consistent — that was my M6-v1 and it was green, correctly.)
    # It mutates a COPY (PROBE_HTML) and must ALSO stop cleanly: an append to the real shipped
    # artifact is a repo write, and my first M6 did exactly that (restored, sha verified).
    copy6 = artdir / 'dist-mutmid.html'
    copy6.write_text(html, encoding='utf-8')
    # 2026-11-27 主人指出并实测的改法：**改动放在两次页面操作都完成之后、同一轮散列检查之前**。
    # 原来插在 `openOnce('secondOpen')` 之前，实测现象是「第二次打开时未就绪：
    # 等 45 秒仍没有 window.__monopoly12」。**机制未证实**（追加写入已 await，不能断言读到半截文件）。
    # 能说的是：在载入前改动产物会让第二次打开不就绪；改到两次页面操作之后即稳定。
    p6 = write_mutant('M6.mjs', src.replace(
        '  const after = createHash',
        "  if (!process.env.PROBE_HTML) throw Error('M6 refuses to mutate the shipped artifact');\n"
        "  await appendFile(HTML, '<!-- mutated mid-run -->\\n');\n"
        "  const after = createHash")
        .replace("import { mkdtemp, readFile, rm } from 'node:fs/promises';",
                 "import { appendFile, mkdtemp, readFile, rm } from 'node:fs/promises';"))
    assert 'mutated mid-run' in p6.read_text(encoding='utf-8')
    rc, out = run(p6, copy6)
    report('M6 artifact changed during the run reds only dist-untouched', rc, out, 'dist must be untouched')
    # M7：主人 2026-11-27 复现的漏报 —— **跳过第二次打开**，旧页面还在，探针照样 PASS。
    # 现在探针会核对「读到的是不是一个新文档」（导航计数器 + 旧文档里埋的令牌），
    # 主人复现的正是这个：**第二次打开根本没有发生**，旧页面还在，读数照旧「第 2 天」。
    # 复现方式：把 openOnce('secondOpen') 整个换成复用上一屏读数（不导航、不重读）。
    # M7：主人复现的漏报 —— **跳过第二次打开**，旧页面还在，探针照样 PASS。
    # 复现方式：把 `openOnce('secondOpen')` 整个换成复用上一屏读数（不导航、不重读）。
    # 注意：`openOnce` 里那段「等就绪」也必须一并去掉 —— 否则变异体仍然会去等一个它自己
    # 从没发起的导航，于是报「页面没就绪」而不是我们想验的「读到的还是旧文档」。
    # 这正是 2026-11-27 整轮里 M7 偶发 BAD 的原因（`one cause: other:probe threw 页面没就绪`）。
    m7 = src.replace("  await openOnce('secondOpen');",
                     '  out.secondOpen = out.afterPlay; /* M7: no second open at all */', 1)
    m7 = m7.replace("""    let ready = false;
    for (let i = 0; i < 450; i++) {""",
                    """    let ready = true;   /* M7: 不发起导航，也就不等就绪 */
    for (let i = 0; i < 0; i++) {""", 1)
    assert 'M7: no second open at all' in m7, 'M7 mutation did not apply'
    mutant('M7 second open never happens (old document reused) must red', m7,
           '读到的还是旧文档')

    # the guard itself: the same mutant without PROBE_HTML must refuse, not touch game/dist
    rc, out = run(p6)
    unchanged = (ROOT / 'game/dist/monopoly12.html').read_text(encoding='utf-8') == html
    refused = 'refuses to mutate' in out
    ok6 = rc != 0 and refused and unchanged
    print(f'  {"ok  " if ok6 else "BAD "} M6b guard: rc={rc} refused={refused} shipped_unchanged={unchanged}')
    results.append(ok6)
finally:
    for p in created:
        try: p.unlink()
        except FileNotFoundError: pass
    shutil.rmtree(artdir, ignore_errors=True)
    # M4 故意让删除失效，所以那个用例会**留下**一个 profile —— 不收拾就会越积越多。
    #
    # 2026-11-27 主人指出这里的漏洞：原来是按「名字前缀 + mtime >= 本进程启动时间」扫
    # `m1resume-*`，而在同一个临时目录里**并发的另一份运行**也符合这两个条件 ⇒ 会把别人
    # 正在用的 profile 删掉。包装器本来就并发跑浏览器，这不是理论问题。
    # 现在只删**本进程创建并登记过的**目录：每创建一个就记进 `created_profiles`，只清这一份。
    swept = 0
    for d in list(created_profiles):
        try:
            if d.exists(): shutil.rmtree(d); swept += 1
        except (OSError, FileNotFoundError): pass
    print(f'\n  swept {swept} profile dir(s) created by this run')

print('\nTEETH-DBLCLICK:', 'PASS' if all(results) else 'FAIL', f'({sum(results)}/{len(results)} incl control)')
sys.exit(0 if all(results) else 1)
