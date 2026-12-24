import { defineConfig, type Plugin } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { SNAPSHOT_BOOT_SCRIPT, THEME_BOOT_SCRIPT } from './src/lib/snapshotBoot'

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
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
})
