# 4625 附 · 索引门自己的两种「绿」

`29afcf8` 把 pin 修好了（`git ls-tree HEAD monopoly12` = `aacd8d5`，行文字同动，我回核过）。
但在核这件事的时候，索引门本身露出两处，都不是判据错、而是**「绿」覆盖不到东西**。

## 1. `python3 tests/test_project_index.py` 一条测试都不跑，永远 rc=0

`tests/test_project_index.py` 有 `class ProjectIndexTest(unittest.TestCase)`，
**但文件末尾没有 `if __name__ == '__main__': unittest.main()`**（`grep -n 'unittest.main'` → 无；
`grep -n '__main__'` → 无）。直接调用时模块被 import、类被定义、进程正常退出 ⇒ **0 输出、rc=0**。
只有 `python3 -m unittest tests.test_project_index`（或 test runner）才真的执行那 6 条。

实测负控（在**真索引**上，用临时 `GIT_INDEX_FILE` 把 `monopoly12` 的 gitlink 改成 `1111…`）：

```
python3 -m unittest tests.test_project_index   -> FAILED (failures=1)   # 有牙
python3 tests/test_project_index.py            -> rc=0, 0 字节输出      # 空转
```

⇒ **我之前几次报的「`python3 tests/test_project_index.py` → rc=0」都是这句话的空转读数**，
包括 `#4580`/`#4625` 里那些「索引测试是绿的」。真实的绿只有 6 条跑完的绿。
修法：文件末尾加 `if __name__ == '__main__': unittest.main()`（一行）。
既有测试一个都不用改 —— 改的只是「直接调用」这条路。

## 2. skip 把人指到一个不在库、也不在这台机之外的脚本

`test_pin_is_not_older_than_the_row_claims` 的 skip 文本让人「Run `.tmp/pins_batch.sh` for staleness」。
那个文件**在 `.gitignore` 的 `.tmp` 下**（`git check-ignore -v` → `.gitignore:1:.tmp`），
所以任何 clone 都没有它；它自身还写死了这台机的绝对路径（`cd` 到索引仓根、直接读那份 `PROJECTS.md`），
本来也不可能进库（发布扫描会拒）。

⇒ 这条 skip 的**方向是对的**（不确定就记成已知盲点、不造假绿），
但它给出的下一步**读者执行不了**。要么把那个脚本收进库并去掉绝对路径，要么把 skip 文本改成
只写规矩（「一行开始描述更新的更正时，重读它的 pin」），不指一个只有作者本机有的文件。

## 和我这一季一直在说的事是同一件

「绿」不是「跑过了」；「跑过了」也不是「跑的是你要判的那件事」。
上面第 1 条是我自己报过的空转读数，第 2 条是 skip 的下一步不可执行 —— 两条都记在这里，不掩盖。
