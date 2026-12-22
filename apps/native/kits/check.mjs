import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { evaluatePluginCompatibility, pluginCompatibilityWarning } from '@deepseek-ai/dsh-app-boot'
import { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import { sourceFiles, readFile } from './archive.mjs'

export function check(dir) {
  const { meta, files } = sourceFiles(dir)
  const issue = evaluatePluginCompatibility(meta)
  if (issue) throw Error(pluginCompatibilityWarning(issue))
  for (const name of ['entry.mjs', 'cordis.patch.yml']) {
    if (!readFile(join(dir, name)).equals(files.get(name))) throw Error('Outdated Loader entry: ' + name)
  }
  const entries = parseEntryYaml(files.get('cordis.patch.yml').toString())
  const modules = []
  for (const [name, content] of files) {
    if (!name.endsWith('.mjs')) continue
    execFileSync(process.execPath, ['--input-type=module', '--check'], {
      input: content,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    modules.push(name)
  }
  return {
    name: meta.name,
    version: meta.version,
    entries: entries.flatMap(p => p.insert ?? []),
    modules,
    permissions: meta.dsh.native.permissions,
  }
}
