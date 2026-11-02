# META

> 唯一 meta 文件。它本身就是**从打开 URL 到关闭的完整 in-game 信息类型清单**，每类带 canonical home、wave、依赖/并行。
>
> 它不写具体规则数值、具体角色/卡内容、逐节审计、行数审计、迁移进度表。
>
> 旧设计全部在 `docs/migrating/`，是旧笔记，不是规范，也不是迁移系统。
>
> 实际工作树/checklist：`docs/ROADMAP.md`。每个叶子 = 一个 element = 一个 worker。

## 0. 状态与读法

- 当前阶段：**全量设计**。只写设计文档，不写代码、不建原型、不做实现、不切 v1/vN。
- 每行格式：`ID · 信息类型 → canonical home · wave · 依赖/备注`。
- `W0` 根基，`W1` 舞台，`W2` 主体，`W3` 事件，`W4` 体验/模式，`W5` 平衡/集成，`W6` 冻结。
- `Out` 不做；`Prod` 设计冻结后再做。
- 项目：fan、非商业、LGPL、单页浏览器、本地多人、SVG、极简但不少声音；触达只有 GitHub + Bilibili。

## 1. 波次总表

| Wave | 范围 | 产出 |
|---|---|---|
| W0 | 问题/目标/规则/设计方法/世界骨架/内容规则/经济带/内容字段 | 所有类型有家；所有内容有 ID/类型/档位/依赖/effect signature 骨架 |
| W1 | 地图/地点/设施/路面/地面/世界地理 | 每张图有位置、签名机制、预置、第一圈 |
| W2 | 角色/建筑/卡 | 角色有职业/关系/魅力/线索；卡/建筑有名字由来/世界用途/桌面反应 |
| W3 | 事件/随机事件/占卜/神仙/状态/载具/NPC | 事件有世界原因；神仙/状态/载具/ NPC 有归属 |
| W4 | A–L 的体验/模式/叙事/元进度/编辑器/持久化 | 从打开到关闭每步有流程和验收 |
| W5 | 平衡数值/克制/经济/重复审计/跨域 | 无重复/孤儿/悬空；费用/力量/克制成立 |
| W6 | 冻结 | 所有类型有家；才谈切片/实现/测试/发布 |

## 2. W0 根基

- T1 问题/受众/承诺/动机 → `PROBLEM.md` · W0
- T2 产品形状/优先级/边界/Out → `GOAL.md` + `META.md` · W0
- T3 规则：状态机/动词/时机/结算 → `REQUIREMENT/engine.md` · W0
- T4 设计方法/判据/档位/决策日志 → `REQUIREMENT/design.md` · W0
- T5 世界/历史/五带/势力/语气/命名 → `REQUIREMENT/world.md` · W0 骨架，W1 细节
- T6 内容类型/字段/放置/唯一性/覆盖 → `REQUIREMENT/content-rules.md` · W0
- T7 经济/力量带/费用/克制/公平 → `REQUIREMENT/balance.md` · W0 band 骨架，W5 数值
- T8 卡牌系统/合成/响应 → `REQUIREMENT/cards-rules.md` · W0
- T14 效果库/列表权重 → `REQUIREMENT/content/{effects,lists}.yaml` · W0/W2
- K16 技能/羁绊/效果库/列表的归约规则 → `content-rules.md` · W0
- 内容字段与魅力模型 → `content-rules.md` · W0 定义，W1–W4 填
- 13 个体验面 → `PRODUCT.md`/`USECASE.md` · W4 落地；W0 只定名

### 每条内容的字段（W1–W4 填）

- `rule`：它能做什么
- `canon`：为什么存在、来历、关系、秘密、线索
- `presentation`：外形、配色、声线、台词、动效、卡框
- `charm`：为什么被选
  - surface：形/名/声/幽默
  - play：独特动词/连招/风险
  - story：故事的钩子/悬念/关系张力
  - table：打出时的桌面反应
  - collection：套装/稀有/发现
  - identity：我是哪种玩家
- `balance`：费用、力量、克制、连招、niche
- `mastery`：复杂度、深度、learning gate
- `provenance`：来源、参考、作者、状态

## 3. W1 舞台

- K1 世界/时代/阵营 → `REQUIREMENT/content/world.yaml` 或 `world.md` · W1
- K4 地图 15 → `REQUIREMENT/content/maps.yaml` · W1
- K7 设施/地点 27 → `REQUIREMENT/content/places.yaml` · W1
- K6 路面 38 → `REQUIREMENT/content/roads.yaml` · W1
- K8 地面 25 → `REQUIREMENT/content/grounds.yaml` · W1

