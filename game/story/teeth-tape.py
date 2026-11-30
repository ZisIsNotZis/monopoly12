"""快进与晚间空按键的牙齿：把两条规则各弄坏一次，必须红在**各自那一条**断言上。

    python3 game/story/teeth-tape.py

做法与 `teeth-log-view.py` 同形：整树复制到仓库内 `.scratch/` 下的临时目录（本机 `/tmp` 是
7.7G tmpfs，拷整树会满），在副本里改 `game/src/tape.js` / `main.js`，重建副本产物，再跑
`node game/test/ui.smoke.mjs`。**真件从不被打开写入**：跑前跑后核 main.js / tape.js / dist 的 sha。

四条变异：
  T1 快进不再认「押地凑钱」这个真按键（`liveChoice()` 那一支恒 null）
                                     ⇒ 快进会把 seed 13 第 8 天那种屏走过去
  T2 快进按钮无门槛（差一天也摆出来）                ⇒ 前五天的屏被改，必红在「第 5 天不该有」
  T3 晚间空键不删（`purpose` 恒真）                  ⇒ 必红在「没有后果时不该画抵押键」
  T4 快进按钮不落地（`tapeGo` 什么都不跑）            ⇒ 必红在「按下去必须真的走到结算」
  T5 把「不买」一律带下去（不分数值）                ⇒ 必红在「快进不许替玩家拒掉现金买得起的地」
对照组：原样必须绿。
"""
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
NODE = shutil.which('node') or 'node'

TAPE = os.path.join(ROOT, 'game', 'src', 'tape.js')
MAIN = os.path.join(ROOT, 'game', 'src', 'main.js')
DIST = os.path.join(ROOT, 'game', 'dist', 'monopoly12.html')

# 2026-11-29（独立复跑抓到的发布阻塞）：这条锚点写的是**改名前**的行，`09c6d34` 里已经
# 不存在 —— `liveChoice()` 现在是先排除活命、再问 `pledgePurpose()`，条件还多了 `vac.length`。
# 结果是 T1 在干净快照上一个变异都还没跑就先红（anchor 0 次），把整份牙齿挡住。
# 锚点直接抄现在那一行（连同缩进），别再凭记忆写。
LIVE_ANCHOR = "    if (vac.length && pledgePurpose(g, p) === 'buy') return 'pledge-then-buy';"
LIVE_BROKEN = "    if (vac.length && pledgePurpose(g, p) === 'buy') return null;"
# 2026-11-29：快进现在会把玩家亲口答过的「不买」往后带，所以还要证明那条规则有牙：
# 2026-11-29：快进会把玩家亲口答过的「不买」往后带，所以还要证明那条规则有牙。
# 规则现在分两位（`declineHolds()`）：'short'（当时买不起）现金够了就必须重问；其余（'ok' /
# 'dies' / 'no-rent'）只有在「买下的后果」与当时一字不差时才算数。两个方向都要有牙：
#   T5a 把 'short' 也当作永远算数（= 不分数值地带下去）⇒ 现金买得起的地被静默拒掉。
#   T5b 把后果这一位忽略（= 只看现金够不够）⇒ 主人 2026-11-29 的边界回来了：
#       同一块地，4,100 买下会死、4,500 买下能活，却被当同一笔买卖。
CARRY_ANCHOR = "  if (mark === 'short') return p.cash < lotCost();"
CARRY_BROKEN = "  if (mark === 'short') return true;"
SINK_ANCHOR = "  return mark === buySink(g, p);"
SINK_BROKEN = "  return true;"
# 2026-11-29（独立复核）：快进不许改写日志。玩家这一屏上会按哪一个键取决于
# 「窗口里有没有买得起的地」；只看 `pendingBuy` 非空就会在「有地但都买不起」的屏上
# 多写一行「你 没有买地」（实测 seed 1 的 D44/D46）。
LOG_ANCHOR = "        if (g.pendingBuy && g.pendingBuy.some(() => p.cash >= lotCost())) declineBuy(g);"
LOG_BROKEN = "        if (g.pendingBuy) declineBuy(g);"
# 前五天不摆键这条线：它是唯一挡住「第 1 天就出现快进」的东西（门槛只是第二道）。
THRESH_ANCHOR = "  if (g.day <= 5) return null;"
THRESH_BROKEN = "  if (g.day <= 0) return null;"

