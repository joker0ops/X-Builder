// Run with node checks/storage.cjs using the same XB_PLAYWRIGHT / XB_CHROME as smoke.cjs.
const {chromium} = require(process.env.XB_PLAYWRIGHT || 'playwright-core');
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

const url = pathToFileURL(path.resolve(__dirname, '../docs/workbench.html')).href;
const prefix = 'xbuilder.workbench.demo.editors.v2.doc.';
let browser;
before(async () => {
  browser = await chromium.launch({executablePath: process.env.XB_CHROME, headless: true});
});
after(async () => { await browser?.close(); });

async function workbench(t, count = 1) {
  // Only pages in this test share storage. Never load a persistent browser profile.
  const ctx = await browser.newContext({viewport: {width: 1440, height: 900}});
  const errors = [];
  t.after(async () => {
    await ctx.close();
    assert.deepEqual(errors, []);
  });
  ctx.setDefaultTimeout(5000);
  ctx.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
  return Promise.all(Array.from({length: count}, async () => {
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(url);
    assert.equal(await p.locator('#xtabs .xtab').count(), 4);
    return p;
  }));
}

const active = '#xtabs .xtab[aria-selected="true"]';
const json = p => p.locator('.xhost:visible [aria-label="JSON 源码"]');
const open = (p, id) => p.locator(`#xtree [data-xdoc="${id}"]`).click();
const close = p => p.locator(active + ' .xclose').click();
const action = (p, name) => p.locator(`#xbar [data-xact="${name}"]`).click();
const stored = (p, id) => p.evaluate(key => localStorage.getItem(key), prefix + id);

async function state(p, label) {
  const dirty = label === '未保存';
  assert.equal(await p.locator('#xstate').innerText(), label);
  assert.equal(await p.locator(active + ' .xclose.unsaved').count(), Number(dirty));
  assert.equal(await p.locator('#xtree .active .xmark').isVisible(), dirty);
}

async function newJson(p, name, data) {
  await action(p, 'new');
  await p.locator('[data-xnew="json"]').click();
  await p.locator('#xname').fill(name);
  await p.locator('#xok').click();
  await json(p).fill(data);
  await state(p, '未保存');
  const tab = p.locator(active + ' [data-xdoc]');
  assert.equal(await tab.getAttribute('title'), name + '.json');
  const id = await tab.getAttribute('data-xdoc');
  assert.ok(id);
  return id;
}

async function save(p) {
  await action(p, 'save');
  await state(p, '已存于浏览器');
}

test('two pages create distinct IDs, save independently and reject a stale write', async t => {
  const [a, b] = await workbench(t, 2);
  const [first, second] = await Promise.all([
    newJson(a, '甲', '{"a":1}'), newJson(b, '乙', '{"b":2}')
  ]);
  assert.notEqual(first, second);
  await save(a);
  await save(b);
  for (const p of [a, b]) {
    await p.reload();
    for (const [id, value] of [[first, '{"a":1}'], [second, '{"b":2}']]) {
      await open(p, id);
      assert.equal(await json(p).inputValue(), value);
      await state(p, '已存于浏览器');
    }
  }

  await json(b).fill('{"b":"待保留"}');
  await json(a).fill('{"b":"新版"}');
  await save(a);
  const latest = await stored(a, second);
  assert.equal(JSON.parse(latest).data, '{"b":"新版"}');
  await action(b, 'save');
  assert.match(await b.locator('#xmsg.show').innerText(), /副本已变化/);
  await state(b, '未保存');
  assert.equal(await json(b).inputValue(), '{"b":"待保留"}');
  await close(b);
  await b.locator('#xkeep').click();
  await b.keyboard.press('Escape');
  await state(b, '未保存');
  assert.equal(await json(b).inputValue(), '{"b":"待保留"}');
  assert.equal(await stored(b, second), latest);
  await a.reload();
  await open(a, second);
  assert.equal(await json(a).inputValue(), '{"b":"新版"}');
});

