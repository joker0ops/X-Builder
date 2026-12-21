import { authorizeRead, getContext, previewAccess } from '../../access/src'
import { secureRead } from '../../access/src/files'
import { parseRules } from '../../access/src/rules'
import { locate, projectGraph } from '../../project/src/graph'
import { linksFile, registryFile, rules, type Binding, type ProjectView } from '../../project/src/types'
import { checkDecision, isDecisionTable } from '../../table/src/templates'
import { parseNative } from '../../table/src'
import { hash, labels, type Draft } from './evidence'
import { inspectTree, source, type Base, type Tree } from './worktree'

export type Document = {
  id: string, anchor: string, path: string, diskHash: string, excerpt: string, start: number, end: number,
}
type Link = { from: string, to: string, source: string, target: string, relation: string }
export type Plan = {
  previewId: string, specHash: string, draft: Draft, documents: Document[], links: Link[], missing: string[],
  blockers: string[], policy: string, base?: Base, tree?: Tree,
}

export async function scope(project: ProjectView, draft: Draft) {
  const { root } = project
  if (project.frozen || project.pending || project.readOnly) throw Error('请先处理项目切换或恢复，再核对交接。')
  const [ctx, info, reg, manual, rule] = await Promise.all([
    getContext(root), secureRead(root, '.xbuilder/project.json'), secureRead(root, registryFile),
    secureRead(root, linksFile), secureRead(root, rules),
  ])
  if (JSON.parse(info.content).projectId !== project.projectId) throw Error('项目已更换。')
  const registry = JSON.parse(reg.content)
  const bindings = JSON.parse(manual.content)
  if (registry.version !== 1 || bindings.version !== 1 || !Array.isArray(bindings.links)) throw Error('项目登记版本无效。')
  const docs = project.docs.filter(doc => !doc.deleted)
  const paths = new Map(docs.map(doc => [doc.id, doc.path]))
  const selected = draft.docs.map(({ id }) => {
    const doc = docs.find(d => d.id === id)
    if (!doc || !registry.docs.some((d: { id: string, path: string, deleted?: string }) =>
      d.id === doc.id && !d.deleted && doc.path === d.path)) throw Error('已选规格登记已变化，请刷新项目。')
    return doc
  })
  const access = await previewAccess(root, selected)
  if (access.error || access.permitted.length !== selected.length) throw Error('规格不在当前可读范围，请检查文件与读取规则。')
  const session = await authorizeRead(root, selected, access.digest, ctx.key)
  const files = new Map<string, string>()
  const documents: Document[] = []
  const blockers: string[] = []
  let size = 0
  try {
    const all = await session.export(selected.map(s => s.id))
    for (const { id, path, diskHash, content } of all) {
      if ((size += Buffer.byteLength(content)) > 16 * 1024 * 1024) throw Error('已选规格超过 16 MiB，请拆分任务。')
      files.set(path, content)
      const anchor = draft.docs.find(d => d.id === id)!.anchor
      const pos = locate(path, content, anchor)
      if (!pos) blockers.push(path + ' 的锚点不存在或不唯一。')
      if (!content.trim()) blockers.push(path + ' 没有可用的已保存内容。')
      const start = Math.max(0, (pos?.start ?? 0) - 32)
      documents.push({ id, path, anchor, diskHash, excerpt: content.slice(start, start + 180),
        start: pos?.start ?? 0, end: pos?.end ?? 0 })
      if (path.toLowerCase().endsWith('.xtable')) {
        try {
          const table = parseNative(content)
          if (isDecisionTable(table)) {
            for (const finding of checkDecision(table).slice(0, 10)) {
              blockers.push(path + ' · ' + finding.detail + (finding.witness ? '，反例 ' + finding.witness : '') +
                (finding.rows.length ? '，第 ' + finding.rows.join('、') + ' 行' : ''))
            }
          }
        } catch { blockers.push(path + ' 不是有效的原生表格。') }
      }
    }
  } finally { session.revoke() }
  // Rebuild from current authorized bytes instead of trusting an old graph
  // projection. Show unselected targets by registry ID, never dereference them.
  const edges = projectGraph(docs, files, bindings.links as Binding[])
  const missing = new Set<string>()
  const links: Link[] = []
  for (const edge of edges) {
    if (!files.has(paths.get(edge.from) ?? '')) continue
    const { from, to, source, target, relation } = edge
    links.push({ from, to, source, target, relation })
    if (paths.has(to) && !files.has(paths.get(to)!)) missing.add(to)
    else if (edge.status !== 'ok') blockers.push('引用已失效，请复核 ' + paths.get(from) + ' ' + source)
  }
  if (missing.size) blockers.push('还有 ' + missing.size + ' 份引用需要单独选择并重新预览。')
  if ((await secureRead(root, rules)).stamp !== rule.stamp || (await getContext(root)).key !== ctx.key) {
    throw Error('读取策略或工作树已变化，请重新预览。')
  }
  const specHash = hash({ draft, documents, links })
  return { specHash, documents, links, missing: [...missing], blockers, policy: access.digest, permits: parseRules(rule.content) }
}

export async function plan(project: ProjectView, draft: Draft, tree?: Tree): Promise<Plan> {
  const { permits, ...selection } = await scope(project, draft)
  const { blockers } = selection
  if (!draft.decisions.trim() || !draft.coverage.trim()) blockers.push('请说明关键决定、适用边界与不适用原因。')
  if (!draft.config.trim()) blockers.push('请固定测试配置。')
  if (!draft.allow.length || draft.allow.every(p => draft.deny.some(d => p === d || p.startsWith(d + '/')))) {
    blockers.push('请指定至少一条可修改路径。')
  }
  if (draft.allow.some(p => !permits(p))) blockers.push('允许路径与读取规则冲突。')
  for (const issue of draft.pending) blockers.push('待决定 · ' + issue)
  if (draft.checks.every(c => c.exempt)) blockers.push('必检项为空。')
  for (const c of draft.checks) {
    if (!c.exempt && (!c.cases.length || !c.assertions.length)) {
      blockers.push(labels[c.id as keyof typeof labels] + ' 缺少用例或观察点，请补充或写明不适用原因。')
    }
  }
  let base: Base | undefined
  try {
    base = await source(project.root)
    if (!tree) blockers.push('未选择独立工作树。')
    else await inspectTree(project.root, tree, base, draft.allow, draft.deny, permits, true)
  } catch (e) { blockers.push((e as Error).message) }
  const snapshot = { draft, ...selection, base, tree }
  return { ...snapshot, previewId: hash(snapshot) }
}
