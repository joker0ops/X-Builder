// TC-C05. Run separately from verify. --smoke only validates instrumentation.
// --only=startup,markdown,json,save,table,search,diagram selects individual cases.
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { cpus, release, tmpdir, totalmem } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

const cases = ['startup', 'markdown', 'json', 'save', 'table', 'search', 'diagram']
const args = process.argv.slice(2)
const smoke = args.includes('--smoke')
// --foreground is for a dedicated test desktop. Never change system settings
// or turn off Chromium throttling. Track native visibility as well as the DOM.
const foreground = args.includes('--foreground')
const keepDisplay = foreground || args.includes('--keep-display')
const selected = args.find(a => a.startsWith('--only='))?.slice(7).split(',') ?? cases
assert(selected.every(name => cases.includes(name)) && new Set(selected).size === selected.length)
assert(args.every(a => a === '--smoke' || a === '--keep-display' || a === '--foreground' || a.startsWith('--only=')))
const executablePath = process.env.XB_TEST_APP || [
  'win-unpacked/X-Builder.exe', 'linux-unpacked/x-builder',
  ...['mac-arm64','mac','mac-universal'].map(d => d + '/X-Builder.app/Contents/MacOS/X-Builder')
].map(name => resolve('release', name)).find(existsSync)
assert(executablePath && existsSync(executablePath), '需要已打包的正式构建')
const env = { ...process.env }
for (const k of ['ELECTRON_RUN_AS_NODE','NODE_OPTIONS','NODE_PATH','GITHUB_TOKEN']) delete env[k]
const warmup = smoke ? 0 : 5, count = smoke ? 1 : 30
const mib = 1024 * 1024
const sha = data => createHash('sha256').update(data).digest('hex')
const now = () => performance.now()
const root = await mkdtemp(join(tmpdir(), 'xb-perf-'))
await mkdir('reports', { recursive: true })
const output = join('reports', 'tc-c05-' + process.platform + '-' + (smoke ? 'smoke-' : '') + Date.now() + '.json')
const report = {
  case: 'TC-C05', started: new Date().toISOString(), selected, smoke, keepDisplay, foreground,
  machine: { platform: process.platform, release: release(), arch: process.arch, logicalCPUs: cpus().length,
    cpu: cpus()[0]?.model, memoryBytes: totalmem(), storage: process.env.XB_TEST_STORAGE || '本机临时目录，介质类型未核实',
    notes: process.env.XB_TEST_NOTES || undefined },
  method: {
    warmup, count, percentile: 'ceil(0.95 × n)，帧指标合并所有正式轮次的帧间隔',
    startup: 'Playwright 启动独立进程至工作台可响应 Tab，含自动化连接和设置窗口时间。启动不预热，保留系统缓存，使用同一空配置目录。',
    network: '仅本地合成数据，Chromium 域名解析已禁用，监测外网请求。未关闭操作系统网络。',
    install: '未测。解包版的首次空配置启动另列。',
    open: '原生文件菜单触发至编辑控件就绪并经过绘制帧，仅模拟系统选取的文件路径。',
    input: '连续输入，每次按键事件时间戳至对应字符呈现在可见源码层后的绘制帧。',
    save: '原生保存菜单触发至界面未保存标志消失，每轮另核对完整落盘字节。',
    route: '松开指针至图元与连线更新并完成绘制，以可见结果作为路由完成的观测点。',
    scroll: '连续向表格发送真实滚轮事件，按绘制帧间隔计时。逐轮验证滚动位置和可见数据行。首末单元格修改、撤销及全文核验另做，不计入时长。',
    search: '项目已加载，按登记路径查询至 50 个不同的匹配项进入结果列表并绘制。单列首次从空查询检索的耗时，预热后连续替换查询。'
  },
  fixtures: {}, metrics: {}, errors: []
}
const flush = () => writeFile(output, JSON.stringify(report, null, 2) + '\n')
const metric = (key, budget) => report.metrics[key] = { budgetMs: budget, warmup: [], samples: [], result: '未测' }
const keys = {
  startup: metric('startup', 3000), markdown: metric('markdownOpen', 2000), json: metric('jsonOpen', 2000),
  markdownInput: metric('markdownInput', 100), jsonInput: metric('jsonInput', 100),
  table: metric('tableOpen', 3000), scroll: metric('tableScrollFrame', 33),
  save: metric('nativeSave', 800), search: metric('projectSearch', 300),
  drag: metric('diagramDragFrame', 33), route: metric('diagramRoute', 300)
}
function record(metric, index, sample) {
  const values = Array.isArray(sample) ? sample : [sample]
  assert(values.length && values.every(v => Number.isFinite(v) && v >= 0))
  if (index < 0) metric.warmup.push(sample)
  else metric.samples.push(sample)
  if (!smoke && metric.samples.length === count) {
    const sorted = metric.samples.flat().sort((a,b) => a - b)
    metric.n = sorted.length
    metric.p95Ms = sorted[Math.ceil(0.95 * sorted.length) - 1]
    metric.result = metric.p95Ms <= metric.budgetMs ? '预算内' : '超预算'
  }
}

