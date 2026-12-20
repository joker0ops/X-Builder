import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { validName } from './rules'

const maxBytes = 8 * 1024 * 1024
export const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const denied = () => Error('无法安全读取文件。')

function version(stat: BigIntStats) {
  if (!stat.isFile() || !stat.ino || stat.nlink !== 1n || stat.size > maxBytes) throw denied()
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs, stat.birthtimeNs].join('/')
}

// The root is a canonical path supplied by the desktop. Refuse case aliases,
// links (including Windows junctions), hard links, devices and unknown identity.
export async function inspect(root: string, name: string) {
  if (!isAbsolute(root) || !validName(name)) throw denied()
  let path = root
  const parents = []
  for (const part of name.split('/')) {
    const parent = await lstat(path, { bigint: true })
    if (!parent.isDirectory() || !parent.ino || await realpath(path) !== path) throw denied()
    parents.push(parent.dev, parent.ino, parent.birthtimeNs)
    path = join(path, part)
  }
  const stat = await lstat(path, { bigint: true })
  const file = version(stat)
  if (await realpath(path) !== path) throw denied()
  return { path, size: Number(stat.size), file, stamp: digest(parents.join('/') + ':' + file) }
}

export async function secureRead(root: string, name: string, stamp?: string, limit = maxBytes) {
  const state = await inspect(root, name)
  if (state.size > limit || (stamp && stamp !== state.stamp)) throw denied()
  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK)
  const handle = await open(state.path, flags)
  try {
    async function verify() {
      if (version(await handle.stat({ bigint: true })) !== state.file ||
          (await inspect(root, name)).stamp !== state.stamp) throw denied()
    }
    await verify()
    const bytes = Buffer.alloc(state.size)
    let position = 0
    while (position < bytes.length) {
      const { bytesRead } = await handle.read(bytes, position, bytes.length - position, position)
      if (!bytesRead) throw denied()
      position += bytesRead
    }
    await verify()
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(content)) throw denied()
    return { content, diskHash: digest(bytes), stamp: state.stamp }
  } finally {
    await handle.close()
  }
}

export function containsSecret(content: string) {
  return /-----BEGIN [A-Z\d ]*PRIVATE KEY-----|-----BEGIN PGP PRIVATE KEY BLOCK-----/i.test(content) ||
    /(?:^|[\s"'`{,])(?:access[_-]?token|auth[_-]?token|token|api[_-]?key|client[_-]?secret|private[_-]?key|password|authorization)["']?\s*[:=]\s*\S/i.test(content) ||
    /\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_\w{20,}|sk-[a-zA-Z0-9_-]{20,}|AKIA[A-Z0-9]{16})\b/.test(content)
}
