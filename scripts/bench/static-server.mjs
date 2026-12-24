// Serves a production build with an SPA fallback, like a static host.
// Hashed assets and fonts are cached as immutable; HTML is always revalidated.
import http from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import path from 'node:path'

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon',
}

export function startStaticServer({ dir, port = 4317 }) {
  const root = path.resolve(dir)
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname === '/__bench/blank') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end('<!doctype html><title>bench</title>')
      return
    }
    let file = path.join(root, decodeURIComponent(url.pathname))
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return }
    let stat = null
    try { stat = statSync(file) } catch { stat = null }
    if (!stat || stat.isDirectory()) {
      if (path.extname(url.pathname)) { res.writeHead(404); res.end(); return }
      file = path.join(root, 'index.html')
    }
    const immutable = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/')
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    })
    createReadStream(file).pipe(res)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${port}`,
      close: () => new Promise(done => server.close(() => done())),
    }))
  })
}
