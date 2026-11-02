# META

> 唯一 meta 文件。它只定义：有哪些类型的信息、每类写到哪、依赖/顺序/并行、怎么管理、怎么消费旧信息、怎么防重复。
>
> 它不写具体规则数值、具体角色/卡内容、逐节审计、行数审计、迁移进度表。
>
> 旧设计全部在 `docs/migrating/`，是旧笔记，不是规范，也不是迁移系统。

## 0. 当前阶段

- 全量设计。只写设计文档，不写代码、不建原型、不做实现、不切 v1/vN。
- 实现、测试、构建、发布：设计冻结后再谈。
- 项目：fan、非商业、LGPL、单页浏览器、本地多人、SVG、极简但不少声音；触达只有 GitHub + Bilibili。

## 1. 信息类型 → canonical home

| ID | 信息类型 | 写到哪 | 依赖 |
|---|---|---|---|
| T1 | 问题、受众、承诺、玩家动机 | `PROBLEM.md` | 无 |
| T2 | 产品形状、优先级、边界、Out | `GOAL.md` + `META.md` | T1 |
| T3 | 规则：状态机、动词、时机、结算 | `REQUIREMENT/engine.md` | T2 |
| T4 | 设计方法、判据、档位、决策日志 | `REQUIREMENT/design.md` | T2/T3 |
| T5 | 世界、历史、五带、势力、语气、命名 | `REQUIREMENT/world.md` | T2 |
| T6 | 内容类型登记、字段、放置、唯一性、覆盖 | `REQUIREMENT/content-rules.md` | T3/T4/T5 |
| T7 | 经济、力量带、费用、克制、公平 | `REQUIREMENT/balance.md` | T3/T4/T6 |
| T8 | 卡牌系统/合成/响应 | `REQUIREMENT/cards-rules.md` | T3/T7 |
| T9 | 角色数据 | `REQUIREMENT/content/characters.yaml` | T5/T6/T7 |
| T10 | 卡数据 | `REQUIREMENT/content/cards.yaml` | T6/T7/T8 |
| T11 | 地图数据 | `REQUIREMENT/content/maps.yaml` | T5/T6 |
| T12 | 建筑/路面/设施/地面数据 | `REQUIREMENT/content/{buildings,roads,places,grounds}.yaml` | T6/T7 |
| T13 | 事件/随机事件/占卜/神仙/状态/载具数据 | `REQUIREMENT/content/{events,random-events,divination-*,gods,status,vehicles}.yaml` | T5/T6/T7 |
| T14 | 效果库、列表/权重 | `REQUIREMENT/content/{effects,lists}.yaml` | T3/T7 |
| T15 | 玩家流程：开局、回合、模式、存档、叙事交付、失败/再来 | `USECASE.md` | T3/T9–T13 |
| T16 | 页面体验：Boot、菜单、设置、模式、派对、魅力/身份、音频、动效、无障碍 | `PRODUCT.md` | T4/T15 |
| T17 | 元进度：成就、解锁、画廊、Codex、统计、编辑器/UGC | `PRODUCT.md` + `USECASE.md` | T15/T16 |
| T18 | 实现：架构、单文件、存档、确定性、测试、性能 | `IMPLEMENTATION.md` | T3–T17（Production-deferred） |
| T19 | 包装/触达：单文件、GitHub、Bilibili、README | `README.md` + `META.md` | T16/T18 |
| T20 | Out / Production-deferred / 质量门 | `META.md` | 全部 |

## 2. 波次

### W0 根基

先写四类，未写完不写别的：

1. `META.md` 的 T1–T20 类型表与放置规则。
2. `REQUIREMENT/engine.md`（T3）。
3. `REQUIREMENT/design.md`（T4）。
4. `REQUIREMENT/world.md` 骨架（T5）：五带、势力、语气、命名。
5. `REQUIREMENT/content-rules.md`（T6）：类型、字段、唯一键。
6. `REQUIREMENT/balance.md` 的 band 骨架（T7）：只定费用/力量/克制原则，不填单条数值。

产出：所有类型有家；所有内容有 ID/类型/档位/依赖/effect signature 的**骨架**；没有正文。

