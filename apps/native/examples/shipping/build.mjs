import {
  cpSync,
  existsSync,
  realpathSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'
import { WorkspaceTypertGenerator, writePackageArtifacts } from '@deepseek-ai/dsh-typert-generator'

// Compile the ordinary package with DSH's generator in a separate, single-package workspace.
export function buildShipping(output) {
  return buildExample(output, import.meta.dirname)
}

export function buildExample(output, source) {
  const { name } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'typert-example-')))
  const root = resolve(import.meta.dirname, '../../../..')
  const dir = join(workspace, 'packages', 'sample')
  const json = (path, value) => writeFileSync(path, JSON.stringify(value))
  try {
    mkdirSync(dir, { recursive: true })
    for (const file of ['src', 'package.json', 'cordis.patch.yml'])
      cpSync(join(source, file), join(dir, file), { recursive: true })
    json(join(workspace, 'package.json'), { name: 'typert-example', private: true, type: 'module' })
    const protocol = join(workspace, 'packages', 'protocol')
    cpSync(resolve(root, 'packages/typert/protocol/lib/types'), join(protocol, 'src'), {
      recursive: true,
    })
    json(join(protocol, 'package.json'), {
      name: '@deepseek-ai/dsh-typert-protocol',
      type: 'module',
      exports: {},
    })
    json(join(protocol, 'tsconfig.json'), {
      compilerOptions: { composite: true, skipLibCheck: true },
      include: ['src'],
    })
    json(join(workspace, 'tsconfig.host.json'), {
      extends: './packages/sample/tsconfig.json',
      include: [],
      files: [],
      references: [{ path: './packages/protocol' }, { path: './packages/sample' }],
    })
    json(join(dir, 'tsconfig.json'), {
      compilerOptions: {
        target: 'ES2024',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        skipLibCheck: true,
        strict: true,
        composite: true,
        rootDir: 'src',
        outDir: 'lib/types',
        declaration: true,
        emitDeclarationOnly: true,
        paths: {
          '@deepseek-ai/cordis': [resolve(root, 'vendor/cordis/lib/types/index.d.ts')],
          '@deepseek-ai/dsh-typert-protocol': [join(protocol, 'src', 'index.d.ts')],
        },
      },
      include: ['src'],
    })
    const generator = new WorkspaceTypertGenerator(workspace)
    const [artifact] = generator.generate([name], ['host'])
    if (!artifact?.remote) throw Error('Missing generated remote')
    const lib = join(dir, 'lib')
    writePackageArtifacts(dir, [artifact])
    const js = ts.transpileModule(readFileSync(join(dir, 'src/index.ts'), 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText
    writeFileSync(join(lib, 'index.js'), js)
    const types = join(dir, 'src/types.ts')
    if (existsSync(types)) {
      const source = readFileSync(types, 'utf8')
      mkdirSync(join(lib, 'types'), { recursive: true })
      writeFileSync(
        join(lib, 'types/types.js'),
        ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText,
      )
      writeFileSync(
        join(lib, 'types/types.d.ts'),
        ts.transpileDeclaration(source, { compilerOptions: { declaration: true }, fileName: types })
          .outputText,
      )
    }
    mkdirSync(output, { recursive: true })
    const file = execFileSync(
      'npm',
      ['pack', '--silent', '--offline', '--ignore-scripts', '--pack-destination', resolve(output)],
      { cwd: dir, encoding: 'utf8' },
    ).trim()
    return resolve(output, file)
  } finally {
    rmSync(workspace, { recursive: true, force: true })
  }
}
if (import.meta.main)
  console.log(buildShipping(process.argv[2] ?? resolve('apps/native/.state/archives')))
