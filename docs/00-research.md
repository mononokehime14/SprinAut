# 春秋 / SpringAutumn — Prior Art 调研（有没有人做过？）

> 日期：2026-08-11
> 方法：三个并行调研 agent（学术论文 / 公司产品 / 开源代码），本文为三份报告的综合结论。
> 配套文档：[01-requirements.md](01-requirements.md) · [02-architecture.md](02-architecture.md)

---

## TL;DR

**没有任何已发表的论文、没有任何公司产品、没有任何开源项目，做到我们想要的"完整形态"。** 完整形态 = **持续自主爬取全网 → 多源交叉验证 → 提炼成带溯源/置信度/时效的结构化知识 → 以 `agent → ask(平台)` 服务智能体**。这条链路的所有零件都被拆散散落在四五个互不连通的角落，但**没有任何人把它们缝合起来**。

- **学术**：NELL / Knowledge Vault 做过"持续获取+置信度"，MemStrata 做过"时效生命周期+as-of 查询"，ALAS 做过"自主获取+自我更新闭环"（但写进模型权重而非外部平台）——**单点全有前科，合取是空白**。
- **工业界**：Diffbot（自动建知识图谱）+ Nimble（实时验证+结构化可查询）最接近"提炼"半段；You.com / Perplexity / Kensho 最接近"给 agent 可信知识"半段（但都是**授权数据访问层**，非自主蒸馏）；Edra / Mem0 最接近"知识自维护机制"（但来源是内部数据/对话）；Semantic Scholar 机制上最像"平台持续维护供查询"（但锁死学术文献域）。
- **开源**：原料零件几乎全齐（爬取、抽取、GraphRAG、表格解析、金融数据、验证、MCP），但 **"自主维护"这台机器没有现成整机**——新鲜度生命周期、置信度+溯源数据模型、事实级 ask 契约、维护调度闭环，四个核心件都要自己造。
- **金融数据**（你的动机例）：股息率难的根因 = **授权锁死 + 时效变化 + 口径混乱 + LLM 模型本性**四层叠加。免费一手官方源存在（**SEC EDGAR XBRL**），但缺 corporate-actions 日期，且需要拼接行情源。

**机会点一句话**：把四个角落缝合成一个可持续运营、agent 可 `ask()` 的结构化知识平台——**这个完整形态尚未出现。**

---

## 1. 学术论文：有没有人做过

### 1.1 四个互不连通的角落

| 角落 | 代表作 | 命中的能力 | 缺什么 |
|---|---|---|---|
| 持续/永不停止学习 + 置信度 | **NELL**（CMU, AAAI'15）、**Knowledge Vault**（Google, KDD'14） | 24/7 读网、抽取事实、每事实置信度、概率融合 | 无显式溯源生命周期、无时效/失效管理、面向研究者而非 agent |
| 时效生命周期 / 失效退役 / as-of 查询 | **MemStrata**（arXiv:2606.26511）、**Chronofy**、**TG-RAG** | 双时态账本、被推翻事实自动退役、`valid_from/valid_to`、**as-of-T 查询**、证明"纯 RAG 分不清过期与当前事实" | 不自主爬取、无验证、无来源引用、规模有限 |
| 自主获取 + 自我更新闭环 | **ALAS**（arXiv:2508.15805） | 自动生成学习课程 → 网络取证 → 蒸馏 → SFT/DPO → judge 评估 → 修订课程 | 落点是**模型权重**，不是外部可查询平台；明确以 RAG 为对照 |
| 验证 + 溯源 + 生成 | **FActScore**、**SAFE**（Google）、**STORM**、**gpt-researcher** | atomic-fact 分解、来源支持率、置信度估计、带引用长文生成 | 全是"生成后验验证"或"一次性研究"，不沉淀为维护中的知识库 |

另有直接相关的支线：
- **RAG 变体**（Self-RAG / CRAG / GraphRAG / Adaptive-RAG）：解决"查询时刻"的检索正确性与新鲜度，**不构建任何持续维护的知识本体**——每条查询都重新抓原始网页。
- **Agent 记忆**（MemGPT/Letta、Mem0、MemoryBank、HippoRAG 2）：管**个人/对话记忆**或**给定语料的长时索引**，不是从网络爬来的世界知识；HippoRAG 2 是"KG 作非参数持续记忆"最近的方向，但索引来自给定语料，不自主爬取、不追踪新鲜度。
- **The Silent Scholar / Epistemic Agent**（arXiv:2512.20884）：概念上最像——外部带置信度+时效衰减的知识状态、agent 主动询问"不确定性最高"的点、**epistemic caching**（资源倾斜到变化最快的知识域）。但偏理论框架，无工程实现。

