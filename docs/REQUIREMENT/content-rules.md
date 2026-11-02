# 内容规则（L0 基座）：身份与差异

> **来源**：EXPLICIT — 本文件的范围（料的身份、字段清单、槽位表、查重、增删流程）与「效果引用语法不写在本文」由本轮派单指定；本文只写到槽位表骨架，末尾留 W3b 的空行。
> CONFIRMED — 14 个种类的名字与数量来自 `META.md`「事实」条与 `design.md` §1.7 表；魅力只作用于可挑选内容、费用只住在 A2 且只对 物 / 流 / 料 成立，来自 `META.md` 面表注；命名语法与判名七条来自 `world.md` §4.2–4.3；字段的六块分法来自 `content/05`。
> INFERRED — 身份模型选型（§1）、字段字典与每类必填 / 禁填（§3）、席位名式与占位规则（§4）、三层查重的发起方式与判定阈值（§5）、增删审批口径（§6）由本文决定，落选分支写在各自段落里。
>
> 本文回答「一条料是什么、它的名字怎么不撞、它住哪个席位、它必须填什么」。**它不回答**：卡怎么打（`cards-rules.md`）、效果怎么写（W3b，§7 留行）、数值多强（`balance.md`）、引擎有哪些动词（`engine.md`）、名字像不像这个世界（`world.md` §4.3）、重复检测的距离怎么算（`MILESTONE.md` 的 3D，本文只引不抄）、内容怎么设计（`content/<kind>.md` 的六节，见 `design.md` §2）。

## 0 本文的位置

- 本文是**类型登记处**：技能、羁绊、效果库、列表、AI 性格**不是独立类型**——技能住在角色版本的 `rule` 里，羁绊住在 `relations` 里，效果库是 `rule.effects` 的引用池，列表是视图，AI 性格属于座位（`META.md`「要素种类」）。它们不建文件、不建字段、不建唯一键、不建席位。
- 一条料 = 一条 L2 记录（`design.md` §3.1）。记录的形状由本文的字段字典（§3）与每类白名单（§3.2）唯一决定；三层的 guideline 在 `content/<kind>.md`，本文不写。
- 唯一键、字段、席位、查重的家都在本文；任何别处出现第二份即违规，改回指针。

## 1 身份模型（动笔前比过四种，落选三种）

**候选 A｜按名单。** 每个种类一张手写清单，条目按加入顺序拿号码，键就是号码或名字。省事、可读、跟人走。
落选：号码是人工分配的，合并 / 插入 / 删除后号段漂移，键不可复核；键里不携带任何差异信息，查重完全靠人眼，AC（「不存在同类两条可同键」）无法机械证明。

**候选 B｜按效果签名。** 键 = `rule.verbs` × `rule.timing` × 目标的规范化哈希，效果一样即同一键。
落选：身份变成「它做什么」，可数值一动、时机一改键就变，所有引用（`relations`、图鉴、存档、回放）同时断；一件料有主效果加隐藏效果时签名不唯一；也与「名字先有理由」相悖——先有效果才有身份，名字就没有位置。

**候选 C｜按幻想母题。** 键 = 〔母题 × 带 × 势力〕的坐标，同一幻想只能有一条。
落选：母题不是唯一事实（一条料常服务两张主题卡），判定要靠人读，键退化成口号；它能挡住「两条一样的幻想」，挡不住「两条同效果不同幻想」，正是最该挡的那一半挡不住。

**候选 D｜席位制键（选定）。** 身份 = **配额席位**（`<kind>/<tier>/<n>`，见 §4）；席位被占用时领一个由席位发放、终生不变的 `id`，键 = `<kind>/<id>`。席位回答「它在库存里坐哪、配额还剩几个」，id 回答「引用它时写什么」。
名字、效果签名、母题**都不是键**，它们是三条独立的查重层（§5）：键保证不撞，三层保证不重复。这样每个 AC 都有可跑的检查：键层是 schema 查询，其余三层是候选对生成 + 人工判定。

