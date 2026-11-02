# META

> 本项目**唯一**的 meta 文件。新会话先读这里。
>
> 旧设计文档全部在 `docs/migrating/`，是待消费的旧笔记，不是规范，也不是迁移系统。设计时按正常波次读它、重写它、消费它；源文件空了才删。

## 信息审计（当前）

- 旧 meta 全文已全部嵌入本文件，逐字校验通过：
  - `migrating/INDEX.md` 114 行
  - `migrating/CHECKLIST.md` 263 行
  - `migrating/ROADMAP.md` 167 行
  - `migrating/AGENTS.md` 64 行
  - `migrating/REQUIREMENT/content.md` 350 行
- 旧设计文档 57 个文件全部在 `docs/migrating/`；没有删除任何一个。
- `docs/migrating/STAGING.md` 是空收件箱，没有内容可丢。

**当前问题不是“旧信息缺失”，是“meta 还不是 SSOT”：**

- 本文件同时有摘要和旧全文，内容重复；尚未去重。
- 旧全文里的路径仍写成 `docs/REQUIREMENT/...`、`docs/INDEX.md` 等，实际已移到 `docs/migrating/...`。
- canonical 还没有建立：`REQUIREMENT/balance.md`、`IMPLEMENTATION.md`、`README.md`、canonical content 都未写。
- 没有开始 W0，也没有迁移任何内容。

## 旧路径映射

- `docs/INDEX.md` → `docs/migrating/INDEX.md`
- `docs/CHECKLIST.md` → `docs/migrating/CHECKLIST.md`
- `docs/ROADMAP.md` → `docs/migrating/ROADMAP.md`
- `docs/STAGING.md` → `docs/migrating/STAGING.md`
- `docs/PROBLEM.md` → `docs/migrating/PROBLEM.md`
- `docs/GOAL.md` → `docs/migrating/GOAL.md`
- `docs/USECASE.md` → `docs/migrating/USECASE.md`
- `docs/PRODUCT.md` → `docs/migrating/PRODUCT.md`
- `docs/REQUIREMENT/*` → `docs/migrating/REQUIREMENT/*`
- 本地 `AGENTS.md` → `docs/migrating/AGENTS.md`（规则已并入本文件）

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


---

# 恢复的旧 meta 全文

> 这一节是恢复用：先保证没有信息丢失，再谈去重。内容文档仍全部在 `migrating/`，没有开始 W0。

## 旧 INDEX 全文

> 来源：`docs/migrating/INDEX.md`。全文保留，未删减。

# 文档地图

> 语义命名，不按 `0~9` 软件工程链编号。链的问题仍保留：问题 → 目标 → 需求 → 用例 → 产品 → 实现；路线/收件箱横切。全局规则见仓库根 `AGENTS.md`。
>
> 本文件是文档布局和覆盖矩阵的 SSOT。新增、移动、删除文档先改这里。全量设计待办见 `CHECKLIST.md`。
>
> 当前阶段只写设计文档：不写代码、不建原型、不做实现。

## 阅读顺序

1. `STAGING.md`：收件箱。醒来先清空。
2. `ROADMAP.md`：范围、非目标、设计阶段、触达。
3. `CHECKLIST.md`：从 Boot 到关闭的全量设计开工表。
4. `GOAL.md`：产品是什么、优先级、边界。
5. `PROBLEM.md`：为什么玩、谁玩、承诺。
6. `REQUIREMENT/`：规则、设计方法、内容模型、世界、平衡、数据。
7. `USECASE.md`：玩家实际怎么走。
8. `PRODUCT.md`：页面内体验。
9. `IMPLEMENTATION.md`：单页/单文件、存档、测试（待写）。
10. `README.md`：公开首屏（待写）。

## 文档职责

| 文档 | 拥有什么 | 不拥有什么 |
|---|---|---|
| `STAGING.md` | 还没归档的笔记 | 任何长期事实 |
| `ROADMAP.md` | 范围、非目标、设计阶段、触达预算、决策日志 | 具体规则/内容数值 |
| `CHECKLIST.md` | 从 Boot 到关闭的全量设计清单、当前进度、Out/Prod-deferred | 具体设计正文 |
| `PROBLEM.md` | 痛点、受众、为什么玩、承诺、玩家动机 | 功能/规则 |
| `GOAL.md` | 产品形状、优先级、边界 | 实现/内容清单 |
| `REQUIREMENT/engine.md` | 状态机、动词、结算顺序 | 体验/美术 |
| `REQUIREMENT/design.md` | 设计公理、判据、档位、决策方法 | 具体内容数值 |
| `REQUIREMENT/content.md` | 内容模型、类型登记、魅力/叙事/规则字段、覆盖矩阵、隐藏设定 | 页面体验 |
| `REQUIREMENT/cards-rules.md` | 卡牌系统 | 单卡数值（在 YAML） |
| `REQUIREMENT/balance.md`（待建） | 力量带、费用曲线、克制、经济、公平 | 单条内容的效果 |
| `REQUIREMENT/world.md` | 世界、阵营、历史、语气、命名、canon | 规则/数值 |
| `REQUIREMENT/*.yaml` | 实体记录：规则/叙事/魅力/平衡/来源 | 体验原则 |
| `USECASE.md` | 玩家旅程、派对、教学、失败/再来 | 界面细节 |
| `PRODUCT.md` | 页面内体验：界面、审美、派对、魅力、身份、叙事交付、公平感 | 规则结算/实现 |
| `IMPLEMENTATION.md`（待建） | 架构、单文件构建、存档、确定性、测试、性能 | 设计意图 |
| `README.md`（待写） | 公开首屏、fan 声明、怎么跑 | 内部设计细节 |

## 大清单覆盖矩阵

状态：`有家` = 已有文档/章节；`待补` = 家已定、章节待写；`待建` = 文件待建；`rejected` = 明确不做（out），写在 `ROADMAP.md`；`deferred` = 单页可做，设计冻结后再决定；`design target` = 全量设计库存，不是 v1。

| 视角/线 | 它回答 | 家 | 状态 |
|---|---|---|---|
| 为什么做/痛点/受众 | 为什么玩、谁玩、承诺 | `PROBLEM.md` + `GOAL.md` + `README` | 有家/待补 |
| 开发路线/范围/里程碑 | 先做什么、不做什么 | `ROADMAP.md` | 有家 |
| 玩法/回合/胜负 | 一局怎么走 | `REQUIREMENT/engine.md` + `USECASE.md` | 有家 |
| 棋盘/块/内容类型/合成 | 世界里有什么、怎么归约 | `REQUIREMENT/design.md`、`REQUIREMENT/engine.md`、`REQUIREMENT/content.md`、`REQUIREMENT/cards-rules.md` | 有家 |
| 世界/阵营/历史/命名 | 这是哪里、为什么叫这个 | `REQUIREMENT/world.md` + 实体 `canon` | 有家/待补 |
| 角色/技能/关系/背景 | 这是谁、技能为什么长这样 | `REQUIREMENT/characters.*` + 实体 `canon` | 有家/待补 |
| 隐藏设定/线索/发现 | 背景暗示的机制 | `REQUIREMENT/content.md` 隐藏设定 | 有家 |
| 吸引/为什么点进来 | 第一眼/前 30 秒承诺 | `PROBLEM.md` + `GOAL.md` + `README` + `PRODUCT.md` | 有家/待补 |
| 魅力/依恋/粉丝 | 为什么想选它，哪怕不强 | 实体 `charm` + `PRODUCT.md` 魅力节 | 有家/待补 |
| 二创/同人 | 玩家为什么愿意画/写/讨论 | `REQUIREMENT/content.md` 二创 + `REQUIREMENT/world.md` | 有家/待补 |
| 身份/自我表达 | 玩家在说自己是什么人 | `PRODUCT.md` 身份节 + `USECASE.md` 选角 + `charm.identity` | 有家/待补 |
| 难度/复杂度/档位 | 要理解多少 | `REQUIREMENT/design.md` + 实体 `tier`/`complexity` | 有家/待补 |
| 学习曲线/教学 | 怎么学会而不吓跑 | `USECASE.md` + `PRODUCT.md` + 实体 `learning_gate` | 有家/待补 |
| 额外空间/掌握 | 学会后还有什么 | `REQUIREMENT/design.md` + `REQUIREMENT/balance.md` + 实体 `mastery` | 有家/待建 |
| 权力/平衡/克制 | 什么强、什么被克制 | `REQUIREMENT/balance.md` + 实体 `balance` | 待建/待补 |
| 经济/物价/股票/乐透 | 钱从哪来、到哪去 | `REQUIREMENT/balance.md` + `REQUIREMENT/engine.md` | 待建/有家 |
| 随机性/公平/追赶 | 输得服不服 | `REQUIREMENT/design.md` + `REQUIREMENT/balance.md` + `PRODUCT.md` 公平节 | 有家/待补 |
| 社交/派对/谈判/kingmaking | 一桌人怎么互相作用 | `REQUIREMENT/design.md` + `USECASE.md` 派对 + `PRODUCT.md` 派对 | 有家/待补 |
| 淘汰/等待/观战 | 出局的人干什么 | `USECASE.md` + `PRODUCT.md` | 有家/待补 |
| 游戏体验/手感/音效/动效 | 轻量还是爽、多少反馈才够 | `PRODUCT.md` + `IMPLEMENTATION.md` | 有家/待建 |
| 音频地板：SFX/氛围 loop/角色 voice identity | 动作反馈、气氛、角色存在感 | `PRODUCT.md` 音效/语音 + `IMPLEMENTATION.md` | 待补/待建 |
| 美术/SVG/审美 | 好不好看、有没有辨识度 | `PRODUCT.md` 视觉/地图体验 + `IMPLEMENTATION.md` | 有家/待补 |
| 无障碍/可读性 | 色盲/键盘/字幕/减少动态 | `PRODUCT.md` 无障碍 + `IMPLEMENTATION.md` | 有家/待补 |
| 页面/单页/存档/刷新 | 一个页面能不能玩 | `PRODUCT.md` + `USECASE.md` + `IMPLEMENTATION.md` | 有家/待建 |
| AI 座位/决策/不作弊 | AI 怎么像玩家、怎么公平 | `PRODUCT.md` AI + `USECASE.md` AI + `IMPLEMENTATION.md` | 有家/待建 |
| 叙事交付/图鉴/发现 | 玩家在哪遇到世界 | `PRODUCT.md` + `USECASE.md` + `REQUIREMENT/world.md` | 有家/待补 |
| 内容量/覆盖/管线 | 够不够、怎么产 | `REQUIREMENT/content.md` + `ROADMAP.md` + `tools/` | 有家 |
| 工艺/稳定/测试/模拟 | 会不会崩、平不平衡 | `IMPLEMENTATION.md` + `tools/` + `ROADMAP.md` | 待建/有家 |
| 触达/GitHub/Bilibili/单文件 | 陌生人能不能打开 | `ROADMAP.md` + `IMPLEMENTATION.md` + `README` | 有家/待建 |
| IP/法务/许可 | 能不能公开用 | `ROADMAP.md` IP 姿态 | 有家 |
| 玩家心理/动机 | 自主/胜任/归属/损失厌恶 | `PROBLEM.md` + `PRODUCT.md` | 有家/待补 |
| 元设计/递归 | 怎么设计“怎么设计” | `REQUIREMENT/design.md` | 有家 |
| 战役/成就/每日挑战/额外模式/皮肤/收藏/本地排行榜/回放/观战 | 内容扩展 | `ROADMAP.md` Deferred | deferred |
| 更多 AI 性格/难度微调 | AI 扩展 | `PRODUCT.md` + `ROADMAP.md` Deferred | deferred |
| 全量内容库存 | 15 图/25 角色×3/103 卡…… | `ROADMAP.md` 全量设计库存 | design target |
| 商业发行/商店/定价/Demo/媒体/publisher | 卖游戏 | `ROADMAP.md` 明确不做 | rejected |
| 广告/付费推广/KOL/analytics/社区运营/发布列车 | 营销/运营 | `ROADMAP.md` 明确不做 | rejected |
| 在线/后端/账号/云存档/排行榜/遥测/A-B/live ops | 在线服务 | `ROADMAP.md` 明确不做 | rejected |
| 3D/建模/粒子/骨骼/立绘/复杂插画 | 高成本表现 | `ROADMAP.md` Deferred | deferred |
| 全语音/完整 OST/过场/动态音乐分层/录音室配音 | 高成本表现 | `ROADMAP.md` Deferred | deferred |
| 插件/mod API/地图编辑器/本地 mod 导入导出 | 平台化 | `ROADMAP.md` Deferred | deferred |
| 发布周期/DLC/续作计划 | 发布运营 | `ROADMAP.md` 明确不做 | rejected |
| 年龄分级/EULA/隐私政策 | 发行合规 | `ROADMAP.md` 明确不做（fan 声明除外） | rejected |
| 团队/排期/预算/外包 | 制作规模 | `ROADMAP.md` 明确不做 | rejected |
| 社区/粉丝运营/官方二创 | 运营粉丝 | `ROADMAP.md` 明确不做 | rejected |

