// Installed-app (PWA) tests: run against the production build served by `vite preview`, the same
// files GitHub Pages hosts. `npm run test:app`.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/app',
  timeout: 600_000,
  use: {
    baseURL: 'http://localhost:4181',
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  webServer: { command: 'npm run build:pwa && npx vite preview --port 4181 --strictPort', port: 4181, reuseExistingServer: true, timeout: 300_000 },
});
