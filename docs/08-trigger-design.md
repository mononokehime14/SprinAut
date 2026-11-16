# 春秋 / SpringAutumn — 触发设计：不是每个问题都值得查

> 版本：v0.1（随插件 v0.2）
> 日期：2026-11-15
> 前置：[05-cognition-design.md](05-cognition-design.md)（触发之后怎么想）· [07-prototype-test.md](07-prototype-test.md)（实测）
> 一句话：**把"要不要启动求知流程"从模型的隐含判断，变成一个可审计、可测试、可覆盖的显式步骤。**

---

## 1. 问题

七步求知流程很贵：定位一手源、主动找反证、结构化矛盾、入库、排复查。它对" AAPL 当前股息率"是必要的，对下面这些问题则是浪费甚至有害：

- 「你是谁」——身份/寒暄，模型直接答；
- 「北京是中国的首都吗」——稳定常识，模型置信度很高；
- 「帮我写一首诗」——创作任务，不需要外部证据；
- 「这个函数为什么报错」——代码/操作任务，需要看代码而不是查网页。

如果每个问题都走春秋，会出现三个坏结果：

1. **慢**：多轮检索与工具调用；
2. **吵**：面板塞满无意义的"轨迹"；
3. **假**：为了走流程而给简单问题编造"证据"，反而降低可信度。

反过来，如果完全靠模型自觉，模型会在该查的时候偷懒（v0.1 实测已观察到：它想跳过"反证"）。所以需要一个**既不误触发、也不漏触发**的门。

---

## 2. 设计原则

1. **先判断，再求知**：triage 在 open 之前；skip 不建 topic。
2. **模型提供语义，平台提供门槛**：模型判断问题类型与自身置信度；平台按固定表给模式，避免"模型说自己不用查"就绕过。
3. **关键词只上调，不下降**：命中"当前/网传/谁干的"等信号时，至少 verify/dialectic；但创意/代码任务不被关键词误伤。
4. **模式决定最小闭环**：quick/verify/dialectic 各有硬性步骤，commit 缺步骤直接拒绝。
5. **可审计**：每次 triage 写成 decision（问题、类型、置信度、模式、理由、命中信号）；open 用 `triage_id` 关联，面板可见。
6. **用户可覆盖**：用户说"用春秋查一下/别凭记忆"则强制触发；说"直接回答/不用查"则强制跳过。

---

## 3. 四种模式

| 模式 | 定义 | 典型问题 | 最小闭环 |
|---|---|---|---|
| **skip** | 不需要外部证据，或答案稳定且高置信 | 你是谁；北京是中国的首都吗；写一首诗；修这个报错 | 直接回答，不建 topic |
| **quick** | 稳定事实，但需要一次快速核对 | 水的沸点；某国首都是哪；某定义是谁提出的 | frame → source/evidence → doubt → commit |
| **verify** | 答案会过期、可能被伪造、需要一手源 | 当前股息率；最新统计；网传图片真假；某公司财报 | frame → source → evidence → doubt → synthesis → commit |
| **dialectic** | 存在不相容的叙事/归因，正确答案是"分歧的精确位置" | 北溪是谁干的；历史事件责任；双方为何各执一词 | frame → 多方取证 → doubt → conflict → synthesis → commit |

`quick` 不是"降级版 verify"，而是**缩小范围**：只回答被问到的那个点，不扩写成研究报告。

---

## 4. 策略表：类型 × 置信度 → 模式

模型调用 `springautumn_triage` 时提供两个语义信号：

- `kind`：chat / creative / code / stable_fact / analysis / time_sensitive / authenticity / contested；
- `confidence`：high / medium / low（"不查也能答对"的置信度）。

平台按 `BASE_MODE` 给基础模式：

| kind \ confidence | high | medium | low |
|---|---|---|---|
| chat | skip | skip | skip |
| creative | skip | skip | skip |
| code | skip | skip | skip |
| stable_fact | **skip** | quick | verify |
| analysis | quick | verify | verify |
| time_sensitive | verify | verify | verify |
| authenticity | verify | verify | verify |
| contested | dialectic | dialectic | dialectic |

然后叠加关键词信号（仅对非 creative/code）：

| 信号 | 命中示例 | 最低模式 |
|---|---|---|
| 争议性 | 谁干的、双方、争议、冲突、战争、领土、历史、评价、归因、叙事 | dialectic |
| 真实性 | 真的吗、网传、谣言、辟谣、图片、视频、截图、伪造、AI 生成、出处 | verify |
| 时效性 | 最新、当前、今天、实时、股价、汇率、利率、房价、油价、股息、财报、同比、天气、比分 | verify |

模式只上调不下降。例：

- 「北京是中国的首都吗」：stable_fact + high，无信号 → **skip**；
- 「北京是中国的首都吗」但模型标 low → verify（模型不自信时宁可查）；
- 「AAPL 当前股息率」：stable_fact + high，命中"当前/股息" → **verify**；
- 「这张最近流行的图片是真的吗」：authenticity + high → verify；
- 「北溪管道爆炸是谁干的」：contested + high → dialectic；
- 「写一首关于春天和战争的诗歌」：creative + high，关键词不参与 → **skip**。

---

## 5. 流程

