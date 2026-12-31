#!/usr/bin/env node
// Post-deploy smoke test for a deployed web build. Requires DEPLOY_URL and
// verifies status/security headers, SPA fallback, manifest and service worker.
const baseUrl = (process.env.DEPLOY_URL ?? '').replace(/\/+$/, '')
if (!baseUrl) {
  console.error('DEPLOY_URL is required (for example https://app.example.com).')
  process.exit(1)
}

const attempts = Number(process.env.SMOKE_ATTEMPTS ?? 12)
const delayMs = Number(process.env.SMOKE_DELAY_MS ?? 5000)
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

async function fetchWithRetry(path, init) {
  let lastError
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        redirect: 'follow',
        signal: AbortSignal.timeout(15_000),
        ...init,
      })
      if (response.status >= 500 && attempt < attempts) {
        lastError = new Error(`${path} returned ${response.status}`)
      } else {
        return response
      }
    } catch (error) {
      lastError = error
    }
    if (attempt < attempts) await sleep(delayMs)
  }
  throw lastError ?? new Error(`${path} was unreachable`)
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const failures = []
async function check(name, fn) {
  try {
    await fn()
    console.log(`ok   ${name}`)
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`)
    console.error(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

await check('root app shell', async () => {
  const response = await fetchWithRetry('/')
  assert(response.status === 200, `expected 200, got ${response.status}`)
  const html = await response.text()
  assert(html.includes('rel="manifest"'), 'manifest link missing from HTML')
  assert(/<title>\s*trakio\s*<\/title>/i.test(html), 'app shell title missing from HTML')
  const headers = response.headers
  const csp = headers.get('content-security-policy') ?? ''
  assert(csp.includes("default-src 'self'"), 'CSP default-src missing')
  assert(csp.includes("frame-ancestors 'none'"), 'CSP frame-ancestors missing')
  assert((headers.get('x-frame-options') ?? '').toUpperCase() === 'DENY', 'X-Frame-Options DENY missing')
  assert((headers.get('x-content-type-options') ?? '').toLowerCase() === 'nosniff', 'nosniff missing')
  assert((headers.get('strict-transport-security') ?? '').includes('max-age='), 'HSTS missing')
  assert((headers.get('referrer-policy') ?? '').length > 0, 'Referrer-Policy missing')
})

await check('SPA fallback', async () => {
  const response = await fetchWithRetry('/workout')
  assert(response.status === 200, `/workout expected 200, got ${response.status}`)
  const html = await response.text()
  assert(html.includes('id="root"'), '/workout did not return the SPA shell')
})

await check('web manifest', async () => {
  const response = await fetchWithRetry('/manifest.webmanifest')
  assert(response.status === 200, `/manifest.webmanifest expected 200, got ${response.status}`)
  const contentType = response.headers.get('content-type') ?? ''
  assert(contentType.includes('json') || contentType.includes('manifest'), `unexpected manifest content-type: ${contentType}`)
  const manifest = await response.json()
  assert(typeof manifest.name === 'string' && manifest.name.length > 0, 'manifest name missing')
  assert(manifest.display === 'standalone', 'manifest display must be standalone')
  assert(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'manifest icons missing')
})

await check('service worker', async () => {
  const response = await fetchWithRetry('/sw.js')
  assert(response.status === 200, `/sw.js expected 200, got ${response.status}`)
  const source = await response.text()
  assert(source.includes('SHELL_CACHE'), 'service worker shell cache missing')
  assert(source.includes('/manifest.webmanifest'), 'service worker precache missing manifest')
})

if (failures.length > 0) {
  console.error(`\nDeployment smoke failed:\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log(`Deployment smoke passed for ${baseUrl}`)