依赖：T5 世界骨架、T6 类型、T7 经济带。地图正文不能早于世界语气/五带。

## 4. W2 主体

- K2 角色 25×3 → `REQUIREMENT/content/characters.yaml` · W2
- K5 建筑 46 → `REQUIREMENT/content/buildings.yaml` · W2
- K3 卡 103 → `REQUIREMENT/content/cards.yaml` · W2
- K17 关系/羁绊 → 角色 `canon.relations` · W2

依赖：T5/T6/T7、W1 舞台。角色/建筑/卡可并行，各自文件不同；不能同一文件两个 writer。

## 5. W3 事件与超自然

- K9 事件 30 → `REQUIREMENT/content/events.yaml` · W3
- K10 随机事件 25 → `REQUIREMENT/content/random-events.yaml` · W3
- K11 占卜效果 27 + 条件 29 → `REQUIREMENT/content/divination-*.yaml` · W3
- K12 神仙 25 → `REQUIREMENT/content/gods.yaml` · W3
- K13 载具 5 → `REQUIREMENT/content/vehicles.yaml` · W3
- K14 状态 19 → `REQUIREMENT/content/status.yaml` · W3
- K15 NPC → `events.yaml` · W3

依赖：W1 地图/地点、W2 角色/建筑、T5/T6/T7。

## 6. W4 体验 / 模式（A–L）

### A. 入口 / Boot

- A1 URL/首帧 → `PRODUCT.md`/`USECASE.md` · W4
- A2 资源加载：SVG/音频/字体、失败回退、无外部请求 → `PRODUCT.md` · W4
- A3 音频解锁：手势后解锁、静音可玩 → `PRODUCT.md` · W4
- A4 首启/存档检测：新局/继续/损坏、localStorage 降级 → `USECASE.md` · W4
- A5 错误/不支持浏览器 → `PRODUCT.md` · W4
- A6 标题/Logo/fan 声明 → `PRODUCT.md`/`README` · W4

### B. Shell / 菜单

- B1 标题画面 → `PRODUCT.md` · W4
- B2 主菜单 → `PRODUCT.md`/`USECASE.md` · W4
- B3 玩家/座位入口 → `USECASE.md` · W4
- B4 设置：音频/画面/操作/无障碍/数据/语言 → `PRODUCT.md` · W4
- B5 帮助/规则/词汇/Codex → `PRODUCT.md` · W4
- B6 制作名单/许可/fan 声明 → `README`/`PRODUCT.md` · W4
- B7 退出/返回/保存确认 → `USECASE.md` · W4
- B8 语言/本地化占位 → `PRODUCT.md` · Prod
- B9 首次启动引导 → `USECASE.md` · W4

### C. 会话设置

- C1 模式选择 → `USECASE.md`/`PRODUCT.md` · W4
- C2 人数/队伍/座位 → `USECASE.md` · W4
- C3 AI 配置：性格/深度/观战 → `PRODUCT.md` · W4
- C4 角色选择：版本/技能/魅力/解锁 → `USECASE.md`/`PRODUCT.md` · W4
- C5 地图选择：五带/缩略图/签名/第一圈 → `USECASE.md`/`PRODUCT.md` · W4
- C6 档位/难度/规则：公开/秘密、短/长局 → `USECASE.md`/`PRODUCT.md` · W4
- C7 种子：随机/手输/分享码/复现 → `USECASE.md` · W4
- C8 房规/自定规则 → `PRODUCT.md`/`USECASE.md` · W4
- C9 开始/返回/摘要 → `USECASE.md` · W4
- C10 继续/读档/自动存档 → `USECASE.md` · W4

### D. 模式

- D1 本地热座 → `USECASE.md`/`PRODUCT.md` · W4
- D2 单人对 AI → `USECASE.md` · W4
- D3 战役/剧情 → `PRODUCT.md`/`USECASE.md` · W4
- D4 挑战/剧本 → `PRODUCT.md`/`USECASE.md` · W4
- D5 每日挑战 → `PRODUCT.md`/`USECASE.md` · W4
- D6 种子局 → `PRODUCT.md`/`USECASE.md` · W4
- D7 练习/教学 → `PRODUCT.md`/`USECASE.md` · W4
- D8 沙盒/自由局 → `PRODUCT.md`/`USECASE.md` · W4
- D9 长局/无尽 → `PRODUCT.md`/`USECASE.md` · W4
- D10 房规模式入口 → `PRODUCT.md`/`USECASE.md` · W4
- D11 观战/回放 → `USECASE.md`/`IMPLEMENTATION.md` · W4/Prod
- D12 本地合作/团队 → `USECASE.md`/`PRODUCT.md` · W4
- D13 本地加入/离开 → `USECASE.md`/`PRODUCT.md` · W4