## 明确不做

见 `ROADMAP.md` 的 **“Out”** 与 **“Deferred”**。覆盖矩阵里标 `rejected` 的项必须能在 Out 找到；`deferred` 的项必须能在 Deferred 找到；找不到就是文档缺陷。

## 待补/待建

- `REQUIREMENT/balance.md`：力量带、费用曲线、克制、经济、公平。
- `IMPLEMENTATION.md`：单页/单文件、存档、确定性、测试、性能。
- `README.md`：公开首屏、fan 声明、怎么跑。
- `REQUIREMENT/content.md`：把 YAML 迁到 `canon/charm/presentation/mastery/balance` 字段。
- `REQUIREMENT/*.yaml`：内容对齐（Gate C）。

## 检查

- 引用/效果：`python3 tools/check_effects.py`
- 三维距离：`python3 tools/distance.py`
- 链接：`python3 tools/check_links.py`
- 渲染：`python3 tools/render_and_strip.py`（生成物与源一致）

“可以放心说 go”的标准：这个矩阵没有空白；每个 `待补/待建` 都变成有内容的章节；每个 `rejected`/`deferred` 都能在 `ROADMAP.md` 找到；同一事实只有一个家。


## 旧 CHECKLIST 全文

> 来源：`docs/migrating/CHECKLIST.md`。全文保留，未删减。

# 全量设计检查清单

> **用途：** 这是从“双击/打开 URL”到“关闭页面”的完整游戏内清单，也是新会话的开工表。状态：`[x]` 已有完整设计；`[~]` 有初稿/部分；`[ ]` 未设计；`[OUT]` 不做；`[PROD]` 设计冻结后再做。
>
> 范围：单页前端、本地多人、无后端；触达只有 GitHub + Bilibili。**Out 不在游戏内**；`PROD` 是生产深度，不是设计缺失。已有机制不重做，只补缺口。
>
> **当前阶段只产出设计文档：不写代码、不建原型、不做实现。** 本表的“做/完成”一律指“设计写完整”。

## 0. 使用方式

1. 先读 `INDEX.md` 找文档，再读本表找当前阶段。
2. 每项落到具体文档/章节；没有家的先改 `REQUIREMENT/content.md` 的类型登记，不新建平行文件。
3. `[~]` 要写清“已有哪部分、缺哪部分”，不能只标半勾。
4. `[OUT]` 必须能在 `ROADMAP.md` 的 Out 找到；`[PROD]` 必须能在 Production-deferred 找到。
5. 完成一项后更新本表 + `INDEX.md` 状态 + 决策日志（如需要）。

## A. 入口 / Boot（打开 URL → 首帧）

- [x] A1 **URL/首帧**：静态页直接打开；无白屏；首帧有标题/加载反馈。→ `PRODUCT` 形态/页面。
- [x] A2 **资源加载**：SVG/音频/字体加载状态；失败回退；不请求外部资源。→ `IMPLEMENTATION`（PROD）。
- [x] A3 **音频解锁**：浏览器自动播放限制；点击后解锁；静音也能玩。→ `PRODUCT` 音频。
- [x] A4 **首次运行/存档检测**：新局/继续/损坏存档提示；localStorage 不可用降级。→ `USECASE` 存档。
- [x] A5 **错误/不支持浏览器**：明确提示，不静默失败。→ `PRODUCT` 页面。
- [x] A6 **标题/Logo/fan 声明**：标题画面、非官方 fan 声明、LICENSE 入口。→ `PRODUCT`/`README`。

## B. Shell / 菜单（页面外壳）

- [x] B1 **标题画面**：开始、继续、设置、制作名单、退出；不要一上来就是棋盘。→ `PRODUCT` 页面。
- [x] B2 **主菜单**：单人/本地多人/战役/挑战/每日/种子/练习/沙盒/收藏/画廊/成就/设置/帮助/制作名单。→ `PRODUCT`/`USECASE`。
- [x] B3 **玩家/座位入口**：本地玩家名、队伍、人/AI、AI 性格。→ `USECASE` 选局。
- [x] B4 **设置**：音频、画面、操作、无障碍、数据（存档/清档）、语言。→ `PRODUCT`/`IMPLEMENTATION`。
- [x] B5 **帮助/规则/词汇/Codex**：可搜索的规则、关键词、角色/卡/地图图鉴入口。→ `PRODUCT`/`USECASE`。
- [x] B6 **制作名单/许可/fan 声明**：LGPL、素材许可、角色权利声明。→ `README`/`PRODUCT`。
- [x] B7 **退出/返回**：确认、保存、回到标题；浏览器关闭不丢局。→ `USECASE`/`IMPLEMENTATION`。
- [~] B8 **语言**：中文默认；本地化 [PROD]；文本不写死。→ `PRODUCT`。
- [x] B9 **首次启动引导**：fan 声明、音频解锁、基础设置、直接开一局。→ `USECASE` 教学。

## C. 会话设置（开局前）

- [x] C1 **模式选择**：单人对 AI、本地热座、战役、挑战、每日、种子、练习、沙盒、观战/回放。→ `USECASE`/`PRODUCT`。
- [x] C2 **人数/队伍/座位**：2–4 人；队伍；人/AI。→ `USECASE` 已有。
- [x] C3 **AI 配置**：性格（稳/贪/搅）、深度、是否观战。→ `PRODUCT` AI 已有部分。
- [x] C4 **角色选择**：低/中/高版本、技能、魅力钩子、解锁状态。→ `USECASE`/`PRODUCT`。
- [x] C5 **地图选择**：五带、缩略图、签名机制、第一圈、解锁。→ `USECASE`/`PRODUCT`。
- [x] C6 **档位/难度/规则**：萌新…终末；公开/隐藏手牌；短局/长局。→ `USECASE`/`PRODUCT`。
- [x] C7 **种子**：随机/手输/分享码；显示 seed；同 seed 可复现。→ `USECASE`/`IMPLEMENTATION`。
- [x] C8 **自定规则/房规**：开关（无股票、无神仙、固定地图等）；不破坏引擎归约。→ `PRODUCT`/`USECASE`。
- [x] C9 **开始/返回/确认**：设置摘要、开始、返回。→ `USECASE`。
- [x] C10 **继续/读档**：最近存档、选择存档、自动存档。→ `USECASE`/`IMPLEMENTATION`。

## D. 模式（可玩的形态）

- [x] D1 **本地热座**：2–4 人、同一屏幕。→ `USECASE` 已有。
- [x] D2 **单人对 AI**：至少 1 个 AI 座位。→ `USECASE` 已有。
- [x] D3 **战役/剧情模式**：一串有叙事/目标的关卡；进度、解锁、结局。→ `PRODUCT`/`USECASE`/`world`。
- [x] D4 **挑战/剧本模式**：固定局面/限制/目标；不计入普通平衡。→ `PRODUCT`/`USECASE`。
- [x] D5 **每日挑战**：按日期 seed；本地记录；不用服务器。→ `PRODUCT`/`USECASE`。
- [x] D6 **种子局**：分享 seed/规则；同 seed 同局。→ `PRODUCT`/`USECASE`。
- [x] D7 **练习/教学**：已有教学/档位弧线；缺“练习模式/可撤回/提示”。→ `PRODUCT`/`USECASE`。
- [x] D8 **沙盒/自由局**：全内容/无胜负/测试用；可开关。→ `PRODUCT`/`USECASE`。
- [x] D9 **长局/无尽**：可选长局/继续；默认短局。→ `PRODUCT`/`USECASE`。
- [x] D10 **房规/自定规则**：见 C8；模式层只做入口。→ `PRODUCT`/`USECASE`。
- [x] D11 **观战/回放**：观战全手牌；回放/复盘；不能偷看隐藏信息。→ `USECASE`/`IMPLEMENTATION`。
- [x] D12 **本地合作/团队**：已有队伍规则；缺合作目标/共享胜利的体验。→ `USECASE`/`PRODUCT`。
- [x] D13 **本地加入/离开**：中途加入/离开、AI 接管、空位、保存。→ `USECASE`/`PRODUCT`。

