import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveProfileDir } from '@deepseek-ai/dsh-app-boot'
import { withFileLock } from '@deepseek-ai/dsh-atomic-write'
import { inspect, pack, readFile } from './archive.mjs'
import { schema } from './manager.mjs'

// Clone just the reviewed packages. Never reuse a writable config or session tree.
export async function migrate(source, name, home) {
  const base = resolve(home ?? fileURLToPath(new URL('../.state/', import.meta.url)))
  const dir = resolveProfileDir(source, base)
  const target = resolveProfileDir(name, base)
  if (!existsSync(join(dir, 'native-kits.json')) || existsSync(target))
    throw Error('Choose an existing source and a new destination profile')
  return withFileLock(
    join(dir, '.native-host'),
    async () => {
      if (existsSync(join(dir, 'native-kits/pending.json'))) throw Error('Unfinished legacy transaction')
      const state = schema.parse(JSON.parse(readFileSync(join(dir, 'native-kits.json'), 'utf8')))
      if (state.version !== 1) throw Error('This profile already uses DSH bundle selection')
      const work = mkdtempSync(join(tmpdir(), 'native-migrate-'))
      let app
      try {
        const archives = []
        for (const [id, row] of Object.entries(state.packages)) {
          const item = inspect(readFile(join(dir, 'native-kits', row.digest + '.tgz')))
          if (item.digest !== row.digest || item.meta.name !== id || !item.legacy)
            throw Error('Unverified legacy package ' + id)
          const cwd = join(work, id)
          mkdirSync(cwd)
          for (const [file, body] of item.files)
            if (file !== 'cordis.patch.yml') writeFileSync(join(cwd, file), body)
          archives.push(pack(cwd))
        }
        const { createNative } = await import('../main.mjs')
        mkdirSync(target)
        app = await createNative({ home: base, name, manage: true })
        const kit = app.ctx.get('nativeKits')
        for (const { meta, digest, output } of archives) {
          await kit.change({
            operation: 'install',
            file: output,
            digest,
            grants: state.packages[meta.name].grants,
          })
        }
        const remaining = new Set(archives.filter(a => state.packages[a.meta.name].enabled))
        while (remaining.size) {
          const count = remaining.size
          for (const item of remaining) {
            if ([...remaining].some(other => item.meta.dsh.native.requires?.[other.meta.name])) continue
            await kit.change({ operation: 'enable', name: item.meta.name })
            remaining.delete(item)
          }
          if (remaining.size === count) throw Error('Circular dependencies')
        }
        return await kit.change({ operation: 'list' })
      } finally {
        await app?.stop()
        rmSync(work, { recursive: true, force: true })
      }
    },
    { waitMs: 0 },
  )
}
