/**
 * 春秋 / SpringAutumn — Host half.
 *
 * 职责：
 *  1. 知识账本（topic / step / unit / decision），跨会话落盘到 <package>/data/store.json；
 *  2. 四个工具构成"先判断、再求知"的状态机：
 *       triage（该不该触发）→ open（先验 + 模式化清单）→ note（留下一步）→ commit（收敛入库）；
 *  3. system prompt 片段：只在工具可见时注入，声明触发门槛、认知单元与反证配额；
 *  4. 只读 HTTP API：给左栏轨迹面板取数（同源 fetch）。
 *
 * 刻意不 import 任何 @deepseek-ai 包：工具定义直接用 wire 形态的 JSON Schema，
 * 避免在 profile 安装目录下的裸导入解析问题。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = process.env.SPRINGAUTUMN_DATA_DIR
  ? path.resolve(process.env.SPRINGAUTUMN_DATA_DIR)
  : path.join(HERE, 'data')
const STORE_FILE = path.join(DATA_DIR, 'store.json')

// 只注册一个只读状态的精确路径。精确路由优先于 prefix，因此旧进程里残留的
// /springautumn-api prefix 不会遮住它；热重载也不会撞 "duplicate prefix route"。
const API_PATHS = ['/springautumn-api/state', '/springautumn/state']

const KINDS = ['frame', 'search', 'source', 'evidence', 'doubt', 'verify', 'conflict', 'synthesis']
const UNIT_TYPES = ['fact', 'claim', 'conflict', 'synthesis']
const MODES = ['quick', 'verify', 'dialectic']
const TRIAGE_KINDS = [
  'chat', // 身份、寒暄、闲聊
  'creative', // 写作、创意、翻译等生成任务
  'code', // 编程、调试、操作类任务
  'stable_fact', // 稳定常识/定义/历史事实
  'analysis', // 解释、比较、推理
  'time_sensitive', // 行情、统计、新闻、最新事件
  'authenticity', // 网传图片/传闻/辟谣
  'contested', // 双方叙事、归因、历史评价
]
const CONFIDENCE = ['high', 'medium', 'low']

const MODE_RANK = { skip: 0, quick: 1, verify: 2, dialectic: 3 }

const MODE_LABEL = {
  skip: '不触发',
  quick: '快查',
  verify: '验证',
  dialectic: '辩证',
}

/**
 * 触发策略：模型只提供"问题类型 + 对已有答案的置信度"，平台按固定规则给出门槛。
 * 不能让模型自己说"这个不用查"就绕过；也不能让关键词把创意/代码任务误判成求知。
 */
const BASE_MODE = {
  chat: { high: 'skip', medium: 'skip', low: 'skip' },
  creative: { high: 'skip', medium: 'skip', low: 'skip' },
  code: { high: 'skip', medium: 'skip', low: 'skip' },
  stable_fact: { high: 'skip', medium: 'quick', low: 'verify' },
  analysis: { high: 'quick', medium: 'verify', low: 'verify' },
  time_sensitive: { high: 'verify', medium: 'verify', low: 'verify' },
  authenticity: { high: 'verify', medium: 'verify', low: 'verify' },
  contested: { high: 'dialectic', medium: 'dialectic', low: 'dialectic' },
}

const CUE_RULES = [
  {
    name: '争议性',
    mode: 'dialectic',
    re: /(谁干的|谁对谁错|谁是谁非|双方|两方|争议|矛盾|冲突|战争|制裁|领土|主权|历史|评价|定性|归因|阴谋|立场|叙事|各执一词|说法不一)/i,
  },
  {
    name: '真实性',
    mode: 'verify',
    re: /(真的吗|是真的|真实性|网传|谣言|辟谣|图片|照片|视频|截图|伪造|合成|AI\s*生成|出处|可靠吗|可信吗|谁说的)/i,
  },
  {
    name: '时效性',
    mode: 'verify',
    re: /(最新|当前|今天|今日|现在|实时|目前|本周|本月|今年|最近|股价|股价|汇率|利率|房价|油价|金价|市值|估值|股息|财报|业绩|同比|环比|排名|天气|比分|赛程|新闻|截至)/i,
  },
]

const AUTHORITY_SCORE = {
  primary: 1,
  official: 1,
  secondary: 0.7,
  general: 0.4,
  unknown: 0.4,
}

const VOLATILITY = {
  intraday: { halfLifeDays: 0.5, reviewDays: 1 },
  daily: { halfLifeDays: 2, reviewDays: 1 },
  weekly: { halfLifeDays: 14, reviewDays: 7 },
  seasonal: { halfLifeDays: 120, reviewDays: 90 },
  stable: { halfLifeDays: 730, reviewDays: 365 },
}
const DEFAULT_VOLATILITY = { halfLifeDays: 30, reviewDays: 30 }

const PROTOCOL_COMMON = `共同底线：
- 数值只能来自工具返回；不要凭记忆生成数字。
- fact 必须带 evidence（url + 抓取时间 + 引文）与 as_of；未经确证的说法只能是 claim。
- 找不到反证也要记一条 doubt（"已找未果"），不要假装验证过。
- 如果问题其实不需要春秋，直接回答；不要为了走流程而扩大范围。`