**落选分支的共同理由**：A 的键不可复核、B 的键不稳定、C 的键不可判定；席位制用配额承担「限量」、用 id 承担「稳定引用」，两个职责分开，所以三个失败模式都不发生。

### 1.1 键的三条硬规矩

1. **键一次发放，永不改。** 改名不动 `id`；换档要动席位（§6 的结构变更），旧 id 记在 `provenance.references` 里做迁移。
2. **`id` 不复用。** 删一条料，它的 id 作废，不许发给下一条（存档、图鉴、回放、分享码都按 id 记，`META.md` D1）。
3. **键是复合的**：`<kind>/<id>`。只写 id 不合格——两个种类可以有同 id。

### 1.2 版本怎么键（角色 ×3）

- 角色是**一条实体**，三个**版本**：唯一性与席位都在实体层（25 席，`META.md`：角色按 25 个计，×3 是版本）。
- 实体键 `role/<id>`；版本键 `role/<id>#v<n>`（n = 1–3）。版本键**只**用在引用具体技能 / 力量的场合（`rule.effects`、`relations`、平衡表）。
- `id` 只有一份：三版不是三条料，`id`、`slot`、`tier` 只在实体层出现一次。
- 字段切分：实体层唯一 —— `name`、`canon.*`、`presentation.*`、`charm.surface` / `charm.story` / `charm.identity`、`provenance.*`；版本层各一份 —— `version`、`rule.*`、`balance.*`、`mastery.*`、`charm.play`。同一字段两层各写一份即违规（两条记录打架时以实体层为准，并记缺陷）。
- 三版必须有可判定的差：差在 `content/role.md` 的轴上，不许三版只差数值（`design.md` §1.7「高档不是低档的加强版」的同一条理由）。差在哪条轴由 L1 写，本文只要求「写得出轴名」。
- 版本之间也过 §5 的效果层查重：三版共享一个 id，不共享签名。

## 2 种类登记（14 个，没别的）

`tier` 列：**分档** = 五档 T1 萌新 / T2 标准 / T3 热斗 / T4 大师 / T5 终末；**不分档** = `tier` 禁填。

| # | 种类 | 键式 | 版本 | 席位族名 | 席位名式 | 档 | 字段的第二个家 |
|---|---|---|---|---|---|---|---|
| 1 | 角色 | `role/<id>`（版本 `#v1–v3`） | ×3 | 角色席位 | `role/T<n>/<k>` | 分档 | — |
| 2 | 卡 | `card/<id>` | — | 卡族 | `card/T<n>/<k>` | 分档 | 字段全集见 `cards-rules.md`；本文只保键、席位、F1 与禁填 |
| 3 | 地图 | `map/<id>` | — | 地图位 | `map/T<n>/<k>` | 分档 | — |
| 4 | 建筑 | `building/<id>` | — | 建筑谱系 | `building/T<n>/<k>` | 分档 | — |
| 5 | 路 | `road/<id>` | — | 路段位 | `road/T<n>/<k>` | 分档 | — |
| 6 | 地（地面） | `ground/<id>` | — | 地格位 | `ground/T<n>/<k>` | 分档 | — |
| 7 | 地点（设施） | `site/<id>` | — | 设施位 | `site/T<n>/<k>` | 分档 | 与「设施」同表异名，名字以 `META.md` 库存为准 |
| 8 | 事件 | `event/<id>` | — | 事件位 | `event/T<n>/<k>` | 分档 | — |
| 9 | 随机事件 | `random/<id>` | — | 随机事件位 | `random/T<n>/<k>` | 分档 | — |
| 10 | 占卜效果 | `divine/<id>` | — | 签位 | `divine/T<n>/<k>` | 分档 | 条件侧见 #14 |
| 11 | 神仙 | `deity/<id>` | — | 神位 | `deity/T<n>/<k>` | 分档 | — |
| 12 | 状态 | `status/<id>` | — | 状态位 | `status/<k>` | 不分档 | — |
| 13 | 载具 | `vehicle/<id>` | — | 载具位 | `vehicle/T<n>/<k>` | 分档 | — |
| 14 | 占卜条件 | `condition/<id>` | — | 条件位 | `condition/<k>` | 不分档 | 只被 #10 引用，不能单独被玩家拿到 |