let app, page
async function launch(profile) {
  const start = now()
  app = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile, '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'], cwd: root, env, chromiumSandbox: true, timeout: 30000 })
  page = await app.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(30000)
  page.on('pageerror', e => report.errors.push(e.message))
  page.on('request', r => { if (/^(?:https?|wss?):/.test(r.url())) report.errors.push('发生外网请求') })
  const info = await app.evaluate(({ app, BrowserWindow, dialog }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setSize(1440, 900)
    // In this throwaway profile the only dirty buffers are generated input fixtures.
    dialog.showMessageBox = async () => ({ response: 1 })
    return { profile: app.getPath('userData'), version: app.getVersion(), packaged: app.isPackaged,
      electron: process.versions.electron, asar: app.getAppPath(), window: win.getSize() }
  })
  assert(info.packaged)
  assert.equal(resolve(info.profile), resolve(profile))
  assert.deepEqual(info.window, [1440,900], '设备不支持 1440×900 窗口')
  const button = page.getByTestId('new-text')
  await button.focus()
  await page.keyboard.press('Tab')
  assert(await button.evaluate(el => document.activeElement !== el && document.activeElement !== document.body))
  const elapsed = now() - start
  if (foreground) {
    await app.evaluate(({powerSaveBlocker, BrowserWindow}) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (process.platform === 'win32') win.setMinimizable(false)
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
      globalThis.displayGuard = powerSaveBlocker.start('prevent-display-sleep')
      if (!powerSaveBlocker.isStarted(globalThis.displayGuard)) throw Error('无法请求前台测量')
      globalThis.interruptions = []
      for (const event of ['minimize','hide']) win.on(event, () => {
        globalThis.interruptions.push({event, time:new Date().toISOString()})
      })
    })
  }
  if (!report.app) {
    report.app = { version: info.version, electron: info.electron, appAsarSHA256: sha(await readFile(info.asar)),
      window: info.window, viewport: await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]) }
  }
  return elapsed
}
async function stop() {
  if (!app) return
  if (foreground) {
    const events = await app.evaluate(({BrowserWindow}) => {
      const win = BrowserWindow.getAllWindows()[0]
      const events = globalThis.interruptions ?? []
      if (!win?.isVisible() || win.isMinimized()) events.push({event:'not-visible',time:new Date().toISOString()})
      return events
    }).catch(() => [{event:'window-unavailable'}])
    for (const event of events) report.errors.push('前台测量中断 ' + JSON.stringify(event))
  }
  if (keepDisplay) await app.evaluate(({powerSaveBlocker})=>{
    if(globalThis.displayGuard!==undefined)powerSaveBlocker.stop(globalThis.displayGuard)
  }).catch(()=>{})
  await app.close()
  app = page = undefined
}
const select = file => app.evaluate(({ dialog }, file) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
}, file)
const menu = id => app.evaluate(({ Menu }, id) => {
  const item = Menu.getApplicationMenu().getMenuItemById('file.' + id)
  if (!item?.enabled) throw Error('菜单不可用 ' + id)
  item.click()
}, id)
const paint = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => setTimeout(done, 0))))
const content = () => page.getByTestId('content')