const PROTOCOL_BY_MODE = {
  quick: `快查协议（quick，最小闭环 3 步 + 入库）：
1. frame 框定：一句话判据——什么算答对、时效窗口、口径。
2. source / evidence 取证：找到能产生这个事实的一手/权威源，记录 url、抓取时间、引文、口径。
3. doubt 对抗：至少一次反向检查（第二源 / 反例 / 口径差异）；找不到也记录"已找未果"。
4. springautumn_commit 入库。
quick 不是降低标准，而是缩小范围：只回答被问到的那个点。`,

  verify: `验证协议（verify，七步，每一步都要用 springautumn_note 留下记录）：
1. frame 框定：什么算答对了？时效窗口多长？口径是什么？
2. search 检索：记录查了什么、拿到了哪些来源（注意来源性质：一手/二手/转载/自媒体）。
3. source 定位源：找到能产生这个事实的机制（官方数据库、交易所、IR、统计口径），而不是"一篇讲这事的文章"。
4. evidence 取证：url + 抓取时间 + 引文 + 口径；数值必须可重算。
5. doubt 对抗（硬性配额至少 1 条）：主动找反证、第二口径、另一方声音、辟谣记录；找不到也要记录"已找未果"。
6. verify 验证 / conflict 记录矛盾：不一致时不要挑一个信，写清分歧点、各方主张、依据、利益与可证伪条件。
7. synthesis 收敛：分层结论（事实层共识 / 解释层分歧 / 价值层不可裁决）。
最后 springautumn_commit 入库：fact 必须带 evidence 与 as_of；未经确证的说法只能是 claim。`,

  dialectic: `辩证协议（dialectic，事实层/解释层/价值层分层）：
1. frame 框定：先定义"分歧点"——不是"两边说的不一样"，而是精确到哪个事实/定义/时点分叉；列出事实层、解释层、价值层。
2. source / evidence 取证：分别取各方的一手表述与双方共享的事实；转载不是多源，别把同一通报的转载当交叉印证。
3. doubt 对抗（硬性配额至少 1 条）：主动找反证、第二口径、被忽略的一方，以及"这件事被辟谣了吗"；记录"已找未果"。
4. conflict 记录矛盾：结构化每一方的 label / claim / evidence / interests / falsifiable；不选边，不把"各方说法不一"当结论。
5. synthesis 收敛：事实层共识（能升级为 FACT 的部分）/ 解释层分歧 / 价值层不可裁决 / 什么证据会改变结论。
6. springautumn_commit 入库：至少一条 conflict + 一条 synthesis；矛盾保持 contested，不要强行收敛。`,
}

const PROTOCOL_FOOTER = `入库前检查：springautumn_note 会告诉你当前模式还缺哪些步骤；springautumn_commit 会硬性拒绝缺步骤的提交。`

const MODE_CHECKLIST = {
  quick: ['frame', 'source|evidence', 'doubt'],
  verify: ['frame', 'source', 'evidence', 'doubt', 'synthesis'],
  dialectic: ['frame', 'source|evidence', 'doubt', 'conflict', 'synthesis'],
}

// HMR 下模块代次会重新 apply；路由表却挂在 Host 的 webServer 上，必须跨代次
// 记住自己的 disposer，否则第二次 apply 会撞 "duplicate prefix route"。
const ROUTE_REGISTRY_KEY = Symbol.for('springautumn.webRoutes')

function routeRegistry() {
  if (!globalThis[ROUTE_REGISTRY_KEY]) globalThis[ROUTE_REGISTRY_KEY] = new Map()
  return globalThis[ROUTE_REGISTRY_KEY]
}

// ---------------------------------------------------------------- store

let cache

function emptyStore() {
  return { version: 2, topics: [], decisions: [] }
}

function migrate(store) {
  if (!Array.isArray(store.topics)) store.topics = []
  if (!Array.isArray(store.decisions)) store.decisions = []
  store.version = 2
  for (const topic of store.topics) {
    if (!MODES.includes(topic.mode)) topic.mode = 'verify'
    if (typeof topic.trigger !== 'string') topic.trigger = ''
    if (typeof topic.triage_id !== 'string') topic.triage_id = ''
  }
  return store
}

function loadStore() {
  if (cache) return cache
  try {
    cache = migrate(JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')))
  } catch {
    cache = emptyStore()
  }
  return cache
}

function saveStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(STORE_FILE, JSON.stringify(loadStore(), null, 2), 'utf8')
}

function nowIso() {
  return new Date().toISOString()
}

function todayIso() {
  return new Date().toISOString().slice(0, 10)
}

function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

// ------------------------------------------------------------ utilities

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
}

function bigrams(text) {
  const s = normalize(text)
  const set = new Set()
  for (let i = 0; i < s.length - 1; i += 1) set.add(s.slice(i, i + 2))
  return set
}

/** 问题相似度：字符二元组 Jaccard，够用且与语言无关。 */
function similarity(a, b) {
  if (normalize(a) === normalize(b)) return 1
  const A = bigrams(a)
  const B = bigrams(b)
  if (A.size === 0 || B.size === 0) return 0
  let hit = 0
  for (const g of A) if (B.has(g)) hit += 1
  return hit / (A.size + B.size - hit)
}

