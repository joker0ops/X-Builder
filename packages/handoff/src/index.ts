import { randomUUID } from 'node:crypto'
import { mkdir, realpath } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { exists, writeExact } from '../../project/src/paths'
import type { ProjectView } from '../../project/src/types'
import { getContext } from '../../access/src'
import { secureRead } from '../../access/src/files'
import { assess, hash, parseDraft, parseReport, readReport, text, verify,
  type Receipt, type Report, type ReportView } from './evidence'
import { plan, scope, type Plan } from './plan'
import { inside, inspectTree, selectTree, source, type Candidate, type Tree } from './worktree'

export type { Draft, Check, Report, ReportView } from './evidence'
export type { Plan } from './plan'
type Finding = '符合' | '实现偏差' | '规格缺口' | '证据不足'
type Review = {
  id: string, at: string, commit: string, path: string, finding: Finding, note: string,
  reportId: string, candidateHash: string, manual: boolean,
}
type Task = Plan & { handoffId: string, createdAt: string, reports: Receipt[], reviews: Review[], replacedBy?: string }
type TaskView = Omit<Task, 'reports'> & {
  reports: ReportView[], candidate?: Candidate, stale: string[], accepted: boolean,
  checks: { id: string, state: string, review?: Review }[],
}
export type HandoffView = {
  workspace: string, preview?: Plan, current?: TaskView,
  history: { handoffId: string, title: string, createdAt: string, blocked: boolean }[],
}

const now = () => new Date().toISOString()
const denied = () => Object.assign(Error('交接无效、已失效或授权范围不足。'), { code: 'DENIED' })
const changed = () => Object.assign(Error('交接前提已变化，请重新预览并确认。'), { code: 'BASE_CHANGED' })

export class Handoffs {
  private project: ProjectView
  private storage?: string
  private loaded = false
  private storeStamp = ''
  private tasks: Task[] = []
  private tree?: Tree
  private preview?: Plan
  private current?: TaskView
  private lock = Promise.resolve()

  constructor(project: ProjectView, private readonly stateDir?: string) {
    this.project = project
  }

  private serial<T>(action: () => Promise<T>) {
    const operation = this.lock.then(async () => { await this.load(); return action() })
    this.lock = operation.then(() => {}, () => {})
    return operation
  }

  private async load() {
    if (this.loaded) return
    if (this.stateDir) {
      const { root, projectId } = this.project
      const { branchKey } = await getContext(root)
      const folder = resolve(this.stateDir, 'handoffs')
      if (inside(root, folder)) throw Error('交接历史须存放在原项目以外。')
      this.storage = join(folder, hash([root, projectId, branchKey]) + '.json')
      if (await exists(this.storage)) {
        const saved = await secureRead(folder, basename(this.storage))
        const data = JSON.parse(saved.content)
        if (data.version !== 1 || !Array.isArray(data.tasks) || hash(data.tasks) !== data.hash) throw Error('交接历史损坏，已停止写入。')
        this.tasks = data.tasks
        this.storeStamp = saved.stamp
      }
    }
    this.loaded = true
  }

  private async commit(task: Task, create = false) {
    const tasks = create ? [task, ...this.tasks.map(previous => {
      const sameScope = previous.draft.title === task.draft.title &&
        previous.draft.docs.some(d => task.draft.docs.some(v => d.id === v.id))
      return !task.blockers.length && sameScope && !previous.replacedBy ? { ...previous, replacedBy: task.handoffId } : previous
    })] : this.tasks.map(item => item.handoffId === task.handoffId ? task : item)
    if (this.storage && this.stateDir) {
      const path = this.storage
      const folder = resolve(this.stateDir, 'handoffs')
      const json = JSON.stringify({ version: 1, hash: hash(tasks), tasks })
      if (Buffer.byteLength(json) > 8 * 1024 * 1024) throw Error('本机交接历史超过 8 MiB，未写入。请备份后归档。')
      await mkdir(folder, { recursive: true, mode: 0o700 })
      if (await realpath(folder) !== folder || task.tree && inside(task.tree.path, folder)) throw Error('交接历史目录不可用。')
      await writeExact(path, json, !!this.storeStamp, async () => {
        if (this.storeStamp && (await secureRead(folder, basename(path))).stamp !== this.storeStamp) {
          throw Error('交接记录已被其他窗口修改，请重新打开。')
        }
      })
      this.storeStamp = (await secureRead(folder, basename(path))).stamp
    }
    this.tasks = tasks
  }

