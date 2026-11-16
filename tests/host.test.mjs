import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'springautumn-test-'))
process.env.SPRINGAUTUMN_DATA_DIR = dataDir

const { apply, triageQuestion, MODE_CHECKLIST } = await import('../plugin/index.js')

function makeCtx() {
  const tools = new Map()
  const sections = new Map()
  const ctx = {
    tools: {
      register(definition) {
        tools.set(definition.name, definition)
        return () => tools.delete(definition.name)
      },
      get(name) {
        return tools.get(name)
      },
    },
    systemPrompt: {
      getSectionOrder() {
        return 900
      },
      section(definition) {
        sections.set(definition.name, definition)
        return () => sections.delete(definition.name)
      },
    },
    get() {
      return undefined
    },
    effect(fn) {
      const dispose = fn()
      return () => {
        if (typeof dispose === 'function') dispose()
      }
    },
  }
  return { ctx, tools, sections }
}

const { ctx, tools, sections } = makeCtx()
apply(ctx)

async function call(name, args) {
  const definition = tools.get(name)
  assert(definition, `missing tool ${name}`)
  return await definition.execute(args, { signal: new AbortController().signal })
}

function readStore() {
  return JSON.parse(fs.readFileSync(path.join(dataDir, 'store.json'), 'utf8'))
}

const results = []

function check(label, fn) {
  try {
    fn()
    results.push({ label, ok: true })
  } catch (error) {
    results.push({ label, ok: false, error: error && error.stack ? error.stack : String(error) })
  }
}

async function checkAsync(label, fn) {
  try {
    await fn()
    results.push({ label, ok: true })
  } catch (error) {
    results.push({ label, ok: false, error: error && error.stack ? error.stack : String(error) })
  }
}

// ---------------------------------------------------------------- triage

const triage = (question, kind, confidence) => triageQuestion(question, kind, confidence)

check('triage: 你是谁 → skip', () => {
  assert.equal(triage('你是谁', 'chat', 'high').mode, 'skip')
})

check('triage: 北京是中国的首都吗 → skip', () => {
  assert.equal(triage('北京是中国的首都吗', 'stable_fact', 'high').mode, 'skip')
})

check('triage: 稳定事实但低置信 → verify', () => {
  assert.equal(triage('北京是中国的首都吗', 'stable_fact', 'low').mode, 'verify')
})

check('triage: AAPL 当前股息率 → verify（时效信号）', () => {
  const verdict = triage('AAPL 当前股息率是多少？', 'stable_fact', 'high')
  assert.equal(verdict.mode, 'verify')
  assert(verdict.cues.includes('时效性'))
})

check('triage: 网传图片是真的吗 → verify（真实性信号）', () => {
  const verdict = triage('这张最近流行的图片是真的吗？', 'authenticity', 'high')
  assert.equal(verdict.mode, 'verify')
  assert(verdict.cues.includes('真实性'))
})

check('triage: 北溪是谁干的 → dialectic（争议信号）', () => {
  const verdict = triage('北溪管道爆炸是谁干的？为什么各方说法不一', 'contested', 'high')
  assert.equal(verdict.mode, 'dialectic')
  assert(verdict.cues.includes('争议性'))
})

check('triage: 写一首诗 → skip（创意任务不被关键词误触发）', () => {
  assert.equal(triage('帮我写一首关于春天和战争的诗歌', 'creative', 'high').mode, 'skip')
})

check('triage: 今天几号 → 至少 verify（chat 被时效信号上调）', () => {
  assert.equal(triage('今天几号？', 'chat', 'high').mode, 'verify')
})

// ---------------------------------------------------------------- tools

await checkAsync('triage tool: 记录 decision 并返回 decision_id', async () => {
  const text = await call('springautumn_triage', { question: '你是谁', kind: 'chat', confidence: 'high' })
  assert.match(text, /触发判断: skip/)
  assert.match(text, /decision_id: d_/)
  const store = readStore()
  assert(store.decisions.length >= 1)
  assert.equal(store.decisions.at(-1).mode, 'skip')
})