**不登记（写下来是为了以后不再问）**：技能、羁绊、效果、效果库、列表、标签、牌堆、AI 性格、座位、存档槽、成就、台词库、主题卡（主题卡的家在 `world.md` §5.1）。

## 3 字段清单

### 3.1 字段字典（字段 → 面，唯一一份）

「范围」列：**共用** = 14 类必填；**条件** = 只在该类白名单（§3.2）点名时出现。不在表内的字段一律不存在。

| 字段 | 面 | 范围 | 取值域 / 判定 |
|---|---|---|---|
| `id` | A4 | 共用 | ASCII slug；发放后不改、不复用 |
| `kind` | A4 | 共用 | §2 的 14 个枚举之一，无第 15 个 |
| `slot` | A4 | 共用 | §4 席位名式，且与 `kind` 同族 |
| `name` | A3（命名）· A4（唯一） | 共用 | 过 `world.md` §4.2 构词式 + §4.3 七条；同 kind 内唯一（§5 名字层） |
| `tier` | A4 | 共用（不分档两类禁填） | T1–T5 |
| `tags` | A4 | 条件 | 封闭词表，取值只能来自已登词表；新词先登词表再填 |
| `rule.verbs` | A1 | 共用 | `engine.md` 动词表，不许新词 |
| `rule.timing` | A1 | 共用 | `engine.md` 时机表 |
| `rule.effects` | A1 | 共用（可为空数组） | 效果引用，语法在 W3b（§7） |
| `rule.constraints` | A1 | 条件 | 文本或引用；占卜条件用它绑一个可被检查的属性 |
| `rule.hidden` | A1 + A3 | 条件 | 隐藏四件套之一，见 §3.3 |
| `canon.带` | A3 | 条件 | `world.md` §2.1 的五带枚举，一格只属一带 |
| `canon.faction` | A3 | 条件 | `world.md` §3.2 的九势力轴值 |
| `canon.bio` | A3 | 条件 | 来历的句子；长度按 `world.md` §4.5 |
| `canon.name_reason` | A3 | 共用 | 一句话，能用 `world.md` §4.2 的槽位复现这个名字 |
| `relations` | D2 | 条件 | 指向别的料的键（或版本键）的数组；空数组算填 |
| `presentation.silhouette/palette/icon` | B6 | 条件 | 引用素材 id；剪影要能画成 SVG |
| `presentation.lines` | B6 + B2 | 条件 | 世界内说法，句长按 `world.md` §4.5 |
| `presentation.motion` | B6 | 条件 | 动效档，取值来自 `PRODUCT.md` §0 |
| `charm.surface/play/story/table/collection/identity` | B7 | 条件 | 六格各自一句话；不许用「可爱 / 好玩」这类无判据词 |
| `balance.cost` | A2 | 条件 | 价格带引用（`balance.md`），不写裸数字 |
| `balance.power/counters/combos/niche` | A2 | 条件 | 强度档、克制、连招、成立局面 |
| `mastery.complexity/depth/learning_gate` | A2（+B5 引 `PRODUCT.md` 节奏） | 条件 | C0–C2 口径，与 `design.md` §1.5 同一批 |
| `provenance.origin` | D3 | 共用 | 谁写的、从哪个母题 / 参考来 |
| `provenance.references` | D3 | 条件 | 含主题卡编号（`world.md` §5.1）时才算有幻想来源 |
| `provenance.author` | D3 | 条件 | 人 / agent 标识 |
| `provenance.status` | D3 | 共用 | draft → reviewed → accepted，三值 |
| `version` | A4 | 条件（角色必填） | v1–v3，见 §1.2 |