function daysBetween(fromIso, toMs) {
  const from = Date.parse(fromIso)
  if (Number.isNaN(from)) return null
  return Math.max(0, (toMs - from) / 86400000)
}

function addDays(dateIso, days) {
  const base = Date.parse(dateIso)
  const from = Number.isNaN(base) ? Date.now() : base
  return new Date(from + days * 86400000).toISOString().slice(0, 10)
}

function hostOf(url) {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

function evidenceList(input) {
  if (!Array.isArray(input)) return []
  return input
    .filter((item) => item && typeof item.url === 'string' && item.url.length > 0)
    .map((item) => ({
      url: item.url,
      title: typeof item.title === 'string' ? item.title : '',
      publisher: typeof item.publisher === 'string' && item.publisher ? item.publisher : hostOf(item.url),
      authority: AUTHORITY_SCORE[item.authority] === undefined ? 'unknown' : item.authority,
      retrieved_at: typeof item.retrieved_at === 'string' ? item.retrieved_at : nowIso(),
      quote: typeof item.quote === 'string' ? item.quote : '',
    }))
}

function modeOf(topic) {
  return MODES.includes(topic.mode) ? topic.mode : 'verify'
}

function stepKinds(topic) {
  return new Set((Array.isArray(topic.steps) ? topic.steps : []).map((s) => s.kind))
}

function hasAnyKind(topic, kinds) {
  const have = stepKinds(topic)
  return kinds.some((kind) => have.has(kind))
}

/** 返回当前模式还缺的步骤；'source|evidence' 表示二者取其一。 */
function missingSteps(topic) {
  const mode = modeOf(topic)
  const have = stepKinds(topic)
  const missing = []
  for (const need of MODE_CHECKLIST[mode]) {
    if (need.includes('|')) {
      if (!need.split('|').some((kind) => have.has(kind))) missing.push(need)
    } else if (!have.has(need)) {
      missing.push(need)
    }
  }
  return missing
}

function missingLabel(need) {
  return need.includes('|') ? need.split('|').join(' 或 ') : need
}

/** 触发判断的固定门槛：类型 + 置信度 → 基础模式，关键词只上调不下降（创意/代码除外）。 */
function triageQuestion(question, kind, confidence) {
  const base = (BASE_MODE[kind] && BASE_MODE[kind][confidence]) || 'verify'
  let mode = base
  const cues = []
  if (kind !== 'creative' && kind !== 'code') {
    for (const rule of CUE_RULES) {
      if (rule.re.test(question)) {
        cues.push(rule.name)
        if (MODE_RANK[rule.mode] > MODE_RANK[mode]) mode = rule.mode
      }
    }
  }
  const whyParts = [`类型=${kind}`, `置信=${confidence}`, `基础判断=${MODE_LABEL[base]}`]
  if (cues.length > 0) whyParts.push(`命中信号=${[...new Set(cues)].join('/')}`)
  if (mode !== base) whyParts.push(`上调为=${MODE_LABEL[mode]}`)
  return {
    mode,
    base,
    cues: [...new Set(cues)],
    why: whyParts.join('；'),
    checklist: MODE_CHECKLIST[mode] || [],
  }
}

function recordDecision(store, decision) {
  store.decisions.push(decision)
  if (store.decisions.length > 120) store.decisions.splice(0, store.decisions.length - 120)
}

function triageAdvice(mode) {
  if (mode === 'skip') {
    return '直接回答。不要调用 springautumn_open，不要为了走流程而创建 topic。'
  }
  if (mode === 'quick') {
    return '调用 springautumn_open(mode="quick")；只回答被问到的点，最小闭环 3 步 + commit。'
  }
  if (mode === 'verify') {
    return '调用 springautumn_open(mode="verify")；定位一手源，至少一条 doubt，再 commit。'
  }
  return '调用 springautumn_open(mode="dialectic")；分别取各方一手表述，至少一条 conflict + synthesis，再 commit。'
}

/** 置信度：规则可审计优先于精确（见 docs/05-cognition-design.md §5.2）。 */
function scoreUnit(unit, now) {
  const evidence = unit.evidence
  const authority = evidence.reduce((max, e) => Math.max(max, AUTHORITY_SCORE[e.authority] ?? 0.4), 0.4)

  const publishers = new Set(evidence.map((e) => e.publisher).filter(Boolean))
  let corroboration
  if (unit.type === 'conflict') corroboration = 0.2
  else if (publishers.size >= 3) corroboration = 1
  else if (publishers.size === 2) corroboration = 0.8
  else if (publishers.size === 1) corroboration = 0.5
  else corroboration = 0.2

  const vol = VOLATILITY[unit.volatility] || DEFAULT_VOLATILITY
  const age = daysBetween(unit.as_of || unit.created_at || nowIso(), now)
  const recency = age === null ? 0.3 : Math.pow(0.5, age / vol.halfLifeDays)

  let rule = 0.3
  if (unit.type === 'fact') {
    rule = unit.as_of && evidence.length > 0 && unit.object !== undefined ? 1 : 0.3
  } else if (unit.type === 'claim') {
    rule = unit.statement && evidence.length > 0 ? 1 : 0.3
  } else if (unit.type === 'conflict') {
    rule = Array.isArray(unit.sides) && unit.sides.length >= 2 && unit.sides.every((s) => s && s.claim) ? 1 : 0.3
  } else if (unit.type === 'synthesis') {
    rule = unit.synthesis && unit.synthesis.common_ground && unit.synthesis.what_would_change ? 1 : 0.3
  }

  const score = 0.4 * authority + 0.3 * corroboration + 0.2 * recency + 0.1 * rule
  const status = unit.type === 'conflict' ? 'contested' : score >= 0.7 ? 'verified' : score >= 0.4 ? 'provisional' : 'weak'
  return {
    score: Math.round(score * 100) / 100,
    factors: {
      authority: Math.round(authority * 100) / 100,
      corroboration,
      recency: Math.round(recency * 100) / 100,
      rule_check: rule,
    },
    status,
    next_review: addDays(unit.as_of || nowIso(), vol.reviewDays),
  }
}

// --------------------------------------------------------------- tools

function toolResult(text) {
  return [{ type: 'text', text }]
}

function textOutput() {
  return { schema: { type: 'string' }, render: (_args, value) => toolResult(String(value)) }
}

function registerTriage(ctx) {
  return ctx.tools.register({
    name: 'springautumn_triage',
    description:
      '判断一个问题该不该触发春秋的求知/验证/辩证流程，并给出模式与理由。拿不准时先调用它；它只做判断，不创建 topic、不检索。',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: '要判断的问题，一句话。' },
        kind: {
          type: 'string',
          enum: TRIAGE_KINDS,
          description:
            '问题类型：chat 身份/寒暄；creative 写作/创意；code 编程/操作；stable_fact 稳定常识/定义/历史事实；analysis 解释/比较/推理；time_sensitive 行情/统计/最新事件；authenticity 网传图片/传闻/辟谣；contested 双方叙事/归因/历史评价。',
        },
        confidence: {
          type: 'string',
          enum: CONFIDENCE,
          description: '你对"不查也能答对"的置信度。稳定常识用 high；答案可能过期或你不确定时用 medium/low。',
        },
        reason: { type: 'string', description: '可选：为什么这样归类。' },
      },
      required: ['question', 'kind', 'confidence'],
      additionalProperties: false,
    },
    output: textOutput(),
    timeoutMs: 5000,
    isConcurrencySafe: () => true,
    async execute(args) {
      const question = String(args?.question || '').trim()
      if (!question) throw new Error('question 不能为空')
      const kind = String(args?.kind || '')
      if (!TRIAGE_KINDS.includes(kind)) throw new Error(`kind 必须是 ${TRIAGE_KINDS.join(' / ')}`)
      const confidence = String(args?.confidence || '')
      if (!CONFIDENCE.includes(confidence)) throw new Error(`confidence 必须是 ${CONFIDENCE.join(' / ')}`)

      const store = loadStore()
      const verdict = triageQuestion(question, kind, confidence)
      const decision = {
        id: newId('d'),
        at: nowIso(),
        source: 'triage',
        question,
        kind,
        confidence,
        reason: typeof args?.reason === 'string' ? args.reason : '',
        mode: verdict.mode,
        base_mode: verdict.base,
        cues: verdict.cues,
        why: verdict.why,
      }
      recordDecision(store, decision)
      saveStore()

      const lines = [
        `decision_id: ${decision.id}`,
        `触发判断: ${verdict.mode}（${MODE_LABEL[verdict.mode]}）`,
        `理由: ${verdict.why}`,
        `清单: ${verdict.checklist.length > 0 ? verdict.checklist.map(missingLabel).join(' → ') : '无需清单'}`,
        `建议: ${triageAdvice(verdict.mode)}`,
      ]
      if (verdict.mode !== 'skip') {
        lines.push(`下一步: springautumn_open(question=..., mode="${verdict.mode}", triage_id="${decision.id}", trigger="${verdict.cues.join('/') || kind}")`)
      }
      return lines.join('\n')
    },
  })
}