## E. 叙事/开场（Pre-game）

- [x] E1 **Prologue/开场视频（scripted）**：本地视频或 SVG/CSS 动画；可跳过；字幕；不请求外部。→ `PRODUCT`/`world`/`IMPLEMENTATION`。
- [~] E2 **标题演出/Attract mode**：标题画面循环演示/氛围；可跳过。→ `PRODUCT`。
- [~] E3 **角色介绍**：选角时一句话/小段台词/关系；不写论文。→ `PRODUCT`/`USECASE`。
- [~] E4 **地图开场**：这一带的人靠什么活、怕什么、第一圈会发生什么。→ `PRODUCT`/`world`。
- [~] E5 **教学/教练标记**：已有 60 秒第一回合；缺分步/跳过/重看。→ `PRODUCT`/`USECASE`。
- [~] E6 **对话/过场**：事件/角色对话/剧情演出；可跳过；不阻塞多人。→ `PRODUCT`/`world`。
- [~] E7 **加载提示/Lore**：加载时的世界小知识；不重复。→ `PRODUCT`/`world`。
- [x] E8 **跳过/回看/字幕**：所有演出可跳过、可回看；静音可读。→ `PRODUCT`。
- [~] E9 **战役 briefing/目标**：每关的目标/限制/叙事。→ `PRODUCT`/`USECASE`。
- [~] E10 **结局/Epilogue**：胜利/失败/战役结局；进画廊。→ `PRODUCT`/`world`。

## F. 游戏运行（In-game runtime）

- [x] F1 **棋盘/UI**：棋盘语法、HUD、抽屉、手牌。→ `PRODUCT` 已有。
- [x] F2 **回合/阶段**：开始/行动/掷骰/移动/结算/结束。→ `REQUIREMENT/engine`、`USECASE`。
- [x] F3 **骰子/移动/方向**：动量、换位、撞墙、方向。→ `REQUIREMENT/engine`、`USECASE`。
- [x] F4 **买地/建造/升级/合成**：四邻、整栋、配方、合成。→ `REQUIREMENT/engine`、`USECASE`。
- [x] F5 **卡/手牌/响应/合成**：抽/弃/目标/响应/负面配方。→ `USECASE` 已有。
- [x] F6 **状态/神仙/NPC**：三槽、附身、NPC 移动。→ `USECASE` 已有。
- [x] F7 **银行/股票/乐透/物价**：现金/存款、交易、开奖、指数。→ `USECASE` 已有。
- [x] F8 **地图机制**：15 图签名机制/地图时钟。→ `PRODUCT`/`USECASE` 已有。
- [x] F9 **AI 回合**：性格、深度、节奏、不作弊。→ `PRODUCT` AI 已有。
- [x] F10 **暂停/菜单/恢复**：Esc 暂停；继续/设置/保存/退出；多人暂停规则。→ `PRODUCT`/`USECASE`。
- [x] F11 **局内存档/读档/检查点**：自动存档、手动存档、继续。→ `USECASE`/`IMPLEMENTATION`。
- [x] F12 **局内设置/无障碍**：音量、速度、减少动态、字幕、键位。→ `PRODUCT`/`IMPLEMENTATION`。
- [x] F13 **错误恢复**：非法状态、存档损坏、资源失败、刷新恢复；不锁死。→ `IMPLEMENTATION`。
- [x] F14 **热座交接/隐私**：换人遮罩、隐藏手牌/响应。→ `PRODUCT`/`USECASE` 已有。
- [~] F15 **观战**：观战模式入口/全手牌；缺完整流程。→ `USECASE`/`PRODUCT`。
- [x] F16 **回放/复盘**：动作日志、重放、关键节点、导出。→ `IMPLEMENTATION`。
- [~] F17 **历史/日志**：可展开的“为什么”日志；导出。→ `PRODUCT` 已有基础；缺导出。
- [~] F18 **提示/图鉴链接**：tooltip 嵌套、关键词、跳图鉴。→ `PRODUCT` 已有 tooltip；缺 codex 链接。
- [x] F19 **回合节奏/计时**：无倒计时默认；快棋可选；AI 停顿。→ `PRODUCT` 已有节奏；缺设置。
- [x] F20 **速度/自动播放**：动画速度、AI 速度、跳过。→ `PRODUCT`/`IMPLEMENTATION`。

## G. 结束/结算（Post-game）

- [~] G1 **结果/赢家**：已有资产/破产胜负；缺完整结算页。→ `USECASE`/`PRODUCT`。
- [x] G2 **统计/复盘**：资产构成、最大租金、关键转折、时间线。→ `PRODUCT`/`USECASE`。
- [x] G3 **奖励/解锁**：成就、图鉴、画廊、角色/地图解锁。→ `PRODUCT`/`USECASE`。
- [x] G4 **成就**：本地成就；条件/进度/提示；不用服务器。→ `PRODUCT`/`USECASE`。
- [x] G5 **画廊/图鉴解锁**：角色/卡/地图/结局/音乐条目。→ `PRODUCT`/`USECASE`。
- [x] G6 **再来一局**：同设置/换设置；保留/重置。→ `USECASE`/`PRODUCT`。
- [x] G7 **制作名单**：Credits/许可/fan 声明。→ `README`/`PRODUCT`。
- [~] G8 **结局/Epilogue**：战役/挑战结局；进画廊。→ `PRODUCT`/`world`。
- [x] G9 **分享/导出**：seed/存档/回放/结果图；本地，不上传。→ `IMPLEMENTATION`。
- [x] G10 **继续战役**：下一关/返回菜单/重试。→ `USECASE`。

## H. 元进度（Meta/Progression）

- [~] H1 **成就**：本地成就列表、条件、进度、解锁提示。→ `PRODUCT`/`USECASE`。
- [~] H2 **解锁树**：角色/地图/卡/模式/难度；解锁条件。→ `PRODUCT`/`USECASE`。
- [~] H3 **收藏**：角色/卡/地图/载具/神仙/结局收集。→ `PRODUCT`。
- [~] H4 **画廊**：立绘/卡面/地图/结局/音乐/语音；解锁条件。→ `PRODUCT`。
- [~] H5 **Codex/图鉴**：世界/角色/地图/卡/规则/词汇；搜索。→ `PRODUCT`/`world`。
- [x] H6 **档案/统计**：局数、胜率、最长局、最爱角色/地图、破产次数。→ `PRODUCT`。
- [x] H7 **战役进度**：关卡解锁、结局分支、完成度。→ `PRODUCT`/`USECASE`。
- [x] H8 **每日/种子历史**：今日种子、历史结果、重玩。→ `PRODUCT`/`USECASE`。
- [~] H9 **挑战列表**：挑战/剧本、完成、奖励。→ `PRODUCT`/`USECASE`。
- [x] H10 **本地排行榜/记录**：同设备最高资产/最快胜/最长局。→ `PRODUCT`。
- [~] H11 **回放库**：保存/命名/重看/导出。→ `IMPLEMENTATION`。
- [x] H12 **New Game+**：可选；继承/重置；不破坏平衡。→ `PRODUCT`。
- [x] H13 **存档槽**：多槽/自动/手动/命名。→ `USECASE`/`IMPLEMENTATION`。
- [x] H14 **设置/档案持久化**：跨刷新保留；清档。→ `IMPLEMENTATION`。

## I. 创作 / UGC（Creation）

- [~] I1 **地图编辑器**：画格/放块/预置/验证/试玩/导出。→ `PRODUCT`/`IMPLEMENTATION`。
- [~] I2 **剧本/规则编辑器**：目标/限制/事件脚本；不写代码。→ `PRODUCT`/`IMPLEMENTATION`。
- [~] I3 **AI 脚本/自定义 AI**：可调性格/权重/简单脚本；不读隐藏信息。→ `PRODUCT`/`IMPLEMENTATION`。
- [~] I4 **本地 mod 导入/导出**：JSON/YAML/zip；版本/校验；不联网。→ `IMPLEMENTATION`。
- [~] I5 **自定义内容**：卡/角色/建筑/事件/地图；走 schema；不新增类型。→ `REQUIREMENT/content`/`IMPLEMENTATION`。
- [~] I6 **分享码/导入码**：seed/地图/规则/挑战；本地字符串。→ `IMPLEMENTATION`。
- [~] I7 **验证/错误处理**：非法内容、版本不兼容、缺失引用；给出可读错误。→ `IMPLEMENTATION`。
- [x] I8 **编辑器教学/帮助**：第一次打开有引导；不读文档。→ `PRODUCT`。
- [~] I9 **内容浏览器**：本地内容列表/启用/禁用/删除。→ `PRODUCT`/`IMPLEMENTATION`。
- [~] I10 **本地 mod 加载**：启动时扫描/手动导入；不自动联网。→ `IMPLEMENTATION`。

## J. 持久化 / 系统（Persistence/System）

