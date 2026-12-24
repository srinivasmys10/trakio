// A minimal Chrome DevTools Protocol client (Node 22+ built-in WebSocket), so
// the benchmark needs no extra dependencies.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const CANDIDATES = {
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  win32: [
    path.join(process.env.PROGRAMFILES ?? 'C:\\Program Files', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'),
  ],
  linux: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'],
}

export function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  for (const candidate of CANDIDATES[process.platform] ?? CANDIDATES.linux) {
    if (path.isAbsolute(candidate)) { if (existsSync(candidate)) return candidate; continue }
    for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
      const full = path.join(dir, candidate)
      if (existsSync(full)) return full
    }
  }
  return null
}

export async function launchChrome(executable) {
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'trakio-bench-'))
  const child = spawn(executable, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--mute-audio', '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })
  const wsUrl = await new Promise((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => reject(new Error('Chrome did not start within 20 s.')), 20000)
    child.stderr.on('data', chunk => {
      buffer += chunk.toString()
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(buffer)
      if (match) { clearTimeout(timer); resolve(match[1]) }
    })
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Chrome exited early (code ${code}).`)) })
  })
  return {
    wsUrl,
    close: () => {
      child.kill()
      try { rmSync(userDataDir, { recursive: true, force: true }) } catch { /* ignore */ }
    },
  }
}

export async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', () => reject(new Error('Could not connect to Chrome.')), { once: true })
  })
  let nextId = 0
  const pending = new Map()
  const listeners = new Set()
  ws.addEventListener('message', event => {
    const msg = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString())
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`))
      else resolve(msg.result)
      return
    }
    for (const listener of listeners) listener(msg)
  })

  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++nextId
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
  })

  /** Resolves with the next `method` event for `sessionId`. */
  const waitFor = (sessionId, method, timeoutMs = 20000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { listeners.delete(listener); reject(new Error(`Timed out waiting for ${method}.`)) }, timeoutMs)
    const listener = msg => {
      if (msg.method === method && msg.sessionId === sessionId) {
        clearTimeout(timer)
        listeners.delete(listener)
        resolve(msg.params)
      }
    }
    listeners.add(listener)
  })

  return { send, waitFor, close: () => ws.close() }
}
