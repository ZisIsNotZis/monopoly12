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
