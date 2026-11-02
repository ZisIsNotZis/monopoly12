# META

> 本项目**唯一**的 meta 文件。新会话先读这里。
>
> 旧设计文档全部在 `docs/migrating/`，是待消费的旧笔记，不是规范，也不是迁移系统。设计时按正常波次读它、重写它、消费它；源文件空了才删。

## 状态

- 当前阶段：**全量设计**。不写代码、不建原型、不做实现、不切 v1/vN。
- 这里说“做”一律指“写设计文档”。
- 实现、测试、构建、发布：设计冻结后再谈。
- 项目：fan、非商业、LGPL、单页浏览器、本地多人、SVG、极简但不少声音；触达只有 GitHub + Bilibili。

## 唯一布局

```text
docs/
  META.md                 # 唯一 meta
  migrating/              # 旧设计/旧 meta，待消费；不是规范
    INDEX.md
    CHECKLIST.md
    ROADMAP.md
    STAGING.md
    PROBLEM.md
    GOAL.md
    USECASE.md
    PRODUCT.md
    AGENTS.md
    REQUIREMENT/
      ...
```

- `docs/META.md` 是唯一长期 meta。
- `docs/migrating/` 里的文件可以被读、被拆分、被消费、被删除；未消费完就保留。
- 迁移结束后 `docs/migrating/` 应清空并删除。
- 根目录不再保留本地 `AGENTS.md`；其规则已并入本文件。

## 设计范围（A–O）

这是从打开 URL 到关闭的全部游戏内范围；细节按波次写进 canonical 文档，不在这里重复。

- **A 入口/Boot**：首帧、加载、音频解锁、首启、存档检测、错误/不支持浏览器、标题/fan 声明。
- **B Shell/菜单**：标题、主菜单、设置、帮助/规则/Codex、Credits、退出、语言、首次引导。
- **C 会话设置**：模式、人数/队伍/座位、AI、角色、地图、档位、种子、房规、开始、读档。
- **D 模式**：单人对 AI、热座、团队、战役、挑战、每日、种子、练习、沙盒、观战、加入/离开。
- **E 叙事/开场**：Prologue/开场视频、标题演出、角色/地图介绍、教学、对话/过场、加载 Lore、结局、跳过/回看。
- **F 运行**：棋盘/回合/移动/买建/卡/状态/银行/地图/AI、暂停、存档、设置、错误恢复、观战、回放、日志、速度。
- **G 结算**：结果、统计/复盘、奖励、成就、画廊、再来、Credits、结局、分享、继续战役。
- **H 元进度**：成就、解锁、收藏、画廊、Codex、统计、战役进度、每日/种子历史、挑战、本地排行榜、回放库、New Game+、存档槽。
- **I 创作/UGC**：地图编辑器、剧本编辑器、AI 脚本、本地 mod、自定义内容、分享码、验证、教程。
- **J 持久化/系统**：存档/自动存档、刷新/关闭、设置、输入、音频、无障碍、性能、tab 生命周期、多标签、存储损坏、兼容性、诊断、隐私。
- **K 内容**：世界、角色、卡、地图、建筑、路面、设施、地面、事件、随机事件、占卜、神仙、载具、状态、NPC、效果库、关系。
- **L 包装/触达**：单文件/静态、GitHub、Bilibili 视频/静态站、README、离线、PWA。
- **M Out**：商业发行/商店/广告/在线/后端/账号/年龄分级/团队/DLC/客服等。
- **N Production-deferred**：3D、完整 OST/全语音、本地化/完整 WCAG/移动端、性能/构建/发布、v1 切片。
- **O 质量**：乐趣门、平衡模型、可读性、无障碍、存档完整性、引用/链接检查、兼容性、playtest。

## 内容类型与目标

当前 `migrating/REQUIREMENT/` 里每个类型有 **YAML 数据 + 类型 MD + generated MD**，三份重复。**不必要**。

目标 canonical：

```text
docs/REQUIREMENT/
  engine.md          # 规则
  design.md          # 设计方法/判据/档位
  world.md           # 世界/势力/历史/命名
  balance.md         # 力量带/费用/克制/经济/公平
  cards-rules.md     # 卡牌系统
  content-rules.md   # 内容类型/字段/魅力/覆盖/唯一性
  content/
    characters.yaml
    cards.yaml
    maps.yaml
    buildings.yaml
    roads.yaml
    places.yaml
    grounds.yaml
    events.yaml
    random-events.yaml
    divination-conditions.yaml
    divination-effects.yaml
    gods.yaml
    vehicles.yaml
    status.yaml
    effects.yaml
    lists.yaml
```

- 每个类型只保留 **一份 YAML 数据**；类型设计说明合并进 `content-rules.md`/`design.md`，不再一类一个 MD。
- `generated/*.md` 是派生视图，不常驻；需要时生成，不作为事实源。
- 旧类型 MD、旧 generated、旧 meta 全部在 `migrating/`，消费后删除。
- 目标文件数从“每类型 3 份”降到“每类型 1 份 + 少量共享设计文档”。

## 唯一性

- 同类型 `name` 唯一；`type:id` 唯一。
- 每个角色/地图/设施有一个 **role slot**（银行、道路局、边陲、赌徒、收租婆……），不能两个条目占同一个主角色位。
- **effect signature** = 动词 + 目标 + 条件 + 量级带 + 时机；相同签名默认重复，除非有不同代价/上下文/魅力并写清差异。
- **charm profile** 不要求唯一，但主要角色/地图不能五层全撞；相似就合并/做变体/丢弃。
- 3D 距离只是迁移后的机械复查，不替代设计判断。
- 不建 YAML 台账、不写脚本；唯一性说明写在对应设计文档/评审里。

## 旧文档怎么消费

`migrating/` 是旧笔记，不是规范，也不是迁移系统。

1. 按正常设计波次写 canonical 文档。
2. 写到某个主题，读 `migrating/` 里对应的旧文件。
3. 重写、刷新、重排、合并、拆分、增补；不是复制。
4. 旧文件里已经被新文档吸收的 section 删掉；没吸收的留着。
5. 旧文件空了才删；git 历史保留。
6. 删除/丢弃必须有理由；不能静默丢信息。
7. 不建 `MIGRATION.md`、不建迁移台账、不设 dedicated worker。

## 波次

- **W0 根基**：世界、设计判据、经济/力量带、内容类型/唯一性规则。
- **W1 舞台**：地图、地点、设施、地面。
- **W2 主体**：角色、建筑、路面、卡。
- **W3 事件/超自然**：事件、随机事件、神仙、占卜、状态、载具。
- **W4 体验/模式**：页面生命周期、模式、叙事交付、元进度、编辑器/UGC、持久化。
- **W5 平衡/集成**：费用/力量/克制/经济、重复审计、跨域一致性。
- **W6 冻结**：所有设计项有家；才谈实现。

并行：不同目标文件、依赖已稳 → 可并行；同一目标文件同一时间一个 writer；根基未稳不写依赖正文。没有专用迁移角色；就是正常设计管理。

## 当前状态

- 旧文档已全部移入 `docs/migrating/`。
- `docs/META.md` 是唯一 meta。
- 尚未开始内容迁移/重写。
- 下一步：按 W0 开始读旧文档、写 canonical；每消费一块就删旧块，旧文件空了才删文件。