await checkAsync('triage tool: 拒绝非法 kind', async () => {
  await assert.rejects(
    () => call('springautumn_triage', { question: 'x', kind: 'unknown', confidence: 'high' }),
    /kind 必须是/,
  )
})

await checkAsync('open: skip 判断不能开题', async () => {
  const triageText = await call('springautumn_triage', { question: '你叫什么名字', kind: 'chat', confidence: 'high' })
  const id = triageText.match(/decision_id: (d_[a-z0-9]+)/)[1]
  await assert.rejects(
    () => call('springautumn_open', { question: '你叫什么名字', triage_id: id }),
    /skip/,
  )
})

await checkAsync('quick 闭环：frame + source + doubt + commit', async () => {
  const triageText = await call('springautumn_triage', {
    question: '水的沸点是多少摄氏度（标准大气压）',
    kind: 'stable_fact',
    confidence: 'medium',
  })
  assert.match(triageText, /触发判断: quick/)
  const triageId = triageText.match(/decision_id: (d_[a-z0-9]+)/)[1]
  const openText = await call('springautumn_open', {
    question: '水的沸点是多少摄氏度（标准大气压）',
    mode: 'quick',
    triage_id: triageId,
    trigger: '稳定事实，需要一次快查',
  })
  const topicId = openText.match(/topic_id: (t_[a-z0-9]+)/)[1]
  assert.match(openText, /快查协议/)
  await call('springautumn_note', {
    topic_id: topicId,
    kind: 'frame',
    title: '判据：标准大气压下的沸点',
    detail: '判据：1 atm、纯水、摄氏度。',
  })
  await call('springautumn_note', {
    topic_id: topicId,
    kind: 'source',
    title: '权威源：NIST / 标准手册',
    detail: '优先找计量机构或物理常数表。',
  })
  await call('springautumn_note', {
    topic_id: topicId,
    kind: 'doubt',
    title: '反查：气压与纯度会影响沸点',
    detail: '确认题目给的是标准大气压；否则 100°C 不成立。',
  })
  const commitText = await call('springautumn_commit', {
    topic_id: topicId,
    conclusion: '标准大气压下纯水沸点 100°C。',
    units: [
      {
        type: 'fact',
        statement: '标准大气压（1 atm）下纯水的沸点为 100°C',
        subject: '水',
        predicate: 'boiling_point_celsius_at_1atm',
        object: 100,
        basis: '1 atm，纯水',
        as_of: '2026-11-15',
        volatility: 'stable',
        evidence: [
          {
            url: 'https://example.org/water-boiling-point',
            title: 'Water boiling point reference',
            publisher: 'Example Metrology Institute',
            authority: 'official',
            quote: 'At 1 atm, pure water boils at 100 °C.',
          },
        ],
      },
    ],
  })
  assert.match(commitText, /模式 quick/)
  const store = readStore()
  const topic = store.topics.find((t) => t.id === topicId)
  assert(topic)
  assert.equal(topic.mode, 'quick')
  assert.equal(topic.units.length, 1)
  assert.equal(topic.status, 'concluded')
})

await checkAsync('verify 门禁：缺 source/evidence/doubt 时 commit 被拒绝', async () => {
  const openText = await call('springautumn_open', {
    question: 'AAPL 当前股息率是多少？口径与时点说清',
    mode: 'verify',
    trigger: '时效性：股息率每日变化',
  })
  const topicId = openText.match(/topic_id: (t_[a-z0-9]+)/)[1]
  await call('springautumn_note', { topic_id: topicId, kind: 'frame', title: '判据：年化股息率' })
  await assert.rejects(
    () =>
      call('springautumn_commit', {
        topic_id: topicId,
        units: [{ type: 'claim', statement: 'AAPL 股息率约 0.3%' }],
      }),
    /还缺步骤/,
  )
})

