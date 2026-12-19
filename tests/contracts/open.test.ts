import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { link, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { launchPaths, readSource } from '../../packages/documents/src/open.ts'

async function sandbox(t: TestContext) {
  const parent = resolve(tmpdir())
  const dir = await mkdtemp(join(parent, 'xb-open-'))
  t.after(async () => {
    assert.equal(dirname(dir), parent)
    assert.match(basename(dir), /^xb-open-[a-zA-Z0-9]+$/)
    await rm(dir, { recursive: true, force: true })
  })
  return dir
}

test('TC-C02 / missing, unreadable format, directory and oversize fail without writes', async t => {
  const dir = await sandbox(t)
  await assert.rejects(readSource(join(dir, '不存在.md')), /不存在|未找到/)
  await assert.rejects(readSource(dir), /普通文件/)
  const name = join(dir, '异常输入.txt')
  await writeFile(name, Buffer.from([0xc3, 0x28]))
  await assert.rejects(readSource(name), /UTF-8/)
  await writeFile(name, Buffer.from('\ufeff测试预览','utf16le'))
  await assert.rejects(readSource(name), /只读预览.*测试预览/)
  await writeFile(name, 'a\0b')
  await assert.rejects(readSource(name), /二进制/)
  await writeFile(name, Buffer.alloc(8 * 1024 * 1024 + 1, 0x20))
  await assert.rejects(readSource(name), /8 MiB/)
  assert.deepEqual(await readdir(dir), [basename(name)])
})

test('TC-C02 / development, packaged and second-instance paths use the sender cwd', () => {
  const win = 'D:/个人资料/订单'
  const expected = ['D:\\个人资料\\订单\\子 目录\\草案 📄.md', 'E:\\Other Folder\\Fields.json']
  const args = ['--original-process-start-time=123', '--no-sandbox', '子 目录/草案 📄.md', 'E:\\Other Folder\\Fields.json']
  assert.deepEqual(launchPaths(['electron', '.', ...args], win, false), expected)
  assert.deepEqual(launchPaths(['X-Builder.exe', ...args], win, true), expected)
  assert.deepEqual(launchPaths(['electron', '.'], win, false), [])
  assert.deepEqual(launchPaths(['X-Builder'], '/tmp', true), [])
  assert.deepEqual(launchPaths(['x-builder', '--', '-draft.md', '../字段表.csv'], '/tmp/sample', true),
    ['/tmp/sample/-draft.md', '/tmp/字段表.csv'])
})

test('TC-C02 / switches, switch parameters and URLs never become launch targets', () => {
  const args = [
    'x-builder', '--user-data-dir', '/tmp/profile', '--inspect=0', '-psn_0_1234',
    'https://example.org/a.md', 'file:///tmp/example.json', 'data:text/plain,abc',
    'xbuilder:command', '', 'a\0b', '--', 'mailto:me@example.org', './report.md',
  ]
  assert.deepEqual(launchPaths(args, '/tmp', true), ['/tmp/report.md'])
})

test('TC-C02 / same names differ, hard links and directory aliases share identity', async t => {
  const dir = await sandbox(t)
  const folder = join(dir, '文件夹')
  await mkdir(folder)
  const file = join(folder, '规格 甲.MD')
  const other = join(dir, basename(file))
  await writeFile(file, '相同内容')
  await writeFile(other, '相同内容')
  const hardLink = join(dir, '别名.md')
  const shortcut = join(dir, '目录别名')
  await link(file, hardLink)
  await symlink(folder, shortcut, process.platform === 'win32' ? 'junction' : 'dir')
  const opened = await readSource(file)
  assert.equal(opened.key, (await readSource(file)).key)
  assert.equal(opened.key, (await readSource(hardLink)).key)
  assert.equal(opened.key, (await readSource(join(shortcut, basename(file)))).key)
  assert.notEqual(opened.key, (await readSource(other)).key)
  assert.equal(opened.path, file)
  assert.equal(opened.name, basename(file))
  assert.deepEqual(await readdir(folder), [basename(file)])
})

test('TC-C02 / BOM, byte count, SHA-256, whitespace and line endings stay intact', async t => {
  const file = join(await sandbox(t), '示例 📄.md')
  const samples = [
    ['', 'none'], ['a\n', 'LF'], ['a\rb', 'CR'], ['a\r\nb\r\n', 'CRLF'],
    ['a\r\n\nb', 'mixed'], ['a\n\rb', 'mixed'], ['\r\r\n', 'mixed'], ['空 格   ', 'none'],
  ]
  for (const [text, eol] of samples) {
    for (const bom of [true, false]) {
      const bytes = Buffer.from((bom ? '\ufeff' : '') + text)
      await writeFile(file, bytes)
      const source = await readSource(file)
      assert.equal(source.text, text)
      assert.equal(source.eol, eol)
      assert.equal(source.bom, bom)
      assert.equal(source.size, bytes.length)
      assert.equal(source.hash, createHash('sha256').update(bytes).digest('hex'))
    }
  }
  await writeFile(file, '\ufeff\ufeff正文')
  assert.equal((await readSource(file)).text, '\ufeff正文')
})

test('TC-C02 / exactly 8 MiB remains readable', async t => {
  const file = join(await sandbox(t), 'limit.txt')
  const length = 8 * 1024 * 1024
  await writeFile(file, Buffer.alloc(length, 0x61))
  const source = await readSource(file)
  assert.equal(source.size, length)
  assert.equal(source.text.length, length)
})
