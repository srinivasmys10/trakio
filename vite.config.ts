import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { SNAPSHOT_BOOT_SCRIPT, THEME_BOOT_SCRIPT } from './src/lib/snapshotBoot.ts'
import {
  SERVICE_WORKER_FILE, buildServiceWorkerSource, getServiceWorkerPrecacheUrls,
} from './src/lib/offline/serviceWorkerSource.ts'

const projectRoot = path.dirname(fileURLToPath(import.meta.url))
const appVersion = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')).version as string

/** Self-hosted tesseract.js OCR assets, served from /ocr in dev and emitted on build. */
const OCR_ASSET_FILES: Record<string, string> = {
  'worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
  'core/tesseract-core-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
  'core/tesseract-core-lstm.wasm': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm',
  'core/tesseract-core-simd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'core/tesseract-core-simd-lstm.wasm': 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm',
  'core/tesseract-core-relaxedsimd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'core/tesseract-core-relaxedsimd-lstm.wasm': 'node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm',
  'lang/eng.traineddata.gz': 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
}

function ocrContentType(name: string): string {
  if (name.endsWith('.js')) return 'text/javascript; charset=utf-8'
  if (name.endsWith('.wasm')) return 'application/wasm'
  if (name.endsWith('.gz')) return 'application/gzip'
  return 'application/octet-stream'
}

function ocrAssets(): Plugin {
  const prefix = '/ocr/'
  const assetPath = (relative: string) => path.resolve(projectRoot, relative)
  return {
    name: 'trakio-ocr-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] ?? ''
        if (!url.startsWith(prefix)) {
          next()
          return
        }
        const name = decodeURIComponent(url.slice(prefix.length))
        const relative = OCR_ASSET_FILES[name]
        if (!relative) {
          next()
          return
        }
        const file = assetPath(relative)
        if (!existsSync(file)) {
          res.statusCode = 404
          res.end('OCR asset not found. Run npm install and try again.')
          return
        }
        res.setHeader('Content-Type', ocrContentType(name))
        res.setHeader('Content-Length', String(statSync(file).size))
        res.setHeader('Cache-Control', 'public, max-age=3600')
        if (req.method === 'HEAD') {
          res.statusCode = 200
          res.end()
          return
        }
        createReadStream(file).on('error', () => {
          if (!res.headersSent) {
            res.statusCode = 500
            res.end('Could not read OCR asset.')
          } else {
            res.destroy()
          }
        }).pipe(res)
      })
    },
    generateBundle() {
      const missing = Object.values(OCR_ASSET_FILES).filter(relative => !existsSync(assetPath(relative)))
      if (missing.length > 0) {
        this.error(`Missing OCR assets: ${missing.join(', ')}. Run npm install and try again.`)
      }
      for (const [name, relative] of Object.entries(OCR_ASSET_FILES)) {
        this.emitFile({
          type: 'asset',
          fileName: `ocr/${name}`,
          source: new Uint8Array(readFileSync(assetPath(relative))),
        })
      }
    },
  }
}

function listBuiltFiles(dir: string, base = ''): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const relative = base ? `${base}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...listBuiltFiles(path.join(dir, entry.name), relative))
    else if (entry.isFile()) out.push(relative)
  }
  return out
}

/**
 * Emits /sw.js after the bundle is written. The app shell (HTML, hashed JS/CSS,
 * local fonts, icons) is precached under a content-hash cache name. The large
 * OCR assets in /ocr are deliberately excluded and cached at runtime instead.
 */
function serviceWorker(): Plugin {
  let outDir = path.resolve(projectRoot, 'dist')
  return {
    name: 'trakio-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      if (!existsSync(outDir)) return
      const files = listBuiltFiles(outDir)
        .filter(file => file !== SERVICE_WORKER_FILE && !file.startsWith('ocr/'))
        .sort()
      const hash = createHash('sha256')
      for (const file of files) {
        hash.update(file)
        hash.update('\0')
        hash.update(readFileSync(path.join(outDir, file)))
        hash.update('\0')
      }
      const version = hash.digest('hex').slice(0, 12)
      const precache = getServiceWorkerPrecacheUrls(files)
      const source = buildServiceWorkerSource({ version, precache })
      writeFileSync(path.join(outDir, SERVICE_WORKER_FILE), source)
    },
  }
}

/** Inlines the theme and saved-screen scripts so they run before any module loads. */
function bootScripts(): Plugin {
  return {
    name: 'trakio-boot-scripts',
    transformIndexHtml: () => [
      { tag: 'script', children: THEME_BOOT_SCRIPT, injectTo: 'head' },
      { tag: 'script', attrs: { 'data-snapshot-boot': '' }, children: SNAPSHOT_BOOT_SCRIPT, injectTo: 'body' },
    ],
  }
}

/** Keeps the built `_headers` CSP hashes in sync with the inline boot scripts. */
function securityHeaders(): Plugin {
  let outDir = path.resolve(projectRoot, 'dist')
  return {
    name: 'trakio-security-headers',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const headersPath = path.join(outDir, '_headers')
      if (!existsSync(headersPath)) return
      const hashes = [THEME_BOOT_SCRIPT, SNAPSHOT_BOOT_SCRIPT]
        .map(source => `'sha256-${createHash('sha256').update(source).digest('base64')}'`)
        .join(' ')
      const html = readFileSync(headersPath, 'utf8')
      const next = html.replace(
        /script-src 'self'[^;]*;/,
        `script-src 'self' ${hashes} 'wasm-unsafe-eval';`,
      )
      if (next !== html) writeFileSync(headersPath, next)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [
    bootScripts(),
    securityHeaders(),
    ocrAssets(),
    serviceWorker(),
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
})