async function startup() {
  const profile = join(root,'startup')
  report.firstEmptyProfileMs = await launch(profile)
  await stop()
  for (let i = 0; i < count; i++) {
    record(keys.startup, i, await launch(profile))
    await stop()
    await flush()
  }
}
function exact(prefix, line, suffix, bytes) {
  const count = Math.floor((bytes - prefix.length - suffix.length) / line.length)
  return (prefix + line.repeat(count)).padEnd(bytes - suffix.length, ' ') + suffix
}
function fixture(name) {
  if (name === 'markdown') return ['draft.md', exact('# Heading\n', 'A line of plain Markdown with **important** words. '.repeat(4) + '\n', '\n', mib)]
  if (name === 'json') return ['data.json', exact('{"title":"Entry","rows":[\n', '{"value":"' + 'a'.repeat(145) + '"},\n', '{"value":"end"}]}', 2*mib)]
  if (name === 'save') {
    const header = '{"format":"x-builder.table","version":1,"columns":[{"id":"a","name":"A","type":"text"}],"rows":[\n'
    let text = header
    for (let i = 0; i < 4000; i++) text += JSON.stringify({ id:'r'+i, cells: { a:'a'.repeat(480) } }) + ',\n'
    return ['native.xtable', (text + '{"id":"last","cells":{"a":"').padEnd(2*mib-6, 'a') + '"}}]}\n']
  }
  if (name === 'table') {
    const middle = Array.from({length: 18}, (_,i) => 'v'+(i+1)).join(',')
    const rows = Array.from({length: 50_000}, (_,i) => 'a'+(i+1)+','+middle+',t'+(i+1))
    return ['grid.csv', 'first,'+middle+',last\n' + rows.join('\n') + '\n']
  }
  const nodes = Array.from({length: 500}, (_, i) => ({ id:'n'+i, text:'N'+i, kind:'process',
    x: (i % 25) * 180, y: Math.floor(i / 25) * 96, w:120, h:54 }))
  const edges = []
  for (const [step, a, b] of [[1,'right','left'],[25,'bottom','top']]) {
    for (let i = 0; i + step < nodes.length && edges.length < 750; i++) {
      if (step === 1 && i % 25 === 24) continue
      edges.push({ id:'e'+edges.length, from:{ node:nodes[i].id, port:a },
        to:{ node:nodes[i+step].id, port:b }, route:'orthogonal' })
    }
  }
  return ['graph.xdiagram', JSON.stringify({ format:'x-builder.diagram',version:1,pages:[{id:'page',name:'Graph',nodes,edges}] })]
}
async function open(name, file, bytes) {
  await select(file)
  const timed = ['markdown','json','table'].includes(name)
  for (let i = timed ? -warmup : count - 1; i < count; i++) {
    const start = now()
    await menu('open')
    await page.waitForFunction(({ name, file, bytes }) => {
      const source = document.querySelector('[data-testid=content]')
      if (!source || source.readOnly || source.value.length !== bytes || document.querySelector('.path')?.textContent !== file) return false
      if (name === 'table' || name === 'save') return document.querySelector('[data-cell=A1][aria-readonly=false]')?.offsetWidth > 0 &&
        document.querySelector('[data-testid=table-cell-editor]:enabled')?.offsetWidth > 0
      if (name === 'diagram') return document.querySelectorAll('[data-ink] [data-edge]').length === 750
      return source.offsetWidth > 0 && (name !== 'json' || document.querySelector('.json-highlight')?.textContent.includes('Entry'))
    }, { name, file, bytes })
    await paint()
    if (timed) record(keys[name], i, now() - start)
    if (i < count - 1) {
      await menu('close')
      await content().waitFor({state:'detached'})
    }
    if (i % 5 === 0) await flush()
  }
}

async function type(name) {
  const metric = keys[name+'Input']
  const prefix = name === 'json' ? '{"title":"' : '# '
  await content().evaluate((el, prefix) => {
    el.focus()
    el.setSelectionRange(prefix.length, prefix.length)
    el.scrollTop = el.scrollLeft = 0
    const highlight = document.querySelector('.json-highlight')
    const samples = globalThis.keySamples = []
    let i = 0
    el.addEventListener('keydown', event => {
      if (event.key !== 'x') return
      const expected = prefix + 'x'.repeat(++i)
      const index = i - 1
      function frame() {
        if (!(highlight ? highlight.textContent : el.value).startsWith(expected)) return requestAnimationFrame(frame)
        setTimeout(() => { samples[index] = performance.now() - event.timeStamp }, 0)
      }
      requestAnimationFrame(frame)
    })
  }, prefix)
  for (const n of [warmup, count]) {
    if (!n) continue
    await page.keyboard.type('x'.repeat(n))
    await page.waitForFunction(size => globalThis.keySamples.filter(Number.isFinite).length === size,
      n === warmup ? warmup : warmup + count)
  }
  const samples = await page.evaluate(() => globalThis.keySamples)
  assert.equal(samples.length, warmup + count)
  samples.forEach((ms, i) => record(metric, i - warmup, ms))
}

