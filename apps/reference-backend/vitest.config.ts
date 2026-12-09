import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const core = (file: string) =>
  fileURLToPath(new URL(`../../packages/core/src/${file}`, import.meta.url));

export default defineConfig({
  resolve: {
    // Test against core's source, so no build step is needed.
    alias: [
      { find: /^@cognikit\/core\/react$/, replacement: core('react/index.ts') },
      { find: /^@cognikit\/core\/voice$/, replacement: core('voice/index.ts') },
      { find: /^@cognikit\/core$/, replacement: core('index.ts') },
    ],
  },
  test: {
    globals: true,
  },
});
