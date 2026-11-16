# 春秋 / SpringAutumn — 原型实测记录（v0.1 → v0.2）

> 日期：2026-11-15（v0.1）· 2026-11-15（v0.2 触发门控）
> 被测对象：`@springautumn/dsh-springautumn@0.2.0`（DSH 插件，Host + Client 两半；v0.1 的 `@sprinaut/dsh-sprinaut` 已更名为前者）
> 设计依据：[05-cognition-design.md](05-cognition-design.md) · DSH 链路参考：[06-dsh-agent-flow.md](06-dsh-agent-flow.md)
> 方法：**不 mock**。三个场景全部用真实的 `web_search` / `web_fetch`，知识账本真实落盘，面板真实取数。

---

## 1. 环境与安装

| 项 | 值 |
|---|---|
| 宿主 | DeepSeek Harness Desktop，Web GUI `http://127.0.0.1:54537` |
| 安装方式 | `plugin_manager install_bundle`（本地目录 → 链接进 desktop profile） |
| 结果 | `application: applied`，`warnings: []`，entry `include:springautumn`，fiber `active` |
| 左侧入口 | `sidebar.panellist` 占位 `id=springautumn, order=20, active=true` |
| 主面板 | `main` 占位 `key=springautumn, active=true` |
| 数据接口 | `GET /springautumn-api/state` → 200，`application/json`（v0.2 只注册新路径；旧 `/sprinaut-api/state` 已不再注册） |
| 落盘位置 | `plugin/data/store.json`（原型用单文件，见 §6） |

左侧图标与面板在插件安装后即出现在浏览器里（客户端模块经 client-hmr 重载，无需手动改页面）。

---

## 2. 场景一：时效性（金融指标）

**问题**：「AAPL 当前股息率是多少？口径（annualized/TTM）与时点必须说清」

| 步 | 实际动作 | 结果 |
|---|---|---|
| frame | 定判据：季度 DPS×4÷最新收盘，一手源=SEC XBRL + 行情 | ✅ |
| source | 试 SEC `companyconcept` → **403**（SEC 要求 UA 声明机构，`web_fetch` 不能设 header）；Apple IR 页 200 但正文在分红表前被截断 | ⚠️ 一手源不可达 |
| evidence | stockanalysis.com（数据源标注 S&P Global，last updated 2026-11-12）：季度 DPS $0.270、年化 $1.08、收盘 $356.27（2026-11-13） | ✅ 可重算 |
| doubt | 尝试第二源：Nasdaq `fetch failed`、Macrotrends 403（Cloudflare）、SEC 403 → **全部失败**；自查 TTM(1.07/356.27=0.300%) 与 annualized(1.08/356.27=0.303%) 只差 0.003pp | ✅ 记录了"已找未果" |
| synthesis | 分层：事实层成立，一手未验证 | ✅ |

**入库**：FACT 股息率 0.30%（conf **0.60**, provisional，as_of 2026-11-13）· FACT 季度 DPS $0.270（conf **0.73**, verified）· SYNTHESIS 验证缺口（conf 0.45）

**结论质量**：数值与两个口径都自洽；置信度因为"单一二手源 + daily 衰减"给出 0.60，符合"宁缺毋滥"的预期——它没有假装这是一条高置信事实。

---

## 3. 场景二：真实性（流行图片）

**问题**：「网传『内蒙古巴彦淖尔一医院大楼起火』的图片是真实的吗？出处在哪」

| 步 | 实际动作 | 结果 |
|---|---|---|
| frame | 判据：官方核查 / 第一发布者 / 图像可检验痕迹；**转载不算多源** | ✅ |
| search | 两轮检索 10+ 条结果，识别出多数是同一通报的转载 | ✅ |
| source | 定位到临河公安分局查处通报（经内蒙古长安网、自治区政法委发布），其余为二手 | ✅ |
| evidence | 原文：行为人 10-31 拍摄实景 → 手机小程序 AI 修图合成"起火" → 11-1 查处；警方核实"医院并未发生火灾"，行为人供认 | ✅ |
| doubt | 拿不到原图/EXIF/AI 痕迹；发现关键事实——**底图是真的，险情是合成的**（半真半假），"看起来像 AI"不能定性 | ✅ |
| synthesis | 事实层：险情为假；解释层：流量动机；未决：无独立图像取证 | ✅ |

**入库**：CLAIM「网传图片是真实险情」→ **refuted** · FACT「该医院当日未发生火灾，起火为 AI 合成」（conf 0.85, verified）· SYNTHESIS（conf 0.52）