  async update(project: ProjectView) {
    if (project.projectId !== this.project.projectId || project.root !== this.project.root) throw denied()
    this.project = project
    if (project.frozen || project.pending || project.readOnly) { this.current = undefined; this.preview = undefined }
  }

  view(): HandoffView {
    return structuredClone({
      workspace: this.tree?.path ?? '', preview: this.preview, current: this.current,
      history: this.tasks.map(({ handoffId, draft, createdAt, blockers }) =>
        ({ handoffId, title: draft.title, createdAt, blocked: !!blockers.length })),
    })
  }

  private task(id?: string) {
    const task = this.tasks.find(t => t.handoffId === id)
    if (!task) throw denied()
    return task
  }

  private async evaluate(task: Task): Promise<TaskView> {
    const stale: string[] = []
    const { draft, tree, base } = task
    let candidate: Candidate | undefined
    if (task.replacedBy) stale.push('已重新交接，请查看新规格及测试配置。')
    if (!task.blockers.length && base && tree && !task.replacedBy) {
      try {
        const actual = await scope(this.project, draft)
        if (actual.specHash !== task.specHash) stale.push('规格、锚点或关联文件已变化。')
        if (actual.policy !== task.policy) stale.push('读取规则已变化。')
        if (hash(await source(this.project.root)) !== hash(base)) stale.push('基础提交或工作树已变化。')
        if (!stale.length) candidate = await inspectTree(this.project.root, tree, base, draft.allow, draft.deny, actual.permits)
      } catch (e) { stale.push((e as Error).message) }
    }
    return this.summarize(task, stale, candidate)
  }

  private async summarize(task: Task, stale: string[], candidate?: Candidate): Promise<TaskView> {
    const { draft } = task
    const reports: ReportView[] = []
    for (const receipt of task.reports) {
      const reasons = [...stale]
      if (receipt.candidateCommit !== candidate?.commit) reasons.push('候选提交已变化或不可用。')
      if (receipt.config !== draft.config || receipt.specHash !== task.specHash) reasons.push('测试配置或规格摘要已变化。')
      reports.push(await verify(receipt, reasons))
    }
    const report = reports.find(r => !r.stale.length)
    const checks = draft.checks.map(check => {
      const { id, exempt } = check
      const manual = id === 'manual'
      const review = task.reviews.find(v => v.id === id && v.candidateHash === candidate?.hash &&
        (manual || v.reportId === (report?.reportId ?? '')))
      const state = manual && !exempt ? (review?.finding === '符合' ? '人工确认' : review?.finding ?? '待人工观察') : assess(check, report)
      return { id, state, review }
    })
    const required = checks.filter((_, i) => !draft.checks[i].exempt)
    const accepted = !!candidate?.paths.length && !candidate.risks.length && required.length > 0 &&
      required.some(c => c.id !== 'manual') && required.every(c => c.review?.finding === '符合' &&
        (c.state === '人工确认' || c.state === '独立复验通过'))
    return { ...task, stale, candidate, reports, checks, accepted }
  }

  private async show(id?: string) {
    const selected = id ?? this.current?.handoffId ?? this.tasks[0]?.handoffId
    if (selected) this.current = await this.evaluate(this.task(selected))
  }

  async refresh() {
    return this.serial(async () => { await this.show(); return this.view() })
  }

  private async granted(id: string, allowedIds: readonly string[]) {
    const task = this.task(id)
    if (task.blockers.length || task.documents.some(d => !allowedIds.includes(d.id))) throw denied()
    const view = await this.evaluate(task)
    if (this.current?.handoffId === id) this.current = view
    if (view.stale.length || !view.candidate) throw denied()
    return task
  }

  async read(handoffId: string, allowedIds: readonly string[]) {
    return this.serial(async () => {
      const task = await this.granted(handoffId, allowedIds)
      const { unrelated, pending, docs, ...work } = task.draft
      return structuredClone({
        ...work, handoffId, specHash: task.specHash, baseCommit: task.base!.head, baseRef: task.base!.ref,
        workspaceId: task.tree!.worktree, ref: task.tree!.ref, links: task.links,
        documents: task.documents.map(({ id, anchor, path, diskHash }) => ({ id, anchor, path, diskHash })),
      })
    })
  }