**面的边界三条**（违反即字段放错家）：费用只在 A2，A2 只对 物 / 流 / 料 成立 → 料里只有「有价可买」的那几类能填 `balance.cost`；魅力只在 B7，只对可挑选内容成立（`content/03`：角色、卡、事件、地图、建筑，加 `world.md` §5.2 判为 B7 ✓ 的神仙 / 载具 / 占卜效果）；`tier / power / complexity / mastery` 四个轴不许互相代替（`content/07`）。

**无主字段判据**：字典里没有一行「面」是空的；每类白名单点到的字段都在字典里；字典里有、白名单没点到的，在该类里就是禁填。

### 3.2 每类白名单（必填增量 / 可填 / 禁填）

共用核（下面不再重复）：`id`、`kind`、`slot`、`name`、`tier`（#12 #14 除外）、`rule.verbs`、`rule.timing`、`rule.effects`、`canon.name_reason`、`provenance.origin`、`provenance.status`。

| 种类 | 必填增量 | 可填（非必填） | 禁填（出现即不合格，空值也算出现） |
|---|---|---|---|
| 角色 | `version`、`canon.带`、`canon.bio`、`charm.play`、`charm.story`、`mastery.complexity`、`provenance.references`（含主题卡） | `canon.faction`、`relations`、`presentation.*`、`charm.surface/table/collection/identity`、`balance.power/counters/combos/niche`、`mastery.depth/learning_gate`、`rule.constraints`、`tags`、隐藏四件套 | `balance.cost` |
| 卡 | `balance.cost`、`charm.surface`、`charm.play`、`presentation.*` | 其余条件字段（禁填列除外） | `canon.带`、`version`、`mastery.*` |
| 地图 | `canon.带`、`canon.bio`、`presentation.silhouette`、`presentation.palette`、`charm.story`、`provenance.references`（含主题卡） | `canon.faction`、`relations`、`charm.*` 其余、`mastery.learning_gate`、`tags` | `balance.cost`、`version` |
| 建筑 | `canon.带`、`canon.faction`、`canon.bio`、`balance.cost`、`presentation.*`、`charm.play`、`provenance.references`（含主题卡） | `relations`、`charm.*` 其余、`balance.power/counters/combos/niche`、`mastery.*`、`tags`、隐藏四件套 | `version` |
| 路 | `canon.带`、`presentation.icon`、`provenance.references` | `presentation.*` 其余、`relations`、`rule.constraints`、`balance.power/niche`、`tags`、隐藏四件套 | `charm.*`、`balance.cost`、`canon.faction`、`version` |
| 地 | `canon.带`、`balance.cost`、`presentation.icon` | `presentation.*` 其余、`relations`、`balance.power/niche`、`tags`、隐藏四件套 | `charm.*`、`canon.faction`、`version` |
| 地点 | `canon.带`、`canon.faction`、`balance.cost`、`presentation.icon` | `relations`、`balance.power/niche`、`tags`、`rule.constraints` | `charm.*`、`version` |
| 事件 | `canon.带`、`canon.bio`、`charm.table`、`charm.story`、`provenance.references`（含主题卡） | `relations`、`presentation.icon`、`charm.*` 其余、`balance.power/niche`、`tags`、隐藏四件套 | `balance.cost`、`version` |
| 随机事件 | `canon.带`、`canon.bio`、`charm.table` | `relations`、`presentation.icon`、`charm.*` 其余、`tags` | `balance.cost`、`version`、`provenance.references`（无主题卡——随机事件按带抽，不按母题写） |
| 占卜效果 | `canon.bio`、`charm.story`、`provenance.references`（含主题卡） | `canon.带`、`relations`、`presentation.icon`、`charm.*` 其余、`balance.power/niche`、`mastery.learning_gate` | `balance.cost`、`version` |
| 神仙 | `canon.带`、`canon.faction`、`canon.bio`、`presentation.*`、`charm.story`、`provenance.references`（含主题卡） | `relations`、`charm.*` 其余、`balance.power/counters`、`mastery.learning_gate`、`tags`、隐藏四件套 | `balance.cost`、`version` |
| 状态 | `canon.bio`（谁造成的 = 出处）、`presentation.icon` | `rule.constraints`、`relations`、`balance.power/niche`、`tags` | `tier`、`charm.*`、`balance.cost`、`canon.带`、`canon.faction`、`version`、`presentation.lines/motion` |
| 载具 | `canon.带`、`balance.cost`、`presentation.*`、`charm.play`、`provenance.references`（含主题卡） | `relations`、`charm.*` 其余、`balance.power/counters`、`mastery.*`、`tags`、隐藏四件套 | `version` |
| 占卜条件 | `rule.constraints`（绑一个可被检查的属性） | `rule.effects`、`tags`、`relations` | `tier`、`charm.*`、`balance.*`、`presentation.*`、`canon.带`、`canon.faction`、`canon.bio`、`version`、`provenance.references` |

