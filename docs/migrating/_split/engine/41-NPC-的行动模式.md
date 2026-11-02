---
src: docs/migrating/REQUIREMENT/engine.md#14.5 NPC 的行动模式
out: docs/REQUIREMENT/engine.md
element: 基座.玩法语法
face: [A1, A4, A6]
level: element
note: NPC 四种行动模式及其触发时机与行动
---
### 14.5 NPC 的行动模式

NPC 只会用下面四种模式之一。每个会跑的事件在 `REQUIREMENT/generated/events.md` 里指定它用哪种模式、在什么时机。

| 模式 | 触发时机 | 行动 |
|---|---|---|
| **到期离体** | 角色回合结束 | 变成移动态，跑动，落脚 |
| **事件后离开** | 事件结算完 | 变成移动态，跑动，落脚 |
| **交换反应** | 和角色交换时 | 结算自身效果，然后跑动，落脚 |
| **路线移动** | 每名参赛者回合结束 | 沿路线换位固定步数 |

四种模式都只做换位和落脚，不新增移动方式。

---