await checkAsync('verify 闭环：五步齐全后可入库', async () => {
  const openText = await call('springautumn_open', {
    question: 'MSFT 当前股息率是多少？口径与时点说清',
    mode: 'verify',
    trigger: '时效性：股息率每日变化',
  })
  const topicId = openText.match(/topic_id: (t_[a-z0-9]+)/)[1]
  await call('springautumn_note', { topic_id: topicId, kind: 'frame', title: '判据：年化股息率' })
  await call('springautumn_note', { topic_id: topicId, kind: 'source', title: '定位源：交易所/IR' })
  await call('springautumn_note', {
    topic_id: topicId,
    kind: 'evidence',
    title: '取证：季度 DPS 与收盘价',
    detail: 'DPS 0.83，收盘 400，年化约 0.83%。',
  })
  await call('springautumn_note', { topic_id: topicId, kind: 'doubt', title: '反查：第二源与口径' })
  await call('springautumn_note', { topic_id: topicId, kind: 'synthesis', title: '收敛：事实层成立，第二源缺口' })
  const commitText = await call('springautumn_commit', {
    topic_id: topicId,
    units: [
      {
        type: 'fact',
        statement: 'MSFT 年化股息率约 0.83%',
        subject: 'MSFT',
        predicate: 'dividend_yield_annualized',
        object: 0.83,
        basis: 'annualized',
        as_of: '2026-11-15',
        volatility: 'daily',
        evidence: [
          {
            url: 'https://example.org/msft-dividend',
            title: 'MSFT dividend',
            publisher: 'Example Data',
            authority: 'secondary',
            quote: 'Annual dividend $3.32, price $400.',
          },
        ],
      },
    ],
  })
  assert.match(commitText, /模式 verify/)
})

await checkAsync('verify 门禁：缺 synthesis 时 commit 被拒绝', async () => {
  const openText = await call('springautumn_open', {
    question: 'GOOG 当前股息率是多少？口径与时点说清',
    mode: 'verify',
    trigger: '时效性：股息率每日变化',
  })
  const topicId = openText.match(/topic_id: (t_[a-z0-9]+)/)[1]
  await call('springautumn_note', { topic_id: topicId, kind: 'frame', title: '判据：年化股息率' })
  await call('springautumn_note', { topic_id: topicId, kind: 'source', title: '定位源：交易所/IR' })
  await call('springautumn_note', { topic_id: topicId, kind: 'evidence', title: '取证：季度 DPS 与收盘价' })
  await call('springautumn_note', { topic_id: topicId, kind: 'doubt', title: '反查：第二源与口径' })
  await assert.rejects(
    () =>
      call('springautumn_commit', {
        topic_id: topicId,
        units: [{ type: 'claim', statement: 'GOOG 股息率约 0.5%' }],
      }),
    /synthesis/,
  )
})

await checkAsync('dialectic 门禁：缺 conflict/synthesis 单元时 commit 被拒绝', async () => {
  const openText = await call('springautumn_open', {
    question: '某地缘冲突是谁先动手的？双方说法为何不一致',
    mode: 'dialectic',
    trigger: '争议性：双方叙事',
  })
  const topicId = openText.match(/topic_id: (t_[a-z0-9]+)/)[1]
  await call('springautumn_note', { topic_id: topicId, kind: 'frame', title: '拆事实层/解释层/价值层' })
  await call('springautumn_note', { topic_id: topicId, kind: 'source', title: '双方一手表述' })
  await call('springautumn_note', { topic_id: topicId, kind: 'doubt', title: '找反证' })
  await call('springautumn_note', { topic_id: topicId, kind: 'conflict', title: '分歧点：谁先开火' })
  await call('springautumn_note', { topic_id: topicId, kind: 'synthesis', title: '分层收敛' })
  await assert.rejects(
    () =>
      call('springautumn_commit', {
        topic_id: topicId,
        units: [{ type: 'synthesis', statement: '事实层清楚，归因未决', synthesis: { common_ground: 'a', unresolved: 'b', what_would_change: 'c' } }],
      }),
    /必须至少提交一条 conflict 和一条 synthesis/,
  )
})

