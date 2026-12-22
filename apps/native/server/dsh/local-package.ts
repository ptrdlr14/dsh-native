import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { readProfilePatches, recomposeProfile } from '@deepseek-ai/dsh-app-boot'
import { library } from './library.ts'

const hashes = {
  'package.json': '779c290bbc361aab9979ac8ed493a129a252e1fda93551f0433fdf504a1b9dba',
  'index.js': '1285924d59ccc0293d32fbef0d4a251393539abf890f263872359eea2acd9b20',
  'cordis.patch.yml': '40fae71ef8353891e8f2365d673a319dc3fa47c2cc21f693a4a2a6e525214c6c',
}
const name = library.packageName,
  version = '1.0.0'

// Only package the three reviewed files into our private temporary directory.
// No index URL, shell command or package name comes from a renderer.
async function pack(home: string) {
  const cwd = join(home, 'reviewed-package')
  await mkdir(cwd, { recursive: true })
  for (const [file, hash] of Object.entries(hashes)) {
    const body = await readFile(new URL('../../examples/dsh-native-library/' + file, import.meta.url))
    if (createHash('sha256').update(body).digest('hex') !== hash)
      throw Error('Local bundle changed: ' + file)
    await writeFile(join(cwd, file), body)
  }
  await promisify(execFile)(
    'npm',
    ['pack', '--offline', '--ignore-scripts', '--silent', '--pack-destination', home],
    {
      cwd,
      timeout: 20000,
      env: { PATH: process.env.PATH, HOME: home },
    },
  )
  return join(home, name + '-' + version + '.tgz')
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    nativePackage: ReturnType<typeof createController>
  }
}
function createController(root: Context) {
  const profile = root.profileContext
  let pending: Promise<void> | undefined
  const manager = root.pluginManager
  const reload = async () => {
    await recomposeProfile(root, readProfilePatches('dsh', profile), 'dsh')
    await root.loader.await()
    for (const runtime of root.registry.values())
      if (runtime.name === library.name) for (const f of runtime.fibers) await f.await()
  }
  async function apply(install: boolean) {
    const check = (r: { application: string; error?: { code: string } }) => {
      if (!['applied', 'restart-required'].includes(r.application))
        throw Error('DSH: ' + (r.error?.code ?? r.application))
    }
    if (install) {
      check(
        await manager.installBundle(await pack(profile.home), {
          saveExact: true,
          expected: { name, version },
        }),
      )
      await reload()
      if (!root.nativeAdapters.describe(name).active) throw Error('Adapter is not active')
    } else {
      // Without HMR, DSH requires the provider to have actually stopped before pnpm removal.
      check(await manager.setBundleEnabled(name, false))
      await reload()
      if (root.get('nativeLibrary')) throw Error('Service is still bound')
      check(await manager.removeBundle(name))
      await reload()
    }
    const [bundle] = await manager.listBundles({ names: [name] })
    if (Boolean(bundle?.installed) !== install) throw Error('Unexpected profile state')
  }
  return {
    get busy() {
      return !!pending
    },
    async change(install: boolean) {
      if (pending) throw Error('Installation already in progress')
      pending = apply(install)
      try {
        await pending
      } finally {
        pending = undefined
      }
    },
    async settled() {
      await pending?.catch(() => {})
    },
  }
}
export async function installLocalController(root: Context) {
  await root.plugin({
    name: 'native-package',
    inject: ['pluginManager', 'loader', 'nativeAdapters', 'profileContext'],
    apply(c: Context) {
      const controller = createController(root)
      c.provide('nativePackage', controller)
      c.effect(() => () => controller.settled())
    },
  })
}