**结论质量**：这条最能体现辩证求知的价值——朴素回答会二选一（"真的"/"假的"），实际正确结论是"底图真实 + 险情伪造"。同时诚实地承认：判断完全依赖官方通报，本次没做独立图像取证。

---

## 4. 场景三：矛盾（地缘冲突）

**问题**：「北溪管道爆炸是谁干的？各方调查与叙事为何长期不一致」

| 步 | 实际动作 | 结果 |
|---|---|---|
| frame | 拆三层：事实层 / 解释层 / 价值层；要求指出具体分歧点与可证伪条件 | ✅ |
| search | 中文（光明网/新华）、德文（NDR 庭审）、俄/西文（iz.ru、EFE）；**俄方一手表态抓取失败**，联合国 S/2026/626 的 PDF 未解析 | ⚠️ |
| source | 三类：德国司法程序（官方司法）、乌总统原话（官方表态）、联合国多边文件（未解析） | ✅ |
| evidence | 2022-09-26 爆炸、3/4 管线泄漏、Andromeda 帆船、潜水瓶装军用炸药、碎片残留与船上同种炸药、乌军军官受审、2026-08-19 克罗地亚再捕一人、泽连斯基否认国家参与 | ✅ |
| conflict | **分歧点不是"有没有人炸"，而是"国家授权是否成立"**：物理证据到国家决策之间缺一环 | ✅ |
| doubt | 只读到报道而非卷宗；"否认"是高代价行为，既非反证也非清白证明；俄方叙事无一手源，只能记为说法 | ✅ |
| synthesis | 事实层清楚，归因层未决，且各方叙事与战争立场强相关（价值层不可裁决） | ✅ |

**入库**：FACT 爆炸与手法（conf 0.79, verified）· CONFLICT（conf 0.46, **contested**，两侧结构化）· SYNTHESIS（conf 0.51）

**结论质量**：没有滑向"各方说法不一"的和稀泥，也没有选边；它给出了一个可检验的判断——**能确证的是破坏行为，不能确证的是责任归属**。

---

## 5. 复用测试（"下次直接使用"）

对场景一的问题再次调用 `springautumn_open`：

```
账本已有结论（2026-11-16T04:03:50Z）：AAPL 股息率约 0.30%（annualized…）
相关已有知识：
- [相似度 1.00] … → 3 条单元
    · FACT (conf 0.6, as_of 2026-11-13, provisional) …
    · FACT (conf 0.73, as_of 2026-11-12, verified) …
    · SYNTHESIS (conf 0.45, …) …
先判断这些结论是否过期/是否够用；够用就直接引用，不够就更新…
```

第二次提问不再从零开始，且**带着不确定性一起返回**（哪条 provisional、哪条缺一手源）。这正是"知识 vs 信息"的差别。

---

## 6. 实测暴露的问题（按重要性）

1. **一手结构化源进不来（最关键）**。`web_fetch` 不能设置 `User-Agent`，SEC/SEC XBRL 直接 403；PDF 类官方文件（联合国安理会信）解析不了（HTTP 202 空正文）。"时效性"场景的天花板不在推理，而在取数通道。→ 需要 provider 层支持请求头、结构化 API（JSON/CSV/EDGAR companyfacts）与 PDF 解析。
2. **反爬/区域限制造成大面积失败**。Macrotrends 403（Cloudflare）、jubao.my399.com 403（region_block）、Nasdaq `fetch failed`。当前只能把失败记成 `doubt`（"已找未果"），缺少自动降级（换源/换镜像/换检索词）。
3. **模型会偷懒，而且偷懒是可观测的**。第一次跑时，正确路径确实想跳过"反证"这一步；因为工具 schema 里有 `doubt` 这个 kind、commit 又会因缺少对抗而降级（v0.2 起改为按模式硬拒绝），它才补上。→ 这验证了设计判断：**纪律要靠 schema 和门禁，不能靠形容词**。
4. **"证据强度"与"说法真值"必须分开**。场景二里，一条被证伪的 claim 原本会被算成 0.85 高置信（因为证据很硬），语义上却荒谬。→ 已加 `verdict: true/false/unverified`：`false` 入库为 `refuted`，置信度只表示"证据强度"。
5. **路由生命周期坑**。`webServer.register()` 返回的 disposer 不会随插件 fiber 自动回收；热重载时同一路径二次注册会抛 `duplicate prefix route`，并让插件卡在 failed。→ v0.2 改为只注册两个**精确**状态路径（`/springautumn-api/state`、`/springautumn/state`），并用 `globalThis` 上的 disposer 注册表跨模块代次释放；精确路由优先于 prefix，也能避开旧进程残留的 prefix。**Host 半的改动需要重启 DSH 才装载新一代模块**；安装 v0.2 后仍建议完整重启一次再验证。
6. **面板是轮询的**（2.5s）。够用，但正确做法是让 Host 在账本变更时推事件；同时"轨迹"应该由 harness 的 `tools/result` 事件**自动采集**（现在依赖模型自觉调用 `springautumn_note`）。→ P1 应把"自述轨迹"升级为"观测轨迹 + 自述补充"。
7. **存储是单 JSON 文件**。原型够用，但并发写、按 subject/predicate 检索、as-of 回放都需要 SQLite/Postgres（对应 [02-architecture.md](02-architecture.md) §8.1）。