function registerOpen(ctx) {
  return ctx.tools.register({
    name: 'springautumn_open',
    description:
      '开题：先查春秋账本里是否已有这个问题（或相似问题）的结论，再按 quick / verify / dialectic 返回对应的求知清单。只在 triage 判断需要触发、或问题明显属于时效/真实性/矛盾时调用；普通问题不要调用。',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: '要弄清的问题或概念，一句话。' },
        domain: { type: 'string', description: '可选领域提示，如 finance / geopolitics / health。' },
        mode: {
          type: 'string',
          enum: MODES,
          description: 'quick 快查 | verify 验证 | dialectic 辩证。省略时按已有 triage 判断或默认 verify。',
        },
        trigger: {
          type: 'string',
          description: '为什么触发春秋（如"时效性：股息率每日变化"）。会写进面板，便于审计。',
        },
        triage_id: {
          type: 'string',
          description: '可选：springautumn_triage 返回的 decision_id。平台会以该判断为准，防止模型绕过门槛。',
        },
      },
      required: ['question'],
      additionalProperties: false,
    },
    output: textOutput(),
    timeoutMs: 10000,
    isConcurrencySafe: () => true,
    async execute(args) {
      const question = String(args?.question || '').trim()
      if (!question) throw new Error('question 不能为空')
      const store = loadStore()

      let decision = null
      if (typeof args?.triage_id === 'string' && args.triage_id) {
        decision = store.decisions.find((d) => d.id === args.triage_id)
        if (!decision) throw new Error(`未找到 triage 判断: ${args.triage_id}`)
        if (decision.mode === 'skip') {
          throw new Error('该问题被判断为 skip（不触发春秋）。直接回答；如果判断有误，请重新调用 springautumn_triage。')
        }
        if (decision.question && similarity(decision.question, question) < 0.5) {
          throw new Error('triage_id 对应的问题与本次 question 不一致；请重新判断，避免复用一个不相干的触发结论。')
        }
      }

      const requested = MODES.includes(args?.mode) ? args.mode : null
      let mode = decision ? decision.mode : requested || 'verify'
      if (decision && requested && requested !== decision.mode) mode = decision.mode

      const related = store.topics
        .map((topic) => ({ topic, sim: similarity(topic.question, question) }))
        .filter((row) => row.sim >= 0.5)
        .sort((a, b) => b.sim - a.sim)
        .slice(0, 3)

      const exact = related.find((row) => row.sim === 1)
      let topic = exact ? exact.topic : null
      const created = !topic

      if (!topic) {
        topic = {
          id: newId('t'),
          question,
          domain: typeof args?.domain === 'string' ? args.domain : '',
          status: 'open',
          mode,
          trigger:
            typeof args?.trigger === 'string' && args.trigger
              ? args.trigger
              : decision
                ? decision.cues.join('/') || decision.kind
                : '',
          triage_id: decision ? decision.id : '',
          created_at: nowIso(),
          concluded_at: null,
          conclusion: '',
          steps: [],
          units: [],
        }
        store.topics.push(topic)
      }

      if (!decision) {
        decision = {
          id: newId('d'),
          at: nowIso(),
          source: 'open',
          question,
          kind: 'manual',
          confidence: 'unknown',
          reason: typeof args?.trigger === 'string' ? args.trigger : '',
          mode: modeOf(topic),
          base_mode: modeOf(topic),
          cues: [],
          why: `agent 直接开题（mode=${modeOf(topic)}）`,
        }
        recordDecision(store, decision)
        if (created) topic.triage_id = decision.id
      }
      if (created) saveStore()

      if (exact) mode = modeOf(topic)

      const lines = []
      lines.push(`topic_id: ${topic.id}`)
      lines.push(`问题: ${topic.question}`)
      lines.push(`模式: ${mode}（${MODE_LABEL[mode]}）${topic.trigger ? ` · 触发原因: ${topic.trigger}` : ''}`)
      if (decision) lines.push(`判断: ${decision.why}`)
      const hasConclusion = topic.status === 'concluded' || (topic.concluded_at && topic.units.length > 0)
      if (hasConclusion) {
        const today = todayIso()
        const due = topic.units.filter((u) => u.next_review && u.next_review <= today && u.status !== 'superseded')
        lines.push(`账本已有结论（${topic.concluded_at || '未知时间'}）：${topic.conclusion || '（无摘要）'}`)
        if (topic.status !== 'concluded') lines.push('注意：该结论之后又有新步骤，可能正在更新；以最新 commit 为准。')
        lines.push(
          due.length > 0
            ? `时效检查: ${due.length} 条单元已到复查日（${due.map((u) => u.next_review).join(', ')}），使用前必须复核。`
            : '时效检查: 暂无到期单元；仍需确认结论是否仍满足当前口径。',
        )
      } else {
        lines.push('账本状态: 该问题尚无已收敛结论，需要走完当前模式的清单。')
      }
      if (related.length > 0) {
        lines.push('\n相关已有知识：')
        for (const row of related) {
          lines.push(`- [相似度 ${row.sim.toFixed(2)}] ${row.topic.question} → ${row.topic.units.length} 条单元`)
          for (const unit of row.topic.units.slice(0, 6)) {
            const conf = unit.confidence ? unit.confidence.score : '?'
            lines.push(
              `    · ${unit.type.toUpperCase()} (conf ${conf}, as_of ${unit.as_of || '?'}, ${unit.status}) ${unit.statement}`,
            )
          }
        }
        lines.push('先判断这些结论是否过期/是否够用；够用就直接引用，不够就更新（commit 会覆盖同 subject+predicate 的旧单元）。')
      } else {
        lines.push('先验知识: 无（该问题首次求知）。')
      }
      lines.push('')
      lines.push(PROTOCOL_BY_MODE[mode])
      lines.push('')
      lines.push(PROTOCOL_COMMON)
      lines.push('')
      lines.push(PROTOCOL_FOOTER)
      return lines.join('\n')
    },
  })
}