- [~] J1 **存档/自动存档/多槽**：局内/局外；原子写入；版本迁移。→ `IMPLEMENTATION`。
- [x] J2 **继续/刷新/关闭**：刷新不丢局；关闭前提示；恢复。→ `USECASE`/`IMPLEMENTATION`。
- [x] J3 **设置持久化**：音频/画面/操作/无障碍/语言。→ `IMPLEMENTATION`。
- [~] J4 **输入**：鼠标/键盘/触摸/手柄；键位；焦点。→ `PRODUCT`/`IMPLEMENTATION`。
- [~] J5 **音频系统**：解锁/混音/静音/duck/字幕。→ `PRODUCT`/`IMPLEMENTATION`。
- [~] J6 **无障碍**：色盲/减少动态/字幕/字号/屏幕阅读/认知负荷。→ `PRODUCT`/`IMPLEMENTATION`。
- [~] J7 **性能**：首帧/加载/FPS/内存/SVG 数量/长局。→ `IMPLEMENTATION`。
- [x] J8 **浏览器生命周期**：tab 隐藏/恢复、resize、全屏、后退、关闭。→ `IMPLEMENTATION`。
- [x] J9 **多标签/存储冲突**：两个 tab 同时写；提示/锁。→ `IMPLEMENTATION`。
- [x] J10 **存储配额/损坏/导入导出**：配额、损坏恢复、备份。→ `IMPLEMENTATION`。
- [~] J11 **兼容性**：目标浏览器/分辨率/缩放/无 WebGL。→ `IMPLEMENTATION`。
- [~] J12 **本地诊断**：错误日志/导出；不联网。→ `IMPLEMENTATION`。
- [x] J13 **隐私/安全**：无账号/无遥测；本地数据说明。→ `README`/`PRODUCT`。

## K. 内容类型（全量 439 条，设计目标）

> 现状：机制/枚举大多已有；缺 canon/魅力/世界一致性/平衡/掌握。已有机制不重做。

- [x] K1 **世界/时代/阵营**：`REQUIREMENT/world.md` 初稿；W10/W11 反向核对待做。
- [~] K2 **角色 25×3**：技能/版本已有；缺归属/职业/理由/关系/魅力/隐藏线索。
- [~] K3 **卡 103**：效果/费用已有；缺名字由来/世界用途/桌面反应/魅力。
- [~] K4 **地图 15**：机制/预置已有；缺五带位置/居民生活/第一眼/势力关系。
- [~] K5 **建筑 46**：数值/图纸已有；缺谁盖/谁住/公共私人/外形/经济角色。
- [~] K6 **路面 38**：效果已有；缺谁维护/为什么在这里/世界反应。
- [~] K7 **设施/地点 27**：价格/服务已有；缺运营者/服务谁/势力。
- [~] K8 **地面 25**：规则已有；缺地形/产权/文化含义。
- [~] K9 **事件 30**：结算已有；缺世界原因/谁受影响/新闻怎么报。
- [~] K10 **随机事件 25**：池子已有；缺天气/谣言/灾害来源。
- [~] K11 **占卜 27+29**：条件/效果已有；缺谁在问/问什么/信不信。
- [~] K12 **神仙 25**：附身已有；缺管哪带/脾气/神庙/仇人。
- [~] K13 **载具 5**：数值已有；缺谁造/谁开/为什么改骰子/撞墙。
- [~] K14 **状态 19**：规则已有；缺世界内是什么/谁施加/怎么解除。
- [~] K15 **NPC**：事件态/移动态已有；缺 NPC 的“人”与归属。
- [~] K16 **技能/羁绊/效果库/列表**：确认不是新类型；技能在实体，羁绊在 `canon.relations`，效果库/列表不是内容类型。
- [~] K17 **关系/羁绊**：缺 `canon.relations` 表 + 组合效果；不新建类型。
- [ ] K18 **UI 内容**：图标/标签/按钮/提示/新闻模板/错误文案。
- [ ] K19 **音频内容**：SFX/ambience/music/voice/字幕；见 P13。
- [ ] K20 **叙事内容**：Prologue/开场视频/对话/地图开场/结局/画廊文本。
- [ ] K21 **教学/帮助内容**：教练标记/规则/词汇/Codex/练习。
- [ ] K22 **成就/解锁/挑战内容**：条件/文案/奖励/进度。
- [ ] K23 **编辑器/Mod 内容**：模板/示例/验证/分享码。
- [ ] K24 **覆盖审计**：每类数量/档位/地图预置/隐藏线索/魅力覆盖。

## L. 包装 / 触达（Packaging）

- [~] L1 **单文件/静态构建**：CSS/JS/SVG/音频内联或静态；无外部请求。→ `IMPLEMENTATION`（PROD）。
- [~] L2 **GitHub**：源码/README/LICENSE/fan 声明/单文件构建。→ `README`/`ROADMAP`。
- [~] L3 **Bilibili 视频**：60–90 秒怎么玩；开发记录/攻略。→ `ROADMAP`/`README`。
- [~] L4 **Bilibili 静态站**：若支持，传单文件版；不支持则只发视频+GitHub。→ `ROADMAP`。
- [~] L5 **README 首屏**：标题/一句话/演示/怎么跑/状态。→ `README`。
- [~] L6 **离线**：无网络也能玩；无外部字体/音频/CDN。→ `IMPLEMENTATION`。
- [PROD] L7 **PWA/安装**：可选 [PROD]；不是 v1 必需。→ `IMPLEMENTATION`。

## M. Out（明确不做，不在游戏内）

- [OUT] M1 商业发行/Steam/移动商店/定价/Demo/预告/媒体/wishlist/publisher。
- [OUT] M2 广告/付费推广/KOL/analytics/遥测/A/B/社区运营/发布列车。
- [OUT] M3 账号/后端/云存档/在线多人/在线排行榜/live ops。
- [OUT] M4 年龄分级/EULA/隐私政策（fan 声明/LICENSE 除外）。
- [OUT] M5 制作团队/外包/排期/预算。
- [OUT] M6 DLC/续作计划。
- [OUT] M7 客服/审核/社区管理。
- [OUT] M8 任何需要服务器/商店/支付/广告/账号/持续运营的东西。

## N. Production-deferred（设计冻结后再做）

- [PROD] N1 3D/建模/粒子/骨骼/复杂立绘。
- [PROD] N2 完整 OST/全语音/过场/动态音乐分层/录音室配音。
- [PROD] N3 本地化/完整 WCAG/认知无障碍/手柄/触摸/移动端。
- [PROD] N4 性能优化/构建管线/发布。
- [PROD] N5 更大内容量/更多 AI 性格。
- [PROD] N6 v1/vN 切片/内容预算/先做哪块。

## O. 质量 / 验证（设计阶段也要有验收）

- [~] O1 **乐趣门**：再来一局/复述瞬间/因角色或卡想再选/无人闲置。
- [ ] O2 **平衡模型**：力量带/费用/克制/经济/追赶/随机性；先设计，后模拟。
- [~] O3 **可读性**：因果/金额/状态/日志/公式可展开。
- [~] O4 **无障碍**：键鼠/色盲/减少动态/字幕/日志。
- [~] O5 **存档完整性**：刷新/关闭/损坏/多标签。
- [x] O6 **内容引用**：`check_effects`/`distance` 全绿；无未知引用/孤儿。
- [x] O7 **文档链接**：`check_links` 全绿；无待补路径。
- [x] O8 **浏览器兼容**：目标浏览器/分辨率/性能。
- [~] O9 **本地 playtest**：2–4 人实际玩；记录无聊点/翻盘点/桌聊。

## P. 追踪表（旧大清单 → 本表）

| 旧线/面 | 本表 |
|---|---|
| 开发/为什么做/受众 | A/B + PR（`PROBLEM`） |
| 玩法/一局流程 | C/D/F |
| 背景/世界/角色/技能 | K1–K17 + `REQUIREMENT/world.md` |
| 吸引/为什么点进来 | B1/B2 + C1 + `PROBLEM` |
| 魅力/粉丝/依恋 | K2–K15 + `PRODUCT` P7/P8 |
| 难度/复杂度/档位 | C6 + `design` + K |
| 学习曲线/教学 | D7/E5 + `PRODUCT` P10a |
| 额外空间/掌握 | D8/D9 + `PRODUCT` P10b + `balance` |
| 权力/平衡/克制 | O2 + `balance` |
| 游戏体验/手感/音效/动效 | F + P13/P14 |
| 设计方法/递归 | `ROADMAP` 决策日志 + `design` |
| 社交/派对/kingmaking | D1/D12 + F14 + `PRODUCT` P6 |
| 经济/物价/股票/乐透 | F7 + `balance` |
| 公平/随机/AI | F9 + `PRODUCT` P11/P12 + `balance` |
| 工艺/稳定/测试 | J/O + `IMPLEMENTATION`（PROD） |
| 触达/GitHub/Bilibili | L |
| 明确不做 | M |
| 以后可能做 | N |

## Q. 建议工作顺序

1. **A/B/C/D/E**：写入口/菜单/模式/叙事交付的设计规格；先覆盖“打开到开局”的设计。
2. **F/G**：运行/结算/暂停/存档/回放；让一局能完整走完。
3. **H**：成就/解锁/画廊/Codex/统计；让玩完有东西留下。
4. **I/J**：编辑器/Mod/持久化/系统；让游戏可维护、可扩展。
5. **K**：按类型逐条对齐 439 条内容；不重做机制。
6. **L/M/N/O**：包装/Out/生产延后/验收。


## 旧 ROADMAP 全文

> 来源：`docs/migrating/ROADMAP.md`。全文保留，未删减。

# 路线

> **当前阶段：设计对齐 + 全量设计。** 不切 v1/vN，不写代码，不做实现、测试、构建或发布。实现是设计冻结之后的事。
>
> 项目性质：**fan 作品、开源、非商业、LGPL、单浏览器、本地多人、单人开发 + agent 实现、SVG 素材、极简但不少声音**。触达面只有 GitHub 和 Bilibili。

## 现在在哪

设计脊柱成立：规则、四轴（档位/力量/复杂度/掌握）、内容模型、魅力模型、用例、体验、AI 座位与角色分离、视觉/音频方向、引用/距离/覆盖检查。还没有代码，也不应该有。

这一阶段只做两件事：**把全部设计对齐，把全部设计写完整。** 不先切 v1，不用“最小版本”反推设计；等设计冻结后再谈怎么切、先做哪一块。

## 设计范围

**设计全部单页前端、本地多人、无后端的游戏。** 包括：

