import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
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
    rules: {
      // Common destructure-to-omit pattern: const { a: _omit, ...rest } = obj
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      // TODO(follow-up issue): the React Compiler-era rules below flag existing
      // patterns (setState in effects, Date.now() in render, ref reads in render).
      // Fixing them needs component refactors that are out of scope for adding lint.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/immutability': 'off',
    },
  },
  {
    // Context/UI files intentionally export hooks and helpers next to components.
    // Only affects dev Fast Refresh, not production builds.
    files: [
      'src/context/**/*.tsx',
      'src/components/ui.tsx',
      'src/components/MotivationalNotes.tsx',
      'src/components/PracticeStudio.tsx',
    ],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
])