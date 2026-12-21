import { randomUUID } from 'node:crypto'
import { assertContext } from './context'
import { digest, containsSecret, inspect, secureRead } from './files'
import { parseRules } from './rules'

export { getContext, assertContext, trackedPaths, type GitContext } from './context'

export type RegisteredDoc = { id: string, path: string, deleted?: string }
export type AccessPreview = { permitted: string[], digest: string, error?: string }
type Entry = { id: string, path: string, stamp: string }
type Saved = { id: string, path: string, diskHash: string, content: string }
type Summary = Omit<Saved, 'content'> & { excerpt: string }
type Link = { from: string, to: string }
type Failure = 'DENIED' | 'POLICY_CHANGED' | 'CONTEXT_CHANGED'

function failure(code: Failure = 'DENIED') {
  const message = code === 'POLICY_CHANGED' ? '读取规则已变化，请重新预览并授权。'
    : code === 'CONTEXT_CHANGED' ? '项目上下文已变化，请重新授权。' : '无权读取或无法确认文件身份。'
  return Object.assign(Error(message), { code })
}

async function policy(root: string) {
  let manifest, rules
  try {
    manifest = await secureRead(root, '.xbuilder/project.json', undefined, 256 * 1024)
    const info = JSON.parse(manifest.content)
    if (info.version !== 1 || typeof info.projectId !== 'string' || !info.projectId) throw Error()
  } catch {
    throw Error('项目尚未初始化或无法确认项目身份，已暂停工具读取。')
  }
  try {
    rules = await secureRead(root, '.xbuilder/.readignore', undefined, 256 * 1024)
  } catch {
    throw Error('无法读取 .xbuilder/.readignore，请检查文件、UTF-8 编码及 256 KiB 上限。')
  }
  return {
    allows: parseRules(rules.content),
    digest: digest(manifest.stamp + manifest.diskHash + rules.stamp + rules.diskHash),
  }
}

// Evaluate an as-yet nonexistent document without granting a directory listing.
export async function checkNewSpec(root:string,path:string,expectedDigest:string) {
  const current=await policy(root).catch(()=>{ throw failure('POLICY_CHANGED') })
  if(current.digest!==expectedDigest)throw failure('POLICY_CHANGED')
  if(!path.startsWith('.xbuilder/docs/')||!current.allows(path))throw failure()
}

async function eligible(root: string, docs: readonly RegisteredDoc[], allows: (path: string) => boolean) {
  const selected = new Map<string, Entry>()
  const ids = new Set<string>()
  for (const { id, path, deleted } of docs) {
    if (!id || ids.has(id)) throw failure()
    ids.add(id)
    if (deleted || !allows(path)) continue
    try {
      const { stamp } = await inspect(root, path)
      selected.set(id, { id, path, stamp })
    } catch {
      // A missing, linked or unreadable candidate must not enlarge the scope.
    }
  }
  return selected
}

// Desktop only. No recursion, document contents or authority for a later read.
export async function previewAccess(root: string, docs: readonly RegisteredDoc[]): Promise<AccessPreview> {
  try {
    const rules = await policy(root)
    const entries = await eligible(root, docs, rules.allows)
    if ((await policy(root)).digest !== rules.digest) throw failure('POLICY_CHANGED')
    return { permitted: [...entries.keys()], digest: rules.digest }
  } catch (error) {
    return { permitted: [], digest: '', error: (error as Error).message }
  }
}

export type ReadSession = {
  revoke(): void
  read(id: string): Promise<Saved>
  inventory(cursor?: string, limit?: number): Promise<{ items: Summary[], next?: string }>
  find(term: string): Promise<{ id: string, diskHash: string, offset: number }[]>
  summary(id: string): Promise<Summary>
  export(ids: readonly string[]): Promise<Saved[]>
  links(edges: readonly Link[]): Promise<Link[]>
}

function summarize({ id, path, diskHash, content }: Saved): Summary {
  return { id, path, diskHash, excerpt: content.slice(0, 160).replace(/[\ud800-\udbff]$/, '') }
}

// Host-only constructor. The desktop supplies the explicitly selected registry
// entries and preview state. The local client only receives this scoped object.
export async function authorizeRead(root: string, docs: readonly RegisteredDoc[], expectedDigest: string,
                                    contextKey: string): Promise<ReadSession> {
  const requested = docs.map(({ id, path, deleted }) => ({ id, path, deleted }))
  const rules = await policy(root).catch(() => { throw failure('POLICY_CHANGED') })
  if (rules.digest !== expectedDigest) throw failure('POLICY_CHANGED')
  await assertContext(root, contextKey)
  const entries = await eligible(root, requested, rules.allows)
  if (entries.size !== requested.length) throw failure()
  const cursors = new Map<string, number>()
  let revoked: Failure | undefined
  const idleMs = 30 * 60 * 1000
  let expires = Date.now() + idleMs

  function revoke(code: Failure) {
    revoked ??= code
    entries.clear()
    cursors.clear()
  }
  function active() {
    if (Date.now() >= expires) revoke('DENIED')
    if (revoked) throw failure(revoked)
  }
  async function validate() {
    active()
    await assertContext(root, contextKey).catch(() => revoke('CONTEXT_CHANGED'))
    const current = await policy(root).catch(() => undefined)
    if (current?.digest !== expectedDigest) revoke('POLICY_CHANGED')
    active()
  }
  async function guarded<T>(task: () => Promise<T>) {
    await validate()
    const result = await task()
    await validate()
    expires = Date.now() + idleMs
    return result
  }
  async function load(id: string): Promise<Saved> {
    active()
    const entry = entries.get(id)
    if (!entry) throw failure()
    const { content, diskHash } = await secureRead(root, entry.path, entry.stamp).catch(() => { throw failure() })
    if (containsSecret(content)) throw failure()
    return { id, path: entry.path, content, diskHash }
  }
  await validate()
  // No cached document, index excerpt, or caller-provided edge metadata is
  // ever returned. Each projection reads only its authorized, saved sources.
  return Object.freeze<ReadSession>({
    revoke: () => revoke('DENIED'),
    read: id => guarded(() => load(id)),
    summary: id => guarded(async () => summarize(await load(id))),
    inventory: (cursor, limit = 50) => guarded(async () => {
      const start = cursor === undefined ? 0 : cursors.get(cursor)
      if (start === undefined || !Number.isInteger(limit) || limit < 1 || limit > 200) throw failure()
      const items = []
      for (const id of [...entries.keys()].slice(start, start + limit)) items.push(summarize(await load(id)))
      if (cursor) cursors.delete(cursor)
      if (start + limit >= entries.size) return { items }
      const next = randomUUID()
      cursors.set(next, start + limit)
      return { items, next }
    }),
    find: term => guarded(async () => {
      if (!term || typeof term !== 'string') throw failure()
      const hits = []
      for (const id of entries.keys()) {
        const { diskHash, content } = await load(id)
        const offset = content.indexOf(term)
        if (offset >= 0) hits.push({ id, diskHash, offset })
      }
      return hits
    }),
    export: ids => guarded(async () => {
      const result = []
      for (const id of new Set(ids)) result.push(await load(id))
      return result
    }),
    links: edges => guarded(async () => {
      const result = []
      const checked = new Set<string>()
      for (const { from, to } of edges) {
        if (!entries.has(from) || !entries.has(to)) continue
        for (const id of [from, to]) {
          if (!checked.has(id)) await load(id)
          checked.add(id)
        }
        result.push({ from, to })
      }
      return result
    }),
  })
}
