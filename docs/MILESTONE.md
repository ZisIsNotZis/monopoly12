# MILESTONE / Work Tree

> 工作记忆：先读 NOW，再读当前 branch。`M:` = manager（不设计，只拆分/合并/验收），`W:` = worker（只做一个信息类型）。没有 reviewer/review。
>
> **不含具体内容、名字、数量。** 枚举类型由 manager 自己 spawn 子 agent：并发上限 8，每次一小批。名字/数量在枚举时才出现，不写进树。

## 纪律（无例外，不得协商）

**读这份文件的人是 manager。manager 不做任何工作，只派活、验收、更新树、提交。**

1. **启动即派。** 醒来只读本文件的 NOW 和当前节点，然后立刻 spawn 子 agent。不先解释、不先计划、不先看别的文件、不"先了解一下"。第一个动作就是 spawn。
2. **一个节点 = 一次 spawn。** 每个 `[ ]` 节点都交给一个子 agent 执行；`W:` → worker 子 agent（只做该节点的一个信息类型）；`M:` → manager 子 agent（它同样只 spawn，不自己写）。节点标 `enum` → 该 manager 自己按批 spawn worker，**并发 ≤8**，每批小。
3. **manager 不写正文。** 不读 `migrating/` 源文件来找上下文，不写文档内容，不跑工具研究，不"顺手改一下"，不因为"我自己做更快"而自己做。任何内容文字出现在 manager 的行动里就是违规。
4. **派完就等。** 子 agent 回来只做三件事：按 AC 验收 → 勾树/更新 NOW → 提交。不替它改、不重做、不延伸它的活。验收不过 → 原节点重新 spawn，manager 不动手。
5. **dispatch 必须完整。** 节点原文 + `src` + `out` + AC + 禁止项 + 消费规则；缺一项是 manager 的错。子 agent 不需要猜。
6. **`M:`/`W:` 是节点的产物类型，不是豁免。** 任何节点都由上一层 spawn 的子 agent 执行；L0 只派自己的直接子节点。
7. **同一 canonical 文件同一时间一个 writer。** 并行只在输出文件不同时成立；同文件 → 串行（chain），不并发。
8. **`migrating/` 是源，不是家，必须消费。** 输出落地即删源：一个源被多个输出消费时，由最后一个消费者在同一提交里删除；部分消费就删掉已消费的段落。禁止复制、禁止并存、禁止"以后还要用"而保留。manager 不读它；读它的是子 agent。
9. **禁止聊天式汇报。** manager 的消息只有四种：派了什么、验收结果、树/提交状态、用户问题。

## NOW

- Phase: W0 契约
- Current: W0 盘点（META 的类型/家查缺，一个 worker）
- Next ready: 无（等盘点回来验收）
- Blocked: W1（dep: W0）
- Source in progress: docs/migrating/AGENTS.md → 已在纪律里消费；INDEX.md → W6
- Last done: META + MILESTONE 建立

## 规则

- `M:` manager：不设计；只拆分、合并、依赖、顺序、并行、验收、更新树。
- `W:` worker：只做一个信息类型；不 batch、不兼类型。
- 枚举类型：`M:` 节点标 `enum`；它按批 spawn worker，**并发 ≤8**，每批小；不预列所有元素。
- 非枚举类型：`W:` 节点。
- 没有 reviewer；manager merge 就是验收。
- 同一 canonical 文件同一时间一个 writer。
- `src` 是旧信息，`out` 是 canonical 去向；只在类型级记录，不列具体条目。

## 依赖 / 并行图

- `dep:` 必须先有骨架/完成；`∥` 可并行；`→` 串行。
- 并行只在**不同 canonical 文件**、依赖已 skeleton 稳定时成立。
- Worker 只做一个信息类型；枚举的并发由 manager 控制，≤8。

