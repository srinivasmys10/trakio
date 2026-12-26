import { defineConfig } from 'vitest/config'

// `npm run tune` (PLAN M6 T7): the engine threshold sweep and single-trace
// report over real field traces. Not part of `npm test`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/tune/**/*.tune.ts'],
    testTimeout: 600_000,
  },
})
