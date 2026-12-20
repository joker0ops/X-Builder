import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { link, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { promisify } from 'node:util'
import { assertContext, authorizeRead, getContext, previewAccess, trackedPaths } from '../../packages/access/src/index'
import { parseRules } from '../../packages/access/src/rules'

const rules = '# 限制\n/private/\n*.log\n!docs/demo.log\n**/node_modules/\n**/dist/\n.xbuilder/docs/内部草稿/\n'
const publicDocs = [
  { id: 'one', path: 'src/private/readme.md' },
  { id: 'two', path: 'docs/demo.log' },
  { id: 'three', path: '.xbuilder/docs/规格 A🎨.md' },
]

async function fixture(t: TestContext) {
  const parent = await realpath(tmpdir())
  const dir = await mkdtemp(join(parent, 'xb-access-'))
  t.after(async () => {
    assert.equal(dirname(dir), parent)
    assert.match(basename(dir), /^xb-access-\w+$/)
    await rm(dir, { recursive: true, force: true, maxRetries: 4 })
  })
  const root = join(dir, '项目 A🎨')
  async function put(path: string, data: string | Buffer) {
    const absolute = join(root, path)
    await mkdir(dirname(absolute), { recursive: true })
    await writeFile(absolute, data)
    return absolute
  }
  await put('.xbuilder/project.json', JSON.stringify({ projectId: 'project-id', name: '项目', version: 1 }))
  const policy = await put('.xbuilder/.readignore', rules)
  for (const { id, path } of publicDocs) await put(path, '订单' + id)
  async function client() {
    const preview = await previewAccess(root, publicDocs)
    assert.equal(preview.error, undefined)
    assert.deepEqual(preview.permitted, ['one', 'two', 'three'])
    return authorizeRead(root, publicDocs, preview.digest, (await getContext(root)).key)
  }
  return { dir, root, put, policy, client }
}

test('TC-S04 rules match complete Unicode path components and preserve excluded parents', () => {
  const allowed = parseRules(rules + '!/private/file.md\ncache/\ndocs/**\n!docs/demo.log\n**/稿?.md\n!**/node_modules/ok.md\n')
  const hidden = ['private/file.md', 'private/readme.md', 'notes.log', 'other/demo.log', 'cache/x',
    'a/cache/x', 'docs/a', 'src/dist/demo.md', 'a/node_modules/ok.md', '稿🎨.md', 'x/稿甲.md',
    '.xbuilder/docs/内部草稿/x.md', '.xbuilder/graph.json', '.git/config', '.env', '.env.test', 'id_rsa',
    'users/credentials.json', 'token.txt', 'api-key.txt', 'private.key', 'binary.zip', '../x', 'a/../b',
    'c:/x', 'README.md:stream', '/outside', '\\\\server\\x', 'con.txt', 'local/A.']
  for (const name of hidden) assert.equal(allowed(name), false, name)
  for (const name of ['src/private/readme.md', 'docs/demo.log', 'cache', 'a/稿甲乙.md', '.xbuilder/docs/示例.md']) {
    assert.equal(allowed(name), true, name)
  }
  for (const pattern of ['a/../x', '[A-Z]*', 'a\\b', '//dir', 'C:/dir', '!']) {
    assert.throws(() => parseRules('# A\r\n\r\n' + pattern), /第 3 行/)
  }
})

test('TC-S04 only the selected registry IDs are available to a local client', async t => {
  const { dir, root, put, policy } = await fixture(t)
  const paths = ['private/readme.md', 'docs/other.log', '.xbuilder/docs/内部草稿/说明.md',
    '.git/config.example', 'credentials.json', '.env.production', 'token.txt', 'id_rsa', 'dist/index.js', 'archive.zip']
  // Keep the fixture outside of any real Git repository.
  for (const name of paths) await put(name, '合成凭据')
  await writeFile(policy, rules + '!.env.production\n!private/readme.md\n!id_rsa\n')
  const outside = join(dir, 'outside')
  await mkdir(outside)
  await writeFile(join(outside, '外部.md'), '合成凭据')
  await symlink(outside, join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  await link(join(outside, '外部.md'), join(root, 'alias.md'))
  paths.push('linked/外部.md', 'alias.md', '../outside/外部.md', join(outside, '外部.md'), 'docs/demo.log:stream')
  const hidden = paths.map((path, index) => ({ id: 'hidden-' + index, path }))
  const preview = await previewAccess(root, [...publicDocs, ...hidden])
  assert.deepEqual(preview.permitted, ['one', 'two', 'three'])
  const context = await getContext(root)
  await assert.rejects(authorizeRead(root, [hidden[0]], preview.digest, context.key), { code: 'DENIED' })
  const client = await authorizeRead(root, publicDocs.slice(0, 2), preview.digest, context.key)
  assert.equal(await readFile(join(root, paths[0]), 'utf8'), '合成凭据')
  await assert.rejects(client.read(hidden[0].id), { code: 'DENIED' })
  await assert.rejects(client.read('three'), { code: 'DENIED' })
  assert.equal((await client.read('one')).content, '订单one')
  assert.deepEqual((await client.inventory()).items.map(x => x.id), ['one', 'two'])
  assert.deepEqual((await client.find('订单')).map(x => x.id), ['one', 'two'])
  assert.equal((await client.summary('two')).excerpt, '订单two')
  assert.equal((await client.export(['one']))[0].diskHash, createHash('sha256').update('订单one').digest('hex'))
  await assert.rejects(client.export(['one', 'three']), { code: 'DENIED' })
  assert.deepEqual(await client.links([{ from: 'one', to: 'two' }, { from: 'two', to: 'three' }]),
    [{ from: 'one', to: 'two' }])
})

test('TC-S04 rejects binary content, private key material and replacement by a directory junction', async t => {
  const { dir, root, put, client } = await fixture(t)
  await put(publicDocs[0].path, '-----BEGIN OPENSSH PRIVATE KEY-----\n合成内容')
  await put(publicDocs[1].path, Buffer.from([0x60, 0xff]))
  const session = await client()
  await assert.rejects(session.read('one'), { code: 'DENIED' })
  await assert.rejects(session.read('two'), { code: 'DENIED' })
  const folder = join(root, '.xbuilder/docs')
  const external = join(dir, 'moved')
  await rename(folder, external)
  await symlink(external, folder, process.platform === 'win32' ? 'junction' : 'dir')
  await assert.rejects(session.read('three'), { code: 'DENIED' })
})

test('TC-S05 changed policy cancels in-flight reads, old inventory cursors and every projection', async t => {
  const { root, client, policy } = await fixture(t)
  const session = await client()
  const other = await client()
  const { next } = await session.inventory(undefined, 1)
  assert(next)
  await assert.rejects(other.inventory(next), { code: 'DENIED' })
  const pending = assert.rejects(session.read('one'), { code: 'POLICY_CHANGED' })
  await writeFile(policy, rules + 'src/\n')
  await pending
  assert.deepEqual((await previewAccess(root, publicDocs)).permitted, ['two', 'three'])
  for (const projection of [
    session.inventory(next), session.read('one'), session.summary('one'), session.find('订单'),
    session.export(['one']), session.links([{ from: 'one', to: 'two' }]), other.inventory(),
  ]) await assert.rejects(projection, { code: 'POLICY_CHANGED' })
  await writeFile(policy, rules)
  await assert.rejects(session.read('one'), { code: 'POLICY_CHANGED' })
  const authorized = await client()
  const pendingAfterRevoke = authorized.read('one')
  authorized.revoke()
  await assert.rejects(pendingAfterRevoke, { code: 'DENIED' })
})

test('TC-S05 malformed, missing, unreadable or linked rules pause only controlled reads', async t => {
  const { root, client, policy, dir } = await fixture(t)
  const session = await client()
  await writeFile(policy, '# example\nx\n!docs/[0].md')
  assert.match((await previewAccess(root, publicDocs)).error!, /第 3 行/)
  await assert.rejects(session.find('订单'), { code: 'POLICY_CHANGED' })
  await writeFile(policy, Buffer.from([0xff, 0x09]))
  assert.match((await previewAccess(root, publicDocs)).error!, /UTF-8/)
  await rename(policy, join(dir, 'moved'))
  assert.deepEqual((await previewAccess(root, publicDocs)).permitted, [])
  await link(join(dir, 'moved'), policy)
  assert((await previewAccess(root, publicDocs)).error)
  assert.equal(await readFile(join(root, publicDocs[0].path), 'utf8'), '订单one')
})

test('TC-A08 disposable local Git worktrees isolate visits, refs, HEAD and stale requests', async t => {
  const { dir, root, client } = await fixture(t)
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(dir, 'absent'), GIT_ALLOW_PROTOCOL: '',
    GIT_TERMINAL_PROMPT: '0', GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid' })
  const git = async (...args: string[]) => {
    await promisify(execFile)('git', ['-C', root, ...args], { env, windowsHide: true })
  }
  const local = await getContext(root)
  assert.equal(local.kind, 'none')
  await git('init', '-b', 'DEV')
  assert.equal((await getContext(root)).head, '')
  await git('add', '.xbuilder', 'docs/demo.log')
  await git('commit', '-m', 'initial')
  const dev = await getContext(root)
  assert.equal(dev.ref, 'refs/heads/DEV')
  assert.match(dev.head, /^[0-9a-f]{40,64}$/)
  assert.deepEqual(await trackedPaths(root, publicDocs.map(x => x.path)), publicDocs.slice(1).map(x => x.path))
  const session = await client()
  const draft = new Map([[dev.branchKey, 'DEV 未保存草稿']])
  await git('checkout', '-b', 'UAT')
  const uat = await getContext(root)
  assert.equal(uat.ref, 'refs/heads/UAT')
  assert.equal(draft.get(uat.branchKey), undefined)
  await assert.rejects(session.read('one'), { code: 'CONTEXT_CHANGED' })
  await assert.rejects(assertContext(root, dev.key), { code: 'CONTEXT_CHANGED' })
  await git('checkout', 'DEV')
  const returned = await getContext(root)
  assert.equal(draft.get(returned.branchKey), 'DEV 未保存草稿')
  assert.notEqual(returned.key, dev.key)
  await assert.rejects(assertContext(root, dev.key), { code: 'CONTEXT_CHANGED' })
  await assertContext(root, returned.key)
  await git('commit', '--allow-empty', '-m', 'new head')
  await assert.rejects(assertContext(root, returned.key), { code: 'CONTEXT_CHANGED' })
  await git('checkout', '-b', 'feature/a')
  const a = await getContext(root)
  await git('checkout', '-b', 'feature-a')
  const b = await getContext(root)
  assert.notEqual(a.branchKey, b.branchKey)
  assert.equal(a.worktree, b.worktree)
  await git('checkout', '--detach')
  const detached = await getContext(root)
  assert.equal(detached.kind, 'detached')
  await git('worktree', 'add', '--detach', join(dir, 'second'), 'HEAD')
  const second = await getContext(join(dir, 'second'))
  assert.equal(second.head, detached.head)
  assert.notEqual(second.worktree, detached.worktree)
  assert.notEqual(second.branchKey, detached.branchKey)
  assert.equal(await readFile(join(root, publicDocs[0].path), 'utf8'), '订单one')
})