### 1.2 学术结论

**没有任何已发表工作做到"完全等于"完整形态。** 最接近的 5 篇：
1. **MemStrata**——时效生命周期+矛盾退役+as-of 查询（最稀缺的拼图，已论证 RAG 构造上做不到）；
2. **ALAS**——持续自主获取→验证→自我更新闭环（但写进权重）；
3. **The Silent Scholar**——外部置信度+时效衰减+agent 主动询问（概念最像，工程最缺）；
4. **Knowledge Vault**——网络规模结构化知识+每事实校准置信度；
5. **HippoRAG 2 / NELL**——KG 作非参数持续长时记忆 / 永不停止学习。

**创新空间（学术缺什么）**：四者的合取；agent→ask() 服务化接口本身无形式化；持续爬取的运维经济学（预算/反爬/知识投毒）无系统方案；端到端评测基准（测"长期维护后的知识质量/时效"）缺失。

---

## 2. 公司与产品：有没有公司做过

### 2.1 通用 AI 知识产品

| 产品 | 是否自主持续维护 | 面向 agent？ | 关键判断 |
|---|---|---|---|
| **Perplexity** | ❌ 无状态，每查询现爬现答 | ✅ Agent API（2026 全 API 化） | 2026-05 出 **Finance Search**，把授权金融数据（Quartr 的 10-K/10-Q、earnings transcript、行情）预授权成一个工具 |
| **You.com** | ❌ 无状态 | ✅ Finance Research API | 底层授权数据（S&P Global/QUODD/NASDAQ/SEC）；有 **evidence reconciliation（证据仲裁）**：口径冲突时精确匹配期/单位/币种，丢弃冲突数字，只引一手源。FinSearchComp 87.29% |
| **Google NotebookLM** | ❌ 只基于用户上传的 50 个来源 | ❌ 面向人类 | 无自动爬取、无置信度/时效 |
| **Google Knowledge Vault / KG** | 论文证明过"自动提炼+置信度"可行 | ❌ 从未产品化成 agent 可查询的知识服务 | KG 是半自动+人工维护，大量条目因缺权威源被移除 |
| **Microsoft GraphRAG** | ❌ 对静态语料一次性建图 | ⚠️ 可作工具 | 文档不更新图就不更新；无微软官方 SaaS |

### 2.2 结构化知识源

- **Diffbot**：自动爬全网（约 12 亿网站）建知识图谱，计算机视觉解析页面抽取结构化字段——**"自动把网页变结构化知识"最接近的标杆**，但定位是 data provider：无"验证-提炼-置信度/时效"体系，无 agent 问答协议。
- **Wolfram Alpha**：权威预置数据+符号计算，LLM API/MCP 面向 agent，但**不解决"从开放网络提炼新知识"**。
- **Wikidata**：最大众包结构化知识图谱（166-190 亿 triple，SPARQL + 实时变更流），**但自主性恰恰是它没有的**——靠人类志愿者维护，不自动验证。

### 2.3 金融数据领域（重点：股息率的可靠官方数据怎么给到 AI）

**链条分三层，AI 目前只能从第一层拿到可靠数据：**

**(A) 授权付费数据源（可靠、贵、合同锁死）**
- **Bloomberg**：Terminal ≈$24k-30k/年，Data License/HAPI ≈$1k-5k/月；**关键约束：Terminal 授权只覆盖"人看"——喂给模型/进 data lake/做回测需单独 B2B data-use agreement**；数据出域发往云 LLM 违反 data residency。BloombergGPT 不单独售卖。
- **FactSet**：MCP/API 让 agent 消费授权数据（"AI Ready Data"），MCP 层强制 entitlements/可追溯。
- **Morningstar**：Time Series API 提供 Dividend 序列（per-period yield、支付历史、ex/declaration/record/payable 日期）——**正是我们要的数据形态，但要商业授权**。
- **S&P Capital IQ / Kensho**：**LLM-ready API + Grounding 多 agent 框架**（router → 多个 specialized Data Retrieval Agents → 带引用回答），已接入 Anthropic Claude——**"可信数据 + agent 路由 + 溯源"三者齐备的商业化样例**，但数据是 S&P 自建/授权，非网络自动提炼。
- 云端自助授权：Xignite（FactSet/Morningstar 数据云化）、Polygon/Massive、FMP、Alpha Vantage、Quartr。

