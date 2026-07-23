// Minimal flat-config ESLint for rules Biome doesn't cover.
// Biome handles formatting and most lint rules.

import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const TS_FILES = ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts'];
const JS_FILES = ['**/*.js', '**/*.mjs', '**/*.cjs'];

export default tseslint.config(
  {
    // Base ESLint's recommended set (no-undef, no-unused-vars, etc.) is only
    // accurate for plain JS — TypeScript files rely on `tsc` and Biome for
    // those same checks, and base no-undef/no-unused-vars produce false
    // positives against TS-only constructs (ambient globals, type-only
    // parameters). Scope it to JS/config files only.
    files: JS_FILES,
    ...js.configs.recommended,
  },
  {
    // `base` only wires up the TS parser + project service (needed for the
    // type-aware rules below) — deliberately not `recommendedTypeChecked`,
    // which would pull in dozens of rules well beyond what Biome doesn't cover.
    files: TS_FILES,
    ...tseslint.configs.base,
  },
  {
    files: TS_FILES,
    languageOptions: {
      parserOptions: {
        projectService: true,
        // Resolved relative to wherever ESLint is invoked (the consuming
        // project's root), not this shared package's own directory.
        tsconfigRootDir: process.cwd(),
      },
    },
  },
  {
    // Test files are deliberately excluded from each package's tsconfig
    // (see ADR 0007) so they never ship in dist/ — which also means
    // typescript-eslint's projectService can't type-check them. Biome and
    // Vitest already cover code quality inside __tests__/.
    ignores: [
      '**/node_modules/',
      '**/dist/',
      '**/build/',
      '**/.turbo/',
      '**/coverage/',
      '**/.next/',
      '**/storybook-static/',
      '**/__tests__/**',
      '**/*.d.ts',
    ],
  },
  {
    files: TS_FILES,
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/prefer-for-of': 'warn',
    },
  },
);