- 规则、内容、世界、角色、卡、地图、事件、建筑、神仙、状态、载具、AI、UI、音频、教学、存档、失败/再来。
- 3D、音乐、语音、本地化、战役、成就、地图编辑器、mod 导入导出等，先设计它们的**体验角色和取舍**（例如音频地板、3D 是否服务可读性）；不设计生产管线，不在设计阶段用 v1 砍掉。
- 触达：GitHub + Bilibili 的单页/视频/静态站；这是包装，不是第二款产品。

**Out（不设计、不实现）：**

- 需要后端、账号、支付、广告、在线服务、商店/发布运营才能成立的东西。
- Steam/移动商店、定价、Demo、预告、媒体、wishlist、publisher、广告投放、KOL。
- 在线多人、云存档、在线排行榜、遥测/analytics、A/B、live ops、社区运营、发布列车。
- 年龄分级申请、EULA/隐私政策（公开仓库的 fan 声明/LICENSE 除外）。
- 制作团队、外包、排期、预算；DLC/续作计划（以后有 crazy idea 再另立项目）。
- 客服、审核、社区管理。

**Deferred（设计冻结后再谈）：**

- v1/vN 切片、minimal/backlog 分类、内容预算、先做哪张图/哪个角色。
- 实现、测试、CI、构建、性能优化、发布。
- 3D/音乐/语音/本地化/成就/战役/地图编辑器等的**实现深度/生产**、做到什么程度、是否进第一版。

## 全量设计库存

现在的枚举就是全量设计目标，不是 v1：

- 15 张地图、25 个角色（×3 版）、103 张卡、46 栋建筑、30 个事件、25 个随机事件、27 个占卜效果、29 个条件、25 个神仙、5 种载具、19 个状态、38 条路、27 个地点、25 块地。
- 这些都要在设计阶段回答：规则、叙事、魅力、平衡、来源；不是先挑 3 图/10 角色/50 卡。
- 设计完整不等于全部实现；实现阶段再切。

## 设计阶段

**D0：对齐（现在）**

- 文档布局、术语、范围、覆盖矩阵、SSOT。
- 定义“好游戏”的判据、魅力模型、音频取舍、极简边界。
- 产出：`INDEX.md` 无空白；`ROADMAP.md` 只写设计；所有 `Out` 有记录。

**D1：规则与系统全量**

- `REQUIREMENT/engine.md`、`REQUIREMENT/design.md`、`REQUIREMENT/cards-rules.md`、`REQUIREMENT/content.md`、`REQUIREMENT/balance.md`、`REQUIREMENT/world.md`。
- 规则动词、时机、状态机、内容类型、档位/力量/复杂度/掌握、经济、克制、隐藏设定。
- 产出：任何一条内容都能归约到六种块 + 效果 + 初始配置；没有新规则/新名词。

**D2：内容全量**

- 25 个角色、103 张卡、15 张地图、46 栋建筑、30 个事件、神仙/状态/载具/路面/地点/地面。
- 每条内容写：规则、canon、presentation、charm、balance、mastery、provenance。
- 不先切 v1；先让全量内容都成立，再谈哪些先做。
- 产出：覆盖矩阵无空洞；每个名字/技能/地图有理由；魅力不是全 0。

**D3：体验全量**

- `PRODUCT.md`：形态、页面、视觉、交互、派对、魅力/依恋、身份、叙事交付、掌握/学习、公平、AI、音频、动效、地图体验、无障碍、验收。
- `USECASE.md`：开局、回合、方向、买地/建造、卡/响应、状态/神仙/NPC、银行/股票、地图机制、角色/队伍、破产/胜负、AI、教学/观战/复盘、存档/刷新、派对流程、叙事交付、失败/再来。
- 产出：每个页面内视角都有章节和验收；体验能从头到尾走通。

**D4：一致性与完整**

- SSOT：一条事实一个家；没有两份文档说同一件事。
- 覆盖：每个内容类型 × 规则/叙事/魅力/平衡/来源；每个档位/地图/角色都有覆盖。
- 隐藏设定：每个隐藏效果有线索、发现路径、canon 理由。
- 平衡：力量带、费用曲线、克制、经济、追赶、随机性；先做设计模型，不做实现模拟。
- 产出：一个新人能回答“这是什么、为什么玩、我做什么、为什么在意角色、我怎么输、为什么再来”。

**D5：设计冻结**

- 全量设计文档完成；`INDEX.md` 没有 `待补/待建`。
- `Out` 和 `Deferred` 都写清；没有“以后再说”的暗坑。
- 此时才开始谈切片（v1/vN）、实现顺序、测试、构建、发布。

## 全量设计检查清单

完整清单在 `CHECKLIST.md`：从打开 URL、Boot、标题/菜单、会话设置、模式、开场/叙事、运行、结算、元进度、创作/UGC、持久化、内容类型、包装/触达、Out、Production-deferred、质量验收，逐项列当前进度和缺口。

本文件只保留路线和决策；`CHECKLIST.md` 是开工表。下一步按它的顺序做，不从记忆里另起一套。

## 什么算“好”

对本地派对游戏，好不是“内容多、系统深、画面强”，而是：

> **一桌人围着同一个屏幕，做出有意义的选择，看到后果，然后开始互相说笑、算计、后悔，并想再来一局。**

拆成可检查的几条：

1. **共享注意力**：屏幕上的事，桌上的人都能看懂；没有人低头刷自己的界面。
2. **有意义的 choice**：每一步有至少两个合理选择，且取舍不是纯数值大小。
3. **可读的因果**：为什么收这笔钱、为什么这块地变贵、为什么他赢了，玩家能说出来。
4. **社交摩擦**：拍卖、抢地、针对领跑者、公开选择、响应，能制造 table talk。
5. **节奏**：单回合短，等待少；破产/出局有去处；一局能在大家烦之前结束。
6. **翻盘与紧张**：领先不是不可逆；最后一圈仍有事做。
7. **重玩**：换地图/角色/种子，故事不同；同一张图也有新路线。
8. **低 overhead**：规则 60 秒能开，设置 2 分钟能玩；不用读手册。
9. **稳定**：不崩、不卡死、不丢存档、不出现无法继续的状态。
10. **魅力与依恋（所有可挑选内容）**：角色、技能、卡、事件、地图、羁绊都能因为外形/名字/玩法/故事/桌面反应/收集而被喜欢；可爱只是表面魅力的一种。
11. **感官与风格**：SVG 的形、色、动、声、幽默和语气一致；极简但有辨识度；不靠建模/粒子/全语音。
12. **惊喜与发现**：背景线索能推出隐藏互动；有“原来这也能行”的瞬间；有秘密、彩蛋、稀有事件。
13. **公平与信任**：AI 不作弊、随机性可读、输得明白；没有“系统针对我”的感觉。
14. **极简的克制**：每个美术/音效/动画要么传达状态，要么制造身份/魅力；否则删。
15. **能到达**：陌生人 30 秒内能打开并开始；Bilibili 观众 60 秒内能看懂；GitHub 读者 2 分钟内能跑起来。触达是包装，不是第二款产品。

**最小乐趣测试**：一局结束后，有没有人主动说“再来一局”？有没有人复述一个刚才的瞬间？有没有人因为某个角色/卡/地图/羁绊“可爱/怪/疯/帅”而想再选它？有没有人坐着没事干？这比任何 checklist 都重要。

## 名字

- 公开名：**块地主 / Tilelord**。`块` 是棋盘单位，`地主` 是玩法，也是中文里现成的幽默；英文 `Tilelord` 短、可搜、和 `Monopoly` 拉开距离。
- `Tilopoly` 很顺口，但 `poly` 仍然贴着 `Monopoly`；作为内部代号/玩笑可以，作为公开名不建议。
- 备选：`格主 / Gridlord`（更冷静）、`方块派对 / Block Party`（更派对，但泛）。
- 本地仓库暂时还叫 `monopoly12`；公开 README/仓库名再用新名。改名前先查 GitHub 仓库名和常见域名，不急着动。

## IP 姿态

- 代码 LGPL；原创 SVG 素材许可证待定（建议 CC BY-SA 4.0，和代码分开）；角色名/世界观来自《大富翁》系列，权利归原权利人。
- README 和仓库描述写清“非官方 fan 作品、非商业、无授权声明”；不拿“Monopoly”做商标/品牌宣传。
- 公开 GitHub/Bilibili 仍是分发；fan 声明降低风险，但不等于法律许可。若收到权利人异议，改名/下架角色素材，不争论。

## 决策日志

只记难反转、反直觉、有真实取舍的决定；详细理由在对应文档里。

| 决策 | 为什么 | 被否掉的分支 |
|---|---|---|
| 文档用语义名，不套 `0~9` | 这是内容/设计项目，不是 SWE 交付；数字链只保留问题映射 | 继续用 `3_REQUIREMENT` 等前缀 |
| 全量设计优先，不先切 v1/vN | 先保证游戏完整、自洽，再谈先做哪块 | 先做最小版本反推设计 |
| 单页前端、本地多人、无后端 | 单人维护、fan 项目、GitHub/Bilibili 触达 | 在线多人/账号/云存档 |
| 2D/SVG 俯视棋盘 | 换位/footprint 可读，极简可控 | 3D/斜视/建模 |
| 魅力是向量，不是可爱 | 角色/卡/图/羁绊都能因不同理由被选 | 只做“可爱角色/皮肤” |
| 音频是体验，不是可选装饰 | 静音派对不成立；SFX/voice identity/ambience 是反馈和社交 | 全静音或全语音二选一 |
| AI 是座位，角色是棋子 | 性格属于玩家，技能/台词属于角色 | 把 AI 性格写进角色 |
| 3D/音乐/语音/本地化是 Production-deferred，不是 out | 单页前端可做，只是不在当前实现优先级 | 直接当 scope-out 删掉 |
| 公开名 块地主 / Tilelord | 和 Monopoly 拉开距离，中文有幽默，英文可搜 | Tilopoly（太贴 Monopoly） |

## 风险

- **范围**：全量设计不等于全量实现；设计阶段先设计完整，实现阶段再切。
- **派对节奏**：4 人热座 + 隐藏信息会拖慢；默认公开手牌/短局，秘密模式可选。
- **AI**：不作弊、可复现、可解释；AI 太强/太弱都会毁掉派对；实现阶段用模拟调。
- **IP**：fan 声明 + 非商业 + 不改名就接受风险；收到异议就改名/移除。
- **单人维护**：代码要小、数据要纯、测试要自动；实现阶段不引入需要长期运维的后端。

