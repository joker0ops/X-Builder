import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, open, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { getContext } from '../../access/src'
import { containsSecret, digest } from '../../access/src/files'
import { validName, type Policy } from '../../access/src/rules'

const exec = promisify(execFile)
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)))
Object.assign(env, {
  LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1',
  GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1',
})

// Only query refs, index entries and committed objects. In particular, status
// and diff against the working directory could invoke a repo's clean filters.
async function query(root: string, args: string[]) {
  try {
    const { stdout } = await exec('git', ['-C', root, '-c', 'core.fsmonitor=false', ...args], {
      windowsHide: true, timeout: 8000, env, maxBuffer: 4 * 1024 * 1024, encoding: 'buffer',
    })
    return new TextDecoder('utf-8', { fatal: true }).decode(stdout)
  } catch {
    throw Error('Git 查询失败。请确认有完整的本机提交、UTF-8 路径，且单次输出不超过 4 MiB。')
  }
}

export function inside(root: string, target: string) {
  const name = relative(root, target)
  return !isAbsolute(name) && name !== '..' && !name.startsWith('..' + sep)
}

async function top(root: string) {
  return realpath((await query(root, ['rev-parse', '--show-toplevel'])).trimEnd())
}

export type Tree = { path: string, worktree: string, ref: string }
export type Base = { head: string, ref: string, worktree: string }
export type Candidate = {
  commit: string, paths: string[], forbidden: string[], patch: string, risks: string[], hash: string,
}

export async function source(root: string): Promise<Base> {
  const { head, ref, worktree, kind } = await getContext(root)
  if (kind !== 'branch' || !head) throw Error('原项目缺少可确认的分支或基础提交。')
  if (await query(await top(root), ['ls-files', '--unmerged', '-z'])) {
    throw Error('原项目存在未解决的合并冲突。')
  }
  return { head, ref, worktree }
}

export async function selectTree(root: string, path: string): Promise<Tree> {
  if (!isAbsolute(path) || !((await lstat(path)).isDirectory()) || await realpath(path) !== path) {
    throw Error('请选择真实工作树根目录，不能使用目录联接。')
  }
  const original = await top(root)
  const ctx = await getContext(path)
  if (inside(original, path) || inside(path, original) || path !== await top(path) ||
      ctx.kind !== 'branch' || !ctx.head || (await getContext(root)).worktree === ctx.worktree) {
    throw Error('请选择原仓库以外、已检出独立分支的 Git 工作树根目录。')
  }
  return { path, ref: ctx.ref, worktree: ctx.worktree }
}

function gitHash(bytes: Buffer, id: string) {
  return createHash(id.length === 40 ? 'sha1' : 'sha256').update('blob ' + bytes.length + '\0').update(bytes).digest('hex')
}

async function clean(root: string, head: string) {
  const [committed, staged, other] = await Promise.all([
    query(root, ['ls-tree', '-rz', head]),
    query(root, ['ls-files', '--stage', '-z']),
    query(root, ['ls-files', '--others', '--exclude-standard', '-z']),
  ])
  if (other || committed.replace(/(?:^|\0)(\d+) blob ([a-f0-9]+)\t/g, (s, mode, id) =>
    (s.startsWith('\0') ? '\0' : '') + mode + ' ' + id + ' 0\t') !== staged) {
    throw Error('独立工作区有暂存、冲突、子模块或未跟踪文件，请选用干净的工作树。')
  }
  let total = 0
  const files = staged.split('\0').filter(Boolean)
  if (files.length > 20000) throw Error('独立工作树超过 20,000 个文件，无法核对。')
  for (const line of files) {
    const match = /^(100644|100755) ([a-f0-9]+) 0\t(.+)$/.exec(line)
    if (!match || !validName(match[3])) throw Error('独立工作树含链接、特殊文件或无效路径。')
    const [, mode, id, name] = match
    const path = join(root, name)
    const stat = await lstat(path)
    if (!stat.isFile() || !stat.ino || stat.nlink !== 1 || await realpath(path) !== path ||
        stat.size > 32 * 1024 * 1024 || (total += stat.size) > 512 * 1024 * 1024) {
      throw Error('无法核对独立工作树。请排除链接、超过 32 MiB 的文件或超过 512 MiB 的目录。')
    }
    const handle = await open(path, 'r')
    try {
      const current = await handle.stat()
      if (current.dev !== stat.dev || current.ino !== stat.ino || current.size !== stat.size) throw Error('工作树文件已更换。')
      const bytes = await handle.readFile()
      const crlf = !bytes.includes(0) && bytes.includes('\r\n')
      if ((process.platform !== 'win32' && !!(current.mode & 0o100) !== (mode === '100755')) ||
          gitHash(bytes, id) !== id && (!crlf || gitHash(Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1'), id) !== id)) {
        throw Error('独立工作区有未提交内容，请在外部核对后重新检查。')
      }
    } finally { await handle.close() }
  }
}

export async function inspectTree(root: string, tree: Tree, base: Base, allow: string[], deny: string[],
                                  permits: Policy, initial = false): Promise<Candidate> {
  const current = await selectTree(root, tree.path)
  if (tree.worktree !== current.worktree || tree.ref !== current.ref) throw Error('独立工作树或分支已更换。')
  const ctx = await getContext(tree.path)
  if (!ctx.head || ctx.ref !== current.ref || ctx.worktree !== current.worktree) throw Error('工作树已更换。')
  if (initial && ctx.head !== base.head) throw Error('独立工作树必须从所选基础提交开始。')
  const git = (args: string[]) => query(tree.path, args)
  await git(['merge-base', '--is-ancestor', base.head, ctx.head]).catch(() => { throw Error('候选提交不基于所选代码基线。') })
  await clean(tree.path, ctx.head)
  const diff = ['diff-tree', '-r', '--no-commit-id', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-color']
  const paths = (await git([...diff, '--name-only', '-z', base.head, ctx.head])).split('\0').filter(Boolean)
  const includes = (name: string, list: string[]) => list.some(p => name === p || name.startsWith(p + '/'))
  const forbidden = paths.filter(p => !validName(p) || !permits(p) || p.startsWith('.xbuilder/') ||
    !includes(p, allow) || includes(p.toLowerCase(), deny.map(d => d.toLowerCase())))
  const risks: string[] = []
  let patch = ''
  if (forbidden.length) risks.push('存在范围外变更，未读取补丁。')
  else if (paths.length) {
    patch = await git([...diff, '-p', base.head, ctx.head])
    if (containsSecret(patch) || /[\0\x1b]/.test(patch) || Buffer.byteLength(patch) > 512 * 1024) {
      risks.push('差异含敏感信息、控制字符或超过 512 KiB，未显示内容。')
      patch = ''
    }
    if (/^Binary files |^.*mode (?:120000|160000)$/m.test(patch)) risks.push('二进制文件、链接或子模块需单独审查。')
    if (/^-(?!-).*\b(?:assert\w*|expect|should|test|it|verify|check|require|fail)\b/im.test(patch) ||
        /^\+(?!\+).*\b(?:skip|todo|xit|xdescribe|disabled|ignore|only)\b/im.test(patch)) {
      risks.push('检测到删除断言、用例或跳过检查的改动，证据不足。')
    }
  }
  if ((await getContext(tree.path)).key !== ctx.key) throw Error('核对期间候选版本已改变。')
  return { commit: ctx.head, paths, forbidden, patch, risks, hash: digest(JSON.stringify([ctx.head, paths, patch, risks])) }
}