function registerNote(ctx) {
  return ctx.tools.register({
    name: 'springautumn_note',
    description:
      '记录求知轨迹的一步（当前模式清单中的任一步）。轨迹会实时出现在春秋左栏面板里，也是结论的审计依据。',
    parameters: {
      type: 'object',
      properties: {
        topic_id: { type: 'string', description: 'springautumn_open 返回的 topic_id。' },
        kind: {
          type: 'string',
          enum: KINDS,
          description:
            'frame 框定 | search 检索 | source 定位源 | evidence 取证 | doubt 对抗追问 | verify 验证 | conflict 记录矛盾 | synthesis 收敛',
        },
        title: { type: 'string', description: '一句话概括这一步做了什么/发现了什么。' },
        detail: { type: 'string', description: '细节：口径、数字、原文片段、为什么这样判断。' },
        stance: { type: 'string', description: '可选：这一方/这个来源的立场（用于矛盾场景）。' },
        refs: {
          type: 'array',
          description: '这一步引用的来源。',
          items: {
            type: 'object',
            properties: {
              url: { type: 'string' },
              title: { type: 'string' },
              publisher: { type: 'string' },
              authority: { type: 'string', enum: ['primary', 'official', 'secondary', 'general'] },
            },
            required: ['url'],
            additionalProperties: false,
          },
        },
      },
      required: ['topic_id', 'kind', 'title'],
      additionalProperties: false,
    },
    output: textOutput(),
    timeoutMs: 10000,
    isConcurrencySafe: () => true,
    async execute(args) {
      const store = loadStore()
      const topic = store.topics.find((t) => t.id === args?.topic_id)
      if (!topic) throw new Error(`未找到 topic: ${args?.topic_id}`)
      const kind = String(args?.kind || '')
      if (!KINDS.includes(kind)) throw new Error(`kind 必须是 ${KINDS.join(' / ')}`)

      const refs = Array.isArray(args?.refs)
        ? args.refs
            .filter((r) => r && typeof r.url === 'string')
            .map((r) => ({
              url: r.url,
              title: typeof r.title === 'string' ? r.title : '',
              publisher: typeof r.publisher === 'string' ? r.publisher : hostOf(r.url),
              authority: r.authority || 'general',
            }))
        : []

      const step = {
        id: newId('s'),
        at: nowIso(),
        kind,
        title: String(args?.title || ''),
        detail: typeof args?.detail === 'string' ? args.detail : '',
        stance: typeof args?.stance === 'string' ? args.stance : '',
        refs,
      }
      topic.steps.push(step)
      if (topic.status === 'concluded') topic.status = 'open'
      saveStore()

      const mode = modeOf(topic)
      const missing = missingSteps(topic)
      return [
        `已记录 #${topic.steps.length} ${kind}: ${step.title}`,
        `topic ${topic.id} 模式 ${mode}，当前 ${topic.steps.length} 步；已有类型: ${[...stepKinds(topic)].join(', ')}`,
        missing.length > 0
          ? `还缺（commit 前必须补齐）: ${missing.map(missingLabel).join(', ')}`
          : `${mode} 模式清单已齐，可以 springautumn_commit。`,
      ].join('\n')
    },
  })
}

