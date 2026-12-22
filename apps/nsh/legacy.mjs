// One-time compatibility for the pre-NSH local Studio demo. Link only the
// existing desktop credential, never the workspace or administrator file.
import { lstatSync, mkdirSync, linkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
const base = join(homedir(), '.cache', 'cordis-ui-native')
const src = join(base, 'semantic-5198-desktop')
const dir = join(base, 'nsh')
mkdirSync(dir, { mode: 0o700, recursive: true })
for (const path of [base, dir, src]) {
  const stat = lstatSync(path)
  if (
    stat.uid !== process.getuid() ||
    stat.isSymbolicLink() ||
    (path !== base && stat.mode & 0o077) ||
    (path === src ? !stat.isFile() || stat.size !== 36 : !stat.isDirectory())
  )
    throw Error('Unexpected credential location')
}
linkSync(src, join(dir, 'legacy-5198'))
