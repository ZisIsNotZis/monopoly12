# 建筑（表）

> 从 `../buildings.yaml` 生成，不要手改。

| 建筑 | id | 槽 | 档 | 时机 | 动词 | 效果 | 约束 | 引用 |
|---|---|---|---|---|---|---|---|---|
| 押账棚 | pressure-shed | building/T1/1 | T1 | T3 | 建造、收租、登记 | 登记 T3 一块目标格 一格 永久 范围 | — | 改归属 |
| 记名楼 | roll-house | building/T1/2 | T1 | T3 | 建造、收租、升级 | 升级 T3 一块目标格 一级 永久 幅度 | — | 升级 |
| 寄存阁 | keep-pavilion | building/T1/3 | T1 | T3 | 建造、收租 | 改动量 T3 自己 加手牌上限 一张 永久 方向 | — | 手牌上限 |
| 转轨楼 | switch-house | building/T1/4 | T1 | T3 | 建造、收租 | 改动量 T3 自己 减骰子数 一级 时长带/T2 方向 | — | 骰子数 |
| 兑零楼 | change-house | building/T1/5 | T1 | T3 | 建造、收租 | 改动量 T3 一块目标格 减等级 一级 永久 方向 | — | 降级 |
| 打更棚 | watch-shed | building/T1/6 | T1 | T3 | 建造、收租 | 改动量 T3 一块目标格 减等级 一级 永久 方向 | — | 降级 |
| 合契院 | deed-court | building/T1/7 | T1 | T3 | 建造、合成、收租、登记 | 登记 T3 一块目标格 一格 永久 范围 | — | 改归属 |
| 分账栈 | split-inn | building/T1/8 | T1 | T3 | 建造、合成、收租 | 改动量 T3 自己 加手牌上限 一张 永久 方向 | — | 手牌上限 |
| 收租院 | rent-court | building/T2/1 | T2 | W4 | 建造、收租 | 改动量 W4 一块目标格 乘租金 强度带/T1 时长带/T2 方向 | — | 租金倍率 |
| 过桥棚 | bridge-shed | building/T2/2 | T2 | W4 | 建造、收租、查看 | 查看 W4 一名对手 一张 立即 牌源去向 | — | 查看 |
| 立契院 | contract-court | building/T2/3 | T2 | T3 | 建造、收租、登记 | 登记 T3 一块目标格 一格 永久 范围 | — | 改归属 |
| 转押楼 | re-pledge-house | building/T2/4 | T2 | W4 | 建造、收租 | 改动量 W4 一块目标格 乘过路费 强度带/T1 时长带/T2 方向 | — | 过路费倍率 |
| 望街环 | street-ring | building/T2/5 | T2 | W4 | 建造、收租 | 改状态 W4 区域<n×n> 加状态剩余 时长带/T1 永久 时限 | — | 改状态·加·区域 |
| 打更楼 | watch-house | building/T2/6 | T2 | W4 | 建造、收租 | 改位置 W4 四邻格 全部 立即 频次 | — | 四邻轮转 |
| 过账院 | transfer-court | building/T2/7 | T2 | T3 | 建造、合成、收租、搬家 | 搬家 T3 图纸形状 全部 永久 范围 | — | 搬家 |
| 放贷仓 | loan-warehouse | building/T2/8 | T2 | W4 | 建造、合成、收租 | 改动量 W4 一块目标格 乘租金 强度带/T1 时长带/T2 方向 | — | 租金倍率 |
| 抽头楼 | take-cut-house | building/T3/1 | T3 | T3 | 建造、收租 | 改钱 T3 自己 加现金 价格带/T2 立即 方向 | — | 改钱 |
| 摊派棚 | levy-shed | building/T3/2 | T3 | T3 | 建造、收租 | 改钱 T3 四邻格 减现金 价格带/T1 立即 范围 | — | 改钱·四邻 |
| 遮护棚 | ward-shed | building/T3/3 | T3 | T3 | 建造、收租 | 改状态 T3 自己 加状态剩余 时长带/T2 时长带/T2 触发方式 | — | 改状态·护身 |
| 留客棚 | guest-shed | building/T3/4 | T3 | W4 | 建造、收租 | 改状态 W4 四邻格 加状态剩余 时长带/T1 永久 范围 | — | 改状态·加·四邻 |
| 换牌栈 | swap-stack | building/T3/5 | T3 | T3 | 建造、收租 | 抽卡 T3 自己 一张 立即；弃卡 T3 自己 一张 立即 牌源去向 | — | 抽卡、弃卡 |
| 缴牌棚 | seize-shed | building/T3/6 | T3 | T3 | 建造、合成、收租 | 弃卡 T3 一名对手 一张 立即 牌源去向 | — | 弃卡 |
| 对调棚 | swap-shed | building/T3/7 | T3 | W4 | 建造、收租 | 改位置 W4 一名对手 一格 立即 范围 | — | 换位 |
| 缓行楼 | slow-house | building/T3/8 | T3 | W4 | 建造、收租 | 改动量 W4 全体座位 减动量 强度带/T1 时长带/T2 范围 | — | 改动量·动量·全体 |
| 续时棚 | renew-shed | building/T3/9 | T3 | W5 | 建造、合成、收租 | 改动量 W5 自己 加状态剩余 时长带/T1 立即 幅度 | — | 状态剩余 |
| 清拆院 | raze-court | building/T3/10 | T3 | T3 | 建造、合成、收租、拆房 | 拆房 T3 一块目标格 全部 永久 幅度 | — | 拆房 |
| 围墙院 | wall-court | building/T3/11 | T3 | W4 | 建造、收租 | 改状态 W4 区域<n×n> 加状态剩余 时长带/T1 永久 时限 | — | 改状态·加·区域 |
| 设卡院 | gate-court | building/T3/12 | T3 | W4 | 建造、收租 | 改动量 W4 一块目标格 乘过路费 强度带/T1 时长带/T2 方向 | — | 过路费倍率 |
| 存牌楼 | card-depot | building/T3/13 | T3 | T3 | 建造、合成、收租 | 改动量 T3 自己 加手牌上限 一张 永久 方向 | — | 手牌上限 |
| 探牌棚 | peek-shed | building/T3/14 | T3 | W4 | 建造、收租、查看 | 查看 W4 一名对手 一张 立即 牌源去向 | — | 查看 |
| 圈地院 | bound-court | building/T4/1 | T4 | T3 | 建造、收租、登记 | 登记 T3 街道 全部 永久 范围 | — | 改归属 |
| 强拆院 | force-raze-court | building/T4/2 | T4 | T3 | 建造、收租、拆房 | 拆房 T3 图纸形状 全部 永久 幅度 | — | 拆房 |
| 平价仓 | price-warehouse | building/T4/3 | T4 | W6 | 建造、收租 | 改动量 W6 全体座位 乘物价 强度带/T1 永久 幅度 | — | 物价 |
| 挂票院 | stock-court | building/T4/4 | T4 | W6 | 建造、合成、收租 | 改动量 W6 全体座位 乘证券市值 强度带/T1 永久 方向 | — | 证券市值 |
| 转向院 | turn-court | building/T4/5 | T4 | T3 | 建造、收租 | 改朝向 T3 四邻格 设为朝向 一个 立即 选择权 | — | 改朝向 |
| 加骰塔 | dice-tower | building/T4/6 | T4 | T3 | 建造、收租 | 改动量 T3 自己 加骰子数 一级 永久 方向 | — | 骰子数 |
| 抄牌塔 | copy-tower | building/T4/7 | T4 | T3 | 建造、收租、抽卡 | 抽卡 T3 自己 一张 立即 牌源去向 | — | 抽卡 |
| 迁址塔 | move-tower | building/T4/8 | T4 | T3 | 建造、收租、搬家 | 搬家 T3 图纸形状 全部 永久 范围 | — | 搬家 |
| 拆城环 | raze-ring | building/T5/1 | T5 | T3 | 建造、合成、收租、拆房 | 拆房 T3 地块群 全部 永久 幅度 | — | 拆房 |
| 挪城环 | erase-ring | building/T5/2 | T5 | T3 | 建造、合成、收租、搬家 | 搬家 T3 图纸形状 全部 永久 范围 | — | 搬家 |
| 盘口楼 | odds-house | building/T5/3 | T5 | W6 | 建造、收租 | 改动量 W6 全体座位 乘物价 强度带/T2 永久 幅度；改动量 W6 全体座位 乘证券市值 强度带/T2 永久 方向 | — | 物价、证券市值 |
| 换坛院 | altar-court | building/T5/4 | T5 | W4 | 建造、收租、神降 | 神降 W4 全体座位 一名 时长带/T2 范围 | — | 换神 |
| 削顶楼 | top-cut-house | building/T5/5 | T5 | T3 | 建造、收租 | 改动量 T3 全体座位 减等级 一级 永久 方向 | — | 降级 |
| 滞场棚 | stall-shed | building/T5/6 | T5 | W1 | 建造、收租 | 改动量 W1 全体座位 减动量 强度带/T2 永久 范围 | — | 改动量·动量·全体 |
| 划界楼 | bound-line-house | building/T5/7 | T5 | T3 | 建造、收租、登记 | 登记 T3 区域<n×n> 全部 永久 范围 | — | 改归属 |
| 收牌棚 | hold-shed | building/T5/8 | T5 | T3 | 建造、收租 | 改动量 T3 全体座位 减手牌上限 一张 永久 方向 | — | 手牌上限 |
