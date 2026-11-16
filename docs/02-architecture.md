# 春秋 / SpringAutumn — 顶层设计 v0.2

> 版本：v0.2（核心设计已锁定；P0 demo 规格见 [04-p0-demo.md](04-p0-demo.md)）
> 日期：2026-08-11
> 前置文档：[01-requirements.md](01-requirements.md) · [00-research.md](00-research.md)
> **决策状态**：数据模型 / 置信度公式 / ask 契约 / 维护环 v1 / 轻量底座 / 金融 v1 管线 —— 已锁定 ✅；图谱与 Graphiti 推迟到 scale 阶段；质量反馈回流与异步补白推迟到 P1。

---

## 1. 设计原则

1. **知识为中心，图谱优先**：实体是骨架，事实挂实体上，关系连实体——研究类查询靠图遍历，而非靠语义拼凑。
2. **溯源是信仰**：每一个知识单元都能回放到"哪个来源、哪次抓取、哪次提炼、哪些源参与了验证"。没有证据链的回答不允许存在。
3. **宁缺毋滥**：低置信度就明说；"不知道"是合法答案；绝不编造。
4. **生命周期显式化**：draft → verified → stale → expired → retired，加上 `valid_from/valid_to` 双时态——这是和 RAG 语料的根本分水岭。
5. **需求驱动采集**：知识库由查询驱动生长（反应式补白），配预算约束。不爬全网，只养"被问到且需要"的知识。
6. **领域可插拔**：金融是第一个领域，但不是唯一一个。schema 与验证规则按领域注册。

---

## 2. 总体架构（分层）

```
┌──────────────────────────────────────────────────────────┐
│  消费层  Agents（ask()/entity()/graph()） · 人工问答 UI     │
├──────────────────────────────────────────────────────────┤
│  服务层  查询路由 · 实体解析 · 置信门控 · 证据包组装 · as-of │
├──────────────────────────────────────────────────────────┤
│  知识层  Knowledge Graph · Timeseries · 文档+向量 · 版本/回放│
├──────────────────────────────────────────────────────────┤
│  信任层  交叉验证 · 权威加权 · 规则校验 · 冲突裁决 · 复核队列 │
├──────────────────────────────────────────────────────────┤
│  提炼层  抽取(实体/事实/时序/事件) · 口径识别 · 去重归并     │
├──────────────────────────────────────────────────────────┤
│  采集层  来源注册 · 调度 · 抓取 · 变更检测 · 增量解析        │
├──────────────────────────────────────────────────────────┤
│  维护环  新鲜度调度 · 补白研究任务 · 反馈回流 · 一致性巡检   │
│          （横跨所有层，是"自主维护"的发动机）               │
└──────────────────────────────────────────────────────────┘
```

核心洞察：**采集/提炼/信任/知识/服务是一条"信息→知识"的流水线；维护环是让这条流水线永续运转的循环系统。** 两者都要存在，"平台"才成立。

---

## 3. 核心数据模型

### 3.1 Entity（实体）
```
entity {
  id            "ent_aap1"
  name          "Apple Inc."
  aliases       ["Apple", "AAPL", "苹果公司", "Apple Computer"]
  canonical_ids [{namespace:"SEC_CIK", value:"0000320193"},
                 {namespace:"TICKER", value:"AAPL"},
                 {namespace:"LEI",   value:"...}]
  type          "company"
  attributes    { exchange:"NASDAQ", sector:"Technology", ... }
}
```
实体消歧（多个别名/多个编号体系 → 同一实体）是图谱质量的地基，v1 需要 `EntityResolver`。

### 3.2 Fact（知识单元——系统的心脏）
```
fact {
  id          "fact_divide_000231"
  subject     "ent_aap1"
  predicate   "dividend_yield_annualized"
  object      { value: 0.54, unit: "%" }
  basis       "annualized"          // 口径：annualized/TTM/forward/...
  as_of       "2026-08-06"
  valid_from  "2026-08-06"
  valid_to    null                   // 空 = 当前有效
  confidence  { score: 0.92, factors: {
                 authority: 1.0,     // 官方源
                 corroboration: 0.67,// 3 源一致/冲突
                 rule_check: 1.0,    // 数值范围合法
                 recency: 0.9 } }
  status      "verified"             // draft|verified|contested|stale|expired|retired
  volatility  "dividend_seasonal"    // 决定刷新频率
  next_review "2026-08-14"
  versions    [ ...fact_divide_000230 ]   // 单向链表回退
  evidence    [ { source: "src_apple_ir", url, snapshot_hash, fetched_at } ]
  created_by  "task_rt_20260811_01"  // 哪次采集/研究任务产出的
}
```

