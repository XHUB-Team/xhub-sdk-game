import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'test/e2e',
  testMatch: '*.e2e.ts',
  outputDir: 'test/artifacts/playwright',
  fullyParallel: true,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'] },
});