**白名单是生成出来的，不是口头约定**：L2 的 schema 由「共用核 ∪ 该类必填增量 ∪ 该类可填」逐类拼出；记录里出现集合外的键，schema 报错。这是「不能填的字段不许出现在该种类」的唯一执行方式。

### 3.3 隐藏四件套（跨类的强制搭配）

`rule.hidden`、`canon.hints`、`discoverability`、`spoiler` 四个字段**填一即四件全填**（`content/12`：没有可见线索的隐藏规则不是惊喜，是 bug）。四件套的 `rule.hidden` 只能用 `engine.md` 已有的动词 / 时机 / 状态组合；需要新例外的，走设计变更（`design.md` §3.1：下层发现上层缺东西，往上提）。四件套只出现在 §3.2「可填」列点名了它的种类里。

## 4 槽位表（骨架：表头 + 填空规则）

### 4.1 席位总量（派生值）

| 种类 | 席位族名 | 席位名式 | 每档席位数 | 总席位（下限） | 库存目标 |
|---|---|---|---|---|---|
| 角色 | 角色席位 | `role/T<n>/<k>` | 5 | 25 | 25 |
| 卡 | 卡族 | `card/T<n>/<k>` | 5 | 25 | 103 |
| 地图 | 地图位 | `map/T<n>/<k>` | 3 | 15 | 15 |
| 建筑 | 建筑谱系 | `building/T<n>/<k>` | 8 | 40 | 46 |
| 路 | 路段位 | `road/T<n>/<k>` | 5 | 25 | 38 |
| 地 | 地格位 | `ground/T<n>/<k>` | 5 | 25 | 25 |
| 地点 | 设施位 | `site/T<n>/<k>` | 5 | 25 | 27 |
| 事件 | 事件位 | `event/T<n>/<k>` | 5 | 25 | 30 |
| 随机事件 | 随机事件位 | `random/T<n>/<k>` | 5 | 25 | 25 |
| 占卜效果 | 签位 | `divine/T<n>/<k>` | 5 | 25 | 27 |
| 神仙 | 神位 | `deity/T<n>/<k>` | 5 | 25 | 25 |
| 状态 | 状态位 | `status/<k>` | —（不分档） | 19 | 19 |
| 载具 | 载具位 | `vehicle/T<n>/<k>` | 1 | 5 | 5 |
| 占卜条件 | 条件位 | `condition/<k>` | —（不分档） | 29 | 29 |

**数字的源头**：每档下限 → `design.md` §1.7 表（本文不重抄，本表是它的翻译）；库存目标 → `META.md`「事实」条的全量设计库存。**两处不一致时改本表，不改源头**；本表与 §1.7 不一致即本文缺陷。乘不出来或除不尽的（不分档两类）席位不按档切。

### 4.2 席位记录（填空用表头，一行一席）

