import { readFileSync } from 'node:fs'
export const pages = new Map([
  ['/native-controls.mjs', '../native-controls.mjs'],
  ['/semantic/', 'observer.html'],
  ['/semantic/workspace/', 'workspace.html'],
  ['/semantic/workspace/actions.mjs', 'actions.mjs'],
  ['/semantic/workspace/resources.mjs', 'resources.mjs'],
  ['/semantic/board/', 'board.html'],
  ['/semantic/mobile/', 'mobile.html'],
  ['/semantic/mobile/reader.mjs', 'reader.mjs'],
  ['/semantic/studio/', 'studio.html'],
  ['/semantic/studio/read-values.js', '../../../packages/interaction/semantic-actions/lib/types/read-values.js'],
  ['/semantic/studio/ports.js', '../../../packages/interaction/semantic-actions/lib/types/ports.js'],
  ['/semantic/studio/views.mjs', '../../../packages/interaction/semantic-actions/lib/types/views.js'],
  ...[
    'studio',
    'studio-model',
    'presentation',
    'instruments',
    'live-panels',
    'layout-tree',
    'flow',
    'selection',
    'navigator',
    'detail',
    'statistics',
    'kanban',
    'calendar',
    'elements',
  ].map(name => ['/semantic/studio/' + name + '.mjs', name + '.mjs']),
  ['/semantic/board/board.mjs', 'board.mjs'],
])

// Only the local launcher selects executable modules. Browser requests never become paths.
export function rendererFiles(paths = []) {
  const files = new Map()
  for (const path of paths)
    files.set('/semantic/studio/local-' + files.size + '.mjs', readFileSync(path))
  const sources = [...files.keys()].map(url => '()=>import(' + JSON.stringify(url) + ')')
  files.set('/semantic/studio/installed.mjs', 'export default [' + sources.join(',') + ']')
  return files
}
export function servePages(auth, modules = rendererFiles(), kits = new Map()) {
  return (
    req,
    res,
    next = () => {
      res.writeHead(404)
      res.end()
    },
  ) => {
    const route = req.url.split('?')[0]
    if (req.method === 'GET' && (modules.has(route) || kits.has(route))) {
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
      })
      res.end(modules.get(route) ?? kits.get(route))
      return
    }
    if (req.method !== 'GET' || !pages.has(route)) return next()
    if (route !== '/semantic/' && route.endsWith('/')) auth.prepare(req, res)
    res.writeHead(200, {
      'Content-Type': /\.m?js$/.test(route)
        ? 'text/javascript; charset=utf-8'
        : 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': route === '/semantic/studio/' ? 'SAMEORIGIN' : 'DENY',
    })
    res.end(readFileSync(new URL('./' + pages.get(route), import.meta.url)))
  }
}
