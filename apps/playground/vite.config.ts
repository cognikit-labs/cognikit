import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Use core's source directly, so edits show up without rebuilding.
    alias: [
      {
        find: /^@cognikit\/core\/react$/,
        replacement: fileURLToPath(
          new URL('../../packages/core/src/react/index.ts', import.meta.url),
        ),
      },
      {
        find: /^@cognikit\/core\/voice$/,
        replacement: fileURLToPath(
          new URL('../../packages/core/src/voice/index.ts', import.meta.url),
        ),
      },
      {
        find: /^@cognikit\/core$/,
        replacement: fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
      },
    ],
  },
  server: {
    port: 3002,
    // The reference backend (apps/reference-backend) runs on port 8787, for HTTP and WebSocket.
    proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } },
  },
});