### 3.3 谓词体系 v1（金融领域，已锁定）

Fact 的 `predicate` 不是自由文本，而是**注册的谓词词汇表**，每个谓词带 schema、口径、易变等级、默认源与校验规则：

| 谓词 | 口径/字段 | 易变等级 | 默认源 | 规则校验 |
|---|---|---|---|---|
| `dividend_per_share_quarterly` | {value, currency, fiscal_period} | dividend_seasonal | EDGAR XBRL `CommonStockDividendsPerShareDeclared` | value ≥ 0；period 格式合法 |
| `dividend_per_share_annualized` | {value, currency, fiscal_year} | dividend_seasonal | 派生（最近 4 季 DPS 之和或最近季度×4，口径标注） | = DPS×4 或 TTM，basis 必填 |
| `dividend_yield_annualized` | {value:%, basis, as_of_price} | daily | 派生（annualized DPS ÷ 收盘价） | value ∈ [0,30] |
| `dividend_yield_ttm` | {value:%, basis} | daily | 派生 | value ∈ [0,30] |
| `price_close` | {value, currency, market} | intraday | 行情源（yfinance/OpenBB） | value > 0 |
| `market_cap` | {value, currency} | daily | 派生（price × shares） | value > 0 |
| `shares_outstanding` | {value, unit} | quarterly | EDGAR | value > 0 |
| `payout_ratio` | {value:%, basis} | seasonal | 派生（DPS ÷ EPS） | value ∈ [0,150] |
| `ex_dividend_date` | {date} | event | **v1 已知缺口**（EDGAR 无 corporate-actions 日期，需授权源或人工） | 合法日期 |

要点：
- **派生谓词**（yield 系）无独立源，`evidence` 引用其**上游事实**的证据（DPS 来自 EDGAR + 价格来自行情）——溯源链是 DAG，不是单点；
- 新增谓词 = 注册 schema + 校验规则 + 派生/采集逻辑，领域插件化的最小单元；
- 跨领域（通用谓词如 `ceo`、`founding_date`）留到 scale 阶段按同一机制扩展。

### 3.4 Source（来源）
```
source {
  id, url, kind /* official|regulator|exchange|reporting|aggregator */,
  authority_rank /* L1|L2|L3 */, last_fetched, content_hash,
  robots_ok, rate_limit, notes
}
```

### 3.5 Timeseries（时序）
```
timeseries {
  entity "ent_aap1", metric "dividend_per_share_quarterly",
  points [ { period:"2026Q3", value:0.25, as_of, source, methodology } ... ]
}
```

### 3.6 ResearchTask（研究任务）
```
research_task {
  id, trigger /* query_gap|stale|conflict|manual|scheduled */,
  goal, domain, state /* queued|collecting|extracting|validating|done|failed|abandoned */,
  cost_budget, created_by, output_fact_ids[], failure_reason
}
```

### 3.7 Feedback（反馈）
```
feedback { query, answer_id, rating /* -1..1 */, notes, source /* agent|human|auto */ }
```

---

## 4. 核心流程

### 4.1 `ask()` 查询旅程

```
agent ── ask("Apple 股息率是多少?")
  │
  ├─ 1 意图解析 → predicate=dividend_yield_annualized, 口径可选
  ├─ 2 实体解析 → ent_aap1 (别名消歧)
  ├─ 3 查 KG 当前有效 fact + 历史版本
  ├─ 4 置信门控:
  │     · score ≥ 0.7 且未过 next_review → 直接答
  │     · 0.4–0.7 → 答 + 显式低置信警告
  │     · < 0.4 或过期/无 → 不编造；触发补白研究任务(异步)
  └─ 5 返回 证据包:
        { answer, basis, as_of, confidence, evidence[], status,
          next_review, pending_update? }
```

