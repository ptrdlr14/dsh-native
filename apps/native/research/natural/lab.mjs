import { readFileSync, cpSync, writeFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { pairing } from '../../semantic/pairing.mjs'
import { servePages } from '../../semantic/pages.mjs'
import { semanticTransport } from '../../semantic/transport.mjs'
import { installed, reviewedPlan, openReview } from './installed.mjs'

const { values } = parseArgs({
  args: import.meta.main ? process.argv.slice(2) : [],
  options: { proposal: { type: 'string' }, confirm: { type: 'string' }, macos: { type: 'boolean' } },
})
if ((values.proposal === undefined) !== (values.confirm === undefined))
  throw Error('Supply both --proposal and --confirm')
const review = values.proposal
  ? openReview(JSON.parse(readFileSync(values.proposal, 'utf8')), values.confirm)
  : reviewedPlan

export async function macos(home, port, chat = false, design = false) {
  const root = resolve(import.meta.dirname, '../../../nsh')
  for (const item of ['src', 'assets', 'tsconfig.json', 'nsh.json'])
    cpSync(join(root, item), join(home, item), { recursive: true })
  writeFileSync(
    join(home, 'App.tsx'),
    `import {mount} from 'nsh'
import {Window} from 'nsh/desktop'
import {Shell} from './src/Shell'
mount(()=><Window id="main" title="Linked" defaultSize={{width:1140,height:794}}><Shell port={${port}}/></Window>)`,
  )
  const child = spawn('nsh', ['test', 'App.tsx', '--target', 'macos', '--headless'], {
    cwd: home,
    stdio: ['pipe', 'inherit', 'inherit'],
    timeout: 55000,
  })
  try {
    child.stdin.end(`
const chat=${JSON.stringify(chat)}
const design=${JSON.stringify(design)}
const question=design?'帮我做一个配送联算工具':'给我配送联算表单'
if(chat){
  await app.waitFor('id:message')
  await app.waitFor(design?'运费试算':'配送联算')
  await app.type('id:message',question)
  await app.press('id:send')
}else{
  await app.waitFor('配送联算')
  await app.press('配送联算')
}
await app.waitFor('id:choice-sku')
if(app.shows('运费 2000 分，预计 1 天'))throw Error('Unexpected eager result')
if(design){
 await app.waitFor('确认试算')
 await app.press('id:chat-review')
 await app.waitUntil(()=>app.texts().some(value=>value.indexOf('0.001')>=0))
 await app.press('id:chat-review')
}
async function select(key,label,other){
  await app.waitFor('id:choice-'+key)
  // The selected label also appears on the trigger. Only the new value identifies a menu item.
  await app.wait(240)
  for(let attempt=0;attempt<3;attempt++){
    if(!app.texts().includes(label))await app.press('id:choice-'+key)
    await app.wait(200)
    if(!app.texts().includes(label))continue
    await app.press(label)
    await app.wait(400)
    if(app.texts().includes(label)&&!app.texts().includes(other))return
  }
  throw Error('Selection failed: '+key+'='+label)
}
await select('sku','A','B')
await select('speed','加急','标准')
await select('insured','否','是')
const run=chat?'id:chat-query':'执行读取'
await app.press(run)
await app.waitFor('运费 2000 分，预计 1 天')
await app.waitFor('包裹总重（公斤）')
if(!design){
  await select('sku','B','A')
  if(app.shows('运费 2000 分，预计 1 天'))throw Error('Stale result')
  await app.press(run)
  await app.waitFor('运费 2300 分，预计 1 天')
}
const out=${JSON.stringify(process.env.NSH_EVIDENCE ?? '')}
if(out){await app.wait(350);await app.screenshot(out+(chat?'/chat-appkit.png':'/linked-appkit.png'))}
if(chat){
  if(design){
    await app.type('id:message','隐藏重量，把配送方式放到最前')
    await app.press('id:send')
    await app.waitFor('配送联算简版')
    await app.waitFor('确认试算')
    await select('speed','标准','加急')
    await select('sku','A','B')
    await select('insured','是','否')
    await app.press(run)
    await app.waitFor('运费 1600 分，预计 3 天')
    if(out){await app.wait(350);await app.screenshot(out+'/design-edit.png')}
  }
  await app.press('id:chat-save')
  await app.waitFor('打开副本 1')
  await app.press('id:chat-save')
  await app.waitFor('副本 1')
  await app.waitFor('执行读取')
  if(app.shows('运费 2300 分，预计 1 天')||app.shows('运费 1600 分，预计 3 天'))throw Error('Copied live data')
  await select('sku','A','B')
  await select('speed','标准','加急')
  await select('insured','是','否')
  await app.press('执行读取')
  await app.waitFor('运费 1600 分，预计 3 天')
  if(out){await app.wait(350);await app.screenshot(out+'/copy-appkit.png')}
  await app.press('id:new')
  await app.waitUntil(()=>!app.shows('id:chat-query'))
  await app.press(question)
  await app.waitFor(design?'运费 1600 分，预计 3 天':'运费 2300 分，预计 1 天')
  if(app.shows('id:chat-query')||app.shows('id:choice-sku'))throw Error('History reactivated')
  if(out){await app.wait(350);await app.screenshot(out+'/history-appkit.png')}
}
`)
    const [code] = await once(child, 'exit')
    if (code !== 0) throw Error('AppKit test failed')
    console.log(
      design
        ? 'OK AppKit preview, review, trial, edited form, save, independent copy and history'
        : 'OK AppKit two selections, stale result cleared, 2000 and 2300 fen',
    )
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM')
  }
}

if (import.meta.main)
  await installed(async ({ ctx, home }) => {
    const auth = pairing()
    const pages = servePages(auth)
    const server = createServer((req, res) => pages(req, res))
    try {
      server.listen(0, 'localhost')
      await once(server, 'listening')
      const { port } = server.address()
      const directory = join(homedir(), '.cache', 'cordis-ui-native')
      const roles = ['progress', 'operator', 'workspace', 'desktop', 'reader']
      if (
        existsSync(join(directory, 'nsh', String(port))) ||
        roles.some(role => existsSync(join(directory, 'semantic-' + port + '-' + role)))
      )
        throw Error('Credential already exists')
      await ctx.plugin(semanticTransport(server, { pairing: auth }))
      console.log('http://localhost:' + port + '/semantic/studio/')
      if (values.macos) await macos(home, port)
      else {
        console.log('NATIVE_PORT=' + port + ' node apps/native/semantic-client.mjs pair <code>')
        await new Promise(done => {
          for (const sig of ['SIGHUP', 'SIGINT', 'SIGTERM']) process.on(sig, done)
        })
      }
    } finally {
      server.close()
    }
  }, review)