## 现在最该做的

A–J/L 的系统级设计已经写进 `PRODUCT`/`USECASE`/`design`/`world`/`PROBLEM`；`CHECKLIST.md` 里非枚举的 `[ ]` 已清零。剩余 `[~]` 是逐角色/逐图/逐事件内容、详细 schema/编辑器 UX，或 Production-deferred。

下一步：

1. **K**：按类型逐条写 439 条内容的 canon/魅力/平衡/掌握对齐；不重做已有机制。
2. **K18–K23**：UI/音频/叙事/教学/成就/编辑器内容；这些是“内容的种类”，不是系统骨架。
3. **B/O2**：力量带/费用/克制/经济/追赶/随机性模型；等 K 有内容后一起算，不先拍数字。
4. **D4/O**：一致性审查、乐趣门、playtest 设计；实际试玩仍由用户。
5. **D5**：设计冻结后才谈 v1/vN、实现、测试、构建、发布。

`PRODUCT`/`USECASE`/`design`/`world`/`balance` 是这些项的落点；不是按文档目录顺序写，是按玩家从打开到关闭的顺序写。
6. D4 一致性审查；D5 设计冻结；然后才谈切片和实现。


## 旧 AGENTS 全文

> 来源：`docs/migrating/AGENTS.md`。全文保留，未删减。

# 本项目文档约定

这是一份**内容/游戏设计**项目，不是软件工程交付项目。全局 `AGENTS.md` 里的 `0~9` 链是默认命名；本项目用**语义文件名**，数字只作为“链的问题编号”保留在 `docs/INDEX.md` 的映射里。链的问题仍然成立，文件名不再照搬。

## 文档布局

```text
docs/
  STAGING.md        # 收件箱；醒来先清空
  ROADMAP.md        # 路线、范围、非目标、设计阶段
  CHECKLIST.md      # 从 Boot 到关闭的全量设计清单/进度
  PROBLEM.md        # 为什么玩、谁玩、承诺、玩家动机
  GOAL.md           # 产品是什么、优先级、边界
  REQUIREMENT/      # 事实、规则、内容、世界、平衡、数据
    engine.md
    design.md
    content.md
    cards-rules.md
    balance.md      # 待写
    world.md        # 世界/阵营/历史/语气/命名
    *.yaml
    generated/
  USECASE.md        # 玩家实际怎么走
  PRODUCT.md        # 页面内体验：界面、审美、派对、魅力、叙事交付
  IMPLEMENTATION.md # 架构、单文件、存档、测试（待写）
  INDEX.md          # 文档地图 + 覆盖矩阵
README.md           # 公开首屏（待写）
```

## 链的映射

| 全局链 | 本项目 |
|---|---|
| 1 问题 | `PROBLEM.md` |
| 2 目标 | `GOAL.md` |
| 3 需求 | `REQUIREMENT/` |
| 4 用例 | `USECASE.md` |
| 5 产品 | `PRODUCT.md` |
| 9 实现 | `IMPLEMENTATION.md` |
| 0 收件箱/路线 | `STAGING.md` / `ROADMAP.md` |

`docs/INDEX.md` 是文档布局和覆盖矩阵的 SSOT；新增/移动文档先改它。

## 规则

- **当前阶段：全量设计**；不切 v1/vN，不写代码、不建原型、不做实现。这里的“做”一律指“写设计文档”；切片/实现见 `ROADMAP.md` 的 Production-deferred。
- **新文档用语义名**，不加 `0_`、`3_`、`5_` 之类前缀。
- **一条事实一个家**：实体事实在 `REQUIREMENT/` 的 YAML/条目；规则在 `REQUIREMENT/engine.md`；体验在 `PRODUCT.md`；流程在 `USECASE.md`；实现细节在 `IMPLEMENTATION.md`。
- **明确不做的事写在 `ROADMAP.md` 的“Out”**，不要只在对话里说过。覆盖矩阵里标 `rejected` 的项必须能指到那段。
- **待写文档/章节在 `INDEX.md` 标 `待补/待建`**，不写空模板；写的时候替换状态。
- 移动文件时同步更新：文档内相对链接、`tools/` 里的 `docs/REQUIREMENT/` 路径、`tools/generated/review-brief.md`。
- 这是 fan、非商业、LGPL、单页、本地派对项目：不引入发行/商店/广告/运营/在线后端/发布周期；3D/本地化/全语音/完整 OST 是 Deferred，不是 out；基础 SFX/氛围/角色 voice identity 是设计地板。触达只有 GitHub + Bilibili。
- 设计质量按 `REQUIREMENT/design.md` 的 12 条判据；魅力是其中一条，不等于可爱，也不等于力量。
- 文档检查：`python3 tools/check_links.py`；内容检查：`python3 tools/check_effects.py`；距离检查：`python3 tools/distance.py`。

## 维护流程

1. **找家**：先在 `docs/INDEX.md` 找视角/文档，再在 `REQUIREMENT/content.md` 的“内容类型登记”找类型/文件。找不到家，先改登记，不新建平行文件。
2. **改源**：改拥有事实的那个文件；实体只改对应 YAML/条目，不在 `PRODUCT`/`USECASE` 里复制数值。
3. **改路径/改名**：全仓库搜索旧名；同步文档链接、`tools/` 路径、`tools/generated/review-brief.md`。
4. **跑检查**：`check_links`、`check_effects`、`distance`；渲染类文件用 `render_and_strip.py`/`render_cards.py` 重新生成。
5. **改状态**：`INDEX.md` 的 `待补/待建` 变成有内容后改成 `有家`；新增/移动文档先改 `INDEX.md`。
6. **记决策**：难反转、反直觉、有真实取舍的决定写进 `ROADMAP.md` 的“决策日志”；设计判据/方法变化写 `REQUIREMENT/design.md`。
7. **提交**：一个原子改动一个 commit；不把生成物和源混在一起。


## 旧 content.md 全文

> 来源：`docs/migrating/REQUIREMENT/content.md`。全文保留，未删减。

# 内容

> 本文定义“内容是什么、一条内容由哪些事实组成、这些事实各自住在哪”。它不写具体角色/卡牌的数值和故事；那些在实体记录和世界设定里。
>
> 这份文档解决的是：为什么不能按“开发线、玩法线、背景线、吸引线、魅力线……”各写一份文档。答案是：那些是**视图**，不是**事实的家**。

## 内容不是文档，是实体图

游戏内容不是“一堆设定文字”，而是一张**实体图**：

- 世界、时代、阵营；
- 角色、技能、关系；
- 卡牌、建筑、路面、地面、事件、设施；
- 地图、地点、状态、载具、神仙、NPC；
- 每条实体与其它实体的引用：谁属于谁、谁克制谁、谁在哪张图出现、谁由谁合成。

引擎是语法，内容是词汇，设定是词源，体验是演出。四者不能互相代替：

- 只有规则，没有设定：卡牌是“+2 租金”，玩家记不住，也不想要。
- 只有设定，没有规则：背景故事很厚，玩起来没有重量。
- 只有演出，没有规则：动画很响，决策很轻。
- 只有路线，没有内容：里程碑很多，产品是空的。

所以“内容产业”的文档，第一件事不是分线，而是**给每个事实一个家**。

## 五面一体

每条内容都要同时回答几个问题，缺一个就会变成“设定垃圾”或“纯数值”：

| 层 | 问题 | 例子 |
|---|---|---|
| **规则面** | 它能做什么？ | 这张卡让角色额外走 3 格；这个角色在冰面不减速。 |
| **叙事面** | 它为什么存在？ | 这个角色在雪国长大；这张卡是他修的路。 |
| **魅力面** | 玩家为什么想选它，而不是同价位的另一个？ | 剪影好看、声音好玩、打法很怪、背景有秘密、打出来桌上会笑。 |

再加两个横向事实：

- **平衡面**：它值多少钱、强不强、被什么克制、在什么局面是 niche。
- **来源面**：它从哪来、参考了什么、谁写的、现在是什么状态。

**魅力不是“可爱”。** 可爱只是表面魅力的一种；酷、怪、优雅、怀旧、搞笑、可怕、玩法疯、故事惨，都算。魅力作用于所有可挑选内容：角色、技能、卡、事件、地图、建筑、羁绊。

这五面不是五份文档，是**一条实体的五个字段**。一条内容只在一个地方定义；其它文档引用它，不复制它。

## 四类线，不是十一个文件

你列的线，其实可以收成四族：

| 族 | 回答的问题 | 线 |
|---|---|---|
| **路线族** | 为什么做、先做什么、怎么发布 | 开发线、吸引线、设计方法 |
| **规则族** | 什么能发生、什么强、什么被克制 | 玩法线、权力线、平衡线 |
| **世界族** | 这是谁、为什么叫这个名字、技能为什么长这样 | 背景线、角色/物品/地图设定、隐藏设定 |
| **魅力与掌握族** | 玩家为什么想要、怎么学会、学完后还有什么 | 魅力线、体验线、难度线、学习曲线、额外空间 |

四族不是四份文档，是**四个阅读方向**。同一张卡，在规则族里看是费用和时机，在世界族里看是来历和名字，在魅力族里看是“我为什么想抽到它”，在路线族里看是“第几个里程碑做它”。

## 实体记录：一条内容的最小完整形态

每个实体（角色、卡、建筑、地图……）有一条记录。记录可以写在按类型分的 YAML 列表里，也可以一条一个文件；关键是**同一条实体只有一个家**。字段按面分：