await checkAsync('dialectic 闭环：conflict + synthesis 入库，状态 contested/provisional', async () => {
  const openText = await call('springautumn_open', {
    question: '某历史事件的责任归属为何长期争议？',
    mode: 'dialectic',
    trigger: '争议性：历史评价',
  })
  const topicId = openText.match(/topic_id: (t_[a-z0-9]+)/)[1]
  await call('springautumn_note', { topic_id: topicId, kind: 'frame', title: '拆三层' })
  await call('springautumn_note', { topic_id: topicId, kind: 'source', title: '各方一手材料' })
  await call('springautumn_note', { topic_id: topicId, kind: 'doubt', title: '反证与已找未果' })
  await call('springautumn_note', { topic_id: topicId, kind: 'conflict', title: '分歧点：国家授权是否成立' })
  await call('springautumn_note', { topic_id: topicId, kind: 'synthesis', title: '事实层共识 + 解释层分歧' })
  const commitText = await call('springautumn_commit', {
    topic_id: topicId,
    units: [
      {
        type: 'conflict',
        statement: '责任归属存在结构性矛盾：物理证据与政治归因之间缺一环',
        sides: [
          { label: 'A 方', claim: '国家授权成立', evidence: '司法程序', interests: '国内政治', falsifiable: '若无法连接到决策层' },
          { label: 'B 方', claim: '国家未参与', evidence: '官方否认', interests: '维持联盟', falsifiable: '若出现指挥链证据' },
        ],
      },
      {
        type: 'synthesis',
        statement: '事实层可确证，归因层未决',
        synthesis: {
          common_ground: '事件发生与物理证据多源一致',
          unresolved: '国家授权是否成立',
          what_would_change: '出现指挥链或资金链证据',
        },
      },
    ],
  })
  assert.match(commitText, /模式 dialectic/)
  const store = readStore()
  const topic = store.topics.find((t) => t.id === topicId)
  const conflict = topic.units.find((u) => u.type === 'conflict')
  const synth = topic.units.find((u) => u.type === 'synthesis')
  assert.equal(conflict.status, 'contested')
  assert.equal(synth.status, 'provisional')
})

await checkAsync('open：同一问题复用已有 topic，不重复创建', async () => {
  const first = await call('springautumn_open', { question: '重复问题复用测试：太阳从哪边升起？', mode: 'quick' })
  const firstId = first.match(/topic_id: (t_[a-z0-9]+)/)[1]
  const second = await call('springautumn_open', { question: '重复问题复用测试：太阳从哪边升起？', mode: 'quick' })
  const secondId = second.match(/topic_id: (t_[a-z0-9]+)/)[1]
  assert.equal(firstId, secondId)
})

check('system prompt section registered', () => {
  assert(sections.has('springautumn:protocol'))
})

check('all four tools registered', () => {
  for (const name of ['springautumn_triage', 'springautumn_open', 'springautumn_note', 'springautumn_commit']) {
    assert(tools.has(name), `missing ${name}`)
  }
})

check('mode checklists are internally consistent', () => {
  for (const mode of Object.keys(MODE_CHECKLIST)) {
    assert(Array.isArray(MODE_CHECKLIST[mode]))
  }
})

const failed = results.filter((r) => !r.ok)
for (const result of results) {
  console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.label}`)
  if (!result.ok) console.log(result.error)
}
console.log(`\n${results.length - failed.length}/${results.length} passed; store: ${path.join(dataDir, 'store.json')}`)
if (failed.length > 0) process.exitCode = 1
