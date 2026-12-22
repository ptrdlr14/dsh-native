// Direct dependencies only. Dynamic loader names are inventoried separately.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const paths = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'apps/native'],
  { encoding: 'utf8' },
)
  .trim()
  .split('\n')
  .sort()
const files = paths.map((path) => {
  const body = readFileSync(path, 'utf8')
  const edges = []
  const scan = (source, offset = 0) => {
    const code = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
    function visit(n) {
      const target =
        ts.isImportDeclaration(n) || ts.isExportDeclaration(n)
          ? n.moduleSpecifier
          : ts.isCallExpression(n) && ['import', 'source'].includes(n.expression.getText(code))
            ? n.arguments[0]
            : undefined
      if (
        target &&
        (!ts.isCallExpression(n) ||
          n.expression.getText(code) !== 'source' ||
          source.includes("from './bridge.mjs'"))
      ) {
        const kind = ts.isCallExpression(n) ? n.expression.getText(code) : 'static'
        const line = offset + code.getLineAndCharacterOfPosition(n.getStart(code)).line + 1
        edges.push({ kind, line, target: ts.isStringLiteral(target) ? target.text : '<computed>' })
      }
      ts.forEachChild(n, visit)
    }
    visit(code)
  }
  if (path.endsWith('.mjs')) scan(body)
  if (path.endsWith('.html'))
    for (const tag of body.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      const line = body.slice(0, tag.index).split('\n').length
      const src = /src="([^"]+)"/.exec(tag[1])?.[1]
      if (src) edges.push({ kind: 'script', line, target: src })
      else scan(tag[2], line - 1)
    }
  return {
    file: path.slice(12),
    lines: body.trimEnd().split('\n').length,
    sha256: createHash('sha256').update(body).digest('hex'),
    edges,
  }
})
console.log(
  JSON.stringify({ count: files.length, lines: files.reduce((n, f) => n + f.lines, 0), files }, null, 2),
)