test('one damaged cache entry is preserved while other documents load and save', async t => {
  const [p] = await workbench(t);
  const bad = await newJson(p, '损坏测试', '{}');
  await save(p);
  const valid = JSON.parse(await stored(p, bad));
  let expected = '{"ok":1}';
  await open(p, 'api');
  await json(p).fill(expected);
  await save(p);
  for (const damaged of ['{"id":', JSON.stringify({...valid, data: null})]) {
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [prefix + bad, damaged]);
    await p.reload();
    assert.match(await p.locator('#xmsg.show').innerText(), /1 份缓存无法打开/);
    assert.equal(await p.locator(`#xtree [data-xdoc="${bad}"]`).count(), 0);
    await open(p, 'api');
    assert.equal(await json(p).inputValue(), expected);
    expected = JSON.stringify({ok: JSON.parse(expected).ok + 1});
    await json(p).fill(expected);
    await save(p);
    await p.reload();
    await open(p, 'api');
    assert.equal(await json(p).inputValue(), expected);
    assert.equal(await stored(p, bad), damaged);
  }
});

test('discard restores a seed or saved copy, and removes a never-saved file', async t => {
  const [p] = await workbench(t);
  await open(p, 'api');
  const original = await json(p).inputValue();
  for (const baseline of [original, '{"saved":true}']) {
    if (baseline !== original) {
      await json(p).fill(baseline);
      await save(p);
    }
    await json(p).fill('{"unsaved":true}');
    await close(p);
    await p.locator('#xdiscard').click();
    await open(p, 'api');
    assert.equal(await json(p).inputValue(), baseline);
    await state(p, baseline === original ? '本地演示' : '已存于浏览器');
  }
  const id = await newJson(p, '临时文档', '{}');
  await close(p);
  await p.locator('#xdiscard').click();
  assert.equal(await p.locator(`[data-xdoc="${id}"]`).count(), 0);
  assert.equal(await stored(p, id), null);
});

for (const [id, add, items] of [
  ['flow', 'add.rect', '[data-node]'],
  ['fields', 'addRow', '.xt-grid tbody tr']
]) {
  test(id + ' undo and redo update the saved state and the number of items', async t => {
    const [p] = await workbench(t);
    await open(p, id);
    const view = p.locator('#view-' + id);
    const command = name => view.locator(`[data-act="${name}"]`).click();
    const rows = view.locator(items);
    const initial = await rows.count();
    assert.ok(initial > 0);
    await command(add);
    await state(p, '未保存');
    await command('undo');
    await state(p, '本地演示');
    await command('redo');
    await save(p);
    await command(add);
    await state(p, '未保存');
    await command('undo');
    assert.equal(await rows.count(), initial + 1);
    await state(p, '已存于浏览器');
    await command('redo');
    assert.equal(await rows.count(), initial + 2);
    await state(p, '未保存');
  });
}

for (const [id, saved, next] of [['api', '{"n":1}', '{"n":12}'], ['md', '# 零', '# 零一']]) {
  test(id + ' undo stops at the saved version even during continuous typing', async t => {
    const [p] = await workbench(t);
    await open(p, id);
    if (id === 'md') await p.locator('#view-md button[data-mode="source"]').click();
    const input = id === 'md' ? p.locator('#view-md .xm-src') : json(p);
    // Keep both edits inside the editor's typing group even on slow machines.
    await p.clock.setFixedTime(new Date());
    await input.fill(saved);
    await input.press('Control+s');
    await state(p, '已存于浏览器');
    await input.fill(next);
    await state(p, '未保存');
    await input.press('Control+z');
    assert.equal(await input.inputValue(), saved);
    await state(p, '已存于浏览器');
    await input.press('Control+y');
    assert.equal(await input.inputValue(), next);
    await state(p, '未保存');
    assert.equal(JSON.parse(await stored(p, id)).data, saved);
  });
}

test('reverting a rename clears dirty indicators without saving again', async t => {
  const [p] = await workbench(t);
  await newJson(p, '初稿', '{}');
  await save(p);
  for (const name of ['改名', '初稿']) {
    await p.locator('#xstrip [data-xact="actions"]').click();
    await p.locator('#xform [data-xact="rename"]').click();
    await p.locator('#xname').fill(name);
    await p.locator('#xok').click();
    assert.equal(await p.locator(active + ' [data-xdoc]').getAttribute('title'), name + '.json');
    await state(p, name === '初稿' ? '已存于浏览器' : '未保存');
  }
});