```yaml
id: example
type: card
name: 示例
tier: 标准            # 内容档：什么时候出现、给谁看
tags: [移动, 一次性]

rule:                 # 规则面：引擎读这里
  verbs: [move]
  effects: [...]
  refs: [...]
  timing: action
  constraints: [...]

canon:                # 叙事面：世界设定读这里
  era: ...
  faction: ...
  bio: ...
  relations: [...]
  name_reason: ...
  secrets: [...]
  hints: [...]        # 背景里能推断出机制的线索

presentation:         # 感官面：外观/声音/文字/动效
  silhouette: ...
  palette: ...
  voice: ...
  lines: [...]
  motion: ...
  card_frame: ...

charm:                # 魅力面：为什么被选
  surface: ...        # 形/名/声/幽默
  play: ...           # 独特动词/连招/风险
  story: ...          # 故事的钩子/悬念/关系张力
  table: ...          # 打出时的桌面反应
  collection: ...     # 套装/稀有/发现
  identity: ...       # “我是哪种玩家”

balance:              # 平衡面：平衡文档读这里
  cost: ...
  power: ...
  counters: [...]
  combos: [...]
  niche: [...]

mastery:              # 掌握面：学习曲线/额外空间读这里
  complexity: ...     # C0–C2，理解成本
  depth: ...          # 学会后的决策空间
  learning_gate: ...  # 什么时候引入、先教什么

provenance:           # 来源面
  origin: ...
  references: [...]
  author: ...
  status: draft
```

不是每个类型都需要全部字段。但**每个类型必须有覆盖矩阵**（见下），不能“这个类型没人想过背景”就空着。

## 内容类型登记

“有哪些类型、放哪个文件、至少填什么面”只在这里登记；具体条目在对应文件里，不在这里复制。

| 类型 | 家 | 必填面 | 备注 |
|---|---|---|---|
| 世界/时代/阵营 | `REQUIREMENT/world.md` | canon | 不单独建 YAML；短事实可进角色 `canon` |
| 角色 | `REQUIREMENT/characters.yaml` + `.md` | rule/canon/presentation/charm/balance/mastery/provenance | 三版本；档位是例外，按身份定 |
| 技能/特殊能力 | 不独立建文件 | — | 是角色版本/卡/建筑/状态上的效果；不要新建独立的 skills 文件 |
| 卡牌 | `REQUIREMENT/cards.yaml` + `.md` | rule/canon/charm/balance | `mastery` 可选；合成/响应在 `cards-rules.md` |
| 建筑 | `REQUIREMENT/buildings.yaml` + `.md` | rule/canon/charm/balance | 多格整栋；合成/升级规则在 `cards-rules.md`/`engine.md` |
| 路面 | `REQUIREMENT/roads.yaml` + `.md` | rule/charm/balance | `canon` 可选；进入时结算 |
| 设施 | `REQUIREMENT/places.yaml` + `.md` | rule/canon/charm/balance | 是路面块；可选服务 |
| 地面 | `REQUIREMENT/grounds.yaml` + `.md` | rule/charm/balance | `canon` 可选；可买/可盖 |
| 事件 | `REQUIREMENT/events.yaml` + `.md` | rule/canon/charm/balance | 停下时四邻结算 |
| NPC | `REQUIREMENT/events.yaml` | rule/charm | 事件态/移动态；不新建独立的 NPC 文件 |
| 神仙 | `REQUIREMENT/gods.yaml` + `.md` | rule/canon/charm/balance | 事件的一种；一队一个 |
| 随机事件 | `REQUIREMENT/random-events.yaml` + `.md` | rule/canon/charm/balance | 从池子抽 |
| 占卜条件/效果 | `REQUIREMENT/divination-conditions.yaml`、`divination-effects.yaml` | rule | 容器与池子；条件/效果分表 |
| 载具 | `REQUIREMENT/vehicles.yaml` + `.md` | rule/charm/balance | 改骰子/撞墙；不改换位 |
| 状态 | `REQUIREMENT/status.yaml` + `.md` | rule/charm/balance | 三个槽；必须有出口 |
| 地图 | `REQUIREMENT/maps.yaml` + `.md` | rule/canon/presentation/charm/balance/mastery | 初始配置 + 定时规则 |
| 关系/羁绊 | 不独立建文件 | — | `characters.canon.relations` + 组合效果；不要新建独立的 ties 文件 |
| 效果库 | `REQUIREMENT/effects.yaml` | rule | 不是内容类型；被实体 `refs` 引用 |
| 列表/权重 | `REQUIREMENT/lists.yaml` | — | 不是内容类型；生成/调参用 |

规则：**能归约进上表的，才进设计；归约不进去的，先改 `design.md`，不要偷偷新建类型。** 技能、羁绊、效果库、列表都不是新类型，除非 `design.md` 明确改了归约。

## 四个轴，不能混

这是这套文档里最容易出错的地方：

| 轴 | 问题 | 住在哪 |
|---|---|---|
| **内容档 `tier`** | 什么时候出现、给什么阶段的玩家看 | 实体记录 |
| **力量 `power`** | 它有多强、值多少钱 | 实体记录 + 平衡文档 |
| **复杂度 `complexity`** | 玩家要理解多少东西才会用 | 实体记录 + 设计文档 |
| **掌握深度 `mastery`** | 学会之后还能玩出多少决策 | 实体记录 + 设计文档 |

四者可以错位，而且应该故意错位：

- 低力量、高复杂度：给老玩家的“陷阱卡/整活卡”，新玩家看不懂，老玩家用得好。
- 高力量、低复杂度：给新手的“爽卡”，但必须有可见的代价或反制，否则就是无脑强。
- 低力量、低复杂度：教学卡，承担“让玩家理解一个动词”的功能。
- 高力量、高复杂度：组合核心，需要铺垫、需要读局，是“额外空间”的主要来源。

**难度线用 `tier` + `complexity` + `mastery`，不用 `power`。** 权力线用 `power` + `balance`，不用 `tier`。把两者混在一起，就会做出“越贵越强、越强越难”的线性游戏，最后没有选择，只有数值。

## 线到家的映射

| 你列的线 | 它真正的问题 | 事实的家 | 呈现形式 |
|---|---|---|---|
| 开发线 | 为什么做、先做什么、花多少 | 问题、目标、路线 | 路线图 + 里程碑 |
| 玩法线 | 一局从开始到结束怎么走 | 引擎、用例 | 规则文档 + 流程验收 |
| 背景线 | 世界、角色、技能为什么长这样 | 世界设定 + 实体 `canon` | 世界圣经 + 角色条目 |
| 吸引线 | 玩家为什么点进来 | 问题、目标、README 首屏 | 一句话承诺 + 演示 |
| 魅力线 | 玩家为什么爱上某个具体东西 | 实体 `charm` + 体验文档 | 角色/地图/卡牌/羁绊魅力清单 |
| 难度线 | 内容要求玩家理解多少 | 实体 `tier`/`complexity` + 设计文档 | 档位阶梯 |
| 学习曲线 | 怎么一步步教会而不吓跑 | 用例 + 体验文档 + 实体 `learning_gate` | 教学脚本 + 解锁顺序 |
| 额外空间 | 掌握之后还有什么可挖 | 设计文档 + 平衡文档 + 实体 `mastery` | 深度预算 + 克制表 |
| 权力线 | 什么强、什么被什么克制 | 平衡文档 + 实体 `balance` | 费用/力量表 + 克制矩阵 |
| 体验线 | 轻量还是爽、多少特效才够 | 体验文档 + 实现文档 | 反馈表 + 性能预算 |
| 设计线 | 怎么设计“怎么设计” | 设计文档 + 决策日志 | 公理 + 方法 + 停止条件 |

## 页面内体验的十三个面

“线”是阅读方向，不是十三份文档。每个面必须有一个**事实的家**和一个**体验的家**；两边都指同一个实体 `id`，不互相复制。

| 面 | 它回答 | 事实的家 | 体验/呈现的家 | 视图/验收 |
|---|---|---|---|---|
| **房间/共享注意力** | 一桌人是否都在看、在说、在等 | `design.md` 的派对约束；`USECASE.md` 的派对流程（待补） | `PRODUCT.md` 的派对手感（待补） | 4 人局单回合时长、闲置回合、table talk 记录 |
| **决策/核心循环** | 每回合在选什么、代价是什么 | `design.md` 的判据；`engine.md` 的状态机 | `USECASE.md` 的回合；`PRODUCT.md` 的交互 | 选择数、支配策略、翻盘窗口 |
| **世界/叙事** | 这是谁、为什么存在、故事怎么被遇到 | 世界设定（待建）；实体 `canon` | `PRODUCT.md` 的叙事交付（待补）；`USECASE.md` 的开场/图鉴（待补） | 角色条目、地图开场、事件文本、发现路径 |
| **魅力/依恋（所有可挑选内容）** | 我为什么想选它，哪怕它不强 | 实体 `charm`；`content` 的魅力字段 | `PRODUCT.md` 的魅力/身份节（待补） | 角色/卡/地图/羁绊的魅力清单；“我 main 它”的理由 |
| **审美/感官/风格** | 好不好看、好不好听、有没有味道 | `PRODUCT.md` 的视觉/音频/动效 | `PRODUCT.md` 本身；资产在实体 `presentation` | SVG 风格页、动效表、SFX 清单 |
| **身份/自我表达** | 玩家在说自己是什么样的人 | 实体 `charm.identity`；`design.md` 的玩家幻想 | `PRODUCT.md` 的身份节（待补）；`USECASE.md` 的选角 | 选角理由、打法标签、复玩动机 |
| **页面/单页 UX** | 一个页面能不能看懂、点到、恢复 | `PRODUCT.md` 的信息架构/交互 | `PRODUCT.md`；`IMPLEMENTATION`（待建） | 30 秒开局、刷新恢复、键鼠/触摸 |
| **掌握/学习/额外空间** | 怎么学会、学完还有什么 | `design.md` 的档位/复杂度；实体 `mastery` | `USECASE.md` 的旅程；`PRODUCT.md` 的教学 | 学习顺序、解锁表、高手路线 |
| **权力/平衡/公平** | 什么强、什么被克制、输得服不服 | 平衡文档（待建）；实体 `balance` | `PRODUCT.md` 的公平/可读性（待补） | 力量带、克制矩阵、模拟胜率 |
| **工艺/稳定** | 会不会崩、能不能复现、能不能维护 | `IMPLEMENTATION`（待建）；工具/测试 | `ROADMAP.md` 的质量门 | 单测、重放、模拟、边界用例 |
| **感受/情绪** | 什么时候紧张、笑、后悔、想再来 | `design.md` 的“好玩”判据 | `PRODUCT.md` 的反馈/动效；`USECASE.md` 的瞬间 | 一局后的复述、再来一局意愿 |
| **设计/一致性/极简** | 这些东西是不是一个游戏 | `design.md` 的公理/极简/决策日志 | `PRODUCT.md` 的一致性；`content.md` | 每个元素是否创造决策/故事/身份 |
| **触达/包装** | 陌生人能不能打开、看懂、开始 | `ROADMAP.md` 的触达预算 | README；`IMPLEMENTATION` 的单文件构建 | GitHub 2 分钟跑起来；Bilibili 60 秒看懂 |

