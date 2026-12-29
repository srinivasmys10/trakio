#!/usr/bin/env node
// Serves the deterministic benchmark fake Supabase for local Playwright runs.
import { startMockSupabase } from '../scripts/bench/mock-supabase.mjs'

const port = Number(process.env.E2E_MOCK_PORT || 54399)
const server = await startMockSupabase({ port })
console.log(`E2E mock Supabase listening on ${server.url}`)
const close = () => { void server.close().then(() => process.exit(0)) }
process.on('SIGTERM', close)
process.on('SIGINT', close)