补白是异步的：查询先拿到当前最优答案（或"未知"），研究任务在后台跑，完成后**通知**曾问过该问题的 agent（或等待它下一次 ask）。

> **v1 语义（已锁定）**：demo 阶段全同步——知识量小，维护环由调度器周期驱动（无"查询时阻塞等待补白"）。异步补白 + 变更订阅通知推迟到 P1。

### 4.2 一个知识单元的完整生命周期（验收例子）

```
t0   采集调度器触发 src_apple_ir 抓取
t1   变更检测：页面指纹变化（发现新的分红公告）
t2   提炼：抽取 dividend_per_share=0.25, 口径 quarterly
t3   验证：与 SEC 8-K 一致✓；聚合站 B 一致✓；聚合站 C 冲突✗
t4   裁决：官方源优先 → 采用 0.25，记录证据链
t5   提交：新 fact(0.54% annualized)，旧 fact 标 superseded
t6   广播：通知所有依赖 dividend_yield 的 agent/缓存
t7   排程：next_review = 下一财报/分红季附近
...  若源 404 / 官方推翻 → 标 stale → 触发复核 → expired → retired
```

### 4.3 维护调度器（新鲜度）

- 每个 fact 挂一个 `volatility` 类 → 派生刷新周期（价格类 hours、分红/财报 seasonal、公司简介 quarterly、慢变量 stable）。
- Scheduler 每次 tick 选出到期的 fact/来源 → **先变更检测**（content hash 比对），无变化则顺延，有变化才进入提炼（省成本的关键）。
- 预算管理：每周期采集与 LLM 调用有配额，按查询热度与重要性分配。

### 4.4 一致性巡检与冲突裁决

- 周期扫描同一 `(subject, predicate)` 的多条有效 fact，发现不一致 → 生成 reconciliation 任务。
- 裁决规则：`官方源 > 多源一致 > 单一源`；裁决记录入 fact 的 evidence，可人工复核队列兜底。

---

## 5. 置信度模型

置信度不是拍脑袋，而是**可分解、可审计、可校准**的组合：

```
confidence = f(authority, corroboration, rule_check, recency, historical_accuracy)
```

- `authority`：来源分层 L1=1.0 / L2=0.7 / L3=0.4；
- `corroboration`：n 个独立源一致的支撑度；
- `rule_check`：通过领域规则校验（数值范围、日期、单位）；
- `recency`：距离 `as_of` 的时间，按 volatility 类衰减（学习 MemStrata/Chronofy 的"衰减率应域相关"）；
- `historical_accuracy`：该来源/该管道过往事实被验证后证实的比例（闭环反馈）。

### 5.1 v1 可计算公式（已锁定）

```
confidence = w1·authority + w2·corroboration + w3·rule_check + w4·recency
w = (0.4, 0.4, 0.1, 0.1)      // v1 硬编码；P1 用基准评测做权重校准
```

- `authority`：取证据链中最高权威源 L1=1.0 / L2=0.7 / L3=0.4；
- `corroboration`：独立源一致数 → ≥3 源一致=1.0，2 源一致=0.8，单源=0.5，存在冲突=0.2；
- `rule_check`：通过领域规则=1.0，异常=0.3；
- `recency`：按易变等级衰减 `max(0, 1 − age / refresh_period)`（如 daily 类 refresh_period=24h）。

**门控**：high ≥ 0.7 直接答；medium ∈ [0.4, 0.7) 答 + 显式低置信警告；low < 0.4 或过期 → 不编造，返回"未知 + 原因 + 已触发补白"。

**校准目标**：当平台说"高置信"时，实际上有 ≥90% 是对的——用 `00-research.md` 提到的 FActScore/SAFE 思路做基准评测。

---

## 6. 时效与版本（双时态）

借鉴 **MemStrata** 的教训（"过期事实与当前事实在嵌入空间里比重复更接近，纯 RAG 无法分辨"）：

- **生效时间**：`valid_from/valid_to` —— 世界层面的事实何时为真；
- **记录时间**：`as_of` / 变更日志 —— 平台何时知道的；
- **回放**：支持 `ask(..., as_of="2025-06-01")` 查询历史时点的事实——这是研究类 agent（回测、事件归因）的一等能力；
- **退役**：被新事实推翻 ≠ 删除——旧版本保留，标记 superseded，形成时序证据。