### E. 叙事 / 开场

- E1 Prologue/开场视频 → `PRODUCT.md`/`world.md` · W4
- E2 标题演出/Attract mode → `PRODUCT.md` · W4
- E3 角色介绍 → `PRODUCT.md`/`USECASE.md` · W4
- E4 地图开场 → `PRODUCT.md`/`world.md` · W4
- E5 教学/教练标记 → `PRODUCT.md`/`USECASE.md` · W4
- E6 对话/过场 → `PRODUCT.md`/`world.md` · W4
- E7 加载提示/Lore → `PRODUCT.md`/`world.md` · W4
- E8 跳过/回看/字幕 → `PRODUCT.md` · W4
- E9 战役 briefing/目标 → `PRODUCT.md`/`USECASE.md` · W4
- E10 结局/Epilogue → `PRODUCT.md`/`world.md` · W4

### F. 游戏运行

- F1 棋盘/UI → `PRODUCT.md` · W4
- F2 回合/阶段 → `REQUIREMENT/engine.md`/`USECASE.md` · W0/W4
- F3 骰子/移动/方向 → `engine.md`/`USECASE.md` · W0/W4
- F4 买地/建造/升级/合成 → `engine.md`/`USECASE.md` · W0/W4
- F5 卡/手牌/响应/合成 → `USECASE.md` · W0/W4
- F6 状态/神仙/NPC → `USECASE.md` · W0/W4
- F7 银行/股票/乐透/物价 → `USECASE.md` · W0/W4
- F8 地图机制 → `PRODUCT.md`/`USECASE.md` · W1/W4
- F9 AI 回合 → `PRODUCT.md` · W4
- F10 暂停/菜单/恢复 → `PRODUCT.md`/`USECASE.md` · W4
- F11 局内存档/读档/检查点 → `USECASE.md`/`IMPLEMENTATION.md` · W4/Prod
- F12 局内设置/无障碍 → `PRODUCT.md` · W4
- F13 错误恢复 → `IMPLEMENTATION.md` · Prod
- F14 热座交接/隐私 → `PRODUCT.md`/`USECASE.md` · W4
- F15 观战 → `USECASE.md`/`PRODUCT.md` · W4
- F16 回放/复盘 → `IMPLEMENTATION.md` · Prod
- F17 历史/“为什么”日志 → `PRODUCT.md` · W4
- F18 提示/图鉴链接 → `PRODUCT.md` · W4
- F19 回合节奏/计时 → `PRODUCT.md` · W4
- F20 速度/自动播放/跳过 → `PRODUCT.md` · W4

### G. 结束 / 结算

- G1 结果/赢家 → `USECASE.md`/`PRODUCT.md` · W4
- G2 统计/复盘 → `PRODUCT.md`/`USECASE.md` · W4
- G3 奖励/解锁 → `PRODUCT.md`/`USECASE.md` · W4
- G4 成就 → `PRODUCT.md`/`USECASE.md` · W4
- G5 画廊/图鉴解锁 → `PRODUCT.md`/`USECASE.md` · W4
- G6 再来一局 → `USECASE.md`/`PRODUCT.md` · W4
- G7 制作名单 → `README`/`PRODUCT.md` · W4
- G8 结局/Epilogue → `PRODUCT.md`/`world.md` · W4
- G9 分享/导出 → `IMPLEMENTATION.md` · Prod
- G10 继续战役 → `USECASE.md` · W4

### H. 元进度

- H1 成就 → `PRODUCT.md`/`USECASE.md` · W4
- H2 解锁树 → `PRODUCT.md`/`USECASE.md` · W4
- H3 收藏 → `PRODUCT.md` · W4
- H4 画廊 → `PRODUCT.md` · W4
- H5 Codex/图鉴 → `PRODUCT.md`/`world.md` · W4
- H6 档案/统计 → `PRODUCT.md` · W4
- H7 战役进度 → `PRODUCT.md`/`USECASE.md` · W4
- H8 每日/种子历史 → `PRODUCT.md`/`USECASE.md` · W4
- H9 挑战列表 → `PRODUCT.md`/`USECASE.md` · W4
- H10 本地排行榜/记录 → `PRODUCT.md` · W4
- H11 回放库 → `IMPLEMENTATION.md` · Prod
- H12 New Game+ → `PRODUCT.md` · W4
- H13 存档槽 → `USECASE.md`/`IMPLEMENTATION.md` · W4/Prod
- H14 设置/档案持久化 → `IMPLEMENTATION.md` · Prod