**(B) 免费官方源 + 自己爬取/提炼（可行但要做工程）**
- **SEC EDGAR XBRL**（`data.sec.gov/api/xbrl/companyfacts`）是每股股息的一手官方源：`CommonStockDividendsPerShareDeclared`（fallback `CashPaid`）从 10-K/10-Q 提取；**股息率 = DPS / 价格**，价格另取行情源。
- **限制**：EDGAR 无结构化 ex-dividend/record/pay 日期（需授权 corporate-actions feed）；XBRL 约 2009 年起才结构化；财年口径需合并重叠 period。
- Yahoo 等免费聚合是"别人爬过的二手数据"，会过期/口径乱——**这正是你动机里"股息率不新鲜不可靠"的来源**。

**(C) 干脆不可靠——LLM 从训练记忆/开放网页直接答**
- 论文（arXiv 2504.00042）：LLM 对营收等数字的幻觉率可测，公司越大越易幻觉；token 概率分布导致模型"无法表达'我不知道'"。
- **LLM 拿股息率难的四个叠加根因**：① 授权锁死（贵 + 合同禁止喂模型）；② 时效（股息率随股价每天变）；③ 口径混乱（trailing vs forward、毛/净、财年 vs 日历、币种、special dividend）；④ 模型本性（LLM 续写 token 不"计算"，无内部校验）。
- **已被验证的解法**：检索接地 + 结构化数据库——"LLM 永不产出数字，只解释检索到的数字"（RAG 把 Llama2-7B 股票查询准确率从 ~17% 提到 ~69%）。**这正面验证了我们的范式**。

### 2.4 面向 agent 的知识基础设施与创业公司

- **Glean / Hebbia / Contextual AI / 阿里百炼 / 扣子 Coze**：都是"用户上传语料的一次性索引/分析"。Coze 是中文生态唯一有"定时爬虫更新知识库"的，但只是"定时重抓同一 URL 重新入库"，无多源验证/提炼/置信度。
- **Letta / Mem0**：agent 自身记忆的自维护。Mem0 有 confidence scoring 和 conflict resolution，但管的是"用户记忆"不是"世界知识"。
- **Semantic Scholar**（自动持续整合文献 + 开放 API）+ **Devin Wiki**（每几小时自动重索引代码库生成 Wiki）：机制上最像"平台持续维护供查询"，但都锁死单一窄域。
- **Nimble**（$47M）：“实时检索+验证+结构化可查询表格”，与你想法最像的成品，但仍是"查询时验证"而非"持续维护"。
- **Edra**（$30M）：“Living Playbooks”，知识库持续从员工行为学习——"活的自维护知识库"最纯样例，但数据源是企业内部数据。
- **Exa**（$361M）：agent 专用神经搜索引擎，500B+ URL 爬虫，做"agent 获取干净网页"的检索层，不做知识维护。
- **秘塔 Metaso**：无状态，每次查询现爬现答，不维护持续知识库。

### 2.5 工业界结论

**没有产品做齐完整链路。** 离得最近的组合参照物：
> **Diffbot 的自动建图能力 + You.com/Kensho 的 agent 查询与证据仲裁 + Edra 的持续自维护机制 + MCP 作为协议**——而这四者的合一、以及"金融股息率/基本面"作为第一个验证垂直，正是空白点。

金融垂直格局一句话：**授权 API 派**（可靠、贵、合同锁死、正在 MCP 化）vs **免费官方源爬取+提炼派**（便宜、需工程、散、无验证层、无 agent 接口）vs **中介 API 派**（夹在中间）。在"Bloomberg 的高价授权"与"免费源的不可靠"之间，存在**"可信但不贵"的空档**。

---

## 3. 开源代码：有没有公开代码

