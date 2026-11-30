# 复现这一片用到的探针

这些是本片**实际跑过**的脚本，原样留在这里，好让别人能重跑同一个读数，而不是只读结论。

## 准备

```sh
export CHROME_BIN=/path/to/chrome-headless-shell      # 例如 Chrome for Testing 149 的 headless shell
python3 game/tools/build_onefile.mjs                  # 把 src 折成单页
cp game/dist/monopoly12.html game/story/repair-ledger/blind-read-4443/tools/page.html
```

`page.html` 不进库（生成物已在 `game/dist/monopoly12.html`）。脚本只从 `CHROME_BIN` 取浏览器；
没设时退回 `M12_CHROME_SUFFIX` 指定的相对位置，**库里不写任何本机路径**（发布扫描会拒绝）。

## 三个读数

| 脚本 | 它回答什么 | 本片实测 |
| --- | --- | --- |
| `probe.py` | 那张「怎么算的？」卡在第 1 天与第 5 天各是什么状态；真鼠标按它的中心会发生什么 | 第 1 天可开；第 5 天 `hidden=true`、盒子 0×0、`elementFromPoint` 命中 `BODY` |
| `compare_h.py` | 新旧两版在同一屏上的几何差异（页面高、买地键 y、棋盘位置） | 把估算卡搬进侧栏会把这屏从 900 撑到 1051、买地键 487→711 |
| `first5text.py` | 普通局前五日逐屏 `body.innerText` 新旧对比 | 三张屏各只多两行资产/存款说明，其余逐字相同 |

## 复跑注意

- `compare_h.py` 与 `first5text.py` 需要 `page-old.html`（上一版产物）：`git show <上一提交>:game/dist/monopoly12.html > page-old.html`。
- 每个脚本自己起 Chrome、跑完自己关；**一次只跑一个**（同一台机上浏览器只留一个）。
- 读数落 `out/`，不进库。