---

## 7. 与设计文档的偏差

| 设计（05） | 实现（v0.1 / v0.2） | 说明 |
|---|---|---|
| 七步循环 | 实现了 7 个 kind，但 `search` 常被省略 | 模型会把检索合进 `source`；v0.2 按模式只要求最小闭环，verify 仍建议 search |
| 置信度四因子 | 已实现（authority 0.4 / corroboration 0.3 / recency 0.2 / rule 0.1） | 权重与 05 §5.2 一致 |
| CONFLICT 五元组 | 实现了 `label/claim/evidence/interests/falsifiable` | 与设计一致 |
| 抗"自己验证自己" | v0.2 起按模式硬门禁：缺 doubt / conflict 直接拒绝 commit | 仍未做 NLI 第二意见（P1） |
| 矛盾裁决 | 不裁决，保持 `contested` 并记录分歧点 | 与设计一致（矛盾本身是知识） |
| 触发门控 | v0.2 实现 `triage`：skip/quick/verify/dialectic | 见 [08](08-trigger-design.md) |

---

## 8. 下一步（P1 优先级）

1. **结构化源连接器**：EDGAR companyfacts、交易所行情、官方统计 API、PDF/表格解析——绕开 `web_fetch` 的 header 限制。
2. **观测式轨迹**：Host 监听 `tools/result`，自动把 `web_search`/`web_fetch` 记成 step，模型只补充判断。
3. **门禁强化**：`search` 缺失、无反证、`fact` 无一手源 → 直接拒绝 verified。
4. **维护环**：到期（`next_review`）自动重跑，值变化则生成新版本并标 `superseded`。
5. **面板升级**：冲突双栏对照、证据快照、as-of 回放、按 confidence/status 过滤。

---

## 9. v0.2 增量：更名与触发门控

### 9.1 更名

- 项目：`SprinAut` → **SpringAutumn / 春秋**；
- 包：`@sprinaut/dsh-sprinaut` → `@springautumn/dsh-springautumn`；
- 工具：`springautumn_triage` / `springautumn_open` / `springautumn_note` / `springautumn_commit`；
- 面板：`sidebar.panellist id=springautumn`、`main key=springautumn`；
- API：`GET /springautumn-api/state`（v0.2 只注册新精确路径；旧 `/sprinaut-api/state` 随旧进程退出而消失）。

旧安装的 profile 链接指向已改名的目录，`list_bundles` 会显示 `availability: missing`；必须重新 `install_bundle` 新路径并重启 DSH。

### 9.2 触发门控测试（host 单测，无 mock 网络）

测试文件：[`tests/host.test.mjs`](../tests/host.test.mjs)。用临时 `SPRINGAUTUMN_DATA_DIR`，不污染真实账本。

| 用例 | 期望 | 结果 |
|---|---|---|
| 「你是谁」`chat/high` | skip | ✅ |
| 「北京是中国的首都吗」`stable_fact/high` | skip | ✅ |
| 「北京是中国的首都吗」`stable_fact/low` | verify | ✅ |
| 「AAPL 当前股息率」`stable_fact/high` | verify（时效信号上调） | ✅ |
| 「这张最近流行的图片是真的吗」`authenticity/high` | verify（真实性信号） | ✅ |
| 「北溪是谁干的？为什么各方说法不一」`contested/high` | dialectic（争议信号） | ✅ |
| 「写一首关于春天和战争的诗歌」`creative/high` | skip（创意任务不被关键词误触发） | ✅ |
| 「今天几号」`chat/high` | verify（chat 被时效信号上调） | ✅ |
| triage → open 带 `triage_id` | 模式以 triage 为准，不能绕过 | ✅ |
| skip 判断再 open | 抛错，拒绝开题 | ✅ |
| quick 闭环 | frame + source + doubt + commit 成功 | ✅ |
| verify 缺 source/evidence/doubt | commit 抛错 | ✅ |
| verify 缺 synthesis | commit 抛错 | ✅ |
| dialectic 缺 conflict/synthesis 单元 | commit 抛错 | ✅ |
| dialectic 完整 | conflict → contested，synthesis → provisional | ✅ |
| 同一问题重复 open | 复用同一 topic_id | ✅ |

