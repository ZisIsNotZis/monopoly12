# 从 game/tools/mapfit-input.json 生成 game/src/mapfit.js。
# 这份表是**测量结果**，不是手写常量：每张图的 step 是用真引擎跑 N 局挑出来的。
#
# 输入随源提交（`game/tools/mapfit-input.json`，sha256 b53c4ce5…），它是
# `.scratch/439/select.json` 的逐字节副本。原先只读 `.scratch/` 那份，而 `.scratch/` 不进库，
# 于是「从零重新生成」在任何干净检出里都是 FileNotFoundError（#3297 实测）——
# 产物 `mapfit.js` 本身随源提交、`check_dist` 同源，坏掉的只有可复现性这一件。
#
# 输出头里那句 `从 .scratch/439/select.json 生成` **故意保持不变**：它记的是数据来历，
# 改一个字节就会重打 dist、连带 README / walk.json / probe 里的 sha 全漂一次，不值。
#
# 重跑测量（研发期，需要 `.scratch/`）：node .scratch/439/select.mjs 200
# 若本地有更新的测量结果，用环境变量 MAPFIT_INPUT=… 指过去。
import json
import hashlib
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.environ.get('MAPFIT_INPUT') or os.path.join(ROOT, 'game', 'tools', 'mapfit-input.json')
OUT = os.path.join(ROOT, 'game', 'src', 'mapfit.js')

raw = open(SRC, 'rb').read()
data = json.loads(raw.decode('utf-8'))
sha = hashlib.sha256(raw).hexdigest()
games = data['GAMES']
crit = data['CRIT']
lines = []
for m in data['detail']:
    if m['pick']:
        p = m['pick']
        lines.append(
            '  %s: { usable: true, step: %d, roadCells: %d, rent: %d, '
            'dirPerGame: %s, avgOpts: %s, bankruptPct: %s, days: %s }, '
            % (json.dumps(m['id']), p['step'], p['R'], p['rent'],
               round(p['dir'], 2), round(p['opts'], 2), round(p['bank'], 1), round(p['days'], 1)))
    else:
        # 不可用：也把最好的那一档与它的失败原因写进去，方便以后核对，不隐藏。
        best = sorted(m['cands'], key=lambda c: -(c['dir'] + c['opts']))[0]
        fails = [k for k in ('dir', 'opts', 'bank', 'days') if not best['ok'][k]]
        lines.append(
            '  %s: { usable: false, bestStep: %d, roadCells: %d, rent: %d, '
            'dirPerGame: %s, avgOpts: %s, bankruptPct: %s, days: %s, failedOn: %s }, '
            % (json.dumps(m['id']), best['step'], best['R'], best['rent'],
               round(best['dir'], 2), round(best['opts'], 2), round(best['bank'], 1), round(best['days'], 1),
               json.dumps(fails)))

head = '''// 由 game/tools/gen_mapfit.py 从 .scratch/439/select.json 生成。不要手改。
//
// 这张表回答一个问题：**哪张图的布局能支撑两处决策，哪张不能**。
// 判据来自走法读数（真引擎 + 真骰），不是静态结构量 —— #422b 已证 high-terrace
// 三岔口=5 与 old-flat 相同、方向决策却是 0.00/局（岔口在动量用完之后）。
//
// 每档 %d 局，定种子 42，租金按本盘 roadCells 重算；判据：
//   方向/局 ≥ %s ｜ 均选项 ≥ %s ｜ 破产 ≤ %s%% ｜ 天数 ≥ %s
//
// 关键：这里只有 step 与「是否合格」两个结论，**不是逐格坐标**。
// maps.yaml 的预置项全是 `待绑定: true`，规格里没有「哪一格是路」；
// 这个 step 仍然是生成器的参数，只不过它是按可玩性量出来挑的。
''' % (games, crit['dirMin'], crit['optMin'], crit['bankMax'], crit['dayMin'])

body = '''
export const FIT_SOURCE = { size: %d, sha256: '%s', gamesPerStep: %d };

export const MAP_FIT = {
%s};

export const DEFAULT_USABLE = MAP_FIT['old-flat'].usable;
''' % (len(raw), sha, games, ''.join(l + '\n' for l in lines))

open(OUT, 'w', encoding='utf-8', newline='\n').write(head + body)
print('wrote', OUT, os.path.getsize(OUT), 'bytes; sha256 of select.json', sha[:16])
for l in lines:
    print(l.split(':')[0].strip())