function registerCommit(ctx) {
  return ctx.tools.register({
    name: 'springautumn_commit',
    description:
      '收敛入库：把这次求知的结论写成认知单元（fact / claim / conflict / synthesis）。置信度由平台按权威性、多源一致性、时效、完整性计算，模型只提供依据。',
    parameters: {
      type: 'object',
      properties: {
        topic_id: { type: 'string', description: 'springautumn_open 返回的 topic_id。' },
        conclusion: { type: 'string', description: '给调用方的最终结论摘要（可以包含不确定性）。' },
        units: {
          type: 'array',
          description: '要入库的认知单元，至少一条。',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: UNIT_TYPES },
              statement: { type: 'string', description: '一句话断言；矛盾/综合用完整句子。' },
              verdict: {
                type: 'string',
                enum: ['true', 'false', 'unverified'],
                description: 'claim 专用：该说法经核查为真/假/未定；false 入库为 refuted。',
              },
              subject: { type: 'string' },
              predicate: { type: 'string' },
              object: {
                description: '数值或结构化值（事实类必填）；复杂对象写成 JSON 文本。',
                oneOf: [{ type: 'string' }, { type: 'number' }],
              },
              basis: { type: 'string', description: '口径，如 annualized / ttm / 名义值。' },
              as_of: { type: 'string', description: '该断言对应的世界时点 YYYY-MM-DD。' },
              volatility: { type: 'string', enum: ['intraday', 'daily', 'weekly', 'seasonal', 'stable'] },
              evidence: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    url: { type: 'string' },
                    title: { type: 'string' },
                    publisher: { type: 'string' },
                    authority: { type: 'string', enum: ['primary', 'official', 'secondary', 'general'] },
                    quote: { type: 'string' },
                    retrieved_at: { type: 'string' },
                  },
                  required: ['url'],
                  additionalProperties: false,
                },
              },
              sides: {
                type: 'array',
                description: '矛盾单元必填：各方主张、依据、利益、可证伪条件。',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    claim: { type: 'string' },
                    evidence: { type: 'string' },
                    interests: { type: 'string' },
                    falsifiable: { type: 'string' },
                  },
                  required: ['label', 'claim'],
                  additionalProperties: false,
                },
              },
              synthesis: {
                type: 'object',
                description: '综合单元必填：事实层共识、未决部分、什么证据能改变结论。',
                properties: {
                  common_ground: { type: 'string' },
                  unresolved: { type: 'string' },
                  what_would_change: { type: 'string' },
                },
                required: ['common_ground', 'unresolved', 'what_would_change'],
                additionalProperties: false,
              },
            },
            required: ['type', 'statement'],
            additionalProperties: false,
          },
        },
      },
      required: ['topic_id', 'units'],
      additionalProperties: false,
    },
    output: textOutput(),
    timeoutMs: 10000,
    isConcurrencySafe: () => false,
    async execute(args) {
      const store = loadStore()
      const topic = store.topics.find((t) => t.id === args?.topic_id)
      if (!topic) throw new Error(`未找到 topic: ${args?.topic_id}`)
      const units = Array.isArray(args?.units) ? args.units : []
      if (units.length === 0) throw new Error('units 不能为空')

      const mode = modeOf(topic)
      const missing = missingSteps(topic)
      if (missing.length > 0) {
        throw new Error(
          `${mode} 模式还缺步骤：${missing.map(missingLabel).join(', ')}。先 springautumn_note 补齐，再 commit。`,
        )
      }

      if (mode === 'dialectic') {
        const hasConflict = units.some((u) => u && u.type === 'conflict')
        const hasSynthesis = units.some((u) => u && u.type === 'synthesis')
        if (!hasConflict || !hasSynthesis) {
          throw new Error('dialectic 模式必须至少提交一条 conflict 和一条 synthesis 单元；矛盾本身是知识，不要和稀泥。')
        }
      }

      const kinds = stepKinds(topic)
      const hasAdversarial = kinds.has('doubt') || kinds.has('conflict')

      const now = Date.now()
      const committed = []
      for (const raw of units) {
        const type = String(raw?.type || '')
        if (!UNIT_TYPES.includes(type)) throw new Error(`unit.type 必须是 ${UNIT_TYPES.join(' / ')}`)
        const statement = String(raw?.statement || '').trim()
        if (!statement) throw new Error('unit.statement 不能为空')
        const evidence = evidenceList(raw?.evidence)
        if (type === 'fact' && evidence.length === 0) {
          throw new Error('fact 必须带 evidence（url + 时间），否则请记为 claim')
        }
        if (type === 'conflict') {
          const sides = Array.isArray(raw?.sides) ? raw.sides : []
          if (sides.length < 2 || sides.some((s) => !s || !s.claim)) {
            throw new Error('conflict 必须有至少两方 sides，且每方都有 claim')
          }
        }
        if (type === 'synthesis') {
          const synth = raw?.synthesis
          if (
            !synth ||
            typeof synth.common_ground !== 'string' ||
            typeof synth.unresolved !== 'string' ||
            typeof synth.what_would_change !== 'string' ||
            !synth.common_ground ||
            !synth.unresolved ||
            !synth.what_would_change
          ) {
            throw new Error('synthesis 必须写清 common_ground / unresolved / what_would_change')
          }
        }
        const unit = {
          id: newId('u'),
          topic_id: topic.id,
          type,
          statement,
          subject: typeof raw?.subject === 'string' ? raw.subject : '',
          predicate: typeof raw?.predicate === 'string' ? raw.predicate : '',
          object: raw?.object === undefined ? undefined : raw.object,
          basis: typeof raw?.basis === 'string' ? raw.basis : '',
          as_of: typeof raw?.as_of === 'string' ? raw.as_of : '',
          volatility: VOLATILITY[raw?.volatility] ? raw.volatility : 'daily',
          verdict: raw?.verdict === 'true' || raw?.verdict === 'false' ? raw.verdict : 'unverified',
          evidence,
          sides: Array.isArray(raw?.sides) ? raw.sides : [],
          synthesis: raw?.synthesis && typeof raw.synthesis === 'object' ? raw.synthesis : null,
          created_at: new Date(now).toISOString(),
          valid_from: typeof raw?.as_of === 'string' ? raw.as_of : new Date(now).toISOString().slice(0, 10),
          valid_to: null,
        }
        const scored = scoreUnit(unit, now)
        unit.confidence = { score: scored.score, factors: scored.factors }
        unit.status = hasAdversarial ? scored.status : scored.status === 'verified' ? 'provisional' : scored.status
        // 说法被证伪也是一等知识：claim + verdict=false → refuted（置信度衡量的是"证据强度"，状态表达真值判定）
        if (type === 'claim' && unit.verdict === 'false') unit.status = 'refuted'
        const today = todayIso()
        unit.next_review = scored.next_review < today ? today : scored.next_review
        unit.adversarial_checked = hasAdversarial
        unit.note = hasAdversarial ? '' : '本次求知没有 doubt/conflict 记录，状态已降级为 provisional'

        for (const old of topic.units) {
          if (
            type === 'fact' &&
            old.type === 'fact' &&
            old.subject === unit.subject &&
            old.predicate === unit.predicate &&
            old.status !== 'superseded'
          ) {
            old.status = 'superseded'
            old.valid_to = unit.valid_from
            old.superseded_by = unit.id
          }
        }
        topic.units.push(unit)
        committed.push(unit)
      }

      topic.status = 'concluded'
      topic.concluded_at = nowIso()
      topic.conclusion =
        typeof args?.conclusion === 'string' && args.conclusion
          ? args.conclusion
          : committed.map((u) => u.statement).join('；')
      saveStore()

      const lines = [
        `已入库 ${committed.length} 条认知单元（topic ${topic.id}，模式 ${mode}，共 ${topic.steps.length} 步）`,
      ]
      committed.forEach((u, i) => {
        lines.push(
          `${i + 1}. ${u.type.toUpperCase()} · 置信 ${u.confidence.score} · ${u.status} · as_of ${u.as_of || '?'} · 复查 ${u.next_review}`,
        )
        lines.push(`   ${u.statement}`)
        if (u.note) lines.push(`   注意：${u.note}`)
      })
      return lines.join('\n')
    },
  })
}