### W1 舞台

- 地图（T11）
- 地点/设施、地面、路面（T12 的一部分）
- 世界地理与地图关系

产出：每张图有位置、签名机制、预置元素、第一圈目标。

### W2 主体

- 角色（T9）
- 建筑（T12）
- 卡（T10）

产出：每个角色有职业/关系/魅力/隐藏线索；每张卡有名字由来/世界用途/桌面反应；不动已有机制。

### W3 事件/超自然

- 事件、随机事件、占卜、神仙、状态、载具（T13）

产出：事件有世界原因/谁受影响；神仙管哪带/脾气；状态有施加/解除；载具改什么。

### W4 体验/模式

- `USECASE.md`（T15）：生命周期、模式、存档、叙事交付、失败/再来
- `PRODUCT.md`（T16/T17）：页面、派对、魅力/身份、音频、元进度、编辑器/UGC

产出：从打开到关闭的每一步有流程和验收；每个模式有开始—进行—结束—退出。

### W5 平衡/集成

- `REQUIREMENT/balance.md`（T7）填数值/克制/经济
- 重复审计：name、role slot、effect signature、charm profile
- 跨域引用：角色↔地图↔事件↔经济

### W6 冻结

- 所有信息类型有家；
- 没有重复/孤儿/悬空引用；
- 才谈 v1 切片、实现、测试、发布。

## 3. 并行规则

**可并行：**

- W1 内：地图 与 地面/路面，如果目标文件不同。
- W2 内：角色、建筑、卡，各自文件不同，且 T5/T6/T7 骨架已稳。
- W3 内：事件、神仙、状态、载具，文件不同。
- W4 内：`USECASE` 与 `PRODUCT`，如果术语/模式 ID 已冻结。

**禁并行：**

- 同一目标文件两个 writer。
- T5 世界语气 与 T11 地图正文（地图依赖世界）。
- T7 经济 band 与 T10/T12 费用（卡/建筑依赖经济）。
- 未过 W0 骨架就写正文。
- 一个 writer 同时改角色 + 卡 + 地图。

**规则：**

- 一个类型一个 owner；一个文件一个 writer。
- 跨类型只引用 ID，不复制事实。
- 并行不是“多人同时写一个文档”，是“不同文档同时推进”。

## 4. 旧信息怎么消费

- `migrating/` 是旧笔记，不是规范，不是迁移系统。
- 按 W0–W6 正常写 canonical；写到哪类，读对应的旧文件。
- 旧信息被吸收后，删掉旧文件里已消费的部分；未消费的留着。
- 旧文件空了才删；git 历史保留。
- 删除/丢弃必须有理由；不能静默丢。
- 不建 `MIGRATION.md`、不建 YAML 台账、不设 dedicated worker。

## 5. 唯一性

在 T6 定义，在所有类型执行：

- `type:id` 唯一。
- 同类型 `name` 唯一。
- 每个角色/地图/设施有 `role slot`，不能两个占同一个主角色位。
- `effect signature` = 动词 + 目标 + 条件 + 量级带 + 时机；相同默认重复。
- 相似但都好玩：合并/变体/丢弃，不保留两个独立重复条目。
- `charm profile` 不要求唯一，但主要角色/地图不能五层全撞。
- 3D 距离只做 W5 机械复查，不替代设计判断。

## 6. 管理

- **L0（我）**：维护 `META.md`，拆 waves，批评审，不写具体内容。
- **每类 owner**：正常设计负责人；可以是同一人，也可以是并行的不同 writer。
- **Reviewer**：独立查类型归属、依赖、重复、世界一致；不是专用迁移角色。
- **没有** migration ledger、没有专用迁移 worker、没有逐节审计。

## 7. 不做

- 不把具体信息写进 meta。
- 不做 section/line 审计。
- 不建迁移系统。
- 不写 `MIGRATION.md`/YAML 台账。
- 不在 meta 里列 439 条内容；只列类型和家。
- 不在你确认前写文件/内容。

## 8. 当前文件状态

- `docs/META.md`：唯一 meta。
- `docs/migrating/`：旧设计/旧 meta，待消费；不是规范。
- 尚未开始 W0 内容写作。