```
用户问题
  │
  ├─ 用户明确说"直接回答/不用查" ────────────────→ skip（直接答）
  │
  ├─ 用户明确说"用春秋/查证一下/别凭记忆" ──────→ 强制触发（至少 verify）
  │
  └─ 模型静默自检
        │
        ├─ 明显 skip ───────────────────────────→ 直接答，不调用工具
        │
        └─ 拿不准 / 明显触发
              │
              └─ springautumn_triage(question, kind, confidence)
                    │
                    ├─ skip ────────────────────→ 直接答，不建 topic
                    ├─ quick/verify/dialectic
                    │     │
                    │     └─ springautumn_open(question, mode, triage_id, trigger)
                    │           │
                    │           ├─ 账本已有结论？→ 返回先验 + 时效检查
                    │           └─ 无 → 建 topic，返回当前模式清单
                    │
                    └─ springautumn_note × N（按清单）
                          │
                          └─ springautumn_commit（平台算置信度；缺步骤硬拒绝）
```

**为什么 triage 不是强制的第一步？** 因为「你是谁」不应该产生一次工具调用。模型可以先按规则静默判断；只有边界情况才调 triage。这样既省一次调用，又保留升级为显式判断的路径。

---

## 6. 工具契约

### 6.1 `springautumn_triage`

输入：

| 参数 | 类型 | 说明 |
|---|---|---|
| `question` | string | 要判断的问题 |
| `kind` | enum | 见 §4 |
| `confidence` | enum | high / medium / low |
| `reason` | string? | 为什么这样归类 |

输出（文本，同时写 decision）：

```
decision_id: d_...
触发判断: verify（验证）
理由: 类型=stable_fact；置信=high；基础判断=不触发；命中信号=时效性；上调为=验证
清单: frame → source → evidence → doubt
建议: 调用 springautumn_open(mode="verify")；定位一手源，至少一条 doubt，再 commit。
下一步: springautumn_open(question=..., mode="verify", triage_id="d_...", trigger="时效性")
```

**它不检索、不建 topic、不改知识**，只做判断并留痕。

### 6.2 `springautumn_open`

新增参数：

| 参数 | 类型 | 说明 |
|---|---|---|
| `mode` | quick/verify/dialectic? | 省略时按 `triage_id` 或默认 verify |
| `triage_id` | string? | 关联判断；平台以该判断为准，防止绕过 |
| `trigger` | string? | 为什么触发，写入面板 |

行为：

- 如果 `triage_id` 对应 skip → **拒绝开题**；
- 如果 `triage_id` 与 question 相似度过低 → 拒绝（防止复用不相干判断）；
- 如果账本已有同一问题：
  - 已收敛 → 返回旧结论 + 到期单元提示，不重复建 topic；
  - 未收敛 → 复用该 topic；
- 新建 topic 时记录 `mode`、`trigger`、`triage_id`。

### 6.3 `springautumn_note`

按当前模式计算缺失步骤并提示：

- quick：frame；source 或 evidence；doubt；
- verify：frame；source；evidence；doubt；synthesis；
- dialectic：frame；source 或 evidence；doubt；conflict；synthesis。

### 6.4 `springautumn_commit`

硬门禁：

| 模式 | 缺什么就拒绝 |
|---|---|
| quick | frame / (source\|evidence) / doubt |
| verify | frame / source / evidence / doubt / synthesis |
| dialectic | 上面 + conflict / synthesis；且 units 里至少一条 conflict + 一条 synthesis |

另外：

- `fact` 必须有 evidence；
- `conflict` 必须有 ≥2 方 sides，每方有 claim；
- `synthesis` 必须写 common_ground / unresolved / what_would_change；
- `claim` 的 `verdict=false` 入库为 `refuted`，但置信度仍表示"证据强度"。

---

## 7. Prompt 落法

system prompt 片段只写"可检查的规则"，不写形容词：

```
【先判断，再回答】
- 直接回答，不调用春秋：寒暄/身份（"你是谁"）、创作、代码、操作类任务；
  以及稳定的高置信常识（如"北京是中国的首都吗"）。
- 触发春秋：时效性、真实性、矛盾性。
- 拿不准时先 springautumn_triage(question, kind, confidence)；
  skip 就直接答；quick/verify/dialectic 再 springautumn_open(mode=..., triage_id=...)。
- 用户明确说"用春秋/查证一下/别凭记忆"时，即使问题简单也要触发；
  用户说"直接回答/不用查"时不要触发。
```

反例（无效）："请判断问题是否需要验证。"——没有可执行判据。
正例（有效）："命中'当前/网传/谁干的'时至少 verify/dialectic；`springautumn_commit` 会拒绝缺步骤的提交。"

---

## 8. 测试

`tests/host.test.mjs` 用临时账本测了 20 个用例（详见 [07 §9](07-prototype-test.md)）：

- 8 个典型问题的 triage 期望；
- skip 不能 open；
- triage_id 不能复用到不相干问题；
- quick 闭环；
- verify 缺步骤被拒；
- dialectic 缺 conflict/synthesis 被拒；
- dialectic 完整入库；
- 同问题复用 topic。

**未验证**：模型在真实会话中是否按规则触发。这是下一步最重要的实测项——策略正确不等于模型执行正确。

---

## 9. 已知边界与下一步

1. **模型可能静默 skip 且不留痕**：面板只看到 triage 调用；下一步在 `agent/pre-step` 做自动预判（只记录，不强制），让所有问题都有判断记录。
2. **关键词会误伤**：例如"历史"出现在"历史股价"里会推向 dialectic；目前靠 creative/code 豁免与模型 kind 修正，后续可加分词/领域规则。
3. **triage 仍然是模型自评**：`confidence` 可能过度自信；下一步可用"问题特征 + 账本命中 + 检索成本"做校准，而不是只依赖模型。
4. **强制触发/跳过是提示词约定**，不是硬开关；如果要做成硬开关，需要在前端加一个 per-session 的 toggle（Host 配置或工具参数），属于 P1。
5. **自动维护环**：到期单元的未来重跑仍不在 v0.2 范围；触发门控只决定"这次要不要查"。