PURPOSE_ANCHOR = "  const purpose = g.day <= 5 ? 'early' : pledgePurpose(g, you);"
PURPOSE_BROKEN = "  const purpose = 'early';"

# 2026-11-29（独立复跑读出来的两处撒谎）：键上不许写它不会做的事。
# T7 把那句“现金够了会再问”放回去（它在结构上就不可能兑现：那一支只在现金已够买的屏上
#   分类到，而那张屏本身就有真按键，快进键在它之前就停了）。
# T8 把截断改回“等 N 块”（玩家读成“一共 N 块”）。
# 这一处变异只在键有内容时才会被看见：把「答过不买的…继续不买」换成一句假的承诺，
# 断言要求键文里不得出现那句话。
CASH_LABEL_PRINT = "  if (held.length) parts.push(`答过不买的 ${list(held)} 继续不买`);"
CASH_LABEL_PRINT_BROKEN = ("  if (marks.size) parts.push(`答过不买的 ${list([...marks.keys()])} 现金够了会再问`);\n"
                           "  if (held.length) parts.push(`答过不买的 ${list(held)} 继续不买`);")
TRUNC_ANCHOR = "    + (keys.length > cap ? ` 等，另有 ${keys.length - cap} 块没列` : '');"
TRUNC_BROKEN = "    + (keys.length > cap ? ` 等 ${keys.length} 块` : '');"

GO_ANCHOR = "function tapeGo() {"
GO_BROKEN = "function tapeGo() {\n  if (true) { checkpoint(g); render(); return; }"

# 恢复旧入口的捷径：开头的买地屏直接结束，漏了玩家本会按的「不买」。
START_ANCHOR = "    if (g.phase === 'idle') {"
START_BROKEN = ("    if (steps === 1 && g.phase === 'decide' && g.active === 0) { endTurn(g); continue; }\n"
                + START_ANCHOR)

CASES = [
    ('T9 tape skips the first decline', TAPE, START_ANCHOR, START_BROKEN,
     '首屏快进漏记「你 没有买地」'),
    ('T1 tape ignores pledge-then-buy', TAPE, LIVE_ANCHOR, LIVE_BROKEN, '下一掷就有真按键时不该提供任何快进键'),
    ('T2 tape key with no threshold', MAIN, THRESH_ANCHOR, THRESH_BROKEN, '第 4 天不该出现快进键' ),
    ('T3 dead pledge keys kept', MAIN, PURPOSE_ANCHOR, PURPOSE_BROKEN, '没有后果时不该画抵押键'),
    ('T4 tape key does nothing', MAIN, GO_ANCHOR, GO_BROKEN, '按下去必须真的走到结算'),
    ('T5a carry declines even when cash can buy', TAPE, CARRY_ANCHOR, CARRY_BROKEN,
     '快进不许替玩家拒掉现金买得起的地'),
    # T5b：把「买下的后果」这一位忽略掉（`declineHolds()` 恒真）。主人 2026-11-29 的边界
    # 会回来：同一块地，手里 4,100 买下当场破产、4,500 买下能活，却被当作同一笔买卖。
    ('T5b ignore what buying would do', TAPE, SINK_ANCHOR, SINK_BROKEN,
     '必须重新问，后果没变仍算数'),
    ('T6 tape rewrites the log', TAPE, LOG_ANCHOR, LOG_BROKEN,
     '日志必须与逐下点击逐行相同'),
    ('T7 label promises a re-ask the key never performs', MAIN,
     CASH_LABEL_PRINT, CASH_LABEL_PRINT_BROKEN,
     '键上不许出现一个结构上不可能兑现的承诺'),
    ('T8 truncation claims a total', MAIN, TRUNC_ANCHOR, TRUNC_BROKEN,
     '截断不许写成「等 N 块」'),
]