function registerPrompt(ctx) {
  const order = (() => {
    try {
      return ctx.systemPrompt.getSectionOrder('TOOL_WEB_FETCH')
    } catch {
      return 900
    }
  })()
  return ctx.systemPrompt.section({
    name: 'springautumn:protocol',
    order,
    text: ({ scope }) =>
      ctx.tools.get('springautumn_open', scope) === undefined
        ? ''
        : `春秋 / SpringAutumn 已启用：按需求知，不要误触发。

【先判断，再回答】
- 直接回答，不调用春秋：寒暄/身份（"你是谁"）、创作、代码、操作类任务；以及稳定的高置信常识（如"北京是中国的首都吗"）。
- 触发春秋：
  · 时效性——行情、利率、统计、新闻、政策，"最新/当前/今天"；
  · 真实性——网传图片/视频/传闻、"真的吗/出处/辟谣"；
  · 矛盾性——双方叙事、归因、历史评价、"谁干的/为什么说法不一"。
- 拿不准时先 springautumn_triage(question, kind, confidence)：返回 skip 就直接答；quick/verify/dialectic 再 springautumn_open(mode=..., triage_id=...)。
- 用户明确说"用春秋/查证一下/别凭记忆"时，即使问题简单也要触发；用户说"直接回答/不用查"时不要触发。

【触发之后】
先 springautumn_open 查账本、拿当前模式的清单，再按清单用 springautumn_note 留下轨迹，最后 springautumn_commit 入库。
数值只能来自工具返回；未经确证的传闻只记 claim；矛盾用 conflict 的 sides 结构化，不选边。`,
  })
}

