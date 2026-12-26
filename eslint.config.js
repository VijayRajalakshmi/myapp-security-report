import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['**/node_modules', '**/.expo', '**/.venv', '**/dist', '**/coverage']),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    // Invented data must never reach the product.
    files: ['apps/*/src/**', 'services/*/src/**', 'packages/*/src/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['**/test-samples', '**/test/**'] }],
    },
  },
  { files: ['apps/mobile/**/*.{ts,tsx}'], extends: [reactHooks.configs.flat.recommended] },
])