| 列 | 填什么 | 由谁读写 |
|---|---|---|
| `slot` | §4.1 的名字式，`<n>` 从 1 起、连续、不复用 | 席位表（配额） |
| `kind` | §2 枚举 | 席位表 |
| `state` | `空` / `占用` / `烧毁`（删除过，id 作废） | 席位表 |
| `id` | 占用时 = 该料的 `id`；空 / 烧毁时留空 | 席位表 |
| `name` | 占用时 = 该料的 `name`（便于人读，真值在 L2 记录里） | 席位表 |
| `占位日` | 首次占用日；只记一次 | 席位表 |

**填空规则（全部可机械检查）**

1. 一个 `slot` 至多被一个 `id` 占用；一个 `id` 至多占一个 `slot`。双向唯一。
2. **先到先得，不预留**：空席就是空席，不写「留给某个角色」，也不写草案名（`world.md` §5.2：「示例不预占名字」）。留白是 §7 的立场，不是席位表的功能。
3. **占位即锁**：`state` 从 `空` 变 `占用` 后，不许第二次占用、不许改 `slot`、不许把 `id` 让给别的料；要换档或换族 = 删除旧席（`烧毁`）+ 新占一席。
4. **空席是缺口，不是许可**：空席进覆盖审计，按 §1.7 的下限计数；缺口数 > 0 时该种类不许标 `accepted`。
5. **满席不加条**：某档席位占满后要再进一条，必须先做结构变更（§6.3），不许临时加第 6 个角色席位。
6. `烧毁` 的席不再启用（同 id 不复用的同一条理由：存档 / 图鉴 / 回放按 id 记，`META.md` D1）。
7. 席位的差异来源由 L1 的轴决定（`design.md` §2.4「一档之内条目的差异来源」），席位表只管名额，不管内容。

## 5 唯一性与覆盖

### 5.1 四道闸（一道硬约束 + 三层查重）

**闸 0｜键层（硬，机械）。** `<kind>/<id>` 全局唯一；`slot` 双向唯一（§4.2 规则 1）；同 kind 内 `name` 唯一。检查 = 一条静态查询，输出重复对；有任何一对即 FAIL。**这一层永远不许靠人眼。**

**闸 1｜名字层。** 先按 `world.md` §4.3 判「像不像这个世界」（N1–N7，那是命名法，不是查重），再查撞：
- 规范化后完全相等（去空白、繁简归一、去器形 / 形制后缀）= 撞名 → FAIL，改一个。
- 与同 kind 另一条**共享 ≥2 个槽位词根**（`world.md` §4.2 的构词式里同位置的词）= 近名 → 进人工审查，判「同一幻想的两个叫法」还是「合理同族」。
- 本条阈值是本文的决定：词根位置化之后共享数可计算，所以近名能自动出候选对，人只需要判。

**闸 2｜效果层（只引不抄）。** 同 kind 两两算 `MILESTONE.md` 的 **3D 距离**，低于门槛的对进人工审查，结论只有两种：合并成一条，或改到距离过关。本文不重述 3D 怎么算——那是 `MILESTONE.md` 的家，出现第二份即违规。触发时机：新增一条或改过 `rule.*` 之后。

**闸 3｜幻想层。** 幻想 = 〔母题 × 带 × 势力〕，母题的定义与主题卡在 `world.md` §5.1。查法：同 kind 内同一三元组只允许一条；跨 kind 允许（一张主题卡本来就服务多种料）。发起靠 `provenance.references` 里必须写主题卡编号（§3.2 已把它列为六类的必填），所以这条查重是**字段查询**，不是回忆。

**四道闸的关系**：闸 0 保证「不撞」，闸 1–3 保证「不重复」。撞了是 bug，重复是浪费；两种都不许用「反正不一样」放行。

### 5.2 覆盖下限

- 每档下限与复杂度下限 → `design.md` §1.7（只指，不抄）。本文的 §4.1 是它的席位翻译。
- 库存目标 → `META.md`「事实」条。下限是门槛（不到就是缺口），目标是目标量（上不封顶），两件事两个家。
- 审计动作：按 kind × 档数 `占用` 席位，与 §1.7 逐格比；缺口、超目标、只差数值的条目占比三类各出一行。审计不是本文的活，本文只规定「席位数是这个比的分子」。