async function save(file, source) {
  await page.getByTestId('table-source').click()
  await content().waitFor()
  const pos = source.indexOf('aaaa')
  assert(pos > 0)
  for (let i = -warmup; i < count; i++) {
    await content().evaluate((el, at) => { el.focus(); el.setSelectionRange(at, at + 1) }, pos)
    const key = i % 2 ? 'b' : 'c'
    await page.keyboard.press(key)
    await page.waitForFunction(() => !!document.querySelector('.tab.current .dirty'))
    const start = now()
    await menu('save')
    await page.waitForFunction(() => !!document.querySelector('.tab.current') && !document.querySelector('.tab.current .dirty'))
    const ms = now() - start
    const expected = source.slice(0,pos) + key + source.slice(pos+1)
    assert.equal(sha(await readFile(file)), sha(expected))
    record(keys.save, i, ms)
  }
}

async function editCell(view, addr, source) {
  const value = addr.toLowerCase()
  const cell = view.locator('[data-cell='+addr+']')
  const editor = view.getByTestId('table-cell-editor')
  await cell.dblclick()
  assert.equal(await editor.getAttribute('data-editing'), 'true')
  assert.equal(await editor.inputValue(), value)
  await editor.fill('edited')
  await editor.press('Enter')
  const dirty = page.locator('.tab.current .dirty')
  await dirty.waitFor()
  assert.equal(await cell.innerText(), 'edited')
  assert.equal(sha(await content().inputValue()), sha(source.replace(value, 'edited')))
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('edit.undo').click())
  await dirty.waitFor({state:'detached'})
  assert.equal(await cell.innerText(), value)
  assert.equal(sha(await content().inputValue()), sha(source))
}

async function scroll(file, source) {
  const view = page.getByTestId('table-viewport')
  assert.equal(await view.getAttribute('aria-rowcount'), '50001')
  assert.equal(await view.getAttribute('aria-colcount'), '21')
  await editCell(view,'A1',source)
  const duration = smoke ? 250 : 1000
  report.fixtures.table.scroll = []
  await view.hover({position:{x:150,y:120}})
  for (let i = -warmup; i < count; i++) {
    await view.evaluate(el => {
      const frames = []
      const before = el.scrollTop
      let prev, handle, wheels = 0
      function frame(time) {
        if (prev !== undefined) frames.push(time - prev)
        prev = time
        handle = requestAnimationFrame(frame)
      }
      function wheel(event) {
        if (event.isTrusted && event.deltaY > 0 && ++wheels === 1) handle = requestAnimationFrame(frame)
      }
      el.addEventListener('wheel', wheel, { passive:true })
      globalThis.finishScroll = () => {
        cancelAnimationFrame(handle)
        el.removeEventListener('wheel', wheel)
        return { frames, wheels, before, after:el.scrollTop }
      }
    })
    const start = now()
    do { await page.mouse.wheel(0, 136) } while (now() - start < duration)
    await paint()
    const { frames, ...movement } = await page.evaluate(() => globalThis.finishScroll())
    assert(movement.wheels > 0 && movement.after > movement.before, '滚轮未推动表格')
    // Virtual rows can arrive after compositor scrolling. Verify the row under
    // the pointer really contains the corresponding fixture value.
    await page.waitForFunction(() => {
      const view = document.querySelector('[data-testid=table-viewport]')
      const { x, y } = view.getBoundingClientRect()
      const cell = document.elementFromPoint(x + 150, y + 120)?.closest('[data-cell]')
      const row = Number(cell?.closest('[aria-rowindex]')?.getAttribute('aria-rowindex')) - 1
      return row > 1 && cell?.dataset.cell === 'A'+row && cell.textContent === 'a'+row
    })
    report.fixtures.table.scroll.push(movement)
    record(keys.scroll, i, frames)
  }
  await view.evaluate(el => el.scrollTo(el.scrollWidth, el.scrollHeight))
  await editCell(view,'T50000',source)
  assert.equal(sha(await readFile(file)), sha(source))
  report.fixtures.table.verifiedEdits = ['A1','T50000']
}

