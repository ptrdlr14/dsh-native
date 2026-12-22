// Dedicated NSH desktop and one isolated Native Profile. No daemon is left on exit.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devRoot, prepare, spatial } from './extension-build.mjs'
import { createNative } from '../native/main.mjs'
import { semanticTransport } from '../native/semantic/transport.mjs'
import { rendererFiles, servePages } from '../native/semantic/pages.mjs'
import { pairing } from '../native/semantic/pairing.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const test = process.argv.includes('--test')
const readOnly = process.argv.includes('--read-only')
const home = test
  ? mkdtempSync(join(tmpdir(), 'nsh-robot-'))
  : resolve(root, '../native/.state/robot-lab')
const plain = process.argv.includes('--plain')
const dual = process.argv.includes('--dual')
const work = mkdtempSync(join(tmpdir(), 'nsh-lab-'))
const entry = join(test ? root : join(work, 'host'), 'Integration-' + randomUUID() + '.tsx')
const auth = pairing()
const server = createServer(
  servePages(auth, rendererFiles(plain ? [] : [resolve(root, '../web-extensions/lerobot.mjs')])),
)
let app, child
try {
  if (!test) prepare(work, devRoot(work) + '.pub')
  app = await createNative({
    home,
    name: 'robot-sim',
    extensions: [
      resolve(root, '../native/examples/dsh-plugin-lerobot', readOnly ? 'read-only.mjs' : 'index.mjs'),
      ...(dual
        ? [
            resolve(
              root,
              '../native/examples/dsh-plugin-lerobot',
              readOnly ? 'second-read-only.mjs' : 'second.mjs',
            ),
          ]
        : []),
    ],
  })
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const directory = join(homedir(), '.cache', 'cordis-ui-native')
  const paths = ['operator', 'progress', 'workspace', 'desktop', 'reader'].map(role =>
    join(directory, 'semantic-' + port + '-' + role),
  )
  if (paths.some(path => existsSync(path)) || existsSync(join(directory, 'nsh', String(port))))
    throw Error('Credential already exists')
  await app.ctx.plugin(semanticTransport(server, { pairing: auth }))
  const url = 'http://localhost:' + port + '/semantic/studio/'
  if (test) {
    for (const page of ['', 'instruments.mjs', 'views.mjs']) {
      const response = await fetch(url + page)
      if (!response.ok || !(await response.text()).length) throw Error('Missing Web asset ' + page)
    }
  } else console.log('Web 工作台  ' + url)
  writeFileSync(
    entry,
    `import {mount} from 'nsh'
import {Window} from 'nsh/desktop'
import {Shell} from './src/Shell'
${test && !plain ? "import activate from '../nsh-extensions/lerobot/RobotLab'" : ''}
mount(()=><Window id="main" title="Cordis · 机械臂实验室" defaultSize={{width:1280,height:874}} minSize={{width:800,height:620}}><Shell port={${port}} initial="plugin.lerobot.arm" ${test && !plain ? 'activate={activate}' : ''} preferences/></Window>)`,
    { flag: 'wx' },
  )
  const out = test && process.env.NSH_EVIDENCE ? resolve(process.env.NSH_EVIDENCE) : undefined
  if (out) mkdirSync(out, { recursive: true })
  const args = test
    ? ['test', entry, '--target', 'macos', '--headless']
    : ['run', entry, '--target', 'macos', '--release', ...(plain ? [] : ['--extension', spatial])]
  child = spawn('nsh', args, {
    cwd: test ? root : join(work, 'host'),
    stdio: test ? ['pipe', 'inherit', 'inherit'] : 'inherit',
    timeout: test ? 60000 : 0,
  })
  const finish = () => {
    if (child.exitCode === null) child.kill('SIGTERM')
  }
  process.once('SIGINT', finish)
  process.once('SIGTERM', finish)
  if (test)
    child.stdin.end(
      plain && dual && !readOnly
        ? `
    const click=async id=>app.press('id:'+id)
    const shot=async name=>{const out=${JSON.stringify(out)};if(out){await app.wait(300);await app.screenshot(out+'/'+name+'.png')}}
    await app.setColorScheme('light')
    await app.waitFor('id:preset-plugin.lerobot.arm-grip')
    await click('preset-plugin.lerobot.arm-grip')
    await app.waitFor('10%')
    await app.wait(320)
    await click('insert-root-')
    await app.press('插入 机械臂实验室 · second 副本')
    await app.waitFor('id:preset-plugin.lerobot.arm.second-lift')
    await app.waitFor('70%')
    await click('preset-plugin.lerobot.arm.second-lift')
    await app.waitFor('12%')
    await app.waitFor('10%')
    await click('edit-root-p4-p0')
    await app.press('移除此项')
    await app.waitUntil(()=>!app.shows('id:edit-root-p4-p0'))
    await app.waitFor('id:edit-root-p0')
    await click('edit-root-p4')
    await app.press('复制到本层')
    await app.waitFor('id:edit-root-p5-p1')
    await click('edit-root-p4-p1')
    await app.press('移除此项')
    await app.waitUntil(()=>!app.shows('id:edit-root-p4-p1'))
    await app.waitFor('id:edit-root-p5-p1')
    await shot('nested')
    await click('robot-second')
    await app.waitFor('12%')
    await app.waitFor('id:edit-root-p0')
    await click('robot')
    await app.waitFor('id:edit-root-p5-p1')
    await app.waitFor('10%')
    await app.waitFor('12%')
    `
        : plain
          ? `
    await app.waitFor("关节读数")
    await app.waitFor("70%")
    if(app.shows('id:arm'))throw Error('Unexpected renderer')
    `
          : readOnly
            ? `
      await app.waitFor('只读')
      await app.waitFor('70%')
      await app.waitFor('id:arm')
      if(app.shows('id:capture')||app.shows('id:play'))throw Error('Unexpected controls')
      await app.drag('id:joint-shoulder_pan',{x:38})
      await app.wait(150)
      if(app.texts().filter(t=>t==='0°').length!==2)throw Error('Read-only changed the arm')
      const out=${JSON.stringify(out)}
      if(out)await app.screenshot(out+'/read-only.png')
    `
            : `
  const shot=async name=>{const folder=${JSON.stringify(out)};if(folder){await app.wait(310);await app.screenshot(folder+'/'+name+'.png')}}
  const click=async id=>app.press('id:'+id)
  await app.setColorScheme('light')
  await app.waitFor("id:arm")
  await app.waitFor("70%")
  await app.wait(300)
  await shot("home")
  await click("control-lease")
  await app.waitFor("释放控制权")
  await click("control-lease")
  await app.waitFor("独占控制 30 秒")
  await click('copies')
  await app.press('复制当前布局')
  await app.waitFor('副本 1')
  await click('panel-options')
  await app.press('隐藏关节控制')
  await app.waitUntil(()=>!app.shows('id:joint-shoulder_pan'))
  await shot('local-copy')
  await click('renderer')
  await app.press('基础数据')
  await app.waitFor('sequence')
  await app.waitUntil(()=>!app.shows('id:arm'))
  await click('copies')
  await app.press('切换到默认布局')
  await app.waitFor('id:joint-shoulder_pan')
  await click('copies')
  await app.press('切换到副本 1')
  await app.waitFor('sequence')
  await app.waitUntil(()=>!app.shows('id:joint-shoulder_pan'))
  await click('copies')
  await app.press('删除当前副本')
  await app.waitFor('id:joint-shoulder_pan')
  await app.drag('id:joint-shoulder_pan',{x:38})
  await app.waitUntil(()=>!app.shows("105°") || app.texts().filter(v=>v==="0°").length===1)
  await click("exit-robot")
  await click("robot")
  await app.waitFor("id:arm")
  await app.waitUntil(()=>app.texts().filter(v=>v==="0°").length===1)
  await click("pose-home")
  await app.waitUntil(()=>app.texts().filter(v=>v==="0°").length===2)
  await click("more-gripper")
  await app.waitFor("75%")
  await click("capture")
  await app.waitFor("1 / 24")
  await click("pose-reach")
  await app.waitFor("95%")
  await click("capture")
  await app.waitFor("2 / 24")
  await click("pose-grip")
  await app.waitFor("10%")
  await click("capture")
  await app.waitFor("3 / 24")
  await click("frame-0")
  await app.waitFor("75%")
  await shot("poses")
  await click("play")
  await app.waitFor("停止回放")
  await app.wait(420)
  await click("stop-motion")
  await app.waitFor("回放")
  await click("play")
  await app.waitFor("停止回放")
  await app.waitFor("回放",{timeout:8000})
  await app.waitFor("10%")
  await click("projection")
  await app.press("侧视图")
  await app.setColorScheme("dark")
  await shot("dark")
  await app.press("移除姿态 3")
  await app.waitFor("2 / 24")
  await click("projection")
  await app.press("俯视图")
  await app.setViewport(890,710)
  await app.waitFor("id:arm")
  await shot("compact")
  await click("exit-robot")
  await app.waitFor("探索未至之境")
  await app.paste("id:message",{text:"/compose 打开机械臂实验室"})
  await app.submit("id:message")
  await app.waitFor("2 / 24")
  await click("exit-robot")
  await app.type("id:message","/")
  await app.press("text:机械臂实验室 >> nth=1")
  await app.waitFor("2 / 24")
  `,
    )
  const [code, signal] = await once(child, 'exit')
  if (code !== 0 && signal !== 'SIGINT') throw Error('NSH client ended: ' + (signal ?? code))
} finally {
  rmSync(entry, { force: true })
  server.close()
  await app?.stop()
  rmSync(work, { recursive: true, force: true })
  if (test) rmSync(home, { recursive: true, force: true })
}
