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
5. `PROBLEM.md`：为什么玩、谁玩、承诺（待写）。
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
| `PROBLEM.md`（待建） | 痛点、受众、为什么玩、承诺 | 功能/规则 |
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
| 为什么做/痛点/受众 | 为什么玩、谁玩、承诺 | `PROBLEM.md` + `GOAL.md` + `README` | 待建/待补 |
| 开发路线/范围/里程碑 | 先做什么、不做什么 | `ROADMAP.md` | 有家 |
| 玩法/回合/胜负 | 一局怎么走 | `REQUIREMENT/engine.md` + `USECASE.md` | 有家 |
| 棋盘/块/内容类型/合成 | 世界里有什么、怎么归约 | `REQUIREMENT/design.md`、`REQUIREMENT/engine.md`、`REQUIREMENT/content.md`、`REQUIREMENT/cards-rules.md` | 有家 |
| 世界/阵营/历史/命名 | 这是哪里、为什么叫这个 | `REQUIREMENT/world.md` + 实体 `canon` | 有家/待补 |
| 角色/技能/关系/背景 | 这是谁、技能为什么长这样 | `REQUIREMENT/characters.*` + 实体 `canon` | 有家/待补 |
| 隐藏设定/线索/发现 | 背景暗示的机制 | `REQUIREMENT/content.md` 隐藏设定 | 有家 |
| 吸引/为什么点进来 | 第一眼/前 30 秒承诺 | `PROBLEM.md` + `GOAL.md` + `README` + `PRODUCT.md` | 待建/待补 |
| 魅力/依恋/粉丝 | 为什么想选它，哪怕不强 | 实体 `charm` + `PRODUCT.md` 魅力节 | 待补 |
| 二创/同人 | 玩家为什么愿意画/写/讨论 | `REQUIREMENT/content.md` 二创 + `REQUIREMENT/world.md` | 有家/待补 |
| 身份/自我表达 | 玩家在说自己是什么人 | `PRODUCT.md` 身份节 + `USECASE.md` 选角 + `charm.identity` | 待补 |
| 难度/复杂度/档位 | 要理解多少 | `REQUIREMENT/design.md` + 实体 `tier`/`complexity` | 有家/待补 |
| 学习曲线/教学 | 怎么学会而不吓跑 | `USECASE.md` + `PRODUCT.md` + 实体 `learning_gate` | 待补 |
| 额外空间/掌握 | 学会后还有什么 | `REQUIREMENT/design.md` + `REQUIREMENT/balance.md` + 实体 `mastery` | 待补/待建 |
| 权力/平衡/克制 | 什么强、什么被克制 | `REQUIREMENT/balance.md` + 实体 `balance` | 待建/待补 |
| 经济/物价/股票/乐透 | 钱从哪来、到哪去 | `REQUIREMENT/balance.md` + `REQUIREMENT/engine.md` | 待建/有家 |
| 随机性/公平/追赶 | 输得服不服 | `REQUIREMENT/design.md` + `REQUIREMENT/balance.md` + `PRODUCT.md` 公平节 | 待补 |
| 社交/派对/谈判/kingmaking | 一桌人怎么互相作用 | `REQUIREMENT/design.md` + `USECASE.md` 派对 + `PRODUCT.md` 派对 | 待补 |
| 淘汰/等待/观战 | 出局的人干什么 | `USECASE.md` + `PRODUCT.md` | 待补 |
| 游戏体验/手感/音效/动效 | 轻量还是爽、多少反馈才够 | `PRODUCT.md` + `IMPLEMENTATION.md` | 有家/待建 |
| 音频地板：SFX/氛围 loop/角色 voice identity | 动作反馈、气氛、角色存在感 | `PRODUCT.md` 音效/语音 + `IMPLEMENTATION.md` | 待补/待建 |
| 美术/SVG/审美 | 好不好看、有没有辨识度 | `PRODUCT.md` 视觉/地图体验 + `IMPLEMENTATION.md` | 有家/待补 |
| 无障碍/可读性 | 色盲/键盘/字幕/减少动态 | `PRODUCT.md` 无障碍 + `IMPLEMENTATION.md` | 有家/待补 |
| 页面/单页/存档/刷新 | 一个页面能不能玩 | `PRODUCT.md` + `USECASE.md` + `IMPLEMENTATION.md` | 待补/待建 |
| AI 座位/决策/不作弊 | AI 怎么像玩家、怎么公平 | `PRODUCT.md` AI + `USECASE.md` AI + `IMPLEMENTATION.md` | 有家/待建 |
| 叙事交付/图鉴/发现 | 玩家在哪遇到世界 | `PRODUCT.md` + `USECASE.md` + `REQUIREMENT/world.md` | 待补/待建 |
| 内容量/覆盖/管线 | 够不够、怎么产 | `REQUIREMENT/content.md` + `ROADMAP.md` + `tools/` | 有家 |
| 工艺/稳定/测试/模拟 | 会不会崩、平不平衡 | `IMPLEMENTATION.md` + `tools/` + `ROADMAP.md` | 待建/有家 |
| 触达/GitHub/Bilibili/单文件 | 陌生人能不能打开 | `ROADMAP.md` + `IMPLEMENTATION.md` + `README` | 有家/待建 |
| IP/法务/许可 | 能不能公开用 | `ROADMAP.md` IP 姿态 | 有家 |
| 玩家心理/动机 | 自主/胜任/归属/损失厌恶 | `PROBLEM.md` + `PRODUCT.md` | 待建/待补 |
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

- `PROBLEM.md`：为什么玩、谁玩、承诺、玩家动机。
- `REQUIREMENT/balance.md`：力量带、费用曲线、克制、经济、公平。
- `IMPLEMENTATION.md`：单页/单文件、存档、确定性、测试、性能。
- `README.md`：公开首屏、fan 声明、怎么跑。
- `PRODUCT.md`：派对、魅力/依恋、身份、叙事交付、公平/信任、极简音频。
- `USECASE.md`：派对流程、存档/刷新、叙事交付、选角/身份、失败/再来。
- `REQUIREMENT/design.md`：派对约束、张力/翻盘、极简公理、决策日志。
- `REQUIREMENT/content.md`：把 YAML 迁到 `canon/charm/presentation/mastery/balance` 字段。
- `REQUIREMENT/*.yaml`：内容对齐（Gate C）。

## 检查

- 引用/效果：`python3 tools/check_effects.py`
- 三维距离：`python3 tools/distance.py`
- 链接：`python3 tools/check_links.py`
- 渲染：`python3 tools/render_and_strip.py`（生成物与源一致）

“可以放心说 go”的标准：这个矩阵没有空白；每个 `待补/待建` 都变成有内容的章节；每个 `rejected`/`deferred` 都能在 `ROADMAP.md` 找到；同一事实只有一个家。
