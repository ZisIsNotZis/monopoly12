#!/usr/bin/env bash
# Run every gate README claims, print rc per gate, and re-hash dist before/after.
# Usage: bash game/story/all-gates.sh
set -u
cd "$(dirname "$0")/../.." || exit 1
mkdir -p .tmp || exit 1
TMPDIR=$(mktemp -d "$PWD/.tmp/all-gates.XXXXXX") || exit 1
export TMPDIR
trap 'rm -r -- "$TMPDIR"' EXIT
# 本机路径不进公开树：node 取 PATH 里的（可用 M12_NODE 覆盖），
# 浏览器取 CHROME_BIN（调用方给），没给就用 puppeteer 缓存里最新的 chromium。
NODE=${M12_NODE:-node}
if [ -z "${CHROME_BIN:-}" ]; then
  CHROME_BIN=$(ls -d "$HOME"/.cache/puppeteer/chrome/*/chrome-linux64/chrome 2>/dev/null | tail -1)
  export CHROME_BIN
fi

sha() { sha256sum game/dist/monopoly12.html | cut -d' ' -f1; }
bytes() { stat -c %s game/dist/monopoly12.html; }

echo "dist before: $(bytes) B / $(sha)"
fail=0
run() { # run <label> <cmd...>
  local label="$1"; shift
  local out rc last
  out=$("$@" 2>&1); rc=$?
  last=$(printf '%s\n' "$out" | grep -v '^\s*$' | tail -1)
  if [ $rc -eq 0 ]; then
    printf 'rc=0  %-26s %s\n' "$label" "${last:0:130}"
  else
    fail=$((fail+1))
    printf 'rc=%d  %-26s %s\n' "$rc" "$label" "${last:0:130}"
    printf '%s\n' "$out" | grep -E '^(FAIL|MISMATCH|[0-9]+ 条|TEETH|red|  FAIL|  BAD)' | head -6 | sed 's/^/        /'
    # 一行摘要不够诊断：上一轮 teeth-dblclick 只留下「8/9」一个数，它自己的 FAIL 行
    # 以两个空格开头（`  FAIL M…`），没被上面那条 grep 抓到，于是无从下手。兜底打印尾部。
    printf '%s\n' "$out" | grep -v '^\s*$' | tail -12 | sed 's/^/      | /'
  fi
}

run check_all            python3 tools/check_all.py
run check_dist           "$NODE" game/tools/check_dist.mjs
run teeth-mapfit         python3 tools/teeth-mapfit.py
run engine.test          "$NODE" game/test/engine.test.mjs
run road-collapse.test   "$NODE" --test game/test/road-collapse.test.mjs
run ui.smoke             "$NODE" game/test/ui.smoke.mjs
run save-probe           "$NODE" game/test/save-probe.mjs
run negctl-660           "$NODE" game/test/negctl-660.mjs
run teeth-negctl         python3 game/test/teeth-negctl.py
run focus-visibility     "$NODE" game/story/focus-visibility.mjs
run keyboard-buy         "$NODE" game/story/keyboard-buy.mjs
run log-view            "$NODE" game/story/log-view.mjs
run verify-readme        python3 game/story/verify-readme.py
run verify-cites         python3 game/story/verify-cites.py
# teeth-tape 从没进过这个清单（`.scratch/gates73` 抓到）：它被单独跑过 9/9，
# 但「整套失败 N 条」里从来没有它，也就从没证明过快进规则没坏。
# 冷跑约 900 s（每条变异都要重建一次离线包），所以放在这里而不是跟其余 `teeth-*` 一排。
run teeth-tape           python3 -u game/story/teeth-tape.py
run teeth-readme         python3 game/story/teeth-readme.py
run teeth-cites          python3 game/story/teeth-cites.py
run decide-probe         "$NODE" game/story/decide-probe.mjs
run dblclick-probe       "$NODE" game/story/dblclick-probe.mjs
run teeth-dblclick       python3 game/story/teeth-dblclick.py
run mobile-viewport      "$NODE" game/story/mobile-viewport-probe.mjs
run mobile-decide        "$NODE" game/story/mobile-decide-probe.mjs
run trace-probe          "$NODE" game/story/trace-probe.mjs
run firstgame-probe      "$NODE" game/story/firstgame-probe.mjs
run dir-shape-probe      "$NODE" game/story/dir-shape-probe.mjs
run dir-distance-probe   "$NODE" game/story/dir-distance-probe.mjs
run choice-census        env M12_SEEDS=600 M12_OUT="$TMPDIR/m12census.json" M12_EXPECT=game/story/choice-census-probe.json "$NODE" game/story/choice-census-probe.mjs
run third-quantity       env M12_SEEDS=600 M12_OUT="$TMPDIR/m12third.json" M12_EXPECT=game/story/third-quantity-probe.json "$NODE" game/story/third-quantity-probe.mjs
run printed-clues        env M12_SEEDS=600 M12_OUT="$TMPDIR/m12printed.json" M12_EXPECT=game/story/printed-clues-probe.json "$NODE" game/story/printed-clues-probe.mjs
run blind-sensitivity    env M12_SEEDS=300 M12_OUT="$TMPDIR/m12blind.json" M12_EXPECT=game/story/blind-sensitivity-probe.json "$NODE" game/story/blind-sensitivity-probe.mjs
run dir-kind             env M12_SEEDS=600 M12_OUT="$TMPDIR/m12kind.json" M12_EXPECT=game/story/dir-kind-probe.json "$NODE" game/story/dir-kind-probe.mjs
run contrast             env M12_SEEDS=600 M12_OUT="$TMPDIR/m12contrast.json" M12_EXPECT=game/story/contrast-probe.json "$NODE" game/story/contrast-probe.mjs
run throw-path          "$NODE" game/story/throw-path-check.mjs
run contrast-replay     "$NODE" game/story/contrast-replay.mjs
run fork-evidence        env M12_SEEDS=600 M12_OUT="$TMPDIR/m12forkev.json" M12_EXPECT=game/story/fork-evidence-probe.json "$NODE" game/story/fork-evidence-probe.mjs
run teeth-short-fork      python3 game/story/teeth-short-fork.py
run fork-playable           env M12_EXPECT=game/story/fork-playable-list.json "$NODE" game/story/fork-playable-list.mjs
run playable-recipe         env M12_EXPECT=game/story/playable-recipe.json "$NODE" game/story/playable-recipe.mjs
run fork-tie-cause        env M12_EXPECT=game/story/fork-tie-cause.json "$NODE" game/story/fork-tie-cause.mjs
run fork-position           env M12_EXPECT=game/story/fork-position-probe.json "$NODE" game/story/fork-position-probe.mjs
run fork-outcome-fit         env M12_EXPECT=game/story/fork-outcome-fit.json "$NODE" game/story/fork-outcome-fit.mjs
run fork-readability        env M12_EXPECT=game/story/fork-readability.json "$NODE" game/story/fork-readability.mjs
run first-fork-census      env M12_EXPECT=game/story/first-fork-census.json "$NODE" game/story/first-fork-census.mjs
run short-fork-200         env M12_EXPECT=game/story/short-fork-probe.json "$NODE" game/story/short-fork-probe.mjs
run short-fork-browser     env M12_SEED=26 M12_DAY=2 "$NODE" game/story/short-fork-browser.mjs
NEXT_TMP=$(mktemp -d "$TMPDIR/m12-next-gates.XXXXXX") || exit 1
run next-fork-stay       "$NODE" game/story/next-fork-replay.mjs --seed 5 --day 1 --direction 北 --follow policy --max-buys 1 --record-days 1,2 --out "$NEXT_TMP/fork.json"
run next-fork-pace       "$NODE" game/story/next-fork-replay.mjs --seed 144 --arm direction --direction-only --direction 南 --day 3 --follow policy --record-days 13 --compare-manual --out "$NEXT_TMP/pace.json"
run next-fork-results    "$NODE" game/story/verify-next-fork.mjs "$NEXT_TMP/fork.json" "$NEXT_TMP/pace.json"
road_collapse_replay() {
  "$NODE" game/story/road-collapse-replay.mjs > "$NEXT_TMP/road-collapse.json" && echo 'PASS: 两条各 5 次触摸；键盘、断格和普通档隔离'
}
run road-collapse-replay road_collapse_replay
road_response_replay() {
  "$NODE" game/story/road-response-replay.mjs > "$NEXT_TMP/road-response.json" && echo 'PASS: 挖通/留断两臂，桌面+手机，实付租与普通档隔离'
}
run road-response-replay road_response_replay
road_market_replay() {
  ROAD_STORY=market "$NODE" game/story/road-response-replay.mjs > "$NEXT_TMP/road-market.json" && echo 'PASS: 抢地/早买/等待/再投/租金安全边界，桌面+手机'
}
run road-market-replay road_market_replay
# #4395：决定那一刻屏幕上的数必须与账本一致（桌面 1280 + 窄屏 360/390，两条真路线）。
# 与上面两支的区别：它读的是**按钮上的字**与**引擎现算的数**对不对得上，
# 以及 4,500 那一屏的报价会不会把棋盘顶到底栏底下（几何，不是文案）。
run ledger-4395        "$NODE" game/story/ledger-4395-probe.mjs
# 普通局整局路线：只靠 Chrome（签收原稿要 playwright，干净检出里跑不了）。
run ordinary-route     "$NODE" game/story/ordinary-route.mjs "$NEXT_TMP/ordinary"
echo "new replay receipts: $NEXT_TMP"
run home-value            env M12_SEEDS=600 M12_OUT="$TMPDIR/m12home.json" M12_EXPECT=game/story/home-value-probe.json "$NODE" game/story/home-value-probe.mjs
run buy-reason-probe    "$NODE" game/story/buy-reason-probe.mjs
run buy-fork-probe           "$NODE" game/story/buy-fork-probe.mjs
run buy-policy-probe         "$NODE" game/story/buy-policy-probe.mjs
run buy-screen-probe         "$NODE" game/story/buy-screen-probe.mjs
run decision-fork-probe      "$NODE" game/story/decision-fork-probe.mjs
run dir-fork-probe           "$NODE" game/story/dir-fork-probe.mjs
run dir-trade-probe          "$NODE" game/story/dir-trade-probe.mjs
run exit-metric-probe        "$NODE" game/story/exit-metric-probe.mjs
run fork-single-probe        "$NODE" game/story/fork-single-probe.mjs
run ledger-probe             "$NODE" game/story/ledger-probe.mjs
run map-boards-probe         "$NODE" game/story/map-boards-probe.mjs
run map-step-probe           "$NODE" game/story/map-step-probe.mjs
run upkeep-sweep-probe       "$NODE" game/story/upkeep-sweep-probe.mjs

# 撞墙岔口「留在这里还是往前走」（forkask）。九个探针一个都不能漏：漏登记的话
# 「全部门禁绿」只是「有些门禁没跑过」。顺序从便宜到贵，浏览器那条放最后。
run forkask-modes          "$NODE" game/story/forkask-modes.mjs
run forkask-save-check     "$NODE" game/story/forkask-save-check.mjs
run forkask-trace          "$NODE" game/story/forkask-trace.mjs
run forkask-never-eq       "$NODE" game/story/forkask-never-eq.mjs
run forkask-receipt        "$NODE" game/story/forkask-receipt.mjs
run forkask-thresholds     "$NODE" game/story/forkask-thresholds.mjs
run forkask-probe          "$NODE" game/story/forkask-probe.mjs
run forkask-identical      "$NODE" game/story/forkask-identical.mjs
# 真浏览器：要 CHROME_BIN（上面已兜底找 puppeteer 缓存）+ 可写的 TMPDIR 放 profile。
# 两档各跑一次 —— 390 走触摸仿真，与 1280 是两条代码路径。截图落 $NEXT_TMP，不碰别人的目录。
run forkask-browser-1280   env M12_WIDTH=1280 M12_HEIGHT=900 M12_OUT="$NEXT_TMP/forkask-shots" "$NODE" game/story/forkask-browser.mjs
run forkask-browser-390    env M12_WIDTH=390 M12_HEIGHT=844 M12_OUT="$NEXT_TMP/forkask-shots" "$NODE" game/story/forkask-browser.mjs

# 种子入口（短、可复跑、标号就是种子）。
# 这条钉住的是「M12_SEED 真的成为这一局的种子」：盘面逐格与第一掷都要等于 node 侧同种子的
# 期望值，页面读不到、或不一致都退 1。两档视口各一次（触摸 / 鼠标是两条编码路径），
# 外加负对照：故意不带 ?seed= 时必须判红 —— 一个永远不会红的检查等于没有检查。
run seed-replay-360      env M12_WIDTH=360 M12_HEIGHT=640 M12_SHOTS="$NEXT_TMP/seed-shots" M12_OUT="$NEXT_TMP/seed-360.json" "$NODE" game/story/seed-replay.mjs
run seed-replay-1280     env M12_WIDTH=1280 M12_HEIGHT=900 M12_SHOTS="$NEXT_TMP/seed-shots" M12_OUT="$NEXT_TMP/seed-1280.json" "$NODE" game/story/seed-replay.mjs
# 负对照必须证明「真的打开了游戏、并且真的认出了走错的那一局」。
# 为什么不能只看退出码：Chrome 起不来、页面没加载、脚本自己崩，都会退非 0 ——
# 那时这条闸门会以「判红成功」变绿，而它其实什么也没验。
# 所以读**回执**：盘面必须是真读过页面（roadCountPage 是个数），
# 并且三条种子判据都因为「是另一个局」而红，而不是因为别的原因红。
seed_replay_negative() {
  local receipt="$NEXT_TMP/seed-neg.json"
  rm -f "$receipt"
  if env M12_SEED=9 M12_DROP_SEED=1 M12_SHOTS="$NEXT_TMP/seed-shots" M12_OUT="$receipt" \
      "$NODE" game/story/seed-replay.mjs >/dev/null 2>&1; then
    echo 'FAIL: 不带 ?seed= 时 seed-replay 仍然退 0（种子证明是空的）'
    return 1
  fi
  if [ ! -f "$receipt" ]; then
    echo 'FAIL: 负对照没有写出回执 —— 退非 0 可能只是崩了，什么也没验'
    return 1
  fi
  python3 - "$receipt" <<'PY'
import json, sys
r = json.load(open(sys.argv[1], encoding='utf-8'))
p = r.get('proof') or {}
# ① 真的打开过游戏：这两项只有从活的页面上读得到。
if not isinstance(p.get('roadCountPage'), int):
    print('FAIL: 没有从页面读到盘面（roadCountPage 不是数）—— 负对照没打开游戏'); sys.exit(1)
if not p.get('boardMatches') is False:
    print('FAIL: 盘面竟然与 seed 9 一致 —— 负对照没有真的换成另一个局'); sys.exit(1)
if not p.get('diceMatches') is False:
    print('FAIL: 第一掷竟然与 seed 9 一致 —— 没有识别出走错的局'); sys.exit(1)
if p.get('pageSeedMatches') is not False:
    print('FAIL: 种子卡竟然等于 9 —— 没有识别出走错的局'); sys.exit(1)
# ② 红的必须是这三条「认错局」的判据，别的条目不参与本次判定。
failed = {c['why'] for c in (r.get('checks') or []) if not c['done']}
want = {'页面种子卡 = 标记', '盘面逐格 = node 侧同种子', '第一掷 = node 侧同种子'}
if not want <= failed:
    print(f'FAIL: 这几条没红：{sorted(want - failed)}'); sys.exit(1)
print(f"PASS: 负对照真打开了游戏（路口 {p['roadCountPage']} 块），"
      f"读到种子卡「{p.get('pageSeedText')}」、第一掷「{p.get('diceSeen')}」，"
      f"并认出了这不是 seed 9")
PY
}
run seed-replay-negative seed_replay_negative
run teeth-seed-replay   python3 game/story/teeth-seed-replay.py
# 晚期还有没有「买地」这个决定：押 k 块能不能凑够一块地价、而四邻又真有无主地。
run late-buy             "$NODE" game/story/late-buy-probe.mjs

echo
echo "dist after:  $(bytes) B / $(sha)"
echo "GATES FAILED: $fail"
exit $((fail > 0))
