# 春秋 / SpringAutumn — P0 小型 Demo 规格

> 版本：v0.1
> 日期：2026-08-11
> 目标：用最少的工程量**证明"知识 vs 信息"的脊梁**——采集 → 提炼 → 验证 → 知识单元 → `ask()` → 最小维护环。
> 底座：轻量栈（见 [02-architecture.md](02-architecture.md) §8.1）——Postgres/DuckDB + JSONB + FastAPI + 后台调度器，**v1 不依赖任何 LLM**（全部确定性规则，让核心闭环可复现、无幻觉变量）。

---

## 1. 范围（做什么 / 不做什么）

**做：**
- 单领域（金融）、单一"谓词簇"（股息率：`dividend_per_share_quarterly` → `dividend_yield_annualized` 派生链）
- 种子 5 只派息股；两条采集源（SEC EDGAR / 行情）
- 完整 Fact 生命周期：采集 → 校验 → 置信度 → 存储 → `ask()` → **变更检测 → 版本更新 → 过期**
- 一条 `ask()` API + 验收测试

**明确不做（留给 P1+）：**
- 图谱 / Graphiti / Neo4j；异步补白；质量反馈回流；LLM 抽取；MCP 包装；OpenBB 统一层；更多谓词。

---

## 2. 目录结构

```
p0/
  pyproject.toml            # 依赖：fastapi, uvicorn, httpx, duckdb, yfinance, pytest
  app/
    models.py               # Entity / Fact / Source dataclass + 序列化
    predicates.py           # 谓词注册表（schema / 口径 / 易变等级 / 校验规则 / 派生逻辑）
    db.py                   # DuckDB/Postgres 连接 + 表结构（JSONB）
    store.py                # fact 写入 / 版本化(supersede) / 过期 / as-of 查询
    sources/
      edgar.py              # SEC EDGAR XBRL → dividend_per_share_quarterly
      quote.py              # yfinance → price_close
    derive.py               # 派生谓词：annualized yield = annualized DPS ÷ price
    validate.py             # 规则校验 + 置信度计算（§4 公式）
    serve.py                # FastAPI: POST /v1/ask, GET /v1/entity/{id}
    scheduler.py            # 维护环：到期重跑 → 变更检测 → 更新/版本化
  scripts/
    seed.py                 # 初始化实体 + 首次采集 + 构建事实
    maintain.py             # 手动触发一次维护环（便于演示/测试）
  tests/
    test_demo.py            # 验收用例（§7）
  data/                     # duckdb 文件等（gitignore）
```

---

## 3. 数据落地（JSONB 表，v1 简版）

**`entities`**：`id, name, aliases, ticker, cik, type, attrs JSONB`

**`facts`**（核心，v1 平表）：
```
id, subject, predicate, object JSONB,   -- {value, unit, basis, ...}
as_of, valid_from, valid_to,
confidence JSONB,                        -- {score, factors{authority,corroboration,rule_check,recency}}
status,                                  -- verified|stale|expired|superseded
volatility, next_review,
evidence JSONB,                          -- [{source_id, url, fetched_at, role}]
superseded_by, version_seq
```

**`sources`**：`id, url, kind, authority_rank, last_fetched, content_hash, notes`

> 索引：`(subject, predicate, status)`。as-of 查询靠 `valid_from/valid_to` 区间过滤（v1 数据量小，够用）。

---

## 4. 置信度（复用架构 v0.2 §5.1，demo 里唯一的口径注释）

```
confidence = 0.4·authority + 0.4·corroboration + 0.1·rule_check + 0.1·recency
```
- 单 L1 官方源（EDGAR）+ 单行情源 → 默认 `corroboration=0.5`，实测 `score ≈ 0.80`（high，直接答）；
- **可选增强**：加第二个行情源交叉，演示 corroboration 0.5→0.8，score 0.80→0.92。

---

## 5. 维护环（最小版，体现"自主维护"）

调度器循环（脚本 `maintain.py` / 后台线程，按 `next_review` + `volatility` 到期）：

```
1. 选出到期的 (source / fact)
2. 重抓 → 值 diff（DPS 变了？价格变了？）
3. 无变化 → 顺延 next_review，不产生新版本（省成本）
4. 有变化 → 重新派生 → 校验 → 生成新 fact 版本
   · 旧 fact 置 superseded（valid_to = 新 as_of）
   · next_review 按 volatility 更新（价格类 24h，分红类下一财报季）
5. 源 404 / 官方推翻 → 标 stale → 过期 → 保留历史（回放）
```

