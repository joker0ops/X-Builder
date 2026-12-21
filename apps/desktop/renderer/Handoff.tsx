import { useEffect, useState } from 'react'
import type { Draft, HandoffView, Plan } from '../../../packages/handoff/src'
import './handoff.css'

type Props = {
  view: HandoffView, docs: { id: string, path: string }[],
  run: (action: string, data?: Record<string, unknown>) => Promise<any>,
}
type Task = NonNullable<HandoffView['current']>
const labels: Record<string, string> = {
  build: '构建', unit: '单元', integration: '集成', static: '静态分析', security: '安全', manual: '人工观察',
}
const statuses = { passed: '声明通过', failed: '失败', timeout: '超时', skipped: '跳过', cancelled: '已取消', not_run: '未执行' }
const origins = { self: '外部自报', file: '可读取的报告', independent: '独立复验报告（用户指定）' }
const lines = (s: string) => s.split(/\r?\n/).map(x => x.trim()).filter(Boolean)
const date = (s: string) => new Date(s).toLocaleString()
function empty(): Draft {
  return {
    title: '', docs: [], decisions: '', coverage: '', pending: [], unrelated: [], allow: [], deny: [], config: '',
    checks: Object.keys(labels).map(id => ({ id, exempt: '', cases: [], assertions: [] })),
  }
}

function ListField({ value, placeholder, label, set }: {
  value: string[], placeholder: string, label: string, set: (v: string[]) => void,
}) {
  // Keep the trailing line while typing. Normalize only the submitted list.
  const [input, edit] = useState(value.join('\n'))
  return <textarea aria-label={label} rows={2} value={input} placeholder={placeholder}
    onChange={e => { edit(e.target.value); set(lines(e.target.value)) }} />
}

function Summary({ plan, run }: { plan: Plan, run: Props['run'] }) {
  return <section className="ho-section">
    <h3>{plan.draft.title} · {plan.blockers.length ? '仅计划' : '已选规格与代码基线'}</h3>
    {plan.blockers.map((reason, i) => <p key={i} className="ho-warning">{reason}</p>)}
    <dl>
      <dt>规格摘要</dt><dd>{plan.specHash}</dd>
      <dt>基础提交</dt><dd>{plan.base ? plan.base.ref + ' · ' + plan.base.head : '未确认'}</dd>
      <dt>独立工作树</dt><dd>{plan.tree ? plan.tree.path + ' · ' + plan.tree.ref : '未选择'}</dd>
      <dt>允许路径</dt><dd>{plan.draft.allow.join('、') || '无'}</dd>
      <dt>禁止路径</dt><dd>范围外及受保护路径 {plan.draft.deny.join('、')}</dd>
      <dt>测试配置</dt><dd>{plan.draft.config || '未指定'}</dd>
    </dl>
    {plan.documents.map(d => <details key={d.id}><summary>{d.path} · {d.anchor || '整份文档'}</summary>
      <p>{d.id} · {d.diskHash}</p><pre>{d.excerpt}</pre>
      <button onClick={() => run('handoff.locate', { id: d.id, start: d.start, end: d.end, anchor: d.anchor })}>定位原文件</button>
      {plan.links.filter(l => l.from === d.id).map((l, i) => <p key={i}>
        {l.source} · {l.relation} → {plan.documents.find(t => t.id === l.to)?.path || '未选择或已失效'} {l.target}
      </p>)}
    </details>)}
    <details><summary>决定、适用边界与验收场景</summary>
      <pre>{[plan.draft.decisions, plan.draft.coverage].join('\n')}</pre>
      {plan.draft.unrelated.map(s => <p key={s}>与本次无关 · {s}</p>)}
      {plan.draft.checks.map(c => <p key={c.id}>{labels[c.id]} · {c.exempt ? '不适用，' + c.exempt :
        c.cases.join('、') + ' → ' + c.assertions.join('、')}</p>)}
    </details>
  </section>
}