结果：**21/21 通过**（`node tests/host.test.mjs`）。

### 9.3 真实安装与模型行为

安装结果（`plugin_manager install_bundle`）：

- `application: applied`，`warnings: []`，bundle `@springautumn/dsh-springautumn@0.2.0`；
- 左栏 `sidebar.panellist` 占位 `id=springautumn, order=20, active=true`；
- 主面板 `main` 占位 `key=springautumn, active=true`；
- `GET /springautumn-api/state` → 200，返回 `topics=5, units=14, decisions=4`（含 v0.1 的三个旧 topic，`mode` 迁移为 verify）。

真实会话行为（非单测）：

| 问题 | 观察 | 结论 |
|---|---|---|
| 「你是谁」 | 子 agent 直接回答，账本 decisions 未增加 | ✅ 未误触发 |
| 「北京是中国的首都吗」 | 子 agent 直接回答，账本 decisions 未增加 | ✅ 未误触发 |
| 「标准大气压下纯水的沸点」 | 手工按 quick 流程：triage → open → frame/source/evidence/doubt → commit；面板出现第 4 个 topic，FACT 置信 0.85 | ✅ 流程与面板取数打通 |
| 「AAPL 当前股息率」 | 子 agent 触发 verify，调用 triage/open 并复用账本旧结论（见 §9.4） | ✅ 触发并复用 |

**重要发现（v0.1 面板为什么不显示）**：旧 API handler 判断的是 `pathname.endsWith('/api/state')`，而客户端请求的是 `/sprinaut-api/state`，该条件永远不成立，接口一直 404。v0.2 改为只注册精确路径 `/springautumn-api/state` 与 `/springautumn/state`，handler 不再做路径后缀判断；`/springautumn-api/state` 实测 200。这解释了"插件装了但面板空"的现象。

### 9.4 AAPL 时效问题的真实子 agent 测试

子 agent 只拿到问题与"按春秋流程处理"的要求，没有手工指定模式。实际轨迹：

```
springautumn_triage(AAPL 当前股息率, time_sensitive, medium) → verify
springautumn_open(mode=verify) → t_mwirxbdk3qxe
springautumn_note ×6：frame → search → source → evidence → doubt → synthesis
springautumn_commit → 3 FACT + 1 SYNTHESIS
```

结果：

- 账本里已有同题旧结论（相似度 0.86，3 条单元），但旧结论只有单一二手源、且自陈"SEC 一手未取到"；子 agent **没有直接引用**，而是补齐 Apple Newsroom 四份季度业绩稿后覆盖入库（同 `subject+predicate` 旧单元 `superseded`）。
- 最终值约 0.30%（annualized 0.3031% / TTM 0.3003%，均在两位小数上为 0.30%），as_of 2026-11-13 收盘；3 条 FACT + 1 条 SYNTHESIS 均 `verified`，置信 0.81–0.83。
- 未决缺口如实记录：SEC/Wikipedia 等分母第二价格源 403/202/429，只有单一二手价格源；已记 doubt，没有挑边。
- 面板可见：`topics=5, units=14, decisions=4`，第 5 个 topic 就是这条 AAPL 轨迹。

这个测试同时验证了三件事：**模型会为时效问题触发 verify**、**会先查账本再决定复用/更新**、**commit 的 4 类单元与面板取数打通**。

### 9.5 已知限制

- **模型是否 100% 按触发规则行事**：单测验证平台策略；真实子 agent 对两个简单问题没有误触发。复杂问题的漏触发/误触发仍需多轮测试。
- **面板的触发判断只记录 triage 调用**：如果模型静默 skip，不会留下 decision；如果希望"所有问题都有判断记录"，下一步在 `agent/pre-step` 做自动预判。
- **Host 半热重载的路由残留**：多次 install/remove 失败时，旧路由可能留在进程里。v0.2 用精确路径 + 全局 disposer 注册表规避；最干净的状态仍是完整重启 DSH 后验证。