注意：

- **“她可爱”属于魅力/审美/身份，不属于世界/叙事。** 可爱只是表面魅力的一种；还有酷、怪、优雅、怀旧、搞笑、可怕。世界回答“她是谁”，魅力回答“我为什么想选她”，规则回答“选她怎么玩”。角色记录里三边都要有，但不能互相冒充。
- **“好玩”不是单独一个字段。** 它由决策、因果、节奏、社交、魅力、公平共同产生；`design.md` 的“好玩”判据是检查问题，不是数值。
- **“触达”是包装层，不是游戏层。** 它不改规则/内容，只改构建、README、视频和上传方式。
- 十三个面不是十三份文档；是十三种读法。事实只住一处，视图可以生成/摘录。

注意最后一列不是“再写一份文档”。**呈现形式是视图**：从实体记录和几份 doctrine 里生成/摘出来的表、清单、首屏、教学顺序。视图可以手写，但必须标注“派生，不拥有事实”，并且不复制具体数值。

## SSOT：一条事实一个家

1. **实体事实**住在实体记录里：名字、费用、效果、引用、bio、charm、balance。其它文档只引用 `id`，不复制。
2. **规则事实**住在引擎/设计文档里：动词、时机、状态机、结算顺序。实体记录引用规则，不重新定义规则。
3. **世界事实**住在世界设定里：时代、阵营、地理、历史、命名规则。角色 bio 是世界事实，放在实体 `canon` 或世界角色条目里；不要在卡牌描述里再讲一遍。
4. **体验事实**住在体验文档里：界面、动效、声线、节奏、教学原则。具体台词/剪影可以放在实体 `presentation`；实体 `charm` 记录“它为什么被选”；但“魅力怎么分层、怎么交付”只在体验文档里定义。
5. **平衡事实**住在平衡文档 + 实体 `balance`：费用曲线、力量预算、克制关系。平衡文档定“band”，实体记录填“值”。
6. **派生视图**（力量表、学习曲线、魅力清单、吸引页）不拥有事实；它们从上面五处读，生成或摘录，标注来源。

一条事实如果同时回答两个问题，就拆成两条：例如“这张卡卖 5,000”是平衡事实；“商店里显示 5,000 金币”是体验事实。不要把“价格”和“显示格式”写成同一条。

## 覆盖矩阵：保证没有洞

不要靠“我记得还有一条线”来保证完整。用一张矩阵：

- 行：内容类型（世界、阵营、角色、技能、卡、建筑、路面、地面、事件、地点、地图、状态、载具、神仙、NPC）。
- 列：规则、叙事、魅力、平衡、来源。
- 每个格子：有字段、有负责人，或者写明“不适用”及原因。

示例（不是最终值）：

| 类型 | 规则 | 叙事 | 魅力 | 平衡 | 来源 |
|---|---|---|---|---|---|
| 角色 | 技能/三版本 | bio/关系/秘密 | 形/玩法/故事/桌面/身份 | 力量/费用/克制 | 参考/作者 |
| 卡 | 效果/时机/引用 | 名字由来/世界内用途 | 名字/动词/连招/桌面反应 | 费用/力量/连招 | 参考/作者 |
| 地图 | 尺寸/预置/机制 | 地点/历史/阵营 | 视觉身份/第一眼 | 节奏/经济压力 | 参考/作者 |
| 事件 | 触发/结算 | 世界内原因 | 演出/hook | 频率/影响 | 参考/作者 |

这张矩阵是“没有 gap”的检查表，不是又一份内容文档。配套脚本检查：

- 每个实体有必填字段；
- 每个 `refs` 能解析；
- 每个类型至少有一个完整样例；
- 每个档位有最低内容量；
- 每个角色有三个版本；
- 每张地图的预置内容在当前档位内；
- 每个“隐藏效果”有背景线索和发现路径；
- 魅力覆盖：角色/地图/羁绊至少 3 层，卡/事件至少 2 层，状态/路面至少 1 层；全 0 的内容砍掉或补。

## 隐藏设定：有线索的惊喜

“背景里暗示、正式描述不写、但实际有效”的效果，是内容产业里最迷人的东西，也是最容易变成耍赖的东西。规则只有一条：

**没有可见线索的隐藏规则，不是惊喜，是 bug。**

每条隐藏互动必须有四个字段：

- `canon.hint`：背景里能读到的线索（一句 bio、一个关系、一个名字、一个图标）。
- `rule.hidden`：实际发生的规则（必须是引擎已有的动词/时机/状态组合，不能是新例外）。
- `discoverability`：玩家怎么发现它（读 bio、试一次、看图标、听台词、问 NPC）。
- `spoiler`：发现前是否隐藏 UI 提示；发现后是否进图鉴/日志。

形式描述负责“怎么用”，背景负责“为什么”，线索负责“怎么想到”。三者不能互相矛盾：

- 正式描述说“冰面不减速”，bio 就不能说“他怕冰”。
- bio 说“他在河边长大”，就不能在河图给一个毫无关系的惩罚。
- 隐藏效果不能只在某一张图生效，除非那张图的世界规则明确解释了。

隐藏效果不是新规则；它是**已有规则的组合被背景点亮**。如果它需要引擎新增一个例外，那它应该走设计变更，而不是藏在 bio 里。

## 文档树

不建议为每条线开一个文件。建议的树是：

```text
docs/
  STAGING.md
  PROBLEM.md            # 为什么做、谁痛、为什么现在
  GOAL.md               # 产品是什么、优先级、边界
  REQUIREMENT/
    engine.md             # 规则：动词、时机、状态机
    design.md             # 设计公理、档位、深度、决策日志
    cards-rules.md        # 卡牌系统
    content.md            # 本文：内容模型、覆盖矩阵、SSOT
    balance.md            # 平衡 doctrine：band、费用曲线、克制
    world.md              # 世界 doctrine：时代、阵营、地理、命名
    content/              # 实体记录（YAML；现有 *.yaml 是它的第一版）
    world/                # 长 bio/地点志（可选；短 bio 留在实体记录）
  USECASE.md            # 玩家旅程：开局、回合、教学、掌握
  PRODUCT.md            # 体验：界面、动效、声线、魅力、地图体验
  IMPLEMENTATION.md     # 架构、数据流、性能、素材预算
  ROADMAP.md            # 路线、里程碑、预算、发布
  README.md               # 公开首屏
```

手写文档大约 12–14 份，不是 20+。多出来的不是文档，是：

- 实体记录（数据）；
- 派生视图（力量表、学习曲线、魅力清单、吸引页）；
- 检查脚本；
- 决策日志。

## 设计递归在哪里停

“怎么设计设计”可以无限问下去。停在三件事上：

1. **公理**：玩家幻想、核心动词、不可协商的约束、公平性、可读性、档位阶梯、力量 band。写在设计文档开头，少于十条。
2. **方法**：观察 → 建模 → 决策 → 记录 → 测试 → 修正。方法只写一遍，不针对每个功能重写。
3. **停止条件**：一个决定要么能被测试/检查，要么必须交给用户的眼睛。两者都没有，它就不是设计，是偏好。

再往上一层的“怎么设计怎么设计怎么设计”不写。写了也不会让游戏更好，只会让文档变成递归垃圾。

## 最小 canon：先让名字有理由

不要先写 25 本小说。每个可挑选内容先写四件事：

- 一句话的**来历**：它为什么存在。
- 一个**关系**：它和谁/哪张图/哪个阵营有关。
- 一个**线索**：能指向一个机制或一个秘密。
- 一个**魅力钩子**：玩家为什么会想要它，哪怕它不强；可以是形、名字、玩法、故事、桌面反应、收集或身份，不必是可爱。

角色和地图可以再加一个**记忆点**：一句能向朋友描述它的话，或一个 signature 动作/形状/机制。普通卡不必五层全填，但至少要有一个“我为什么记得它”。

这四件事就能让“名字—技能—背景—选择”不脱节。等某个机制需要更深的设定时，再扩写；不要为了“世界观完整”先写一堆用不上的历史。

## 二创：魅力变成作品

二创不是“设定多”，是“可记忆、可一致、可投射、可延展”：

- **严肃且一致**：世界规则有重量，角色有欲望/恐惧/弱点，后果不随便撤销；幽默从角色长出来，不随机破坏世界。
- **记忆点**：一个名字、一个剪影、一句口头禅、一个 signature 机制、一个关系、一个视觉母题；玩家能用一句话向朋友描述它。
- **留白**：秘密要有答案，但不必一开始展示；给玩家“如果……会怎样”的空间。
- **化学**：角色之间要有看法、竞争、搭档、旧账；关系是二创的燃料。
- **展示，不解释**：通过事件、台词、卡牌 flavor、地图细节展示，而不是图鉴里写论文。
- **canon 稳定**：不要今天一个设定明天一个；要改就一次改完，别让二创刚画完就被打脸。
- **可画/可描述**：剪影和母题要简单到能画、能做成 SVG、能被玩家记住；不是每个角色都要复杂立绘。
- **魅力多样**：不要所有角色都可爱/都酷；要有怪、雅、惨、疯、懒、毒舌、温柔。不同玩家吃不同轴。

## 工作顺序

1. 先写世界设定文档的最小 canon：时代、阵营、地理、语气、命名规则；每个可挑选内容四件事。
2. 采用实体 schema；从角色开始迁移，再卡牌、建筑、地图。
3. 写平衡文档的 band 和费用曲线；生成力量表。
4. 写派生视图：档位表、学习曲线、魅力清单、吸引页。
5. 加检查：schema、引用、覆盖矩阵、隐藏线索、档位覆盖。
6. 最后才写“魅力线/吸引线”的长文；它们从实体和体验里长出来，不独立发明。