function Create({ docs, view, run, initial }: Props & { initial: Draft }) {
  const [draft, edit] = useState(initial)
  const update = (fields: Partial<Draft>) => edit({ ...draft, ...fields })
  const selection = view.preview && JSON.stringify(view.preview.draft) === JSON.stringify(draft) ? view.preview : undefined
  return <>
    <section className="ho-section">
      <h3>选择已保存的规格</h3>
      <p>仅使用磁盘版本。每份引用都要单独选择，修改规格后需重新交接。</p>
      <label>开发任务<input value={draft.title} onChange={e => update({ title: e.target.value })} placeholder="例　限制相同请求键重复下单" /></label>
      <div className="ho-docs">
        {!docs.length && <p>项目暂无已登记、可读的文档。</p>}
        {docs.map(d => {
          const item = draft.docs.find(i => i.id === d.id)
          return <div key={d.id} className="ho-grid">
            <label className="ho-inline"><input type="checkbox" checked={!!item} onChange={() =>
              update({ docs: item ? draft.docs.filter(x => x.id !== d.id) : [...draft.docs, { id: d.id, anchor: '' }] })} />
              {d.path}{view.preview?.missing.includes(d.id) ? ' · 引用待选' : ''}</label>
            {item && <input aria-label={d.path + ' 锚点'} placeholder="唯一原句、@偏移、对象 ID 或 JSON Pointer" value={item.anchor}
              onChange={e => update({ docs: draft.docs.map(x => x === item ? { ...x, anchor: e.target.value } : x) })} />}
          </div>
        })}
      </div>
      <label>已确认的决定<textarea value={draft.decisions} rows={2} onChange={e => update({ decisions: e.target.value })}
        placeholder="谁在什么条件下做什么？成功观察什么？失败后恢复什么状态？" /></label>
      <label>适用边界与不适用原因<textarea value={draft.coverage} rows={3} onChange={e => update({ coverage: e.target.value })}
        placeholder="边界、空值、重复、并发、超时、部分失败、补偿、隐私、权限、性能与迁移。状态型任务说明初态、合法与非法动作及退出条件。" /></label>
      <div className="ho-grid">
        <label>阻断本次开发的未决项<ListField label="阻断本次开发的未决项" value={draft.pending} set={pending => update({ pending })} placeholder="每行一项，未决定时仅保存计划" /></label>
        <label>与本次无关的未决项<ListField label="与本次无关的未决项" value={draft.unrelated} set={unrelated => update({ unrelated })} placeholder="保留在本机，不发给执行者" /></label>
      </div>
    </section>
    <section className="ho-section">
      <h3>限定改动范围</h3>
      <p>请选择原项目之外、从相同提交检出的干净 Git 工作树。隔离改动不能限制外部进程权限，不可信代码需另配受控环境。</p>
      <div className="ho-row"><button onClick={() => run('handoff.workspace')}>选择独立工作树</button><span>{view.workspace || '未选择 · 仅计划'}</span></div>
      <div className="ho-grid">
        <label>允许路径<ListField label="允许路径" value={draft.allow} set={allow => update({ allow })} placeholder="每行一条相对路径，如 src/order" /></label>
        <label>禁止路径<ListField label="禁止路径" value={draft.deny} set={deny => update({ deny })} placeholder="例　src/order/billing" /></label>
      </div>
    </section>
    <section className="ho-section">
      <h3>固定验收场景</h3>
      <label>测试配置<input value={draft.config} onChange={e => update({ config: e.target.value })} placeholder="输入可复现的配置版本或摘要" /></label>
      <p>每行填写一个用例 ID 或断言。不适用时仅填写原因，空白检查无法派发。</p>
      {draft.checks.map((c, i) => {
        const set = (fields: Partial<typeof c>) => update({ checks: draft.checks.map((item, k) => k === i ? { ...c, ...fields } : item) })
        return <div key={c.id} className="ho-check">
          <strong>{labels[c.id]}</strong>
          <ListField label={labels[c.id] + '用例'} placeholder="用例 ID" value={c.cases} set={cases => set({ cases })} />
          <ListField label={labels[c.id] + '断言'} placeholder="预期值或观察点" value={c.assertions} set={assertions => set({ assertions })} />
          <input aria-label={labels[c.id] + '不适用原因'} placeholder="不适用原因" value={c.exempt} onChange={e => set({ exempt: e.target.value })} />
        </div>
      })}
      <div className="ho-row"><button className="ho-primary" disabled={!draft.docs.length || !draft.title.trim()}
        onClick={() => run('handoff.preview', { draft })}>预览交接</button></div>
    </section>
    {selection && <><Summary plan={selection} run={run} />
      <button className="ho-primary" onClick={() => run('handoff.create', { previewId: selection.previewId })}>
        {selection.blockers.length ? '仅保存计划' : '确认以上版本与决定，创建交接'}</button></>}
  </>
}