---

## 7. 复用 vs 自建（已按开源调研定稿）

> 依据：`00-research.md` 开源调研。结论一句话：**原料零件几乎全部齐备，但"自主维护"这台机器没有现成整机。**

### 7.1 直接复用（成熟零件）

| 能力 | 候选 | 备注 |
|---|---|---|
| 网页采集引擎 | **Crawl4AI**（Apache-2.0）、scrapy | 断点恢复、JS 渲染、LLM 结构化抽取 |
| 定时采集+变化检测 | **Firecrawl Monitor**（cron + diff + AI judge） | ⚠️ AGPL-3.0，商业闭源需谨慎 |
| 内容清洗 | **Trafilatura**、Newspaper4k | 主内容提取、sitemap/RSS |
| 表格/PDF 解析 | **Camelot**（自带表级 quality/confidence）、pdfplumber、pandas.read_html、Table Transformer | 表格抽取成熟；"表格→事实断言"仍自建 |
| 批量网络研究 | **STORM**、gpt-researcher | 一次性出带引用报告，可作"研究模块" |
| 知识图谱基底 | **Graphiti**（bi-temporal 有效窗口、自动失效、episodes 溯源、增量构建、hybrid 检索、MCP+FastAPI） | **最接近我们知识层现成解**；缺：无置信度分数、无采集、无事实级 ask 契约 |
| 增量索引 | **CocoIndex**（源/嵌入变化只重算 delta、行级 lineage） | 是"增量重算"，不是"语义新鲜度" |
| 金融结构化数据 | **OpenBB**（20+ provider 统一层 + REST/MCP）、**edgartools**（SEC XBRL 标准化 + MCP）、SEC EDGAR 官方 API | 免费官方源的黄金底座；非美市场需自写 provider |
| 事实验证/NLI | **FactEval**（claim 分解 + NLI + 置信度校准）、Dokis（含 stale-source 策略）、MiniCheck / HHEM-2.1 | 都是"生成后验验证"，需前置到入库 |
| agent 接入通道 | 各项目自带 MCP/REST | 不用造 |

### 7.2 必须自建（核心差异化——这就是"平台"本身）

1. **新鲜度生命周期编排层**：把"采集时间 / 有效期 / 半衰期 / 失效判定 / 重抓优先级"统一成知识项生命周期 + 调度环。碎片存在（Firecrawl monitor、Sentinel hash-diff、temporal-RAG 衰减），**没有一个统一编排层**。
2. **置信度 + 溯源一等公民数据模型**：置信度分数、多源交叉证据、来源 URL+快照+抓取时间、时效窗口、更新历史，作为知识实体的 schema 字段。溯源有成熟借鉴；**"入库时多源一致性打分"无现成方案**，需自研 schema + 打分流程（LLM-as-judge / NLI 第二意见，注意防"LLM 自己验证自己"偏差）。
3. **事实级（非 chunk 级）的 ask() 契约**：现成 ask 都返回"检索到的 chunk/图上下文"；我们要的 `ask(fact) → {断言, 置信度, 溯源, 有效期}` 凝练知识契约需自造（Graphiti 最接近，需包装成稳定契约层）。
4. **自主维护调度闭环**：`定时/事件 → 变化检测 → 重抓 → 冲突消解 → 失效 → 置信度重估` 的生产化闭环。**knowledge_agent** 的角色编排（Analyst/Researcher/Curator/Auditor/Fixer）是现成蓝图，但特化于 LightRAG、实验性。
5. **验证前置到入库**：把多源交叉核对放进 ingestion pipeline（现有工具都验证"答案"而非"入库事实"）。

---

## 8. 技术选型（按开源调研修正）

