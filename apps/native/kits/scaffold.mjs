import { mkdirSync, writeFileSync } from 'node:fs'
import { join, basename } from 'node:path'
import { packageName, bundleFiles } from './archive.mjs'

export function init(dir) {
  const name = packageName.parse(basename(dir))
  const namespace = 'plugin.' + name.slice(8)
  const manifest = {
    name,
    version: '1.0.0',
    type: 'module',
    description: 'Independent workshop counter',
    engines: { dsh: '>=0.3.0-rc.4 <0.4.0' },
    dsh: {
      bundle: { patch: './cordis.patch.yml' },
      native: {
        api: 1,
        host: 'host.mjs',
        web: 'web.mjs',
        permissions: ['studio.read', 'studio.write', 'nsh.read', 'nsh.write', 'preview', 'web'],
      },
    },
  }
  mkdirSync(dir)
  for (const [path, body] of Object.entries(bundleFiles(manifest))) writeFileSync(join(dir, path), body)
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  writeFileSync(
    join(dir, 'host.mjs'),
    `// No SDK installation needed. The application supplies its own Cordis and Semantic services.
export function createExtension({ publishSemantic }) {
  let count = 0, revision = 0, refresh
  const common = { protocol: 1, version: 1, visible: () => true }
  const state = {
    ...common, id: '${namespace}.count', title: '工作计数器',
    contract: { implements: ['${namespace}.counter.v1'] },
    read: () => ({ count, revision }),
  }
  const add = {
    ...common, id: '${namespace}.add', title: '增加计数', guarded: true,
    contract: {
      implements: ['action'], target: state.id,
      input: { type: 'object', additionalProperties: false, required: ['amount', 'revision'],
        properties: { amount: { type: 'integer', title: '数量', minimum: 1, maximum: 100 },
          revision: { type: 'integer' } } },
    },
    invoke(input, signal, resolve, operation) {
      if (!input || Object.keys(input).length !== 2 || !Number.isSafeInteger(input.amount) ||
          input.amount < 1 || input.amount > 100) return { ok: false, error: 'invalid' }
      if (input.revision !== revision) return { ok: false, error: 'conflict' }
      operation.commit(() => {
        count += input.amount
        revision++
        refresh('snapshot')
      })
      return { ok: true, data: { revision } }
    },
  }
  const extensions = [state, add]
  return {
    extensions, clients: { studio: extensions, nsh: extensions, preview: [state] },
    plugin: {
      name: '${name}', inject: ['semanticActions'],
      apply(ctx) {
        refresh = publishSemantic(ctx, state)
        publishSemantic(ctx, add)
      },
    },
  }
}
`,
  )
  writeFileSync(
    join(dir, 'web.mjs'),
    `export default {
  id: '${namespace}.large', title: '大号读数', trait: '${namespace}.counter.v1', kind: 'snapshot',
  render(root, { count }) {
    const output = document.createElement('output')
    output.style.cssText = 'display:block;font:600 58px system-ui;color:#3269ce;text-align:center'
    output.textContent = String(count)
    root.append(output)
  },
}
`,
  )
  writeFileSync(
    join(dir, 'README.md'),
    `# ${name}

Run these commands from the Native fork. Replace DIR and FILE with the absolute source directory and the resulting archive.

    pnpm native:kit pack DIR
    pnpm native:kit inspect FILE
    pnpm native:kit install FILE --trust-local --profile demo
    pnpm native:kit enable ${name} --grant studio.read,studio.write,nsh.read,nsh.write,web --profile demo
    pnpm native --profile demo

The counter is in memory. Its state resets when the business plugin restarts. Only ship reviewed, self-contained ES modules. No client receives install authority.
`,
  )
  return { name, dir }
}
