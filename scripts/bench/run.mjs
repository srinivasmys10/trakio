#!/usr/bin/env node
// Startup benchmark for Trakio. See scripts/bench/README.md.
//
//   npm run bench                 build, then measure (6 runs per case)
//   npm run bench -- --runs 10    more runs
//   npm run bench -- --no-build   reuse the last bench build in dist-bench/
//   npm run bench -- --latency 40 add 40 ms to every fake-Supabase response
//
// Each run uses a fresh browser profile: a first visit (empty cache, no
// snapshot) and then a repeat visit (cached files, snapshot saved by the first
// visit). Both are measured with the saved-screen snapshot off and on.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { connect, findChrome, launchChrome } from './cdp.mjs'
import { benchSession } from './fixtures.mjs'
import { startMockSupabase } from './mock-supabase.mjs'
import { PROBE_SOURCE } from './probe.mjs'
import { startStaticServer } from './static-server.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..', '..')
const OUT_DIR = path.join(REPO, 'dist-bench')
const MOCK_PORT = 54399
const APP_PORT = 4317
const CPU_THROTTLE = 4
const BASELINE_READY_MS = 470.2 // PERFORMANCE.md, before the 22 Dec work
const TARGET_READY_MS = 47 // 10× that baseline
const SETTLE_MS = 2000

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  if (i === -1) return fallback
  const value = process.argv[i + 1]
  return value === undefined || value.startsWith('--') ? true : value
}

const runs = Number(arg('runs', 6))
const latencyMs = Number(arg('latency', 0))
const skipBuild = arg('no-build', false) === true

if (typeof WebSocket === 'undefined') {
  console.error('The benchmark needs Node 22 or newer (it uses the built-in WebSocket).')
  process.exit(1)
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const median = values => {
  const list = values.filter(v => typeof v === 'number').sort((a, b) => a - b)
  if (list.length === 0) return null
  const mid = Math.floor(list.length / 2)
  return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2
}
const fmt = value => (value === null ? '—' : `${value.toFixed(1)} ms`)
const times = (base, value) => (value ? `${(base / value).toFixed(2)}×` : '—')

function metricsOf(result) {
  const map = Object.fromEntries(result.metrics.map(m => [m.name, m.value]))
  return { task: map.TaskDuration ?? 0, script: map.ScriptDuration ?? 0, layout: map.LayoutDuration ?? 0, style: map.RecalcStyleDuration ?? 0 }
}

async function measure(cdp, sessionId, url) {
  const before = metricsOf(await cdp.send('Performance.getMetrics', {}, sessionId))
  const loaded = cdp.waitFor(sessionId, 'Page.loadEventFired', 30000)
  await cdp.send('Page.navigate', { url }, sessionId)
  await loaded
  const evaluated = await Promise.race([
    cdp.send('Runtime.evaluate', { expression: 'window.__benchDone', awaitPromise: true, returnByValue: true }, sessionId),
    sleep(30000).then(() => { throw new Error('The page never reported ready.') }),
  ])
  const after = metricsOf(await cdp.send('Performance.getMetrics', {}, sessionId))
  const value = evaluated.result?.value ?? {}
  return {
    ready: value.ready ?? null,
    interactive: value.interactive ?? null,
    snapshot: Boolean(value.snapshot),
    taskMs: (after.task - before.task) * 1000,
    scriptMs: (after.script - before.script) * 1000,
    layoutMs: (after.layout - before.layout) * 1000,
    styleMs: (after.style - before.style) * 1000,
  }
}

async function oneRun(cdp, appUrl, supabaseUrl, snapshotOn) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext', { disposeOnDetach: true })
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  try {
    await cdp.send('Page.enable', {}, sessionId)
    await cdp.send('Performance.enable', {}, sessionId)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true }, sessionId)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_THROTTLE }, sessionId)

    // Sign in by writing the session where supabase-js keeps it.
    const blankLoaded = cdp.waitFor(sessionId, 'Page.loadEventFired')
    await cdp.send('Page.navigate', { url: `${appUrl}/__bench/blank` }, sessionId)
    await blankLoaded
    const { storageKey, session } = benchSession(supabaseUrl)
    const setup = [
      `localStorage.setItem(${JSON.stringify(storageKey)}, ${JSON.stringify(JSON.stringify(session))})`,
      snapshotOn ? `localStorage.removeItem('trakio_snapshot_off')` : `localStorage.setItem('trakio_snapshot_off', '1')`,
    ].join(';')
    await cdp.send('Runtime.evaluate', { expression: setup }, sessionId)
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE_SOURCE }, sessionId)

    const first = await measure(cdp, sessionId, `${appUrl}/`)
    await sleep(SETTLE_MS)
    const repeat = await measure(cdp, sessionId, `${appUrl}/`)
    return { first, repeat }
  } finally {
    await cdp.send('Target.closeTarget', { targetId }).catch(() => {})
    await cdp.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
  }
}

