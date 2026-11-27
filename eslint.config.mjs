import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  {
    ignores: [
      'data/**',
      'node_modules/**',
      '**/node_modules/**',
      'supabase/.temp/**',
      'supabase/.branches/**',
      '.claude/worktrees/**',
      'coverage/**',
      'dist/**',
      '**/dist/**',
      'build/**',
      'web/.wrangler/**',
      'web/.test-build/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
  },
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: ['bot/**/*.ts'] })),
  {
    files: ['bot/**/*.ts'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
  },
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: ['web/**/*.{ts,tsx}'] })),
  {
    files: ['web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
  },
];