**演示点**：手动改一条 DPS 或跑一次价格刷新 → `ask()` 返回新值，`as_of="过去"` 查询能拿到旧值（双时态回放）。

---

## 6. `ask()` 契约（v1 同步）

```
POST /v1/ask
{ "query": "Apple 股息率是多少？",
  "as_of": "2026-06-01",        // 可选：历史时点回放
  "min_confidence": 0.6 }        // 可选：调用方门槛

200 OK
{ "answer": {
    "subject": "ent_aap1", "predicate": "dividend_yield_annualized",
    "object": {"value": 0.54, "unit": "%"},
    "basis": "annualized", "as_of": "2026-08-06",
    "confidence": 0.80, "status": "verified",
    "valid_from": "2026-08-06", "valid_to": null },
  "evidence": [
    {"source": "src_edgar_aapl", "url": "https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json",
     "fetched_at": "...", "role": "dps_source"},
    {"source": "src_quote", "url": "...", "fetched_at": "...", "role": "price_source"}],
  "provenance_summary": "annualized DPS $0.25×4 ÷ price $185.20",
  "next_review": "2026-08-14" }

// 无数据 / 低置信（诚实拒绝，不编造）：
200 OK { "answer": {"status": "unknown"},
        "reason": "该谓词无有效事实：无数据 / 已过期 / 置信度 < 0.4",
        "pending_update": true }
```

> 查询解析 v1 极简：`query` → 匹配 `aliases` 找 entity + 关键词映射到 predicate（如 "股息率"→`dividend_yield_annualized`）。不做 NLP，规则 + 小映射表即可。

---

## 7. 验收标准（= 需求文档 Hello World）

1. `ask("AAPL 股息率是多少？")` → 返回结构化答案 + 完整证据链 + 置信度 + `as_of`（对照"现搜网页得到陈旧文章"）。
2. **维护环生效**：模拟 DPS 或价格变化后，`ask()` 返回新值；`as_of` 历史时点查询能取回旧值（版本回放）。
3. **诚实拒绝**：对未采集的股票（如 TSLA，无股息）→ 返回 `unknown` + 原因，绝不编造。
4. 单测 + 一个 `demo.md` 演示脚本，输出"平台答案 vs 一篇已知过时文章"的对比，证明"凝练知识 vs 过时信息"。

---

## 8. 种子清单

| 实体 | ticker | CIK（EDGAR） | 特征 |
|---|---|---|---|
| Apple Inc. | AAPL | 0000320193 | 季度派息 |
| Microsoft | MSFT | 0000789019 | 季度派息 |
| Coca-Cola | KO | 0000021344 | 长期派息 |
| Johnson & Johnson | JNJ | 0000200406 | 长期派息 |
| Procter & Gamble | PG | 0000080424 | 长期派息 |

（对照项：TSLA —— 不派息，用于验证"诚实拒绝"。）

---

## 9. 分步实施

| Step | 内容 | 产出 |
|---|---|---|
| 1 | 数据模型 + 谓词注册表 + DB 表 | 可跑的 schema |
| 2 | `edgar.py` 取 DPS + `quote.py` 取价 | 两条真实源打通 |
| 3 | `derive.py` + `validate.py`（派生、校验、置信度） | 首条 dividend_yield_annualized Fact |
| 4 | `serve.py`：`/v1/ask` + entity API | 可查询 |
| 5 | `scheduler.py`：变更检测 + 版本化 + 过期 | 最小维护环 |
| 6 | 验收测试 + `demo.md` 对比脚本 | 需求文档 Hello World 跑通 |

---

## 10. 技术依赖（P0 版）

- Python 3.12+；`fastapi` + `uvicorn`（API）、`httpx`（抓取）、`duckdb`（存储，单机零配置）、`yfinance`（行情）、`pytest`（测试）
- SEC EDGAR API 免费免 key（限速 10 req/s，edgartools 可后置）
- 版本锁定 `pyproject.toml`；`data/` gitignore

---

## 11. 本 demo 的边界与诚实声明

- 它是**脊梁验证**，不是产品：单领域、单谓词簇、无 LLM、无图谱、无并发。
- "多源交叉验证"在 demo 里只演示价格双源（可选）；真正的验证体系（入库时多源交叉核对）是 P1+ 的核心自建件。
- 如果 Step 2-3 跑通但 Step 5（维护环）暴露问题，说明"自主维护"这个核心差异需要重新审视——**这正是 demo 存在的意义**。
