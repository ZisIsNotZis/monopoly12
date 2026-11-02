# META

> 唯一 meta 文件。只放事实、信息类型清单、每类信息应该写到哪。
>
> 工作树/进度/依赖/并行/manager/worker 在 `docs/MILESTONE.md`。
>
> 旧设计全部在 `docs/migrating/`。

## 事实

- 当前阶段：全量设计；不写代码、不建原型、不做实现、不切 v1/vN。
- 项目：fan、非商业、LGPL、单页浏览器、本地多人、SVG、极简但不少声音。
- 触达：只有 GitHub + Bilibili。
- 内容库存：439 条；地图 15、角色 25×3、卡 103、建筑 46、事件 30、随机事件 25、占卜效果 27+条件 29、神仙 25、载具 5、状态 19、路面 38、设施/地点 27、地面 25。
- Out：商业发行/商店/广告/在线/后端/账号/年龄分级/团队/DLC/客服等。
- Production-deferred：3D/完整 OST/全语音/本地化/完整 WCAG/移动端/性能/构建/发布/v1 切片。

## 基础信息类型与家

- T1 问题/受众/承诺/动机 → `PROBLEM.md`
- T2 产品形状/优先级/边界/Out → `GOAL.md` + `META.md`
- T3 规则：状态机/动词/时机/结算 → `REQUIREMENT/engine.md`
- T4 设计方法/判据/档位/决策日志 → `REQUIREMENT/design.md`
- T5 世界/历史/五带/势力/语气/命名 → `REQUIREMENT/world.md`
- T6 内容类型/字段/放置/唯一性/覆盖 → `REQUIREMENT/content-rules.md`
- T7 经济/力量带/费用/克制/公平 → `REQUIREMENT/balance.md`
- T8 卡牌系统/合成/响应 → `REQUIREMENT/cards-rules.md`
- T9 角色数据 → `REQUIREMENT/content/characters.yaml`
- T10 卡数据 → `REQUIREMENT/content/cards.yaml`
- T11 地图数据 → `REQUIREMENT/content/maps.yaml`
- T12 建筑/路面/设施/地面数据 → `REQUIREMENT/content/{buildings,roads,places,grounds}.yaml`
- T13 事件/随机/占卜/神仙/状态/载具数据 → `REQUIREMENT/content/{events,random-events,divination-*,gods,status,vehicles}.yaml`
- T14 效果库/列表权重 → `REQUIREMENT/content/{effects,lists}.yaml`
## 内容类型与家

- K1 世界/时代/阵营 → `REQUIREMENT/content/world.yaml` 或 `world.md`
- K2 角色 25×3 → `REQUIREMENT/content/characters.yaml`
- K3 卡 103 → `REQUIREMENT/content/cards.yaml`
- K4 地图 15 → `REQUIREMENT/content/maps.yaml`
- K5 建筑 46 → `REQUIREMENT/content/buildings.yaml`
- K6 路面 38 → `REQUIREMENT/content/roads.yaml`
- K7 设施/地点 27 → `REQUIREMENT/content/places.yaml`
- K8 地面 25 → `REQUIREMENT/content/grounds.yaml`
- K9 事件 30 → `REQUIREMENT/content/events.yaml`
- K10 随机事件 25 → `REQUIREMENT/content/random-events.yaml`
- K11 占卜效果 27 + 条件 29 → `REQUIREMENT/content/divination-*.yaml`
- K12 神仙 25 → `REQUIREMENT/content/gods.yaml`
- K13 载具 5 → `REQUIREMENT/content/vehicles.yaml`
- K14 状态 19 → `REQUIREMENT/content/status.yaml`
- K15 NPC → `events.yaml`
- K16 技能/羁绊/效果库/列表的归约规则 → `content-rules.md`
- K17 关系/羁绊 → 角色 `canon.relations`
- K18 UI 内容 → `PRODUCT.md`
- K19 音频内容 → `PRODUCT.md`
- K20 叙事内容 → `PRODUCT.md`/`world.md`
- K21 教学/帮助内容 → `PRODUCT.md`/`USECASE.md`
- K22 成就/解锁/挑战内容 → `PRODUCT.md`/`USECASE.md`
- K23 编辑器/Mod 内容 → `PRODUCT.md`/`IMPLEMENTATION.md`
- K24 覆盖审计 → `META.md`
## 生命周期信息与家