- 运行时：Python（生态最全），异步采集（asyncio + 队列）。
- 图谱基底：**Graphiti**（Neo4j/FalkorDB/Neptune 后端）——时间感知、自动失效、溯源、hybrid 检索、自带 MCP/FastAPI，省掉我们自研图谱层大部分工作。
- 增量索引：**CocoIndex** 或 Graphiti 增量能力；向量索引 pgvector/Qdrant。
- 采集：**Crawl4AI**（引擎）+ Trafilatura（清洗）；若需托管式监控再评估 Firecrawl（注意 AGPL）。
- 金融数据：**OpenBB**（provider 聚合层）+ **edgartools**（SEC 深度）+ SEC EDGAR API（免费官方底座）。
- 时序：TimescaleDB/DuckDB；原始快照：对象存储。
- 调度：Prefect/Arq（任务队列）+ 自研新鲜度调度器。
- 验证：FactEval/NLI 模型（MiniCheck/HHEM）作第二意见。
- 服务层：FastAPI 暴露 ask()/entity()/graph() + feedback + subscribe；MCP server 供 agent 直连。

> 以上为 scale 阶段完整选型。**P0 demo 用轻量底座**（见 8.1），图谱/Graphiti 推迟到 scale 阶段。

### 8.1 P0 轻量底座（已锁定）

| 层 | P0 选择 | 理由 |
|---|---|---|
| 存储 | **Postgres + JSONB**（单机可用 DuckDB 简化） | 验证生命周期/置信度/ask 契约这条脊梁，无需图数据库 |
| 图谱 | **不做**，Entity/Fact 平表 + JSONB | 图遍历是 scale 需求；先证明闭环 |
| 采集 | **edgartools / SEC API**（DPS）+ **yfinance**（行情价） | 全部免费官方/公开源；OpenBB 留到 scale 做统一层 |
| 调度 | 简单后台循环 / cron | demo 数据量小，无需分布式队列 |
| API | FastAPI + 一个 `/v1/ask` | 先跑通契约；MCP 包装 P1 |
| LLM | **暂不依赖**（v1 抽取/校验全是确定性规则） | 让"核心闭环"可复现、无幻觉变量；LLM 抽取 P1 引入 |

---

## 9. 对外接口（v1 草图）

```
POST /v1/ask
  { query: "Apple 股息率是多少?",
    as_of?: "2025-06-01",          // 可选历史时点
    min_confidence?: 0.6 }         // 调用方自己的门槛
→ { answer, basis, as_of, confidence, status,
    evidence: [ {url, snapshot, fetched_at, role} ],
    next_review, pending_update }

GET  /v1/entity/{id}           // 实体全貌：属性/关系/时序入口
GET  /v1/entity/{id}/facts     // 该实体的全部知识单元（含历史）
POST /v1/feedback              // agent/人工反馈
POST /v1/subscribe             // 订阅某类 fact 的变更通知（维护环广播）
```

**契约要点**：回答永远带证据与置信度；调用方永远可以信任"平台不知道时它说不知道"。

---

## 10. 演化路线图

| 阶段 | 目标 | 内容 |
|---|---|---|
| **P0 最小闭环验证** | 证明"知识 vs 信息"的价值 | 单机、单领域（金融）、~5 只派息股种子、EDGAR+行情两条源、一条 `ask()` 链路（股息率 Hello World）、最小维护环（重跑→变更→版本）；规格见 [04-p0-demo.md](04-p0-demo.md) |
| **P1 自主维护闭环** | 证明"自我维护"成立 | 维护调度器 + 变更检测 + 补白研究任务 + 反馈回流 + 基准评测集 |
| **P2 规模化** | 证明可用性 | 更多领域、多 agent 并发、订阅通知、成本与配额治理、可信可视化 |
| **P3 生态** | 开放平台 | 领域 schema 插件化、第三方源注册、agent 市场的"知识提供方" |

---

## 11. 关键风险与未决问题

1. **数据合规**：抓官方页建库的边界、反爬、ToS、版权（详见需求 Q1）。
2. **置信度校准**：规则组合在真实分布上是否够稳？是否最终需要学习型校准（需求 Q4）。
3. **冷启动密度**：多少实体/源才"好用"？种子清单如何选（需求 Q2）。
4. **对抗与投毒**：爬虫拿到被污染页面 → prompt injection / 知识投毒。提炼层需隔离"数据"与"指令"，验证层需异常检测。
5. **成本**：LLM 抽取/验证是最贵环节，需严格预算与变更检测先行。
6. **纯免费源的天花板**：官方免费源能否支撑"官方且新鲜"？可能终需可插拔授权源（需求 Q5）。