### 3.1 可直接复用的零件（原料几乎全齐）

| 能力 | 候选 | 备注 |
|---|---|---|
| 网页采集引擎 | **Crawl4AI**（Apache-2.0）、scrapy | JS 渲染、LLM 结构化抽取 |
| 定时采集+变化检测 | **Firecrawl Monitor**（cron+diff+AI judge） | ⚠️ AGPL-3.0 |
| 内容清洗 | **Trafilatura**、Newspaper4k | 主内容提取、sitemap/RSS |
| 表格/PDF 解析 | **Camelot**（自带表级 quality/confidence）、pdfplumber、pandas.read_html、Table Transformer | 抽取成熟；"表格→事实断言"仍自建 |
| 批量网络研究 | **STORM**、gpt-researcher | 一次性带引用报告，可作"研究模块" |
| 知识图谱基底 | **Graphiti**（bi-temporal 有效窗口、自动失效、episodes 溯源、增量构建、hybrid 检索、MCP+FastAPI） | **最接近知识层现成解**；缺置信度、采集、事实级 ask 契约 |
| 增量索引 | **CocoIndex**（源/嵌入变化只重算 delta、行级 lineage） | 是"增量重算"不是"语义新鲜度" |
| 金融结构化数据 | **OpenBB**（20+ provider 统一层 + REST/MCP）、**edgartools**（SEC XBRL 标准化 + MCP）、SEC EDGAR 官方 API | 免费官方源黄金底座；非美市场需自写 provider |
| 事实验证/NLI | **FactEval**（claim 分解+NLI+置信度校准）、Dokis（stale-source 策略）、MiniCheck / HHEM-2.1 | 全是"生成后验验证"，需前置到入库 |
| agent 接入 | 各项目自带 **MCP/REST** | 不用造 |

**自维护方向的碎片**：Sentinel（sha-256 变更检测→Neo4j temporal graph）、WeKnora（腾讯，self-maintaining Wiki + MCP）、**knowledge_agent**（LangGraph 编排 Analyst/Researcher/Curator/Auditor/Fixer 维护 LightRAG——"自主维护调度环"最接近的完整蓝图，但特化于 LightRAG、实验性）、alexandria（"derived-never-stored" 避免陈旧）。

### 3.2 必须自建的核心件（= 平台本身）

1. **新鲜度生命周期编排层**：把采集时间/有效期/半衰期/失效判定/重抓优先级统一成知识项生命周期 + 调度环。
2. **置信度 + 溯源一等公民数据模型**：置信度分数、多源交叉证据、来源 URL+快照+抓取时间、时效窗口、更新历史，作为知识实体 schema 字段；**"入库时多源一致性打分"无现成方案**（注意防"LLM 自己验证自己"偏差）。
3. **事实级（非 chunk 级）的 ask() 契约**：`ask(fact) → {断言, 置信度, 溯源, 有效期}`——现成 ask 都返回"检索到的 chunk/图上下文"。
4. **自主维护调度闭环**：`定时/事件 → 变化检测 → 重抓 → 冲突消解 → 失效 → 置信度重估` 的生产化闭环。
5. **验证前置到入库**：把多源交叉核对放进 ingestion pipeline。

---

## 4. 综合判断：我们的定位与修正

### 4.1 一句话定位

> **我们不是又一个 RAG 框架，也不是又一个数据商——我们做的是"自主维护的知识平台"：把散落在论文/产品/开源里的四块拼图（持续获取+置信度、时效生命周期、自我更新闭环、验证+溯源）第一次缝合成一个 agent 可 `ask()` 的整机。**

### 4.2 对需求/架构的修正（重要）