  private async record(task: Task, report: Report, origin: Receipt['origin'], reportHash: string) {
    if (report.handoffId !== task.handoffId || report.specHash !== task.specHash || report.config !== task.draft.config ||
        report.results.some(r => !task.draft.checks.some(c => c.id === r.id && !c.exempt))) throw changed()
    const view = await this.evaluate(task)
    if (view.stale.length || !view.candidate || report.candidateCommit !== view.candidate.commit || task.blockers.length) throw changed()
    const entry: Receipt = { ...report, origin, reportId: randomUUID(), reportHash, receivedAt: now(), paths: [] }
    const next = { ...task, reports: [entry, ...task.reports] }
    await this.commit(next)
    if (this.current?.handoffId === task.handoffId) this.current = await this.summarize(next, [], view.candidate)
    return { reportId: entry.reportId, status: origin === 'self' ? 'self_reported' : 'unverified' }
  }

  async report(data: unknown, allowedIds: readonly string[]) {
    return this.serial(async () => {
      const report = parseReport(data)
      const task = this.task(report.handoffId)
      if (task.blockers.length || task.documents.some(d => !allowedIds.includes(d.id))) throw denied()
      return this.record(task, report, 'self', hash(data))
    })
  }

  async run(action: string, data: Record<string, unknown> = {}, paths: string[] = []) {
    return this.serial(async () => {
      if (action === 'handoff.refresh') await this.show()
      else if (action === 'handoff.select') await this.show(text(data.handoffId))
      else if (action === 'handoff.workspace') {
        if (paths.length !== 1) throw denied()
        this.tree = await selectTree(this.project.root, paths[0])
        this.preview = undefined
      } else if (action === 'handoff.preview') {
        this.preview = undefined
        this.preview = await plan(this.project, parseDraft(data.draft), this.tree)
      } else if (action === 'handoff.create') {
        if (!this.preview || data.previewId !== this.preview.previewId) throw changed()
        const verified = await plan(this.project, this.preview.draft, this.tree)
        if (verified.previewId !== data.previewId) { this.preview = undefined; throw changed() }
        const task: Task = { ...verified, handoffId: randomUUID(), createdAt: now(), reviews: [], reports: [] }
        await this.commit(task, true)
        this.preview = undefined
        await this.show(task.handoffId)
      } else {
        const task = this.task(text(data.handoffId))
        if (task.handoffId !== this.current?.handoffId || task.blockers.length) throw denied()
        const view = await this.evaluate(task)
        this.current = view
        const candidate = view.candidate
        if (!candidate || view.stale.length || candidate.hash !== data.candidateHash) throw changed()
        if (action === 'handoff.import') {
          if (paths.length !== 1) throw denied()
          const { report, diskHash } = await readReport(paths[0])
          await this.record(task, report, data.independent === true ? 'independent' : 'file', diskHash)
        } else if (action === 'handoff.evidence') {
          const entry = task.reports.find(r => r.reportId === data.reportId && r.candidateCommit === candidate.commit)
          if (!entry || !paths.length || paths.length > 32) throw denied()
          const next = { ...entry, paths }
          const { verified } = await verify(next, [])
          if (verified.length !== entry.evidence.length || paths.length !== verified.length) {
            throw Error('请选择全部证据原件，核对文件名、内容和 SHA-256。仅支持非空 UTF-8 文本。')
          }
          const updated = { ...task, reports: task.reports.map(r => r === entry ? next : r) }
          await this.commit(updated)
          this.current = await this.summarize(updated, [], candidate)
        } else if (action === 'handoff.review') {
          const id = text(data.id)
          const manual = id === 'manual'
          const finding = text(data.finding) as Finding
          const path = text(data.path, true)
          const note = text(data.note)
          const state = view.checks.find(c => c.id === id)?.state
          const reportId = view.reports.find(r => !r.stale.length)?.reportId ?? ''
          if (!task.draft.checks.some(c => c.id === id && !c.exempt) || !['符合', '实现偏差', '规格缺口', '证据不足'].includes(finding) ||
              path && !candidate.paths.includes(path) || !manual && reportId !== data.reportId) throw changed()
          if (finding === '符合' && (!path || candidate.risks.length ||
              !manual && state !== '独立复验通过' && state !== '报告及证据已核对')) throw Error('缺少可核对的完整证据或仍有差异风险。')
          const review: Review = { id, at: now(), commit: candidate.commit, path, finding, note, reportId, candidateHash: candidate.hash, manual }
          const updated = { ...task, reviews: [review, ...task.reviews] }
          await this.commit(updated)
          this.current = await this.summarize(updated, [], candidate)
        } else throw denied()
      }
      return this.view()
    })
  }
}
