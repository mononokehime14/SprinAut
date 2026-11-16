window.__ModuleLoader__.load({
  id: '@springautumn/dsh-springautumn',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    const PANEL_ID = 'springautumn'
    // 先走稳定入口，再回退到早期路径（旧路由不会随插件热重载回收）。
    const ENDPOINTS = [
      '/springautumn-api/state',
      '/springautumn/state',
      '/sprinaut-api/state',
      '/sprinaut/api/state',
    ]
    const POLL_MS = 2500

    async function fetchState() {
      let lastError = null
      for (const url of ENDPOINTS) {
        try {
          const res = await fetch(url, { headers: { accept: 'application/json' } })
          if (!res.ok) {
            lastError = new Error(`HTTP ${res.status}`)
            continue
          }
          return await res.json()
        } catch (error) {
          lastError = error
        }
      }
      throw lastError || new Error('无法连接春秋知识账本')
    }

    const KIND_META = {
      frame: { label: '框定', color: 'var(--dsw-alias-label-secondary)' },
      search: { label: '检索', color: 'var(--dsw-alias-state-idle-primary)' },
      source: { label: '定位源', color: 'var(--dsw-alias-brand-primary)' },
      evidence: { label: '取证', color: 'var(--dsw-alias-state-success-primary)' },
      doubt: { label: '对抗', color: 'var(--dsw-alias-state-warn-primary)' },
      verify: { label: '验证', color: 'var(--dsw-alias-state-success-primary)' },
      conflict: { label: '矛盾', color: 'var(--dsw-alias-state-error-primary)' },
      synthesis: { label: '收敛', color: 'var(--dsw-alias-brand-primary)' },
    }

    const UNIT_META = {
      fact: { label: 'FACT 事实', color: 'var(--dsw-alias-state-success-primary)' },
      claim: { label: 'CLAIM 说法', color: 'var(--dsw-alias-state-warn-primary)' },
      conflict: { label: 'CONFLICT 矛盾', color: 'var(--dsw-alias-state-error-primary)' },
      synthesis: { label: 'SYNTHESIS 综合', color: 'var(--dsw-alias-brand-primary)' },
    }

    const MODE_META = {
      skip: { label: '不触发', color: 'var(--dsw-alias-label-secondary)' },
      quick: { label: '快查', color: 'var(--dsw-alias-brand-primary)' },
      verify: { label: '验证', color: 'var(--dsw-alias-state-success-primary)' },
      dialectic: { label: '辩证', color: 'var(--dsw-alias-state-error-primary)' },
    }

    const CSS = `
.sa-root{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.55}
.sa-head{display:flex;align-items:center;gap:10px;padding:14px 18px 11px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.sa-title{font-size:14px;font-weight:600;letter-spacing:.2px}
.sa-sub{color:var(--dsw-alias-label-secondary);font-size:12px}
.sa-grow{flex:1}
.sa-btn{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);border-radius:7px;padding:4px 10px;font-size:12px;cursor:pointer}
.sa-btn:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.sa-gate{display:flex;align-items:center;gap:8px;padding:8px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);overflow:auto;min-height:38px}
.sa-gate-label{font-size:11px;letter-spacing:.5px;text-transform:uppercase;color:var(--dsw-alias-label-secondary);flex:none}
.sa-chip{display:inline-flex;align-items:center;gap:5px;flex:none;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:999px;padding:2px 9px;font-size:11.5px;color:var(--dsw-alias-label-secondary);max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sa-chip b{font-weight:600;color:var(--dsw-alias-label-primary)}
.sa-body{display:flex;flex:1;min-height:0}
.sa-list{width:276px;flex:none;border-right:1px solid var(--dsw-alias-border-l1);overflow:auto;padding:8px}
.sa-item{display:flex;gap:8px;align-items:flex-start;padding:9px 10px;border-radius:8px;cursor:pointer;margin-bottom:2px}
.sa-item:hover{background:var(--dsw-alias-bg-layer-2)}
.sa-item[data-active="true"]{background:var(--dsw-alias-bg-layer-2)}
.sa-item-q{font-size:12.5px;color:var(--dsw-alias-label-primary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sa-item-meta{font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:4px;display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.sa-detail{flex:1;min-width:0;overflow:auto;padding:16px 22px 40px}
.sa-q{font-size:15px;font-weight:600;margin:0 0 6px}
.sa-meta{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-bottom:14px;display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.sa-sec{font-size:11.5px;letter-spacing:.6px;text-transform:uppercase;color:var(--dsw-alias-label-secondary);margin:18px 0 10px}
.sa-step{display:grid;grid-template-columns:24px 1fr;gap:10px;position:relative;padding-bottom:12px}
.sa-step:before{content:"";position:absolute;left:11px;top:16px;bottom:0;width:1px;background:var(--dsw-alias-border-l1)}
.sa-step:last-child:before{display:none}
.sa-dot{width:9px;height:9px;border-radius:50%;margin:5px auto 0;position:relative;z-index:1}
.sa-step-h{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.sa-kind{font-size:10.5px;letter-spacing:.4px;padding:1px 6px;border-radius:5px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}
.sa-step-t{font-size:12.5px}
.sa-step-d{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;margin-top:3px}
.sa-refs{display:flex;flex-direction:column;gap:2px;margin-top:5px}
.sa-ref{font-size:11.5px;color:var(--dsw-alias-brand-primary);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sa-ref:hover{text-decoration:underline}
.sa-unit{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:10px;padding:10px 12px;margin-bottom:10px}
.sa-unit-h{display:flex;align-items:center;gap:8px;margin-bottom:5px;flex-wrap:wrap}
.sa-badge{font-size:10.5px;padding:1px 7px;border-radius:5px;color:var(--dsw-alias-bg-base);font-weight:600;letter-spacing:.2px}
.sa-mode{font-size:10.5px;padding:1px 7px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-weight:600}
.sa-score{font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.sa-bar{height:3px;border-radius:2px;background:var(--dsw-alias-bg-layer-2);margin:7px 0 6px;overflow:hidden}
.sa-bar>i{display:block;height:100%;border-radius:2px}
.sa-stmt{font-size:12.5px}
.sa-side{border-left:2px solid var(--dsw-alias-border-l2);padding-left:9px;margin-top:7px}
.sa-side-l{font-size:11.5px;font-weight:600}
.sa-synth{margin-top:8px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.sa-empty{padding:28px 22px;color:var(--dsw-alias-label-secondary);font-size:12.5px;max-width:680px}
.sa-empty h3{color:var(--dsw-alias-label-primary);font-size:14px;margin:0 0 8px}
.sa-empty code{background:var(--dsw-alias-bg-layer-2);padding:1px 5px;border-radius:4px;font-size:12px}
.sa-ex{margin:8px 0 0;padding-left:18px}
.sa-ex li{margin:2px 0}
.sa-fail{padding:20px 22px;color:var(--dsw-alias-state-error-primary);font-size:12.5px}
`

    function fmt(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return String(iso)
      const pad = (n) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    }

    function statusLabel(topic) {
      const units = Array.isArray(topic.units) ? topic.units : []
      if (topic.status === 'concluded') return '已收敛'
      if (topic.concluded_at && units.length > 0) return '已收敛 · 有新步骤'
      return '求知中'
    }

    function Icon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 20
      const active = !!(props && props.active)
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          'aria-hidden': true,
          style: { display: 'block', opacity: active ? 1 : 0.82 },
        },
        h('path', {
          d: 'M5 18.5c0-4 2.6-5 5.5-5.9 2.9-.9 5.5-1.9 5.5-5.9',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
        }),
        h('circle', { cx: 5, cy: 18.5, r: 2, fill: 'currentColor' }),
        h('circle', { cx: 16, cy: 6.7, r: 2, fill: 'currentColor' }),
        h('circle', { cx: 11, cy: 13.6, r: 1.35, fill: 'currentColor', opacity: 0.75 }),
      )
    }

    function ModeBadge(props) {
      const meta = MODE_META[props.mode] || MODE_META.verify
      return h('span', { className: 'sa-mode', style: { color: meta.color, borderColor: meta.color } }, meta.label)
    }

    function StepRow(props) {
      const step = props.step
      const meta = KIND_META[step.kind] || { label: step.kind, color: 'var(--dsw-alias-label-secondary)' }
      const refs = Array.isArray(step.refs) ? step.refs : []
      const children = [
        h('div', { key: 'dot', className: 'sa-dot', style: { background: meta.color } }),
        h(
          'div',
          { key: 'body' },
          h(
            'div',
            { className: 'sa-step-h' },
            h('span', { className: 'sa-kind', style: { color: meta.color } }, meta.label),
            h('span', { className: 'sa-step-t' }, step.title || ''),
            step.stance ? h('span', { className: 'sa-score' }, `立场：${step.stance}`) : null,
          ),
          step.detail ? h('div', { className: 'sa-step-d' }, step.detail) : null,
          refs.length > 0
            ? h(
                'div',
                { className: 'sa-refs' },
                refs.map((ref, i) =>
                  h(
                    'a',
                    {
                      key: `${ref.url}-${i}`,
                      className: 'sa-ref',
                      href: ref.url,
                      target: '_blank',
                      rel: 'noreferrer',
                    },
                    `${ref.title || ref.url}${ref.publisher ? ` · ${ref.publisher}` : ''}${ref.authority ? ` · ${ref.authority}` : ''}`,
                  ),
                ),
              )
            : null,
        ),
      ]
      return h('div', { className: 'sa-step' }, children)
    }

    function UnitCard(props) {
      const unit = props.unit
      const meta = UNIT_META[unit.type] || { label: unit.type, color: 'var(--dsw-alias-label-secondary)' }
      const score = unit.confidence && typeof unit.confidence.score === 'number' ? unit.confidence.score : 0
      const evidence = Array.isArray(unit.evidence) ? unit.evidence : []
      const sides = Array.isArray(unit.sides) ? unit.sides : []
      const synthesis = unit.synthesis || null

      const head = h(
        'div',
        { className: 'sa-unit-h' },
        h('span', { className: 'sa-badge', style: { background: meta.color } }, meta.label),
        h('span', { className: 'sa-score' }, `置信 ${score.toFixed(2)} · ${unit.status || ''}`),
        unit.as_of ? h('span', { className: 'sa-score' }, `as_of ${unit.as_of}`) : null,
        unit.basis ? h('span', { className: 'sa-score' }, `口径 ${unit.basis}`) : null,
        unit.next_review ? h('span', { className: 'sa-score' }, `复查 ${unit.next_review}`) : null,
      )

      const body = [head, h('div', { className: 'sa-stmt' }, unit.statement || '')]

      body.push(
        h('div', { key: 'bar', className: 'sa-bar' }, h('i', { style: { width: `${Math.round(score * 100)}%`, background: meta.color } })),
      )

      if (sides.length > 0) {
        body.push(
          h(
            'div',
            { key: 'sides' },
            sides.map((side, i) =>
              h(
                'div',
                { key: `side-${i}`, className: 'sa-side' },
                h('div', { className: 'sa-side-l' }, side.label || `一方 ${i + 1}`),
                h('div', { className: 'sa-stmt' }, side.claim || ''),
                side.evidence ? h('div', { className: 'sa-synth' }, `依据：${side.evidence}`) : null,
                side.interests ? h('div', { className: 'sa-synth' }, `利益/叙事：${side.interests}`) : null,
                side.falsifiable ? h('div', { className: 'sa-synth' }, `可证伪条件：${side.falsifiable}`) : null,
              ),
            ),
          ),
        )
      }

      if (synthesis) {
        body.push(
          h(
            'div',
            { key: 'synth', className: 'sa-synth' },
            h('div', null, `事实层共识：${synthesis.common_ground || '—'}`),
            h('div', null, `未决：${synthesis.unresolved || '—'}`),
            h('div', null, `什么会改变结论：${synthesis.what_would_change || '—'}`),
          ),
        )
      }

      if (evidence.length > 0) {
        body.push(
          h(
            'div',
            { key: 'ev', className: 'sa-refs', style: { marginTop: '8px' } },
            evidence.map((ev, i) =>
              h(
                'a',
                { key: `${ev.url}-${i}`, className: 'sa-ref', href: ev.url, target: '_blank', rel: 'noreferrer' },
                `${ev.title || ev.url}${ev.publisher ? ` · ${ev.publisher}` : ''}${ev.authority ? ` · ${ev.authority}` : ''}`,
              ),
            ),
          ),
        )
      }

      if (unit.note) body.push(h('div', { key: 'note', className: 'sa-synth', style: { color: 'var(--dsw-alias-state-warn-primary)' } }, `注意：${unit.note}`))

      return h('div', { className: 'sa-unit' }, body)
    }

    function DecisionChip(props) {
      const decision = props.decision
      const meta = MODE_META[decision.mode] || MODE_META.skip
      return h(
        'span',
        {
          className: 'sa-chip',
          title: `${decision.question || ''}\n${decision.why || ''}${decision.reason ? `\n${decision.reason}` : ''}`,
        },
        h('b', { style: { color: meta.color } }, meta.label),
        h('span', null, decision.question || ''),
      )
    }

    function Detail(props) {
      const topic = props.topic
      const steps = Array.isArray(topic.steps) ? topic.steps : []
      const units = Array.isArray(topic.units) ? topic.units : []
      return h(
        'div',
        { className: 'sa-detail' },
        h('h2', { className: 'sa-q' }, topic.question || '（无问题）'),
        h(
          'div',
          { className: 'sa-meta' },
          h(ModeBadge, { mode: topic.mode }),
          h('span', null, statusLabel(topic)),
          topic.trigger ? h('span', null, `触发：${topic.trigger}`) : null,
          h('span', null, `开始 ${fmt(topic.created_at)}`),
          topic.concluded_at ? h('span', null, `收敛 ${fmt(topic.concluded_at)}`) : null,
          h('span', null, `${steps.length} 步 · ${units.length} 条知识`),
          h('span', null, `id ${topic.id}`),
        ),
        topic.conclusion ? h('div', { className: 'sa-stmt', style: { color: 'var(--dsw-alias-label-secondary)' } }, `结论：${topic.conclusion}`) : null,
        h('div', { className: 'sa-sec' }, '求知轨迹'),
        steps.length === 0
          ? h('div', { className: 'sa-step-d' }, '还没有步骤。agent 调用 springautumn_note 后会实时出现在这里。')
          : steps.map((step) => h(StepRow, { key: step.id, step })),
        h('div', { className: 'sa-sec' }, '沉淀的知识'),
        units.length === 0
          ? h('div', { className: 'sa-step-d' }, '尚未入库。springautumn_commit 之后这里会出现事实/说法/矛盾/综合。')
          : units.map((unit) => h(UnitCard, { key: unit.id, unit })),
      )
    }

    function Empty() {
      return h(
        'div',
        { className: 'sa-empty' },
        h('h3', null, '春秋 SpringAutumn：先判断，再求知'),
        h('p', null, '这里不是聊天记录，而是 agent 的求知轨迹。只有当问题值得查证时，春秋才会被触发：'),
        h(
          'ul',
          { className: 'sa-ex' },
          h('li', null, '不触发：寒暄/身份（“你是谁”）、创作、代码，以及稳定常识（“北京是中国的首都吗”）。'),
          h('li', null, '触发：时效性（“AAPL 当前股息率”）、真实性（“这张网传图片是真的吗”）、矛盾性（“北溪是谁干的，为什么说法不一”）。'),
        ),
        h('p', { style: { marginTop: '14px' } }, '触发后 agent 会走：框定 → 定位一手源 → 取证 → 主动找反证 → 追问分歧 → 分层收敛 → 入库。'),
        h('p', { style: { marginTop: '14px' } }, '想强制触发，可以在问题里说“用春秋查一下/别凭记忆”；想跳过，说“直接回答”。'),
        h('p', { style: { marginTop: '14px' } }, '工具：', h('code', null, 'springautumn_triage'), ' · ', h('code', null, 'springautumn_open'), ' · ', h('code', null, 'springautumn_note'), ' · ', h('code', null, 'springautumn_commit')),
      )
    }

    function Panel() {
      const [state, setState] = useState({ loading: true, error: '', data: null })
      const [activeId, setActiveId] = useState('')
      const timer = useRef(0)

      const load = useCallback(async () => {
        try {
          const data = await fetchState()
          setState({ loading: false, error: '', data })
        } catch (error) {
          setState((prev) => ({ loading: false, error: String(error && error.message ? error.message : error), data: prev.data }))
        }
      }, [])

      useEffect(() => {
        load()
        timer.current = setInterval(load, POLL_MS)
        return () => clearInterval(timer.current)
      }, [load])

      const topics = (state.data && Array.isArray(state.data.topics) ? state.data.topics : []).filter(Boolean)
      const decisions = (state.data && Array.isArray(state.data.decisions) ? state.data.decisions : []).filter(Boolean)
      const active = useMemo(() => topics.find((t) => t.id === activeId) || topics[0] || null, [topics, activeId])
      const stats = (state.data && state.data.stats) || { topics: 0, units: 0, decisions: 0 }

      return h(
        'div',
        { className: 'sa-root' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'sa-head' },
          h('span', { className: 'sa-title' }, '春秋 SpringAutumn · 求知轨迹'),
          h('span', { className: 'sa-sub' }, `${stats.topics} 个问题 · ${stats.units} 条知识 · ${stats.decisions || 0} 次判断`),
          h('span', { className: 'sa-grow' }),
          h('button', { className: 'sa-btn', type: 'button', onClick: load }, state.loading ? '读取中' : '刷新'),
        ),
        h(
          'div',
          { className: 'sa-gate' },
          h('span', { className: 'sa-gate-label' }, '触发判断'),
          decisions.length === 0
            ? h('span', { className: 'sa-sub' }, '暂无。普通问题不会触发；可问“用春秋查一下 …”强制触发。')
            : decisions.slice(0, 5).map((decision) => h(DecisionChip, { key: decision.id, decision })),
        ),
        state.error ? h('div', { className: 'sa-fail' }, `无法读取春秋知识账本：${state.error}`) : null,
        h(
          'div',
          { className: 'sa-body' },
          h(
            'div',
            { className: 'sa-list' },
            topics.length === 0
              ? h('div', { className: 'sa-step-d', style: { padding: '8px 10px' } }, '暂无问题')
              : topics.map((topic) =>
                  h(
                    'div',
                    {
                      key: topic.id,
                      className: 'sa-item',
                      'data-active': active && topic.id === active.id ? 'true' : 'false',
                      role: 'button',
                      tabIndex: 0,
                      onClick: () => setActiveId(topic.id),
                      onKeyDown: (event) => {
                        if (event.key === 'Enter' || event.key === ' ') setActiveId(topic.id)
                      },
                    },
                    h(
                      'div',
                      { style: { minWidth: 0 } },
                      h('div', { className: 'sa-item-q' }, topic.question || '（无问题）'),
                      h(
                        'div',
                        { className: 'sa-item-meta' },
                        h(ModeBadge, { mode: topic.mode }),
                        h('span', null, statusLabel(topic)),
                        h('span', null, `${topic.units.length} 条 · ${fmt(topic.created_at)}`),
                      ),
                    ),
                  ),
                ),
          ),
          active ? h(Detail, { topic: active }) : h(Empty, null),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: '春秋' }, Icon),
        )
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel),
        )
      },
    }
  },
})