### I. 创作 / UGC

- I1 地图编辑器 → `PRODUCT.md`/`IMPLEMENTATION.md` · W4/Prod
- I2 剧本/规则编辑器 → `PRODUCT.md`/`IMPLEMENTATION.md` · W4/Prod
- I3 AI 脚本/自定义 AI → `PRODUCT.md`/`IMPLEMENTATION.md` · W4/Prod
- I4 本地 mod 导入/导出 → `IMPLEMENTATION.md` · Prod
- I5 自定义内容 → `REQUIREMENT/content-rules.md`/`IMPLEMENTATION.md` · W4/Prod
- I6 分享码/导入码 → `IMPLEMENTATION.md` · Prod
- I7 验证/错误处理 → `IMPLEMENTATION.md` · Prod
- I8 编辑器教学/帮助 → `PRODUCT.md` · W4
- I9 内容浏览器 → `PRODUCT.md`/`IMPLEMENTATION.md` · W4/Prod
- I10 本地 mod 加载 → `IMPLEMENTATION.md` · Prod

### J. 持久化 / 系统

- J1 存档/自动存档/多槽 → `IMPLEMENTATION.md` · Prod
- J2 继续/刷新/关闭 → `USECASE.md`/`IMPLEMENTATION.md` · W4/Prod
- J3 设置持久化 → `IMPLEMENTATION.md` · Prod
- J4 输入：鼠标/键盘/触摸/手柄 → `PRODUCT.md`/`IMPLEMENTATION.md` · W4/Prod
- J5 音频系统：解锁/混音/静音/duck/字幕 → `PRODUCT.md`/`IMPLEMENTATION.md` · W4/Prod
- J6 无障碍：色盲/减少动态/字幕/字号/屏幕阅读/认知 → `PRODUCT.md`/`IMPLEMENTATION.md` · W4/Prod
- J7 性能：首帧/加载/FPS/内存/SVG/长局 → `IMPLEMENTATION.md` · Prod
- J8 浏览器生命周期：tab 隐藏/恢复/resize/全屏/后退/关闭 → `IMPLEMENTATION.md` · Prod
- J9 多标签/存储冲突 → `IMPLEMENTATION.md` · Prod
- J10 存储配额/损坏/导入导出 → `IMPLEMENTATION.md` · Prod
- J11 兼容性 → `IMPLEMENTATION.md` · Prod
- J12 本地诊断/错误日志 → `IMPLEMENTATION.md` · Prod
- J13 隐私/安全 → `README`/`PRODUCT.md` · W4

### K. 内容类型补充（K18–K24）

- K18 UI 内容 → `PRODUCT.md` · W4
- K19 音频内容 → `PRODUCT.md` · W4
- K20 叙事内容 → `PRODUCT.md`/`world.md` · W4
- K21 教学/帮助内容 → `PRODUCT.md`/`USECASE.md` · W4
- K22 成就/解锁/挑战内容 → `PRODUCT.md`/`USECASE.md` · W4
- K23 编辑器/Mod 内容 → `PRODUCT.md`/`IMPLEMENTATION.md` · W4/Prod
- K24 覆盖审计 → `META.md` · W5

### L. 包装 / 触达

- L1 单文件/静态构建 → `IMPLEMENTATION.md` · Prod
- L2 GitHub → `README` · W4
- L3 Bilibili 视频 → `README`/`META.md` · W4
- L4 Bilibili 静态站 → `IMPLEMENTATION.md` · Prod
- L5 README 首屏 → `README` · W4
- L6 离线/无外部请求 → `IMPLEMENTATION.md` · Prod
- L7 PWA/安装 → `IMPLEMENTATION.md` · Prod

### 13 个体验面（W4 落地）

- 房间/共享注意力
- 决策/核心循环
- 世界/叙事
- 魅力/依恋（所有可挑选内容）
- 审美/感官
- 身份/自我表达
- 页面/单页 UX
- 掌握/学习/额外空间
- 权力/平衡/公平
- 工艺/稳定
- 感受/情绪
- 设计/一致性/极简
- 触达/包装

