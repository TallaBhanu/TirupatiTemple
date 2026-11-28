import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { host: true },
  build: { chunkSizeWarningLimit: 1500, target: 'es2022' },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
} as never);
