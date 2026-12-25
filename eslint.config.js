import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'dist-bench', 'spikes']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  // The Supabase SDK is configured only in src/lib/backend/supabase/client.ts.
  // Data modules use the legacy src/lib/supabase re-export for now; UI code
  // must go through app-facing modules in src/lib/* (docs/decoupling.md).
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{
          name: '@supabase/supabase-js',
          message: 'Import Supabase only in src/lib/backend/supabase/; use app-facing src/lib modules.',
        }],
      }],
    },
  },
  {
    files: ['src/lib/backend/supabase/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: [
      'src/features/**/*.{ts,tsx}',
      'src/hooks/**/*.{ts,tsx}',
      'src/components/**/*.{ts,tsx}',
      'src/modes/**/*.{ts,tsx}',
      'src/pages/**/*.{ts,tsx}',
      'src/App.tsx',
      'src/main.tsx',
    ],
    ignores: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{
          name: '@supabase/supabase-js',
          message: 'Import Supabase only in src/lib/backend/supabase/; use app-facing src/lib modules.',
        }],
        patterns: [{
          group: ['**/lib/supabase', '**/types/supabase', '**/types/rows', '**/backend/supabase/**', '**/backend/**'],
          message: 'UI code must use app-facing modules/types, not Supabase clients, adapters or generated types.',
        }],
      }],
    },
  },
])
