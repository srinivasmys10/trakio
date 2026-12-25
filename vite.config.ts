import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { SNAPSHOT_BOOT_SCRIPT, THEME_BOOT_SCRIPT } from './src/lib/snapshotBoot'

const projectRoot = path.dirname(fileURLToPath(import.meta.url))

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

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    bootScripts(),
    ocrAssets(),
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
})
