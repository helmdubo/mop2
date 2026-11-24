import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: [
      'data/**',
      'node_modules/**',
      'supabase/.temp/**',
      'supabase/.branches/**',
      '.claude/worktrees/**',
      'coverage/**',
      'dist/**',
      'build/**',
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
];
