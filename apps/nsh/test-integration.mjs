// The model and Profile are disposable. The test drives the real macOS NSH backend offscreen.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('.', import.meta.url))
const home = mkdtempSync(join(tmpdir(), 'nsh-isolated-'))
const entry = join(root, 'Integration-' + randomUUID() + '.tsx')
const server = createServer()
let calls = 0,
  app
const gateway = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const { messages, model } = JSON.parse(raw)
  calls++
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const chunk = (delta, finish_reason = null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-demo',
          model,
          created: 1,
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    )
  chunk({ role: 'assistant' })
  if (JSON.stringify(messages.filter(m => m.role === 'user').at(-1)).includes('HOLD')) return
  chunk({ content: '连接成功。可以开始了。' })
  chunk({}, 'stop')
  res.end('data: [DONE]\n\n')
})
try {
  gateway.listen(0, '127.0.0.1')
  await once(gateway, 'listening')
  process.env.MAGPIE_TARGET = 'http://127.0.0.1:' + gateway.address().port
  process.env.MAGPIE_API_KEY = randomUUID()
  const { createNative } = await import('../native/main.mjs')
  const { semanticTransport } = await import('../native/semantic/transport.mjs')
  app = await createNative({ home, name: 'isolated' })
  server.listen(0, 'localhost')
  await once(server, 'listening')
  const port = server.address().port
  const dir = join(homedir(), '.cache', 'cordis-ui-native')
  for (const role of ['workspace', 'progress', 'operator', 'desktop', 'reader'])
    assert.ok(!existsSync(join(dir, 'semantic-' + port + '-' + role)))
  assert.ok(!existsSync(join(dir, 'nsh', String(port))))
  await app.ctx.plugin(semanticTransport(server))
  const { connectSemantic } = await import('../native/semantic-client.mjs')
  const peer = await connectSemantic({
    port,
    token: readFileSync(join(dir, 'nsh', String(port)), 'utf8'),
  })
  assert.equal(peer.role, 'nsh')
  const entries = (await peer.request('discover')).data.entries
  assert.ok(entries.some(e => e.id === 'settings.provider'))
  assert.ok(
    !entries.some(e =>
      ['composer.decide', 'conversation.focus', 'conversation.select', 'task-layout.save'].includes(
        e.id,
      ),
    ),
  )
  assert.ok(!(await peer.request('inspect')).ok)
  peer.close()
  writeFileSync(
    entry,
    `import {mount} from "nsh"
import {Window} from "nsh/desktop"
import {Shell} from "./src/Shell"
mount(()=><Window id="main" title="NSH Test" defaultSize={{width:1280,height:874}}><Shell port={${port}} welcome/></Window>)`,
    { flag: 'wx' },
  )
  const out = process.env.NSH_EVIDENCE ? resolve(process.env.NSH_EVIDENCE) : undefined
  if (out) mkdirSync(out, { recursive: true })
  const child = spawn('nsh', ['test', entry, '--target', 'macos', '--headless'], {
    cwd: root,
    stdio: ['pipe', 'inherit', 'inherit'],
    timeout: 65000,
  })
  child.stdin.end(`
 const click=id=>app.press("id:"+id)
 const capture=async name=>{const folder=${JSON.stringify(out)};if(folder){await app.wait(300);await app.screenshot(folder+"/assets-"+name+".png")}}
 await app.setColorScheme("light")
 await app.waitUntil(()=>!app.shows("id:offline"))
 await app.waitFor("id:welcome-add")
 await capture("welcome")
 await click("welcome-add")
 await app.waitFor("id:provider-add")
 await click("dismiss")
 await app.waitUntil(()=>!app.shows("id:dismiss"))
 await capture("connected")
 await click("model-picker")
 await app.waitFor("暂无可用模型")
 await app.press("模型设置")
 await app.waitFor("id:provider-add")
 await click("provider-add")
 await capture("provider")
 await click("provider-save")
 await app.waitFor("selfhost/qwen")
 await app.waitFor("id:provider-add")
 await click("dismiss")
 await app.waitFor("id:model-choice")
 await click("model-choice")
 await app.press("selfhost/qwen")
 if (app.shows("id:robot")) throw Error("Unpublished capability")
 await app.paste("id:message",{text:"/compose 打开机械臂实验室"})
 await click("send")
 await app.waitFor("当前宿主未启用机械臂模拟器。请在仓库根目录运行 pnpm run robot:lab。")
 await app.clear("id:message")
 await app.paste("id:message",{text:"/compose 创建工作台"})
 await app.submit("id:message")
 await app.waitFor("创建或编辑组合请在配对的 /semantic/workspace/ 中使用 /compose。输入已保留。")
 if(app.value("id:message")!=="/compose 创建工作台")throw Error("lost command draft")
 await app.clear("id:message")
 await click("folders")
 await app.type("id:folder-name","物流")
 await click("folder-add")
 await app.waitFor("物流")
 await app.type("id:message","你好，检查本地连接")
 await click("send")
 await app.waitUntil(()=>app.texts().some(t=>t.includes("连接成功")))
 await app.waitUntil(()=>app.value("id:message")==="")
 await capture("chat")
 await click("tools")
 await app.waitFor("会话目标")
 await app.type("id:objective","完成项目验收")
 await app.press("创建目标")
 await app.waitFor("完成项目验收")
 await app.press("暂停")
 await app.waitFor("恢复")
 await capture("goal")
 await app.press("恢复")
 await app.waitFor("暂停")
 await app.press("完成")
 await click("close-tools")
 await app.type("id:message","HOLD")
 await app.submit("id:message")
 await app.waitFor("id:stop")
 await app.wait(210)
 await click("stop")
 await app.waitUntil(()=>app.texts().some(t=>t.includes("已停止")))
 await app.press("label:会话选项 · 你好，检查本地连接")
 await app.press("归档会话")
 await app.waitUntil(()=>!app.shows("label:会话选项 · 你好，检查本地连接"))
 await click("filters")
 await app.press("仅显示已归档")
 await app.waitFor("label:会话选项 · 你好，检查本地连接")
 await app.press("label:会话选项 · 你好，检查本地连接")
 await app.press("取消归档")
 await app.waitFor("还没有已归档的会话")
 await click("filters")
 await app.press("隐藏已归档")
 await click("new")
 await app.type("id:message","新会话的未发送内容")
 await app.press("label:你好，检查本地连接")
 await app.waitUntil(()=>app.value("id:message")==="HOLD")
 await app.waitFor('已停止生成')
 await app.wait(300)
 await click("more")
 await app.waitFor("连接设置")
 await app.press("连接设置")
 await click("reconnect")
 await app.waitFor("已连接 · localhost:"+${port})
 await click("dismiss")
 await app.waitUntil(()=>app.value("id:message")==="HOLD")
 await app.waitFor("你好，检查本地连接")
 await click("new")
 await app.waitUntil(()=>app.value("id:message")==="新会话的未发送内容")
 await app.clear("id:message")
 await app.waitUntil(()=>app.value("id:message")==="")
 await app.wait(300)
 await app.type("id:message","@")
 await app.waitUntil(()=>app.value("id:message")==="@")
 await app.waitFor("会话标题")
 await app.keyboard.press("enter")
 await app.waitUntil(()=>app.value("id:message").trim()==="@你好，检查本地连接")
 await click("plugins")
 await app.waitFor("检查插件")
 await app.press("检查插件")
 await capture("plugins")
 await app.type("id:plugin-query","模型")
 await app.waitFor("模型提供商")
 if(app.shows("配置编辑器"))throw Error("plugin filter failed")
 await app.clear("id:plugin-query")
 await click("new")
 `)
  const [exit, signal] = await once(child, 'exit')
  assert.equal(exit, 0, signal ?? 'NSH integration failed')
  assert.equal(calls, 2)
  assert.equal(app.ctx.nativeSession.agent, undefined)
  console.log(
    'OK independent NSH session, host model configuration, reply, goal lifecycle, stop, drafts and plugins',
  )
} finally {
  await app?.stop()
  gateway.closeAllConnections()
  gateway.close()
  server.close()
  rmSync(entry, { force: true })
  rmSync(home, { recursive: true, force: true })
}
