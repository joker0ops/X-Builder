import { createConnection } from 'node:net'
import { readEndpoint } from './endpoint'

// Only the configured local endpoint is accepted. The desktop owns MCP
// framing, identity, pairing, validation, grants and request dispatch.
async function main() {
  const args = process.argv.slice(2)
  if (args.length !== 2 || args[0] !== '--directory') throw Error()
  const socket = createConnection({ path: await readEndpoint(args[1]) })
  const timeout = setTimeout(() => socket.destroy(), 5000)
  let connected = false
  socket.on('error', () => socket.destroy())
  socket.once('connect', () => {
    connected = true
    clearTimeout(timeout)
    process.stdin.pipe(socket).pipe(process.stdout)
    process.stdin.on('error', () => socket.destroy())
    process.stdout.on('error', () => socket.destroy())
  })
  socket.once('close', () => {
    clearTimeout(timeout)
    process.stdin.unpipe(socket)
    process.stdin.pause()
    if (!connected) offline()
  })
}

function offline() {
  process.stderr.write('HOST_OFFLINE\n')
  process.exitCode = 1
}
void main().catch(offline)