## 6 新增与删除一条料

### 6.1 新增（七步，顺序不许跳）

1. **查重前置**：先跑闸 0–3（§5.1），出候选对；有撞先解决，不进入下步。
2. **要席位**：在 §4.1 里找该 kind、该档的 `空` 席。找不到 `空` 席 → 停下，走 §6.3（结构变更），不许挤席位。
3. **发 id**：占席，`slot` / `state` / `id` / `name` / `占位日` 五列落表；`id` 从此不可改。
4. **填字段**：按 §3.2 白名单填满「共用核 + 必填增量」；`provenance.status` = `draft`。
5. **过 L1**：取值落在 `content/<kind>.md` 的轴上（§2.1），差异来自 L1 点名的那条槽位（§2.4）。L1 还没成文时，按 §3.2 白名单 + §5.1 四闸先填，L1 成文后回填轴名。
6. **过 schema**：白名单外的键、禁填字段、空的必填项，任一条即 FAIL（§3.2 末段）。
7. **提状态**：`reviewed` 要过闸 1–3 的人工结论各一行；`accepted` 要该 kind 该档席位无缺口（§4.2 规则 4）。

### 6.2 删除

1. **引用检查**：反向查 `relations` 与版本键，列出被谁引用；有引用先替换或一并删，不许留悬空键。
2. **改变量**：删的是下限内的条目 → 覆盖立刻不够 → 二选一：补一条（走 §6.1），或下调 `design.md` §1.7 并在其 §4 决策日志记一行。**不许静默删。**
3. **席位**：`state` 改 `烧毁`，`id` 列保留（记录作废事实），`name` 清空。
4. **id 作废**：不复用（§1.1 规则 2）。
5. **悬空检查**：删完重跑闸 0–3，确认没有一对因删除而变成「仅剩的那条重复」。

### 6.3 什么时候才动槽位表（结构变更）

结构变更 = 改 §2 的种类表 / §3.1 字段字典 / §4.1 的席位数量或名式 / §5 的闸。三种触发：

| 触发 | 动作 | 谁批 |
|---|---|---|
| 某档席位占满，要再进一条 | 加席 → 改 §4.1 该行 | 项目所有者（`META.md`「事实」条的库存与 `design.md` §1.7 的下限一起动，两个家都要改） |
| 删了某档一条且下限不变 | 席改 `烧毁`，总量减一 → 回 §6.2 第 2 步 | 设计者自行（在 §1.7 内） |
| 出现一个字段 / 一类料装不进去 | 先回 §3.2 找是不是放错了种类；确属新形态 → 停止，提给项目所有者（`design.md` §3.1：下层发现上层缺东西，往上提，不在本层解决） | 项目所有者 |

**其余一切改动不动槽位表**：改数值、改文案、改效果、改名（id 不动）、调 `tier` 之外的可选字段，都只是 L2 记录的编辑。

**审批口径**：起草 = 设计者或 agent；`accepted` 与一切结构变更 = 项目所有者（单人维护，`META.md`）。批量新增（一次 > 5 条）先跑一次覆盖预览，再落席位。

## 7 自检（本文被引用前跑一遍）

1. §2 的 14 行每行都有键式、席位族名、席位名式、档标记。
2. §3.1 每行「面」都非空，且面名来自 `META.md` 的 21 面。
3. §3.2 每行的必填增量都在 §3.1 里；禁填与可填不重叠；共用核字段不出现在任何一类的禁填里。
4. §4.1 的每档席位数与 `design.md` §1.7 逐格相乘相等；不分档两类的总数与 §1.7 相等。
5. §5.1 闸 0 的检查能写成一条查询；闸 2 只出现 `MILESTONE.md` 的指针，没有复制它的算法。
6. §6.3 的三种触发各自指出改哪一节、谁批。
7. 本文无具体条目名、无具体数值（价格、强度、效果量）。

## （效果引用语法：W3b 写）
