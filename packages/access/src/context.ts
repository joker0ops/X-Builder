import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, realpath } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execute = promisify(execFile)
const digest = (...fields: string[]) => createHash('sha256').update(JSON.stringify(fields)).digest('hex')

export type GitContext = {
  kind: 'branch' | 'detached' | 'none' | 'unknown'
  worktree: string
  ref: string
  head: string
  branchKey: string
  key: string
  label: string
}

// Fixed, local, read-only plumbing commands. Do not let a parent shell select a
// different worktree, enable lazy object fetching or start a file monitor.
async function git(root: string, args: string[], optional = false) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)))
  Object.assign(env, {
    LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: '',
    GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_LITERAL_PATHSPECS: '1',
  })
  try {
    const { stdout } = await execute('git', ['-C', root, '-c', 'core.fsmonitor=false', ...args], {
      windowsHide: true, timeout: 4000, maxBuffer: 1024 * 1024, env,
    })
    return stdout.replace(/\r?\n$/, '')
  } catch (e) {
    if (optional && (e as {code?: number}).code === 1) return ''
    throw e
  }
}

function context(kind: GitContext['kind'], worktree: string, ref = '', head = '', stamp = ''): GitContext {
  const branchKey = digest(worktree, kind, ref)
  const key = digest(branchKey, head, stamp)
  const suffix = head ? ' · ' + head.slice(0, 10) : ''
  const label = kind === 'branch' ? ref.slice('refs/heads/'.length) + (suffix || ' · 尚无提交')
    : kind === 'detached' ? '分离头' + suffix : kind === 'none' ? '无 Git' : 'Git 状态未知'
  return { kind, worktree, ref, head, key, branchKey, label }
}

async function identity(path: string, file = false) {
  const s = await lstat(path, { bigint: true })
  if (!s.ino || (file ? !s.isFile() : !s.isDirectory())) throw Error('无法确认工作树身份。')
  return [s.dev, s.ino, s.birthtimeNs, ...(file ? [s.ctimeNs, s.mtimeNs] : [])].join('/')
}

export async function getContext(root: string): Promise<GitContext> {
  let worktree = ''
  try {
    const project = await realpath(root)
    worktree = digest(project, await identity(project))
    let location: string
    try {
      location = await git(project, ['rev-parse', '--show-toplevel', '--absolute-git-dir'])
    } catch (e) {
      const { stderr, code } = e as {stderr?: string, code?: string}
      if (code === 'ENOENT' || stderr?.startsWith('fatal: not a git repository (or any of the parent directories)')) {
        return context('none', worktree)
      }
      throw e
    }
    const [top, dir, extra] = location.split(/\r?\n/)
    if (extra !== undefined || !top || !dir || !isAbsolute(top) || !isAbsolute(dir)) throw Error()
    const gitDir = resolve(dir)
    worktree = digest(worktree, resolve(top), gitDir, await identity(gitDir))
    // Git replaces the per-worktree HEAD even on a checkout back to the same
    // branch/commit. Distinguish that visit from the previous one.
    const path = join(gitDir, 'HEAD')
    const stamp = await identity(path, true)
    const [ref, head] = await Promise.all([
      git(project, ['symbolic-ref', '--quiet', 'HEAD'], true),
      git(project, ['rev-parse', '--verify', '--quiet', 'HEAD'], true),
    ])
    if (stamp !== await identity(path, true) ||
        (ref && !/^refs\/heads\/[^\x00-\x20]+$/.test(ref)) ||
        (head && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head)) || (!ref && !head)) throw Error()
    return context(ref ? 'branch' : 'detached', worktree, ref || head, head, stamp)
  } catch {
    return context('unknown', worktree)
  }
}

export async function assertContext(root: string, key: string) {
  const current = await getContext(root)
  if (current.kind === 'unknown' || current.key !== key) {
    throw Object.assign(Error('工作树或分支状态已变化，请重新比较。'), { code: 'CONTEXT_CHANGED' })
  }
}

export async function trackedPaths(root: string, paths: readonly string[]): Promise<string[]> {
  const tracked = new Set<string>()
  let batch: string[] = []
  let size = 0
  async function flush() {
    if (!batch.length) return
    const names = await git(root, ['ls-files', '--cached', '-z', '--', ...batch])
    for (const name of names.split('\0')) if (name) tracked.add(name)
    batch = []
    size = 0
  }
  try {
    for (const path of paths) {
      if (!path || path.length > 4096 || /[\0:\\]/.test(path) || path.startsWith('/') ||
          path.split('/').some(part => !part || part === '.' || part === '..')) continue
      if (size + path.length > 12000) await flush()
      batch.push(path)
      size += path.length + 3
    }
    await flush()
    return paths.filter(path => tracked.has(path))
  } catch {
    return []
  }
}
