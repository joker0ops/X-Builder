import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { basename, posix, resolve, win32 } from 'node:path'
import { TextDecoder } from 'node:util'

export type SourceFile = {
  key: string
  path: string
  name: string
  text: string
  bom: boolean
  eol: 'LF' | 'CRLF' | 'CR' | 'mixed' | 'none'
  size: number
  hash: string
}

const MAX_BYTES = 8 * 1024 * 1024
const switchesWithValue = new Set([
  '--user-data-dir', '--disk-cache-dir', '--lang', '--log-file',
  '--remote-debugging-port', '--remote-debugging-address', '--proxy-server',
])

// argv belongs to the launching process, including its own cwd. Never search
// for files in that directory or mistake an Electron option for a document.
export function launchPaths(args: string[], cwd: string, packaged: boolean): string[] {
  const path = /^(?:[a-z]:[\\/]|\\\\)/i.test(cwd) ? win32 : posix
  const targets: string[] = []
  let literal = false
  for (let i = packaged ? 1 : 2; i < args.length; i++) {
    const arg = args[i]
    if (!arg || arg.includes('\0')) continue
    if (!literal && arg === '--') {
      literal = true
      continue
    }
    if (!literal && arg.startsWith('-')) {
      if (switchesWithValue.has(arg) && args[i + 1] !== '--') i++
      continue
    }
    if (/^[a-z][a-z\d+.-]*:/i.test(arg) && !(path === win32 && /^[a-z]:[\\/]/i.test(arg))) continue
    targets.push(path.resolve(cwd, arg))
  }
  return targets
}

function lineEnding(text: string): SourceFile['eol'] {
  let first: SourceFile['eol'] = 'none'
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c !== '\n' && c !== '\r') continue
    const type = c === '\n' ? 'LF' : text[i + 1] === '\n' ? 'CRLF' : 'CR'
    if (first !== 'none' && first !== type) return 'mixed'
    first = type
    if (type === 'CRLF') i++
  }
  return first
}

function ensureReadable(info: BigIntStats) {
  if (!info.isFile()) throw new Error('请选择普通文件，无法打开目录或设备。')
  if (info.size > MAX_BYTES) throw new Error('文件超过当前 8 MiB 的打开上限。')
}

function ensureSame(before: BigIntStats, after: BigIntStats) {
  if (before.dev !== after.dev || before.ino !== after.ino ||
      before.size !== after.size || before.mtimeNs !== after.mtimeNs) {
    throw new Error('读取时文件发生变化，请重新打开。')
  }
}

function preview(bytes:Buffer) {
  const marker=bytes.subarray(0,2).toString('hex')
  if(marker==='fffe'||marker==='feff'){
    const encoding=marker==='fffe'?'utf-16le':'utf-16be'
    try{
      const text=new TextDecoder(encoding,{fatal:true}).decode(bytes.subarray(0,256),{stream:bytes.length>256})
      return '只读预览（'+encoding.toUpperCase()+'） '+text.replace(/[\x00-\x1f\x7f]/g,' ')+(bytes.length>256?'…':'')
    }catch{/* Show bytes when a text encoding cannot be proven. */}
  }
  return '只读字节预览 '+bytes.subarray(0,32).toString('hex').match(/../g)?.join(' ')+(bytes.length>32?' …':'')
}

// Keep the selected path for display and
// compare identity using the open handle rather than spelling or file content.
async function snapshot(path: string): Promise<SourceFile> {
  const initial = await stat(path, { bigint: true })
  ensureReadable(initial)
  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NONBLOCK)
  const file = await open(path, flags)
  try {
    const info = await file.stat({ bigint: true })
    ensureReadable(info)
    ensureSame(initial, info)
    const size = Number(info.size)
    // Bound allocation even if an external writer appends to the file.
    const bytes = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      const { bytesRead } = await file.read(bytes, offset, size - offset, offset)
      if (!bytesRead) throw new Error('文件读取不完整，请重新打开。')
      offset += bytesRead
    }
    const key = info.ino ? 'file:' + info.dev + ':' + info.ino : 'path:' + await realpath(path)
    ensureSame(info, await stat(path, { bigint: true }))

    const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      throw new Error('无法按 UTF-8 解码，请确认文件编码。'+preview(bytes))
    }
    if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text)) {
      throw new Error('当前仅支持 UTF-8 文本，无法打开二进制文件。'+preview(bytes))
    }
    return {
      key, path, name: basename(path), text, bom, eol: lineEnding(text),
      size, hash: createHash('sha256').update(bytes).digest('hex'),
    }
  } finally {
    await file.close()
  }
}

export async function readSource(filePath: string): Promise<SourceFile> {
  if (!filePath || filePath.includes('\0')) throw new Error('文件路径无效。')
  try {
    return await snapshot(resolve(filePath))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (!code) throw error
    switch (code) {
      case 'ENOENT':
      case 'ENOTDIR': throw new Error('文件不存在或已移动，请重新选择。')
      case 'EPERM':
      case 'EACCES': throw new Error('没有权限读取此文件。')
      case 'EBUSY': throw new Error('文件正在被其他程序占用，请稍后重试。')
      case 'ELOOP': throw new Error('文件链接存在循环，无法打开。')
      case 'ENAMETOOLONG': throw new Error('文件路径过长。')
      default: throw new Error('无法读取文件，请确认路径和存储设备。')
    }
  }
}