function registerApi(ctx) {
  const server = ctx.get('webServer')
  if (!server || typeof server.register !== 'function') return () => {}

  const handler = (req, res) => {
    try {
      if (req.method !== 'GET') {
        res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: false, error: 'method not allowed' }))
        return
      }
      const store = loadStore()
      const topics = [...store.topics]
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .map((topic) => ({
          id: topic.id,
          question: topic.question,
          domain: topic.domain || '',
          status: topic.status,
          mode: modeOf(topic),
          trigger: topic.trigger || '',
          triage_id: topic.triage_id || '',
          created_at: topic.created_at,
          concluded_at: topic.concluded_at,
          conclusion: topic.conclusion || '',
          steps: topic.steps,
          units: topic.units,
        }))
      const decisions = [...store.decisions]
        .slice(-20)
        .reverse()
        .map((d) => ({
          id: d.id,
          at: d.at,
          source: d.source,
          question: d.question,
          kind: d.kind,
          confidence: d.confidence,
          mode: d.mode,
          why: d.why,
          reason: d.reason || '',
        }))
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(
        JSON.stringify({
          ok: true,
          generated_at: nowIso(),
          stats: {
            topics: topics.length,
            units: topics.reduce((n, t) => n + t.units.length, 0),
            decisions: store.decisions.length,
          },
          topics,
          decisions,
        }),
      )
    } catch (error) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: false, error: String(error && error.message ? error.message : error) }))
    }
  }

  const registry = routeRegistry()
  const serverKey = (() => {
    try {
      return server.getOrigin()
    } catch {
      return 'web'
    }
  })()
  const disposers = []
  for (const path of API_PATHS) {
    const key = `${serverKey}${path}`
    const previous = registry.get(key)
    if (typeof previous === 'function') {
      try {
        previous()
      } catch {
        /* 上一代已回收 */
      }
      registry.delete(key)
    }
    try {
      const dispose = server.register({ kind: 'exact', path, handler })
      registry.set(key, dispose)
      disposers.push(() => {
        try {
          dispose()
        } catch {
          /* 已回收 */
        }
        if (registry.get(key) === dispose) registry.delete(key)
      })
    } catch {
      // 旧进程里可能残留上一代未登记的同一前缀（例如安装失败的那一次）。
      // 不阻断插件激活：工具与账本仍可用，刷新页面后面板会走已存在的路由；
      // 下次完整重启后由新一代干净地重新登记。
    }
  }
  return () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        /* 已回收 */
      }
    }
  }
}

export const inject = ['tools', 'systemPrompt']

export function apply(ctx) {
  // 显式拥有每个注册：路由不会随 fiber 自动回收，必须自己 dispose，否则热重载会撞 "duplicate prefix route"。
  ctx.effect(() => {
    const disposers = [
      registerTriage(ctx),
      registerOpen(ctx),
      registerNote(ctx),
      registerCommit(ctx),
      registerPrompt(ctx),
      registerApi(ctx),
    ]
    return () => {
      for (const dispose of disposers) {
        try {
          if (typeof dispose === 'function') dispose()
        } catch {
          /* 已回收 */
        }
      }
    }
  })
}

export { triageQuestion, MODE_CHECKLIST }