### charm 的完整问题

- 为什么第一眼想选它：surface
- 为什么用了还想用：play
- 为什么想知道更多：story
- 为什么桌上会笑/会骂：table
- 为什么想集齐/挖完：collection
- 为什么觉得“这是我”：identity

## 7. W5 平衡 / 集成

- T7 费用/力量/克制/经济数值 → `balance.md` · W5
- K24 覆盖审计 → `META.md` · W5
- 重复审计：name、role slot、effect signature、charm profile · W5
- 跨域引用：角色↔地图↔事件↔经济 · W5

## 8. W6 冻结

- 所有类型有家；
- 没有重复/孤儿/悬空引用；
- 才谈 v1 切片、实现、测试、发布。

## 9. 管理模型

只有两类角色，**没有 reviewer，没有 review 流程**：

- **Manager**：不做设计。负责拆 element、依赖、顺序、并行、分配、合并、契约验收、汇报。
- **Worker**：只做一个 design element。不 batch、不兼类型、不兼管理、不评审别人的东西。

规则：

- 一个 worker 只做一个 element；一个 element 只由一个 worker 写。
- Manager 可以管很多 element，但一个字都不写。
- 没有一人多角色：manager 不设计，worker 不管理。
- 没有独立 reviewer；manager 在收 element 时只做契约验收：home/字段/依赖/唯一性/是否只做了自己。这是合并工作，不是 review 阶段。
- 同一个 canonical 文件同一时间只能一个 writer。

## 10. 并行规则

**可并行：**

- W1：地图 与 地面/路面，目标文件不同。
- W2：角色、建筑、卡，文件不同，T5/T6/T7 骨架已稳。
- W3：事件、神仙、状态、载具，文件不同。
- W4：`USECASE` 与 `PRODUCT`，术语/模式 ID 已冻结。

**禁并行：**

- 同一目标文件两个 writer。
- T5 世界语气 与 T11 地图正文（地图依赖世界）。
- T7 经济 band 与 T10/T12 费用（卡/建筑依赖经济）。
- 未过 W0 骨架就写正文。
- 一个 worker 同时改角色 + 卡 + 地图（worker 只做一个 element）。

**规则：**

- 一个 element 一个 worker；一个 canonical 文件同一时间一个 writer；manager 不写。
- 跨类型只引用 ID，不复制事实。
- 并行不是“多人同时写一个文档”，是“不同文档同时推进”。

## 11. 旧信息怎么消费

- `migrating/` 是旧笔记，不是规范，不是迁移系统。
- 按 W0–W6 正常写 canonical；写到哪类，读对应旧文件。
- 旧信息被吸收后，删掉旧文件里已消费的部分；未消费的留着。
- 旧文件空了才删；git 历史保留。
- 删除/丢弃必须有理由；不能静默丢。
- 不建 `MIGRATION.md`、不建 YAML 台账、不设迁移专用 worker；只有 manager/worker 设计模型。

## 12. 唯一性

- `type:id` 唯一；同类型 `name` 唯一。
- 每个角色/地图/设施有 `role slot`，不能两个占同一个主角色位。
- `effect signature` = 动词 + 目标 + 条件 + 量级带 + 时机；相同默认重复。
- 相似但都好玩：合并/变体/丢弃，不保留两个独立重复条目。
- `charm profile` 不要求唯一，但主要角色/地图不能五层全撞。
- 3D 距离只做 W5 机械复查，不替代设计判断。

## 13. Out / Prod / Quality

### Out（不在游戏内）

- 商业发行/商店/定价/Demo/预告/媒体/wishlist/publisher
- 广告/付费推广/KOL/analytics/遥测/A-B/社区运营/发布列车
- 账号/后端/云存档/在线多人/在线排行榜/live ops
- 年龄分级/EULA/隐私政策
- 团队/外包/排期/预算
- DLC/续作
- 客服/审核/社区管理
- 任何需要服务器/商店/支付/广告/账号/持续运营的东西

### Production-deferred

- 3D/建模/粒子/骨骼/复杂立绘
- 完整 OST/全语音/过场/动态音乐分层/录音室配音
- 本地化/完整 WCAG/认知无障碍/手柄/触摸/移动端
- 性能优化/构建管线/发布
- 更大内容量/更多 AI 性格
- v1/vN 切片/内容预算

### Quality

- 乐趣门
- 平衡模型
- 可读性
- 无障碍
- 存档完整性
- 内容引用
- 文档链接
- 浏览器兼容
- 本地 playtest