def sha(p):
    return hashlib.sha256(open(p, 'rb').read()).hexdigest()


def main():
    before = (sha(MAIN), sha(TAPE), sha(DIST))
    # 报错误时必须说是**哪一条**：一个文件里现在有六七条锚点，只说文件名等于没说
    # （2026-11-29 加 T7/T8 时我第一次就被这条报错误导了）。
    for name, path, old, _, _ in CASES:
        src = open(path, encoding='utf-8').read()
        if src.count(old) != 1:
            print(f'TEETH-TAPE: FAIL — {name}: anchor in {os.path.basename(path)} appears '
                  f'{src.count(old)} times, expected 1\n  anchor: {old!r}')
            return 1

    tmproot = os.path.join(ROOT, '.scratch')
    os.makedirs(tmproot, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='t14tape-', dir=tmproot)
    bad = 0
    try:
        tree = os.path.join(tmp, 'tree')
        shutil.copytree(ROOT, tree, ignore=shutil.ignore_patterns('.scratch', '.tmp', '.git', 'node_modules'))

        # 每一次 `node ui.smoke.mjs` 都**有界**：宿主机上 `node` 偶发卡在 do_epoll_wait，
        # 无限等会把整份牙齿挂死（2026-11-29 实测：20 分钟零 CPU、零输出、一个用例都没跑完）。
        # 超时算这一条 FAIL，不重试、不拖住后面的用例。
        LIMIT = int(os.environ.get('TEETH_RUN_LIMIT', '420'))
        def run():
            try:
                p = subprocess.run([NODE, os.path.join(tree, 'game', 'test', 'ui.smoke.mjs')],
                                   capture_output=True, text=True, cwd=tree, timeout=LIMIT)
            except subprocess.TimeoutExpired:
                print(f'  FAIL run exceeded {LIMIT}s (node blocked; treated as failure)')
                return 124, f'TIMEOUT after {LIMIT}s'
            return p.returncode, p.stdout + p.stderr

        subprocess.run([NODE, os.path.join(tree, 'game', 'tools', 'build_onefile.mjs')],
                       capture_output=True, text=True, cwd=tree, timeout=LIMIT)
        rc, out = run()
        green = rc == 0 and '条通过' in out
        bad += not green
        print(f'  {"ok  " if green else "FAIL"} control run green: rc={rc}', flush=True)
        if not green:
            print('    ' + '\n    '.join([l for l in out.splitlines() if 'FAIL' in l][:6]), flush=True)

        for name, path, old, new, expect in CASES:
            target = os.path.join(tree, os.path.relpath(path, ROOT))
            src = open(target, encoding='utf-8').read()
            assert src.count(old) == 1, name
            open(target, 'w', encoding='utf-8').write(src.replace(old, new))
            subprocess.run([NODE, os.path.join(tree, 'game', 'tools', 'build_onefile.mjs')],
                           capture_output=True, text=True, cwd=tree, timeout=LIMIT)
            rc, out = run()
            hit = rc == 1 and expect in out
            bad += not hit
            first = [l.strip() for l in out.splitlines() if 'FAIL' in l][:1]
            print(f'  {"ok  " if hit else "FAIL"} {name}: rc={rc}, expected «{expect}» '
                  f'{"found" if hit else "MISSING"} {first}', flush=True)
            open(target, 'w', encoding='utf-8').write(src)
            subprocess.run([NODE, os.path.join(tree, 'game', 'tools', 'build_onefile.mjs')],
                           capture_output=True, text=True, cwd=tree, timeout=LIMIT)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    after = (sha(MAIN), sha(TAPE), sha(DIST))
    leak = before != after
    print(f'  {"ok  " if not leak else "FAIL"} real files unchanged (main.js, tape.js, dist): {not leak}')
    bad += leak
    print(f'TEETH-TAPE: {"PASS" if bad == 0 else "FAIL"} ({len(CASES) + 2 - bad}/{len(CASES) + 2})')
    return 0 if bad == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