1. **股息率 Hello World 比想象中难一档**：SEC XBRL 给一手 DPS，但**股息率 = DPS / 价格**，价格需另接行情源；且 **EDGAR 没有 ex-dividend/record/pay 日期**（那是 corporate-actions 数据，多需授权）。→ 需求文档应明确：股息率的"官方一手"是**跨源拼接**（DPS 来自 EDGAR + 价格来自行情 + 口径规则来自我们），这本身就是平台的验证工作，而不是现成数据。
2. **"LLM 永不产出数字，只解释检索到的数字"**（RAG 把股票查询准确率从 17%→69%）——正面印证范式，且提示我们：ask() 应倾向返回**结构化数值 + 口径 + 溯源**，而非让 agent 自己解析。
3. **协议用 MCP 而不是自造协议**：FactSet/Kensho/Glean/Coze/百炼都在把 ask 能力 MCP 化——我们的 ask()/entity()/graph() 应直接暴露为 MCP 工具。
4. **"可信但不贵"空档是我们的商业位置**：Bloomberg 高价授权 vs 免费源不可靠之间，正好是"官方免费源（EDGAR/IR/交易所）+ 自动验证维护"的位置。
5. **首个验证垂直坚定选金融**：有官方一手源（EDGAR/IR）、有实证痛点（幻觉率论文、授权锁死）、有支付意愿（对标的 Bloomberg/FactSet/Morningstar 定价）。

### 4.3 关键风险（调研新暴露的）

- **知识投毒/对抗**：爬虫拿到被污染页面 → prompt injection / 错误事实。SSGM（arXiv:2603.11768）是少见的触碰面，需自建防御。
- **置信度校准**：规则组合够不够稳？需基准评测（FActScore/SAFE 思路）持续校准。
- **运维经济学**：持续爬取的预算/带宽/反爬——只有 Coze 级的"定时重抓"是便宜但低质的，全量重抓是贵且浪费的，变更检测+需求驱动是唯一可持续路径。

---

## 附：关键来源索引

**学术**：[NELL](https://ojs.aaai.org/index.php/AAAI/article/view/9498) · [Knowledge Vault](https://research.google/pubs/knowledge-vault-a-web-scale-approach-to-probabilistic-knowledge-fusion/) · [MemStrata](https://arxiv.org/abs/2606.26511) · [Chronofy](https://arxiv.org/abs/2607.20560) · [ALAS](https://arxiv.org/abs/2508.15805) · [Silent Scholar](https://arxiv.org/abs/2512.20884) · [TG-RAG](https://arxiv.org/abs/2510.13590) · [EVOReasonER](https://arxiv.org/abs/2509.15464) · [FActScore](https://arxiv.org/abs/2305.14251) · [SAFE](https://arxiv.org/abs/2403.18802) · [STORM](https://arxiv.org/abs/2402.14207) · [HippoRAG 2](https://arxiv.org/abs/2502.14802) · [LLM 财务幻觉](https://arxiv.org/abs/2504.00042) · 综述 [Machine Knowledge](https://arxiv.org/abs/2009.11564) · [Auto KG Construction](https://arxiv.org/abs/2302.05019)

**产品/公司**：[Diffbot](https://www.diffbot.com) · [You.com Finance Research](https://you.com/docs/guides/finance-research) · [Perplexity Finance Search](https://perplexity.mintlify.app/docs/agent-api/tools/finance-search) · [Kensho LLM-ready API](https://kensho.com) · [SEC EDGAR companyfacts](https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json) · [Wikidata](https://www.wikidata.org) · [AlphaSense](https://www.alpha-sense.com) · [Nimble](https://nimbleway.com) · [Edra](https://www.edra.io) · [Exa](https://exa.ai) · [秘塔](https://metaso.cn) · [扣子](https://www.coze.cn)

**开源**：[Graphiti](https://github.com/getzep/graphiti) · [CocoIndex](https://github.com/cocoindex-io/cocoindex) · [knowledge_agent](https://github.com/Calandrel/knowledge_agent) · [Sentinel](https://github.com/Om7035/Sentinel-The-Self-Healing-Knowledge-Graph) · [WeKnora](https://github.com/Tencent/WeKnora) · [Crawl4AI](https://github.com/unclecode/crawl4ai) · [Firecrawl](https://github.com/firecrawl/firecrawl) · [Trafilatura](https://github.com/adbar/trafilatura) · [Camelot](https://github.com/camelot-dev/camelot) · [OpenBB](https://github.com/OpenBB-finance/OpenBB) · [edgartools](https://github.com/dgunning/edgartools) · [FactEval](https://github.com/sahilaf/FactEval) · [GraphRAG](https://github.com/microsoft/graphrag) · [LightRAG](https://github.com/HKUDS/LightRAG) · [Mem0](https://github.com/mem0ai/mem0) · [Letta](https://github.com/letta-ai/letta)
