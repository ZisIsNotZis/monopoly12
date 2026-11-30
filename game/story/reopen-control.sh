#!/usr/bin/env bash
# 「再双击一次是重开还是接着这局」这条产品承诺的复验脚本。
#
#   bash game/story/reopen-control.sh [串行次数，默认 8]
#
# 为什么有它：这套门禁里两个浏览器判据曾经偶发 rc=1（`teeth-dblclick` 在干净检出里出现过 8/9），
# 而每次重跑又都绿。要能回答「是产品坏了还是验收偶发」，就得有一条**只问产品行为**、
# 并且在失败时**不吞退出码**的命令。
#
# 三段：
#   ① `dblclick-probe.mjs` 串行 N 次         —— 产品判据，必须全绿
#   ② 三个并发的 `dblclick-probe`             —— 复现当时失败时的负载
#   ③ 负载下再跑 `teeth-dblclick`（最易偶发的那套）
#
# 依赖（与 README「复建与验证」一致，换机器只需指到自己的路径）：
#   NODE_BIN     node 可执行文件（默认走 PATH）
#   CHROME_BIN   一个 Chromium/Chrome（必需；没有就按 CHROME_BIN 找）
#   TMPDIR       可选：Chrome profile 放哪（默认使用仓库内独立的 .tmp 运行目录）
# 任一环节非 0 ⇒ 本脚本以非 0 退出，并把失败全文留在 $LOGDIR。
set -u
cd "$(dirname "$0")/../.." || exit 1

N="${NODE_BIN:-$(command -v node || true)}"
[ -n "$N" ] || { echo "找不到 node：设 NODE_BIN=/path/to/node" >&2; exit 2; }
[ -n "${CHROME_BIN:-}" ] || { echo "需要 CHROME_BIN=/path/to/chrome（第 3、5 组要真浏览器）" >&2; exit 2; }
[ -x "$CHROME_BIN" ] || { echo "CHROME_BIN 不可执行：$CHROME_BIN" >&2; exit 2; }

N_RUNS=${1:-8}
if [ -z "${TMPDIR:-}" ]; then
  mkdir -p .tmp || exit 1
  TMPDIR=$(mktemp -d "$PWD/.tmp/reopen-tmp.XXXXXX") || exit 1
  trap 'rm -r -- "$TMPDIR"' EXIT
fi
export TMPDIR
mkdir -p .tmp || exit 1
LOGDIR="${LOGDIR:-$(mktemp -d "$PWD/.tmp/reopen-logs.XXXXXX")}"
mkdir -p "$LOGDIR"
fail=0

say() { printf '%s\n' "$@"; }

say "=== ① dblclick-probe 串行 $N_RUNS 次（产品判据）==="
serial_fail=0
for i in $(seq 1 "$N_RUNS"); do
  out=$("$N" game/story/dblclick-probe.mjs 2>&1); rc=$?
  if [ $rc -ne 0 ]; then
    serial_fail=$((serial_fail + 1))
    log="$LOGDIR/dbl-fail-$i.log"
    printf '%s\n' "$out" > "$log"
    say "  run$i rc=$rc — 全文留在 $log"
    printf '%s\n' "$out" | grep -E '^FAIL|Error|error|timeout|TIMEOUT|ENOENT|ECONN' | head -6
  fi
done
say "串行失败 $serial_fail/$N_RUNS"
[ "$serial_fail" -eq 0 ] || fail=1

say ""
say "=== ② 并发 3 个 dblclick-probe（复现当时失败时的负载）==="
"$N" game/story/dblclick-probe.mjs > "$LOGDIR/dblA.log" 2>&1 & A=$!
"$N" game/story/dblclick-probe.mjs > "$LOGDIR/dblB.log" 2>&1 & B=$!
"$N" game/story/dblclick-probe.mjs > "$LOGDIR/dblC.log" 2>&1 & C=$!
wait $A; rca=$?; wait $B; rcb=$?; wait $C; rcc=$?
say "并发三份 rc: $rca $rcb $rcc（日志在 $LOGDIR/dbl{A,B,C}.log）"
[ $rca -eq 0 ] && [ $rcb -eq 0 ] && [ $rcc -eq 0 ] || fail=1

say ""
say "=== ③ 负载下再跑 teeth-dblclick ==="
"$N" game/story/dblclick-probe.mjs > "$LOGDIR/dblD.log" 2>&1 & D=$!
python3 game/story/teeth-dblclick.py > "$LOGDIR/teeth-dblclick.log" 2>&1; tdr=$?
wait $D; rcd=$?
# 2026-11-27 主人抓到的：这里只 `wait $D` 却**不看它的退出码**，于是并发那份浏览器
# 实退 7 时整个脚本照样报 PASS。
say "并发那份 dblclick-probe rc=$rcd（日志 $LOGDIR/dblD.log）"
[ "$rcd" -eq 0 ] || fail=1
say "teeth-dblclick rc=$tdr（全文在 $LOGDIR/teeth-dblclick.log）"
grep -E 'BAD|FAIL' "$LOGDIR/teeth-dblclick.log" | head -5
tail -2 "$LOGDIR/teeth-dblclick.log"
[ "$tdr" -eq 0 ] || fail=1

say ""
if [ "$fail" -eq 0 ]; then
  say "REOPEN-CONTROL: PASS（串行 $N_RUNS/$N_RUNS、并发 3/3、套件绿）"
else
  say "REOPEN-CONTROL: FAIL — 上面有非 0 环节，全文见 $LOGDIR"
fi
exit "$fail"