function Review({ task, run }: { task: Task, run: Props['run'] }) {
  const [independent, setIndependent] = useState(false)
  const [id, setId] = useState(task.draft.checks.find(c => !c.exempt)?.id ?? '')
  const [path, setPath] = useState('')
  const [finding, setFinding] = useState('证据不足')
  const [note, setNote] = useState('')
  const candidate = task.candidate
  const args = { handoffId: task.handoffId, candidateHash: candidate?.hash }
  const latest = task.reports.find(r => !r.stale.length)
  return <>
    <section className="ho-section">
      <h3>{task.accepted ? '独立复验及逐项审查完成' : '尚未通过整体验收'}</h3>
      <p>交接 ID　{task.handoffId}</p>
      <p>将 ID 提供给已获报告权限的客户端。交接和接收报告均不会运行代码或部署。</p>
      {task.stale.map(s => <p className="ho-warning" key={s}>{s}</p>)}
      {candidate && <><p>候选提交　{candidate.commit}</p>
        {!candidate.paths.length && <p>尚无已提交的代码差异。</p>}
        {candidate.risks.map(r => <p key={r} className="ho-warning">{r}</p>)}
        {candidate.paths.length > 0 && <details open><summary>对比基础提交 · {candidate.paths.length} 个文件</summary>
          {candidate.paths.map(p => <p className={candidate.forbidden.includes(p) ? 'ho-warning' : ''} key={p}>{p}</p>)}
          {candidate.patch && <pre className="ho-patch">{candidate.patch}</pre>}
        </details>}
      </>}
    </section>
    <Summary plan={task} run={run} />
    <section className="ho-section">
      <h3>逐项核验</h3>
      <p>使用当前提交的最新报告。完整证据、独立复验与人工审查均满足时才汇总通过。</p>
      {task.checks.map(c => <p key={c.id}><strong>{labels[c.id]}</strong>　{c.state}
        {c.review && <span>　{c.review.finding} · {c.review.note}</span>}</p>)}
      {candidate && <>
        <label className="ho-inline"><input type="checkbox" checked={independent} onChange={e => setIndependent(e.target.checked)} />
          我已核实这是独立于开发者的复验报告</label>
        <button onClick={() => { run('handoff.import', { ...args, independent }); setIndependent(false) }}>选择 JSON 报告</button>
      </>}
      {task.reports.map(r => <details key={r.reportId} open={r === latest}>
        <summary>{origins[r.origin]} · {date(r.receivedAt)}{r.stale.length ? ' · 仅历史' : ''}</summary>
        {r.stale.map(s => <p key={s} className="ho-warning">{s}</p>)}
        <p>{r.environment} · {r.config} · {r.candidateCommit}</p>
        <p>报告摘要　{r.reportHash}</p>
        {r.results.map(item => <div key={item.id} className="ho-result">
          <p>{labels[item.id]} · {statuses[item.status]} · 退出码 {item.exitCode ?? '无'} · {item.failure || '无失败摘要'}</p>
          <p>{item.startedAt} → {item.finishedAt}</p>
          <p>命令　{item.command || '未提供'}</p>
          <p>用例　{item.cases.join('、') || '无'}　断言　{item.assertions.join('、') || '无'}</p>
        </div>)}
        {r.evidence.map(e => <p key={e.name}>{r.verified.includes(e.name) ? '已核对' : '待核对'}　{e.name} · {e.sha256}</p>)}
        {!r.stale.length && r.evidence.length > 0 && <button onClick={() => run('handoff.evidence', { ...args, reportId: r.reportId })}>选择全部证据原件</button>}
      </details>)}
    </section>
    {candidate && <section className="ho-section">
      <h3>记录差异与人工观察</h3>
      <div className="ho-grid">
        <label>检查项<select value={id} onChange={e => setId(e.target.value)}>
          {task.draft.checks.filter(c => !c.exempt).map(c => <option key={c.id} value={c.id}>{labels[c.id]}</option>)}
        </select></label>
        <label>关联变更<select value={path} onChange={e => setPath(e.target.value)}><option value="">未定位</option>
          {candidate.paths.map(p => <option key={p}>{p}</option>)}</select></label>
      </div>
      <label>审查结论<select value={finding} onChange={e => setFinding(e.target.value)}>
        {['证据不足', '实现偏差', '规格缺口', '符合'].map(s => <option key={s}>{s}</option>)}</select></label>
      <label>所见事实与后续处理<textarea rows={3} value={note} onChange={e => setNote(e.target.value)}
        placeholder={finding === '实现偏差' ? '记录实际行为和实现修复建议，保留原规格' : finding === '规格缺口' ? '记录需要业务方决定的事项，另提需求修改' : '写明复核位置、实际观察和缺少的证据'} /></label>
      <button disabled={!note.trim()} onClick={() => run('handoff.review', {
        ...args, id, path, finding, note, reportId: latest?.reportId ?? '',
      }).then(result => { if (result) setNote('') })}>保存审查记录</button>
    </section>}
    {!!task.reviews.length && <details><summary>历次审查（含旧版本）</summary>
      {task.reviews.map(v => <p key={v.at}>{date(v.at)} · {v.commit} · {labels[v.id]} · {v.path} · {v.finding} · {v.note}</p>)}
    </details>}
  </>
}