async function main() {
  const chromePath = findChrome()
  if (!chromePath) {
    console.error('Chrome was not found. Set CHROME_PATH to your Chrome or Chromium executable.')
    process.exit(1)
  }

  const mock = await startMockSupabase({ port: MOCK_PORT, latencyMs })
  const cleanups = [() => mock.close()]
  const cleanup = async () => { for (const fn of cleanups.reverse()) await fn() }
  process.on('SIGINT', () => { void cleanup().then(() => process.exit(130)) })

  try {
    if (!skipBuild || !existsSync(path.join(OUT_DIR, 'index.html'))) {
      console.log('Building the app against the fake Supabase…')
      const result = spawnSync(process.execPath, [path.join(REPO, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', OUT_DIR, '--emptyOutDir'], {
        cwd: REPO,
        stdio: 'inherit',
        env: { ...process.env, VITE_SUPABASE_URL: mock.url, VITE_SUPABASE_ANON_KEY: 'bench-anon-key' },
      })
      if (result.status !== 0) throw new Error('The bench build failed.')
    }

    const app = await startStaticServer({ dir: OUT_DIR, port: APP_PORT })
    cleanups.push(() => app.close())
    const chrome = await launchChrome(chromePath)
    cleanups.push(() => chrome.close())
    const cdp = await connect(chrome.wsUrl)
    cleanups.push(() => cdp.close())

    const results = { off: [], on: [] }
    for (const variant of ['off', 'on']) {
      for (let i = 0; i < runs; i++) {
        process.stdout.write(`\rSnapshot ${variant}: run ${i + 1}/${runs}   `)
        results[variant].push(await oneRun(cdp, app.url, mock.url, variant === 'on'))
      }
      process.stdout.write('\n')
    }

    const rows = []
    for (const variant of ['off', 'on']) {
      for (const visit of ['first', 'repeat']) {
        const list = results[variant].map(r => r[visit])
        rows.push({
          variant, visit,
          ready: median(list.map(r => r.ready)),
          interactive: median(list.map(r => r.interactive)),
          task: median(list.map(r => r.taskMs)),
          layout: median(list.map(r => r.layoutMs)),
          snapshotRuns: list.filter(r => r.snapshot).length,
          missingInteractive: list.filter(r => r.interactive === null).length,
        })
      }
    }

    console.log(`\nStartup at ${CPU_THROTTLE}× CPU throttle, 412×915 mobile viewport, median of ${runs} runs${latencyMs ? `, ${latencyMs} ms fake latency` : ''}.`)
    console.log(`Target: ready ≤ ${TARGET_READY_MS} ms (10× the ${BASELINE_READY_MS} ms baseline in PERFORMANCE.md).\n`)
    const header = ['Snapshot', 'Visit', 'Ready', 'vs 470 ms', 'Interactive', 'Task time', 'Layout', 'Snapshot shown']
    const table = rows.map(r => [
      r.variant, r.visit, fmt(r.ready), times(BASELINE_READY_MS, r.ready), fmt(r.interactive), fmt(r.task), fmt(r.layout), `${r.snapshotRuns}/${runs}`,
    ])
    const widths = header.map((h, i) => Math.max(h.length, ...table.map(row => row[i].length)))
    const line = cells => cells.map((c, i) => c.padEnd(widths[i])).join('  ')
    console.log(line(header))
    console.log(widths.map(w => '─'.repeat(w)).join('  '))
    for (const row of table) console.log(line(row))

    const onRepeat = rows.find(r => r.variant === 'on' && r.visit === 'repeat')
    const offRepeat = rows.find(r => r.variant === 'off' && r.visit === 'repeat')
    console.log('')
    if (onRepeat.snapshotRuns < runs) console.log(`Warning: the snapshot was shown in only ${onRepeat.snapshotRuns} of ${runs} repeat visits.`)
    for (const r of rows) if (r.missingInteractive) console.log(`Warning: ${r.variant}/${r.visit} never became interactive in ${r.missingInteractive} run(s).`)
    if (onRepeat.ready !== null) {
      const met = onRepeat.ready <= TARGET_READY_MS
      console.log(`Repeat visit with snapshot: ready ${fmt(onRepeat.ready)} — ${met ? 'meets' : 'misses'} the ${TARGET_READY_MS} ms target.`)
      if (offRepeat.interactive !== null && onRepeat.interactive !== null) {
        const delta = onRepeat.interactive - offRepeat.interactive
        console.log(`Interactive with snapshot is ${Math.abs(delta).toFixed(1)} ms ${delta > 0 ? 'later' : 'earlier'} than without.`)
      }
    }

    const dir = path.join(HERE, 'results')
    mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `bench-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
    writeFileSync(file, JSON.stringify({ runs, latencyMs, cpuThrottle: CPU_THROTTLE, summary: rows, raw: results }, null, 2))
    console.log(`\nRaw results: ${path.relative(REPO, file)}`)
  } finally {
    await cleanup()
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
