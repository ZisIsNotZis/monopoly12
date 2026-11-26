# 事件（表）

> 从 `../random-events.yaml` 生成，不要手改。

| 事件 | id | 槽 | 档 | 时机 | 动词 | 效果 | 约束 | 引用 |
|---|---|---|---|---|---|---|---|---|
| 短秤 | short-weight | random/T1/1 | T1 | W4 | 改钱 | 改钱 W4 本次触发者 减现金 价格带/T1 立即 幅度 | — | 改钱 |
| 封条 | seal-paper | random/T1/2 | T1 | W4 | 改状态 | 改状态 W4 本次触发者 加状态剩余 时长带/T2 立即 幅度 | — | 改状态·加 |
| 掉头闸 | turn-gate | random/T1/3 | T1 | W4 | 改朝向 | 改朝向 W4 本次触发者 设为朝向 一个 立即 选择权 | — | 改朝向 |
| 摊派单 | levy-slip | random/T1/4 | T1 | W4 | 改钱 | 改钱 W4 四邻格 减现金 价格带/T1 立即 范围 | — | 改钱·四邻 |
| 堵车 | dead-lock | random/T1/5 | T1 | W4 | 改动量 | 改动量 W4 全体座位 减动量 强度带/T1 立即 范围 | — | 改动量·动量·全体 |
| 搜检单 | body-search | random/T2/1 | T2 | W4 | 改钱 | 改钱 W4 一名对手 减现金 价格带/T2 立即 触发方式 | — | 改钱 |
| 换岗 | shift-post | random/T2/2 | T2 | W4 | 改位置 | 改位置 W4 四邻格 全部 立即 频次 | — | 四邻轮转 |
| 垫付契 | advance-note | random/T2/3 | T2 | W4 | 改状态 | 改状态 W4 本次触发者 加状态剩余 时长带/T2 立即 幅度 | — | 改状态·加 |
| 缴牌 | hand-over-card | random/T2/4 | T2 | W4 | 弃卡 | 弃卡 W4 一名对手 一张 立即 牌源去向 | — | 弃卡 |
| 抽签摊 | draw-booth | random/T2/5 | T2 | W4 | 抽卡、弃卡 | 抽卡 W4 自己 一张 立即；弃卡 W4 自己 一张 立即 频次 | — | 抽卡·弃 |
| 拍卖落槌 | street-auction | random/T3/1 | T3 | W4 | 登记 | 登记 W4 一块目标格 一格 永久 范围 | — | 改归属 |
| 设卡 | toll-post | random/T3/2 | T3 | W4 | 改动量 | 改动量 W4 一块目标格 乘过路费 强度带/T1 时长带/T2 方向 | — | 过路费倍率 |
| 压脚石 | ankle-stone | random/T3/3 | T3 | W4 | 改状态 | 改状态 W4 本次触发者 加状态剩余 时长带/T2 立即 幅度 | — | 改状态·加 |
| 翻账 | flip-ledger | random/T3/4 | T3 | W4 | 查看 | 查看 W4 一名对手 一张 立即 牌源去向 | — | 查看 |
| 骰盅 | dice-cup | random/T3/5 | T3 | W4 | 改钱 | 改钱 W4 自己 加现金 价格带/T4 立即 方向 | — | 改钱·押注 |
| 拆房告示 | demolition-order | random/T4/1 | T4 | W4 | 拆房 | 拆房 W4 一块目标格 全部 永久 幅度 | — | 拆房 |
| 绊马索 | trip-wire | random/T4/2 | T4 | W4 | 改状态 | 改状态 W4 一名对手 加状态剩余 时长带/T2 立即 触发方式 | — | 改状态·加 |
| 塌方 | cave-in | random/T4/3 | T4 | W4 | 换块 | 换块 W4 本格 一格 永久 范围 | — | 换块 |
| 闸刀 | breaker-knife | random/T4/4 | T4 | W4 | 改状态 | 改状态 W4 本次触发者 加状态剩余 时长带/T2 立即 幅度 | — | 改状态·加 |
| 押注单 | bet-order | random/T4/5 | T4 | W4 | 改钱 | 改钱 W4 自己 加现金 价格带/T4 立即 方向 | — | 改钱·押注 |
| 物价榜 | price-order | random/T5/1 | T5 | W4 | 改动量 | 改动量 W4 全体座位 乘物价 强度带/T1 永久 幅度 | — | 物价 |
| 收盘钟 | closing-bell | random/T5/2 | T5 | W4 | 改动量 | 改动量 W4 全体座位 乘证券市值 强度带/T1 永久 方向 | — | 证券市值 |
| 请神签 | god-invite | random/T5/3 | T5 | W4 | 神降 | 神降 W4 一名对手 一名 时长带/T2 范围 | — | 换神 |
| 催命帖 | deadline-note | random/T5/4 | T5 | W4 | 改状态 | 改状态 W4 本次触发者 加状态剩余 时长带/T2 立即 幅度 | — | 改状态·加 |
| 迁楼单 | move-order | random/T5/5 | T5 | W4 | 搬家 | 搬家 W4 图纸形状 全部 永久 范围 | — | 搬家 |