export default function Handoff(props: Props) {
  const { view, run } = props
  const [initial, setInitial] = useState<Draft | null>(() => view.current ? null : view.preview?.draft ?? empty())
  const [generation, reset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (view.current) setInitial(null) }, [view.current?.handoffId])
  const invoke: Props['run'] = async (action, data) => {
    setBusy(true)
    setError('')
    try {
      const result = await run(action, data)
      if (action === 'handoff.create' || action === 'handoff.select') setInitial(null)
      return result
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  const task = view.current
  return <fieldset className="handoff" disabled={busy}>
    <div className="ho-row">
      <button onClick={() => { reset(n => n + 1); setInitial(empty()) }}>新建交接</button>
      {task && <button onClick={() => { reset(n => n + 1); setInitial(task.draft) }}>按此记录重新交接</button>}
      {view.history.length > 0 && <select aria-label="交接历史" value={initial ? '' : task?.handoffId ?? ''} onChange={e => invoke('handoff.select', { handoffId: e.target.value })}>
        <option disabled value="">查看历史记录</option>
        {view.history.map(h => <option key={h.handoffId} value={h.handoffId}>{date(h.createdAt)} · {h.title}{h.blocked ? ' · 计划' : ''}</option>)}
      </select>}
      <button onClick={() => invoke('handoff.refresh')}>{busy ? '核对中…' : '刷新版本与证据'}</button>
    </div>
    {error && <p role="alert" className="ho-warning">{error}</p>}
    {initial ? <Create key={generation} {...props} initial={initial} run={invoke} /> :
      task && (task.blockers.length ? <Summary plan={task} run={invoke} /> : <Review task={task} run={invoke} key={task.handoffId + task.candidate?.hash} />)}
  </fieldset>
}
