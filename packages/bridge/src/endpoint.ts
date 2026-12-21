import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, rmdirSync, unlinkSync } from 'node:fs'
import { chmod, lstat, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

const windows = process.platform === 'win32'
const unavailable = () => Error('本机连接不可用。')

function local(path: string) {
  if (!isAbsolute(path) || /^[\\/]{2}/.test(path) || (windows && !/^[A-Za-z]:[\\/]/.test(path))) throw unavailable()
}

async function state(directory: string, create = false) {
  local(directory)
  const dir = join(directory, 'xb-bridge')
  if (create) await mkdir(dir, { recursive: true, mode: 0o700 })
  local(await realpath(dir))
  const info = await lstat(dir)
  if (!info.isDirectory() || (!windows && (info.uid !== process.getuid!() || (info.mode & 0o077)))) throw unavailable()
  return join(dir, 'endpoint')
}

function address(key: string) {
  if (!/^[a-f0-9]{32}$/.test(key)) throw unavailable()
  // A short socket path also works for long macOS Application Support paths.
  return windows ? '\\\\.\\pipe\\xb-' + key : '/tmp/xb-' + key + '/socket'
}

export async function readEndpoint(directory: string) {
  const path = await state(directory)
  const info = await lstat(path)
  if (!info.isFile() || info.size !== 32 ||
      (!windows && (info.uid !== process.getuid!() || (info.mode & 0o077)))) throw unavailable()
  const endpoint = address(await readFile(path, 'ascii'))
  if (!windows) {
    const socket = await lstat(endpoint)
    if (!socket.isSocket() || socket.uid !== process.getuid!() || (socket.mode & 0o077)) throw unavailable()
  }
  return endpoint
}

// Node's readableAll/writableAll flags cannot express a deny rule for network
// logons. Before advertising or serving the pipe, replace its DACL and verify it.
// The helper runs a constant script. No client data is interpolated or executed.
const securePipe = String.raw`
$ErrorActionPreference = 'Stop'
$rights = [System.IO.Pipes.PipeAccessRights]::FullControl
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$network = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-2')
$pipe = [System.IO.Pipes.NamedPipeClientStream]::new('.', $env:XB_PIPE, $rights, [System.IO.Pipes.PipeOptions]::None, [System.Security.Principal.TokenImpersonationLevel]::Identification, [System.IO.HandleInheritability]::None)
try {
  $pipe.Connect(1500)
  $acl = [System.IO.Pipes.PipeSecurity]::new()
  $acl.SetAccessRuleProtection($true, $false)
  $acl.AddAccessRule([System.IO.Pipes.PipeAccessRule]::new($network, $rights, 'Deny'))
  $acl.AddAccessRule([System.IO.Pipes.PipeAccessRule]::new($user, $rights, 'Allow'))
  $pipe.SetAccessControl($acl)
  if ($pipe.GetAccessControl().GetSecurityDescriptorSddlForm('Access') -ne $acl.GetSecurityDescriptorSddlForm('Access')) { throw 'ACL' }
  [Console]::Write('OK')
} finally { $pipe.Dispose() }
`

export async function createEndpoint(directory: string) {
  const file = await state(directory, true)
  const key = randomBytes(16).toString('hex')
  const path = address(key)
  const temporary = file + '.' + key
  const folder = '/tmp/xb-' + key
  if (!windows) await mkdir(folder, { mode: 0o700 })
  return {
    path,
    async publish() {
      if (windows) {
        const exe = join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
        const { stdout } = await promisify(execFile)(exe, ['-NoProfile', '-NonInteractive', '-Command', securePipe],
          { windowsHide: true, timeout: 10000, env: { ...process.env, XB_PIPE: 'xb-' + key } })
        if (stdout !== 'OK') throw unavailable()
      } else {
        await chmod(path, 0o600)
      }
      await writeFile(temporary, key, { mode: 0o600, flag: 'wx' })
      await rename(temporary, file)
    },
    dispose() {
      try { if (readFileSync(file, 'ascii') === key) unlinkSync(file) } catch { /* already closed */ }
      try { unlinkSync(temporary) } catch { /* published */ }
      // net.Server.close() unlinks the socket.
      if (!windows) try { rmdirSync(folder) } catch { /* not empty */ }
    },
  }
}