async function drag() {
  // Opt-in for long unattended foreground measurements. This is scoped to
  // the disposable benchmark process and leaves background throttling intact.
  if (keepDisplay && !foreground) {
    await app.evaluate(({powerSaveBlocker, BrowserWindow})=>{
      const win=BrowserWindow.getAllWindows()[0]
      win.show()
      win.focus()
      globalThis.displayGuard=powerSaveBlocker.start('prevent-display-sleep')
      if(!powerSaveBlocker.isStarted(globalThis.displayGuard))throw Error('无法请求前台测量')
    })
  }
  report.display=[]
  const canvas = page.getByTestId('canvas')
  const node = page.locator('[data-ink] [data-node=n260]')
  const edge = page.locator('[data-ink] [data-edge=e250] polyline').first()
  assert.equal(await page.locator('[data-ink] [data-node]').count(), 500)
  const duration = smoke ? 450 : 10000
  for (let i = -warmup; i < count; i++) {
    const b = await node.boundingBox()
    const x = b.x + b.width/2, y = b.y + b.height/2
    const previous = await node.getAttribute('transform')
    const oldRoute = await edge.getAttribute('points')
    await page.mouse.move(x,y)
    await canvas.evaluate((el, { previous, oldRoute }) => {
      const frames = globalThis.frameSamples = []
      let active = false, prev
      function frame(time) {
        if (!active) return
        if (prev !== undefined) frames.push(time-prev)
        prev = time
        requestAnimationFrame(frame)
      }
      el.addEventListener('pointerdown', () => { active = true; requestAnimationFrame(frame) }, { once:true })
      el.addEventListener('pointerup', event => {
        active = false
        globalThis.routeMs = undefined
        function routed() {
          const transform = el.querySelector('[data-ink] [data-node=n260]')?.getAttribute('transform')
          const points = el.querySelector('[data-ink] [data-edge=e250] polyline')?.getAttribute('points')
          if (!transform || !points || previous === transform || oldRoute === points) return requestAnimationFrame(routed)
          setTimeout(() => { globalThis.routeMs = performance.now() - event.timeStamp }, 0)
        }
        requestAnimationFrame(routed)
      }, { once:true })
    }, { previous, oldRoute })
    await page.mouse.down()
    const start = now(), direction = i%2 ? -1 : 1
    while (now() - start < duration) {
      const t = (now() - start)/duration
      await page.mouse.move(x + direction * (25*t + 18*Math.sin(10*Math.PI*t)), y + 12*Math.sin(8*Math.PI*t))
    }
    await page.mouse.move(x + direction * 25, y)
    await page.mouse.up()
    await page.waitForFunction(() => Number.isFinite(globalThis.routeMs))
    const [frames, routeMs] = await page.evaluate(() => [globalThis.frameSamples, globalThis.routeMs])
    assert.notEqual(await node.getAttribute('transform'), previous)
    assert.notEqual(await edge.getAttribute('points'), oldRoute)
    assert(await content().evaluate(el => {
      const node = JSON.parse(el.value).pages[0].nodes[260]
      return document.querySelector('[data-ink] [data-node=n260]').getAttribute('transform') === 'translate('+node.x+' '+node.y+')'
    }))
    report.display.push({round:i+1,frames:frames.length,
      ...await page.evaluate(()=>({visibility:document.visibilityState,focus:document.hasFocus()})),
      ...await app.evaluate(({BrowserWindow})=>{
        const win=BrowserWindow.getAllWindows()[0]
        return {visible:win.isVisible(),minimized:win.isMinimized()}
      })})
    record(keys.drag, i, frames)
    record(keys.route, i, routeMs)
    await flush()
    console.log('diagram', i + 1, '/', count, frames.length, 'frames')
  }
}