| 节点 | depends | 可并行 | 串行 |
|---|---|---|---|
| W0 | 无 | 无 | 全部 |
| W1 | W0 | ENGINE / DESIGN / WORLD 骨架 | PROBLEM → GOAL；之后 → CONTENT-RULES → BALANCE band / CARDS-RULES / EFFECTS |
| W2 | W1 | Places / Roads / Grounds（Maps 骨架后） | Maps 先出骨架 |
| W3 | W1.BALANCE + W2 | Characters / Buildings / Cards | 经济 band 先稳 |
| W4 | W2 + W3 | Events / Divination / Gods+Status+Vehicles | 舞台/主体 skeleton 先稳 |
| W5 | W1 + W2–W4 skeleton | Modes / Narrative / Runtime / Postgame / Meta / UGC / Persistence / Packaging | Boot → Shell → Setup |
| W6 | W1–W5 | Balance values 可先于 Integration | Integration 在全部之后 |
| W7 | W6 | 无 | 全部 |

## Tree

- [ ] **L0 Meta Manager** — 不设计
  - [ ] **W0 契约阶段** — Meta Manager · dep: 无 · serial
    - [ ] W: META 盘点 · 每个设计点一行 · 每行恰好一个家 · 只补不增章节

  - [ ] **W1 根基阶段** — Phase Manager · dep: W0 · serial: PROBLEM→GOAL · ∥: ENGINE/DESIGN/WORLD · → CONTENT-RULES · ∥: BALANCE/CARDS/EFFECTS
    - [ ] **Foundation Domain Manager** — 不设计
      - [ ] W: T1 PROBLEM · src: migrating/PROBLEM.md · out: PROBLEM.md
      - [ ] W: T2 GOAL · src: migrating/GOAL.md · out: GOAL.md
      - [ ] W: T3 ENGINE · src: migrating/REQUIREMENT/engine.md · out: REQUIREMENT/engine.md
      - [ ] W: T4 DESIGN · src: migrating/REQUIREMENT/design.md · out: REQUIREMENT/design.md
      - [ ] W: T5 WORLD · src: migrating/REQUIREMENT/world.md · out: REQUIREMENT/world.md
      - [ ] W: T6 CONTENT-RULES · src: migrating/REQUIREMENT/content.md · out: REQUIREMENT/content-rules.md
      - [ ] W: T7 BALANCE · src: migrating/REQUIREMENT/design.md · out: REQUIREMENT/balance.md
      - [ ] W: T8 CARDS-RULES · src: migrating/REQUIREMENT/cards-rules.md · out: REQUIREMENT/cards-rules.md
      - [ ] W: T9 EFFECTS/LISTS · src: migrating/REQUIREMENT/effects.yaml · out: REQUIREMENT/content/effects.yaml
      - [ ] W: K1 世界/时代/阵营 · src: migrating/REQUIREMENT/world.md · out: REQUIREMENT/content/world.yaml
      - [ ] W: K16 技能/羁绊/效果库/列表归约 · src: migrating/REQUIREMENT/content.md · out: REQUIREMENT/content-rules.md

  - [ ] **W2 舞台阶段** — Phase Manager · dep: W1 · serial: Maps 骨架 · ∥: Places/Roads/Grounds
    - [ ] M: K4 Maps (enum; ≤8) · src: migrating/REQUIREMENT/maps.yaml · out: REQUIREMENT/content/maps.yaml · dep: W1
    - [ ] M: K7 Places (enum; ≤8) · src: migrating/REQUIREMENT/places.yaml · out: REQUIREMENT/content/places.yaml · dep: Maps 骨架 · ∥: Roads/Grounds
    - [ ] M: K6 Roads (enum; ≤8) · src: migrating/REQUIREMENT/roads.yaml · out: REQUIREMENT/content/roads.yaml · dep: Maps 骨架 · ∥: Places/Grounds
    - [ ] M: K8 Grounds (enum; ≤8) · src: migrating/REQUIREMENT/grounds.yaml · out: REQUIREMENT/content/grounds.yaml · dep: Maps 骨架 · ∥: Places/Roads

  - [ ] **W3 主体阶段** — Phase Manager · dep: W1.BALANCE + W2 · ∥: Characters/Buildings/Cards
    - [ ] M: K2 Characters (enum; ≤8) · src: migrating/REQUIREMENT/characters.yaml · out: REQUIREMENT/content/characters.yaml · dep: W1/W2 · ∥: Buildings/Cards
    - [ ] M: K5 Buildings (enum; ≤8) · src: migrating/REQUIREMENT/buildings.yaml · out: REQUIREMENT/content/buildings.yaml · dep: W1.BALANCE/W2 · ∥: Characters/Cards
    - [ ] M: K3 Cards (enum; ≤8) · src: migrating/REQUIREMENT/cards.yaml · out: REQUIREMENT/content/cards.yaml · dep: W1.BALANCE/W2 · ∥: Characters/Buildings
    - [ ] M: K17 关系/羁绊 · src: migrating/REQUIREMENT/characters.yaml · out: REQUIREMENT/content/characters.yaml · dep: K2

  - [ ] **W4 事件/超自然阶段** — Phase Manager · dep: W2 + W3 · ∥: Events/Divination/Gods+Status+Vehicles
    - [ ] M: K9 Events (enum; ≤8) · src: migrating/REQUIREMENT/events.yaml · out: REQUIREMENT/content/events.yaml · dep: W2/W3 · ∥: Divination/Gods
    - [ ] M: K10 Random Events (enum; ≤8) · src: migrating/REQUIREMENT/random-events.yaml · out: REQUIREMENT/content/random-events.yaml · dep: W2/W3
    - [ ] M: K11 Divination (enum; ≤8) · src: migrating/REQUIREMENT/divination-*.yaml · out: REQUIREMENT/content/divination-*.yaml · dep: W2/W3 · ∥: Events/Gods
    - [ ] M: K12 Gods (enum; ≤8) · src: migrating/REQUIREMENT/gods.yaml · out: REQUIREMENT/content/gods.yaml · dep: W2/W3/W4
    - [ ] M: K13 Vehicles (enum; ≤8) · src: migrating/REQUIREMENT/vehicles.yaml · out: REQUIREMENT/content/vehicles.yaml · dep: W2/W3
    - [ ] M: K14 Status (enum; ≤8) · src: migrating/REQUIREMENT/status.yaml · out: REQUIREMENT/content/status.yaml · dep: W2/W3
    - [ ] M: K15 NPC · src: migrating/REQUIREMENT/events.yaml · out: REQUIREMENT/content/events.yaml · dep: K9

  - [ ] **W5 体验/模式阶段** — Phase Manager · dep: W1 + W2–W4 skeleton · serial: Boot→Shell→Setup · ∥: Modes/Narrative/Runtime/Postgame/Meta/UGC/Persistence/Packaging
    - [ ] **Boot Domain Manager** — 不设计
      - [ ] W: A1 URL/首帧 · src: migrating/CHECKLIST.md#A1 · out: PRODUCT.md
      - [ ] W: A2 资源加载 · src: migrating/CHECKLIST.md#A2 · out: PRODUCT.md
      - [ ] W: A3 音频解锁 · src: migrating/CHECKLIST.md#A3 · out: PRODUCT.md
      - [ ] W: A4 首启/存档检测 · src: migrating/CHECKLIST.md#A4 · out: USECASE.md
      - [ ] W: A5 错误/不支持浏览器 · src: migrating/CHECKLIST.md#A5 · out: PRODUCT.md
      - [ ] W: A6 标题/Logo/fan 声明 · src: migrating/CHECKLIST.md#A6 · out: PRODUCT.md
    - [ ] **Shell Domain Manager** — 不设计 · dep: Boot
      - [ ] W: B1 标题画面
      - [ ] W: B2 主菜单
      - [ ] W: B3 玩家/座位入口
      - [ ] W: B4 设置
      - [ ] W: B5 帮助/规则/词汇/Codex
      - [ ] W: B6 制作名单/许可/fan 声明
      - [ ] W: B7 退出/返回/保存确认
      - [ ] W: B8 语言/本地化
      - [ ] W: B9 首次启动引导
    - [ ] **Setup Domain Manager** — 不设计 · dep: Shell
      - [ ] W: C1 模式选择
      - [ ] W: C2 人数/队伍/座位
      - [ ] W: C3 AI 配置
      - [ ] W: C4 角色选择
      - [ ] W: C5 地图选择
      - [ ] W: C6 档位/难度/规则
      - [ ] W: C7 种子
      - [ ] W: C8 房规
      - [ ] W: C9 开始/返回/摘要
      - [ ] W: C10 继续/读档
    - [ ] **Modes Domain Manager** — 不设计
      - [ ] W: D1 本地热座
      - [ ] W: D2 单人对 AI
      - [ ] W: D3 战役/剧情
      - [ ] W: D4 挑战/剧本
      - [ ] W: D5 每日挑战
      - [ ] W: D6 种子局
      - [ ] W: D7 练习/教学
      - [ ] W: D8 沙盒/自由局
      - [ ] W: D9 长局/无尽
      - [ ] W: D10 房规模式入口
      - [ ] W: D11 观战/回放
      - [ ] W: D12 本地合作/团队
      - [ ] W: D13 本地加入/离开
    - [ ] **Narrative Domain Manager** — 不设计
      - [ ] W: E1 Prologue/开场视频
      - [ ] W: E2 标题演出/Attract mode
      - [ ] W: E3 角色介绍
      - [ ] W: E4 地图开场
      - [ ] W: E5 教学/教练标记
      - [ ] W: E6 对话/过场
      - [ ] W: E7 加载提示/Lore
      - [ ] W: E8 跳过/回看/字幕
      - [ ] W: E9 战役 briefing/目标
      - [ ] W: E10 结局/Epilogue
    - [ ] **Runtime Domain Manager** — 不设计
      - [ ] W: F1 棋盘/UI
      - [ ] W: F2 回合/阶段
      - [ ] W: F3 骰子/移动/方向
      - [ ] W: F4 买地/建造/升级/合成
      - [ ] W: F5 卡/手牌/响应/合成
      - [ ] W: F6 状态/神仙/NPC
      - [ ] W: F7 银行/股票/乐透/物价
      - [ ] W: F8 地图机制
      - [ ] W: F9 AI 回合
      - [ ] W: F10 暂停/菜单/恢复
      - [ ] W: F11 局内存档/读档/检查点
      - [ ] W: F12 局内设置/无障碍
      - [ ] W: F13 错误恢复
      - [ ] W: F14 热座交接/隐私
      - [ ] W: F15 观战
      - [ ] W: F16 回放/复盘
      - [ ] W: F17 历史/日志
      - [ ] W: F18 提示/图鉴链接
      - [ ] W: F19 回合节奏/计时
      - [ ] W: F20 速度/自动播放/跳过
    - [ ] **Postgame Domain Manager** — 不设计
      - [ ] W: G1 结果/赢家
      - [ ] W: G2 统计/复盘
      - [ ] W: G3 奖励/解锁
      - [ ] W: G4 成就
      - [ ] W: G5 画廊/图鉴解锁
      - [ ] W: G6 再来一局
      - [ ] W: G7 制作名单
      - [ ] W: G8 结局/Epilogue
      - [ ] W: G9 分享/导出
      - [ ] W: G10 继续战役
    - [ ] **Meta Domain Manager** — 不设计
      - [ ] W: H1 成就
      - [ ] W: H2 解锁树
      - [ ] W: H3 收藏
      - [ ] W: H4 画廊
      - [ ] W: H5 Codex/图鉴
      - [ ] W: H6 档案/统计
      - [ ] W: H7 战役进度
      - [ ] W: H8 每日/种子历史
      - [ ] W: H9 挑战列表
      - [ ] W: H10 本地排行榜/记录
      - [ ] W: H11 回放库
      - [ ] W: H12 New Game+
      - [ ] W: H13 存档槽
      - [ ] W: H14 设置/档案持久化
    - [ ] **UGC Domain Manager** — 不设计
      - [ ] W: I1 地图编辑器
      - [ ] W: I2 剧本/规则编辑器
      - [ ] W: I3 AI 脚本
      - [ ] W: I4 本地 mod 导入/导出
      - [ ] W: I5 自定义内容
      - [ ] W: I6 分享码
      - [ ] W: I7 验证/错误处理
      - [ ] W: I8 编辑器教学
      - [ ] W: I9 内容浏览器
      - [ ] W: I10 本地 mod 加载
    - [ ] **Persistence Domain Manager** — 不设计
      - [ ] W: J1 存档/自动存档/多槽
      - [ ] W: J2 继续/刷新/关闭
      - [ ] W: J3 设置持久化
      - [ ] W: J4 输入
      - [ ] W: J5 音频系统
      - [ ] W: J6 无障碍
      - [ ] W: J7 性能
      - [ ] W: J8 浏览器生命周期
      - [ ] W: J9 多标签/存储冲突
      - [ ] W: J10 存储配额/损坏/导入导出
      - [ ] W: J11 兼容性
      - [ ] W: J12 本地诊断
      - [ ] W: J13 隐私/安全
    - [ ] **Content supplements Domain Manager** — 不设计
      - [ ] W: K18 UI 内容
      - [ ] W: K19 音频内容
      - [ ] W: K20 叙事内容
      - [ ] W: K21 教学/帮助内容
      - [ ] W: K22 成就/解锁/挑战内容
      - [ ] W: K23 编辑器/Mod 内容
      - [ ] W: K24 覆盖审计
    - [ ] **Packaging Domain Manager** — 不设计 · dep: Runtime/Meta
      - [ ] W: L1 单文件/静态构建
      - [ ] W: L2 GitHub
      - [ ] W: L3 Bilibili 视频
      - [ ] W: L4 Bilibili 静态站
      - [ ] W: L5 README
      - [ ] W: L6 离线
      - [ ] W: L7 PWA

  - [ ] **W6 集成阶段** — Phase Manager · dep: W1–W5 · Balance values 可先于 Integration · serial: Integration
    - [ ] M: Balance values · dep: W3/W4
    - [ ] M: name/role/effect signature 去重
    - [ ] M: charm/motif 去重
    - [ ] M: 跨域引用
    - [ ] M: 覆盖审计

  - [ ] **W7 冻结阶段** — Meta Manager · dep: W6 · serial
    - [ ] M: 所有 element 有家
    - [ ] M: 无重复/孤儿/悬空
    - [ ] M: 才谈 v1/vN/实现


## 路线修订

### 2026-11-02 · W0 从"写四份契约"收回到"META 盘点"

- **原来认为**：W0 要在 `docs/META.md` 里写四份契约——类型/家/唯一键、ID/name/role slot/effect signature、依赖/phase gate、并行/唯一性/消费。
- **事实**：META 的职责就是"设计要考虑的点 + 每个点写进哪个文件"；类型清单和家 META 本来就有。把契约写进去，产出 388 行、与已有清单重复，还把过程规则（并行、门、消费）塞进了设计清单。META 被撑成了工程契约，反而看不清"要考虑什么"。
- **改变**：META 只留点清单与家；过程规则（依赖、门、并行、唯一性、消费）归 `MILESTONE.md`；元素身份规则（id/name/role slot/effect signature）归 `REQUIREMENT/content-rules.md`，由 T6/K16 写；W0 只剩一件事——盘点 META，补齐/合并类型与家，不新增章节。
- **代价**：元素身份规则在 W1 的 T6 之前不存在；W2–W4 的枚举本来就 dep W1，不受影响。
- **删掉**：W0 的四个契约节点，以及写进 META 的 388 行契约。
