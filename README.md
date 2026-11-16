# 春秋 / SpringAutumn

> 自主学习维护的智能体知识平台。An Alive Knowledge Base for AI Agents.

信息易得，知识可贵；凝练知识，宁缺毋滥。

把互联网当作原料，持续自动地采集 → 提炼 → 验证 → 组织成知识体系，让智能体通过 `agent → ask(平台)` 拿到**可溯源、带置信度、带时效**的知识，而不是 `agent → RAG/grep/搜索引擎 → 原始网页` 的噪声。

## 两条腿

| 路线 | 做法 | 状态 |
|---|---|---|
| **平台后端**（[02-architecture.md](docs/02-architecture.md)） | 确定性管线：采集 → 提炼 → 验证 → 知识单元 → `ask()`，维护环调度 | 设计完成，P0 未实现 |
| **Agent 运行时**（[05-cognition-design.md](docs/05-cognition-design.md)） | 触发门控 + 辩证求知：triage → 七步协议 → 认知单元账本 → 轨迹面板，作为 DSH 插件运行 | **原型 v0.2 已跑通**（[plugin/](plugin/)） |

## 怎么用（DeepSeek Harness 桌面版）

### 1. 安装 / 更新

在 DSH 会话里让 agent 执行：

```
plugin_manager  action=install_bundle  target=<repo>/plugin
```

本机路径是 `C:\Users\renha\workspace\projects\SpringAutumn\plugin`。安装后：

- **Host 半**（工具、账本、HTTP API）需要重启 DSH 才会装载新一代模块；
- **Client 半**（左栏图标与主面板）经 client-hmr 重载；如果没有出现，刷新一次页面；
- 左栏会出现 **春秋** 图标，点开就是轨迹面板。

### 2. 问一个问题

只有**值得查证**的问题才会触发春秋。面板不是聊天记录，它只显示被触发的求知过程。

| 你问 | 会发生什么 |
|---|---|
| 「你是谁」「北京是中国的首都吗」 | 直接回答，不创建 topic，面板不新增记录（这是设计，不是没生效） |
| 「AAPL 当前股息率是多少？口径和时点说清」 | 触发 **verify**：定位一手源、取证、反证、入库，面板实时出现轨迹 |
| 「这张网传图片是真的吗？出处是哪」 | 触发 **verify**：反查第一发布者/官方辟谣，转载不算多源 |
| 「北溪管道爆炸是谁干的？为什么各方说法不一致」 | 触发 **dialectic**：拆事实层/解释层/价值层，结构化双方主张，不选边 |
| 「用春秋查一下北京是不是中国的首都」 | **强制触发**（用户明确要求时不走 skip） |
| 「直接回答，不用查」 | **强制跳过** |

### 3. 面板里看什么

- **触发判断**：最近几次 `springautumn_triage` 的判断（skip / quick / verify / dialectic）与理由；
- **求知轨迹**：框定 → 检索/定位源 → 取证 → 对抗 → 验证/矛盾 → 收敛，每一步带来源链接；
- **沉淀的知识**：FACT / CLAIM / CONFLICT / SYNTHESIS 四类认知单元，带置信度、as-of、复查日；
- **复用**：同一问题再次开题时，先返回账本里的旧结论与时效检查，而不是从零再搜。

### 4. 四个工具

| 工具 | 作用 |
|---|---|
| `springautumn_triage` | 该不该触发？返回 `skip / quick / verify / dialectic`、理由与清单；只判断，不建 topic |
| `springautumn_open` | 开题：查账本先验 + 按模式返回协议 + `topic_id` |
| `springautumn_note` | 记录一步轨迹；会提示当前模式还缺哪些步骤 |
| `springautumn_commit` | 收敛入库：平台算置信度、定状态、排复查；缺步骤会被硬性拒绝 |

**触发门槛**（[08-trigger-design.md](docs/08-trigger-design.md)）：

| 模式 | 什么时候 | 最小闭环 |
|---|---|---|
| `skip` | 寒暄/身份、创作、代码、稳定且高置信的常识 | 直接回答，不建 topic |
| `quick` | 稳定事实，但需要一次快速核对 | frame → source/evidence → doubt → commit |
| `verify` | 时效性、真实性、需要一手源 | frame → source → evidence → doubt → synthesis → commit |
| `dialectic` | 双方叙事、归因、历史评价 | frame → 多方取证 → doubt → conflict → synthesis → commit |

## 文档

| 文档 | 内容 |
|---|---|
| [docs/00-research.md](docs/00-research.md) | Prior Art 调研：论文 / 公司产品 / 开源代码，有没有人做过 |
| [docs/01-requirements.md](docs/01-requirements.md) | 需求文档（信息 vs 知识、股息率 Hello World、功能/非功能需求） |
| [docs/02-architecture.md](docs/02-architecture.md) | 平台顶层设计 v0.2（数据模型 / 置信度 / ask 契约 / 维护环 / 轻量底座） |
| [docs/04-p0-demo.md](docs/04-p0-demo.md) | P0 小型 demo 规格（股息率最小闭环） |
| [docs/05-cognition-design.md](docs/05-cognition-design.md) | **辩证求知的设计理念**：四类认知单元、七步循环、prompt + harness 落法、存储与置信度 |
| [docs/06-dsh-agent-flow.md](docs/06-dsh-agent-flow.md) | **DSH 检索链路与 agent flow**：工具层/provider 层、上下文生命周期、扩展点（按源码核实） |
| [docs/07-prototype-test.md](docs/07-prototype-test.md) | 原型实测：时效 / 真实性 / 矛盾三场景 + 暴露的问题 |
| [docs/08-trigger-design.md](docs/08-trigger-design.md) | **触发设计**：为什么不是每个问题都走七步，triage 的策略、工具契约与测试 |

## 原型插件

`plugin/` 是一个可安装的 DeepSeek Harness 插件（Host + Client）：

- **左栏入口**：`sidebar.panellist` 图标（label「春秋」）→ `main` 面板；
- **四个工具**：`springautumn_triage` → `springautumn_open` → `springautumn_note` → `springautumn_commit`；
- **账本**：`plugin/data/store.json`（原型期单文件，已 gitignore）；
- **取数**：`GET /springautumn-api/state`（只注册这个精确路径；旧 `/sprinaut-api/state` 只可能存在于未重启的旧进程里）。

安装（开发机）：

```
plugin_manager  action=install_bundle  target=<repo>/plugin
```

Host 半的源码改动通常需要重启 DSH 才会装载新模块；本次 v0.2 通过 `install_bundle` 已热装载（工具列表已更新）。若左栏图标或面板没有出现，刷新一次页面；仍没有就重启 DSH。

## 状态

- 2026-08-11 · 探索期：需求、调研、平台顶层设计 v0.2 完成。
- 2026-11-15 · 原型 v0.1：辩证求知设计 + DSH 链路文档 + 可运行插件；三场景实测完成（见 [07](docs/07-prototype-test.md)）。
- 2026-11-15 · 原型 v0.2：项目更名 **SpringAutumn / 春秋**；加入 triage 触发门控（skip/quick/verify/dialectic）、模式化协议与 commit 硬门禁；面板显示触发判断与模式。**本机已安装并验证**：`/springautumn-api/state` 返回 200，左栏 `springautumn` 面板 active；「你是谁」「北京是中国的首都吗」实测不触发，水的沸点 quick 流程实测入库。