// Prebuilt project metadata keeps initial indexing and file creation out of query times.
async function search() {
  const project = join(root,'query'), meta = join(project,'.xbuilder')
  await mkdir(meta,{recursive:true})
  const docs = [], links = [], edges = []
  for (let i = 0; i < 5000; i++) {
    const path = i === 4999 ? '.xbuilder/glossary.xtable' : 'batch-' + Math.floor(i/50) + '-' + i + '.md'
    const body = i === 4999 ? '{"format":"x-builder.table","version":1,"columns":[],"rows":[]}' : '# Entry ' + i
    await writeFile(join(project,path), body)
    docs.push({ path, kind:i === 4999 ? 'xtable' : 'md', id:randomUUID(), hash:sha(body) })
  }
  for (let i = 0; i < docs.length; i++) for (let j = 1; j <= 4; j++) {
    const link = { id:randomUUID(), from:docs[i].id, to:docs[(i+j)%docs.length].id, relation:'ref', source:'', target:'' }
    links.push(link)
    edges.push({ ...link, origin:'manual', status:'ok', detail:'人工确认' })
  }
  for (const [name, value] of Object.entries({
    project: { projectId:randomUUID(), name:'Search' }, registry:{ docs, folders:[] }, graph:{ edges }, links:{ links }
  })) await writeFile(join(meta,name+'.json'), JSON.stringify({ version:1, ...value }))
  await writeFile(join(meta,'.readignore'), '# local test\n')
  report.fixtures.search = { files:docs.length, relations:edges.length }
  await select(project)
  await menu('project.open')
  await page.getByTestId('project-graph').waitFor({timeout:120000})
  assert.equal(await page.getByTestId('project-panel').getAttribute('data-document-count'), '5000')
  assert.equal(await page.getByTestId('project-graph').locator('small').innerText(), '20000')
  assert.equal(await page.getByTestId('project-panel').locator('.pr-warn').count(), 0)
  await paint()
  const input = page.getByLabel('搜索已登记文档')
  for (let i = -warmup; i < count; i++) {
    // Start well outside the first visible page. Batch 99 includes the glossary.
    const query = 'batch-' + ((98 + 37 * (i + warmup)) % 99) + '-'
    const start = now()
    await input.fill(query)
    await page.waitForFunction(query => {
      const rows = document.querySelectorAll('.pr-scroll .pr-row button[title]')
      return rows.length === 50 && new Set([...rows].map(row => row.title)).size === 50 &&
        [...rows].every(row => row.title.startsWith(query) && row.offsetWidth > 0)
    }, query)
    await paint()
    const elapsed = now() - start
    if (i === -warmup) report.firstProjectQueryMs = elapsed
    record(keys.search, i, elapsed)
  }
}

async function run(name) {
  if (name === 'startup') return startup()
  await launch(join(root,'profile-'+name))
  if (name === 'search') return search()
  const [filename, text] = fixture(name)
  const bytes = Buffer.byteLength(text)
  assert.equal(bytes, text.length)
  if (name === 'markdown') assert.equal(bytes, mib)
  if (name === 'json' || name === 'save') assert.equal(bytes, 2*mib)
  report.fixtures[name] = { filename, bytes, sha256:sha(text) }
  const file = join(root,filename)
  await writeFile(file,text)
  await open(name,file,bytes)
  if (name === 'markdown' || name === 'json') await type(name)
  else if (name === 'save') await save(file,text)
  else if (name === 'table') await scroll(file,text)
  else if (name === 'diagram') await drag()
}

console.log(output)
try {
  await flush()
  for (const name of selected) {
    console.log('TC-C05', name, smoke ? 'smoke' : 'benchmark')
    try { await run(name) }
    catch (e) { report.errors.push(name + ' ' + String(e.stack || e).slice(0,2000)); console.error(e) }
    finally { await stop(); await flush() }
  }
} finally {
  report.finished = new Date().toISOString()
  const over = Object.entries(report.metrics).filter(([,m]) => m.result === '超预算').map(([name]) => name)
  report.overBudget = over
  report.status = report.errors.length ? '采集失败' : smoke ? '仅调试' : over.length ? '超预算' : '已采集所选项'
  await flush()
  console.table(Object.entries(report.metrics).map(([name,m]) => ({ name, result:m.result, p95Ms:m.p95Ms, n:m.n })))
  if (report.errors.length || over.length) process.exitCode = 1
  if (dirname(root) === resolve(tmpdir()) && /^xb-perf-[A-Za-z0-9]+$/.test(basename(root)))
    await rm(root, { recursive:true, force:true, maxRetries:8, retryDelay:300 })
}
