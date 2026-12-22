import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync, rmSync, existsSync, cpSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { createNative } from '../native/main.mjs'
import { buildShipping, buildExample } from '../native/examples/shipping/build.mjs'
import { semanticTransport } from '../native/semantic/transport.mjs'

const home = mkdtempSync(join(tmpdir(), 'nsh-query-'))
const server = createServer()
let app, child
try {
  const file = buildShipping(home)
  app = await createNative({
    home,
    name: 'queries',
    manage: true,
    semanticCollections: ['dsh-example-parcels#parcels/list'],
    semanticReads: [
      'dsh-example-parcels#parcels/list',
      'dsh-example-parcels#parcels/watch',
      'dsh-example-shipping#shipping/quote',
      '@deepseek-ai/dsh-llm#llm/listConfigurableProviders',
    ],
  })
  const { ctx } = app
  const install = await ctx.pluginManager.installBundle(file, {
    expected: { name: 'dsh-example-shipping', version: '1.0.0' },
    saveExact: true,
  })
  assert.equal(install.application, 'applied')
  const parcels = buildExample(home, join(import.meta.dirname, '../native/research/hybrid/catalog'))
  assert.equal(
    (
      await ctx.pluginManager.installBundle(parcels, {
        expected: { name: 'dsh-example-parcels', version: '1.0.0' },
        saveExact: true,
      })
    ).application,
    'applied',
  )
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const directory = join(homedir(), '.cache', 'cordis-ui-native')
  for (const role of ['progress', 'operator', 'workspace', 'desktop', 'reader', 'nsh']) {
    const path =
      role === 'nsh'
        ? join(directory, 'nsh', String(port))
        : join(directory, 'semantic-' + port + '-' + role)
    assert.ok(!existsSync(path))
  }
  await ctx.plugin(semanticTransport(server))
  const root = import.meta.dirname
  for (const item of ['src', 'assets', 'tsconfig.json', 'nsh.json'])
    cpSync(join(root, item), join(home, item), { recursive: true })
  writeFileSync(
    join(home, 'App.tsx'),
    `import {mount} from 'nsh'
import {Window} from 'nsh/desktop'
import {Shell} from './src/Shell'
mount(()=><Window id="main" title="Reads" defaultSize={{width:1140,height:794}}><Shell port={${port}}/></Window>)`,
  )
  child = spawn('nsh', ['test', 'App.tsx', '--target', 'macos', '--headless'], {
    cwd: home,
    stdio: ['pipe', 'inherit', 'inherit'],
    timeout: 55000,
  })
  child.stdin.end(`
await app.waitFor('运费试算')
await app.press('运费试算')
await app.waitFor('id:field-weight')
if(app.shows('运费合计（元）'))throw Error('Eager result')
await app.type('id:field-weight','3')
await app.press('id:choice-speed')
await app.waitFor('加急')
await app.press('加急')
await app.wait(320)
await app.press('id:choice-insured')
await app.waitFor('否')
await app.press('否')
await app.wait(310)
await app.press('执行读取')
await app.waitFor('20')
await app.waitFor('运费合计（元）')
await app.waitFor('4 项')
await app.press('从列表填入参数')
async function choose(id,title){
  await app.waitFor('id:'+id)
  await app.press('id:'+id)
  await app.waitFor(title)
  await app.press(title)
  await app.wait(320)
}
await choose('bind-source','商品列表')
await choose('bind-target','包裹重量（公斤）')
await choose('bind-key','单件商品净重，不含任何包装，单位为千克')
await app.press('加入公式')
await choose('bind-key','此件商品寄送所需的全部包装材料总重，单位为克')
await choose('bind-factor','× 0.001')
await app.press('加入公式')
await choose('bind-trigger','首次读取后跟随选择')
await app.press('应用换算')
await app.waitFor('山岚 · 手冲咖啡套装')
if(app.shows('id:field-weight'))throw Error('Manual override')
await app.press('山岚 · 手冲咖啡套装')
await app.waitFor('weight = 3')
await choose('choice-speed','加急')
await choose('choice-insured','否')
await app.press('执行读取')
await app.waitFor('20')
await app.press('远山 · 铸铁茶壶')
await app.waitFor('weight = 4')
await app.waitFor('23')
await app.press('山岚 · 手冲咖啡套装')
await app.waitFor('20')
await app.press('id:edit-root-p0')
await app.waitFor('复制到本层')
await app.press('复制到本层')
await app.waitFor('id:edit-root-p1')
if(app.texts().filter(t=>t==='20').length!==1)throw Error('Copied result')
await app.press('llm/listConfigurableProviders')
await app.waitFor('执行读取')
await app.press('执行读取')
await app.waitFor('${ctx.llm.listConfigurableProviders().length} 项')
await app.waitFor('显示更多')
`)
  const [code] = await once(child, 'exit')
  assert.equal(code, 0)
  console.log(
    'OK AppKit generated input, boolean false, named result fields, independent copy and existing LLM directory',
  )
} finally {
  if (child?.exitCode === null) child.kill('SIGTERM')
  server.close()
  await app?.stop()
  rmSync(home, { recursive: true, force: true })
}