- A1 URL/首帧 → `PRODUCT.md`/`USECASE.md`
- A2 资源加载：SVG/音频/字体、失败回退、无外部请求 → `PRODUCT.md`
- A3 音频解锁：手势后解锁、静音可玩 → `PRODUCT.md`
- A4 首启/存档检测：新局/继续/损坏、localStorage 降级 → `USECASE.md`
- A5 错误/不支持浏览器 → `PRODUCT.md`
- A6 标题/Logo/fan 声明 → `PRODUCT.md`/`README`
- B1 标题画面 → `PRODUCT.md`
- B2 主菜单 → `PRODUCT.md`/`USECASE.md`
- B3 玩家/座位入口 → `USECASE.md`
- B4 设置：音频/画面/操作/无障碍/数据/语言 → `PRODUCT.md`
- B5 帮助/规则/词汇/Codex → `PRODUCT.md`
- B6 制作名单/许可/fan 声明 → `README`/`PRODUCT.md`
- B7 退出/返回/保存确认 → `USECASE.md`
- B8 语言/本地化占位 → `PRODUCT.md`
- B9 首次启动引导 → `USECASE.md`
- C1 模式选择 → `USECASE.md`/`PRODUCT.md`
- C2 人数/队伍/座位 → `USECASE.md`
- C3 AI 配置：性格/深度/观战 → `PRODUCT.md`
- C4 角色选择：版本/技能/魅力/解锁 → `USECASE.md`/`PRODUCT.md`
- C5 地图选择：五带/缩略图/签名/第一圈 → `USECASE.md`/`PRODUCT.md`
- C6 档位/难度/规则：公开/秘密、短/长局 → `USECASE.md`/`PRODUCT.md`
- C7 种子：随机/手输/分享码/复现 → `USECASE.md`
- C8 房规/自定规则 → `PRODUCT.md`/`USECASE.md`
- C9 开始/返回/摘要 → `USECASE.md`
- C10 继续/读档/自动存档 → `USECASE.md`
- D1 本地热座 → `USECASE.md`/`PRODUCT.md`
- D2 单人对 AI → `USECASE.md`
- D3 战役/剧情 → `PRODUCT.md`/`USECASE.md`
- D4 挑战/剧本 → `PRODUCT.md`/`USECASE.md`
- D5 每日挑战 → `PRODUCT.md`/`USECASE.md`
- D6 种子局 → `PRODUCT.md`/`USECASE.md`
- D7 练习/教学 → `PRODUCT.md`/`USECASE.md`
- D8 沙盒/自由局 → `PRODUCT.md`/`USECASE.md`
- D9 长局/无尽 → `PRODUCT.md`/`USECASE.md`
- D10 房规模式入口 → `PRODUCT.md`/`USECASE.md`
- D11 观战/回放 → `USECASE.md`/`IMPLEMENTATION.md`
- D12 本地合作/团队 → `USECASE.md`/`PRODUCT.md`
- D13 本地加入/离开 → `USECASE.md`/`PRODUCT.md`
- E1 Prologue/开场视频 → `PRODUCT.md`/`world.md`
- E2 标题演出/Attract mode → `PRODUCT.md`
- E3 角色介绍 → `PRODUCT.md`/`USECASE.md`
- E4 地图开场 → `PRODUCT.md`/`world.md`
- E5 教学/教练标记 → `PRODUCT.md`/`USECASE.md`
- E6 对话/过场 → `PRODUCT.md`/`world.md`
- E7 加载提示/Lore → `PRODUCT.md`/`world.md`
- E8 跳过/回看/字幕 → `PRODUCT.md`
- E9 战役 briefing/目标 → `PRODUCT.md`/`USECASE.md`
- E10 结局/Epilogue → `PRODUCT.md`/`world.md`
- F1 棋盘/UI → `PRODUCT.md`
- F2 回合/阶段 → `REQUIREMENT/engine.md`/`USECASE.md`
- F3 骰子/移动/方向 → `engine.md`/`USECASE.md`
- F4 买地/建造/升级/合成 → `engine.md`/`USECASE.md`
- F5 卡/手牌/响应/合成 → `USECASE.md`
- F6 状态/神仙/NPC → `USECASE.md`
- F7 银行/股票/乐透/物价 → `USECASE.md`
- F8 地图机制 → `PRODUCT.md`/`USECASE.md`
- F9 AI 回合 → `PRODUCT.md`
- F10 暂停/菜单/恢复 → `PRODUCT.md`/`USECASE.md`
- F11 局内存档/读档/检查点 → `USECASE.md`/`IMPLEMENTATION.md`
- F12 局内设置/无障碍 → `PRODUCT.md`
- F13 错误恢复 → `IMPLEMENTATION.md`
- F14 热座交接/隐私 → `PRODUCT.md`/`USECASE.md`
- F15 观战 → `USECASE.md`/`PRODUCT.md`
- F16 回放/复盘 → `IMPLEMENTATION.md`
- F17 历史/“为什么”日志 → `PRODUCT.md`
- F18 提示/图鉴链接 → `PRODUCT.md`
- F19 回合节奏/计时 → `PRODUCT.md`
- F20 速度/自动播放/跳过 → `PRODUCT.md`
- G1 结果/赢家 → `USECASE.md`/`PRODUCT.md`
- G2 统计/复盘 → `PRODUCT.md`/`USECASE.md`
- G3 奖励/解锁 → `PRODUCT.md`/`USECASE.md`
- G4 成就 → `PRODUCT.md`/`USECASE.md`
- G5 画廊/图鉴解锁 → `PRODUCT.md`/`USECASE.md`
- G6 再来一局 → `USECASE.md`/`PRODUCT.md`
- G7 制作名单 → `README`/`PRODUCT.md`
- G8 结局/Epilogue → `PRODUCT.md`/`world.md`
- G9 分享/导出 → `IMPLEMENTATION.md`
- G10 继续战役 → `USECASE.md`
- H1 成就 → `PRODUCT.md`/`USECASE.md`
- H2 解锁树 → `PRODUCT.md`/`USECASE.md`
- H3 收藏 → `PRODUCT.md`
- H4 画廊 → `PRODUCT.md`
- H5 Codex/图鉴 → `PRODUCT.md`/`world.md`
- H6 档案/统计 → `PRODUCT.md`
- H7 战役进度 → `PRODUCT.md`/`USECASE.md`
- H8 每日/种子历史 → `PRODUCT.md`/`USECASE.md`
- H9 挑战列表 → `PRODUCT.md`/`USECASE.md`
- H10 本地排行榜/记录 → `PRODUCT.md`
- H11 回放库 → `IMPLEMENTATION.md`
- H12 New Game+ → `PRODUCT.md`
- H13 存档槽 → `USECASE.md`/`IMPLEMENTATION.md`
- H14 设置/档案持久化 → `IMPLEMENTATION.md`
- I1 地图编辑器 → `PRODUCT.md`/`IMPLEMENTATION.md`
- I2 剧本/规则编辑器 → `PRODUCT.md`/`IMPLEMENTATION.md`
- I3 AI 脚本/自定义 AI → `PRODUCT.md`/`IMPLEMENTATION.md`
- I4 本地 mod 导入/导出 → `IMPLEMENTATION.md`
- I5 自定义内容 → `REQUIREMENT/content-rules.md`/`IMPLEMENTATION.md`
- I6 分享码/导入码 → `IMPLEMENTATION.md`
- I7 验证/错误处理 → `IMPLEMENTATION.md`
- I8 编辑器教学/帮助 → `PRODUCT.md`
- I9 内容浏览器 → `PRODUCT.md`/`IMPLEMENTATION.md`
- I10 本地 mod 加载 → `IMPLEMENTATION.md`
- J1 存档/自动存档/多槽 → `IMPLEMENTATION.md`
- J2 继续/刷新/关闭 → `USECASE.md`/`IMPLEMENTATION.md`
- J3 设置持久化 → `IMPLEMENTATION.md`
- J4 输入：鼠标/键盘/触摸/手柄 → `PRODUCT.md`/`IMPLEMENTATION.md`
- J5 音频系统：解锁/混音/静音/duck/字幕 → `PRODUCT.md`/`IMPLEMENTATION.md`
- J6 无障碍：色盲/减少动态/字幕/字号/屏幕阅读/认知 → `PRODUCT.md`/`IMPLEMENTATION.md`
- J7 性能：首帧/加载/FPS/内存/SVG/长局 → `IMPLEMENTATION.md`
- J8 浏览器生命周期：tab 隐藏/恢复/resize/全屏/后退/关闭 → `IMPLEMENTATION.md`
- J9 多标签/存储冲突 → `IMPLEMENTATION.md`
- J10 存储配额/损坏/导入导出 → `IMPLEMENTATION.md`
- J11 兼容性 → `IMPLEMENTATION.md`
- J12 本地诊断/错误日志 → `IMPLEMENTATION.md`
- J13 隐私/安全 → `README`/`PRODUCT.md`
- L1 单文件/静态构建 → `IMPLEMENTATION.md`
- L2 GitHub → `README`
- L3 Bilibili 视频 → `README`/`META.md`
- L4 Bilibili 静态站 → `IMPLEMENTATION.md`
- L5 README 首屏 → `README`
- L6 离线/无外部请求 → `IMPLEMENTATION.md`
- L7 PWA/安装 → `IMPLEMENTATION.md`
## 每条内容的字段

- rule：它能做什么
- canon：为什么存在、来历、关系、秘密、线索
- presentation：外形、配色、声线、台词、动效、卡框
- charm：为什么被选
  - surface：形/名/声/幽默
  - play：独特动词/连招/风险
  - story：故事的钩子/悬念/关系张力
  - table：打出时的桌面反应
  - collection：套装/稀有/发现
  - identity：我是哪种玩家
- balance：费用、力量、克制、连招、niche
- mastery：复杂度、深度、learning gate
- provenance：来源、参考、作者、状态

## 页面内体验的 13 个面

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

## charm 的完整问题

- 为什么第一眼想选它：surface
- 为什么用了还想用：play
- 为什么想知道更多：story
- 为什么桌上会笑/会骂：table
- 为什么想集齐/挖完：collection
- 为什么觉得“这是我”：identity
